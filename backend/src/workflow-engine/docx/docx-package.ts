import * as AdmZip from 'adm-zip';
import { createHash } from 'node:crypto';
import { inflateRawSync } from 'node:zlib';
import { attr, findAll, parseXml } from './xml-tree';

export const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export const DOCX_LIMITS = {
  packageBytes: 25 * 1024 * 1024,
  entries: 2_000,
  entryBytes: 40 * 1024 * 1024,
  expandedBytes: 120 * 1024 * 1024,
};

export class DocxRejected extends Error {
  constructor(readonly code: string, message: string) { super(message); }
}

export type DocxParts = Map<string, Buffer>;

export const sha256 = (value: Buffer | string) => createHash('sha256').update(value).digest('hex');

/**
 * Giải nén có trần cứng. Kích thước ghi trong ZIP không được tin: inflate bị
 * chặn bởi maxOutputLength nên tệp khai gian vẫn dừng đúng giới hạn.
 */
/** `ownOutput`: tệp do hệ thống vừa dựng từ mẫu có sẵn và chỉ đọc chữ, nên không cần xét nội dung nhúng. */
export function readDocxPackage(buffer: Buffer, ownOutput = false): DocxParts {
  if (buffer.length > DOCX_LIMITS.packageBytes) {
    throw new DocxRejected('DOCX_TOO_LARGE', 'Tệp Word vượt quá 25 MB');
  }
  if (buffer.subarray(0, 4).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0]))) {
    throw new DocxRejected('DOCX_ENCRYPTED_OR_LEGACY', 'Tệp đang đặt mật khẩu hoặc là định dạng .doc cũ. Hãy lưu lại thành .docx không mật khẩu');
  }
  if (!buffer.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))) {
    throw new DocxRejected('DOCX_BAD_TYPE', 'Nội dung tệp không phải DOCX');
  }
  let entries: AdmZip.IZipEntry[];
  try {
    entries = new AdmZip(buffer).getEntries();
  } catch {
    throw new DocxRejected('DOCX_CORRUPT', 'Gói DOCX bị hỏng');
  }
  if (entries.length > DOCX_LIMITS.entries) {
    throw new DocxRejected('DOCX_TOO_MANY_PARTS', 'Gói DOCX có quá nhiều thành phần');
  }
  const parts: DocxParts = new Map();
  const seen = new Set<string>();
  let expanded = 0;
  for (const entry of entries) {
    const name = entry.entryName;
    if (name.includes('\\') || name.startsWith('/') || name.includes('\0') || /(^|\/)\.\.(\/|$)/.test(name) || /^[a-z]:/i.test(name)) {
      throw new DocxRejected('DOCX_BAD_PATH', 'Gói DOCX chứa đường dẫn không hợp lệ');
    }
    if (entry.isDirectory) continue;
    if (seen.has(name.toLowerCase())) {
      throw new DocxRejected('DOCX_DUPLICATE_PART', `Gói DOCX có thành phần trùng: ${name}`);
    }
    seen.add(name.toLowerCase());
    if ((entry.header as any).flags & 1) {
      throw new DocxRejected('DOCX_ENCRYPTED_OR_LEGACY', 'Gói DOCX bị mã hóa');
    }
    const compressed = entry.getCompressedData();
    const budget = Math.min(DOCX_LIMITS.entryBytes, DOCX_LIMITS.expandedBytes - expanded);
    let data: Buffer;
    if (entry.header.method === 0) data = compressed;
    else if (entry.header.method === 8) {
      try {
        data = budget > 0 ? inflateRawSync(compressed, { maxOutputLength: budget }) : Buffer.alloc(1);
      } catch (error: any) {
        throw error?.code === 'ERR_BUFFER_TOO_LARGE'
          ? new DocxRejected('DOCX_EXPANDS_TOO_LARGE', 'DOCX vượt quá giới hạn giải nén an toàn')
          : new DocxRejected('DOCX_CORRUPT', `Không giải nén được ${name}`);
      }
    } else throw new DocxRejected('DOCX_CORRUPT', 'Kiểu nén không được hỗ trợ');
    if (data.length > budget) {
      throw new DocxRejected('DOCX_EXPANDS_TOO_LARGE', 'DOCX vượt quá giới hạn giải nén an toàn');
    }
    expanded += data.length;
    parts.set(name, Buffer.from(data));
  }
  if (!ownOutput) assertSafeContent(parts);
  return parts;
}

function assertSafeContent(parts: DocxParts): void {
  const contentTypes = parts.get('[Content_Types].xml')?.toString('utf8');
  if (!contentTypes || !parts.has('word/document.xml')) {
    throw new DocxRejected('DOCX_BAD_TYPE', 'Gói không có cấu trúc của tài liệu Word');
  }
  if (/macroEnabled|vbaProject/i.test(contentTypes)) {
    throw new DocxRejected('DOCX_MACRO', 'Tệp Word có macro không được chấp nhận');
  }
  if (!contentTypes.includes('wordprocessingml.document.main+xml')) {
    throw new DocxRejected('DOCX_BAD_TYPE', 'Chỉ nhận tài liệu DOCX, không nhận tệp mẫu .dotx');
  }
  for (const [name, data] of parts) {
    if (/vbaProject|vbaData|(^|\/)activeX\/|(^|\/)embeddings\/|\.(exe|dll|js|vbs|bat|cmd|ps1|scr|jar|html?|mht)$/i.test(name)) {
      throw new DocxRejected('DOCX_ACTIVE_CONTENT', `Tệp chứa nội dung nhúng không được phép: ${name}`);
    }
    if (!/\.(xml|rels)$/i.test(name)) continue;
    let tree;
    try {
      tree = parseXml(data.toString('utf8'));
    } catch (error: any) {
      throw new DocxRejected('DOCX_BAD_XML', `${name}: ${error.message}`);
    }
    if (!name.endsWith('.rels')) continue;
    for (const relation of findAll(tree, 'Relationship')) {
      const type = attr(relation, 'Type') || '';
      const target = attr(relation, 'Target') || '';
      if (/\/(aFChunk|oleObject|control|vbaProject|subDocument|frame)$/i.test(type)) {
        throw new DocxRejected('DOCX_ACTIVE_CONTENT', 'Tệp chứa nội dung nhúng hoặc liên kết không được phép');
      }
      if (attr(relation, 'TargetMode') !== 'External') continue;
      // Word không tự mở siêu liên kết; mọi quan hệ ngoài khác đều có thể bị tải tự động. about:blank là liên kết rỗng do dán chữ từ web.
      if (!/\/hyperlink$/i.test(type) || !/^(https?:|mailto:|about:blank$)/i.test(target)) {
        throw new DocxRejected('DOCX_EXTERNAL_LINK', 'Tệp có liên kết tới tài nguyên ngoài không được phép');
      }
    }
  }
}

export function writeDocxPackage(parts: DocxParts): Buffer {
  const zip = new AdmZip();
  for (const [name, data] of parts) zip.addFile(name, data);
  return zip.toBuffer();
}
