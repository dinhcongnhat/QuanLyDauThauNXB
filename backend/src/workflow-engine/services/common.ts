import { HttpException } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { Issue, Manifest, WorkflowDraft } from '../core/types';

export interface Actor {
  id: string;
  name: string;
  email: string;
  isAdmin: boolean;
  isContractor: boolean;
  permissions: Set<string>;
  correlationId: string;
}
export type Tx = Prisma.TransactionClient;

type ErrorExtra = Partial<Pick<Issue, 'stepKey' | 'fieldKey' | 'occurrenceId'>> & { issues?: unknown[]; details?: unknown };

/** Lỗi nghiệp vụ có mã ổn định để giao diện chỉ đúng chỗ cần sửa. */
export class WorkflowError extends HttpException {
  constructor(status: number, readonly code: string, message: string, extra: ErrorExtra = {}) {
    super({ statusCode: status, code, message, ...extra, correlationId: randomUUID() }, status);
  }
}
export const badRequest = (code: string, message: string, extra?: ErrorExtra) => new WorkflowError(400, code, message, extra);
export const forbidden = (message: string, code = 'FORBIDDEN') => new WorkflowError(403, code, message);
export const notFound = (message = 'Không tìm thấy dữ liệu trong phạm vi của bạn') => new WorkflowError(404, 'NOT_FOUND', message);
export const conflict = (code: string, message: string, extra?: ErrorExtra) => new WorkflowError(409, code, message, extra);
export const invalid = (code: string, message: string, extra?: ErrorExtra) => new WorkflowError(422, code, message, extra);
export const stale = () => conflict('REVISION_CONFLICT', 'Dữ liệu đã được người khác cập nhật. Tải lại để xem bản mới nhất');

/** JSON có thứ tự khóa cố định để cùng nội dung luôn cho cùng mã băm. */
export function canonical(value: any): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map((item) => canonical(item)).join(',')}]`;
  return `{${Object.keys(value).filter((key) => value[key] !== undefined).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
}
export const hashOf = (value: unknown) => createHash('sha256').update(canonical(value)).digest('hex');
export const json = (value: unknown) => JSON.parse(JSON.stringify(value ?? null)) as Prisma.InputJsonValue;
export const isUniqueError = (error: any) => error?.code === 'P2002';

export async function lock(tx: Tx, key: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
}
export const TX = { maxWait: 10_000, timeout: 30_000 };

export function toDraft(manifest: Manifest): WorkflowDraft {
  const { workspace, workflowId, workflowCode, rendererVersion, templates, ...draft } = manifest;
  return draft;
}

export const requireText = (value: unknown, code: string, message: string, max = 2_000): string => {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text) throw badRequest(code, message);
  if (text.length > max) throw badRequest(code, 'Nội dung quá dài');
  return text;
};

export const safeName = (value: string) => value.normalize('NFC').replace(/[\u0000-\u001f\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 150) || 'tai-lieu';
