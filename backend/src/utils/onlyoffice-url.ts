import { createHash, randomUUID } from 'node:crypto';

const uploadUuid = '[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
const immutableUploadPath = new RegExp(
  `^(?:lcnt/[^/]+/[^/]+/${uploadUuid}/[^/]+|payment/[^/]+/[^/]+/${uploadUuid}-[^/]+)$`,
  'i',
);

/**
 * Cấu hình chung cho mọi chỗ chỉ xem. `embedded` là trình xem nhẹ của OnlyOffice: không tải thanh công cụ soạn thảo,
 * tiện ích và bình luận nên mở nhanh hơn rõ rệt so với giao diện soạn thảo đầy đủ.
 */
export const OFFICE_VIEWER = {
  type: 'embedded',
  editorConfig: { mode: 'view', lang: 'vi', customization: {}, embedded: { toolbarDocked: 'top' } },
} as const;
/**
 * Trình xem không có nút tải, in và sao chép: việc tải đi qua nút của ứng dụng để nhật ký ghi được ai lấy tệp.
 * Chỉ là rào cản ở giao diện, không ngăn được chụp màn hình.
 */
export const VIEW_ONLY = { edit: false, review: false, comment: false, download: false, print: false, copy: false } as const;
export const officeBaseUrl = (): string => process.env.ONLYOFFICE_URL || '/onlyoffice';

function trimTrailingSlash(value: string): string {
  return value.replace(/\/+$/, '');
}

/**
 * URL mà DocumentServer dùng để gọi ngược về ứng dụng. APP_URL vẫn là URL
 * công khai cho trình duyệt; container OnlyOffice dùng mạng Docker nội bộ để
 * tránh NAT hairpin và time-out.
 */
export function getOnlyOfficeAppUrl(): string {
  return trimTrailingSlash(
    process.env.ONLYOFFICE_INTERNAL_APP_URL ||
      process.env.APP_URL ||
      'http://localhost:3001',
  );
}

export function getOnlyOfficeFileKey(objectPath: string): string {
  // Generated and older files can reuse the same storage path for new content.
  if (!immutableUploadPath.test(objectPath)) return randomUUID();

  return createHash('sha256')
    .update(JSON.stringify([process.env.APP_URL || getOnlyOfficeAppUrl(), objectPath]))
    .digest('hex');
}

export function toOnlyOfficeInternalUrl(value: string): string {
  const internalBase = process.env.ONLYOFFICE_INTERNAL_APP_URL;
  if (!internalBase) return value;
  const source = new URL(value);
  return `${trimTrailingSlash(internalBase)}${source.pathname}${source.search}`;
}

const maxSavedDocumentBytes = 50 * 1024 * 1024;

export function resolveOnlyOfficeSaveUrl(value: unknown): URL | undefined {
  if (typeof value !== 'string') return undefined;
  try {
    const publicBase = process.env.ONLYOFFICE_URL || '/onlyoffice';
    const internalValue = process.env.ONLYOFFICE_INTERNAL_URL;
    const internal = internalValue ? new URL(internalValue) : undefined;
    const bases: Array<{ url: URL; prefix: string }> = [];
    if (internal) bases.push({ url: internal, prefix: '' });
    if (publicBase.startsWith('/')) {
      for (const value of [process.env.APP_URL, process.env.ONLYOFFICE_INTERNAL_APP_URL]) {
        if (value) bases.push({ url: new URL(value), prefix: trimTrailingSlash(publicBase) });
      }
    } else {
      const external = new URL(publicBase);
      bases.push({ url: external, prefix: trimTrailingSlash(external.pathname) });
    }

    const candidate = new URL(value);
    if (!['http:', 'https:'].includes(candidate.protocol) || candidate.username
      || candidate.password || candidate.hash) return undefined;

    for (const { url, prefix } of bases) {
      if (candidate.origin !== url.origin) continue;
      const path = candidate.pathname.slice(prefix.length);
      if (!candidate.pathname.startsWith(prefix)
        || !/^\/cache\/files\/(?:[\w.-]+\/)+[\w.-]+$/.test(path)) continue;
      if (!internal) return candidate;
      return new URL(path + candidate.search, internal);
    }
  } catch {
    return undefined;
  }
}

export async function downloadOnlyOfficeSave(url: URL): Promise<Buffer> {
  const response = await fetch(url, {
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok || !response.body
      || Number(response.headers.get('content-length')) > maxSavedDocumentBytes) {
    await response.body?.cancel();
    throw new Error('Unable to download OnlyOffice document');
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
      size += chunk.value.byteLength;
      if (size > maxSavedDocumentBytes) {
        await reader.cancel();
        throw new Error('OnlyOffice document exceeds the allowed size');
      }
      chunks.push(chunk.value);
    }
    return Buffer.concat(chunks, size);
  } finally {
    reader.releaseLock();
  }
}
