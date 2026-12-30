import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { LeakGuard } from './leak-guard';
import { operationLabel } from './operation-labels';

export const LOG_SOURCES = { OPERATION: 'Thao tác', PROJECT: 'Dự án', CASE: 'Hồ sơ gói thầu', APPROVAL: 'Phê duyệt', CONFIG: 'Mẫu, quy trình', SECURITY: 'Bảo mật' } as const;
type Source = keyof typeof LOG_SOURCES;
export interface LogQuery { source?: string; userId?: string; projectId?: string; level?: string; from?: string; to?: string; q?: string; page?: number; limit?: number }
export interface LogRow { source: Source; id: string; at: Date; actorId: string | null; actor: string | null; action: string; summary: string | null; projectId: string | null; project: string | null; objectId: string | null; level: string; ip: string | null; details: any }

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
/** Đọc liên tục khi mở màn hình hoặc khi gõ, ghi lại chỉ làm loãng nhật ký. */
const NOISE = /^\/(health|notifications)\b|\/(live|preview|preview-live|preview-pdf|preview-pdf-with-attachment|simulate|validate)(\/|$)|^\/chat\/[^/]+\/read$/;
const SECRET = /pass|token|secret|otp|code2fa|mfa/i;

const FILE_LABELS: Record<string, string> = { VIEW: 'Mở xem tệp', DOWNLOAD: 'Tải tệp' };
const ACTIONS: Record<string, string> = {
  CREATE: 'Mở hồ sơ', ADJUST: 'Lập bản điều chỉnh', SAVE_DATA: 'Lưu biểu mẫu', RENDER: 'Tạo văn bản', EDIT_FILE: 'Sửa tay văn bản', REPLACE_FILE: 'Thay văn bản bằng tệp khác', ATTACH: 'Đính kèm tệp', DETACH: 'Gỡ tệp', COMPLETE: 'Hoàn thành bước', REOPEN: 'Mở lại để sửa',
  'dlp.sensitive_found': 'OpenDLP tìm thấy dữ liệu nhạy cảm', 'dlp.bulk_files': 'Cảnh báo: mở hoặc tải nhiều hồ sơ trong một giờ', SUBMIT: 'Trình duyệt', RESUBMIT: 'Trình lại', FORWARD: 'Thẩm định và chuyển tiếp', FINAL_APPROVE: 'Phê duyệt cuối', REJECT: 'Trả lại', RETURN: 'Trả lại', RECALL: 'Thu hồi', CANCEL: 'Hủy hồ sơ', RESYNC: 'Cập nhật dữ liệu nguồn', UPGRADE: 'Nâng cấp quy trình',
  TEMPLATE_VERSION: 'Thêm phiên bản mẫu Word', TEMPLATE_UPDATED: 'Đổi tên hoặc ngừng dùng mẫu', TEMPLATE_ATTACHED: 'Gắn mẫu vào quy trình', FIELD_SAVED: 'Lưu trường dữ liệu', WORKFLOW_CREATED: 'Tạo quy trình', DRAFT_SAVED: 'Lưu nháp quy trình', DRAFT_RESTORED: 'Khôi phục bản nháp', DECISION_RECORDED: 'Ghi quyết định nghiệp vụ', PRESET_IMPORTED: 'Nhập bộ khởi tạo', RELEASE_PUBLISHED: 'Phát hành quy trình', ACTIVATED: 'Đưa vào sử dụng', DEACTIVATED: 'Kết thúc hiệu lực', FLAG_SET: 'Đổi cờ tính năng', UPSTREAM_MERGED: 'Nhận bản chuẩn mới',
};

@Injectable()
export class OperationLogsService {
  constructor(private readonly prisma: PrismaService, private readonly guard: LeakGuard) {}

