import { templateLabels } from '../workflow-engine/core/suggest';
import { requiredEnv } from '../utils/required-env';
import { Injectable, BadRequestException, ConflictException, NotFoundException, ForbiddenException, Optional } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { JwtService } from '@nestjs/jwt';
import { DocType, DocStatus, Prisma, Role, ProcurementType } from '@prisma/client';
import { generateBaoCaoKHLCNT } from './docx-generator';
import {
  generateDuToanCoverDocx,
  generateDuToanDocx,
  getDuToanTemplateFields,
  hasDuToanCoverTemplate,
} from './dutoan-docx-generator';
import {
  generateKhlcntCoverDocx,
  generateKhlcntDocx,
  getKhlcntTemplateFields,
  getKhlcntTemplateSource,
  hasKhlcntCoverTemplate,
} from './khlcnt-docx-generator';
import { MinioService } from '../minio/minio.service';
import {
  appendDocxAttachment,
  prepareWorkflowTemplateData,
  validateDocxAttachmentForMerge,
} from '../utils/docx-template-renderer';
import { DocumentAccess } from '../auth/document-access';
import { getOnlyOfficeAppUrl, OFFICE_VIEWER, VIEW_ONLY } from '../utils/onlyoffice-url';
import * as path from 'path';
import * as JSZip from 'jszip';
import { WorkflowLegacyBridge } from '../workflow-engine/services/legacy.service';

function mergeDocumentSourceData(
  source: Record<string, any>,
  current: Record<string, any>,
): Record<string, any> {
  const merged = { ...source };
  for (const [key, value] of Object.entries(current)) {
    const isEmpty = value === undefined
      || value === null
      || value === ''
      || (Array.isArray(value) && value.length === 0);
    if (!isEmpty || merged[key] === undefined) merged[key] = value;
  }
  return merged;
}

@Injectable()
export class DocumentsService {
  constructor(
    private prisma: PrismaService,
    private jwtService: JwtService,
    private minio: MinioService,
    @Optional() private readonly workflow?: WorkflowLegacyBridge,
  ) { }

  readonly reads = new DocumentAccess(this.prisma);

  /** Văn bản thuộc hồ sơ quy trình động luôn trả đúng tệp đã duyệt, kèm kiểm tra mã băm. */
  private async approvedFile(id: string, part: 'DOCUMENT' | 'COVER'): Promise<Buffer | null> {
    const file = await this.workflow?.storedFile(id, part);
    if (!file) return null;
    const buffer = await this.minio.download(file.objectPath);
    if (createHash('sha256').update(buffer).digest('hex') !== file.sha256) {
      throw new ConflictException('Tệp trong kho không khớp mã băm đã duyệt');
    }
    return buffer;
  }

  private getInitialStatus(type: DocType): DocStatus {
    const supportingTypes: DocType[] = [
      DocType.TT_DUTOAN,
      DocType.TT_KHLCNT,
      DocType.BC_KHLCNT,
    ];
    if (supportingTypes.includes(type)) {
      return DocStatus.COMPLETED;
    }
    return DocStatus.DRAFT;
  }

  /**
   * Validate sequential workflow for Thầu Sách (THAU_SACH):
   * Step 1: Đặt sách (DatSachProject with status=COMPLETED)
   * Step 2: Phê duyệt dự toán
   * Step 3: Phê duyệt KHLCNT
   *
   * For Thầu Thiết Bị (THAU_THIET_BI):
   * Step 1: Phê duyệt dự toán (no restriction)
   * Step 2: Phê duyệt KHLCNT
   */
  private async validateWorkflowForDuToan(projectId: string, procurementType: ProcurementType) {
    if (procurementType === ProcurementType.THAU_SACH) {
      const datSachCompleted = await this.prisma.datSachProject.findFirst({
        where: { projectId, status: 'COMPLETED' },
      }) || await this.workflow?.completedBook(projectId);
      if (!datSachCompleted) {
        throw new BadRequestException(
          'Phải hoàn thành bước Đặt sách trước khi tạo Phê duyệt Dự toán (Thầu Sách).',
        );
      }
    }
    this.requireFullFlow(procurementType);
    // THAU_THIET_BI: no restriction, can create directly
  }

  /** Dự án dưới 100 triệu có luồng hồ sơ riêng, không đi qua dự toán và KHLCNT. */
  private requireFullFlow(procurementType: ProcurementType | null) {
    if (procurementType === ProcurementType.DUOI_100TR) {
      throw new BadRequestException(
        'Dự án gói thầu dưới 100 triệu không lập dự toán hoặc KHLCNT. Mở mục "Gói thầu dưới 100 triệu" để làm tiếp.',
      );
    }
  }

