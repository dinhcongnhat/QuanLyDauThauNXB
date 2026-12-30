import { requiredEnv } from '../utils/required-env';
import { Injectable, NotFoundException, BadRequestException, ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ProcurementType, NotificationType } from '@prisma/client';
import { NotificationService } from '../notifications/notification.service';
import { JwtService } from '@nestjs/jwt';
import { DocumentAccess } from '../auth/document-access';
import { getOnlyOfficeAppUrl, OFFICE_VIEWER, VIEW_ONLY } from '../utils/onlyoffice-url';

@Injectable()
export class DatSachService {
  constructor(
    private prisma: PrismaService,
    private notificationService: NotificationService,
    private jwtService: JwtService,
  ) {}

  private readonly reads = new DocumentAccess(this.prisma);

  /** Sửa: người lập bộ hồ sơ, người lập văn bản hoặc quản trị viên. Đọc: theo quy tắc chung. */
  async assertProjectAccess(id: string, userId: string, write = false, sourceCreatorId?: string, assignedGdnId?: string) {
    if (sourceCreatorId === userId) return;
    if (write) {
      const project = await this.prisma.datSachProject.findUnique({ where: { id }, select: { createdBy: true } });
      if (!project) throw new NotFoundException('Không tìm thấy dự án đặt sách');
      return this.reads.requireAuthor(userId, project.createdBy);
    }
    if (assignedGdnId && await this.prisma.gDNInSach.count({ where: { AND: [{ id: assignedGdnId }, this.reads.bookRequests(await this.reads.reader(userId))] } })) return;
    await this.reads.requireBook(userId, id);
  }

  async createProject(
    parentId: string,
    tenDuAn: string,
    procurementType: ProcurementType,
    createdBy: string,
    projectId?: string,
  ) {
    if (procurementType !== ProcurementType.THAU_SACH) {
      throw new BadRequestException(
        'Phân hệ Đặt sách chỉ được sử dụng dự án Thầu Sách',
      );
    }

    let resolvedProjectId = projectId;
    const isDirectProjectParent =
      !parentId ||
      parentId === 'project-based' ||
      (Boolean(resolvedProjectId) && parentId === resolvedProjectId);

    if (!isDirectProjectParent) {
      // If parentId refers directly to a Project entity, link directly to that project
      const directProject = await this.prisma.project.findUnique({
        where: { id: parentId },
        select: { id: true },
      });
      if (directProject) {
        resolvedProjectId = resolvedProjectId || directProject.id;
      } else {
        const parentDocument = await this.prisma.document.findUnique({
          where: { id: parentId },
          include: {
            project: { select: { id: true, procurementType: true } },
          },
        });
        if (!parentDocument) {
          throw new NotFoundException('Không tìm thấy Quyết định dự toán hoặc dự án nguồn');
        }
        if (
          parentDocument.type !== 'QD_DUTOAN' ||
          parentDocument.status !== 'APPROVED'
        ) {
          throw new BadRequestException(
            'Đặt sách phải bắt đầu từ dự án Thầu Sách hoặc Quyết định dự toán đã phê duyệt',
          );
        }
        const parentProcurementType =
          parentDocument.project?.procurementType ||
          parentDocument.procurementType;
        if (parentProcurementType !== ProcurementType.THAU_SACH) {
          throw new BadRequestException(
            'Quyết định dự toán này thuộc Thầu Thiết Bị, không thể đưa vào Thầu Sách',
          );
        }
        if (
          resolvedProjectId &&
          parentDocument.projectId &&
          resolvedProjectId !== parentDocument.projectId
        ) {
          throw new BadRequestException(
            'Quyết định dự toán không thuộc dự án đã chọn',
          );
        }
        resolvedProjectId = resolvedProjectId || parentDocument.projectId || undefined;
      }
    }

    if (resolvedProjectId) {
      const project = await this.prisma.project.findUnique({
        where: { id: resolvedProjectId },
        select: { procurementType: true, createdBy: true },
      });
      if (!project) throw new NotFoundException('Không tìm thấy dự án');
      const actor = await this.prisma.user.findUnique({ where: { id: createdBy }, select: { role: true } });
      const member = await this.prisma.projectMember.findUnique({
        where: { projectId_userId: { projectId: resolvedProjectId, userId: createdBy } },
        select: { id: true },
      });
      if (actor?.role !== 'ADMIN' && project.createdBy !== createdBy && !member) {
        throw new ForbiddenException('Bạn không phải thành viên dự án');
      }
      if (project.procurementType !== ProcurementType.THAU_SACH) {
        throw new BadRequestException(
          'Dự án Thầu Thiết Bị không thể sử dụng trong phân hệ Thầu Sách',
        );
      }
    }

    const effectiveParentId = resolvedProjectId || parentId || 'project-based';

    return this.prisma.datSachProject.create({
      data: {
        parentId: effectiveParentId,
        tenDuAn,
        procurementType: ProcurementType.THAU_SACH,
        creator: { connect: { id: createdBy } },
        ...(resolvedProjectId
          ? { project: { connect: { id: resolvedProjectId } } }
          : {}),
      },
      include: {
        creator: { select: { id: true, name: true, email: true, role: true } },
      },
    });
  }

  async getProject(id: string, userId: string) {
    const who = await this.reads.reader(userId);
    if (!(await this.prisma.datSachProject.count({ where: { AND: [{ id }, this.reads.anyBook(who)] } }))) await this.reads.requireBook(userId, id);
    const project = await this.prisma.datSachProject.findUnique({
      where: { id },
      include: {
        creator: { select: { id: true, name: true, email: true, role: true } },
        reviewer: { select: { id: true, name: true, email: true } },
        gdnDocuments: {
          where: this.reads.bookRequests(who),
          include: {
            creator: { select: { id: true, name: true, email: true } },
            reviewer: { select: { id: true, name: true, email: true } },
            assignments: {
              include: { user: { select: { id: true, name: true, email: true } } },
            },
          },
        },
        pcdiDocuments: {
          where: this.reads.bookPrints(who),
          include: {
            creator: { select: { id: true, name: true, email: true } },
            reviewer: { select: { id: true, name: true, email: true } },
          },
        },
      },
    });
    if (!project) throw new NotFoundException('Không tìm thấy dự án');
    if (!(await this.prisma.datSachProject.count({ where: { AND: [{ id }, this.reads.books(who)] } }))) project.qdData = {};
    return project;
  }

