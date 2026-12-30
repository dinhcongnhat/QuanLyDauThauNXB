import { appendFile } from 'node:fs/promises';
import { join } from 'node:path';
import { CallHandler, ExecutionContext, HttpException, Injectable, NestInterceptor, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { SecurityAuditService } from '../auth/security-audit.service';
import { PrismaService } from '../prisma/prisma.service';

export type FileUse = 'DOWNLOAD' | 'VIEW';
export interface FeedRow { at: Date; user: { id: string | null; email?: string | null }; ip: string | null; action: string; method: string; path: string; objectId: string | null; status: number; file?: FileUse; files?: string[]; userAgent: string | null; sensitive?: string; sensitive_level?: string }

const HOUR = 3_600_000;
const FILE_TYPE = /^(application\/(pdf|zip|msword|octet-stream|vnd\.)|image\/)/i;
/** Những đường dẫn trả tệp hoặc trả liên kết mở tệp. Chỉ dùng để chặn người đã vượt ngưỡng. */
const FILE_PATH = /\/(download[^/]*|onlyoffice-config|file|content|url|preview[^/]*|khai-toan-attachment|artifacts\/[^/]+)$/;
const limit = (name: string, fallback: number) => { const value = Number(process.env[name] ?? fallback); return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0; };

/** Chống thất thoát tệp: nhận ra lượt xem và tải, cảnh báo khi lấy hàng loạt, và đẩy nhật ký ra tệp cho Wazuh đọc. */
@Injectable()
export class LeakGuard implements NestInterceptor, OnModuleInit, OnModuleDestroy {
  private readonly alerted = new Map<string, number>();
  private readonly viewed = new Map<string, number>();
  private timer?: NodeJS.Timeout;

  constructor(private readonly prisma: PrismaService, private readonly audit: SecurityAuditService) {}

  async onModuleInit() {
    if (!process.env.OPERATION_LOG_DIR) return;
    const run = () => this.prepare().catch((error) => console.error('[LeakGuard] Không tạo được tệp nhật ký:', error?.code || error?.message));
    await run();
    this.timer = setInterval(run, HOUR); this.timer.unref();
  }
  onModuleDestroy() { clearInterval(this.timer); }

  private file(dir: string, at: Date) { return join(dir, `qldt-${at.toISOString().slice(0, 10)}.json`); }

  /** Tạo sẵn tệp của hôm nay và ngày mai. Wazuh chỉ đọc phần ghi sau lúc nó thấy tệp, nên tệp phải có trước dòng đầu tiên. */
  async prepare(now = new Date()) {
    const dir = process.env.OPERATION_LOG_DIR;
    if (dir) for (const at of [now, new Date(now.getTime() + 24 * HOUR)]) await appendFile(this.file(dir, at), '', { mode: 0o640 });
  }

  classify(req: any, res: any, path: string): { use?: FileUse; files?: string[] } {
    if (res.statusCode >= 400) return {};
    const disposition = String(res.getHeader('Content-Disposition') || '');
    const encoded = /filename\*=UTF-8''([^;]+)/i.exec(disposition)?.[1];
    let files: string[] | undefined;
    try { files = encoded ? [decodeURIComponent(encoded).slice(0, 200)] : undefined; } catch { files = undefined; }
    if (/^attachment/i.test(disposition) || (req.method === 'GET' && /\/file\/url$/.test(path))) return { use: 'DOWNLOAD', files };
    if (req.method === 'GET' && (/\/onlyoffice-config$/.test(path) || FILE_TYPE.test(String(res.getHeader('Content-Type') || '')))) return { use: 'VIEW', files };
    return {};
  }

  /** Trình duyệt tải PDF theo từng đoạn, nên một lần xem chỉ ghi một dòng trong năm phút. */
  repeated(userId: string | null, url: string): boolean {
    const now = Date.now();
    if (this.viewed.size > 5000) for (const [key, at] of this.viewed) if (now - at > 300_000) this.viewed.delete(key);
    const key = `${userId}|${url}`;
    const seen = now - (this.viewed.get(key) || 0) < 300_000;
    if (!seen) this.viewed.set(key, now);
    return seen;
  }

  /** OpenDLP đã tìm thấy gì trong tệp vừa được lấy. Bỏ qua mức thấp và những tệp đã đánh dấu báo nhầm. */
  async sensitive(objectId: string | null, objectPath?: unknown): Promise<{ sensitive?: string; sensitive_level?: string }> {
    const refs = [objectId, typeof objectPath === 'string' ? objectPath : null].filter((item): item is string => Boolean(item));
    if (!refs.length) return {};
    const rows = await this.prisma.dlpItem.findMany({ where: { refs: { hasSome: refs }, level: { gte: 2 }, status: { not: 'FALSE_POSITIVE' }, missingAt: null }, select: { level: true, findings: true }, take: 50 });
    if (!rows.length) return {};
    const labels = new Set(rows.flatMap((row) => (row.findings as Array<{ label: string; level: number }>).filter((item) => item.level >= 2).map((item) => item.label)));
    return { sensitive: Array.from(labels).join(', '), sensitive_level: String(Math.max(...rows.map((row) => row.level))) };
  }

  /** Sự kiện do hệ thống tự tạo, không gắn với người dùng nào. */
  async announce(action: string, extra: Record<string, unknown>) {
    await this.audit.log({ eventType: 'ALERT', action, severity: 'warning', sourceIp: '127.0.0.1', targetAccount: 'system', alertType: action.split('.')[1], details: extra });
    await this.feed({ at: new Date(), user: { id: null }, ip: null, action, method: 'SYSTEM', path: '', objectId: null, status: 200, userAgent: null }, extra);
  }

  private async used(userId: string): Promise<number> {
    const [{ total }] = await this.prisma.$queryRaw<Array<{ total: number }>>(Prisma.sql`
      SELECT count(DISTINCT COALESCE(object_id, path || COALESCE(details->>'files', '')))::int AS total FROM operation_logs
      WHERE user_id = ${userId} AND created_at > ${new Date(Date.now() - HOUR)} AND details->>'file' IS NOT NULL`);
    return total;
  }

  /** Ghi một cảnh báo mỗi giờ cho mỗi người khi số hồ sơ khác nhau đã mở hoặc tải vượt ngưỡng. */
  async watch(row: FeedRow) {
    const threshold = limit('DLP_ALERT_FILES_PER_HOUR', 40);
    const userId = row.user.id;
    if (!threshold || !userId || Date.now() - (this.alerted.get(userId) || 0) < HOUR) return;
    const total = await this.used(userId);
    if (total < threshold || Date.now() - (this.alerted.get(userId) || 0) < HOUR) return;
    this.alerted.set(userId, Date.now());
    const person = await this.prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
    await this.audit.log({ eventType: 'ALERT', action: 'dlp.bulk_files', severity: 'warning', sourceIp: row.ip || undefined, targetAccount: person?.email || userId, actorId: userId, alertType: 'bulk_files', details: { files: total, threshold, windowMinutes: 60 } });
    await this.feed({ ...row, user: { id: userId, email: person?.email }, action: 'dlp.bulk_files', file: undefined, files: undefined, sensitive: undefined, sensitive_level: undefined }, { count: total, threshold });
  }

  async intercept(context: ExecutionContext, next: CallHandler) {
    const max = limit('DLP_BLOCK_FILES_PER_HOUR', 0);
    if (max && context.getType() === 'http') {
      const req = context.switchToHttp().getRequest();
      const userId = req.user?.sub || req.user?.id;
      if (userId && req.method === 'GET' && FILE_PATH.test(String(req.path)) && (await this.used(userId)) >= max) {
        throw new HttpException({ statusCode: 429, code: 'FILE_LIMIT', message: `Bạn đã mở hoặc tải ${max} hồ sơ trong một giờ. Hãy thử lại sau, hoặc báo quản trị viên nếu cần lấy nhiều tệp` }, 429);
      }
    }
    return next.handle();
  }

  /** Mỗi dòng một JSON, mỗi ngày một tệp. Tránh tên `action` và `status` vì Wazuh giữ riêng, luật dùng chúng sẽ không nạp được. Không có OPERATION_LOG_DIR thì không ghi. */
  async feed(row: FeedRow, extra: Record<string, unknown> = {}) {
    const dir = process.env.OPERATION_LOG_DIR;
    if (!dir) return;
    const { at, user, ip, userAgent, objectId, action, status, ...rest } = row;
    const line = { app: 'qldt', time: at.toISOString(), event: action, ...rest, http_status: String(status), object_id: objectId, user_id: user.id, user_email: user.email || undefined, srcip: ip || undefined, user_agent: userAgent, ...extra };
    await appendFile(this.file(dir, at), `${JSON.stringify(line)}\n`, { mode: 0o640 });
  }
}
