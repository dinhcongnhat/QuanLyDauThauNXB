import { createHash } from 'node:crypto';
import { BadRequestException, ConflictException, Injectable, NotFoundException, OnModuleDestroy, OnModuleInit, ServiceUnavailableException } from '@nestjs/common';
import { DlpItem, Prisma } from '@prisma/client';
import { MinioService } from '../minio/minio.service';
import { LeakGuard } from '../operation-logs/leak-guard';
import { DOCUMENT_TITLES } from '../document-warehouse/document-warehouse.service';
import { PrismaService } from '../prisma/prisma.service';

export interface Finding { code: string; label: string; level: number; count: number; distinct: number; samples: string[] }
export interface Rule { code: string; label: string; level: number; enabled: boolean; custom: boolean; regex?: string }
interface Target { key: string; source: 'FILE' | 'FORM'; name: string; version: string; size: number; projectId?: string | null; ownerId?: string | null; refs: string[]; read: () => Promise<Buffer> }
interface Known { projectId: string | null; ownerId: string | null }

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const MAX_FILE = 110 * 1024 * 1024;
const PARALLEL = 2;
/** Mẫu Word của quản trị viên, không phải hồ sơ. */
const SKIP = /^workflow\/templates\//;
const STATUSES = ['NEW', 'CONFIRMED', 'FALSE_POSITIVE'];
const digest = (value: unknown) => createHash('sha256').update(typeof value === 'string' ? value : JSON.stringify(value)).digest('hex').slice(0, 32);

/** Dữ liệu biểu mẫu thành chữ kèm tên trường, để mẫu cần ngữ cảnh ("so Tai Khoan: …") vẫn nhận ra. */
export function formText(value: unknown, label = ''): string {
  if (value === null || value === undefined || value === '') return '';
  if (Array.isArray(value)) return value.map((item) => formText(item, label)).join('\n');
  if (typeof value === 'object') return Object.entries(value).map(([key, item]) => formText(item, key.replace(/_/g, ' ').replace(/([a-z\d])([A-Z])/g, '$1 $2'))).filter(Boolean).join('\n');
  return `${label}: ${String(value)}`;
}

