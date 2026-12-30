import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DocStatus, Prisma } from '@prisma/client';
import { DocumentAccess } from '../auth/document-access';
import { PrismaService } from '../prisma/prisma.service';
import { WorkflowAccess } from '../workflow-engine/services/access.service';

export type RecordKind = 'document' | 'selection' | 'payment';
export type RecordStage = 'ESTIMATE' | 'PLAN' | 'SELECTION' | 'PAYMENT';
export interface ProjectRecord {
  kind: RecordKind; id: string; stage: RecordStage; type: string; title: string; number: string;
  status: string; progress?: { done: number; total: number }; authorName: string; updatedAt: Date; href: string;
  /** Hồ sơ quy trình đã ghi văn bản này; danh sách chỉ hiện hồ sơ đó. */
  caseId?: string; canEdit: boolean; canDelete: boolean;
}

const DOCUMENTS: Record<string, { stage: RecordStage; title: string }> = {
  TT_DUTOAN: { stage: 'ESTIMATE', title: 'Tờ trình dự toán' },
  QD_DUTOAN: { stage: 'ESTIMATE', title: 'Quyết định dự toán' },
  TT_KHLCNT: { stage: 'PLAN', title: 'Tờ trình KHLCNT' },
  BC_KHLCNT: { stage: 'PLAN', title: 'Báo cáo thẩm định KHLCNT' },
  QD_KHLCNT: { stage: 'PLAN', title: 'Quyết định KHLCNT' },
};
const EDITABLE: DocStatus[] = [DocStatus.DRAFT, DocStatus.REJECTED];
/** Bước đã làm gì đó: có tệp, đã xong hoặc đã trình. Hồ sơ có bước như vậy phải giữ lại. */
const touched = (step: { status: string; attachmentPath: string | null; data: unknown }) =>
  !['NOT_STARTED', 'IN_PROGRESS'].includes(step.status) || !!step.attachmentPath || !!(step.data as any)?._attachments?.length;

/** Hồ sơ lập bằng biểu mẫu có sẵn của một dự án, gom theo giai đoạn để hiện chung với hồ sơ theo quy trình. */
@Injectable()
export class ProjectRecordsService {
  constructor(private readonly prisma: PrismaService, private readonly cases: WorkflowAccess) {}