  /** Ghi sau khi đã trả lời người dùng; lỗi ghi nhật ký không làm hỏng thao tác. */
  middleware() {
    return (req: any, res: any, next: () => void) => {
      const start = Date.now();
      let failure: { message?: string; code?: string } = {};
      const send = res.json.bind(res);
      res.json = (body: any) => {
        if (res.statusCode >= 400 && body && typeof body === 'object') failure = { message: Array.isArray(body.message) ? body.message.join('; ') : body.message, code: body.code };
        return send(body);
      };
      res.on('finish', () => { void this.record(req, res, Date.now() - start, failure).catch((error) => console.warn('[OperationLog] Không ghi được nhật ký:', error?.code || error?.name)); });
      next();
    };
  }

  private async record(req: any, res: any, durationMs: number, failure: { message?: string; code?: string }) {
    const path = String(req.originalUrl || req.url).split('?')[0].replace(/^\/api(?=\/)/, '').slice(0, 300);
    const write = !['GET', 'HEAD', 'OPTIONS'].includes(req.method);
    const status = res.statusCode as number;
    const userId = req.user?.sub || req.user?.id || null;
    const { use, files: served } = this.guard.classify(req, res, path);
    // Mọi lỗi máy chủ đều ghi. Còn lại chỉ ghi việc làm thay đổi dữ liệu, xem hoặc tải tệp và bị từ chối quyền.
    if (status < 500 && ((write && NOISE.test(path)) || !(write || use || status === 403 || status === 429))) return;
    if (use === 'VIEW' && this.guard.repeated(userId, String(req.originalUrl || req.url))) return;
    const body = req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body) ? req.body : {};
    const changes = body.changes && typeof body.changes === 'object' ? Object.keys(body.changes) : [];
    const fields = [...Object.keys(body), ...changes].filter((key) => key !== 'changes' && !SECRET.test(key)).slice(0, 60);
    const files = [req.file, ...(Array.isArray(req.files) ? req.files : [])].filter((file) => file?.originalname).map((file) => Buffer.from(file.originalname, 'latin1').toString('utf8').slice(0, 200));
    const objectId = UUID.exec(path)?.[0] || null;
    // Tra cứu lỗi thì vẫn phải ghi lượt tải.
    const found = use ? await this.guard.sensitive(objectId, req.query?.path).catch(() => ({})) : {};
    const details = { ...(use ? { file: use } : {}), ...found, ...(served && !files.length ? { files: served } : {}), ...(fields.length ? { fields } : {}), ...(files.length ? { files } : {}), ...(typeof body.action === 'string' ? { action: body.action.slice(0, 40) } : {}), ...(failure.code ? { code: failure.code } : {}) };
    const template = req.route?.path ? `${req.baseUrl || ''}${req.route.path}`.replace(/^\/api(?=\/)/, '') : null;
    const ip = String(req.ip || '').slice(0, 64) || null;
    const userAgent = String(req.headers['user-agent'] || '').slice(0, 300) || null;
    const saved = await this.prisma.operationLog.create({
      data: {
        userId, method: req.method, path, route: typeof template === 'string' ? template.slice(0, 300) : null, objectId, status, durationMs,
        sourceIp: ip, userAgent,
        message: failure.message ? String(failure.message).slice(0, 500) : null, ...(Object.keys(details).length ? { details: details as Prisma.InputJsonValue } : {}),
      },
    });
    const row = { at: saved.createdAt, user: { id: userId, email: req.user?.email }, ip, action: FILE_LABELS[use || ''] || operationLabel(req.method, path), method: req.method, path, objectId: saved.objectId, status, file: use, files: files.length ? files : served, userAgent, ...found };
    const results = await Promise.allSettled([this.guard.feed(row), use ? this.guard.watch(row) : undefined]);
    for (const result of results) if (result.status === 'rejected') console.warn('[OperationLog] Không đẩy được nhật ký hoặc cảnh báo:', result.reason?.code || result.reason?.name);
  }

  private union(): Prisma.Sql {
    return Prisma.sql`
      SELECT 'OPERATION' AS source, log.id::text AS id, log.created_at AS at, log.user_id AS actor_id, NULL::text AS actor, log.method || ' ' || log.path AS action, log.message AS summary,
        COALESCE(own.id, item.project_id, doc.project_id, lcnt.project_id, pay.project_id) AS project_id, log.object_id AS object_id,
        CASE WHEN log.status >= 500 THEN 'error' WHEN log.status >= 400 OR log.details->>'sensitive_level' = '3' THEN 'warning' ELSE 'info' END AS level, log.source_ip AS ip,
        jsonb_build_object('status', log.status, 'durationMs', log.duration_ms, 'route', log.route, 'userAgent', log.user_agent) || COALESCE(log.details, '{}'::jsonb) AS details
      FROM operation_logs log
      LEFT JOIN projects own ON own.id = log.object_id LEFT JOIN wf_cases item ON item.id = log.object_id LEFT JOIN documents doc ON doc.id = log.object_id
      LEFT JOIN contractor_selections lcnt ON lcnt.id = log.object_id LEFT JOIN payments pay ON pay.id = log.object_id
      UNION ALL SELECT 'PROJECT', id, created_at, user_id, NULL, action, message, project_id, NULL, 'info', NULL, jsonb_build_object('step', step_key) FROM project_logs
      UNION ALL SELECT 'CASE', event.id::text, event.created_at, event.actor_id, event.actor_name, event.action, concat_ws(' — ', item.title, event.reason), item.project_id, event.case_id, 'info', NULL,
        jsonb_build_object('step', event.step_key, 'from', event.from_status, 'to', event.to_status, 'payload', event.payload) FROM wf_events event JOIN wf_cases item ON item.id = event.case_id
      UNION ALL SELECT 'CONFIG', id::text, created_at, actor_id, actor_name, action, reason, NULL, target_id, 'info', NULL, jsonb_build_object('target', target, 'after', after) FROM wf_config_events
      UNION ALL SELECT 'APPROVAL', rev.id, rev.created_at, rev.actor_id, NULL, rev.action, concat_ws(' — ', dossier.title, rev.comment), dossier.project_id, rev.dossier_id, 'info', NULL,
        jsonb_build_object('fromVersion', rev.from_version, 'toVersion', rev.to_version) FROM approval_dossier_revisions rev JOIN approval_dossiers dossier ON dossier.id = rev.dossier_id
      UNION ALL SELECT 'SECURITY', id, occurred_at, actor_id, NULL, action, target_account, NULL, NULL, CASE severity WHEN 'crit' THEN 'error' ELSE severity END, source_ip, jsonb_build_object('eventType', event_type, 'device', device, 'alertType', alert_type) || COALESCE(CASE jsonb_typeof(details) WHEN 'object' THEN details END, '{}'::jsonb) FROM security_audit_logs`;
  }

  private filters(query: LogQuery): Prisma.Sql {
    const where: Prisma.Sql[] = [Prisma.sql`TRUE`];
    const date = (value: string | undefined, end: boolean) => { if (!value) return null; const parsed = new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T${end ? '23:59:59.999' : '00:00:00'}+07:00` : value); return Number.isNaN(parsed.getTime()) ? null : parsed; };
    const from = date(query.from, false); const to = date(query.to, true);
    if (query.source && query.source in LOG_SOURCES) where.push(Prisma.sql`log.source = ${query.source}`);
    if (query.userId) where.push(Prisma.sql`log.actor_id = ${query.userId}`);
    if (query.projectId) where.push(Prisma.sql`log.project_id = ${query.projectId}`);
    if (query.level === 'problem') where.push(Prisma.sql`log.level <> 'info'`);
    if (from) where.push(Prisma.sql`log.at >= ${from}`);
    if (to) where.push(Prisma.sql`log.at <= ${to}`);
    const text = query.q?.trim().slice(0, 120);
    if (text) {
      const like = `%${text.replace(/[\\%_]/g, '\\$&')}%`;
      // Người đọc gõ tên thao tác tiếng Việt, trong khi bảng gốc lưu mã.
      const codes = Object.entries(ACTIONS).filter(([, label]) => label.toLocaleLowerCase('vi').includes(text.toLocaleLowerCase('vi'))).map(([code]) => code);
      where.push(Prisma.sql`(log.action ILIKE ${like} OR log.summary ILIKE ${like} OR person.name ILIKE ${like} OR person.email ILIKE ${like} OR log.actor ILIKE ${like} OR project.ten_du_an ILIKE ${like} OR log.object_id = ${text} ${codes.length ? Prisma.sql`OR log.action IN (${Prisma.join(codes)})` : Prisma.empty})`);
    }
    return Prisma.join(where, ' AND ');
  }

  async list(query: LogQuery): Promise<{ items: LogRow[]; total: number; page: number; limit: number }> {
    const limit = Math.min(10_000, Math.max(1, Number(query.limit) || 50));
    const page = Math.max(1, Number(query.page) || 1);
    const joins = Prisma.sql`FROM (${this.union()}) log LEFT JOIN users person ON person.id = log.actor_id LEFT JOIN projects project ON project.id = log.project_id WHERE ${this.filters(query)}`;
    const [rows, [{ total }]] = await Promise.all([
      this.prisma.$queryRaw<any[]>`SELECT log.source, log.id, log.at, log.actor_id AS "actorId", COALESCE(person.name, log.actor) AS actor, log.action, log.summary, log.project_id AS "projectId", project.ten_du_an AS project, log.object_id AS "objectId", log.level, log.ip, log.details ${joins} ORDER BY log.at DESC, log.source, log.id DESC LIMIT ${limit} OFFSET ${(page - 1) * limit}`,
      this.prisma.$queryRaw<Array<{ total: number }>>`SELECT count(*)::int AS total ${joins}`,
    ]);
    return { items: rows.map((row) => ({ ...row, action: this.label(row) })), total, page, limit };
  }

  private label(row: LogRow): string {
    if (row.source === 'OPERATION') {
      const space = row.action.indexOf(' ');
      const label = operationLabel(row.action.slice(0, space), row.action.slice(space + 1));
      const step = row.details?.action && ACTIONS[row.details.action];
      if (step) return `${label}: ${step}`;
      const file = FILE_LABELS[row.details?.file];
      return file ? `${file}${row.actorId ? '' : ' (trình xem lấy nội dung)'}` : label;
    }
    return ACTIONS[row.action] || row.action;
  }

  async options() {
    const [users, projects] = await Promise.all([
      this.prisma.user.findMany({ select: { id: true, name: true, email: true }, orderBy: { name: 'asc' } }),
      this.prisma.project.findMany({ select: { id: true, tenDuAn: true }, orderBy: { tenDuAn: 'asc' } }),
    ]);
    return { sources: Object.entries(LOG_SOURCES).map(([code, label]) => ({ code, label })), users, projects };
  }

  async csv(query: LogQuery): Promise<Buffer> {
    const { items } = await this.list({ ...query, page: 1, limit: 10_000 });
    // Ô bắt đầu bằng = + - @ sẽ bị Excel coi là công thức.
    const cell = (value: unknown) => { const text = String(value ?? '').replace(/\r?\n/g, ' '); return `"${(/^[=+\-@\t]/.test(text) ? `'${text}` : text).replace(/"/g, '""')}"`; };
    const time = new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'medium' });
    const rows = items.map((item) => [time.format(item.at), LOG_SOURCES[item.source], item.actor, item.action, item.summary, item.project, { info: 'Bình thường', warning: 'Bị từ chối', error: 'Lỗi' }[item.level] || item.level, item.ip, item.objectId]);
    return Buffer.from(`\uFEFF${[['Thời gian', 'Nguồn', 'Người thực hiện', 'Thao tác', 'Nội dung', 'Dự án', 'Mức', 'Địa chỉ IP', 'Mã đối tượng'], ...rows].map((row) => row.map(cell).join(',')).join('\r\n')}`, 'utf8');
  }
}