@Injectable()
export class OpenDlpService implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>;
  private running: Promise<void> | null = null;
  private stopping = false;

  constructor(private readonly prisma: PrismaService, private readonly minio: MinioService, private readonly guard: LeakGuard) {}

  get url() { return (process.env.OPENDLP_URL || '').replace(/\/+$/, ''); }

  async onModuleInit() {
    if (!this.url || process.env.NODE_ENV === 'test') return;
    await this.prisma.dlpScan.updateMany({ where: { status: 'RUNNING' }, data: { status: 'FAILED', error: 'Máy chủ khởi động lại khi đang dò', finishedAt: new Date() } }).catch(() => undefined);
    const minutes = Number(process.env.OPENDLP_SCAN_MINUTES ?? 60);
    if (minutes > 0) this.timer = setInterval(() => { void this.start('SCHEDULED').catch(() => undefined); }, Math.max(5, minutes) * 60_000).unref();
  }
  async onModuleDestroy() { clearInterval(this.timer); this.stopping = true; await this.running; }

  private async call(path: string, init: RequestInit = {}): Promise<any> {
    if (!this.url) throw new ServiceUnavailableException('Chưa cài máy dò OpenDLP');
    let reply: Response;
    try { reply = await fetch(`${this.url}${path}`, { ...init, redirect: 'error', headers: { ...(init.headers || {}), 'X-Token': process.env.OPENDLP_TOKEN || '' }, signal: AbortSignal.timeout(60_000) }); } catch { throw new ServiceUnavailableException('Không kết nối được máy dò OpenDLP'); }
    const body: any = await reply.json().catch(() => null);
    if (!reply.ok) throw new BadRequestException(body?.message || `Máy dò trả lỗi ${reply.status}`);
    return body;
  }

  // ── Mẫu dò ──
  async rules(): Promise<Rule[]> {
    const [{ rules }, saved] = await Promise.all([this.call('/rules'), this.prisma.dlpRule.findMany({ orderBy: { code: 'asc' } })]);
    const own = new Map(saved.map((item) => [item.code, item]));
    return [
      ...rules.map((rule: any): Rule => ({ code: rule.code, label: rule.label, level: own.get(rule.code)?.level ?? rule.level, enabled: own.get(rule.code)?.enabled ?? true, custom: false })),
      ...saved.filter((item) => item.regex).map((item): Rule => ({ code: item.code, label: item.label, level: item.level, enabled: item.enabled, custom: true, regex: item.regex! })),
    ];
  }

  private options(rules: Rule[]) {
    return { disabled: rules.filter((rule) => !rule.custom && !rule.enabled).map((rule) => rule.code), custom: rules.filter((rule) => rule.custom && rule.enabled).map(({ code, label, level, regex }) => ({ code, label, level, regex })) };
  }

  private async scan(buffer: Buffer, rules: Rule[]): Promise<{ findings: Finding[]; readable: boolean; truncated: boolean }> {
    const reply = await this.call('/scan', { method: 'POST', body: new Uint8Array(buffer), headers: { 'Content-Type': 'application/octet-stream', 'X-Options': Buffer.from(JSON.stringify(this.options(rules))).toString('base64') } });
    const level = new Map(rules.map((rule) => [rule.code, rule.level]));
    return { ...reply, findings: reply.findings.map((item: Finding) => ({ ...item, level: level.get(item.code) ?? item.level })) };
  }

  async saveRule(userId: string, input: { code?: string; label?: string; level?: number; regex?: string; phrase?: string; enabled?: boolean }): Promise<Rule[]> {
    const rules = await this.rules();
    const known = input.code ? rules.find((rule) => rule.code === input.code) : undefined;
    if (input.code && !known) throw new NotFoundException('Không có mẫu dò này');
    const level = input.level ?? known?.level ?? 2;
    if (![1, 2, 3].includes(level)) throw new BadRequestException('Mức phải là 1, 2 hoặc 3');
    const enabled = input.enabled ?? known?.enabled ?? true;
    const label = (known && !known.custom ? known.label : input.label?.trim() || known?.label || '').slice(0, 120);
    if (!label) throw new BadRequestException('Hãy nhập tên mẫu dò');
    // Cụm từ người dùng gõ được dò đúng từng chữ, không coi là biểu thức.
    const phrase = input.phrase?.trim();
    const regex = known && !known.custom ? null : phrase ? `(?i)${phrase.replace(/[.*+?^${}()|[\]\\\/#]/g, '\\$&').replace(/\s+/g, '\\s+')}` : input.regex?.trim() || known?.regex || '';
    if (regex !== null) {
      if (regex.length < 3 || regex.length > 500) throw new BadRequestException('Nội dung cần dò phải từ 3 tới 500 ký tự');
      await this.scan(Buffer.from('thử'), [{ code: 'THU', label, level, regex, custom: true, enabled: true }]);
    }
    const code = known?.code || `RIENG_${digest(`${label}${Date.now()}`).slice(0, 8).toUpperCase()}`;
    const data = { label, level, regex, enabled, updatedBy: userId, updatedAt: new Date() };
    await this.prisma.dlpRule.upsert({ where: { code }, create: { code, ...data }, update: data });
    return this.rules();
  }

  async removeRule(code: string): Promise<Rule[]> {
    const { count } = await this.prisma.dlpRule.deleteMany({ where: { code, regex: { not: null } } });
    if (!count) throw new BadRequestException('Chỉ xóa được mẫu tự thêm. Mẫu có sẵn thì tắt đi');
    return this.rules();
  }

  // ── Những gì cần dò ──
  private async lookup(): Promise<Map<string, Known>> {
    const pick = { id: true, projectId: true, createdBy: true } as const;
    const [projects, ...rows] = await Promise.all([
      this.prisma.project.findMany({ select: { id: true, createdBy: true } }),
      this.prisma.contractorSelection.findMany({ select: pick }), this.prisma.payment.findMany({ select: pick }), this.prisma.document.findMany({ select: pick }),
      this.prisma.wfCase.findMany({ select: pick }), this.prisma.approvalDossier.findMany({ select: pick }),
    ]);
    return new Map([...projects.map((item): [string, Known] => [item.id, { projectId: item.id, ownerId: null }]), ...rows.flat().map((item): [string, Known] => [item.id, { projectId: item.projectId, ownerId: item.createdBy }])]);
  }

  private async targets(): Promise<Target[]> {
    const [objects, known, artifacts, chats, dossierItems, steps, payments, documents] = await Promise.all([
      this.minio.list(), this.lookup(),
      this.prisma.wfArtifact.findMany({ select: { id: true, objectPath: true, fileName: true, createdBy: true } }),
      this.prisma.projectMessageAttachment.findMany({ select: { id: true, objectPath: true, originalName: true } }),
      this.prisma.approvalDossierItem.findMany({ select: { id: true, objectPath: true, renderedOverridePath: true, originalName: true } }),
      this.prisma.procurementStep.findMany({ where: { attachmentPath: { not: null } }, select: { id: true, attachmentPath: true } }),
      this.prisma.paymentStep.findMany({ where: { attachmentPath: { not: null } }, select: { id: true, attachmentPath: true } }),
      this.prisma.document.findMany({ select: { id: true, type: true, data: true, projectId: true, createdBy: true, updatedAt: true } }),
    ]);
    // Mã mà các đường tải tệp dùng, để biết lượt tải nào chạm tới tệp nhạy cảm.
    const extra = new Map<string, { refs: string[]; name?: string; ownerId?: string }>();
    const link = (path: string | null, id: string, name?: string | null, ownerId?: string) => { if (!path) return; const item = extra.get(path) || { refs: [] }; item.refs.push(id); item.name ||= name || undefined; item.ownerId ||= ownerId; extra.set(path, item); };
    artifacts.forEach((item) => link(item.objectPath, item.id, item.fileName, item.createdBy));
    chats.forEach((item) => link(item.objectPath, item.id, item.originalName));
    dossierItems.forEach((item) => { link(item.objectPath, item.id, item.originalName); link(item.renderedOverridePath, item.id, item.originalName); });
    [...steps, ...payments].forEach((item) => link(item.attachmentPath, item.id));
    return [
      ...objects.filter((item) => !SKIP.test(item.key)).map((item): Target => {
        const ids = Array.from(new Set((item.key.match(UUID) || []).map((id) => id.toLowerCase())));
        const owner = ids.map((id) => known.get(id)).find(Boolean);
        const more = extra.get(item.key);
        return { key: item.key, source: 'FILE', name: more?.name || item.key.split('/').pop()!.replace(/^[0-9a-f-]{36}-/i, ''), version: item.version, size: item.size, projectId: owner?.projectId, ownerId: more?.ownerId || owner?.ownerId, refs: [item.key, ...ids, ...(more?.refs || [])], read: () => this.minio.download(item.key) };
      }),
      ...documents.map((item): Target => {
        const text = formText(item.data);
        return { key: `document:${item.id}`, source: 'FORM', name: `Biểu mẫu: ${DOCUMENT_TITLES[item.type] || item.type}`, version: digest(text), size: Buffer.byteLength(text), projectId: item.projectId, ownerId: item.createdBy, refs: [item.id], read: async () => Buffer.from(text) };
      }),
    ];
  }

  // ── Chạy ──
  async start(trigger: 'MANUAL' | 'SCHEDULED', userId?: string) {
    if (this.running) throw new ConflictException('Đang có một lượt dò chạy');
    let release!: () => void;
    // Giữ chỗ ngay, trước mọi lệnh chờ, để hai yêu cầu cùng lúc không mở hai lượt.
    this.running = new Promise<void>((resolve) => { release = resolve; });
    try {
      const rules = await this.rules();
      const scan = await this.prisma.dlpScan.create({ data: { trigger, startedBy: userId } });
      void this.run(scan.id, rules).catch(async (error) => { console.warn('[OpenDLP] Lượt dò dừng:', error?.message); await this.prisma.dlpScan.update({ where: { id: scan.id }, data: { status: 'FAILED', error: String(error?.message || error).slice(0, 300), finishedAt: new Date() } }).catch(() => undefined); })
        .finally(() => { this.running = null; release(); });
      return scan;
    } catch (error) { this.running = null; release(); throw error; }
  }

  private async run(id: string, rules: Rule[]) {
    const rulesVersion = digest([this.options(rules), rules.map((rule) => [rule.code, rule.level])]);
    const targets = await this.targets();
    const seen = new Map((await this.prisma.dlpItem.findMany({ select: { id: true, key: true, version: true, rulesVersion: true, note: true, missingAt: true } })).map((item) => [item.key, item]));
    const count = { total: targets.length, scanned: 0, skipped: 0, flagged: 0, failed: 0 };
    const fresh: Finding[][] = [];
    const queue = targets.filter((target) => {
      const old = seen.get(target.key);
      const same = old && old.version === target.version && old.rulesVersion === rulesVersion && !old.missingAt && old.note !== 'ERROR';
      if (same) count.skipped += 1;
      return !same;
    });
    await this.prisma.dlpScan.update({ where: { id }, data: count });
    let failures = 0; let saved = Date.now();
    const work = async () => {
      for (let target = queue.shift(); target; target = queue.shift()) {
        if (this.stopping) throw new Error('Máy chủ đang tắt');
        try {
          const found = await this.inspect(target, rules, rulesVersion);
          count.scanned += 1; failures = 0;
          if (found.level >= 2) { count.flagged += 1; if (found.fresh) fresh.push(found.findings.filter((item) => item.level >= 2)); }
        } catch (error) {
          count.failed += 1; failures += 1;
          await this.store(target, rulesVersion, [], 'ERROR').catch(() => undefined);
          // Máy dò hoặc kho tệp đã hỏng thì dừng, không ghi lỗi cho mọi tệp còn lại.
          if (error instanceof ServiceUnavailableException && failures >= 5) { queue.length = 0; throw error; }
        }
        if (Date.now() - saved > 2000) { saved = Date.now(); await this.prisma.dlpScan.update({ where: { id }, data: count }); }
      }
    };
    await Promise.all(Array.from({ length: PARALLEL }, work));
    const present = new Set(targets.map((target) => target.key));
    const gone = [...seen.values()].filter((item) => !present.has(item.key) && !item.missingAt).map((item) => item.id);
    if (gone.length) await this.prisma.dlpItem.updateMany({ where: { id: { in: gone } }, data: { missingAt: new Date() } });
    await this.prisma.dlpScan.update({ where: { id }, data: { ...count, status: 'DONE', finishedAt: new Date() } });
    if (fresh.length) await this.guard.announce('dlp.sensitive_found', { count: fresh.length, sensitive: Array.from(new Set(fresh.flat().map((item) => item.label))).join(', ') });
  }

  private async inspect(target: Target, rules: Rule[], rulesVersion: string) {
    if (target.size > MAX_FILE) return this.store(target, rulesVersion, [], 'TOO_LARGE');
    const result = await this.scan(await target.read(), rules);
    return this.store(target, rulesVersion, result.findings, result.readable || target.size === 0 ? (result.truncated ? 'TRUNCATED' : null) : 'UNREADABLE');
  }

  private async store(target: Target, rulesVersion: string, findings: Finding[], note: string | null) {
    const level = findings.reduce((top, item) => Math.max(top, item.level), 0);
    const old = await this.prisma.dlpItem.findUnique({ where: { key: target.key } });
    const codes = (list: unknown) => (list as Finding[]).filter((item) => item.level >= 2).map((item) => `${item.code}:${item.distinct}`).sort().join();
    // Đã đánh dấu báo nhầm mà tệp có thêm dữ liệu khác thì phải xem lại.
    const fresh = note !== 'ERROR' && codes(findings) !== '' && codes(old?.findings || []) !== codes(findings);
    const data = {
      source: target.source, name: target.name.slice(0, 300), projectId: target.projectId || null, ownerId: target.ownerId || null, refs: target.refs, version: target.version, size: target.size, note, missingAt: null, scannedAt: new Date(),
      ...(note === 'ERROR' && old ? {} : { rulesVersion, level, findings: findings as unknown as Prisma.InputJsonValue }), ...(fresh ? { status: 'NEW', reviewedBy: null, reviewedAt: null, reviewNote: null } : {}),
    };
    await this.prisma.dlpItem.upsert({ where: { key: target.key }, create: { key: target.key, ...data, rulesVersion }, update: data });
    return { level, findings, fresh };
  }

  // ── Màn hình ──
  async overview() {
    const [scan, levels, open, unread] = await Promise.all([
      this.prisma.dlpScan.findFirst({ orderBy: { startedAt: 'desc' } }),
      this.prisma.dlpItem.groupBy({ by: ['level'], where: { missingAt: null, status: { not: 'FALSE_POSITIVE' } }, _count: true }),
      this.prisma.dlpItem.count({ where: { missingAt: null, level: { gte: 2 }, status: 'NEW' } }),
      this.prisma.dlpItem.count({ where: { missingAt: null, note: { in: ['UNREADABLE', 'TOO_LARGE', 'ERROR'] } } }),
    ]);
    let engine: string | null = null;
    if (this.url) engine = await this.call('/health').then((body) => body.engine).catch(() => null);
    return { installed: Boolean(this.url), engine, scanMinutes: Number(process.env.OPENDLP_SCAN_MINUTES ?? 60), scan, levels: Object.fromEntries([0, 1, 2, 3].map((level) => [level, levels.find((item) => item.level === level)?._count || 0])), open, unread };
  }

  async items(query: { level?: string; status?: string; code?: string; projectId?: string; q?: string; page?: string }) {
    const limit = 30; const page = Math.max(1, Number(query.page) || 1);
    const where: Prisma.DlpItemWhereInput = {
      missingAt: null,
      ...(query.status === 'UNREAD' ? { note: { in: ['UNREADABLE', 'TOO_LARGE', 'ERROR'] } } : { level: ['1', '2', '3'].includes(query.level || '') ? Number(query.level) : { gte: 2 }, ...(STATUSES.includes(query.status || '') ? { status: query.status } : {}) }),
      ...(query.projectId ? { projectId: query.projectId } : {}), ...(query.q?.trim() ? { name: { contains: query.q.trim().slice(0, 120), mode: 'insensitive' } } : {}),
      ...(query.code ? { findings: { array_contains: [{ code: query.code }] } } : {}),
    };
    const [rows, total] = await Promise.all([this.prisma.dlpItem.findMany({ where, orderBy: [{ level: 'desc' }, { scannedAt: 'desc' }, { id: 'asc' }], take: limit, skip: (page - 1) * limit }), this.prisma.dlpItem.count({ where })]);
    return { items: await this.decorate(rows), total, page, limit };
  }

  private async decorate(rows: DlpItem[]) {
    const ids = <T>(list: Array<T | null>) => Array.from(new Set(list.filter((item): item is T => item !== null)));
    const [projects, people] = await Promise.all([
      this.prisma.project.findMany({ where: { id: { in: ids(rows.map((row) => row.projectId)) } }, select: { id: true, tenDuAn: true } }),
      this.prisma.user.findMany({ where: { id: { in: ids(rows.flatMap((row) => [row.ownerId, row.reviewedBy])) } }, select: { id: true, name: true } }),
    ]);
    const name = new Map<string, string>([...projects.map((item): [string, string] => [item.id, item.tenDuAn]), ...people.map((item): [string, string] => [item.id, item.name])]);
    return rows.map(({ refs, key, version, rulesVersion, ...row }) => ({ ...row, project: name.get(row.projectId || '') || null, owner: name.get(row.ownerId || '') || null, reviewer: name.get(row.reviewedBy || '') || null }));
  }

  async review(userId: string, id: string, status: string, note?: string) {
    if (!STATUSES.includes(status)) throw new BadRequestException('Trạng thái không hợp lệ');
    if (status === 'FALSE_POSITIVE' && !note?.trim()) throw new BadRequestException('Hãy ghi lý do coi là báo nhầm');
    const { count } = await this.prisma.dlpItem.updateMany({ where: { id }, data: { status, reviewedBy: userId, reviewedAt: new Date(), reviewNote: note?.trim().slice(0, 500) || null } });
    if (!count) throw new NotFoundException('Không tìm thấy kết quả dò');
    return (await this.decorate([await this.prisma.dlpItem.findUniqueOrThrow({ where: { id } })]))[0];
  }
}
