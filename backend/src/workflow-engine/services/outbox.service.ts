import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { NotificationType } from '@prisma/client';
import { NotificationService } from '../../notifications/notification.service';
import { PrismaService } from '../../prisma/prisma.service';
import { json, Tx } from './common';

export interface Notice { userId: string; type: NotificationType; title: string; message: string; link: string }

/** Thông báo chỉ gửi sau khi giao dịch chuyển bước đã ghi xong, mỗi sự kiện một lần. */
@Injectable()
export class WorkflowOutbox implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(WorkflowOutbox.name);
  private timer?: ReturnType<typeof setInterval>;
  private running: Promise<number> | null = null;

  constructor(private readonly prisma: PrismaService, private readonly notifications: NotificationService) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test' || process.env.DISABLE_LIFECYCLE_WORKER === 'true') return;
    this.timer = setInterval(() => this.kick(), 15_000);
    this.timer.unref();
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  add(tx: Tx, dedupeKey: string, notice: Notice) {
    return tx.wfOutbox.createMany({ data: [{ dedupeKey, kind: 'NOTIFY', payload: json(notice) }], skipDuplicates: true });
  }

  kick(): void {
    void this.drain().catch((error) => this.logger.error(`Không xử lý được hàng chờ thông báo: ${error?.message}`));
  }

  drain(): Promise<number> {
    this.running ??= this.work().finally(() => { this.running = null; });
    return this.running;
  }

  private async work(): Promise<number> {
    let done = 0;
    for (;;) {
      // Giữ khóa dòng trong lúc gửi nên hai tiến trình không gửi cùng một sự kiện.
      const handled = await this.prisma.$transaction(async (tx) => {
        const [row] = await tx.$queryRaw<Array<{ id: string; dedupe_key: string; payload: any; attempts: number }>>`
          SELECT id, dedupe_key, payload, attempts FROM wf_outbox
          WHERE processed_at IS NULL AND available_at <= (now() AT TIME ZONE 'UTC') AND attempts < 10
          ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED`;
        if (!row) return false;
        const notice = row.payload as Notice;
        try {
          const sent = await this.prisma.notification.count({ where: { userId: notice.userId, metadata: { path: ['workflowEvent'], equals: row.dedupe_key } } });
          if (!sent) await this.notifications.create(notice.userId, { ...notice, metadata: { workflowEvent: row.dedupe_key } });
          await this.notifications.emitApprovalCount(notice.userId);
          await tx.wfOutbox.update({ where: { id: row.id }, data: { processedAt: new Date(), attempts: { increment: 1 } } });
        } catch (error: any) {
          await tx.wfOutbox.update({ where: { id: row.id }, data: { attempts: { increment: 1 }, availableAt: new Date(Date.now() + 30_000 * 2 ** row.attempts), lastError: String(error?.message || error).slice(0, 500) } });
        }
        return true;
      }, { maxWait: 10_000, timeout: 30_000 });
      if (!handled) return done;
      done += 1;
    }
  }
}
