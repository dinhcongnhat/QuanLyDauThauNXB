import * as assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';

const ROOT = join(__dirname, '../..');
const need = (name: string) => { const value = process.env[name]; if (!value) throw new Error(`Thiếu ${name}. Xem docs/refactor/TEST_REPORT.md để dựng CSDL và kho thử`); return value; };

export interface User { id: string; name: string; token: string }
export interface Reply { status: number; body: any; buffer: Buffer; headers: Headers }

/** Mỗi tệp kiểm thử dùng một CSDL và kho riêng. Từ chối chạy nếu máy chủ không phải bản thử cục bộ. */
export async function boot(name: string) {
  const base = new URL(need('WF_TEST_DATABASE_URL'));
  if (!['127.0.0.1', 'localhost'].includes(base.hostname) || !base.pathname.includes('test')) throw new Error('Chỉ chạy trên CSDL thử cục bộ có chữ "test" trong tên');
  const database = `wftest_${name}`;
  const { PrismaClient } = await import('@prisma/client');
  const root = new PrismaClient({ datasources: { db: { url: base.href } } });
  await root.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${database}" WITH (FORCE)`);
  await root.$executeRawUnsafe(`CREATE DATABASE "${database}"`);
  await root.$disconnect();
  base.pathname = `/${database}`;
  Object.assign(process.env, {
    DATABASE_URL: base.href, NODE_ENV: 'test', DISABLE_LIFECYCLE_WORKER: 'true', JWT_SECRET: 'chi-dung-cho-kiem-thu-khong-phai-bi-mat', ONLYOFFICE_JWT_SECRET: 'chi-dung-cho-kiem-thu',
    MINIO_ENDPOINT: process.env.WF_TEST_MINIO_HOST || '127.0.0.1', MINIO_PORT: need('WF_TEST_MINIO_PORT'), MINIO_ACCESS_KEY: need('WF_TEST_MINIO_KEY'), MINIO_SECRET_KEY: need('WF_TEST_MINIO_SECRET'), MINIO_BUCKET: `wftest-${name.replace(/_/g, '-')}`,
    FILEMAU_PATH: process.env.FILEMAU_PATH || join(ROOT, '../FileMau'),
  });
  execFileSync(join(ROOT, 'node_modules/.bin/prisma'), ['migrate', 'deploy'], { cwd: ROOT, env: process.env, stdio: 'pipe' });

  const [{ NestFactory }, { AppModule }, { PrismaService }, { JwtService }, { seedRbac }, { WorkflowOutbox }, { ValidationPipe }, { MinioService }] = await Promise.all([
    import('@nestjs/core'), import('../../src/app.module'), import('../../src/prisma/prisma.service'), import('@nestjs/jwt'), import('../../prisma/rbac-seed'), import('../../src/workflow-engine/services/outbox.service'), import('@nestjs/common'), import('../../src/minio/minio.service'),
  ]);
  const app = await NestFactory.create(AppModule, { logger: ['error'] });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true, transformOptions: { enableImplicitConversion: true } }));
  app.setGlobalPrefix('api');
  const log = console.log;
  console.log = (...args: any[]) => { if (!/^\[(Request|RBAC|MinioService)\]/.test(String(args[0]))) log(...args); };
  await app.listen(Number(process.env.WF_TEST_PORT) || 0, '127.0.0.1');
  const url = `${await app.getUrl()}/api`;
  const prisma = app.get(PrismaService);
  await seedRbac(prisma as any);
  const jwt = app.get(JwtService, { strict: false });

  const user = async (label: string, permissions: string[] = [], extra: Record<string, unknown> = {}): Promise<User> => {
    const created = await prisma.user.create({ data: { name: label, email: `${randomUUID()}@example.test`, password: 'khong-dang-nhap', ...extra } });
    for (const key of permissions) await prisma.userPermission.create({ data: { userId: created.id, permId: (await prisma.permission.findUniqueOrThrow({ where: { key } })).id } });
    return { id: created.id, name: label, token: jwt.sign({ sub: created.id, sessionVersion: 0 }) };
  };
  const call = async (as: User, method: string, path: string, body?: any, headers: Record<string, string> = {}): Promise<Reply> => {
    const form = body instanceof FormData;
    const response = await fetch(`${url}${path}`, { method, headers: { Authorization: `Bearer ${as.token}`, ...(body && !form ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: body ? (form ? body : JSON.stringify(body)) : undefined });
    const buffer = Buffer.from(await response.arrayBuffer());
    let parsed: any = null;
    try { parsed = JSON.parse(buffer.toString('utf8')); } catch { /* tệp nhị phân */ }
    return { status: response.status, body: parsed, buffer, headers: response.headers };
  };
  const ok = async (as: User, method: string, path: string, body?: any, headers?: Record<string, string>): Promise<any> => {
    const reply = await call(as, method, path, body, headers);
    assert.ok(reply.status < 300, `${method} ${path} → ${reply.status} ${JSON.stringify(reply.body)?.slice(0, 900)}`);
    return reply.body;
  };
  const fails = async (status: number, code: string | null, as: User, method: string, path: string, body?: any, headers?: Record<string, string>): Promise<any> => {
    const reply = await call(as, method, path, body, headers);
    assert.equal(reply.status, status, `${method} ${path} → ${reply.status} ${JSON.stringify(reply.body)?.slice(0, 500)}`);
    if (code) assert.equal(reply.body?.code, code, JSON.stringify(reply.body)?.slice(0, 500));
    assert.ok(!JSON.stringify(reply.body).includes('node_modules'), 'Không được lộ dấu vết mã nguồn');
    return reply.body;
  };
  const file = (buffer: Buffer, name: string, fields: Record<string, string> = {}) => {
    const form = new FormData();
    Object.entries(fields).forEach(([key, value]) => form.append(key, value));
    form.append('file', new Blob([new Uint8Array(buffer)]), name);
    return form;
  };

  // ── Trợ giúp cấu hình ──
  const template = (admin: User, code: string, buffer: Buffer, title = code) => ok(admin, 'POST', '/v2/admin/templates', file(buffer, `${code}.docx`, { code, title }));
  const editDraft = async (admin: User, id: string, change: (draft: any) => void) => {
    const current = await ok(admin, 'GET', `/v2/admin/workflows/${id}`);
    change(current.draft);
    return ok(admin, 'PUT', `/v2/admin/workflows/${id}/draft`, { draft: current.draft }, { 'If-Match': `"${current.draftRevision}"` });
  };
  /** Quyết định giả chỉ dùng trong CSDL thử để đi qua điểm chờ nghiệp vụ. */
  const decide = (draft: any) => Object.values(draft.blockers).forEach((blocker: any) => { blocker.resolution = { decision: 'Giả định của kiểm thử tự động', owner: 'Kiểm thử', decidedOn: '2027-01-01' }; });
  const publish = async (admin: User, id: string, note = 'Kiểm thử') => { const current = await ok(admin, 'GET', `/v2/admin/workflows/${id}`); return ok(admin, 'POST', '/v2/admin/releases', { workflowId: id, note }, { 'If-Match': `"${current.draftRevision}"` }); };
  const activate = (admin: User, releaseId: string, scopeKind = 'WORKSPACE', scopeKey?: string, extra: any = {}) => ok(admin, 'POST', `/v2/admin/releases/${releaseId}/activate`, { scopeKind, scopeKey, reason: 'Kiểm thử', ...extra });
  const flag = (admin: User, name: string, enabled: boolean, extra: any = {}) => ok(admin, 'PUT', '/v2/admin/flags', { workspace: 'INVESTOR', name, enabled, reason: 'Kiểm thử', ...extra });
  const attach = async (admin: User, id: string, code: string, templateVersionId: string, createFields = true) => { const current = await ok(admin, 'GET', `/v2/admin/workflows/${id}`); return ok(admin, 'POST', `/v2/admin/workflows/${id}/attach-template`, { code, templateVersionId, createFields }, { 'If-Match': `"${current.draftRevision}"` }); };

  // ── Trợ giúp hồ sơ ──
  const current = (as: User, id: string) => ok(as, 'GET', `/v2/cases/${id}/current`);
  const create = (as: User, body: any, key: string = randomUUID()) => ok(as, 'POST', '/v2/cases', { workspace: 'INVESTOR', ...body }, { 'Idempotency-Key': key });
  const save = async (as: User, id: string, changes: any) => ok(as, 'PATCH', `/v2/cases/${id}/data`, { changes }, { 'If-Match': `"${(await current(as, id)).revision}"` });
  const upload = async (as: User, id: string, code: string, buffer: Buffer, name: string) => ok(as, 'POST', `/v2/cases/${id}/files/${code}`, file(buffer, name), { 'If-Match': `"${(await current(as, id)).revision}"` });
  const body = async (as: User, id: string, action: string, extra: any = {}) => { const view = await current(as, id); return { payload: { action, stepKey: view.task?.stepKey || view.activeStep, bundleRevisionId: view.task?.bundleRevisionId, ...extra }, revision: view.revision }; };
  const act = async (as: User, id: string, action: string, extra: any = {}, key: string = randomUUID()) => { const { payload, revision } = await body(as, id, action, extra); return ok(as, 'POST', `/v2/cases/${id}/actions`, payload, { 'If-Match': `"${revision}"`, 'Idempotency-Key': key }); };
  const refuse = async (status: number, code: string | null, as: User, id: string, action: string, extra: any = {}) => { const { payload, revision } = await body(as, id, action, extra); return fails(status, code, as, 'POST', `/v2/cases/${id}/actions`, payload, { 'If-Match': `"${revision}"`, 'Idempotency-Key': randomUUID() }); };

  const close = async () => { await app.close(); };
  return { app, prisma, url, user, call, ok, fails, file, template, editDraft, decide, publish, activate, flag, attach, current, create, save, upload, act, refuse, body, close, outbox: app.get(WorkflowOutbox), minio: app.get(MinioService) };
}
export type Harness = Awaited<ReturnType<typeof boot>>;
