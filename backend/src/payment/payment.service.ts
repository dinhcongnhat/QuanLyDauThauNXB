import { requiredEnv } from '../utils/required-env';
import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { MinioService } from '../minio/minio.service';
import {
  ContractPackageType,
  NotificationType,
  Role,
} from '@prisma/client';
import { NotificationService } from '../notifications/notification.service';
import {
  generatePaymentDocx,
  getPaymentSteps,
  getPaymentTemplateFields,
  isPaymentAttachmentOnlyStep,
} from './payment-docx-generator';
import { JwtService } from '@nestjs/jwt';
import { randomUUID } from 'crypto';
import { prepareWorkflowTemplateData } from '../utils/docx-template-renderer';
import { getOnlyOfficeAppUrl, getOnlyOfficeFileKey } from '../utils/onlyoffice-url';

function asRecord(value: unknown): Record<string, any> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, any>
    : {};
}

function asAttachmentArray(value: unknown): any[] {
  const values = Array.isArray(value)
    ? [...value]
    : value == null || value === ''
      ? []
      : [value];
  return values.filter(
    (item) =>
      typeof item !== 'string'
      || !/\[object Object\]/i.test(item),
  );
}

function firstMeaningful(...values: any[]): any {
  return values.find((value) => {
    if (value === undefined || value === null || value === '') return false;
    if (Array.isArray(value)) return value.length > 0;
    return true;
  });
}

function formatTemplateDate(value: any): any {
  if (!(value instanceof Date)) return value;
  return `${value.getUTCDate()}/${value.getUTCMonth() + 1}/${value.getUTCFullYear()}`;
}

function buildPaymentWorkflowPayload(
  selection: {
    data: unknown;
    tenGoiThau: string;
    soHopDong?: string | null;
    ngayKyHopDong?: Date | null;
  },
  qdDataValue: unknown,
  contractDataValue: unknown,
  paymentDataValue: unknown,
  stepDataSources: unknown[],
): Record<string, any> {
  const qdData = asRecord(qdDataValue);
  const packageData = asRecord(selection.data);
  const contractData = asRecord(contractDataValue);
  const paymentData = asRecord(paymentDataValue);
  const merged = Object.assign(
    {},
    qdData,
    packageData,
    contractData,
    paymentData,
    ...stepDataSources.map(asRecord),
  ) as Record<string, any>;
  delete merged._attachments;
  delete merged.attachmentPath;

  const contractNumber = firstMeaningful(
    selection.soHopDong,
    contractData.SoHopDong,
    contractData.MaSoHD,
    contractData.MaSoHopDong,
    paymentData.SoHopDong,
    paymentData.MaSoHD,
  );
  const contractDate = formatTemplateDate(firstMeaningful(
    contractData.NgayBanHanhHopDong,
    contractData.NgayBanHanhHopdong,
    contractData.NgayBanHanh,
    contractData.ThoiGianKyHD,
    contractData.ThoiGianKyHopDong,
    selection.ngayKyHopDong,
  ));
  const contractorName = firstMeaningful(
    merged.TenNhaThau,
    merged.NhaThau,
    merged.TenNhaThauTrungThau,
    merged.NhaThauTrungThau,
  );
  const contractValue = firstMeaningful(
    merged.GiaGoiThau,
    merged.GiaTriHopDongBangSo,
    merged.GiaHDBangSo,
    merged.GiaTrungThau,
    merged.GiaGoiThauBangSo,
    merged.giaGoiThau,
  );
  const legalBasis = firstMeaningful(
    merged.CanCu,
    merged.canCu,
    merged.canCuPhapLy,
    merged.CanCuVanBanPhapLy,
    merged.TenCacVanBanPhapLyLienQuan,
  );

  return prepareWorkflowTemplateData({
    ...merged,
    packages: [packageData],
    goiThau: [packageData],
    TenGoiThau: firstMeaningful(
      merged.TenGoiThau,
      merged.tenGoiThau,
      selection.tenGoiThau,
    ),
    TenDuAn: firstMeaningful(merged.TenDuAn, merged.tenDuAn),
    ChuDauTu: firstMeaningful(merged.ChuDauTu, merged.chuDauTu, merged.TenChuDauTu),
    CanCu: legalBasis,
    canCu: legalBasis,
    SoHopDong: contractNumber,
    MaSoHD: contractNumber,
    NgayBanHanhHopDong: contractDate,
    NgayBanHanhHopdong: contractDate,
    TenNhaThau: contractorName,
    NhaThau: contractorName,
    MSTNhaThau: firstMeaningful(
      merged.MSTNhaThau,
      merged.MaSoThueNhaThau,
      merged.maSoThueNhaThau,
    ),
    SoDienThoaiNhaThau: firstMeaningful(
      merged.SoDienThoaiNhaThau,
      merged.DienThoaiNhaThau,
    ),
    TaiKhoanNhaThau: firstMeaningful(
      merged.TaiKhoanNhaThau,
      merged.SoTaiKhoanNhaThau,
      merged.ThongTinTaiKhoanNhaThau,
    ),
    GiaGoiThau: contractValue,
    GiaGoiThauBangChu: firstMeaningful(
      merged.GiaGoiThauBangChu,
      merged.GiaTriHopDongBangChu,
      merged.GiaHDBangChu,
    ),
    DonViSanPhamGoiThau: firstMeaningful(
      merged.DonViSanPhamGoiThau,
      merged['DonViSanPham GoiThau'],
    ),
    HinhThucSanPhamGoiThau: firstMeaningful(
      merged.HinhThucSanPhamGoiThau,
      merged['HinhThucSanPham GoiThau'],
    ),
  });
}