  async create(
    userId: string,
    type: DocType,
    data: any,
    parentId?: string,
    assignedTo?: string,
    projectId?: string,
    sourceDocumentId?: string,
  ) {
    const sourceDocument = sourceDocumentId
      ? await this.prisma.document.findUnique({ where: { id: sourceDocumentId } })
      : null;
    if (sourceDocumentId && !sourceDocument) {
      throw new NotFoundException('Không tìm thấy văn bản nguồn');
    }
    const parentDocument = parentId
      ? await this.prisma.document.findUnique({ where: { id: parentId } })
      : null;
    if (parentId && !parentDocument) {
      throw new NotFoundException('Không tìm thấy văn bản cha');
    }
    // Văn bản mới chép nội dung của văn bản nguồn, nên phải đọc được nguồn mới được lập.
    for (const source of [sourceDocument, parentDocument]) if (source) await this.reads.requireDocument(userId, source.id);
    if (!projectId && sourceDocument?.projectId) {
      projectId = sourceDocument.projectId;
    }

    // If parentId is provided and projectId is not, inherit from parent document
    if (!projectId && parentDocument?.projectId) {
      projectId = parentDocument.projectId;
    }
    if (
      projectId
      && parentDocument?.projectId
      && parentDocument.projectId !== projectId
    ) {
      throw new BadRequestException(
        'Văn bản cha không thuộc dự án đã chọn',
      );
    }

    // Validate project exists if provided
    let projectType: ProcurementType | null = null;
    let projectName = '';
    if (projectId) {
      const project = await this.prisma.project.findUnique({ where: { id: projectId } });
      if (!project) throw new NotFoundException('Không tìm thấy dự án');
      this.requireFullFlow(project.procurementType);
      projectType = project.procurementType;
      projectName = project.tenDuAn;
      await this.reads.requireMember(userId, projectId);
    }

    // `parentId` anchors a stage (for example KHLCNT → QĐ Dự toán).
    // `sourceDocumentId` links a decision to the exact approved proposal from
    // which it inherited its data.
    if (sourceDocumentId) {
      const source = sourceDocument!;
      const expectedSourceType =
        type === DocType.QD_DUTOAN ? DocType.TT_DUTOAN
          : type === DocType.QD_KHLCNT ? DocType.TT_KHLCNT
            : null;
      if (expectedSourceType && source.type !== expectedSourceType) {
        throw new BadRequestException(`Văn bản nguồn phải có loại ${expectedSourceType}`);
      }
      if (
        source.status !== DocStatus.COMPLETED
        && source.status !== DocStatus.APPROVED
      ) {
        throw new BadRequestException('Văn bản nguồn chưa hoàn thành');
      }
      if (projectId && source.projectId && source.projectId !== projectId) {
        throw new BadRequestException('Văn bản nguồn không thuộc dự án đã chọn');
      }
      if (type === DocType.QD_KHLCNT && parentId && source.parentId !== parentId) {
        throw new BadRequestException('Tờ trình KHLCNT không thuộc Quyết định dự toán đã chọn');
      }
    }
    if (
      projectType === ProcurementType.THAU_THIET_BI
      && ([DocType.QD_DUTOAN, DocType.QD_KHLCNT] as DocType[]).includes(type)
      && !sourceDocumentId
    ) {
      throw new BadRequestException(
        'Phải chọn Tờ trình đã hoàn thành làm văn bản nguồn',
      );
    }
    if (
      projectType === ProcurementType.THAU_THIET_BI
      && ([DocType.QD_DUTOAN, DocType.QD_KHLCNT] as DocType[]).includes(type)
    ) {
      const decisionNumber =
        data?.SoVanBan
        ?? data?.soVanBan
        ?? data?.SoQuyetDinh
        ?? data?.soQuyetDinh;
      if (!String(decisionNumber || '').trim()) {
        throw new BadRequestException(
          'Vui lòng nhập số Quyết định; hệ thống không dùng số Tờ trình thay thế',
        );
      }
    }

    // KHLCNT docs need an approved QD_DUTOAN parent
    if (([DocType.TT_KHLCNT, DocType.BC_KHLCNT, DocType.QD_KHLCNT] as DocType[]).includes(type)) {
      if (!parentId) throw new BadRequestException('Phải chọn quyết định dự toán đã duyệt');
      if (
        !parentDocument
        || parentDocument.type !== DocType.QD_DUTOAN
        || parentDocument.status !== DocStatus.APPROVED
      ) {
        throw new BadRequestException('Quyết định dự toán chưa được phê duyệt');
      }
    }

    const status = this.getInitialStatus(type);
    const inheritedData =
      (sourceDocument?.data as Record<string, any>)
      || (
        ([DocType.TT_KHLCNT, DocType.BC_KHLCNT] as DocType[]).includes(type)
          ? (parentDocument?.data as Record<string, any>)
          : undefined
      )
      || {};
    const mergedData = mergeDocumentSourceData(inheritedData, data || {});
    if (type === DocType.TT_DUTOAN && mergedData.SoVanBan) {
      mergedData.SoToTrinh = mergedData.SoVanBan;
    }
    if (type === DocType.QD_DUTOAN && mergedData.SoVanBan) {
      mergedData.SoQuyetDinh = mergedData.SoVanBan;
    }
    if (projectName) {
      mergedData.TenDuAn = projectName;
      mergedData.tenDuAn = projectName;
    }
    const normalizedData = prepareWorkflowTemplateData(mergedData);
    const doc = await this.prisma.document.create({
      data: {
        type,
        status,
        data: normalizedData,
        parentId,
        sourceDocumentId,
        createdBy: userId,
        projectId,
        procurementType: projectType,
        ...(assignedTo ? { assignedTo } : {}),
      },
      include: {
        creator: { select: { id: true, name: true, email: true, role: true } },
        parent: { select: { id: true, type: true, status: true } },
        sourceDocument: { select: { id: true, type: true, status: true } },
      },
    });

    await this.prisma.review.create({
      data: {
        documentId: doc.id,
        userId,
        action:
          status === DocStatus.COMPLETED ? 'COMPLETE' : 'CREATE_DRAFT',
      },
    });

    return doc;
  }