  async list(projectId: string, userId: string, role?: string): Promise<ProjectRecord[]> {
    const { admin, open } = await this.access(projectId, userId, role);
    const reads = new DocumentAccess(this.prisma);
    const who = await reads.reader(userId);
    const [documents, selections, payments] = await Promise.all([
      this.prisma.document.findMany({
        where: { projectId, type: { in: Object.keys(DOCUMENTS) as any }, AND: [reads.documents(who)] }, orderBy: { createdAt: 'asc' },
        select: { id: true, type: true, status: true, data: true, parentId: true, createdBy: true, updatedAt: true, creator: { select: { name: true } }, parent: { select: { id: true, type: true, parentId: true } }, _count: { select: { reviews: true, children: true, derivedDocuments: true, contractorSelections: true, approvalRequests: true } } },
      }),
      this.prisma.contractorSelection.findMany({
        where: { projectId, AND: [reads.selections(who)] }, orderBy: { createdAt: 'asc' },
        select: { id: true, tenGoiThau: true, procurementMethod: true, soHopDong: true, createdBy: true, updatedAt: true, creator: { select: { name: true } }, steps: { select: { id: true, status: true, attachmentPath: true, data: true, updatedAt: true } }, _count: { select: { payments: true } } },
      }),
      this.prisma.payment.findMany({
        where: { projectId, AND: [reads.payments(who)] }, orderBy: { createdAt: 'asc' },
        select: { id: true, maSoHD: true, contractPackageType: true, createdBy: true, updatedAt: true, creator: { select: { name: true } }, contractorSelection: { select: { tenGoiThau: true } }, steps: { select: { id: true, status: true, attachmentPath: true, data: true, updatedAt: true } } },
      }),
    ]);
    const ids = [...documents, ...selections, ...payments].map((item) => item.id);
    const stepIds = [...selections, ...payments].flatMap((item) => item.steps.map((step) => step.id));
    const [links, submitted] = await Promise.all([
      this.prisma.wfLegacyLink.findMany({ where: { legacyId: { in: [...ids, ...stepIds] } }, select: { legacyId: true, caseId: true } }),
      this.submitted([...ids, ...stepIds]),
    ]);
    const caseOf = new Map(links.map((link) => [link.legacyId, link.caseId]));
    const mine = (createdBy: string) => open && (admin || createdBy === userId);
    const progress = (steps: Array<{ status: string }>) => ({ done: steps.filter((step) => step.status === 'COMPLETED').length, total: steps.length });
    const latest = (item: { updatedAt: Date; steps: Array<{ updatedAt: Date }> }) => item.steps.reduce((last, step) => (step.updatedAt > last ? step.updatedAt : last), item.updatedAt);
    const state = ({ done, total }: { done: number; total: number }) => (total && done === total ? 'COMPLETED' : 'IN_PROGRESS');
    const query = `?project=${encodeURIComponent(projectId)}`;
    return [
      ...documents.map((item): ProjectRecord => {
        const { stage, title } = DOCUMENTS[item.type];
        const data = (item.data || {}) as Record<string, unknown>;
        const root = item.parent?.type === 'QD_DUTOAN' ? item.parent.id : item.parent?.parentId;
        const caseId = caseOf.get(item.id);
        const free = !caseId && mine(item.createdBy);
        return {
          kind: 'document', id: item.id, stage, type: item.type, title, number: String(data.SoVanBan || data.SoToTrinh || data.SoQuyetDinh || ''), status: item.status, authorName: item.creator.name, updatedAt: item.updatedAt, ...(caseId ? { caseId } : {}),
          href: stage === 'ESTIMATE' ? `/dashboard/mua-sam/thiet-bi/du-toan${query}&open=${item.id}` : root ? `/dashboard/mua-sam/khlcnt/${root}${query}` : `/dashboard/mua-sam/thiet-bi/khlcnt${query}`,
          canEdit: free && EDITABLE.includes(item.status), canDelete: free && item.status === DocStatus.DRAFT && !submitted.has(item.id) && Object.values(item._count).every((count) => !count),
        };
      }),
      ...selections.map((item): ProjectRecord => {
        const done = progress(item.steps);
        const caseId = caseOf.get(item.id);
        const free = !caseId && mine(item.createdBy);
        return {
          kind: 'selection', id: item.id, stage: 'SELECTION', type: item.procurementMethod, title: item.tenGoiThau, number: item.soHopDong || '', status: state(done), progress: done, authorName: item.creator.name, updatedAt: latest(item), ...(caseId ? { caseId } : {}),
          href: `/dashboard/lua-chon-nha-thau/${item.id}`, canEdit: free,
          canDelete: free && !item._count.payments && !item.soHopDong && !item.steps.some(touched) && ![item.id, ...item.steps.map((step) => step.id)].some((id) => submitted.has(id)),
        };
      }),
      ...payments.map((item): ProjectRecord => {
        const done = progress(item.steps);
        const caseId = caseOf.get(item.id);
        const free = !caseId && mine(item.createdBy);
        return {
          kind: 'payment', id: item.id, stage: 'PAYMENT', type: item.contractPackageType, title: `Thanh toán: ${item.contractorSelection.tenGoiThau}`, number: item.maSoHD || '', status: state(done), progress: done, authorName: item.creator.name, updatedAt: latest(item), ...(caseId ? { caseId } : {}),
          href: `/dashboard/thanh-toan/${item.id}`, canEdit: free, canDelete: free && !item.steps.some(touched) && ![item.id, ...item.steps.map((step) => step.id)].some((id) => submitted.has(id)),
        };
      }),
    ];
  }

  /** Số hồ sơ mỗi giai đoạn mà người xem không được đọc, để không lập trùng việc người khác đang làm. Không lộ nội dung. */
  async hidden(projectId: string, userId: string, role?: string): Promise<Record<RecordStage, number>> {
    await this.access(projectId, userId, role);
    const reads = new DocumentAccess(this.prisma);
    const who = await reads.reader(userId);
    const output: Record<RecordStage, number> = { ESTIMATE: 0, PLAN: 0, SELECTION: 0, PAYMENT: 0 };
    if (who.all || who.projectIds.includes(projectId)) return output;
    // Lấy tổng trừ phần đọc được; phủ định thẳng điều kiện đọc sẽ bỏ sót những dòng có cột để trống.
    const scope = await this.cases.caseScope(await this.cases.actor(userId));
    const documents = (AND: Prisma.DocumentWhereInput[]) => this.prisma.document.groupBy({ by: ['type'], where: { projectId, type: { in: Object.keys(DOCUMENTS) as any }, AND }, _count: true });
    const cases = (AND: Prisma.WfCaseWhereInput[]) => this.prisma.wfCase.groupBy({ by: ['caseType'], where: { projectId, status: { not: 'CANCELLED' }, AND }, _count: true });
    const [allDocuments, myDocuments, allCases, myCases, selections, mySelections, payments, myPayments] = await Promise.all([
      documents([]), documents([reads.documents(who)]), cases([]), cases([scope]),
      this.prisma.contractorSelection.count({ where: { projectId } }), this.prisma.contractorSelection.count({ where: { projectId, AND: [reads.selections(who)] } }),
      this.prisma.payment.count({ where: { projectId } }), this.prisma.payment.count({ where: { projectId, AND: [reads.payments(who)] } }),
    ]);
    const caseStage: Record<string, RecordStage> = { ESTIMATE: 'ESTIMATE', PLAN: 'PLAN', LCNT: 'SELECTION', PAYMENT: 'PAYMENT' };
    for (const [rows, sign] of [[allDocuments, 1], [myDocuments, -1]] as const) for (const row of rows) output[DOCUMENTS[row.type].stage] += sign * row._count;
    for (const [rows, sign] of [[allCases, 1], [myCases, -1]] as const) for (const row of rows) { const stage = caseStage[row.caseType.split('_')[0]]; if (stage) output[stage] += sign * row._count; }
    output.SELECTION += selections - mySelections; output.PAYMENT += payments - myPayments;
    return output;
  }