@Injectable()
export class PaymentService {
  constructor(
    private prisma: PrismaService,
    private minio: MinioService,
    private notificationService: NotificationService,
    private jwtService: JwtService,
  ) { }

  private async assertProjectAccess(
    userId: string,
    projectId?: string | null,
  ): Promise<void> {
    if (!projectId) {
      throw new BadRequestException(
        'Không xác định được dự án của hồ sơ thanh toán',
      );
    }

    const actor = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { role: true },
    });
    if (!actor) {
      throw new ForbiddenException('Tài khoản không còn tồn tại');
    }
    if (actor.role === Role.ADMIN) return;

    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: {
        createdBy: true,
        members: {
          where: { userId },
          select: { userId: true },
        },
      },
    });
    if (!project || (project.createdBy !== userId && project.members.length === 0)) {
      throw new ForbiddenException(
        'Bạn không phải thành viên của dự án này',
      );
    }
  }

  private async isAdmin(userId: string): Promise<boolean> {
    const actor = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { role: true },
    });
    return actor?.role === Role.ADMIN;
  }

  // ====================== LIST / GET ======================

  /** Get all payments with steps */
  async getAllPayments(userId: string, projectId?: string) {
    const admin = await this.isAdmin(userId);
    if (projectId && !admin) {
      await this.assertProjectAccess(userId, projectId);
    }
    const where: any = projectId ? { projectId } : {};
    if (!projectId && !admin) {
      where.project = {
        OR: [{ createdBy: userId }, { members: { some: { userId } } }],
      };
    }
    return this.prisma.payment.findMany({
      where,
      include: {
        project: { select: { id: true, tenDuAn: true, procurementType: true } },
        steps: { orderBy: { stepOrder: 'asc' } },
        contractorSelection: {
          select: {
            id: true, tenGoiThau: true, procurementMethod: true,
            qdKhlcnt: { select: { id: true, data: true } },
          },
        },
        creator: { select: { id: true, name: true, role: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  /** Search payments by contract number (maSoHD) */
  async searchByContractNumber(userId: string, query: string, projectId?: string) {
    const admin = await this.isAdmin(userId);
    if (projectId && !admin) {
      await this.assertProjectAccess(userId, projectId);
    }
    const where: any = { maSoHD: { contains: query, mode: 'insensitive' } };
    if (projectId) {
      where.projectId = projectId;
    } else if (!admin) {
      where.project = {
        OR: [{ createdBy: userId }, { members: { some: { userId } } }],
      };
    }
    return this.prisma.payment.findMany({
      where,
      include: {
        project: { select: { id: true, tenDuAn: true, procurementType: true } },
        steps: { orderBy: { stepOrder: 'asc' } },
        contractorSelection: {
          select: { id: true, tenGoiThau: true, procurementMethod: true },
        },
        creator: { select: { id: true, name: true, role: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  /** Get a single payment */
  async getPayment(id: string, userId?: string) {
    const payment = await this.prisma.payment.findUnique({
      where: { id },
      include: {
        project: { select: { id: true, tenDuAn: true, procurementType: true, status: true } },
        steps: { orderBy: { stepOrder: 'asc' } },
        contractorSelection: {
          select: {
            id: true, tenGoiThau: true, procurementMethod: true, data: true,
            qdKhlcnt: { select: { id: true, data: true } },
            steps: { where: { stepKey: 'hop_dong' }, select: { data: true } },
          },
        },
        creator: { select: { id: true, name: true, role: true } },
      },
    });
    if (!payment) throw new NotFoundException('Không tìm thấy hồ sơ thanh toán');
    if (userId) await this.assertProjectAccess(userId, payment.projectId);
    return payment;
  }

  /** Get a payment step */
  async getPaymentStep(stepId: string, userId?: string) {
    const step = await this.prisma.paymentStep.findUnique({
      where: { id: stepId },
      include: {
        payment: {
          include: {
            project: { select: { id: true, tenDuAn: true, procurementType: true, status: true } },
            contractorSelection: {
              select: {
                id: true, tenGoiThau: true, procurementMethod: true, data: true,
                qdKhlcnt: { select: { id: true, data: true } },
              },
            },
            steps: { orderBy: { stepOrder: 'asc' } },
          },
        },
      },
    });
    if (!step) throw new NotFoundException('Không tìm thấy bước thanh toán');
    if (userId) await this.assertProjectAccess(userId, step.payment.projectId);
    return step;
  }

  /**
   * Search completed contracts before starting payment. New records use the
   * indexed soHopDong column; legacy aliases in hop_dong JSON are still read.
   */
  async getCompletedContractsForPayment(userId: string, projectId?: string, query?: string) {
    const admin = await this.isAdmin(userId);
    if (projectId && !admin) {
      await this.assertProjectAccess(userId, projectId);
    }
    const normalizedQuery = (query || '').trim();
    const where: any = {
      contractPackageType: { not: null },
      steps: { some: { stepKey: 'hop_dong', status: 'COMPLETED' } },
    };
    if (projectId) {
      where.projectId = projectId;
    } else if (!admin) {
      where.project = {
        OR: [{ createdBy: userId }, { members: { some: { userId } } }],
      };
    }
    if (normalizedQuery) {
      where.soHopDong = {
        contains: normalizedQuery,
        mode: 'insensitive',
      };
    }
    const selections = await this.prisma.contractorSelection.findMany({
      where,
      include: {
        project: { select: { id: true, tenDuAn: true, procurementType: true } },
        qdKhlcnt: { select: { id: true, data: true } },
        steps: { where: { stepKey: 'hop_dong' }, select: { data: true, completedAt: true } },
        payments: { select: { id: true } },
        creator: { select: { id: true, name: true, role: true } },
      },
      orderBy: { updatedAt: 'desc' },
      take: 50,
    });
    return selections;
  }

  // ====================== CREATE ======================

  /** Create a payment process from a completed contract */
  async createPayment(userId: string, contractorSelectionId: string, projectId?: string) {
    const selection = await this.prisma.contractorSelection.findUnique({
      where: { id: contractorSelectionId },
      include: { steps: { where: { stepKey: 'hop_dong' } } },
    });
    if (!selection) throw new NotFoundException('Không tìm thấy hợp đồng');
    if (projectId && selection.projectId && projectId !== selection.projectId) {
      throw new BadRequestException(
        'Hợp đồng không thuộc dự án đã chọn',
      );
    }
    const resolvedProjectId = projectId || selection.projectId;
    await this.assertProjectAccess(userId, resolvedProjectId);

    const existingPayment = await this.prisma.payment.findFirst({
      where: { contractorSelectionId },
      include: {
        steps: { orderBy: { stepOrder: 'asc' } },
        contractorSelection: { select: { id: true, tenGoiThau: true } },
      },
    });
    if (existingPayment) {
      return existingPayment;
    }

    if (!selection.contractPackageType) {
      throw new BadRequestException('Hợp đồng chưa chọn loại gói thầu');
    }

    const hopDongStep = selection.steps[0];
    if (!hopDongStep || hopDongStep.status !== 'COMPLETED') {
      throw new BadRequestException('Hợp đồng chưa hoàn thành');
    }

    const hopDongData = asRecord(hopDongStep.data);
    const maSoHD = String(firstMeaningful(
      (selection as any).soHopDong,
      hopDongData.SoHopDong,
      hopDongData.MaSoHD,
      hopDongData.MaSoHopDong,
    ) || '').trim();
    if (!maSoHD) {
      throw new BadRequestException('Hợp đồng chưa có Số hợp đồng');
    }

    const packageType = selection.contractPackageType as ContractPackageType;
    const stepDefs = getPaymentSteps(packageType);

    const payment = await this.prisma.payment.create({
      data: {
        contractorSelectionId,
        projectId: resolvedProjectId,
        contractPackageType: packageType,
        maSoHD,
        data: { SoHopDong: maSoHD },
        createdBy: userId,
        steps: {
          create: stepDefs.map(s => ({
            stepKey: s.stepKey,
            stepOrder: s.stepOrder,
            title: s.title,
            status: 'NOT_STARTED',
          })),
        },
      },
      include: {
        steps: { orderBy: { stepOrder: 'asc' } },
        contractorSelection: { select: { id: true, tenGoiThau: true } },
      },
    });

    if (payment.projectId) {
      await this.prisma.projectLog.create({
        data: {
          projectId: payment.projectId,
          stepKey: 'thanh_toan',
          action: 'CREATE_PAYMENT',
          message: `Khởi tạo hồ sơ thanh toán cho gói thầu "${payment.contractorSelection.tenGoiThau}"`,
          userId,
        }
      });
    }

    return payment;
  }

  // ====================== UPDATE STEP DATA ======================

  async updateStepData(stepId: string, data: any, userId: string) {
    const step = await this.prisma.paymentStep.findUnique({
      where: { id: stepId },
      include: { payment: { select: { projectId: true } } },
    });
    if (!step) throw new NotFoundException('Không tìm thấy bước');
    await this.assertProjectAccess(userId, step.payment.projectId);
    if (step.status === 'COMPLETED') {
      throw new BadRequestException('Bước đã hoàn thành');
    }

    const existingData = (step.data as any) || {};
    const updatedData = { ...existingData, ...data };

    const res = await this.prisma.paymentStep.update({
      where: { id: stepId },
      data: {
        data: updatedData,
        attachmentPath: null,
        status: step.status === 'NOT_STARTED' ? 'IN_PROGRESS' : step.status,
      },
    });

    await this.writeLog(step.paymentId, 'UPDATE_STEP', `Cập nhật dữ liệu bước thanh toán "${step.title}"`, userId);

    return res;
  }

  // ====================== STEP COMPLETION ======================

  async completeStep(stepId: string, userId: string) {
    const step = await this.prisma.paymentStep.findUnique({
      where: { id: stepId },
      include: { payment: { include: { contractorSelection: true } } },
    });
    if (!step) throw new NotFoundException('Không tìm thấy bước');
    await this.assertProjectAccess(userId, step.payment.projectId);

    // Verify previous steps completed
    const allSteps = await this.prisma.paymentStep.findMany({
      where: { paymentId: step.paymentId },
      orderBy: { stepOrder: 'asc' },
    });
    for (const s of allSteps) {
      if (s.stepOrder < step.stepOrder && s.status !== 'COMPLETED') {
        throw new BadRequestException(`Cần hoàn thành bước "${s.title}" trước`);
      }
    }

    const updated = await this.prisma.paymentStep.update({
      where: { id: stepId },
      data: { status: 'COMPLETED', completedAt: new Date() },
    });

    await this.notificationService.create(step.payment.createdBy, {
      type: NotificationType.PAYMENT_COMPLETED,
      title: 'Bước thanh toán đã hoàn thành',
      message: `Bước "${step.title}" của quy trình thanh toán "${step.payment.contractorSelection.tenGoiThau}" đã hoàn thành.`,
      link: `/dashboard/thanh-toan/${step.paymentId}`,
    });

    await this.writeLog(step.paymentId, 'COMPLETE_STEP', `Hoàn thành bước thanh toán "${step.title}"`, userId);

    return updated;
  }

  async reopenStep(stepId: string, userId: string) {
    const step = await this.prisma.paymentStep.findUnique({
      where: { id: stepId },
      include: { payment: { select: { projectId: true } } },
    });
    if (!step) throw new NotFoundException('Không tìm thấy bước');
    await this.assertProjectAccess(userId, step.payment.projectId);
    if (step.status !== 'COMPLETED') {
      throw new BadRequestException('Bước chưa hoàn thành');
    }
    const res = await this.prisma.paymentStep.update({
      where: { id: stepId },
      data: { status: 'IN_PROGRESS', completedAt: null },
    });

    await this.writeLog(step.paymentId, 'REOPEN_STEP', `Mở lại bước thanh toán "${step.title}"`, userId);

    return res;
  }

  // ====================== DOCX ======================

  async generateStepDocx(
    stepId: string,
    draftData?: Record<string, any>,
  ): Promise<Buffer> {
    const step = await this.prisma.paymentStep.findUnique({
      where: { id: stepId },
      include: {
        payment: {
          include: {
            contractorSelection: {
              include: {
                qdKhlcnt: { select: { data: true } },
                steps: { where: { stepKey: 'hop_dong' } },
              },
            },
            steps: { orderBy: { stepOrder: 'asc' } },
          },
        },
      },
    });
    if (!step) throw new NotFoundException('Không tìm thấy bước');

    const payment = step.payment;
    const selection = payment.contractorSelection;
    const previousCompletedData = payment.steps
      .filter(
        (item) =>
          item.stepOrder < step.stepOrder
          && item.status === 'COMPLETED'
          && item.data,
      )
      .map((item) => item.data);
    const currentStepData = {
      ...asRecord(step.data),
      ...asRecord(draftData),
    };
    const docxData = buildPaymentWorkflowPayload(
      selection,
      selection.qdKhlcnt?.data,
      selection.steps[0]?.data,
      payment.data,
      [...previousCompletedData, currentStepData],
    );
    delete docxData._attachments;

    return generatePaymentDocx(payment.contractPackageType, step.stepKey, docxData);
  }

  private async generateStepDocxLegacy(stepId: string): Promise<Buffer> {
    const step = await this.prisma.paymentStep.findUnique({
      where: { id: stepId },
      include: {
        payment: {
          include: {
            contractorSelection: {
              include: {
                qdKhlcnt: true,
                steps: { where: { stepKey: 'hop_dong' } },
              },
            },
            steps: { orderBy: { stepOrder: 'asc' } },
          },
        },
      },
    });
    if (!step) throw new NotFoundException('Không tìm thấy bước');

    const payment = step.payment;
    const selection = payment.contractorSelection;
    const qdData = (selection.qdKhlcnt?.data as any) || {};
    const goiThauData = (selection.data as any) || {};
    const hopDongData = (selection.steps[0]?.data as any) || {};
    const stepData = (step.data as any) || {};

    // Build comprehensive mapped fields from contract data
    // (handles camelCase → PascalCase mapping from QD/goiThau data)
    const contractFields: Record<string, any> = {
      ChuDauTu: hopDongData.ChuDauTu || qdData.chuDauTu || '',
      TenDuAn: hopDongData.TenDuAn || qdData.tenDuAn || '',
      TenGoiThau: hopDongData.TenGoiThau || selection.tenGoiThau || '',
      NhaThau: hopDongData.NhaThau || '',
      NhaThauTrienKhai: hopDongData.NhaThauTrienKhai || hopDongData.NhaThau || '',
      TenNhaThau: hopDongData.TenNhaThau || hopDongData.NhaThau || '',
      DiaDanh: hopDongData.DiaDanh || qdData.diaDanh || '',
      MaSoHopDong: hopDongData.SoHopDong || hopDongData.MaSoHD || hopDongData.MaSoHopDong || payment.maSoHD || '',
      MaSoHD: hopDongData.SoHopDong || hopDongData.MaSoHD || payment.maSoHD || '',
      SoHopDong: hopDongData.SoHopDong || hopDongData.MaSoHD || hopDongData.MaSoHopDong || payment.maSoHD || '',
      ThoiGianKyHopDong: hopDongData.ThoiGianKyHD || hopDongData.ThoiGianKyHopDong || '',
      ThoiGianKyHD: hopDongData.ThoiGianKyHD || '',
      DaiDienChuDauTu: hopDongData.DaiDienChuDauTu || '',
      ChucVuDaiDienChuDauTu: hopDongData.ChucVuDaiDienChuDauTu || '',
      DiaChiChuDauTu: hopDongData.DiaChiChuDauTu || '',
      DienThoaiChuDauTu: hopDongData.SoDienThoaiChuDauTu || hopDongData.DienThoaiChuDauTu || '',
      MaSoThueChuDauTu: hopDongData.MaSoThueChuDauTu || '',
      MaSoNganHangChuDauTu: hopDongData.MaSoNganHangChuDauTu || '',
      ThongTinTaiKhoanChuDauTu: hopDongData.ThongTinTaiKhoanChuDauTu || '',
      DaiDienNhaThau: hopDongData.DaiDienNhaThau || '',
      ChucVuDaiDienNhaThau: hopDongData.ChucVuDaiDienNhaThau || '',
      DiaChiNhaThau: hopDongData.DiaChiNhaThau || '',
      DienThoaiNhaThau: hopDongData.SoDienThoaiNhaThau || hopDongData.DienThoaiNhaThau || '',
      MaSoThueNhaThau: hopDongData.MaSoThueNhaThau || '',
      ThongTinTaiKhoanNhaThau: hopDongData.ThongTinTaiKhoanNhaThau || '',
      GiaHDBangSo: hopDongData.GiaHDBangSo || '',
      GiaHDBangChu: hopDongData.GiaHDBangChu || '',
      DonGiaHDBangSo: hopDongData.DonGiaHDBangSo || '',
    };

    // Collect data from all previous payment steps (carry forward shared fields)
    const prevStepData: Record<string, any> = {};
    for (const ps of payment.steps) {
      if (ps.id === step.id) break;
      if (ps.data) {
        const pData = ps.data as Record<string, any>;
        for (const [key, value] of Object.entries(pData)) {
          if (!key.startsWith('_') && value) {
            prevStepData[key] = value;
          }
        }
      }
    }

    // Merge layers: raw QD → raw goiThau → raw hopDong → mapped contract fields
    //   → previous step data → payment data → current step data (highest priority)
    const docxData: Record<string, any> = {
      ...qdData,
      ...goiThauData,
      ...hopDongData,
      ...contractFields,
      ...prevStepData,
      ...(payment.data as any || {}),
      ...stepData,
    };

    // Remove internal-only fields
    delete docxData._attachments;

    return generatePaymentDocx(payment.contractPackageType, step.stepKey, docxData);
  }

  async getTemplateFieldsForStep(stepId: string) {
    const step = await this.prisma.paymentStep.findUnique({
      where: { id: stepId },
      include: { payment: { select: { contractPackageType: true } } },
    });
    if (!step) throw new NotFoundException('Không tìm thấy bước thanh toán');

    const template = await getPaymentTemplateFields(
      step.payment.contractPackageType,
      step.stepKey,
    );
    return {
      stepKey: step.stepKey,
      contractPackageType: step.payment.contractPackageType,
      ...template,
    };
  }

  async generateAndSaveDocx(
    stepId: string,
    userId: string,
  ): Promise<string> {
    const step = await this.prisma.paymentStep.findUnique({
      where: { id: stepId },
      include: { payment: true },
    });
    if (!step) throw new NotFoundException('Không tìm thấy bước');
    await this.assertProjectAccess(userId, step.payment.projectId);

    const buffer = await this.generateStepDocx(stepId);
    const objectName = `payment/${step.payment.id}/${step.stepKey}/document.docx`;
    await this.minio.upload(objectName, buffer, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');

    await this.prisma.paymentStep.update({
      where: { id: stepId },
      data: { attachmentPath: objectName },
    });

    return objectName;
  }

  // ====================== FILE UPLOAD ======================

  async uploadAttachment(stepId: string, file: { buffer: Buffer; originalname: string; mimetype: string }, userId: string) {
    // File type validation - whitelist only safe document types
    const ALLOWED_EXTENSIONS = new Set(['pdf', 'doc', 'docx', 'xls', 'xlsx', 'jpg', 'jpeg', 'png']);
    const ALLOWED_MIME_TYPES = new Set([
      'application/pdf',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.ms-excel',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'image/jpeg',
      'image/png',
    ]);

    const ext = file.originalname.split('.').pop()?.toLowerCase() || '';
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      throw new BadRequestException(`Loại file không được phép upload: .${ext}. Chỉ chấp nhận: pdf, doc, docx, xls, xlsx, jpg, png`);
    }

    if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
      throw new BadRequestException(`Định dạng file không hợp lệ: ${file.mimetype}`);
    }

    if (file.originalname.includes('/') || file.originalname.includes('\\') || file.originalname.includes('..')) {
      throw new BadRequestException('Tên file không hợp lệ');
    }

    const step = await this.prisma.paymentStep.findUnique({
      where: { id: stepId },
      include: { payment: true },
    });
    if (!step) throw new NotFoundException('Không tìm thấy bước');
    await this.assertProjectAccess(userId, step.payment.projectId);
    if (step.status === 'COMPLETED') {
      throw new BadRequestException('Bước đã hoàn thành, không thể đính kèm thêm tài liệu');
    }

    const safeName = file.originalname.replace(/[^a-zA-Z0-9._\u00C0-\u024F\u1E00-\u1EFF-]/g, '_');
    const objectName = `payment/${step.payment.id}/${step.stepKey}/${randomUUID()}-${safeName}`;
    await this.minio.upload(objectName, file.buffer, file.mimetype);

    const existingData = (step.data as any) || {};
    const attachments = asAttachmentArray(existingData._attachments);
    attachments.push({ path: objectName, fileName: file.originalname });

    await this.prisma.paymentStep.update({
      where: { id: stepId },
      data: {
        data: { ...existingData, _attachments: attachments },
        status: step.status === 'NOT_STARTED' ? 'IN_PROGRESS' : step.status,
      },
    });

    await this.writeLog(step.payment.id, 'UPLOAD_FILE', `Đính kèm tài liệu "${file.originalname}" vào bước "${step.title}"`, userId);

    return objectName;
  }

  async deleteAttachment(stepId: string, objectPath: string, userId: string) {
    const step = await this.prisma.paymentStep.findUnique({
      where: { id: stepId },
      include: { payment: { select: { projectId: true } } },
    });
    if (!step) throw new NotFoundException('Không tìm thấy bước');
    await this.assertProjectAccess(userId, step.payment.projectId);
    if (step.status === 'COMPLETED') {
      throw new BadRequestException('Bước đã hoàn thành, không thể xóa tài liệu đính kèm');
    }

    const data = (step.data as any) || {};
    const attachments = asAttachmentArray(data._attachments);
    const idx = attachments.findIndex((a: any) => (typeof a === 'string' ? a : a.path) === objectPath);
    if (idx !== -1) attachments.splice(idx, 1);

    await this.prisma.paymentStep.update({
      where: { id: stepId },
      data: { data: { ...data, _attachments: attachments } },
    });

    const fileName = objectPath.split('/').pop() || 'tài liệu';
    await this.writeLog(step.paymentId, 'DELETE_FILE', `Xóa tài liệu đính kèm "${fileName}" khỏi bước "${step.title}"`, userId);

    try { await this.minio.delete(objectPath); } catch { /* ignore */ }
  }

  async assertAttachmentAccess(path: string, userId: string) {
    const [source, id] = (path || '').split('/');
    if (source !== 'payment' || !id) throw new NotFoundException('Không tìm thấy tệp');
    const payment = await this.getPayment(id);
    await this.assertProjectAccess(userId, payment.projectId);
    const attached = payment.steps.some(step => {
      const data = step.data as { _attachments?: unknown } | null;
      return step.attachmentPath === path || asAttachmentArray(data?._attachments).some(
        attachment => (typeof attachment === 'string' ? attachment : attachment?.path) === path,
      );
    });
    if (!attached) throw new NotFoundException('Không tìm thấy tệp trong hồ sơ');
  }

  async getFileUrl(objectName: string): Promise<string> {
    const downloadToken = this.jwtService.sign(
      { path: objectName, purpose: 'payment-download' },
      { expiresIn: '24h' },
    );
    return `/api/payment/file/download-public?token=${encodeURIComponent(downloadToken)}`;
  }

  async getOnlyofficeConfigForFile(objectPath: string) {
    const appUrl = getOnlyOfficeAppUrl();
    const onlyofficeUrl = process.env.ONLYOFFICE_URL || '/onlyoffice';
    const onlyofficeSecret = requiredEnv('ONLYOFFICE_JWT_SECRET');

    const downloadToken = this.jwtService.sign(
      { path: objectPath, purpose: 'payment-download' },
      { expiresIn: '1h' },
    );

    const filename = objectPath.split('/').pop() || 'document';
    const ext = filename.split('.').pop()?.toLowerCase() || 'docx';
    const fileType = ext === 'xlsx' || ext === 'xls' ? 'cell' : ext === 'pptx' || ext === 'ppt' ? 'slide' : 'word';
    const docKey = getOnlyOfficeFileKey(objectPath);

    const editorConfig: any = {
      document: {
        fileType: ext,
        key: docKey,
        title: filename,
        url: `${appUrl}/api/payment/file/download-public?token=${encodeURIComponent(downloadToken)}`,
      },
      documentType: fileType,
      editorConfig: {
        mode: 'view',
        lang: 'vi',
        customization: {},
      },
    };

    const token = this.jwtService.sign(editorConfig, {
      secret: onlyofficeSecret,
      expiresIn: '1h',
    });

    return { onlyofficeUrl, editorConfig: { ...editorConfig, token } };
  }

  verifyFileDownloadToken(token: string): string {
    try {
      const payload = this.jwtService.verify(token);
      if (payload.purpose !== 'payment-download' || !payload.path) {
        throw new BadRequestException('Token không hợp lệ');
      }
      return payload.path;
    } catch (e) {
      if (e instanceof BadRequestException) throw e;
      throw new BadRequestException('Token tải file không hợp lệ hoặc đã hết hạn');
    }
  }

  async downloadFile(objectName: string): Promise<Buffer> {
    return this.minio.download(objectName);
  }

  /** List all downloadable files for ZIP preview */
  async getZipFileList(paymentId: string) {
    const payment = await this.prisma.payment.findUnique({
      where: { id: paymentId },
      include: {
        project: { select: { id: true, tenDuAn: true, procurementType: true } },
        steps: { orderBy: { stepOrder: 'asc' } },
        contractorSelection: { select: { tenGoiThau: true } },
      },
    });
    if (!payment) throw new NotFoundException('Không tìm thấy hồ sơ thanh toán');

    const tenGoiThau = payment.contractorSelection?.tenGoiThau || 'Thanh toán';
    const files: { stepId: string; stepTitle: string; filename: string; type: string; source: 'generate' | 'minio'; objectPath?: string }[] = [];

    for (const step of payment.steps) {
      if (!isPaymentAttachmentOnlyStep(step.stepKey)) {
        files.push({ stepId: step.id, stepTitle: step.title, filename: `${step.title} - ${tenGoiThau}.docx`, type: 'docx', source: 'generate' });
      }
      // User-uploaded attachments
      const data = (step.data as any) || {};
      const attachments = asAttachmentArray(data._attachments);
      for (const att of attachments) {
        const attObj = typeof att === 'string' ? { path: att, fileName: att.split('/').pop() } : att;
        files.push({ stepId: step.id, stepTitle: step.title, filename: `${step.title} - ${attObj.fileName || attObj.path.split('/').pop()}`, type: 'attachment', source: 'minio', objectPath: attObj.path });
      }
    }

    return { files, zipName: `Thanh toán - ${tenGoiThau}.zip` };
  }

  // ====================== AUTO-FILL ======================

  /** Get auto-fill data from the contract + previous payment steps */
  async getAutoFillData(paymentId: string, stepKey: string): Promise<Record<string, any>> {
    const payment = await this.prisma.payment.findUnique({
      where: { id: paymentId },
      include: {
        contractorSelection: {
          include: {
            qdKhlcnt: { select: { data: true } },
            steps: { where: { stepKey: 'hop_dong' } },
          },
        },
        steps: { orderBy: { stepOrder: 'asc' } },
      },
    });
    if (!payment) throw new NotFoundException('Không tìm thấy hồ sơ thanh toán');

    const targetStep = payment.steps.find((item) => item.stepKey === stepKey);
    if (!targetStep) throw new NotFoundException('Không tìm thấy bước thanh toán');
    const previousCompletedData = payment.steps
      .filter(
        (item) =>
          item.stepOrder < targetStep.stepOrder
          && item.status === 'COMPLETED'
          && item.data,
      )
      .map((item) => item.data);

    return buildPaymentWorkflowPayload(
      payment.contractorSelection,
      payment.contractorSelection.qdKhlcnt?.data,
      payment.contractorSelection.steps[0]?.data,
      payment.data,
      previousCompletedData,
    );
  }

  private async getAutoFillDataLegacy(paymentId: string, stepKey: string): Promise<Record<string, any>> {
    const payment = await this.prisma.payment.findUnique({
      where: { id: paymentId },
      include: {
        contractorSelection: {
          include: {
            qdKhlcnt: true,
            steps: { where: { stepKey: 'hop_dong' } },
          },
        },
        steps: { orderBy: { stepOrder: 'asc' } },
      },
    });
    if (!payment) return {};

    const qdData = (payment.contractorSelection.qdKhlcnt.data as any) || {};
    const goiThauData = (payment.contractorSelection.data as any) || {};
    const hopDongData = (payment.contractorSelection.steps[0]?.data as any) || {};

    // Common fields from contract  
    const autoFill: Record<string, any> = {
      ChuDauTu: hopDongData.ChuDauTu ?? qdData.chuDauTu ?? '',
      TenDuAn: hopDongData.TenDuAn ?? qdData.tenDuAn ?? '',
      TenGoiThau: hopDongData.TenGoiThau ?? payment.contractorSelection.tenGoiThau ?? '',
      NhaThau: hopDongData.NhaThau ?? '',
      NhaThauTrienKhai: hopDongData.NhaThauTrienKhai ?? hopDongData.NhaThau ?? '',
      TenNhaThau: hopDongData.TenNhaThau ?? hopDongData.NhaThau ?? '',
      DiaDanh: hopDongData.DiaDanh ?? qdData.diaDanh ?? '',
      MaSoHopDong: hopDongData.MaSoHD ?? hopDongData.MaSoHopDong ?? payment.maSoHD ?? '',
      MaSoHD: hopDongData.MaSoHD ?? payment.maSoHD ?? '',
      ThoiGianKyHopDong: hopDongData.ThoiGianKyHD ?? hopDongData.ThoiGianKyHopDong ?? '',
      ThoiGianKyHD: hopDongData.ThoiGianKyHD ?? '',
      DaiDienChuDauTu: hopDongData.DaiDienChuDauTu ?? '',
      ChucVuDaiDienChuDauTu: hopDongData.ChucVuDaiDienChuDauTu ?? '',
      DiaChiChuDauTu: hopDongData.DiaChiChuDauTu ?? '',
      DienThoaiChuDauTu: hopDongData.SoDienThoaiChuDauTu ?? hopDongData.DienThoaiChuDauTu ?? '',
      MaSoThueChuDauTu: hopDongData.MaSoThueChuDauTu ?? '',
      MaSoNganHangChuDauTu: hopDongData.MaSoNganHangChuDauTu ?? '',
      ThongTinTaiKhoanChuDauTu: hopDongData.ThongTinTaiKhoanChuDauTu ?? '',
      DaiDienNhaThau: hopDongData.DaiDienNhaThau ?? '',
      ChucVuDaiDienNhaThau: hopDongData.ChucVuDaiDienNhaThau ?? '',
      DiaChiNhaThau: hopDongData.DiaChiNhaThau ?? '',
      DienThoaiNhaThau: hopDongData.SoDienThoaiNhaThau ?? hopDongData.DienThoaiNhaThau ?? '',
      MaSoThueNhaThau: hopDongData.MaSoThueNhaThau ?? '',
      ThongTinTaiKhoanNhaThau: hopDongData.ThongTinTaiKhoanNhaThau ?? '',
      GiaHDBangSo: hopDongData.GiaHDBangSo ?? '',
      GiaHDBangChu: hopDongData.GiaHDBangChu ?? '',
      DonGiaHDBangSo: hopDongData.DonGiaHDBangSo ?? '',
    };

    // Also spread all hopDong fields so any field the user entered in hop_dong step is available
    for (const [key, value] of Object.entries(hopDongData)) {
      if (!key.startsWith('_') && value && !autoFill[key]) {
        autoFill[key] = value;
      }
    }

    // Also pull data from previous completed payment steps
    for (const prevStep of payment.steps) {
      if (prevStep.stepKey === stepKey) break;
      if (prevStep.status === 'COMPLETED' && prevStep.data) {
        const prevData = prevStep.data as Record<string, any>;
        // Carry forward some common fields
        for (const key of Object.keys(prevData)) {
          if (!key.startsWith('_') && !autoFill[key] && prevData[key]) {
            autoFill[key] = prevData[key];
          }
        }
      }
    }

    return autoFill;
  }

  async getAutoFillForStep(stepId: string): Promise<Record<string, any>> {
    const step = await this.prisma.paymentStep.findUnique({
      where: { id: stepId },
      include: { payment: true },
    });
    if (!step) throw new NotFoundException('Không tìm thấy bước');
    return this.getAutoFillData(step.paymentId, step.stepKey);
  }

  private async writeLog(paymentId: string, action: string, message: string, userId: string, data?: any) {
    try {
      const payment = await this.prisma.payment.findUnique({
        where: { id: paymentId },
        select: { projectId: true }
      });
      if (payment?.projectId) {
        await this.prisma.projectLog.create({
          data: {
            projectId: payment.projectId,
            stepKey: 'thanh_toan',
            action,
            message,
            userId,
            data: data || {},
          }
        });
      }
    } catch (err) {
      console.error('Error writing Payment log:', err);
    }
  }
}