  async createDuToanBatch(
    userId: string,
    ttData: any,
    qdData: any,
    assignedTo?: string,
    projectId?: string,
  ) {
    let projectType: ProcurementType | null = null;
    if (projectId) {
      const project = await this.prisma.project.findUnique({ where: { id: projectId } });
      if (!project) throw new NotFoundException('Không tìm thấy dự án');
      projectType = project.procurementType;
      await this.reads.requireMember(userId, projectId);
    }

    // Workflow validation: Thầu Sách must complete Đặt sách first
    await this.validateWorkflowForDuToan(projectId!, projectType!);

    const [ttDoc, qdDoc] = await this.prisma.$transaction(async (tx) => {
      const tt = await tx.document.create({
        data: {
          type: DocType.TT_DUTOAN,
          status: DocStatus.COMPLETED,
          data: prepareWorkflowTemplateData(ttData || {}),
          createdBy: userId,
          assignedTo: null,
          projectId,
          procurementType: projectType,
        },
        include: { creator: { select: { id: true, name: true, email: true, role: true } } },
      });
      await tx.review.create({
        data: { documentId: tt.id, userId, action: 'COMPLETE' },
      });

      const qd = await tx.document.create({
        data: {
          type: DocType.QD_DUTOAN,
          status: DocStatus.DRAFT,
          data: prepareWorkflowTemplateData(qdData || {}),
          sourceDocumentId: tt.id,
          createdBy: userId,
          assignedTo: null,
          projectId,
          procurementType: projectType,
        },
        include: { creator: { select: { id: true, name: true, email: true, role: true } } },
      });
      await tx.review.create({
        data: { documentId: qd.id, userId, action: 'CREATE_DRAFT' },
      });

      return [tt, qd];
    });

    return { ttDoc, qdDoc };
  }

