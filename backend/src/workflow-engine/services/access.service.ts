import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DocumentAccess, READ_OTHERS } from '../../auth/document-access';
import { EffectivePermissionsService } from '../../auth/effective-permissions.service';
import { PrismaService } from '../../prisma/prisma.service';
import { isGate } from '../core/path';
import { Assignee, Manifest, StepDef } from '../core/types';
import { Actor, forbidden, notFound } from './common';

const CREATE_PERMISSION: Record<string, string> = {
  ESTIMATE: 'budget:create', PLAN: 'plan:create', LCNT: 'lcnt:create', PAYMENT: 'payment:create', BOOK: 'datsach:create', SHORT: 'budget:create',
};
/** Hồ sơ của luồng trên 100 triệu, không mở trong dự án dưới 100 triệu. */
const FULL_FLOW = new Set(['ESTIMATE', 'PLAN', 'LCNT', 'PAYMENT', 'BOOK']);
type CaseScope = { id: string; workspace: string; projectId: string | null; createdBy: string };

@Injectable()
export class WorkflowAccess {
  constructor(private readonly prisma: PrismaService, private readonly effective: EffectivePermissionsService) {}

  /** Quyền lấy lại từ máy chủ ở mỗi thao tác, không tin dữ liệu trình duyệt gửi. */
  async actor(userId: string): Promise<Actor> {
    const [resolved, user] = await Promise.all([
      this.effective.resolve(userId),
      this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { name: true } }),
    ]);
    return {
      id: userId, name: user.name, email: resolved.user.email, isAdmin: resolved.user.role === 'ADMIN',
      isContractor: resolved.user.isContractor, permissions: new Set(resolved.effectivePermissions), correlationId: randomUUID(),
    };
  }

  can(actor: Actor, permission: string): boolean {
    return actor.isAdmin || actor.permissions.has('admin:full') || actor.permissions.has(permission);
  }

  require(actor: Actor, ...permissions: string[]): void {
    if (!permissions.some((permission) => this.can(actor, permission))) throw forbidden('Bạn không có quyền thực hiện thao tác cấu hình này');
  }

  async projectRole(actor: Actor, projectId: string): Promise<'OWNER' | 'MEMBER' | null> {
    const member = await this.prisma.projectMember.findUnique({ where: { projectId_userId: { projectId, userId: actor.id } }, select: { role: true } });
    return member ? (member.role === 'OWNER' ? 'OWNER' : 'MEMBER') : null;
  }

  async requireProject(actor: Actor, projectId: string): Promise<void> {
    if (!actor.isAdmin && !(await this.projectRole(actor, projectId))) throw notFound('Không tìm thấy dự án trong phạm vi của bạn');
  }

  requireWorkspace(actor: Actor, workspace: string): void {
    if (workspace === 'CONTRACTOR' && !actor.isContractor && !actor.isAdmin) throw notFound();
  }

  requireCreate(actor: Actor, workspace: string, caseType: string, procurementType?: string): void {
    this.requireWorkspace(actor, workspace);
    if (procurementType === 'DUOI_100TR' && FULL_FLOW.has(caseType.split('_')[0])) throw forbidden('Loại hồ sơ này thuộc luồng gói thầu trên 100 triệu', 'FLOW_MISMATCH');
    if (actor.isAdmin || workspace === 'CONTRACTOR') return;
    const permission = CREATE_PERMISSION[caseType.split('_')[0]] || 'doc:create';
    if (!actor.permissions.has(permission)) throw forbidden('Bạn chưa được cấp quyền lập loại hồ sơ này');
    const feature = ['THAU_SACH', 'DUOI_100TR'].includes(procurementType || '') ? 'feature:book-procurement' : 'feature:equipment-procurement';
    if (procurementType && !actor.permissions.has(feature)) throw forbidden('Bạn chưa được mở phân hệ của loại dự án này');
  }

  /**
   * Phạm vi xem hồ sơ: người lập, người được giao bước hoặc giao duyệt, và người có quyền Theo dõi hồ sơ trong dự án của mình.
   * Là thành viên dự án thì chưa đủ. Người được giao duyệt chỉ còn quyền xem khi vẫn giữ quyền
   * duyệt; mất quyền thì hồ sơ biến mất khỏi danh sách, số đếm và lượt tải.
   */
  async caseScope(actor: Actor): Promise<any> {
    if (actor.isAdmin || actor.permissions.has('admin:full')) return {};
    const reviewer = this.mayApprove(actor);
    const own = { projectId: { not: null }, project: { members: { some: { userId: actor.id } } } };
    const working = await this.workingCases(actor);
    return {
      OR: [
        { workspace: 'INVESTOR', createdBy: actor.id },
        ...(actor.permissions.has(READ_OTHERS) ? [{ workspace: 'INVESTOR', ...own }] : []),
        ...(actor.isContractor ? [{ workspace: 'CONTRACTOR', createdBy: actor.id }] : []),
        ...(reviewer ? [{ tasks: { some: { assigneeId: actor.id } } }] : []),
        ...(working.length ? [{ id: { in: working } }] : []),
      ],
    };
  }

  /** Hồ sơ đang mở của người khác mà quy trình giao cho người này lập ít nhất một bước. */
  private async workingCases(actor: Actor): Promise<string[]> {
    const open = await this.prisma.wfCase.findMany({
      where: { status: { in: ['IN_PROGRESS', 'REWORK'] }, workspace: 'INVESTOR', createdBy: { not: actor.id }, project: { members: { some: { userId: actor.id } } } },
      select: { id: true, releaseId: true, projectId: true, createdBy: true },
    });
    if (!open.length) return [];
    const releases = new Map((await this.prisma.wfRelease.findMany({ where: { id: { in: Array.from(new Set(open.map((item) => item.releaseId))) } }, select: { id: true, manifest: true } }))
      .map((item) => [item.id, Object.values((item.manifest as unknown as Manifest).steps).filter((step) => !isGate(step) && step.type !== 'END' && step.assignee && step.assignee.kind !== 'AUTHOR')]));
    const found: string[] = [];
    for (const item of open) {
      for (const step of releases.get(item.releaseId) || []) if (await this.satisfies(step.assignee, actor.id, item)) { found.push(item.id); break; }
    }
    return found;
  }

  /** Nguồn đã duyệt mà người này được đọc. Mở hồ sơ mới từ nguồn sẽ chép nội dung của nguồn. */
  async readableSources<T extends { id: string; kind: 'CASE' | 'LEGACY'; type: string }>(actor: Actor, sources: T[]): Promise<T[]> {
    if (!sources.length || actor.isAdmin) return sources;
    const reads = new DocumentAccess(this.prisma);
    const who = await reads.reader(actor.id);
    const ids = (match: (source: T) => boolean) => sources.filter(match).map((source) => source.id);
    const contract = (source: T) => source.type === 'LEGACY_CONTRACT';
    const [cases, contracts, documents] = await Promise.all([
      this.prisma.wfCase.findMany({ where: { AND: [{ id: { in: ids((source) => source.kind === 'CASE') } }, await this.caseScope(actor)] }, select: { id: true } }),
      this.prisma.contractorSelection.findMany({ where: { AND: [{ id: { in: ids(contract) } }, reads.selections(who)] }, select: { id: true } }),
      this.prisma.document.findMany({ where: { AND: [{ id: { in: ids((source) => source.kind === 'LEGACY' && !contract(source)) } }, reads.documents(who)] }, select: { id: true } }),
    ]);
    const allowed = new Set([...cases, ...contracts, ...documents].map((item) => item.id));
    return sources.filter((source) => allowed.has(source.id));
  }

  private mayApprove(actor: Actor): boolean {
    return ['approval:review', 'approval:final'].some((permission) => this.can(actor, permission));
  }

  async requireRead(actor: Actor, item: CaseScope): Promise<void> {
    const allowed = await this.prisma.wfCase.count({ where: { AND: [{ id: item.id }, await this.caseScope(actor)] } });
    if (!allowed) throw notFound();
  }

  /** Người được giao có đang thỏa quy tắc của bước không. Quản trị viên không được tự động thay người duyệt. */
  async satisfies(rule: Assignee | undefined, userId: string, item: { projectId: string | null; createdBy: string }): Promise<boolean> {
    if (!rule || rule.kind === 'AUTHOR') return userId === item.createdBy;
    if (rule.kind === 'USER') return rule.value === userId && (await this.active(userId));
    if (rule.kind === 'PROJECT_MEMBER' || rule.kind === 'PROJECT_OWNER') {
      if (!item.projectId || !(await this.active(userId))) return false;
      const member = await this.prisma.projectMember.findUnique({ where: { projectId_userId: { projectId: item.projectId, userId } }, select: { role: true } });
      return Boolean(member) && (rule.kind === 'PROJECT_MEMBER' || member!.role === 'OWNER');
    }
    const resolved = await this.effective.resolve(userId).catch(() => null);
    if (!resolved || resolved.user.disabled) return false;
    if (rule.kind === 'DYNAMIC_ROLE') return resolved.dynamicRoles.includes(rule.value);
    const granted = resolved.effectivePermissions;
    if (resolved.user.role === 'ADMIN' || granted.includes(rule.value)) return true;
    // Giữ đúng quy tắc của bộ hồ sơ hiện hành: cờ duyệt cũ chỉ dùng khi chưa cấp quyền chi tiết.
    const granular = granted.includes('approval:review') || granted.includes('approval:final');
    return rule.value === 'approval:review' ? granular || resolved.user.canApprove
      : rule.value === 'approval:final' ? resolved.user.canApprove && !granular : false;
  }

  /** Việc đang chờ mà người dùng vẫn còn quyền xử lý. Dùng chung cho danh sách và số đếm. */
  async pendingTasks(userId: string) {
    const tasks = await this.prisma.wfTask.findMany({
      where: { assigneeId: userId, status: 'PENDING' }, orderBy: { createdAt: 'desc' },
      include: { case: { include: { project: { select: { id: true, tenDuAn: true } }, release: { select: { version: true, manifest: true } } } } },
    });
    const allowed = await Promise.all(tasks.map((task) => this.satisfies((task.case.release.manifest as unknown as Manifest).steps[task.stepKey]?.assignee, userId, task.case)));
    return tasks.filter((_, index) => allowed[index]);
  }

  private async active(userId: string): Promise<boolean> {
    return Boolean(await this.prisma.user.count({ where: { id: userId, disabled: false } }));
  }

  async candidates(step: StepDef, item: { projectId: string | null; createdBy: string; workspace?: string }, denySelf: boolean) {
    const users = await this.prisma.user.findMany({
      where: {
        disabled: false, ...(denySelf ? { id: { not: item.createdBy } } : {}),
        ...(step.assignee?.kind === 'USER' ? { id: step.assignee.value } : {}),
      },
      select: { id: true, name: true, department: true, position: true, role: true, canApprove: true }, orderBy: { name: 'asc' },
    });
    const allowed = await Promise.all(users.map((user) => this.satisfies(step.assignee, user.id, item)));
    return users.filter((user, index) => allowed[index] && !(denySelf && user.id === item.createdBy)).map(({ role, canApprove, ...user }) => user);
  }
}
