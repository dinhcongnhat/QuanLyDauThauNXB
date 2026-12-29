import { BadRequestException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../prisma/prisma.service';
import * as bcrypt from 'bcrypt';
import { EffectivePermissionsService } from './effective-permissions.service';
import { MfaService } from './mfa.service';
import { SecurityAuditService } from './security-audit.service';
import { idleTimeoutSecondsForRole, isPasswordExpired, parseStringArray } from './password-policy';

export interface AuthRequestMeta {
  sourceIp?: string;
  targetHost?: string;
  edgeZone?: string;
}

@Injectable()
export class AuthService {
  constructor(
    private prisma: PrismaService,
    private jwtService: JwtService,
    private effectivePermissions: EffectivePermissionsService,
    private mfa: MfaService,
    private audit: SecurityAuditService,
  ) {}

  async login(
    email: string,
    password: string,
    options: { totpCode?: string; recoveryCode?: string } = {},
    meta: AuthRequestMeta = {},
  ) {
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user) {
      await this.audit.log({
        eventType: 'ACCESS',
        action: 'auth.login.failed',
        severity: 'warning',
        sourceIp: meta.sourceIp,
        targetHost: meta.targetHost,
        targetAccount: email,
        details: { reason: 'invalid_credentials' },
      });
      throw new UnauthorizedException('Email hoặc mật khẩu không đúng.');
    }

    if (user.disabled) {
      await this.audit.log({
        eventType: 'ACCESS',
        action: 'auth.login.disabled',
        severity: 'warning',
        sourceIp: meta.sourceIp,
        targetHost: meta.targetHost,
        targetAccount: user.email,
        actorId: user.id,
        details: { disabledAt: user.disabledAt?.toISOString() || null },
      });
      throw new UnauthorizedException('Tài khoản đã bị vô hiệu hóa. Vui lòng liên hệ quản trị viên.');
    }

    const valid = await bcrypt.compare(password, user.password);
    if (!valid) {
      await this.audit.log({
        eventType: 'ACCESS',
        action: 'auth.login.failed',
        severity: 'warning',
        sourceIp: meta.sourceIp,
        targetHost: meta.targetHost,
        targetAccount: user.email,
        actorId: user.id,
        details: { reason: 'invalid_password' },
      });
      throw new UnauthorizedException('Email hoặc mật khẩu không đúng.');
    }

    // TCVN 14423:2026 4.6.2.4: MFA verification when enabled
    let nextMfaLastStep: number | undefined;
    let nextRecoveryHashes: string[] | undefined;
    if (user.mfaEnabled && user.mfaSecretEncrypted) {
      const totp = (options.totpCode || '').trim();
      const recovery = (options.recoveryCode || '').trim();
      if (!totp && !recovery) {
        throw new UnauthorizedException({
          code: 'MFA_REQUIRED',
          mfaRequired: true,
          message: 'Tài khoản đã bật xác thực 2 lớp (MFA). Vui lòng nhập mã OTP 6 chữ số hoặc mã khôi phục.',
        });
      }
      if (totp) {
        const secret = this.mfa.decryptSecret(user.mfaSecretEncrypted, user.id);
        const res = this.mfa.verifyTotp(secret, totp, user.mfaLastStep);
        if (!res.ok) {
          await this.audit.log({
            eventType: 'ACCESS',
            action: 'auth.mfa.failed',
            severity: 'warning',
            sourceIp: meta.sourceIp,
            targetHost: meta.targetHost,
            targetAccount: user.email,
            actorId: user.id,
            details: { method: 'totp' },
          });
          throw new UnauthorizedException({
            code: 'MFA_INVALID',
            mfaRequired: true,
            message: 'Mã xác thực 2 lớp (OTP) không hợp lệ hoặc đã được sử dụng.',
          });
        }
        nextMfaLastStep = res.step;
      } else {
        const stored = parseStringArray(user.mfaRecoveryHashes);
        const consumed = this.mfa.consumeRecoveryCode(recovery, stored);
        if (!consumed.ok) {
          await this.audit.log({
            eventType: 'ACCESS',
            action: 'auth.mfa.failed',
            severity: 'warning',
            sourceIp: meta.sourceIp,
            targetHost: meta.targetHost,
            targetAccount: user.email,
            actorId: user.id,
            details: { method: 'recovery' },
          });
          throw new UnauthorizedException({
            code: 'MFA_INVALID',
            mfaRequired: true,
            message: 'Mã khôi phục MFA không hợp lệ hoặc đã được sử dụng.',
          });
        }
        nextRecoveryHashes = consumed.remaining;
      }
    }

    const now = new Date();
    const updateData: Record<string, any> = {
      lastLoginAt: now,
      lastActiveAt: now,
      passwordChangedAt: user.passwordChangedAt || now,
    };
    if (nextMfaLastStep !== undefined) updateData.mfaLastStep = nextMfaLastStep;
    if (nextRecoveryHashes !== undefined) updateData.mfaRecoveryHashes = nextRecoveryHashes;

    await this.prisma.user.update({
      where: { id: user.id },
      data: updateData,
    });

    const resolved = await this.effectivePermissions.resolve(user.id);
    const effectivePermissions = resolved.effectivePermissions;
    const canFinalApprove = effectivePermissions.includes('approval:final');
    const canApprove =
      canFinalApprove ||
      effectivePermissions.includes('approval:review') ||
      user.canApprove;

    const payload = {
      sub: user.id,
      sessionVersion: user.sessionVersion,
      email: user.email,
      role: user.role,
      permissions: effectivePermissions,
      dynamicRoles: resolved.dynamicRoles,
    };

    const passwordExpired = isPasswordExpired(user.role, updateData.passwordChangedAt, now.getTime());
    const idleTimeoutSeconds = idleTimeoutSecondsForRole(user.role);

    await this.audit.log({
      eventType: 'ACCESS',
      action: 'auth.login.success',
      severity: 'info',
      sourceIp: meta.sourceIp,
      targetHost: meta.targetHost,
      targetAccount: user.email,
      actorId: user.id,
      details: { role: user.role, mfaUsed: Boolean(user.mfaEnabled), edgeZone: meta.edgeZone || 'unknown' },
    });

    return {
      access_token: this.jwtService.sign(payload),
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        department: user.department,
        isInvestor: user.isInvestor,
        isContractor: user.isContractor,
        canApprove,
        canFinalApprove,
        position: user.position,
        dynamicRoles: resolved.dynamicRoles,
        permissions: effectivePermissions,
        mfaEnabled: user.mfaEnabled,
        mustChangePassword: user.mustChangePassword,
        passwordExpired,
        idleTimeoutSeconds,
      },
    };
  }

  async logout(userId: string, meta: AuthRequestMeta = {}) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { id: true, email: true } });
    if (!user) return { ok: true };
    await this.prisma.user.update({
      where: { id: userId },
      data: { sessionVersion: { increment: 1 } },
    });
    await this.audit.log({
      eventType: 'ACCESS',
      action: 'auth.logout',
      severity: 'info',
      sourceIp: meta.sourceIp,
      targetHost: meta.targetHost,
      targetAccount: user.email,
      actorId: user.id,
    });
    return { ok: true };
  }

  async getProfile(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.disabled) throw new UnauthorizedException();

    const resolved = await this.effectivePermissions.resolve(user.id);
    const effectivePermissions = resolved.effectivePermissions;
    const canFinalApprove = effectivePermissions.includes('approval:final');
    const canApprove =
      canFinalApprove ||
      effectivePermissions.includes('approval:review') ||
      user.canApprove;

    return {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      department: user.department,
      isInvestor: user.isInvestor,
      isContractor: user.isContractor,
      canApprove,
      canFinalApprove,
      position: user.position,
      dynamicRoles: resolved.dynamicRoles,
      permissions: effectivePermissions,
      mfaEnabled: user.mfaEnabled,
      mustChangePassword: user.mustChangePassword,
      passwordExpired: isPasswordExpired(user.role, user.passwordChangedAt),
      idleTimeoutSeconds: idleTimeoutSecondsForRole(user.role),
      lastLoginAt: user.lastLoginAt,
      passwordChangedAt: user.passwordChangedAt,
    };
  }

  async getMfaStatus(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, role: true, mfaEnabled: true, mfaRecoveryHashes: true },
    });
    if (!user) throw new UnauthorizedException();
    return {
      mfaEnabled: user.mfaEnabled,
      recoveryCodesRemaining: parseStringArray(user.mfaRecoveryHashes).length,
      idleTimeoutSeconds: idleTimeoutSecondsForRole(user.role),
    };
  }

  async setupMfa(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, mfaEnabled: true },
    });
    if (!user) throw new UnauthorizedException();
    if (user.mfaEnabled) {
      throw new BadRequestException('Tài khoản đã bật xác thực 2 lớp (MFA).');
    }
    const secret = this.mfa.generateSecret();
    const encrypted = this.mfa.encryptSecret(secret, user.id);
    await this.prisma.user.update({
      where: { id: user.id },
      data: { mfaSecretEncrypted: encrypted, mfaEnabled: false, mfaLastStep: null },
    });
    return {
      secret,
      otpauthUri: this.mfa.buildOtpAuthUri(user.email, secret),
      issuer: 'DauThauNXB',
      account: user.email,
    };
  }

  async enableMfa(userId: string, totpCode: string, meta: AuthRequestMeta = {}) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, mfaEnabled: true, mfaSecretEncrypted: true },
    });
    if (!user) throw new UnauthorizedException();
    if (!user.mfaSecretEncrypted) {
      throw new BadRequestException('Vui lòng khởi tạo khóa MFA trước khi kích hoạt.');
    }
    const secret = this.mfa.decryptSecret(user.mfaSecretEncrypted, user.id);
    const verified = this.mfa.verifyTotp(secret, totpCode);
    if (!verified.ok) {
      throw new BadRequestException('Mã OTP 6 chữ số không chính xác. Vui lòng kiểm tra lại đồng hồ ứng dụng Authenticator.');
    }
    const { plain, hashes } = this.mfa.generateRecoveryCodes();
    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        mfaEnabled: true,
        mfaRecoveryHashes: hashes,
        mfaLastStep: verified.step ?? null,
      },
    });
    await this.audit.log({
      eventType: 'ACCOUNT',
      action: 'auth.mfa.enable',
      severity: 'info',
      sourceIp: meta.sourceIp,
      targetHost: meta.targetHost,
      targetAccount: user.email,
      actorId: user.id,
    });
    return {
      mfaEnabled: true,
      recoveryCodes: plain,
      message: 'Đã bật xác thực 2 lớp (MFA). Vui lòng lưu 8 mã khôi phục này ở nơi an toàn.',
    };
  }

  async disableMfa(userId: string, currentPassword: string, totpCode?: string, recoveryCode?: string, meta: AuthRequestMeta = {}) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new UnauthorizedException();
    if (!user.mfaEnabled || !user.mfaSecretEncrypted) {
      throw new BadRequestException('Tài khoản hiện chưa bật MFA.');
    }
    const pwOk = await bcrypt.compare(currentPassword, user.password);
    if (!pwOk) throw new BadRequestException('Mật khẩu hiện tại không đúng.');

    let codeOk = false;
    if (totpCode?.trim()) {
      const secret = this.mfa.decryptSecret(user.mfaSecretEncrypted, user.id);
      codeOk = this.mfa.verifyTotp(secret, totpCode.trim(), user.mfaLastStep).ok;
    } else if (recoveryCode?.trim()) {
      codeOk = this.mfa.consumeRecoveryCode(recoveryCode.trim(), parseStringArray(user.mfaRecoveryHashes)).ok;
    }
    if (!codeOk) {
      throw new BadRequestException('Vui lòng nhập mã OTP 6 chữ số hoặc mã khôi phục hợp lệ để tắt MFA.');
    }

    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        mfaEnabled: false,
        mfaSecretEncrypted: null,
        mfaRecoveryHashes: [],
        mfaLastStep: null,
      },
    });
    await this.audit.log({
      eventType: 'ACCOUNT',
      action: 'auth.mfa.disable',
      severity: 'warning',
      sourceIp: meta.sourceIp,
      targetHost: meta.targetHost,
      targetAccount: user.email,
      actorId: user.id,
    });
    return { mfaEnabled: false, message: 'Đã tắt xác thực 2 lớp (MFA).' };
  }
}
