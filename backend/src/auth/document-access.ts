import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { ApprovalRequestStatus, Prisma, Role } from '@prisma/client';
import type { PrismaService } from '../prisma/prisma.service';
import { EffectivePermissionsService } from './effective-permissions.service';

/** Quyền đọc văn bản do người khác lập, trong các dự án mình tham gia. */
export const READ_OTHERS = 'dossier:monitor';

export interface Reader { id: string; all: boolean; reviewer: boolean; projectIds: string[] }

/**
 * Một quy tắc đọc cho mọi loại văn bản: người lập, người đang được giao duyệt, người có quyền Theo dõi hồ sơ
 * trong dự án của mình, và quản trị viên. Là thành viên dự án thì chưa đủ để đọc văn bản của người khác.
 */
export class DocumentAccess {
  constructor(private readonly prisma: PrismaService) {}

  async reader(userId: string): Promise<Reader> {
    const { user, effectivePermissions } = await new EffectivePermissionsService(this.prisma).resolve(userId)
      .catch((error) => { throw error instanceof NotFoundException ? new ForbiddenException('Tài khoản không còn tồn tại') : error; });
    if (user.disabled) throw new ForbiddenException('Tài khoản đã bị khóa');
    const has = (key: string) => effectivePermissions.includes(key);
    const all = user.role === Role.ADMIN || has('admin:full');
    const projects = !all && has(READ_OTHERS)
      ? await this.prisma.project.findMany({ where: { OR: [{ createdBy: userId }, { members: { some: { userId } } }] }, select: { id: true } })
      : [];
    return { id: userId, all, reviewer: user.canApprove || has('approval:review') || has('approval:final'), projectIds: projects.map((item) => item.id) };
  }

  /** Yêu cầu duyệt đã thu hồi thì người được giao cũng thôi đọc. */
  private assigned = (who: Reader) => ({ some: { approverId: who.id, status: { not: ApprovalRequestStatus.CANCELLED } } });
  private wide = (who: Reader) => ({ projectId: { in: who.projectIds } });

  documents(who: Reader): Prisma.DocumentWhereInput {
    if (who.all) return {};
    return { OR: [{ createdBy: who.id }, this.wide(who), ...(who.reviewer ? [
      { assignedTo: who.id }, { delegatedTo: who.id }, { approvalRequests: this.assigned(who) },
      // Duyệt quyết định thì phải đọc được tờ trình làm căn cứ.
      { derivedDocuments: { some: { OR: [{ assignedTo: who.id }, { approvalRequests: this.assigned(who) }] } } },
    ] : [])] };
  }

  selections(who: Reader): Prisma.ContractorSelectionWhereInput {
    if (who.all) return {};
    return { OR: [{ createdBy: who.id }, this.wide(who), ...(who.reviewer ? [{ steps: { some: { approvalWorkflows: this.assigned(who) } } }] : [])] };
  }

  payments(who: Reader): Prisma.PaymentWhereInput {
    return who.all ? {} : { OR: [{ createdBy: who.id }, this.wide(who)] };
  }

  /** Đọc trọn bộ hồ sơ đặt sách, khác với chỉ đọc một giấy đề nghị trong đó. */
  books(who: Reader): Prisma.DatSachProjectWhereInput {
    if (who.all) return {};
    return { OR: [{ createdBy: who.id }, this.wide(who), ...(who.reviewer ? [{ reviewerId: who.id }, { approvalRequests: this.assigned(who) }] : [])] };
  }

  bookRequests(who: Reader): Prisma.GDNInSachWhereInput {
    if (who.all) return {};
    return { OR: [{ createdBy: who.id }, { assignments: { some: { userId: who.id } } }, { datSachProject: this.books(who) }, ...(who.reviewer ? [{ reviewerId: who.id }] : [])] };
  }

  bookPrints(who: Reader): Prisma.PCDICoSoInWhereInput {
    if (who.all) return {};
    return { OR: [{ createdBy: who.id }, { datSachProject: this.books(who) }, ...(who.reviewer ? [{ reviewerId: who.id }] : [])] };
  }

  /** Bộ đặt sách mà người đọc thấy ít nhất một phần. */
  anyBook(who: Reader): Prisma.DatSachProjectWhereInput {
    if (who.all) return {};
    return { OR: [this.books(who), { gdnDocuments: { some: this.bookRequests(who) } }, { pcdiDocuments: { some: this.bookPrints(who) } }] };
  }

  dossiers(who: Reader): Prisma.ApprovalDossierWhereInput {
    if (who.all) return {};
    return { OR: [{ createdBy: who.id }, { currentHandlerId: who.id }, { requests: { some: { requesterId: who.id } } }, { requests: this.assigned(who) }, this.wide(who)] };
  }

  async requireDocument(userId: string, id: string) {
    const count = await this.prisma.document.count({ where: { AND: [{ id }, this.documents(await this.reader(userId))] } });
    if (!count) await this.refuse(this.prisma.document.count({ where: { id } }));
  }

  async requireSelection(userId: string, id: string) {
    const count = await this.prisma.contractorSelection.count({ where: { AND: [{ id }, this.selections(await this.reader(userId))] } });
    if (!count) await this.refuse(this.prisma.contractorSelection.count({ where: { id } }));
  }

  async requirePayment(userId: string, id: string) {
    const count = await this.prisma.payment.count({ where: { AND: [{ id }, this.payments(await this.reader(userId))] } });
    if (!count) await this.refuse(this.prisma.payment.count({ where: { id } }));
  }

  async requireBook(userId: string, id: string) {
    const count = await this.prisma.datSachProject.count({ where: { AND: [{ id }, this.books(await this.reader(userId))] } });
    if (!count) await this.refuse(this.prisma.datSachProject.count({ where: { id } }));
  }

  /** Sửa hồ sơ: chỉ người lập và quản trị viên. Quyền theo dõi và quyền duyệt không cho sửa ở đây. */
  async requireAuthor(userId: string, createdBy: string) {
    if (createdBy !== userId && !(await this.reader(userId)).all) throw new ForbiddenException('Chỉ người lập hoặc quản trị viên được sửa hồ sơ này');
  }

  /** Lập văn bản mới trong dự án: phải là thành viên hoặc người tạo dự án. */
  async requireMember(userId: string, projectId: string) {
    const count = await this.prisma.project.count({ where: { id: projectId, OR: [{ createdBy: userId }, { members: { some: { userId } } }] } });
    if (!count && !(await this.reader(userId)).all) throw new ForbiddenException('Bạn không phải thành viên của dự án này');
  }

  private async refuse(exists: Promise<number>): Promise<never> {
    if (!(await exists)) throw new NotFoundException('Không tìm thấy hồ sơ');
    throw new ForbiddenException('Bạn không có quyền xem văn bản này. Chỉ người lập, người được giao duyệt hoặc người được cấp quyền Theo dõi hồ sơ mới xem được');
  }
}
