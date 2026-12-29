import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { inactiveDisableDays } from './password-policy';

export interface SecurityAuditInput {
  eventType?: 'ACCESS' | 'ALERT' | 'ACCOUNT';
  action: string;
  severity?: 'info' | 'warning' | 'crit';
  sourceIp?: string;
  targetHost?: string;
  targetAccount: string;
  actorId?: string | null;
  device?: string;
  alertType?: string | null;
  details?: Record<string, unknown>;
}

const RETENTION_DAYS = 365;

@Injectable()
export class SecurityAuditService implements OnModuleInit, OnModuleDestroy {
  private workerTimer?: ReturnType<typeof setInterval>;
  private initialTimer?: ReturnType<typeof setTimeout>;

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test' || process.env.DISABLE_LIFECYCLE_WORKER === 'true') {
      return;
    }
    this.initialTimer = setTimeout(() => {
      void this.runMaintenanceTick();
    }, 45_000).unref();
    this.workerTimer = setInterval(() => {
      void this.runMaintenanceTick();
    }, 6 * 60 * 60 * 1000).unref();
  }

  onModuleDestroy() {
    if (this.initialTimer) clearTimeout(this.initialTimer);
    if (this.workerTimer) clearInterval(this.workerTimer);
  }

  async log(input: SecurityAuditInput): Promise<void> {
    try {
      await this.prisma.securityAuditLog.create({
        data: {
          eventType: input.eventType || 'ACCESS',
          action: input.action,
          severity: input.severity || 'info',
          sourceIp: (input.sourceIp || 'unknown').slice(0, 64),
          targetHost: (input.targetHost || 'dauthau.nxbctqg.net').slice(0, 128),
          targetAccount: (input.targetAccount || 'unknown').slice(0, 160),
          actorId: input.actorId || null,
          device: (input.device || 'DauThauNXB').slice(0, 120),
          alertType: input.alertType || null,
          details: (input.details || undefined) as any,
        },
      });
    } catch (error) {
      console.warn('[SecurityAuditService] Failed to write audit log:', error instanceof Error ? error.message : error);
    }
  }

  async listLogs(params: {
    page?: number;
    limit?: number;
    action?: string;
    targetAccount?: string;
    eventType?: string;
  }) {
    const page = Math.max(1, params.page || 1);
    const limit = Math.min(100, Math.max(1, params.limit || 50));
    const where: Record<string, any> = {};
    if (params.action?.trim()) {
      where.action = { contains: params.action.trim().slice(0, 80), mode: 'insensitive' };
    }
    if (params.targetAccount?.trim()) {
      where.targetAccount = { contains: params.targetAccount.trim().slice(0, 120), mode: 'insensitive' };
    }
    if (params.eventType?.trim()) {
      where.eventType = params.eventType.trim().toUpperCase();
    }
    const [logs, total] = await Promise.all([
      this.prisma.securityAuditLog.findMany({
        where,
        orderBy: { occurredAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.securityAuditLog.count({ where }),
    ]);
    return {
      logs,
      pagination: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  /**
   * TCVN 14423:2026 4.6.2.3: Auto-disable accounts inactive > 45 days.
   * Legacy-safe: accounts created prior to rollout with null lastLoginAt and null trackingStartedAt
   * receive trackingStartedAt = now on first pass so active production users are never locked out retroactively.
   * Always protects the last active ADMIN account.
   */
  async disableInactiveAccounts(now = new Date()): Promise<string[]> {
    if (process.env.ACCOUNT_INACTIVE_AUTO_DISABLE === 'false') return [];
    const thresholdDays = inactiveDisableDays();
    const thresholdMs = thresholdDays * 86_400_000;
    const users = await this.prisma.user.findMany({
      where: { disabled: false },
      select: {
        id: true,
        email: true,
        role: true,
        lastLoginAt: true,
        trackingStartedAt: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'asc' },
    });

    let activeAdmins = users.filter((u) => u.role === 'ADMIN').length;
    const disabledEmails: string[] = [];

    for (const user of users) {
      if (!user.lastLoginAt && !user.trackingStartedAt) {
        await this.prisma.user.update({
          where: { id: user.id },
          data: { trackingStartedAt: now },
        });
        continue;
      }
      const refDate = user.lastLoginAt || user.trackingStartedAt || user.createdAt;
      if (now.getTime() - refDate.getTime() < thresholdMs) continue;
      if (user.role === 'ADMIN' && activeAdmins <= 1) continue;

      await this.prisma.user.update({
        where: { id: user.id },
        data: {
          disabled: true,
          disabledAt: now,
          sessionVersion: { increment: 1 },
        },
      });
      await this.log({
        eventType: 'ACCOUNT',
        action: 'account.auto_disable_inactive',
        severity: 'warning',
        sourceIp: '127.0.0.1',
        targetHost: 'dauthau.nxbctqg.net',
        targetAccount: user.email,
        actorId: 'system:lifecycle',
        details: {
          role: user.role,
          inactiveThresholdDays: thresholdDays,
          lastLoginAt: user.lastLoginAt?.toISOString() || null,
        },
      });
      if (user.role === 'ADMIN') activeAdmins -= 1;
      disabledEmails.push(user.email);
    }
    return disabledEmails;
  }

  async pruneOldAuditLogs(now = new Date()): Promise<number> {
    const cutoff = new Date(now.getTime() - RETENTION_DAYS * 86_400_000);
    const res = await this.prisma.securityAuditLog.deleteMany({
      where: { occurredAt: { lt: cutoff } },
    });
    return res.count;
  }

  private async runMaintenanceTick() {
    try {
      const disabled = await this.disableInactiveAccounts();
      if (disabled.length) {
        console.log(`[security-lifecycle] Auto-disabled inactive accounts (>45d): ${disabled.join(', ')}`);
      }
      await this.pruneOldAuditLogs();
    } catch (error) {
      console.warn('[security-lifecycle] Maintenance tick notice:', error instanceof Error ? error.message : error);
    }
  }
}