  async findByType(
    types: DocType[],
    userId: string,
    projectId?: string,
    page: number = 1,
    limit: number = 20,
    procurementType?: ProcurementType,
  ) {
    const where: Prisma.DocumentWhereInput = {
      type: { in: types },
      AND: [this.reads.documents(await this.reads.reader(userId))],
      ...(projectId ? { projectId } : {}),
      // Hai luồng dùng chung loại văn bản nên phải lọc theo loại dự án.
      ...(procurementType ? { project: { procurementType } } : {}),
    };

    const skip = (page - 1) * limit;

    const [documents, total] = await Promise.all([
      this.prisma.document.findMany({
        where,
        include: {
          creator: { select: { id: true, name: true, email: true, role: true } },
          assignee: { select: { id: true, name: true, role: true } },
          parent: { select: { id: true, type: true, data: true, status: true } },
          sourceDocument: { select: { id: true, type: true, data: true, status: true } },
          project: { select: { id: true, tenDuAn: true, procurementType: true } },
          reviews: {
            include: { user: { select: { id: true, name: true, role: true } } },
            orderBy: { createdAt: 'desc' },
            take: 10,
          },
        },
        orderBy: { createdAt: 'desc' },
        take: limit,
        skip,
      }),
      this.prisma.document.count({ where }),
    ]);

    return {
      documents,
      pagination: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  async findByProject(projectId: string, userId: string) {
    return this.prisma.document.findMany({
      where: { projectId, AND: [this.reads.documents(await this.reads.reader(userId))] },
      include: {
        creator: { select: { id: true, name: true, email: true, role: true } },
        assignee: { select: { id: true, name: true, role: true } },
        parent: { select: { id: true, type: true, data: true, status: true } },
        sourceDocument: { select: { id: true, type: true, data: true, status: true } },
        reviews: {
          include: { user: { select: { id: true, name: true, role: true } } },
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  /** Có `userId` thì kiểm tra quyền đọc; không có là lời gọi nội bộ đã kiểm tra trước. */
  async findOne(id: string, userId?: string) {
    if (userId) await this.reads.requireDocument(userId, id);
    const doc = await this.prisma.document.findUnique({
      where: { id },
      include: {
        creator: { select: { id: true, name: true, email: true, role: true } },
        parent: { select: { id: true, type: true, data: true, status: true } },
        sourceDocument: { select: { id: true, type: true, data: true, status: true } },
        project: { select: { id: true, tenDuAn: true, procurementType: true, status: true } },
        children: {
          ...(userId ? { where: this.reads.documents(await this.reads.reader(userId)) } : {}),
          include: {
            creator: { select: { id: true, name: true, role: true } },
            reviews: {
              include: { user: { select: { id: true, name: true, role: true } } },
              orderBy: { createdAt: 'desc' },
              take: 1,
            },
          },
          orderBy: { createdAt: 'desc' },
        },
        reviews: {
          include: { user: { select: { id: true, name: true, role: true } } },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
    if (!doc) throw new NotFoundException('Không tìm thấy tài liệu');
    return doc;
  }

  async findByParent(parentId: string, userId: string) {
    return this.prisma.document.findMany({
      where: { parentId, AND: [this.reads.documents(await this.reads.reader(userId))] },
      include: {
        creator: { select: { id: true, name: true, email: true, role: true } },
        reviews: {
          include: { user: { select: { id: true, name: true, role: true } } },
          orderBy: { createdAt: 'asc' },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async resubmit(id: string, userId: string, data?: any) {
    await this.workflow?.assertEditable(id);
    const doc = await this.prisma.document.findUnique({ where: { id } });
    if (!doc) throw new NotFoundException('Không tìm thấy tài liệu');
    const editableStatuses: DocStatus[] = [
      DocStatus.DRAFT,
      DocStatus.REJECTED,
      DocStatus.COMPLETED,
    ];
    if (!editableStatuses.includes(doc.status)) {
      throw new BadRequestException(
        'Văn bản đã phê duyệt hoặc đang chờ duyệt không thể chỉnh sửa trực tiếp; hãy mở lại văn bản trước khi sửa',
      );
    }
    const actor = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { role: true },
    });
    if (doc.createdBy !== userId && actor?.role !== Role.ADMIN) {
      throw new ForbiddenException(
        'Chỉ người tạo hoặc Admin mới được chỉnh sửa văn bản',
      );
    }

    const isRejected = doc.status === DocStatus.REJECTED;
    const newStatus = isRejected ? this.getInitialStatus(doc.type) : doc.status;
    let normalizedData: Record<string, any> | undefined;
    if (data) {
      const mergedData = mergeDocumentSourceData(
        (doc.data as Record<string, any>) || {},
        data,
      );
      if (doc.type === DocType.TT_DUTOAN && mergedData.SoVanBan) {
        mergedData.SoToTrinh = mergedData.SoVanBan;
      }
      if (doc.type === DocType.QD_DUTOAN && mergedData.SoVanBan) {
        mergedData.SoQuyetDinh = mergedData.SoVanBan;
      }
      if (doc.projectId) {
        const project = await this.prisma.project.findUnique({
          where: { id: doc.projectId },
          select: { tenDuAn: true },
        });
        if (project) {
          mergedData.TenDuAn = project.tenDuAn;
          mergedData.tenDuAn = project.tenDuAn;
        }
      }
      normalizedData = prepareWorkflowTemplateData(mergedData);
    }
    const updated = await this.prisma.document.update({
      where: { id },
      data: {
        status: newStatus,
        ...(normalizedData ? { data: normalizedData } : {}),
      },
      include: { creator: { select: { id: true, name: true, email: true, role: true } } },
    });
    await this.prisma.review.create({
      data: {
        documentId: id,
        userId,
        action:
          newStatus === DocStatus.COMPLETED
            ? 'COMPLETE'
            : isRejected
              ? 'UPDATE_AFTER_REJECTION'
              : 'UPDATE_DRAFT',
      },
    });

    // When a source TT_KHLCNT is edited, propagate updated packages to any editable child QD_KHLCNT
    if (doc.type === DocType.TT_KHLCNT && normalizedData) {
      const updatedPackages = normalizedData.packages ?? normalizedData.goiThau;
      if (Array.isArray(updatedPackages) && updatedPackages.length > 0) {
        const linkedDecisions = await this.prisma.document.findMany({
          where: {
            sourceDocumentId: id,
            type: DocType.QD_KHLCNT,
            status: { in: [DocStatus.DRAFT, DocStatus.REJECTED] },
          },
          select: { id: true, data: true },
        });
        for (const qd of linkedDecisions) {
          const qdRaw = ((qd.data as Record<string, any>) || {});
          const syncedQdData = prepareWorkflowTemplateData({
            ...qdRaw,
            packages: updatedPackages,
            goiThau: updatedPackages,
          });
          await this.prisma.document.update({
            where: { id: qd.id },
            data: { data: syncedQdData },
          });
        }
      }
    }

    return updated;
  }

  async reopen(id: string, userId: string) {
    await this.workflow?.assertEditable(id);
    const doc = await this.prisma.document.findUnique({ where: { id } });
    if (!doc) throw new NotFoundException('Không tìm thấy tài liệu');
    const actor = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { role: true },
    });
    if (doc.createdBy !== userId && actor?.role !== Role.ADMIN) {
      throw new ForbiddenException(
        'Chỉ người tạo hoặc Admin mới được mở lại văn bản',
      );
    }
    if (
      doc.status === DocStatus.PENDING_APPROVAL ||
      doc.status === DocStatus.PENDING_HEAD ||
      doc.status === DocStatus.PENDING_DIRECTOR
    ) {
      throw new BadRequestException(
        'Văn bản đang chờ phê duyệt, không thể mở lại trực tiếp',
      );
    }
    const targetStatus = this.getInitialStatus(doc.type);
    const updated = await this.prisma.document.update({
      where: { id },
      data: { status: targetStatus },
      include: { creator: { select: { id: true, name: true, email: true, role: true } } },
    });
    await this.prisma.review.create({
      data: {
        documentId: id,
        userId,
        action: 'REOPEN',
      },
    });
    return updated;
  }

  async delegate(parentId: string, userId: string, employeeId: string) {
    // Delegation check - any ADMIN can delegate
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { role: true },
    });
    if (user?.role !== 'ADMIN') {
      throw new ForbiddenException('Chỉ Admin mới có thể ủy quyền');
    }
    const approved = await this.prisma.document.findMany({
      where: {
        parentId,
        type: DocType.TT_KHLCNT,
        status: { in: [DocStatus.COMPLETED, DocStatus.APPROVED] },
      },
    });
    if (approved.length === 0) {
      throw new BadRequestException('Tờ trình KHLCNT phải được duyệt trước khi ủy quyền');
    }
    const employee = await this.prisma.user.findUnique({ where: { id: employeeId } });
    if (!employee) throw new NotFoundException('Không tìm thấy nhân viên');

    await this.prisma.review.create({
      data: { documentId: approved[0].id, userId, action: 'DELEGATE', comment: employeeId },
    });
    return { delegated: true, employeeId, employeeName: employee.name };
  }

  async getApprovedDecisions(userId: string, projectId?: string) {
    const where: Prisma.DocumentWhereInput = {
      AND: [this.reads.documents(await this.reads.reader(userId))],
      type: { in: [DocType.QD_DUTOAN, DocType.QD_KHLCNT] },
      status: DocStatus.APPROVED,
    };
    if (projectId) {
      where.projectId = projectId;
    }
    return this.prisma.document.findMany({
      where,
      include: {
        creator: { select: { id: true, name: true, email: true, role: true } },
        parent: { select: { id: true, type: true, data: true } },
        project: { select: { id: true, tenDuAn: true, procurementType: true } },
        reviews: {
          where: { action: { in: ['APPROVE', 'APPROVE_HEAD'] } },
          include: { user: { select: { id: true, name: true, role: true } } },
          orderBy: { createdAt: 'asc' },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getStats(userId: string) {
    const mine = this.reads.documents(await this.reads.reader(userId));
    const docStats = await this.prisma.document.groupBy({
      where: mine,
      by: ['type', 'status'],
      _count: { id: true },
    });
    const recentReviews = await this.prisma.review.findMany({
      where: { document: mine },
      take: 15,
      orderBy: { createdAt: 'desc' },
      include: {
        user: { select: { id: true, name: true, role: true } },
        document: { select: { id: true, type: true, status: true } },
      },
    });
    return { docStats, recentReviews };
  }

  async getTemplateFields(type: DocType) {
    const result = await this.templateFields(type);
    return { ...result, labels: templateLabels(result.fields) };
  }

  private async templateFields(type: DocType) {
    switch (type) {
      case DocType.TT_DUTOAN:
      case DocType.QD_DUTOAN:
        return { fields: await getDuToanTemplateFields(type), templateSource: 'FILEMAU', coverAvailable: hasDuToanCoverTemplate() };
      case DocType.TT_KHLCNT:
      case DocType.QD_KHLCNT:
        return {
          fields: await getKhlcntTemplateFields(type),
          templateSource: getKhlcntTemplateSource(type),
          coverAvailable: hasKhlcntCoverTemplate(),
        };
      default:
        throw new BadRequestException('Loại tài liệu không có mẫu DOCX động');
    }
  }

  async generateDocx(id: string): Promise<Buffer> {
    const approved = await this.approvedFile(id, 'DOCUMENT');
    if (approved) return approved;
    const doc = await this.prisma.document.findUniqueOrThrow({
      where: { id },
      include: {
        sourceDocument: { select: { data: true } },
      },
    });
    const ownData = (doc.data as Record<string, any>) || {};
    const sourceData =
      (doc.sourceDocument?.data as Record<string, any>) || {};
    const ownAttachment =
      ownData.khaiToanAttachment ?? ownData._khaiToanAttachment;
    const sourceAttachment =
      sourceData.khaiToanAttachment ?? sourceData._khaiToanAttachment;
    const hasOwnAttachmentOverride =
      ownData.khaiToanAttachmentOverride === true
      || String(ownAttachment?.objectPath || '').startsWith(
        `documents/${doc.id}/`,
      );
    const attachment =
      doc.type === DocType.QD_DUTOAN
        && !hasOwnAttachmentOverride
        ? sourceAttachment ?? ownAttachment
        : ownAttachment ?? sourceAttachment;
    const d = attachment?.objectPath
      ? {
        ...ownData,
        khaiToanAttachment: attachment,
        FileKhaiToanDinhKem:
          attachment.originalName
          ?? attachment.fileName
          ?? ownData.FileKhaiToanDinhKem,
      }
      : ownData;
    let generated: Buffer;
    switch (doc.type) {
      case DocType.TT_DUTOAN:
        generated = await generateDuToanDocx('TT_DUTOAN', d);
        break;
      case DocType.QD_DUTOAN:
        generated = await generateDuToanDocx('QD_DUTOAN', {
          ...d,
          SoToTrinh: d.SoToTrinh || sourceData.SoToTrinh || sourceData.SoVanBan,
        });
        break;
      case DocType.TT_KHLCNT:
        generated = await generateKhlcntDocx('TT_KHLCNT', d);
        break;
      case DocType.BC_KHLCNT:
        generated = await generateBaoCaoKHLCNT({
          ...d,
          ngayLap: d.ngayLap ? new Date(d.ngayLap) : new Date(),
        } as any);
        break;
      case DocType.QD_KHLCNT:
        generated = await generateKhlcntDocx('QD_KHLCNT', d);
        break;
      default:
        throw new BadRequestException('Loại tài liệu không hỗ trợ');
    }

    if (
      ([DocType.TT_DUTOAN, DocType.QD_DUTOAN] as DocType[]).includes(
        doc.type,
      )
      && attachment?.objectPath
    ) {
      const attachmentBuffer = await this.minio.download(attachment.objectPath);
      generated = await appendDocxAttachment(generated, attachmentBuffer);
    }
    return generated;
  }

  /**
   * Render an unsaved form against the real DOCX template. The browser uses
   * this response for realtime preview, so preview and downloaded documents
   * always share exactly the same renderer and placeholder rules.
   */
  async generatePreviewDocx(
    type: string,
    data: Record<string, any>,
  ): Promise<Buffer> {
    switch (type) {
      case 'COVER_DUTOAN':
        return generateDuToanCoverDocx(data);
      case DocType.TT_DUTOAN:
        return generateDuToanDocx('TT_DUTOAN', data);
      case DocType.QD_DUTOAN:
        return generateDuToanDocx('QD_DUTOAN', data);
      case 'COVER_KHLCNT':
        return generateKhlcntCoverDocx(data);
      case DocType.TT_KHLCNT:
        return generateKhlcntDocx('TT_KHLCNT', data);
      case DocType.QD_KHLCNT:
        return generateKhlcntDocx('QD_KHLCNT', data);
      default:
        throw new BadRequestException(
          'Loại văn bản không hỗ trợ xem trước từ mẫu Word',
        );
    }
  }

  async generateDocumentBundle(id: string): Promise<{
    filename: string;
    files: Array<{ filename: string; buffer: Buffer }>;
  }> {
    const document = await this.prisma.document.findUnique({
      where: { id },
      include: { sourceDocument: true },
    });
    if (!document) throw new NotFoundException('Không tìm thấy tài liệu');

    const currentData = (document.data as Record<string, any>) || {};
    const sourceData = (document.sourceDocument?.data as Record<string, any>) || currentData;
    const files: Array<{ filename: string; buffer: Buffer }> = [];

    if ([DocType.TT_DUTOAN, DocType.QD_DUTOAN].includes(document.type as any)) {
      const proposalBuffer =
        document.type === DocType.TT_DUTOAN
          ? await this.generateDocx(id)
          : document.sourceDocument?.id
            ? await this.generateDocx(document.sourceDocument.id)
            : await generateDuToanDocx('TT_DUTOAN', sourceData);
      const approvedCover = await this.approvedFile(id, 'COVER');
      if (approvedCover || hasDuToanCoverTemplate()) {
        files.push({
          filename: '0. Phiếu trình ký phê duyệt dự toán.docx',
          buffer: approvedCover ?? await generateDuToanCoverDocx(sourceData),
        });
      } else {
        files.push({ filename: 'Luu-y.txt', buffer: Buffer.from('Chưa có file mẫu Phiếu trình ký Dự toán trong FileMau. Bộ hồ sơ này gồm các văn bản hiện có.', 'utf8') });
      }
      files.push({
        filename: '1. Tờ trình phê duyệt dự toán.docx',
        buffer: proposalBuffer,
      });
      if (document.type === DocType.QD_DUTOAN) {
        files.push({
          filename: '2. Quyết định phê duyệt dự toán.docx',
          buffer: await this.generateDocx(id),
        });
      }
      return {
        filename: `Hồ sơ Dự toán - ${currentData.TenDuAn || sourceData.TenDuAn || 'du-an'}.zip`,
        files,
      };
    }

    if ([DocType.TT_KHLCNT, DocType.QD_KHLCNT].includes(document.type as any)) {
      const approvedCover = await this.approvedFile(id, 'COVER');
      const approvedProposal = approvedCover
        ? await this.approvedFile(document.sourceDocument?.id ?? id, 'DOCUMENT')
        : null;
      if (approvedCover || hasKhlcntCoverTemplate()) {
        files.push({
          filename: '1. Phiếu trình ký phê duyệt KHLCNT.docx',
          buffer: approvedCover ?? await generateKhlcntCoverDocx(sourceData),
        });
      } else {
        files.push({ filename: 'Luu-y.txt', buffer: Buffer.from('Chưa có mẫu Phiếu trình ký KHLCNT trong FileMau. Tờ trình và Quyết định dùng biểu mẫu dựng sẵn của hệ thống khi chưa có bản gốc KHLCNT.', 'utf8') });
      }
      files.push({
        filename: '2. Tờ trình phê duyệt KHLCNT.docx',
        buffer: approvedProposal ?? await generateKhlcntDocx('TT_KHLCNT', sourceData),
      });
      if (document.type === DocType.QD_KHLCNT) {
        files.push({
          filename: '3. Quyết định phê duyệt KHLCNT.docx',
          buffer: await this.generateDocx(id),
        });
      }
      return {
        filename: `Hồ sơ KHLCNT - ${currentData.TenDuAn || sourceData.TenDuAn || 'du-an'}.zip`,
        files,
      };
    }

    return {
      filename: `${this.getDocFilename(document.type, currentData)}.zip`,
      files: [{
        filename: `${this.getDocFilename(document.type, currentData)}.docx`,
        buffer: await this.generateDocx(id),
      }],
    };
  }

  async generateCoverDocx(id: string): Promise<{
    filename: string;
    buffer: Buffer;
  }> {
    const document = await this.prisma.document.findUnique({
      where: { id },
      include: { sourceDocument: true },
    });
    if (!document) throw new NotFoundException('Không tìm thấy tài liệu');

    const currentData = (document.data as Record<string, any>) || {};
    const sourceData =
      (document.sourceDocument?.data as Record<string, any>) || currentData;
    const approvedCover = await this.approvedFile(id, 'COVER');
    if (approvedCover) return { filename: 'Phiếu trình ký.docx', buffer: approvedCover };

    if (
      [DocType.TT_DUTOAN, DocType.QD_DUTOAN].includes(document.type as any)
    ) {
      return {
        filename: 'Phiếu trình ký phê duyệt dự toán.docx',
        buffer: await generateDuToanCoverDocx(sourceData),
      };
    }
    if (
      [DocType.TT_KHLCNT, DocType.QD_KHLCNT].includes(document.type as any)
    ) {
      return {
        filename: 'Phiếu trình ký phê duyệt KHLCNT.docx',
        buffer: await generateKhlcntCoverDocx(sourceData),
      };
    }
    throw new BadRequestException(
      'Loại văn bản này không có mẫu Phiếu trình ký',
    );
  }

  async uploadKhaiToanAttachment(
    id: string,
    userId: string,
    file: { buffer: Buffer; originalname: string; mimetype: string; size: number },
  ) {
    await this.workflow?.assertEditable(id);
    const document = await this.prisma.document.findUnique({
      where: { id },
      include: {
        sourceDocument: { select: { data: true } },
      },
    });
    if (!document) throw new NotFoundException('Không tìm thấy tài liệu');
    if (!([DocType.TT_DUTOAN, DocType.QD_DUTOAN] as DocType[]).includes(document.type)) {
      throw new BadRequestException('File khái toán chỉ áp dụng cho hồ sơ Dự toán');
    }
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { role: true },
    });
    if (document.createdBy !== userId && user?.role !== Role.ADMIN) {
      throw new ForbiddenException('Bạn không có quyền thay file khái toán của tài liệu này');
    }
    if (
      document.type === DocType.QD_DUTOAN
      && ([DocStatus.PENDING_APPROVAL, DocStatus.APPROVED] as DocStatus[])
        .includes(document.status)
    ) {
      throw new BadRequestException(
        'Không thể thay phụ lục khi Quyết định đang chờ duyệt hoặc đã được duyệt',
      );
    }

    const extension = path.extname(file.originalname).toLowerCase();
    if (extension !== '.docx') {
      throw new BadRequestException(
        'Phụ lục khái toán phải là file DOCX để ghép vào Tờ trình hoặc Quyết định',
      );
    }
    try {
      await validateDocxAttachmentForMerge(file.buffer);
    } catch (error) {
      throw new BadRequestException(
        error instanceof Error
          ? error.message
          : 'File khái toán không phải là DOCX hợp lệ',
      );
    }
    const safeName = file.originalname
      .normalize('NFKD')
      .replace(/[^\w.\-]+/g, '-')
      .replace(/-+/g, '-');
    const objectPath = `documents/${id}/khai-toan/${Date.now()}-${safeName}`;
    await this.minio.upload(
      objectPath,
      file.buffer,
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    );

    const attachment = {
      objectPath,
      originalName: file.originalname,
      mimeType: file.mimetype,
      size: file.size,
      uploadedAt: new Date().toISOString(),
    };
    const currentData = (document.data as Record<string, any>) || {};
    const previousAttachment = currentData.khaiToanAttachment ?? currentData._khaiToanAttachment;
    let updated;
    try {
      updated = await this.prisma.document.update({
        where: { id },
        data: {
          data: {
            ...currentData,
            khaiToanAttachment: attachment,
            ...(document.type === DocType.QD_DUTOAN
              ? { khaiToanAttachmentOverride: true }
              : {}),
            FileKhaiToanDinhKem: file.originalname,
          },
        },
      });
    } catch (error) {
      await this.minio.delete(objectPath).catch(() => undefined);
      throw error;
    }
    if (
      previousAttachment?.objectPath
      && previousAttachment.objectPath !== objectPath
      && (
        document.type !== DocType.QD_DUTOAN
        || currentData.khaiToanAttachmentOverride === true
        || String(previousAttachment.objectPath).startsWith(
          `documents/${document.id}/`,
        )
      )
    ) {
      await this.minio.delete(previousAttachment.objectPath).catch(() => undefined);
    }
    return { attachment, document: updated };
  }

  private async resolveKhaiToanAttachment(id: string, userId: string) {
    await this.reads.requireDocument(userId, id);
    const document = await this.prisma.document.findUnique({
      where: { id },
      include: {
        sourceDocument: { select: { data: true } },
      },
    });
    if (!document) throw new NotFoundException('Không tìm thấy tài liệu');
    const data = (document.data as Record<string, any>) || {};
    const sourceData =
      (document.sourceDocument?.data as Record<string, any>) || {};
    const ownAttachment =
      data.khaiToanAttachment ?? data._khaiToanAttachment;
    const sourceAttachment =
      sourceData.khaiToanAttachment ?? sourceData._khaiToanAttachment;
    const hasOwnAttachmentOverride =
      data.khaiToanAttachmentOverride === true
      || String(ownAttachment?.objectPath || '').startsWith(
        `documents/${document.id}/`,
      );
    const attachment =
      document.type === DocType.QD_DUTOAN
        && !hasOwnAttachmentOverride
        ? sourceAttachment ?? ownAttachment
        : ownAttachment ?? sourceAttachment;
    if (!attachment?.objectPath) throw new NotFoundException('Chưa có file khái toán');
    return attachment;
  }

  async downloadKhaiToanAttachment(id: string, userId: string) {
    const attachment = await this.resolveKhaiToanAttachment(id, userId);
    return this.minio.download(attachment.objectPath);
  }

  async getKhaiToanAttachmentUrl(id: string, userId: string) {
    const attachment = await this.resolveKhaiToanAttachment(id, userId);
    return {
      attachment,
      url: await this.minio.getPresignedUrl(attachment.objectPath),
    };
  }

  getDocFilename(type: DocType, data: any): string {
    const name = data?.TenGoiThau || data?.TenDuAn || data?.ChuDauTu || data?.tenDuAn || data?.tenChuDauTu || 'tai-lieu';
    switch (type) {
      case DocType.TT_DUTOAN: return `Tờ trình phê duyệt dự toán - ${name}`;
      case DocType.QD_DUTOAN: return `Quyết định phê duyệt dự toán - ${name}`;
      case DocType.TT_KHLCNT: return `Tờ trình KHLCNT - ${name}`;
      case DocType.BC_KHLCNT: return `Báo cáo thẩm định KHLCNT - ${name}`;
      case DocType.QD_KHLCNT: return `Quyết định phê duyệt KHLCNT - ${name}`;
      default: return `document-${name}`;
    }
  }

  async getOnlyofficeConfig(id: string, userId: string) {
    await this.reads.requireDocument(userId, id);
    const doc = await this.prisma.document.findUniqueOrThrow({ where: { id } });
    const data = doc.data as any;

    const downloadToken = this.jwtService.sign(
      { docId: id, purpose: 'download' },
      { expiresIn: '1h' },
    );

    const appUrl = getOnlyOfficeAppUrl();
    const onlyofficeUrl = process.env.ONLYOFFICE_URL || 'https://jtsconlyoffice.duckdns.org';
    const onlyofficeSecret = requiredEnv('ONLYOFFICE_JWT_SECRET');

    const filename = this.getDocFilename(doc.type, data);
    const docKey = `${id}_${Date.now()}`;

    const editorConfig: any = {
      document: {
        fileType: 'docx',
        key: docKey,
        title: `${filename}.docx`,
        url: `${appUrl}/api/documents/${id}/download-public?token=${downloadToken}`,
        permissions: VIEW_ONLY,
      },
      documentType: 'word',
      ...OFFICE_VIEWER,
    };

    const token = this.jwtService.sign(editorConfig, {
      secret: onlyofficeSecret,
      expiresIn: '1h',
    });

    return { onlyofficeUrl, editorConfig: { ...editorConfig, token } };
  }

  verifyDownloadToken(token: string, expectedDocId: string): void {
    try {
      const payload = this.jwtService.verify(token);
      if (payload.docId !== expectedDocId || payload.purpose !== 'download') {
        throw new ForbiddenException('Token không hợp lệ');
      }
    } catch {
      throw new ForbiddenException('Token không hợp lệ hoặc đã hết hạn');
    }
  }
}