  async getProjectsByParent(parentId: string, userId: string) {
    const who = await this.reads.reader(userId);
    const projects = await this.prisma.datSachProject.findMany({
      where: {
        AND: [
          ...(parentId ? [{ OR: [{ parentId }, { projectId: parentId }] }] : []),
          this.reads.anyBook(who),
        ],
      },
      include: {
        creator: { select: { id: true, name: true, email: true, role: true } },
        reviewer: { select: { id: true, name: true, email: true } },
        gdnDocuments: {
          where: this.reads.bookRequests(who),
          include: {
            creator: { select: { id: true, name: true, email: true } },
            reviewer: { select: { id: true, name: true, email: true } },
            assignments: true,
          },
        },
        pcdiDocuments: {
          where: this.reads.bookPrints(who),
          include: {
            creator: { select: { id: true, name: true, email: true } },
            reviewer: { select: { id: true, name: true, email: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    // Người chỉ được giao một văn bản trong bộ thì không thấy nội dung quyết định.
    const whole = new Set((await this.prisma.datSachProject.findMany({ where: { AND: [{ id: { in: projects.map((item) => item.id) } }, this.reads.books(who)] }, select: { id: true } })).map((item) => item.id));
    return projects.map((item) => (whole.has(item.id) ? item : { ...item, qdData: {} }));
  }

  // ─── GDN In Sách ────────────────────────────────────────────

  async createGDNInSach(projectId: string, data: any, createdBy: string) {
    const project = await this.prisma.datSachProject.findUnique({ where: { id: projectId } });
    if (!project) throw new NotFoundException('Không tìm thấy dự án');
    await this.assertProjectAccess(projectId, createdBy, true);
    if (project.reviewStatus === 'PENDING' || project.reviewStatus === 'APPROVED' || project.status === 'COMPLETED') {
      throw new BadRequestException('Quyết định đã khóa hồ sơ nguồn; cần mở lại quyết định trước khi bổ sung');
    }
    return this.prisma.gDNInSach.create({
      data: { datSachProjectId: projectId, data, createdBy, status: 'DRAFT' },
      include: {
        creator: { select: { id: true, name: true, email: true } },
        assignments: {
          include: { user: { select: { id: true, name: true, email: true } } },
        },
      },
    });
  }

  async updateGDNInSach(id: string, data: any, userId: string) {
    const existing = await this.prisma.gDNInSach.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Không tìm thấy GDN');
    await this.assertProjectAccess(existing.datSachProjectId, userId, true, existing.createdBy);
    if (existing.status === 'COMPLETED' || existing.status === 'APPROVED') {
      throw new BadRequestException('GDN đã hoàn thành và không thể chỉnh sửa');
    }
    return this.prisma.gDNInSach.update({
      where: { id },
      data: { data: { ...(existing.data as object), ...data } },
      include: {
        creator: { select: { id: true, name: true, email: true } },
        assignments: {
          include: { user: { select: { id: true, name: true, email: true } } },
        },
      },
    });
  }

  async assignUsersForSL(gdnId: string, userIds: string[], assignedBy: string) {
    const existing = await this.prisma.gDNInSach.findUnique({ where: { id: gdnId } });
    if (!existing) throw new NotFoundException('Không tìm thấy GDN');
    await this.assertProjectAccess(existing.datSachProjectId, assignedBy, true, existing.createdBy);
    if (existing.status === 'COMPLETED' || existing.status === 'APPROVED') {
      throw new BadRequestException('GDN đã hoàn thành, không thể phân công lại');
    }

    if (
      !Array.isArray(userIds) || userIds.length === 0 ||
      userIds.some((id) => typeof id !== 'string' || !id.trim()) ||
      new Set(userIds).size !== userIds.length
    ) {
      throw new BadRequestException('Danh sách người nhập số lượng phải hợp lệ và không trùng lặp');
    }
    const userCount = await this.prisma.user.count({ where: { id: { in: userIds } } });
    if (userCount !== userIds.length) {
      throw new BadRequestException('Người được phân công không tồn tại');
    }

    const assignments = await this.prisma.$transaction(async (tx) => {
      await tx.gDNAssignment.deleteMany({ where: { gdnInSachId: gdnId } });
      await tx.gDNAssignment.createMany({
        data: userIds.map((userId) => ({ gdnInSachId: gdnId, userId, assignedBy })),
      });
      await tx.gDNInSach.update({
        where: { id: gdnId },
        data: { status: 'DRAFT', reviewerId: null, reviewStatus: null, reviewComment: null, reviewedAt: null },
      });
      return tx.gDNAssignment.findMany({
        where: { gdnInSachId: gdnId },
        include: { user: { select: { id: true, name: true, email: true } } },
      });
    });

    // Notify assigned users
    const project = await this.prisma.datSachProject.findUnique({
      where: { id: existing.datSachProjectId },
    });
    await Promise.all(
      userIds.map((userId) =>
        this.notificationService.create(userId, {
          type: NotificationType.ASSIGNMENT,
          title: 'Bạn được giao nhập số lượng',
          message: `Bạn được giao nhập số lượng cho dự án "${project?.tenDuAn || ''}". Vui lòng kiểm tra và nhập số lượng.`,
          link: '/dashboard/mua-sam/sach/dat-sach',
        }),
      ),
    );

    return assignments;
  }

  async fillSL(gdnId: string, userId: string, soLuong: number) {
    if (!Number.isInteger(soLuong) || soLuong < 0 || soLuong > 2147483647) {
      throw new BadRequestException('Số lượng phải là số nguyên từ 0 đến 2147483647');
    }
    // Validate user is assigned to this GDN
    const assignment = await this.prisma.gDNAssignment.findUnique({
      where: { gdnInSachId_userId: { gdnInSachId: gdnId, userId } },
    });
    if (!assignment) throw new ForbiddenException('Bạn không được giao nhiệm vụ nhập số lượng cho GDN này');

    // Validate GDN is not yet approved
    const gdn = await this.prisma.gDNInSach.findUnique({ where: { id: gdnId } });
    if (gdn?.status === 'COMPLETED' || gdn?.status === 'APPROVED') {
      throw new BadRequestException('GDN đã hoàn thành, không thể thay đổi số lượng');
    }

    return this.prisma.gDNAssignment.update({
      where: { gdnInSachId_userId: { gdnInSachId: gdnId, userId } },
      data: {
        soLuong,
        completedAt: new Date(),
      },
      include: { user: { select: { id: true, name: true, email: true } } },
    });
  }

  async getMyAssignments(userId: string) {
    const assignments = await this.prisma.gDNAssignment.findMany({
      where: { userId },
      include: {
        gdnInSach: {
          include: {
            datSachProject: {
              select: {
                id: true, tenDuAn: true, createdBy: true, projectId: true,
                status: true, reviewStatus: true,
                creator: { select: { id: true, name: true, email: true } },
              },
            },
            creator: { select: { id: true, name: true, email: true } },
          },
        },
      },
      orderBy: { assignedAt: 'desc' },
    });
    return assignments;
  }

  async approveGDN(gdnId: string) {
    const gdn = await this.prisma.gDNInSach.findUnique({
      where: { id: gdnId },
      include: { assignments: true },
    });
    if (!gdn) throw new NotFoundException('Không tìm thấy GDN');
    const updated = await this.prisma.gDNInSach.update({
      where: { id: gdnId },
      data: { status: 'APPROVED' },
      include: {
        creator: { select: { id: true, name: true, email: true } },
        assignments: {
          include: { user: { select: { id: true, name: true, email: true } } },
        },
      },
    });

    await this.notificationService.create(updated.createdBy, {
      type: NotificationType.GDN_APPROVED,
      title: 'GDN đã được phê duyệt',
      message: `Phiếu giao nhận sách (GDN) của bạn đã được phê duyệt.`,
      link: '/dashboard/mua-sam/sach/dat-sach',
    });

    return updated;
  }

  // ─── PCDI Cơ Sở In ─────────────────────────────────────────

  async createPCDI(projectId: string, data: any, createdBy: string) {
    const project = await this.prisma.datSachProject.findUnique({ where: { id: projectId } });
    if (!project) throw new NotFoundException('Không tìm thấy dự án');
    await this.assertProjectAccess(projectId, createdBy, true);
    if (project.reviewStatus === 'PENDING' || project.reviewStatus === 'APPROVED' || project.status === 'COMPLETED') {
      throw new BadRequestException('Quyết định đã khóa hồ sơ nguồn; cần mở lại quyết định trước khi bổ sung');
    }
    return this.prisma.pCDICoSoIn.create({
      data: { datSachProjectId: projectId, data, createdBy, status: 'DRAFT' },
      include: {
        creator: { select: { id: true, name: true, email: true } },
      },
    });
  }

  async updatePCDI(id: string, data: any, userId: string) {
    const existing = await this.prisma.pCDICoSoIn.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Không tìm thấy PCDI');
    await this.assertProjectAccess(existing.datSachProjectId, userId, true, existing.createdBy);
    if (existing.status === 'COMPLETED' || existing.status === 'APPROVED') {
      throw new BadRequestException('PCDI đã hoàn thành và không thể chỉnh sửa');
    }
    return this.prisma.pCDICoSoIn.update({
      where: { id },
      data: { data: { ...(existing.data as object), ...data } },
      include: {
        creator: { select: { id: true, name: true, email: true } },
      },
    });
  }

  async markProjectCompleted(projectId: string) {
    const updated = await this.prisma.datSachProject.update({
      where: { id: projectId },
      data: { status: 'COMPLETED' },
    });
    // Notify all project stakeholders
    const project = await this.prisma.datSachProject.findUnique({
      where: { id: projectId },
      include: { gdnDocuments: true, pcdiDocuments: true },
    });
    if (project) {
      const userIds = [
        project.createdBy,
        ...project.gdnDocuments.map((g: any) => g.createdBy),
        ...project.pcdiDocuments.map((p: any) => p.createdBy),
      ].filter((v, i, a) => a.indexOf(v) === i);
      await Promise.all(
        userIds.map((uid) =>
          this.notificationService.create(uid, {
            type: NotificationType.PROJECT_COMPLETED,
            title: 'Dự án đặt sách đã hoàn thành',
            message: `Dự án "${project.tenDuAn}" đã được đánh dấu hoàn thành.`,
            link: '/dashboard/mua-sam/sach/dat-sach',
          }),
        ),
      );
    }
    return updated;
  }

  async saveQdData(projectId: string, qdData: any, userId: string) {
    await this.assertProjectAccess(projectId, userId, true);
    const project = await this.prisma.datSachProject.findUnique({
      where: { id: projectId },
      select: { reviewStatus: true },
    });
    if (!project) throw new NotFoundException('Không tìm thấy dự án');
    if (project.reviewStatus === 'PENDING') {
      throw new BadRequestException(
        'Quyết định đang chờ phê duyệt và đã được khóa nội dung',
      );
    }
    if (project.reviewStatus === 'APPROVED') {
      throw new BadRequestException('Quyết định đã được phê duyệt và không thể chỉnh sửa');
    }
    return this.prisma.datSachProject.update({
      where: { id: projectId },
      data: { qdData },
    });
  }

  // ─── Auto-fill Data ────────────────────────────────────────
  /**
   * Lấy dữ liệu GDN đã duyệt để auto-fill cho PCDI.
   * Các trường trùng: BBT, TenSach, TacGia, SoTrang, KhoSach
   */
  async getAutoFillForPCDI(projectId: string, userId: string) {
    let targetProjectId = projectId;
    let subProj = await this.prisma.datSachProject.findFirst({
      where: {
        OR: [
          { id: projectId },
          { projectId: projectId },
          { parentId: projectId },
        ],
        status: 'COMPLETED',
      },
    });
    if (!subProj) {
      subProj = await this.prisma.datSachProject.findFirst({
        where: {
          OR: [
            { id: projectId },
            { projectId: projectId },
            { parentId: projectId },
          ],
        },
        orderBy: { createdAt: 'desc' },
      });
    }
    if (subProj) {
      await this.assertProjectAccess(subProj.id, userId);
      targetProjectId = subProj.id;
    } else {
      return null;
    }

    const gdn = await this.prisma.gDNInSach.findFirst({
      where: {
        datSachProjectId: targetProjectId,
      },
      include: { assignments: true },
    });
    if (!gdn) return null;

    // Check that all assignments have been filled
    const unfilledAssignments = gdn.assignments.filter(a => !a.completedAt);
    if (unfilledAssignments.length > 0) {
      throw new BadRequestException(
        `Còn ${unfilledAssignments.length} user(s) chưa nhập số lượng. Cần hoàn thành tất cả assignment trước khi auto-fill PCDI.`,
      );
    }

    const d: any = gdn.data as object;
    const totalSL = (gdn.assignments || []).reduce((sum: number, a: any) => sum + (a.soLuong || 0), 0);
    return {
      // GDN fields mapped to PCDI placeholders
      BBT: d.bbt || d.BBT || '',
      TenSach: d.tenSach || d.TenSach || '',
      TacGia: d.tacGia || d.TacGia || '',
      SoTrang: d.soTrang || d.SoTrang || '',
      KhoSach: d.khoSach || d.KhoSach || '',
      GiaBia: d.giaBia || d.GiaBia || '',
      SoLuongIn: totalSL ? String(totalSL) : (d.slDeNghiIn || d.SLDeNghiIn || ''),
      SoLuongTon: d.soLuongTon || d.SoLuongTon || '',
      ThoiGianCanSach: d.thoiGianCanSach || d.ThoiGianCanSach || '',
      DeNghiNoiIn: d.deNghiNoiIn || d.DeNghiNoiIn || '',
      // GDN source reference
      gdnId: gdn.id,
      gdnStatus: gdn.status,
    };
  }

  /**
   * Lấy dữ liệu GDN + PCDI đã duyệt để auto-fill cho Dự toán.
   * Các trường trùng: TenSach, TacGia, nguonVon, giaTri...
   */
  async getAutoFillForDutoan(projectId: string, userId: string) {
    let targetProjectId = projectId;
    let subProj = await this.prisma.datSachProject.findFirst({
      where: {
        OR: [
          { id: projectId },
          { projectId: projectId },
          { parentId: projectId },
        ],
        status: 'COMPLETED',
      },
    });
    if (!subProj) {
      subProj = await this.prisma.datSachProject.findFirst({
        where: {
          OR: [
            { id: projectId },
            { projectId: projectId },
            { parentId: projectId },
          ],
        },
        orderBy: { createdAt: 'desc' },
      });
    }
    if (subProj) {
      await this.assertProjectAccess(subProj.id, userId);
      targetProjectId = subProj.id;
    } else {
      return null;
    }

    const gdn = await this.prisma.gDNInSach.findFirst({
      where: {
        datSachProjectId: targetProjectId,
        status: { in: ['COMPLETED', 'APPROVED'] },
      },
      include: { assignments: true },
    });
    const pcdi = await this.prisma.pCDICoSoIn.findFirst({
      where: {
        datSachProjectId: targetProjectId,
        status: { in: ['COMPLETED', 'APPROVED'] },
      },
    });
    if (!gdn) return null;
    const gd: any = gdn.data as object;
    const pd: any = pcdi ? (pcdi.data as object) : {};
    const totalSL = (gdn.assignments || []).reduce((sum: number, a: any) => sum + (a.soLuong || 0), 0);
    // Dự toán fields: TenDuAn, TenGoiThau, ChuDauTu, NguonVon, giaTriDuToanDuyet, etc.
    return {
      TenDuAn: gd.tenDuAn || gd.TenDuAn || '',
      TenGoiThau: gd.tenSach || gd.TenSach || '',
      ChuDauTu: 'Nhà xuất bản Chính trị Quốc gia Sự thật',
      NguonVon: pd.nguonVon || pd.NguonVon || 'Ngân sách nhà nước',
      DiaDiemThucHien: pd.diaDiem || pd.DiaDiem || 'Hà Nội',
      // Giá trị từ PCDI nếu có
      giaTriDuToanDuyet: pd.giaTriHopDong || pd.GiaTriHopDong || '',
      GiaTriHopDong: pd.giaTriHopDong || pd.GiaTriHopDong || '',
      CoSoIn: pd.coSoIn || pd.CoSoIn || '',
      PhuongThuc: pd.phuongThuc || pd.PhuongThuc || '',
      // GDN info
      TenSach: gd.tenSach || gd.TenSach || '',
      TacGia: gd.tacGia || gd.TacGia || '',
      BBT: gd.bbt || gd.BBT || '',
      SoLuongIn: totalSL ? String(totalSL) : '',
      // QĐ fields from PCDI
      NgonNgu: pd.ngonNgu || pd.NgonNgu || '',
      khuonKho: pd.khuonKho || pd.KhuonKho || '',
      SoTrangCuaXuatBanPhamIn: pd.soTrangCuaXuatBanPhamIn || pd.SoTrangCuaXuatBanPhamIn || '',
      doiTacLienKet: pd.doiTacLienKet || pd.doiTacLienKetXuatBan || '',
      TenBienTapVien: pd.tenBienTapVien || pd.TenBienTapVien || '',
      isbn: pd.isbn || pd.ISBN || '',
      // Source references
      gdnId: gdn.id,
      gdnStatus: gdn.status,
      pcdiId: pcdi?.id || null,
      pcdiStatus: pcdi?.status || null,
    };
  }

  /**
   * Lấy tất cả dữ liệu từ GDN + PCDI + Dự toán để auto-fill cho KHLCNT.
   */
  async getAutoFillForKHLcnt(projectId: string, userId: string) {
    const autoFill = await this.getAutoFillForDutoan(projectId, userId);
    if (!autoFill) throw new BadRequestException('Cần hoàn thành hồ sơ đặt sách trước khi auto-fill KHLCNT');
    const dutoan = await this.prisma.document.findFirst({
      where: {
        projectId,
        type: 'QD_DUTOAN',
        status: 'APPROVED',
        AND: [this.reads.documents(await this.reads.reader(userId))],
      },
    });
    const duToanData: any = dutoan ? (dutoan.data as object) : {};
    return {
      // QD_DUTOAN fields → KHLCNT fields
      tenDuAn: duToanData.tenDuAn || duToanData.TenDuAn || autoFill?.TenDuAn || '',
      chuDauTu: duToanData.chuDauTu || duToanData.ChuDauTu || autoFill?.ChuDauTu || '',
      tongMucDauTu: duToanData.giaTriDuToanDuyet || duToanData.giaTriDuToan || autoFill?.giaTriDuToanDuyet || 0,
      nguonVon: duToanData.nguonVon || duToanData.NguonVon || autoFill?.NguonVon || '',
      diaDiem: duToanData.diaDiemThucHien || duToanData.DiaDiemThucHien || autoFill?.DiaDiemThucHien || '',
      thoiGianThucHien: duToanData.thoiGianThucHien || duToanData.ThoiGianThucHien || '',
      // Từ GDN/PCDI
      tenGoiThau: autoFill?.TenSach || '',
      tacGia: autoFill?.TacGia || '',
      nguonVonKHLcnt: duToanData.nguonVon || duToanData.NguonVon || '',
      // Source refs
      qdDutoanId: dutoan?.id || null,
      qdDutoanStatus: dutoan?.status || null,
      gdnId: autoFill?.gdnId || null,
      pcdiId: autoFill?.pcdiId || null,
    };
  }

  // ─── Generate Quyết Định ────────────────────────────────────
  async getProjectForGenerate(projectId: string, userId?: string) {
    if (userId) await this.assertProjectAccess(projectId, userId);
    const project = await this.prisma.datSachProject.findUnique({
      where: { id: projectId },
      include: {
        gdnDocuments: {
          include: {
            assignments: true,
          },
        },
        pcdiDocuments: true,
      },
    });
    if (!project) throw new NotFoundException('Không tìm thấy dự án');
    return project;
  }

  // ─── OnlyOffice Preview ───────────────────────────────────
  async getOnlyofficeConfigForGdn(gdnId: string, userId: string) {
    const gdn = await this.prisma.gDNInSach.findUnique({
      where: { id: gdnId },
      include: { assignments: true },
    });
    if (!gdn) throw new NotFoundException('Không tìm thấy GDN');
    await this.assertProjectAccess(gdn.datSachProjectId, userId, false, gdn.createdBy, gdnId);

    const appUrl = getOnlyOfficeAppUrl();
    const onlyofficeUrl = process.env.ONLYOFFICE_URL || 'https://jtsconlyoffice.duckdns.org';
    const onlyofficeSecret = requiredEnv('ONLYOFFICE_JWT_SECRET');
    const docKey = `gdn_${gdnId}_${Date.now()}`;

    const data: any = { ...(gdn.data as object), assignments: gdn.assignments };
    const totalSL = (data.assignments || []).reduce((sum: number, a: any) => sum + (a.soLuong || 0), 0);
    const replacements: Record<string, string> = {
      TenSach: data.tenSach || data.TenSach || '',
      TacGia: data.tacGia || data.TacGia || '',
      BBT: data.bbt || data.BBT || '',
      NamXB: data.namXB || data.NamXB || '',
      SoTrang: data.soTrang || data.SoTrang || '',
      KhoSach: data.khoSach || data.KhoSach || '',
      GiaBia: data.giaBia || data.GiaBia || '',
      SoLuongTon: data.soLuongTon || data.SoLuongTon || '',
      SLDeNghiIn: totalSL ? String(totalSL) : (data.slDeNghiIn || data.SLDeNghiIn || ''),
      ThoiGianCanSach: data.thoiGianCanSach || data.ThoiGianCanSach || '',
      DeNghiNoiIn: data.deNghiNoiIn || data.DeNghiNoiIn || '',
      GhiChu: data.ghiChu || data.GhiChu || '',
      'VuKH-TKBT': data.vuKHTKBT || data.VuKHTKBT || '',
      BanBienTap: data.banBienTap || data.BanBienTap || '',
    };

    const downloadToken = this.jwtService.sign(
      { gdnId, purpose: 'download' },
      { expiresIn: '1h' },
    );

    const editorConfig: any = {
      document: {
        fileType: 'docx',
        key: docKey,
        title: `GiayDeNghiIn_${gdn.id.slice(0, 8)}.docx`,
        url: `${appUrl}/api/dat-sach/gdn/${gdnId}/download-public?token=${downloadToken}`,
        permissions: VIEW_ONLY,
      },
      documentType: 'word',
      ...OFFICE_VIEWER,
    };

    const token = this.jwtService.sign(editorConfig, {
      secret: onlyofficeSecret,
      expiresIn: '1h',
    });

    return { onlyofficeUrl, editorConfig: { ...editorConfig, token }, replacements };
  }

  async getOnlyofficeConfigForPcdi(pcdiId: string, userId: string) {
    const pcdi = await this.prisma.pCDICoSoIn.findUnique({ where: { id: pcdiId } });
    if (!pcdi) throw new NotFoundException('Không tìm thấy PCDI');
    await this.assertProjectAccess(pcdi.datSachProjectId, userId, false, pcdi.createdBy);

    const appUrl = getOnlyOfficeAppUrl();
    const onlyofficeUrl = process.env.ONLYOFFICE_URL || 'https://jtsconlyoffice.duckdns.org';
    const onlyofficeSecret = requiredEnv('ONLYOFFICE_JWT_SECRET');
    const docKey = `pcdi_${pcdiId}_${Date.now()}`;
    const data: any = pcdi.data as object;

    const downloadToken = this.jwtService.sign(
      { pcdiId, purpose: 'download' },
      { expiresIn: '1h' },
    );

    const editorConfig: any = {
      document: {
        fileType: 'docx',
        key: docKey,
        title: `PhieuChiDinhCoSoIn_${pcdi.id.slice(0, 8)}.docx`,
        url: `${appUrl}/api/dat-sach/pcdi/${pcdiId}/download-public?token=${downloadToken}`,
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

  async getOnlyofficeConfigForQD(projectId: string, userId: string) {
    await this.assertProjectAccess(projectId, userId);
    const project = await this.getProjectForGenerate(projectId);
    const pcdi = project.pcdiDocuments[0];
    const qdData: any = project.qdData as object || {};
    const pcdiData: any = pcdi?.data as object || {};
    const templateData = { ...pcdiData, ...qdData };

    const appUrl = getOnlyOfficeAppUrl();
    const onlyofficeUrl = process.env.ONLYOFFICE_URL || 'https://jtsconlyoffice.duckdns.org';
    const onlyofficeSecret = requiredEnv('ONLYOFFICE_JWT_SECRET');
    const docKey = `qd_${projectId}_${Date.now()}`;

    const downloadToken = this.jwtService.sign(
      { projectId, purpose: 'download' },
      { expiresIn: '1h' },
    );

    const editorConfig: any = {
      document: {
        fileType: 'docx',
        key: docKey,
        title: `QuyetDinhDatSach_${project.tenDuAn.replace(/[^a-zA-Z0-9]/g, '_')}.docx`,
        url: `${appUrl}/api/dat-sach/project/${projectId}/download-qd-public?token=${downloadToken}`,
        permissions: VIEW_ONLY,
      },
      documentType: 'word',
      ...OFFICE_VIEWER,
    };

    const token = this.jwtService.sign(editorConfig, {
      secret: onlyofficeSecret,
      expiresIn: '1h',
    });

    return { onlyofficeUrl, editorConfig: { ...editorConfig, token }, templateData };
  }

  // ─── Review Workflow ──────────────────────────────────────────

  private buildHistoryEntry(userId: string, action: string, comment?: string) {
    return {
      action,
      comment,
      userId,
      timestamp: new Date().toISOString(),
    };
  }

  async reopenGDN(gdnId: string, userId: string) {
    const gdn = await this.prisma.gDNInSach.findUnique({ where: { id: gdnId } });
    if (!gdn) throw new NotFoundException('Không tìm thấy GDN');
    const actor = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { role: true },
    });
    if (gdn.createdBy !== userId && actor?.role !== 'ADMIN') {
      throw new ForbiddenException('Chỉ người tạo hoặc Admin mới được mở lại GDN');
    }
    const parent = await this.prisma.datSachProject.findUniqueOrThrow({
      where: { id: gdn.datSachProjectId },
    });
    if (parent.reviewStatus === 'PENDING') {
      throw new BadRequestException('Quyết định đang chờ phê duyệt, không thể mở lại hồ sơ nguồn');
    }
    const history = [
      ...((gdn.reviewHistory as any[]) || []),
      this.buildHistoryEntry(userId, 'REOPEN', 'Mở lại GDN để chỉnh sửa'),
    ];
    return this.prisma.$transaction(async (tx) => {
      if (parent.reviewStatus === 'APPROVED' || parent.status === 'COMPLETED') {
        await tx.datSachProject.update({
          where: { id: parent.id },
          data: {
            status: 'IN_PROGRESS', reviewerId: null, reviewStatus: null,
            reviewComment: null, reviewedAt: null,
            reviewHistory: [
              ...((parent.reviewHistory as any[]) || []),
              this.buildHistoryEntry(userId, 'REOPEN', 'Mở lại quyết định do chỉnh sửa hồ sơ nguồn'),
            ],
          },
        });
      }
      return tx.gDNInSach.update({
        where: { id: gdnId },
        data: {
          status: 'DRAFT',
          reviewerId: null,
          reviewStatus: null,
          reviewComment: null,
          reviewedAt: null,
          reviewHistory: history,
        },
        include: {
          creator: { select: { id: true, name: true, email: true } },
          reviewer: { select: { id: true, name: true, email: true } },
          assignments: { include: { user: { select: { id: true, name: true, email: true } } } },
        },
      });
    });
  }

  async reopenPCDI(pcdiId: string, userId: string) {
    const pcdi = await this.prisma.pCDICoSoIn.findUnique({ where: { id: pcdiId } });
    if (!pcdi) throw new NotFoundException('Không tìm thấy PCDI');
    const actor = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { role: true },
    });
    if (pcdi.createdBy !== userId && actor?.role !== 'ADMIN') {
      throw new ForbiddenException('Chỉ người tạo hoặc Admin mới được mở lại PCDI');
    }
    const parent = await this.prisma.datSachProject.findUniqueOrThrow({
      where: { id: pcdi.datSachProjectId },
    });
    if (parent.reviewStatus === 'PENDING') {
      throw new BadRequestException('Quyết định đang chờ phê duyệt, không thể mở lại hồ sơ nguồn');
    }
    const history = [
      ...((pcdi.reviewHistory as any[]) || []),
      this.buildHistoryEntry(userId, 'REOPEN', 'Mở lại PCDI để chỉnh sửa'),
    ];
    return this.prisma.$transaction(async (tx) => {
      if (parent.reviewStatus === 'APPROVED' || parent.status === 'COMPLETED') {
        await tx.datSachProject.update({
          where: { id: parent.id },
          data: {
            status: 'IN_PROGRESS', reviewerId: null, reviewStatus: null,
            reviewComment: null, reviewedAt: null,
            reviewHistory: [
              ...((parent.reviewHistory as any[]) || []),
              this.buildHistoryEntry(userId, 'REOPEN', 'Mở lại quyết định do chỉnh sửa hồ sơ nguồn'),
            ],
          },
        });
      }
      return tx.pCDICoSoIn.update({
        where: { id: pcdiId },
        data: {
          status: 'DRAFT',
          reviewerId: null,
          reviewStatus: null,
          reviewComment: null,
          reviewedAt: null,
          reviewHistory: history,
        },
        include: {
          creator: { select: { id: true, name: true, email: true } },
          reviewer: { select: { id: true, name: true, email: true } },
        },
      });
    });
  }

  async reopenProject(projectId: string, userId: string) {
    const project = await this.prisma.datSachProject.findUnique({ where: { id: projectId } });
    if (!project) throw new NotFoundException('Không tìm thấy dự án đặt sách');
    const actor = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { role: true },
    });
    if (project.createdBy !== userId && actor?.role !== 'ADMIN') {
      throw new ForbiddenException('Chỉ người tạo hoặc Admin mới được mở lại dự án đặt sách');
    }
    if (project.reviewStatus === 'PENDING') {
      throw new BadRequestException('Quyết định đang chờ phê duyệt, không thể mở lại trực tiếp');
    }
    const history = [
      ...((project.reviewHistory as any[]) || []),
      this.buildHistoryEntry(userId, 'REOPEN', 'Mở lại Quyết định / dự án đặt sách để chỉnh sửa'),
    ];
    return this.prisma.datSachProject.update({
      where: { id: projectId },
      data: {
        status: 'IN_PROGRESS',
        reviewerId: null,
        reviewStatus: null,
        reviewComment: null,
        reviewedAt: null,
        reviewHistory: history,
      },
    });
  }

  async submitGDNForReview(gdnId: string, _reviewerId: string, userId: string) {
    const gdn = await this.prisma.gDNInSach.findUnique({
      where: { id: gdnId },
      include: { assignments: true },
    });
    if (!gdn) throw new NotFoundException('Không tìm thấy GDN');
    if (gdn.status === 'COMPLETED' || gdn.status === 'APPROVED') {
      throw new BadRequestException('GDN đã hoàn thành');
    }

    if (gdn.createdBy !== userId) {
      throw new ForbiddenException('Chỉ người tạo mới được hoàn thành GDN');
    }
    if (gdn.assignments.length === 0) {
      throw new BadRequestException('Cần phân công và nhập số lượng trước khi hoàn thành GDN');
    }
    if (gdn.assignments.some((assignment) => !assignment.completedAt)) {
      throw new BadRequestException('Tất cả người được phân công phải hoàn thành nhập số lượng');
    }
    const totalQuantity = gdn.assignments.reduce(
      (total, assignment) => total + (assignment.soLuong || 0),
      0,
    );
    if (totalQuantity <= 0) {
      throw new BadRequestException('Tổng số lượng GDN phải lớn hơn 0');
    }
    const history = [
      ...((gdn.reviewHistory as any[]) || []),
      this.buildHistoryEntry(userId, 'COMPLETED', 'Hoàn thành GDN'),
    ];
    return this.prisma.gDNInSach.update({
      where: { id: gdnId },
      data: {
        status: 'COMPLETED',
        reviewerId: null,
        reviewStatus: null,
        reviewHistory: history,
        reviewComment: null,
        reviewedAt: new Date(),
      },
      include: {
        creator: { select: { id: true, name: true, email: true } },
        reviewer: { select: { id: true, name: true, email: true } },
        assignments: { include: { user: { select: { id: true, name: true, email: true } } } },
      },
    });
  }

  async approveGDNReview(gdnId: string, reviewerId: string, comment?: string) {
    void gdnId;
    void reviewerId;
    void comment;
    throw new BadRequestException('GDN không còn yêu cầu phê duyệt');
    /*
    const gdn = await this.prisma.gDNInSach.findUnique({ where: { id: gdnId } });
    if (!gdn) throw new NotFoundException('Không tìm thấy GDN');
    if (gdn.reviewerId !== reviewerId) throw new ForbiddenException('Bạn không phải người được phân công duyệt');

    const history = [...((gdn.reviewHistory as any[]) || []), this.buildHistoryEntry(reviewerId, 'APPROVED', comment)];
    return this.prisma.gDNInSach.update({
      where: { id: gdnId },
      data: {
        status: 'APPROVED',
        reviewStatus: 'APPROVED',
        reviewComment: comment || null,
        reviewedAt: new Date(),
        reviewHistory: history,
      },
      include: {
        creator: { select: { id: true, name: true, email: true } },
        reviewer: { select: { id: true, name: true, email: true } },
        assignments: { include: { user: { select: { id: true, name: true, email: true } } } },
      },
    });
    */
  }

  async reworkGDN(gdnId: string, reviewerId: string, comment: string) {
    void gdnId;
    void reviewerId;
    void comment;
    throw new BadRequestException('GDN không còn yêu cầu phê duyệt');
    /*
    if (!comment?.trim()) throw new BadRequestException('Vui lòng nhập lý do yêu cầu làm lại');

    const gdn = await this.prisma.gDNInSach.findUnique({ where: { id: gdnId } });
    if (!gdn) throw new NotFoundException('Không tìm thấy GDN');
    if (gdn.reviewerId !== reviewerId) throw new ForbiddenException('Bạn không phải người được phân công duyệt');

    const history = [...((gdn.reviewHistory as any[]) || []), this.buildHistoryEntry(reviewerId, 'REWORK', comment)];
    return this.prisma.gDNInSach.update({
      where: { id: gdnId },
      data: {
        status: 'REWORK',
        reviewStatus: 'REWORK',
        reviewComment: comment,
        reviewedAt: new Date(),
        reviewHistory: history,
      },
      include: {
        creator: { select: { id: true, name: true, email: true } },
        reviewer: { select: { id: true, name: true, email: true } },
        assignments: { include: { user: { select: { id: true, name: true, email: true } } } },
      },
    });
    */
  }

  async submitPCDIForReview(pcdiId: string, _reviewerId: string, userId: string) {
    const pcdi = await this.prisma.pCDICoSoIn.findUnique({ where: { id: pcdiId } });
    if (!pcdi) throw new NotFoundException('Không tìm thấy PCDI');
    if (pcdi.status === 'COMPLETED' || pcdi.status === 'APPROVED') {
      throw new BadRequestException('PCDI đã hoàn thành');
    }

    if (pcdi.createdBy !== userId) {
      throw new ForbiddenException('Chỉ người tạo mới được hoàn thành PCDI');
    }
    const history = [
      ...((pcdi.reviewHistory as any[]) || []),
      this.buildHistoryEntry(userId, 'COMPLETED', 'Hoàn thành PCDI'),
    ];
    return this.prisma.pCDICoSoIn.update({
      where: { id: pcdiId },
      data: {
        status: 'COMPLETED',
        reviewerId: null,
        reviewStatus: null,
        reviewHistory: history,
        reviewComment: null,
        reviewedAt: new Date(),
      },
      include: {
        creator: { select: { id: true, name: true, email: true } },
        reviewer: { select: { id: true, name: true, email: true } },
      },
    });
  }

  async approvePCDIReview(pcdiId: string, reviewerId: string, comment?: string) {
    void pcdiId;
    void reviewerId;
    void comment;
    throw new BadRequestException('PCDI không còn yêu cầu phê duyệt');
    /*
    const pcdi = await this.prisma.pCDICoSoIn.findUnique({ where: { id: pcdiId } });
    if (!pcdi) throw new NotFoundException('Không tìm thấy PCDI');
    if (pcdi.reviewerId !== reviewerId) throw new ForbiddenException('Bạn không phải người được phân công duyệt');

    const history = [...((pcdi.reviewHistory as any[]) || []), this.buildHistoryEntry(reviewerId, 'APPROVED', comment)];
    return this.prisma.pCDICoSoIn.update({
      where: { id: pcdiId },
      data: {
        status: 'APPROVED',
        reviewStatus: 'APPROVED',
        reviewComment: comment || null,
        reviewedAt: new Date(),
        reviewHistory: history,
      },
      include: {
        creator: { select: { id: true, name: true, email: true } },
        reviewer: { select: { id: true, name: true, email: true } },
      },
    });
    */
  }

  async reworkPCDI(pcdiId: string, reviewerId: string, comment: string) {
    void pcdiId;
    void reviewerId;
    void comment;
    throw new BadRequestException('PCDI không còn yêu cầu phê duyệt');
    /*
    if (!comment?.trim()) throw new BadRequestException('Vui lòng nhập lý do yêu cầu làm lại');

    const pcdi = await this.prisma.pCDICoSoIn.findUnique({ where: { id: pcdiId } });
    if (!pcdi) throw new NotFoundException('Không tìm thấy PCDI');
    if (pcdi.reviewerId !== reviewerId) throw new ForbiddenException('Bạn không phải người được phân công duyệt');

    const history = [...((pcdi.reviewHistory as any[]) || []), this.buildHistoryEntry(reviewerId, 'REWORK', comment)];
    return this.prisma.pCDICoSoIn.update({
      where: { id: pcdiId },
      data: {
        status: 'REWORK',
        reviewStatus: 'REWORK',
        reviewComment: comment,
        reviewedAt: new Date(),
        reviewHistory: history,
      },
      include: {
        creator: { select: { id: true, name: true, email: true } },
        reviewer: { select: { id: true, name: true, email: true } },
      },
    });
    */
  }

  async submitQDForReview(projectId: string, reviewerId: string, userId: string) {
    const project = await this.prisma.datSachProject.findUnique({ where: { id: projectId } });
    if (!project) throw new NotFoundException('Không tìm thấy dự án');

    const history = [...((project.reviewHistory as any[]) || []), this.buildHistoryEntry(userId, 'SUBMITTED', `Trình duyệt QĐ đến reviewer`)];
    return this.prisma.datSachProject.update({
      where: { id: projectId },
      data: {
        reviewerId,
        reviewStatus: 'PENDING',
        reviewHistory: history,
        reviewComment: null,
        reviewedAt: null,
      },
      include: {
        creator: { select: { id: true, name: true, email: true } },
        reviewer: { select: { id: true, name: true, email: true } },
      },
    });
  }

  async approveQDReview(projectId: string, reviewerId: string, comment?: string) {
    const project = await this.prisma.datSachProject.findUnique({ where: { id: projectId } });
    if (!project) throw new NotFoundException('Không tìm thấy dự án');
    if (project.reviewerId !== reviewerId) throw new ForbiddenException('Bạn không phải người được phân công duyệt');

    const history = [...((project.reviewHistory as any[]) || []), this.buildHistoryEntry(reviewerId, 'APPROVED', comment)];
    return this.prisma.datSachProject.update({
      where: { id: projectId },
      data: {
        status: 'COMPLETED',
        reviewStatus: 'APPROVED',
        reviewComment: comment || null,
        reviewedAt: new Date(),
        reviewHistory: history,
      },
      include: {
        creator: { select: { id: true, name: true, email: true } },
        reviewer: { select: { id: true, name: true, email: true } },
      },
    });
  }

  async reworkQD(projectId: string, reviewerId: string, comment: string) {
    if (!comment?.trim()) throw new BadRequestException('Vui lòng nhập lý do yêu cầu làm lại');

    const project = await this.prisma.datSachProject.findUnique({ where: { id: projectId } });
    if (!project) throw new NotFoundException('Không tìm thấy dự án');
    if (project.reviewerId !== reviewerId) throw new ForbiddenException('Bạn không phải người được phân công duyệt');

    const history = [...((project.reviewHistory as any[]) || []), this.buildHistoryEntry(reviewerId, 'REWORK', comment)];
    return this.prisma.datSachProject.update({
      where: { id: projectId },
      data: {
        reviewStatus: 'REWORK',
        reviewComment: comment,
        reviewedAt: new Date(),
        reviewHistory: history,
      },
      include: {
        creator: { select: { id: true, name: true, email: true } },
        reviewer: { select: { id: true, name: true, email: true } },
      },
    });
  }

  async getPendingReviews(userId: string) {
    const [pendingGDNs, pendingPCDIs, pendingQDs, pendingDocuments] = await Promise.all([
      this.prisma.gDNInSach.findMany({
        where: { reviewerId: userId, reviewStatus: 'PENDING' },
        include: {
          datSachProject: { select: { id: true, tenDuAn: true } },
          creator: { select: { id: true, name: true, email: true } },
          assignments: { include: { user: { select: { id: true, name: true, email: true } } } },
        },
        orderBy: { updatedAt: 'desc' },
      }),
      this.prisma.pCDICoSoIn.findMany({
        where: { reviewerId: userId, reviewStatus: 'PENDING' },
        include: {
          datSachProject: { select: { id: true, tenDuAn: true } },
          creator: { select: { id: true, name: true, email: true } },
        },
        orderBy: { updatedAt: 'desc' },
      }),
      this.prisma.datSachProject.findMany({
        where: { reviewerId: userId, reviewStatus: 'PENDING' },
        include: {
          creator: { select: { id: true, name: true, email: true } },
          gdnDocuments: { select: { id: true, status: true } },
          pcdiDocuments: { select: { id: true, status: true } },
        },
        orderBy: { updatedAt: 'desc' },
      }),
      this.prisma.document.findMany({
        where: {
          assignedTo: userId,
          status: { in: ['PENDING_APPROVAL', 'PENDING_HEAD', 'PENDING_DIRECTOR'] },
        },
        include: {
          creator: { select: { id: true, name: true, email: true } },
          project: { select: { id: true, tenDuAn: true } },
        },
        orderBy: { updatedAt: 'desc' },
      }),
    ]);
    return { pendingGDNs, pendingPCDIs, pendingQDs, pendingDocuments };
  }
}
