import { Injectable } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { MinioService } from '../../minio/minio.service';
import { conflict } from './common';

/** Kho tệp chỉ ghi khóa mới. Mỗi lần đọc đều đối chiếu mã băm đã lưu. */
@Injectable()
export class WorkflowStore {
  private readonly cache = new Map<string, Buffer>();
  constructor(private readonly minio: MinioService) {}

  async put(prefix: string, extension: string, buffer: Buffer, mime: string): Promise<{ objectPath: string; sha256: string; size: number }> {
    const objectPath = `workflow/${prefix}/${randomUUID()}.${extension}`;
    await this.minio.upload(objectPath, buffer, mime);
    return { objectPath, sha256: createHash('sha256').update(buffer).digest('hex'), size: buffer.length };
  }

  async get(objectPath: string, sha256: string): Promise<Buffer> {
    const buffer = await this.minio.download(objectPath).catch(() => { throw conflict('FILE_MISSING', 'Không đọc được tệp đã lưu trong kho'); });
    if (createHash('sha256').update(buffer).digest('hex') !== sha256) throw conflict('FILE_HASH_MISMATCH', 'Tệp trong kho không khớp mã băm đã lưu. Không dùng tệp này');
    return buffer;
  }

  /** Bộ nhớ đệm mẫu theo mã băm nên đổi mẫu của dự án này không ảnh hưởng dự án khác. */
  async template(objectPath: string, sha256: string): Promise<Buffer> {
    const cached = this.cache.get(sha256);
    if (cached) return cached;
    const buffer = await this.get(objectPath, sha256);
    if (this.cache.size >= 40) this.cache.delete(this.cache.keys().next().value!);
    this.cache.set(sha256, buffer);
    return buffer;
  }

  /** Chỉ dọn tệp vừa tạo trong một lệnh thất bại, chưa có bản ghi nào trỏ tới. */
  async discard(paths: string[]): Promise<void> {
    await Promise.all(paths.map((path) => this.minio.delete(path).catch(() => undefined)));
  }
}
