import * as assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PrismaClient } from '@prisma/client';
import { check, finish } from './fixtures';

const ROOT = join(__dirname, '../..');
const NEW = '20261229090000_add_dynamic_workflow';
const ADDED = [NEW, '20261229120000_add_under_100m_type', '20261229180000_add_operation_logs', '20261230090000_add_data_protection'];
/** Danh mục được phép nhận thêm dòng mới; dòng cũ vẫn phải nguyên. */
const CATALOG = ['permissions', 'dynamic_roles', 'dynamic_role_permissions'];

/** V10: áp migration mới lên CSDL đã có dữ liệu cũ, kể cả khi bị ngắt, mà không đổi một dòng cũ nào. */
async function main() {
  const base = new URL(process.env.WF_TEST_DATABASE_URL || '');
  if (!['127.0.0.1', 'localhost'].includes(base.hostname) || !base.pathname.includes('test')) throw new Error('Chỉ chạy trên CSDL thử cục bộ có chữ "test" trong tên');
  const root = new PrismaClient({ datasources: { db: { url: base.href } } });
  await root.$executeRawUnsafe('DROP DATABASE IF EXISTS "wftest_migration" WITH (FORCE)');
  await root.$executeRawUnsafe('CREATE DATABASE "wftest_migration"');
  await root.$disconnect();
  base.pathname = '/wftest_migration';
  const env = { ...process.env, DATABASE_URL: base.href };
  const bin = join(ROOT, 'node_modules/.bin/prisma');
  const old = mkdtempSync(join(tmpdir(), 'wf-migration-'));
  cpSync(join(ROOT, 'prisma'), join(old, 'prisma'), { recursive: true });
  for (const name of ADDED) rmSync(join(old, 'prisma/migrations', name), { recursive: true });
  execFileSync(bin, ['migrate', 'deploy', '--schema', join(old, 'prisma/schema.prisma')], { cwd: ROOT, env, stdio: 'pipe' });
  rmSync(old, { recursive: true });
  const db = new PrismaClient({ datasources: { db: { url: base.href } } });
  const tables = async () => (await db.$queryRaw<Array<{ name: string }>>`SELECT tablename AS name FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations' ORDER BY 1`).map((row) => row.name);
  const snapshot = async (names: string[]) => Object.fromEntries(await Promise.all(names.map(async (name) => [name, (await db.$queryRawUnsafe<any[]>(`SELECT count(*)::int AS rows, md5(coalesce(string_agg(t::text, '|' ORDER BY t::text), '')) AS hash FROM "${name}" t`))[0]])));
  const lines = async (name: string) => (await db.$queryRawUnsafe<Array<{ line: string }>>(`SELECT t::text AS line FROM "${name}" t`)).map((row) => row.line);

  // Dữ liệu cũ giả: đang soạn, chờ duyệt, đã duyệt, đã trả.
  const user = await db.user.create({ data: { name: 'Người cũ', email: 'cu@example.test', password: 'x' } });
  for (let index = 0; index < 20; index += 1) {
    const project = await db.project.create({ data: { tenDuAn: `Dự án cũ ${index}`, procurementType: index % 2 ? 'THAU_SACH' : 'THAU_THIET_BI', createdBy: user.id, members: { create: { userId: user.id, role: 'OWNER', addedBy: user.id } } } });
    for (const [type, status] of [['TT_DUTOAN', 'DRAFT'], ['QD_DUTOAN', 'APPROVED'], ['TT_KHLCNT', 'PENDING_APPROVAL'], ['QD_KHLCNT', 'REJECTED']] as const) await db.document.create({ data: { type, status, projectId: project.id, createdBy: user.id, data: { SoVanBan: `${index}/${type}`, packages: [{ id: `p${index}`, TenGoiThau: 'Gói cũ', GiaDuToanGoiThau: '1.000.000' }] } } });
  }
  await db.dynamicRole.create({ data: { name: 'vai_tro_cu', displayName: 'Vai trò cũ', permissions: { create: { permission: { create: { key: 'cu:xem', displayName: 'Xem cũ', category: 'cu' } } } } } });
  const names = (await tables()).filter((name) => !CATALOG.includes(name));
  // Mọi cột của mọi bảng có từ trước.
  const columns = () => db.$queryRaw`SELECT table_name, column_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = ANY(${[...names, ...CATALOG]}) ORDER BY 1, 2`;
  const catalog = new Map(await Promise.all(CATALOG.map(async (name) => [name, await lines(name)] as const)));
  const before = await snapshot(names);
  const shape = await columns();
  assert.equal(new Set((shape as any[]).map((row) => row.table_name)).size, names.length + CATALOG.length);
  const deploy = () => spawnSync(bin, ['migrate', 'deploy'], { cwd: ROOT, env, encoding: 'utf8' });

  await check('V10 migration bị ngắt giữa chừng: không để lại bảng dở dang, dữ liệu cũ nguyên', async () => {
    // Bảng do kiểm thử tạo để cố ý làm câu lệnh ở giữa thất bại.
    await db.$executeRawUnsafe('CREATE TABLE "wf_events" (gia int)');
    assert.notEqual(deploy().status, 0);
    assert.deepEqual((await tables()).filter((name) => name.startsWith('wf_')), ['wf_events']);
    assert.deepEqual(await snapshot(names), before);
    await db.$executeRawUnsafe('DROP TABLE "wf_events"');
  });
  await check('V10 đánh dấu bản ngắt rồi chạy lại: hoàn tất, dữ liệu và cột cũ không đổi', async () => {
    execFileSync(bin, ['migrate', 'resolve', '--rolled-back', NEW], { cwd: ROOT, env, stdio: 'pipe' });
    const reply = deploy();
    assert.equal(reply.status, 0, reply.stderr);
    assert.deepEqual(await snapshot(names), before);
    assert.deepEqual(await columns(), shape);
    for (const [name, rows] of catalog) { const now = new Set(await lines(name)); assert.ok(rows.length, name); assert.deepEqual(rows.filter((row) => !now.has(row)), [], name); }
    assert.match(deploy().stdout, /No pending migrations/);
  });
  await check('Hồ sơ cũ không bị gắn vào hệ mới; mọi cờ tắt', async () => {
    for (const name of (await tables()).filter((item) => item.startsWith('wf_'))) assert.equal((await db.$queryRawUnsafe<any[]>(`SELECT count(*)::int AS rows FROM "${name}"`))[0].rows, 0, name);
  });
  await check('Migration chỉ thêm: không có lệnh xóa hoặc sửa bảng cũ', async () => {
    for (const name of ADDED) {
      const sql = require('node:fs').readFileSync(join(ROOT, 'prisma/migrations', name, 'migration.sql'), 'utf8').replace(/--.*$/gm, '');
      assert.doesNotMatch(sql, /\b(DROP|TRUNCATE|DELETE\s+FROM|UPDATE\s+"?(?!OF)\w+"?\s+SET)\b/i);
      for (const [, table] of sql.matchAll(/ALTER TABLE "?(\w+)"?/g)) assert.match(table, /^wf_/);
      for (const [, type, rest] of sql.matchAll(/ALTER TYPE "?(\w+)"?([^;]*)/g)) { assert.equal(type, 'ProcurementType'); assert.match(rest, /^\s*ADD VALUE IF NOT EXISTS/); }
    }
    assert.deepEqual((await db.$queryRaw<Array<{ value: string }>>`SELECT unnest(enum_range(NULL::"ProcurementType"))::text AS value`).map((row) => row.value).sort(), ['DUOI_100TR', 'THAU_SACH', 'THAU_THIET_BI']);
    assert.equal(readdirSync(join(ROOT, 'prisma/migrations')).filter((name) => /^\d/.test(name)).slice(-ADDED.length).join(), ADDED.join());
  });
  await db.$disconnect();
  finish();
}
main().then(() => process.exit(process.exitCode || 0), (error) => { console.error(error); process.exit(1); });