  /** Chỉ xóa bản nháp chưa ai dùng tới. Hồ sơ đã trình, đã duyệt hoặc đã sinh hồ sơ khác thì giữ nguyên. */
  async remove(projectId: string, kind: string, id: string, userId: string, role?: string): Promise<{ deleted: true; title: string }> {
    return this.prisma.$transaction(async (tx) => {
      const record = (await new ProjectRecordsService(tx as unknown as PrismaService, this.cases).list(projectId, userId, role)).find((item) => item.kind === kind && item.id === id);
      if (!record) throw new NotFoundException('Không tìm thấy hồ sơ trong dự án này');
      if (record.caseId) throw new BadRequestException('Văn bản này thuộc một hồ sơ quy trình. Hãy hủy ở hồ sơ đó');
      if (!record.canEdit && !record.canDelete && !['DRAFT', 'IN_PROGRESS'].includes(record.status)) throw new BadRequestException('Hồ sơ đã trình hoặc đã duyệt nên phải giữ lại');
      if (!record.canEdit) throw new ForbiddenException('Chỉ người lập hoặc quản trị viên xóa được, khi dự án còn đang thực hiện');
      if (!record.canDelete) throw new BadRequestException('Hồ sơ đã có tệp, đã từng trình duyệt hoặc đã được bước sau dùng nên phải giữ lại lịch sử');
      if (kind === 'document') await tx.document.delete({ where: { id } });
      else if (kind === 'selection') { await tx.procurementStep.deleteMany({ where: { contractorSelectionId: id } }); await tx.contractorSelection.delete({ where: { id } }); }
      else { await tx.paymentStep.deleteMany({ where: { paymentId: id } }); await tx.payment.delete({ where: { id } }); }
      await tx.projectLog.create({ data: { projectId, stepKey: ({ ESTIMATE: 'du_toan', PLAN: 'khlcnt', SELECTION: 'lcnt', PAYMENT: 'thanh_toan' })[record.stage], action: 'DELETE_DRAFT', message: `Xóa bản nháp: ${record.title}`, userId } });
      return { deleted: true as const, title: record.title };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }).catch((error) => {
      if (['P2034', 'P2003', 'P2014', 'P2025'].includes(error?.code)) throw new ConflictException('Hồ sơ vừa thay đổi. Tải lại trang rồi thử lại');
      throw error;
    });
  }

  private async access(projectId: string, userId: string, role?: string) {
    const project = await this.prisma.project.findUnique({ where: { id: projectId }, select: { status: true, members: { where: { userId }, select: { role: true } } } });
    if (!project) throw new NotFoundException('Không tìm thấy dự án');
    if (role !== 'ADMIN' && !project.members.length) throw new ForbiddenException('Bạn không phải thành viên của dự án');
    return { admin: role === 'ADMIN', open: project.status === 'IN_PROGRESS' };
  }

  /** Văn bản, bước đã nằm trong một yêu cầu hoặc bộ hồ sơ trình duyệt, kể cả đã thu hồi. */
  private async submitted(ids: string[]): Promise<Set<string>> {
    if (!ids.length) return new Set();
    const [requests, targets, items, old] = await Promise.all([
      this.prisma.approvalRequest.findMany({ where: { OR: [{ documentId: { in: ids } }, { procurementStepId: { in: ids } }] }, select: { documentId: true, procurementStepId: true } }),
      this.prisma.approvalDossier.findMany({ where: { targetId: { in: ids } }, select: { targetId: true } }),
      this.prisma.approvalDossierItem.findMany({ where: { entityId: { in: ids } }, select: { entityId: true } }),
      this.prisma.stepApprovalRequest.findMany({ where: { stepId: { in: ids } }, select: { stepId: true } }),
    ]);
    return new Set([...requests.flatMap((item) => [item.documentId, item.procurementStepId]), ...targets.map((item) => item.targetId), ...items.map((item) => item.entityId), ...old.map((item) => item.stepId)].filter((id): id is string => !!id));
  }
}
