import { requiredEnv } from '../utils/required-env';
import { Injectable, NotFoundException, Optional, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import type { Request } from 'express';
import { EffectivePermissionsService } from './effective-permissions.service';
import { PrismaService } from '../prisma/prisma.service';
import { SecurityAuditService } from './security-audit.service';
import { isSessionIdleExpired } from './password-policy';

const ACTIVITY_TOUCH_THROTTLE_MS = 30_000;

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    private readonly effectivePermissions: EffectivePermissionsService,
    @Optional() private readonly prisma?: PrismaService,
    @Optional() private readonly audit?: SecurityAuditService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: requiredEnv('JWT_SECRET'),
      algorithms: ['HS256'],
      passReqToCallback: true,
    });
  }

  async validate(reqOrPayload: any, maybePayload?: any) {
    // Support both passReqToCallback (req, payload) and direct unit-test invocation validate(payload)
    const hasReq = maybePayload !== undefined;
    const req: Request | undefined = hasReq ? reqOrPayload : undefined;
    const payload = hasReq ? maybePayload : reqOrPayload;

    if (typeof payload?.sub !== 'string' || !Number.isInteger(payload.sessionVersion)) {
      throw new UnauthorizedException('Phiên đăng nhập không còn hợp lệ. Vui lòng đăng nhập lại.');
    }
    const resolved = await this.effectivePermissions.resolve(payload.sub).catch((error) => {
      if (!(error instanceof NotFoundException)) throw error;
      throw new UnauthorizedException(
        'Phiên đăng nhập không còn hợp lệ. Vui lòng đăng nhập lại.',
      );
    });

    const user: any = resolved.user;
    if (user.disabled === true) {
      throw new UnauthorizedException('Tài khoản đã bị vô hiệu hóa. Vui lòng liên hệ quản trị viên.');
    }
    if (user.sessionVersion !== payload.sessionVersion) {
      throw new UnauthorizedException('Phiên đăng nhập không còn hợp lệ. Vui lòng đăng nhập lại.');
    }

    // TCVN 14423:2026 4.5.2.2a & 4.12.2.4d: Enforce server-side idle session timeout (5m ADMIN / 15m USER)
    const now = Date.now();
    if (user.lastActiveAt && isSessionIdleExpired(user.role, user.lastActiveAt, now)) {
      if (this.prisma) {
        await this.prisma.user.update({
          where: { id: user.id },
          data: { sessionVersion: { increment: 1 } },
        }).catch(() => {});
      }
      if (this.audit) {
        await this.audit.log({
          eventType: 'ACCESS',
          action: 'auth.session.idle_timeout',
          severity: 'info',
          sourceIp: req?.ip || 'unknown',
          targetHost: req?.headers?.host || 'dauthau.nxbctqg.net',
          targetAccount: user.email,
          actorId: user.id,
          details: { role: user.role },
        });
      }
      throw new UnauthorizedException('Phiên làm việc đã tự động khóa do không hoạt động. Vui lòng đăng nhập lại.');
    }

    const isPassivePoll = req?.headers?.['x-passive-poll'] === '1';
    if (this.prisma && !isPassivePoll) {
      const lastMs = user.lastActiveAt ? new Date(user.lastActiveAt).getTime() : 0;
      if (!lastMs || now - lastMs >= ACTIVITY_TOUCH_THROTTLE_MS) {
        this.prisma.user.update({
          where: { id: user.id },
          data: { lastActiveAt: new Date(now) },
        }).catch(() => {});
      }
    }

    const canFinalApprove =
      resolved.effectivePermissions.includes('approval:final');

    return {
      sub: user.id,
      userId: user.id,
      email: user.email,
      role: user.role,
      permissions: resolved.effectivePermissions,
      canApprove:
        canFinalApprove ||
        resolved.effectivePermissions.includes('approval:review') ||
        user.canApprove,
      canFinalApprove,
    };
  }
}
