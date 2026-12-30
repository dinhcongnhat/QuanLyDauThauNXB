import { Injectable, BadRequestException, NotFoundException, ForbiddenException, ConflictException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Role } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { LoginRateLimit } from '../auth/login-rate-limit';
import { SecurityAuditService } from '../auth/security-audit.service';
import {
  PASSWORD_HISTORY_LIMIT,
  parseStringArray,
  passwordInHistory,
  validatePasswordStrength,
} from '../auth/password-policy';

const USER_PUBLIC_SELECT = {
  id: true,
  name: true,
  email: true,
  role: true,
  isInvestor: true,
  isContractor: true,
  department: true,
  position: true,
  ownerManager: true,
  disabled: true,
  disabledAt: true,
  lastLoginAt: true,
  passwordChangedAt: true,
  mustChangePassword: true,
  mfaEnabled: true,
  createdAt: true,
  canApprove: true,
} as const;

export interface AuditActorContext {
  actorId?: string;
  sourceIp?: string;
  targetHost?: string;
}

@Injectable()
export class UsersService {
  constructor(
    private prisma: PrismaService,
    private loginRateLimit: LoginRateLimit,
    private audit: SecurityAuditService,
  ) {}

  async findAll(page = 1, limit = 50, query = '') {
    const q = query.trim().slice(0, 200);
    const where = q ? {
      OR: ['name', 'email', 'department', 'position', 'ownerManager'].map(key => ({
        [key]: { contains: q, mode: 'insensitive' as const },
      })),
    } : undefined;
    const skip = (page - 1) * limit;
    const [users, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        select: USER_PUBLIC_SELECT,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        take: limit,
        skip,
      }),
      this.prisma.user.count({ where }),
    ]);
    return {
      users: users.map((u) => ({ ...u, isLocked: this.loginRateLimit.isLocked(u.email) })),
      pagination: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  async findByRole(role: Role) {
    return this.prisma.user.findMany({
      where: { role, disabled: false },
      select: USER_PUBLIC_SELECT,
      orderBy: { name: 'asc' },
    });
  }

  async findById(id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: USER_PUBLIC_SELECT,
    });
    if (!user) throw new NotFoundException('Không tìm thấy người dùng');
    return { ...user, isLocked: this.loginRateLimit.isLocked(user.email) };
  }

  async create(
    data: {
      name: string;
      email: string;
      password: string;
      role: Role;
      department?: string;
      position?: string;
      ownerManager?: string;
      isInvestor?: boolean;
      isContractor?: boolean;
      canApprove?: boolean;
    },
    ctx: AuditActorContext = {},
  ) {
    const pwErr = validatePasswordStrength(data.password, { email: data.email, mfaEnabled: false });
    if (pwErr) throw new BadRequestException(pwErr);

    const exists = await this.prisma.user.findUnique({ where: { email: data.email } });
    if (exists) throw new BadRequestException('Email đã tồn tại trong hệ thống');

    const now = new Date();
    const hash = await bcrypt.hash(data.password, 12);
    const user = await this.prisma.user.create({
      data: {
        ...data,
        password: hash,
        trackingStartedAt: now,
        passwordChangedAt: now,
        mustChangePassword: true,
        passwordHistory: [hash],
      },
      select: USER_PUBLIC_SELECT,
    });

    await this.audit.log({
      eventType: 'ACCOUNT',
      action: 'account.create',
      severity: 'info',
      sourceIp: ctx.sourceIp,
      targetHost: ctx.targetHost,
      targetAccount: user.email,
      actorId: ctx.actorId,
      details: { role: user.role, department: user.department, ownerManager: user.ownerManager },
    });
    return user;
  }

  async updateRole(id: string, role: Role, ctx: AuditActorContext = {}) {
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user) throw new NotFoundException('Không tìm thấy người dùng');
    if (user.role === Role.ADMIN && role !== Role.ADMIN) {
      const activeAdmins = await this.prisma.user.count({ where: { role: Role.ADMIN, disabled: false } });
      if (activeAdmins <= 1) {
        throw new ForbiddenException('Không thể hạ quyền quản trị viên hoạt động cuối cùng.');
      }
    }

    const updated = await this.prisma.user.update({
      where: { id },
      data: { role, sessionVersion: { increment: 1 } },
      select: USER_PUBLIC_SELECT,
    });
    await this.audit.log({
      eventType: 'ACCOUNT',
      action: 'account.role.update',
      severity: 'warning',
      sourceIp: ctx.sourceIp,
      targetHost: ctx.targetHost,
      targetAccount: updated.email,
      actorId: ctx.actorId,
      details: { from: user.role, to: role },
    });
    return updated;
  }

  async updateUser(
    id: string,
    data: {
      name?: string;
      email?: string;
      department?: string;
      position?: string;
      ownerManager?: string;
      isInvestor?: boolean;
      isContractor?: boolean;
      canApprove?: boolean;
    },
    ctx: AuditActorContext = {},
  ) {
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user) throw new NotFoundException('Không tìm thấy người dùng');
    if (data.email && data.email !== user.email) {
      const exists = await this.prisma.user.findUnique({ where: { email: data.email } });
      if (exists) throw new BadRequestException('Email đã tồn tại trong hệ thống');
    }
    const updated = await this.prisma.user.update({
      where: { id },
      data,
      select: USER_PUBLIC_SELECT,
    });
    await this.audit.log({
      eventType: 'ACCOUNT',
      action: 'account.update',
      severity: 'info',
      sourceIp: ctx.sourceIp,
      targetHost: ctx.targetHost,
      targetAccount: updated.email,
      actorId: ctx.actorId,
      details: { fields: Object.keys(data) },
    });
    return updated;
  }

  async setUserDisabled(id: string, disabled: boolean, currentUserId: string, ctx: AuditActorContext = {}) {
    if (disabled && id === currentUserId) {
      throw new ForbiddenException('Không thể tự vô hiệu hóa tài khoản của chính mình.');
    }
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user) throw new NotFoundException('Không tìm thấy người dùng');
    if (disabled && user.role === Role.ADMIN && !user.disabled) {
      const activeAdmins = await this.prisma.user.count({ where: { role: Role.ADMIN, disabled: false } });
      if (activeAdmins <= 1) {
        throw new ForbiddenException('Không thể vô hiệu hóa quản trị viên hoạt động cuối cùng.');
      }
    }
    const now = new Date();
    const updated = await this.prisma.user.update({
      where: { id },
      data: {
        disabled,
        disabledAt: disabled ? now : null,
        trackingStartedAt: disabled ? user.trackingStartedAt : now,
        sessionVersion: { increment: 1 },
      },
      select: USER_PUBLIC_SELECT,
    });
    await this.audit.log({
      eventType: 'ACCOUNT',
      action: disabled ? 'account.disable' : 'account.enable',
      severity: 'warning',
      sourceIp: ctx.sourceIp,
      targetHost: ctx.targetHost,
      targetAccount: updated.email,
      actorId: ctx.actorId || currentUserId,
    });
    return updated;
  }

  /** TCVN 14423:2026 4.5.2.2b: Audited emergency unlock strictly for one target account. */
  async emergencyUnlock(id: string, reactivate = false, ctx: AuditActorContext = {}) {
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user) throw new NotFoundException('Không tìm thấy người dùng');
    const clearedLockout = this.loginRateLimit.unlockAccount(user.email);
    let reactivated = false;
    if (reactivate && user.disabled) {
      await this.prisma.user.update({
        where: { id },
        data: { disabled: false, disabledAt: null, trackingStartedAt: new Date() },
      });
      reactivated = true;
    }
    await this.audit.log({
      eventType: 'ACCOUNT',
      action: 'account.emergency_unlock',
      severity: 'warning',
      sourceIp: ctx.sourceIp,
      targetHost: ctx.targetHost,
      targetAccount: user.email,
      actorId: ctx.actorId,
      details: { clearedLockout, reactivated },
    });
    return {
      ok: true,
      clearedLockout,
      reactivated,
      message: 'Đã mở khóa khẩn cấp tài khoản thành công.',
    };
  }

  async adminResetMfa(id: string, ctx: AuditActorContext = {}) {
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user) throw new NotFoundException('Không tìm thấy người dùng');
    await this.prisma.user.update({
      where: { id },
      data: {
        mfaEnabled: false,
        mfaSecretEncrypted: null,
        mfaRecoveryHashes: [],
        mfaLastStep: null,
        sessionVersion: { increment: 1 },
      },
    });
    await this.audit.log({
      eventType: 'ACCOUNT',
      action: 'auth.mfa.reset',
      severity: 'warning',
      sourceIp: ctx.sourceIp,
      targetHost: ctx.targetHost,
      targetAccount: user.email,
      actorId: ctx.actorId,
    });
    return { ok: true, message: 'Đã đặt lại MFA của người dùng thành công.' };
  }

  async deleteUser(id: string, currentUserId: string, ctx: AuditActorContext = {}) {
    if (id === currentUserId) throw new ForbiddenException('Không thể tự xóa tài khoản của chính mình');
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user) throw new NotFoundException('Không tìm thấy người dùng');

    const [
      projectCount,
      approvalReqCount,
      dossierCount,
      selectionCount,
      paymentCount,
      bidCount,
      datSachCount,
      workflowCount,
    ] = await Promise.all([
      this.prisma.project.count({ where: { createdBy: id } }),
      this.prisma.approvalRequest.count({ where: { OR: [{ requesterId: id }, { approverId: id }] } }),
      this.prisma.approvalDossier.count({ where: { OR: [{ createdBy: id }, { currentHandlerId: id }] } }),
      this.prisma.contractorSelection.count({ where: { createdBy: id } }),
      this.prisma.payment.count({ where: { createdBy: id } }),
      this.prisma.bidParticipation.count({ where: { createdBy: id } }),
      this.prisma.datSachProject.count({ where: { createdBy: id } }),
      Promise.all([
        this.prisma.wfCase.count({ where: { createdBy: id } }),
        this.prisma.wfTask.count({ where: { OR: [{ assigneeId: id }, { senderId: id }] } }),
        this.prisma.wfEvent.count({ where: { actorId: id } }),
        this.prisma.wfConfigEvent.count({ where: { actorId: id } }),
      ]).then((counts) => counts.reduce((total, count) => total + count, 0)),
    ]);

    const blockers: string[] = [];
    if (projectCount > 0) blockers.push(`${projectCount} dự án đã tạo`);
    if (approvalReqCount > 0 || dossierCount > 0) blockers.push('hồ sơ/yêu cầu phê duyệt');
    if (selectionCount > 0) blockers.push(`${selectionCount} quy trình LCNT`);
    if (paymentCount > 0) blockers.push(`${paymentCount} hồ sơ thanh toán`);
    if (bidCount > 0) blockers.push(`${bidCount} hồ sơ dự thầu`);
    if (datSachCount > 0) blockers.push(`${datSachCount} hồ sơ đặt sách`);
    if (workflowCount > 0) blockers.push('hồ sơ hoặc cấu hình quy trình động');

    if (blockers.length > 0) {
      throw new ConflictException(
        `Không thể xóa tài khoản vì đang gắn với dữ liệu nghiệp vụ (${blockers.join(', ')}). Vui lòng dùng chức năng «Vô hiệu hóa» tài khoản thay thế.`,
      );
    }

    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.projectMember.deleteMany({ where: { userId: id } });
        await tx.userPermission.deleteMany({ where: { userId: id } });
        await tx.userDynamicRole.deleteMany({ where: { userId: id } });
        await tx.notification.deleteMany({ where: { userId: id } });
        await tx.pushSubscription.deleteMany({ where: { userId: id } });
        await tx.projectMessageMention.deleteMany({ where: { userId: id } });
        await tx.projectMessageReaction.deleteMany({ where: { userId: id } });
        await tx.projectMessageRead.deleteMany({ where: { userId: id } });
        await tx.projectMessage.deleteMany({ where: { userId: id } });
        await tx.projectLog.deleteMany({ where: { userId: id } });
        await tx.stepApprovalRequest.deleteMany({ where: { userId: id } });
        await tx.approvalDossierRevision.deleteMany({ where: { actorId: id } });
        await tx.review.deleteMany({ where: { userId: id } });
        await tx.document.updateMany({ where: { delegatedTo: id }, data: { delegatedTo: null } });
        await tx.document.updateMany({ where: { assignedTo: id }, data: { assignedTo: null } });
        await tx.document.deleteMany({ where: { createdBy: id } });
        await tx.gDNAssignment.deleteMany({ where: { OR: [{ userId: id }, { assignedBy: id }] } });
        await tx.user.delete({ where: { id } });
      });
    } catch (error: any) {
      if (error?.code === 'P2003') {
        throw new ConflictException(
          'Không thể xóa tài khoản vì vẫn còn dữ liệu liên kết trong hệ thống.',
        );
      }
      throw error;
    }

    await this.audit.log({
      eventType: 'ACCOUNT',
      action: 'account.delete',
      severity: 'warning',
      sourceIp: ctx.sourceIp,
      targetHost: ctx.targetHost,
      targetAccount: user.email,
      actorId: ctx.actorId || currentUserId,
    });
    return { message: 'Đã xóa người dùng thành công' };
  }

  async changePassword(userId: string, oldPassword: string, newPassword: string, ctx: AuditActorContext = {}) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException('Không tìm thấy người dùng');
    const valid = await bcrypt.compare(oldPassword, user.password);
    if (!valid) throw new BadRequestException('Mật khẩu cũ không đúng');

    const pwErr = validatePasswordStrength(newPassword, { email: user.email, mfaEnabled: user.mfaEnabled });
    if (pwErr) throw new BadRequestException(pwErr);

    if (await passwordInHistory(newPassword, user.password, user.passwordHistory)) {
      throw new BadRequestException('Mật khẩu mới không được trùng với 5 mật khẩu gần nhất.');
    }

    const hash = await bcrypt.hash(newPassword, 12);
    const nextHistory = [hash, user.password, ...parseStringArray(user.passwordHistory).filter((h) => h !== user.password)]
      .slice(0, PASSWORD_HISTORY_LIMIT);

    const updated = await this.prisma.user.updateMany({
      where: { id: userId, sessionVersion: user.sessionVersion },
      data: {
        password: hash,
        passwordChangedAt: new Date(),
        mustChangePassword: false,
        passwordHistory: nextHistory,
        sessionVersion: { increment: 1 },
      },
    });
    if (updated.count !== 1) throw new BadRequestException('Mật khẩu đã thay đổi. Vui lòng thử lại.');

    await this.audit.log({
      eventType: 'ACCOUNT',
      action: 'account.password.change',
      severity: 'info',
      sourceIp: ctx.sourceIp,
      targetHost: ctx.targetHost,
      targetAccount: user.email,
      actorId: user.id,
    });
    return { message: 'Đổi mật khẩu thành công. Vui lòng đăng nhập lại bằng mật khẩu mới.' };
  }

  async adminResetPassword(userId: string, newPassword: string, ctx: AuditActorContext = {}) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException('Không tìm thấy người dùng');

    const pwErr = validatePasswordStrength(newPassword, { email: user.email, mfaEnabled: user.mfaEnabled });
    if (pwErr) throw new BadRequestException(pwErr);

    const hash = await bcrypt.hash(newPassword, 12);
    const nextHistory = [hash, user.password, ...parseStringArray(user.passwordHistory).filter((h) => h !== user.password)]
      .slice(0, PASSWORD_HISTORY_LIMIT);

    await this.prisma.user.update({
      where: { id: userId },
      data: {
        password: hash,
        passwordChangedAt: new Date(),
        mustChangePassword: true,
        passwordHistory: nextHistory,
        sessionVersion: { increment: 1 },
      },
    });
    await this.audit.log({
      eventType: 'ACCOUNT',
      action: 'account.password.reset',
      severity: 'warning',
      sourceIp: ctx.sourceIp,
      targetHost: ctx.targetHost,
      targetAccount: user.email,
      actorId: ctx.actorId,
    });
    return { message: 'Đặt lại mật khẩu thành công. Người dùng sẽ được nhắc đổi mật khẩu khi đăng nhập.' };
  }

  async getPermissions(role: Role) {
    return this.prisma.rolePermission.findMany({ where: { role } });
  }

  async setPermissions(role: Role, permissionKeys: string[]) {
    await this.prisma.rolePermission.deleteMany({ where: { role } });
    const data = permissionKeys.map((key) => ({ role, permissionKey: key }));
    await this.prisma.rolePermission.createMany({ data });
    return this.prisma.rolePermission.findMany({ where: { role } });
  }
}
