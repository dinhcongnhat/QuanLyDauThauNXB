import { requiredEnv } from '../utils/required-env';
import {
  Injectable,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { MinioService } from '../minio/minio.service';
import { JwtService } from '@nestjs/jwt';
import {
  ProcurementMethod,
  NotificationType,
  Role,
} from '@prisma/client';
import { NotificationService } from '../notifications/notification.service';
import {
  generateContractorSelectionDocx,
  getContractorSelectionTemplateFields,
  isAttachmentOnlyStep,
} from './lcnt-docx-generator';
import { prepareWorkflowTemplateData } from '../utils/docx-template-renderer';
import { getOnlyOfficeAppUrl, getOnlyOfficeFileKey } from '../utils/onlyoffice-url';
import { randomUUID } from 'crypto';

// Steps requiring approval (they have DOCX templates)
const APPROVAL_REQUIRED_STEPS = new Set([
  'quyet_dinh_kqlcnt',
  'quyet_dinh_hsmt',
  'quyet_dinh_lcnt',
]);

// Auto-fill field mappings: when moving to `nextStep`, auto-fill from `fromStep`
const AUTO_FILL_MAPPINGS: Record<string, Array<{ fromStep: string; toStep: string; fields: string[] }>> = {
  CHI_DINH_THAU: [
    {
      fromStep: 'thu_moi_hoan_thien',
      toStep: 'bien_ban_hoan_thien',
      fields: ['DiaDanh', 'TenGoiThau', 'TenDuAn', 'ChuDauTu', 'NhaThau', 'LoaiHopDong',
        'GiaTriHopDongBangSo', 'GiaTriHopDongBangChu', 'DaiDienChuDauTu', 'DiaChiChuDauTu',
        'SoTaiKhoanCDT', 'TenVietTatChuDauTu', 'TenVietTatNhaThau',
        'DaiDienNhaThau', 'SoTaiKhoanNT', 'NganHangNT', 'MaNganHangNT',
        'NganHangCDT', 'MaNganHangCDT', 'MaSoThueCDT', 'ChucVu'],
    },
    {
      fromStep: 'bien_ban_hoan_thien',
      toStep: 'to_trinh_kqlcnt',
      fields: ['DiaDanh', 'TenGoiThau', 'TenDuAn', 'ChuDauTu', 'NhaThau', 'LoaiHopDong',
        'GiaTriHopDongBangSo', 'GiaTriHopDongBangChu', 'DaiDienChuDauTu',
        'MaSoThueNhaThau', 'DiaChiNhaThau', 'TenVietTatNhaThau'],
    },
    {
      fromStep: 'to_trinh_kqlcnt',
      toStep: 'quyet_dinh_kqlcnt',
      fields: ['DiaDanh', 'TenGoiThau', 'TenDuAn', 'ChuDauTu', 'NhaThau', 'LoaiHopDong',
        'GiaTriHopDongBangSo', 'DaiDienChuDauTu', 'DonViTrinh', 'TenVietTatDonViTrinh',
        'NguonVon', 'ThoiGianThucHienGoiThau', 'MaSoThueNhaThau',
        'ThoiGianThucHienHopDong', 'GiaTriDuToanDuocDuyet'],
    },
    {
      fromStep: 'quyet_dinh_kqlcnt',
      toStep: 'hop_dong',
      fields: ['DiaDanh', 'TenGoiThau', 'TenDuAn', 'ChuDauTu', 'NhaThau', 'LoaiHopDong',
        'GiaTriHopDongBangSo', 'GiaTriHopDongBangChu', 'DaiDienChuDauTu',
        'MaSoThueNhaThau', 'ThoiGianThucHienHD', 'ThoiGianThucHienGoiThau',
        'DonViTrinh', 'TenVietTatDonViTrinh'],
    },
  ],
  CHAO_HANG_CANH_TRANH: [
    {
      fromStep: 'to_trinh_hsmt',
      toStep: 'quyet_dinh_hsmt',
      fields: ['TenGoiThau', 'TenDuAn', 'ChuDauTu', 'TenChuDauTu', 'TenKeHoachLuaChonNhaThau',
        'DaiDienChuDauTu', 'TenCacVanBanPhapLyLienQuan', 'GiaGoiThauBangSo', 'GiaGoiThauBangChu',
        'TenQuyetDinhPheDuyetKeHoachLuaChonNhaThau', 'LoaiHopDong', 'ThoiGianThucHienGoiThau'],
    },
    {
      fromStep: 'quyet_dinh_hsmt',
      toStep: 'to_trinh_kqlcnt',
      fields: ['TenGoiThau', 'TenDuAn', 'ChuDauTu', 'TenChuDauTu', 'TenKeHoachLuaChonNhaThau',
        'GiaGoiThauBangSo', 'NguonVon', 'DaiDienChuDauTu', 'ChucVuDaiDienChuDauTu',
        'TenQuyetDinhPheDuyetKeHoachLuaChonNhaThau', 'TenCacVanBanPhapLyLienQuan',
        'LoaiHopDong', 'ThoiGianThucHienGoiThau',
        'HinhThucPhuongThucLuaChonNhaThau', 'TuyChonMuaThem',
        'ThoiGianToChucLuaChonNhaThau', 'ThoiGianBatDauToChucLuaChonNhaThau',
        'TenQuyetDinhPheDuyetHSMT'],
    },
    {
      fromStep: 'to_trinh_kqlcnt',
      toStep: 'quyet_dinh_lcnt',
      fields: ['TenGoiThau', 'TenDuAn', 'ChuDauTu', 'TenNhaThauTrungThau', 'MaSoThueNhaThau',
        'GiaDuThau', 'GiaTrungThau', 'LoaiHopDong', 'TenKeHoachLuaChonNhaThau',
        'DaiDienChuDauTu', 'GiaGoiThauBangSo', 'GiaGoiThauBangChu',
        'ThoiGianThucHienGoiThau', 'ThoiGianThucHienHD',
        'TenQuyetDinhPheDuyetKeHoachLuaChonNhaThau', 'TenCacVanBanPhapLyLienQuan',
        'HinhThucLuaChonNhaThau', 'NguonVon'],
    },
    {
      fromStep: 'quyet_dinh_lcnt',
      toStep: 'hop_dong',
      fields: ['TenGoiThau', 'TenDuAn', 'ChuDauTu', 'NhaThau', 'TenKeHoachLuaChonNhaThau',
        'GiaHDBangSo', 'GiaHDBangChu', 'LoaiHopDong', 'DaiDienChuDauTu',
        'ChucVuDaiDienChuDauTu', 'MaSoThueNhaThau', 'ThoiGianThucHienHD',
        'TenQuyetDinhPheDuyetKeHoachLuaChonNhaThau', 'GiaTrungThau',
        'TenNhaThauTrungThau', 'GiaGoiThauBangSo'],
    },
  ],
  DAU_THAU_RONG_RAI: [
    {
      fromStep: 'to_trinh_hsmt',
      toStep: 'quyet_dinh_hsmt',
      fields: ['TenGoiThau', 'TenDuAn', 'ChuDauTu', 'TenChuDauTu', 'TenKeHoachLuaChonNhaThau',
        'DaiDienChuDauTu', 'TenCacVanBanPhapLyLienQuan', 'GiaGoiThauBangSo', 'GiaGoiThauBangChu',
        'TenQuyetDinhPheDuyetKeHoachLuaChonNhaThau', 'LoaiHopDong', 'ThoiGianThucHienGoiThau'],
    },
    {
      fromStep: 'quyet_dinh_hsmt',
      toStep: 'to_trinh_kqlcnt',
      fields: ['TenGoiThau', 'TenDuAn', 'ChuDauTu', 'TenChuDauTu', 'TenKeHoachLuaChonNhaThau',
        'GiaGoiThauBangSo', 'NguonVon', 'DaiDienChuDauTu', 'ChucVuDaiDienChuDauTu',
        'TenQuyetDinhPheDuyetKeHoachLuaChonNhaThau', 'TenCacVanBanPhapLyLienQuan',
        'LoaiHopDong', 'ThoiGianThucHienGoiThau',
        'HinhThucPhuongThucLuaChonNhaThau', 'TuyChonMuaThem',
        'ThoiGianToChucLuaChonNhaThau', 'ThoiGianBatDauToChucLuaChonNhaThau',
        'TenQuyetDinhPheDuyetHSMT'],
    },
    {
      fromStep: 'to_trinh_kqlcnt',
      toStep: 'quyet_dinh_lcnt',
      fields: ['TenGoiThau', 'TenDuAn', 'ChuDauTu', 'TenNhaThauTrungThau', 'MaSoThueNhaThau',
        'GiaDuThau', 'GiaTrungThau', 'LoaiHopDong', 'TenKeHoachLuaChonNhaThau',
        'DaiDienChuDauTu', 'GiaGoiThauBangSo', 'GiaGoiThauBangChu',
        'ThoiGianThucHienGoiThau', 'ThoiGianThucHienHD',
        'TenQuyetDinhPheDuyetKeHoachLuaChonNhaThau', 'TenCacVanBanPhapLyLienQuan',
        'HinhThucLuaChonNhaThau', 'NguonVon'],
    },
    {
      fromStep: 'quyet_dinh_lcnt',
      toStep: 'hop_dong',
      fields: ['TenGoiThau', 'TenDuAn', 'ChuDauTu', 'NhaThau', 'TenKeHoachLuaChonNhaThau',
        'GiaHDBangSo', 'GiaHDBangChu', 'LoaiHopDong', 'DaiDienChuDauTu',
        'ChucVuDaiDienChuDauTu', 'MaSoThueNhaThau', 'ThoiGianThucHienHD',
        'TenQuyetDinhPheDuyetKeHoachLuaChonNhaThau', 'GiaTrungThau',
        'TenNhaThauTrungThau', 'GiaGoiThauBangSo'],
    },
  ],
};

// Step definitions for each procurement method
const CHI_DINH_THAU_STEPS = [
  { stepKey: 'cong_van_tham_gia', stepOrder: 1, title: 'Công văn xin tham gia của nhà thầu (Đính kèm)', requiresApproval: false },
  { stepKey: 'thu_moi_hoan_thien', stepOrder: 2, title: 'Thư mời tham gia thương thảo hợp đồng', requiresApproval: false },
  { stepKey: 'bien_ban_hoan_thien', stepOrder: 3, title: 'Biên bản thương thảo hợp đồng', requiresApproval: false },
  { stepKey: 'to_trinh_kqlcnt', stepOrder: 4, title: 'Tờ trình phê duyệt kết quả lựa chọn nhà thầu', requiresApproval: false },
  { stepKey: 'quyet_dinh_kqlcnt', stepOrder: 5, title: 'Quyết định phê duyệt kết quả lựa chọn nhà thầu', requiresApproval: true },
  { stepKey: 'hop_dong', stepOrder: 6, title: 'Hợp đồng', requiresApproval: false },
];

const CHAO_HANG_CANH_TRANH_STEPS = [
  { stepKey: 'thong_tin_to_chuyen_gia', stepOrder: 1, title: 'Thông tin tổ chuyên gia và tổ thẩm định (Đính kèm)', requiresApproval: false },
  { stepKey: 'san_pham_hsmt', stepOrder: 2, title: 'Sản phẩm hồ sơ mời thầu (Đính kèm)', requiresApproval: false },
  { stepKey: 'to_trinh_hsmt', stepOrder: 3, title: 'Tờ trình phê duyệt HSMT', requiresApproval: false },
  { stepKey: 'bao_cao_tham_dinh_hsmt', stepOrder: 4, title: 'Báo cáo thẩm định HSMT (Đính kèm)', requiresApproval: false },
  { stepKey: 'quyet_dinh_hsmt', stepOrder: 5, title: 'Quyết định phê duyệt hồ sơ mời thầu', requiresApproval: true },
  { stepKey: 'dang_tai_hsmt', stepOrder: 6, title: 'Đăng tải HSMT lên mạng đấu thầu quốc gia (Đính kèm)', requiresApproval: false },
  { stepKey: 'bao_cao_danh_gia_hsdt', stepOrder: 7, title: 'Báo cáo đánh giá HSDT (Đính kèm)', requiresApproval: false },
  { stepKey: 'bien_ban_doi_chieu', stepOrder: 8, title: 'Biên bản đối chiếu tài liệu (Đính kèm)', requiresApproval: false },
  { stepKey: 'to_trinh_kqlcnt', stepOrder: 9, title: 'Tờ trình phê duyệt KQLCNT', requiresApproval: false },
  { stepKey: 'bao_cao_tham_dinh_kqlcnt', stepOrder: 10, title: 'Báo cáo thẩm định kết quả lựa chọn nhà thầu (Đính kèm)', requiresApproval: false },
  { stepKey: 'quyet_dinh_lcnt', stepOrder: 11, title: 'Quyết định lựa chọn nhà thầu', requiresApproval: true },
  { stepKey: 'dang_tai_lcnt', stepOrder: 12, title: 'Đăng tải thông tin lựa chọn nhà thầu lên mạng đấu thầu (Đính kèm)', requiresApproval: false },
  { stepKey: 'hop_dong', stepOrder: 13, title: 'Hợp đồng', requiresApproval: false },
];

const DAU_THAU_RONG_RAI_STEPS = [
  { stepKey: 'thong_tin_to_chuyen_gia', stepOrder: 1, title: 'Thông tin tổ chuyên gia và tổ thẩm định (Đính kèm)', requiresApproval: false },
  { stepKey: 'san_pham_hsmt', stepOrder: 2, title: 'Sản phẩm hồ sơ mời thầu (Đính kèm)', requiresApproval: false },
  { stepKey: 'to_trinh_hsmt', stepOrder: 3, title: 'Tờ trình phê duyệt HSMT', requiresApproval: false },
  { stepKey: 'bao_cao_tham_dinh_hsmt', stepOrder: 4, title: 'Báo cáo thẩm định HSMT (Đính kèm)', requiresApproval: false },
  { stepKey: 'quyet_dinh_hsmt', stepOrder: 5, title: 'Quyết định phê duyệt hồ sơ mời thầu', requiresApproval: true },
  { stepKey: 'dang_tai_hsmt', stepOrder: 6, title: 'Đăng tải HSMT lên mạng đấu thầu quốc gia (Đính kèm)', requiresApproval: false },
  { stepKey: 'bao_cao_danh_gia_hsdt', stepOrder: 7, title: 'Báo cáo đánh giá HSDT (Đính kèm)', requiresApproval: false },
  { stepKey: 'bien_ban_doi_chieu', stepOrder: 8, title: 'Biên bản đối chiếu tài liệu (Đính kèm)', requiresApproval: false },
  { stepKey: 'to_trinh_kqlcnt', stepOrder: 9, title: 'Tờ trình phê duyệt KQLCNT', requiresApproval: false },
  { stepKey: 'bao_cao_tham_dinh_kqlcnt', stepOrder: 10, title: 'Báo cáo thẩm định kết quả lựa chọn nhà thầu (Đính kèm)', requiresApproval: false },
  { stepKey: 'quyet_dinh_lcnt', stepOrder: 11, title: 'Quyết định lựa chọn nhà thầu', requiresApproval: true },
  { stepKey: 'dang_tai_lcnt', stepOrder: 12, title: 'Đăng tải thông tin lựa chọn nhà thầu lên mạng đấu thầu (Đính kèm)', requiresApproval: false },
  { stepKey: 'hop_dong', stepOrder: 13, title: 'Hợp đồng', requiresApproval: false },
];

function getSteps(method: ProcurementMethod) {
  switch (method) {
    case ProcurementMethod.CHI_DINH_THAU: return CHI_DINH_THAU_STEPS;
    case ProcurementMethod.CHAO_HANG_CANH_TRANH: return CHAO_HANG_CANH_TRANH_STEPS;
    case ProcurementMethod.DAU_THAU_RONG_RAI: return DAU_THAU_RONG_RAI_STEPS;
  }
}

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

function getAttachmentPath(attachment: any): string {
  if (typeof attachment === 'string') return attachment;
  return typeof attachment?.path === 'string' ? attachment.path : '';
}

function filterStepAttachments(
  value: unknown,
  selectionId: string,
  stepKey: string,
): any[] {
  const selectionPrefix = `lcnt/${selectionId}/`;
  const stepPrefix = `${selectionPrefix}${stepKey}/`;
  return asAttachmentArray(value).filter((attachment) => {
    const path = getAttachmentPath(attachment);
    return Boolean(path) && (
      !path.startsWith(selectionPrefix)
      || path.startsWith(stepPrefix)
    );
  });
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

export function buildWorkflowPayload(
  selection: {
    data: unknown;
    tenGoiThau: string;
    soHopDong?: string | null;
    ngayKyHopDong?: Date | null;
  },
  qdDataValue: unknown,
  stepDataSources: unknown[],
): Record<string, any> {
  const qdData = asRecord(qdDataValue);
  const packageData = asRecord(selection.data);
  const merged = Object.assign(
    {},
    qdData,
    packageData,
    ...stepDataSources.map(asRecord),
  ) as Record<string, any>;
  // Files belong to exactly one workflow step. They must never participate in
  // auto-fill/DOCX payload inheritance for following steps.
  delete merged._attachments;
  delete merged.attachmentPath;

  const legalBasis = firstMeaningful(
    merged.CanCu,
    merged.canCu,
    merged.canCuPhapLy,
    merged.CanCuVanBanPhapLy,
    merged.TenCacVanBanPhapLyLienQuan,
  );
  const contractNumber = firstMeaningful(
    merged.SoHopDong,
    merged.MaSoHD,
    merged.MaSoHopDong,
    selection.soHopDong,
  );
  const contractDate = formatTemplateDate(firstMeaningful(
    merged.NgayBanHanhHopDong,
    merged.NgayBanHanhHopdong,
    merged.ThoiGianKyHD,
    merged.ThoiGianKyHopDong,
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
    merged.giaDuToanGoiThau,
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
    TenChuDauTu: firstMeaningful(merged.TenChuDauTu, merged.ChuDauTu, merged.chuDauTu),
    CanCu: legalBasis,
    canCu: legalBasis,
    TenNhaThau: contractorName,
    NhaThau: contractorName,
    MSTNhaThau: firstMeaningful(
      merged.MSTNhaThau,
      merged.MaSoThueNhaThau,
      merged.maSoThueNhaThau,
    ),
    GiaGoiThau: contractValue,
    GiaGoiThauBangChu: firstMeaningful(
      merged.GiaGoiThauBangChu,
      merged.GiaTriHopDongBangChu,
      merged.GiaHDBangChu,
    ),
    GiaDuToanGoiThau: firstMeaningful(
      merged.GiaDuToanGoiThau,
      merged.giaDuToanGoiThau,
      merged.GiaGoiThauBangSo,
      merged.giaGoiThau,
    ),
    SoHopDong: contractNumber,
    MaSoHD: contractNumber,
    NgayBanHanhHopDong: contractDate,
    NgayBanHanhHopdong: contractDate,
    ThoiGianLuaChonNhaThauGoiThau: firstMeaningful(
      merged.ThoiGianLuaChonNhaThauGoiThau,
      merged.ThoiGianLuaChonNhaThau,
      merged.ThoiGianToChucLuaChonNhaThau,
      merged.thoiGianToChuc,
    ),
  });
}

function parseContractDate(value: any): Date | undefined {
  if (!value) return undefined;
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value;

  const text = String(value).trim();
  const vietnameseDate = text.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (vietnameseDate) {
    const date = new Date(Date.UTC(
      Number(vietnameseDate[3]),
      Number(vietnameseDate[2]) - 1,
      Number(vietnameseDate[1]),
    ));
    return Number.isNaN(date.getTime()) ? undefined : date;
  }

  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

function getContractIdentity(dataValue: unknown): {
  soHopDong?: string;
  ngayKyHopDong?: Date;
} {
  const data = asRecord(dataValue);
  const rawNumber = firstMeaningful(data.SoHopDong, data.MaSoHD, data.MaSoHopDong, data.soHopDong);
  const rawDate = firstMeaningful(
    data.NgayBanHanhHopDong,
    data.NgayBanHanhHopdong,
    data.NgayKy,
    data.NgayKyHopDong,
    data.NgayBanHanh,
    data.ThoiGianKyHD,
    data.ThoiGianKyHĐ,
    data.ThoiGianKyHopDong,
  );
  return {
    soHopDong: rawNumber === undefined ? undefined : String(rawNumber).trim(),
    ngayKyHopDong: parseContractDate(rawDate),
  };
}

/**
 * Merge step form data + gói thầu snapshot + QĐ KHLCNT for DOCX placeholders.
 * Templates use PascalCase keys (ChuDauTu, TenDuAn, …) while JSON stores camelCase.
 */
function buildLcntDocxPayload(
  stepData: Record<string, any>,
  pkg: Record<string, any>,
  q: Record<string, any>,
  tenGoiThauColumn: string,
): Record<string, any> {
  const s = stepData || {};
  const p = pkg || {};
  const base = { ...q, ...p, ...s };
  const canCu = Array.isArray(q.canCuPhapLy) ? q.canCuPhapLy.filter(Boolean).join('; ') : '';
  const giaPkg = p.giaGoiThau;

  return {
    ...base,
    // Core fields
    TenGoiThau: s.TenGoiThau ?? p.TenGoiThau ?? p.tenGoiThau ?? tenGoiThauColumn ?? '',
    TenDuAn: s.TenDuAn ?? p.TenDuAn ?? p.tenDuAn ?? q.tenDuAn ?? '',
    ChuDauTu: s.ChuDauTu ?? p.ChuDauTu ?? p.chuDauTu ?? q.chuDauTu ?? '',
    DiaDanh: s.DiaDanh ?? p.DiaDanh ?? p.diaDanh ?? q.diaDanh ?? '',
    DonViMoi: s.DonViMoi ?? p.DonViMoi ?? p.donViMoi ?? q.donViTrinh ?? '',
    DonViTrinh: s.DonViTrinh ?? p.DonViTrinh ?? p.donViTrinh ?? q.donViTrinh ?? '',
    TenChuDauTu: s.TenChuDauTu ?? p.TenChuDauTu ?? p.tenChuDauTu ?? q.chuDauTu ?? '',
    NguonVon: s.NguonVon ?? p.NguonVon ?? p.nguonVon ?? '',
    LoaiHopDong: s.LoaiHopDong ?? p.LoaiHopDong ?? p.loaiHopDong ?? '',
    TenKeHoachLuaChonNhaThau:
      s.TenKeHoachLuaChonNhaThau ?? p.TenKeHoachLuaChonNhaThau ?? p.tenKeHoachLuaChonNhaThau ?? q.tenDuAn ?? '',
    GiaGoiThauBangSo:
      s.GiaGoiThauBangSo ?? p.GiaGoiThauBangSo ?? (giaPkg != null && giaPkg !== '' ? String(giaPkg) : ''),
    GiaTriHopDongBangSo:
      s.GiaTriHopDongBangSo ??
      p.GiaTriHopDongBangSo ??
      (giaPkg != null && giaPkg !== '' ? String(giaPkg) : ''),
    CanCuVanBanPhapLy: s.CanCuVanBanPhapLy ?? (canCu || undefined),
    // CHCT / DTRR HSMT fields
    MaSoToTrinhPheDuyetHSMT: s.MaSoToTrinhPheDuyetHSMT ?? p.MaSoToTrinhPheDuyetHSMT ?? '',
    tendonvicuatochuyengia: s.tendonvicuatochuyengia ?? p.tendonvicuatochuyengia ?? '',
    HinhThucLuaChonNhaThau: s.HinhThucLuaChonNhaThau ?? p.HinhThucLuaChonNhaThau ?? p.hinhThucLuaChon ?? '',
    HinhThucPhuongThucLuaChonNhaThau: s.HinhThucPhuongThucLuaChonNhaThau ?? p.HinhThucPhuongThucLuaChonNhaThau ?? '',
    TuyChonMuaThem: s.TuyChonMuaThem ?? p.TuyChonMuaThem ?? '',
    'ChuDauTu/DonViTuVanDauThau': s['ChuDauTu/DonViTuVanDauThau'] ?? p['ChuDauTu/DonViTuVanDauThau'] ?? s.ChuDauTu ?? p.chuDauTu ?? '',
    MaSoQuyetDinhLapHSMT: s.MaSoQuyetDinhLapHSMT ?? p.MaSoQuyetDinhLapHSMT ?? '',
    TenDonViTuVanDauThau: s.TenDonViTuVanDauThau ?? p.TenDonViTuVanDauThau ?? '',
    ThoiGianToChucLuaChonNhaThau: s.ThoiGianToChucLuaChonNhaThau ?? p.ThoiGianToChucLuaChonNhaThau ?? '',
    TenCacVanBanPhapLyLienQuan: s.TenCacVanBanPhapLyLienQuan ?? p.TenCacVanBanPhapLyLienQuan ?? (canCu || ''),
    // Thành viên TCG (expert committee) — array for row cloning
    thanhVienTCG: s.thanhVienTCG ?? [],
    // KQLCNT fields
    TenQuyetDinhPheDuyetHSMT: s.TenQuyetDinhPheDuyetHSMT ?? p.TenQuyetDinhPheDuyetHSMT ?? '',
    MaSoBCDG: s.MaSoBCDG ?? p.MaSoBCDG ?? '',
    ThoiGianRaBCDG: s.ThoiGianRaBCDG ?? p.ThoiGianRaBCDG ?? '',
    DonViLapBCDG: s.DonViLapBCDG ?? p.DonViLapBCDG ?? '',
    MaSoBBDCTL: s.MaSoBBDCTL ?? p.MaSoBBDCTL ?? '',
    ThoiGianRaBBDCTL: s.ThoiGianRaBBDCTL ?? p.ThoiGianRaBBDCTL ?? '',
    // Bidder comparison data for table rows
    danhSachNhaThauDoiChieu: s.danhSachNhaThauDoiChieu ?? [],
    NoiDungKhac: s.NoiDungKhac ?? p.NoiDungKhac ?? '',
    PhanLoNhaThauThamDu: s.PhanLoNhaThauThamDu ?? p.PhanLoNhaThauThamDu ?? '',
    LydoKhongTrungThau: s.LydoKhongTrungThau ?? p.LydoKhongTrungThau ?? '',
    // Thông tin nhà thầu trúng thầu / không trúng
    TenNhaThauTrungThau: s.TenNhaThauTrungThau ?? p.TenNhaThauTrungThau ?? '',
    NhaThau: s.NhaThau ?? p.NhaThau ?? '',
    MaSoThueNhaThau: s.MaSoThueNhaThau ?? p.MaSoThueNhaThau ?? '',
    GiaDuThau: s.GiaDuThau ?? p.GiaDuThau ?? '',
    GiaDuThauSauHieuChinh: s.GiaDuThauSauHieuChinh ?? p.GiaDuThauSauHieuChinh ?? '',
    DiemKyThuat: s.DiemKyThuat ?? p.DiemKyThuat ?? '',
    GiaDanhGia: s.GiaDanhGia ?? p.GiaDanhGia ?? '',
    GiaTrungThau: s.GiaTrungThau ?? p.GiaTrungThau ?? '',
    ThoiGianThucHienGoiThau: s.ThoiGianThucHienGoiThau ?? p.ThoiGianThucHienGoiThau ?? '',
    ThoiGianThucHienHD: s.ThoiGianThucHienHD ?? p.ThoiGianThucHienHD ?? '',
    // QĐ LCNT / Hợp đồng fields
    SoTBMT: s.SoTBMT ?? p.SoTBMT ?? '',
    SoGoiThau: s.SoGoiThau ?? p.SoGoiThau ?? '',
    VietTatNoiLuuVanBan: s.VietTatNoiLuuVanBan ?? p.VietTatNoiLuuVanBan ?? '',
    GhiChu: s.GhiChu ?? p.GhiChu ?? '',
    // Tờ trình KQLCNT new fields
    SoToTrinh: s.SoToTrinh ?? p.SoToTrinh ?? '',
    NhaThauDuocDoiChieu: s.NhaThauDuocDoiChieu ?? p.NhaThauDuocDoiChieu ?? '',
    TomTatNoiDungHSMT: s.TomTatNoiDungHSMT ?? s.TomTatThongTinHSMT ?? p.TomTatNoiDungHSMT ?? '',
    GiaGoiThauBangChu: s.GiaGoiThauBangChu ?? p.GiaGoiThauBangChu ?? '',
    // Hợp đồng - bank account fields
    SoTaiKhoanChuDauTu: s.SoTaiKhoanChuDauTu ?? p.SoTaiKhoanChuDauTu ?? '',
    NganHangChuDauTu: s.NganHangChuDauTu ?? p.NganHangChuDauTu ?? '',
    MaSoNganHangChuDauTu: s.MaSoNganHangChuDauTu ?? p.MaSoNganHangChuDauTu ?? '',
    SoTaiKhoanNhaThau: s.SoTaiKhoanNhaThau ?? p.SoTaiKhoanNhaThau ?? '',
    NganHangNhaThau: s.NganHangNhaThau ?? p.NganHangNhaThau ?? '',
    MaSoNganHangNhaThau: s.MaSoNganHangNhaThau ?? p.MaSoNganHangNhaThau ?? '',
    // Hợp đồng - bảo đảm thực hiện HĐ
    GiaTriBaoDamThucHienHD: s.GiaTriBaoDamThucHienHD ?? '',
    ThoiHanNopBaoDam: s.ThoiHanNopBaoDam ?? '',
    TyLePhanTramBaoDam: s.TyLePhanTramBaoDam ?? '',
    SoTienBaoDamBangSo: s.SoTienBaoDamBangSo ?? '',
    SoTienBaoDamBangChu: s.SoTienBaoDamBangChu ?? '',
    ThoiHanHoanTraBaoDam: s.ThoiHanHoanTraBaoDam ?? '',
    DanhSachNhaThauPhu: s.DanhSachNhaThauPhu ?? '',
    ThoiHanDeTrinhToaAn: s.ThoiHanDeTrinhToaAn ?? '',
    DanhSachChungTuCungCap: s.DanhSachChungTuCungCap ?? '',
    // Hợp đồng - giá trị & thanh toán
    TongGiaTriHopDongBangSo: s.TongGiaTriHopDongBangSo ?? '',
    TongGiaTriHopDongBangChu: s.TongGiaTriHopDongBangChu ?? '',
    TamUng: s.TamUng ?? '',
    ThanhToan: s.ThanhToan ?? '',
    TyLeThanhToan: s.TyLeThanhToan ?? '',
    SoTienThanhToanBangSo: s.SoTienThanhToanBangSo ?? '',
    SoTienThanhToanBangChu: s.SoTienThanhToanBangChu ?? '',
    HoSoThanhToan: s.HoSoThanhToan ?? '',
    ThoiHanThanhToan: s.ThoiHanThanhToan ?? '',
    // Hợp đồng - bảo hành & kiểm tra
    BaoHanh: s.BaoHanh ?? '',
    DongGoiHangHoa: s.DongGoiHangHoa ?? '',
    CacDichVuBaoGom: s.CacDichVuBaoGom ?? '',
    KiemTraThuNghiemHangHoa: s.KiemTraThuNghiemHangHoa ?? '',
    DiaDiemKiemTraThuNghiem: s.DiaDiemKiemTraThuNghiem ?? '',
    // Hợp đồng - phạt vi phạm & bồi thường
    SoTienPhatViPhamHD: s.SoTienPhatViPhamHD ?? '',
    TyLePhatMoiTuan: s.TyLePhatMoiTuan ?? '',
    MucPhatToiDa: s.MucPhatToiDa ?? '',
    BoiThuongThietHai: s.BoiThuongThietHai ?? '',
    ThoiHanBaoHanh: s.ThoiHanBaoHanh ?? '',
    DiaDiemBaoHanh: s.DiaDiemBaoHanh ?? '',
    ThoiHanSuaChuaKhacPhuc: s.ThoiHanSuaChuaKhacPhuc ?? '',
    ThoiHanCuThe: s.ThoiHanCuThe ?? '',
    TyLeThanhToanTietKiem: s.TyLeThanhToanTietKiem ?? '',
  };
}

function getRequiredApproverRole(stepKey: string): string {
  // NOTE: Role-based restrictions removed - now uses canApprove flag
  // All steps require approval from anyone with canApprove=true or ADMIN
  return 'CAN_APPROVE';
}

@Injectable()
export class ContractorSelectionService {
  constructor(
    private prisma: PrismaService,
    private minio: MinioService,
    private jwtService: JwtService,
    private notificationService: NotificationService,
  ) { }

  async assertProjectAccess(
    userId: string,
    projectId?: string | null,
    options?: { allowApproverForSelectionId?: string; allowApproverForStepId?: string },
  ): Promise<void> {
    if (!projectId) {
      throw new BadRequestException(
        'Không xác định được dự án của quy trình LCNT',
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
      select: { createdBy: true },
    });
    if (project?.createdBy === userId) return;

    const membership = await this.prisma.projectMember.findUnique({
      where: {
        projectId_userId: {
          projectId,
          userId,
        },
      },
      select: { userId: true },
    });
    if (membership) return;

    if (options?.allowApproverForStepId) {
      const assignedApproval = await this.prisma.approvalRequest.findFirst({
        where: {
          procurementStepId: options.allowApproverForStepId,
          approverId: userId,
        },
        select: { id: true },
      });
      if (assignedApproval) return;
    }

    if (options?.allowApproverForSelectionId) {
      const assignedApproval = await this.prisma.approvalRequest.findFirst({
        where: {
          approverId: userId,
          procurementStep: { contractorSelectionId: options.allowApproverForSelectionId },
        },
        select: { id: true },
      });
      if (assignedApproval) return;
    }

    throw new ForbiddenException(
      'Bạn không phải thành viên của dự án này',
    );
  }

  private async isAdmin(userId: string): Promise<boolean> {
    const actor = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { role: true },
    });
    return actor?.role === Role.ADMIN;
  }

  // ====================== AUTO FILL LOGIC ======================

  /**
   * Auto-fill follows the persisted workflow order, not a hard-coded pair of
   * steps: QĐ KHLCNT -> package snapshot -> every previous COMPLETED step.
   */
  async getAutoFillData(
    selectionId: string,
    nextStepKey: string,
    _procurementMethod: ProcurementMethod,
  ): Promise<Record<string, any>> {
    const selection = await this.prisma.contractorSelection.findUnique({
      where: { id: selectionId },
      include: {
        qdKhlcnt: { select: { data: true } },
        steps: { orderBy: { stepOrder: 'asc' } },
      },
    });
    if (!selection) throw new NotFoundException('Không tìm thấy quy trình LCNT');

    const targetStep = selection.steps.find((item) => item.stepKey === nextStepKey);
    if (!targetStep) throw new NotFoundException('Không tìm thấy bước trong quy trình LCNT');

    const previousCompletedData = selection.steps
      .filter(
        (item) =>
          item.stepOrder < targetStep.stepOrder
          && item.status === 'COMPLETED'
          && item.data,
      )
      .map((item) => item.data);

    return buildWorkflowPayload(
      selection,
      selection.qdKhlcnt?.data,
      previousCompletedData,
    );
  }

  /**
   * Kept temporarily for reading the mapping history while older records are
   * being migrated. Runtime auto-fill uses the ordered implementation above.
   */
  private async getAutoFillDataLegacy(selectionId: string, nextStepKey: string, procurementMethod: ProcurementMethod): Promise<Record<string, any>> {
    const mappings = AUTO_FILL_MAPPINGS[procurementMethod] || [];
    const autoFill: Record<string, any> = {};

    // First, pull data from parent QD_KHLCNT and goiThau for matching fields in the first step
    const selection = await this.prisma.contractorSelection.findUnique({
      where: { id: selectionId },
      include: { qdKhlcnt: { select: { data: true } } },
    });
    if (selection) {
      const goiThauData = (selection.data as any) || {};
      const qdData = (selection.qdKhlcnt?.data as any) || {};

      // Map KHLCNT fields → LCNT field names
      const khlcntMapping: Record<string, any> = {
        DiaDanh: qdData.diaDanh || goiThauData.diaDanh || '',
        TenDuAn: qdData.tenDuAn || '',
        TenGoiThau: goiThauData.tenGoiThau || selection.tenGoiThau || '',
        ChuDauTu: qdData.chuDauTu || goiThauData.tenChuDauTu || '',
        TenChuDauTu: qdData.chuDauTu || goiThauData.tenChuDauTu || '',
        NguonVon: goiThauData.nguonVon || qdData.nguonVon || '',
        LoaiHopDong: goiThauData.loaiHopDong || '',
        ThoiGianThucHienGoiThau: goiThauData.thoiGianThucHien || '',
        ThoiGianToChucLuaChonNhaThau: goiThauData.thoiGianToChuc || '',
        ThoiGianBatDauToChucLuaChonNhaThau: goiThauData.thoiGianBatDau || '',
        HinhThucPhuongThucLuaChonNhaThau: goiThauData.hinhThucLuaChon || '',
        HinhThucLuaChonNhaThau: goiThauData.hinhThucLuaChon || '',
        TuyChonMuaThem: goiThauData.tuyChonMuaThem || '',
        GiaGoiThauBangSo: goiThauData.giaGoiThau ? String(goiThauData.giaGoiThau) : '',
        DonViTrinh: qdData.donViTrinh || '',
        TenKeHoachLuaChonNhaThau: qdData.tenDuAn ? `KH LCNT - ${qdData.tenDuAn}` : '',
        TenQuyetDinhPheDuyetKeHoachLuaChonNhaThau: qdData.soQuyetDinh ? `QĐ số ${qdData.soQuyetDinh}` : '',
        CanCuVanBanPhapLy: (qdData.canCuPhapLy || []).join('; '),
        TenCacVanBanPhapLyLienQuan: (qdData.canCuPhapLy || []).join('; '),
      };

      for (const [key, value] of Object.entries(khlcntMapping)) {
        if (value) autoFill[key] = value;
      }
    }

    // Then, overlay with data from previous completed LCNT steps (higher priority)
    for (const mapping of mappings) {
      if (mapping.toStep === nextStepKey) {
        const prevStep = mapping.fromStep;
        const step = await this.prisma.procurementStep.findFirst({
          where: { contractorSelectionId: selectionId, stepKey: prevStep },
        });
        if (step && step.data) {
          const data = step.data as Record<string, any>;
          for (const field of mapping.fields) {
            if (data[field]) {
              autoFill[field] = data[field];
            }
          }
        }
      }
    }

    // Custom cross-key mappings for hop_dong and others
    if (nextStepKey === 'hop_dong') {
      // Find quyet_dinh_lcnt or quyet_dinh_kqlcnt
      const qdLcntStep = await this.prisma.procurementStep.findFirst({
        where: {
          contractorSelectionId: selectionId,
          stepKey: { in: ['quyet_dinh_lcnt', 'quyet_dinh_kqlcnt'] },
        },
      });
      if (qdLcntStep && qdLcntStep.data) {
        const d = qdLcntStep.data as Record<string, any>;
        if (d.GiaTrungThau && !autoFill.GiaHDBangSo) {
          autoFill.GiaHDBangSo = d.GiaTrungThau;
        }
        if (d.GiaTrungThau && !autoFill.TongGiaTriHopDongBangSo) {
          autoFill.TongGiaTriHopDongBangSo = d.GiaTrungThau;
        }
        if (d.TenNhaThauTrungThau && !autoFill.NhaThau) {
          autoFill.NhaThau = d.TenNhaThauTrungThau;
        }
        if (d.NhaThauTrungThau && !autoFill.NhaThau) {
          autoFill.NhaThau = d.NhaThauTrungThau;
        }
        if (d.MaSoThueNhaThau && !autoFill.MaSoThueNhaThau) {
          autoFill.MaSoThueNhaThau = d.MaSoThueNhaThau;
        }
        if (d.ThoiGianThucHienHD && !autoFill.ThoiGianThucHienHD) {
          autoFill.ThoiGianThucHienHD = d.ThoiGianThucHienHD;
        }
      }

      // Find quyet_dinh_hsmt
      const qdHsmtStep = await this.prisma.procurementStep.findFirst({
        where: { contractorSelectionId: selectionId, stepKey: 'quyet_dinh_hsmt' },
      });
      if (qdHsmtStep && qdHsmtStep.data) {
        const d = qdHsmtStep.data as Record<string, any>;
        if (d.DaiDienChuDauTu && !autoFill.DaiDienChuDauTu) {
          autoFill.DaiDienChuDauTu = d.DaiDienChuDauTu;
        }
        if (d.ChucVuDaiDienChuDauTu && !autoFill.ChucVuDaiDienChuDauTu) {
          autoFill.ChucVuDaiDienChuDauTu = d.ChucVuDaiDienChuDauTu;
        }
      }

      // Find to_trinh_hsmt
      const toTrinhHsmtStep = await this.prisma.procurementStep.findFirst({
        where: { contractorSelectionId: selectionId, stepKey: 'to_trinh_hsmt' },
      });
      if (toTrinhHsmtStep && toTrinhHsmtStep.data) {
        const d = toTrinhHsmtStep.data as Record<string, any>;
        if (d.MaSoHD && !autoFill.MaSoHD) {
          autoFill.MaSoHD = d.MaSoHD;
        }
        if (d.ThoiGianKyHĐ && !autoFill.ThoiGianKyHĐ) {
          autoFill.ThoiGianKyHĐ = d.ThoiGianKyHĐ;
        }
        if (d.NamKyHD && !autoFill.NamKyHD) {
          autoFill.NamKyHD = d.NamKyHD;
        }
      }
    }

    return autoFill;
  }

  /** Get auto-fill data for a specific step by stepId */
  async getAutoFillDataForStep(stepId: string, userId?: string): Promise<Record<string, any>> {
    const step = await this.prisma.procurementStep.findUnique({
      where: { id: stepId },
      include: { contractorSelection: true },
    });
    if (!step) throw new NotFoundException('Không tìm thấy bước');
    if (userId) {
      await this.assertProjectAccess(userId, step.contractorSelection.projectId, {
        allowApproverForStepId: step.id,
        allowApproverForSelectionId: step.contractorSelectionId,
      });
    }
    return this.getAutoFillData(
      step.contractorSelectionId,
      step.stepKey,
      step.contractorSelection.procurementMethod,
    );
  }

  async getTemplateFieldsForStep(stepId: string, userId?: string) {
    const step = await this.prisma.procurementStep.findUnique({
      where: { id: stepId },
      include: { contractorSelection: { select: { id: true, projectId: true, procurementMethod: true } } },
    });
    if (!step) throw new NotFoundException('Không tìm thấy bước');
    if (userId) {
      await this.assertProjectAccess(userId, step.contractorSelection.projectId, {
        allowApproverForStepId: step.id,
        allowApproverForSelectionId: step.contractorSelection.id,
      });
    }

    if (isAttachmentOnlyStep(step.stepKey)) {
      return {
        stepKey: step.stepKey,
        procurementMethod: step.contractorSelection.procurementMethod,
        templateName: null,
        fields: [] as string[],
      };
    }

    const template = await getContractorSelectionTemplateFields(
      step.contractorSelection.procurementMethod,
      step.stepKey,
    );

    const fields = [...template.fields];
    if (step.stepKey === 'hop_dong') {
      const normalizedSet = new Set(fields.map((f) => f.trim().toLowerCase()));
      const hasContractNumber =
        normalizedSet.has('sohopdong') ||
        normalizedSet.has('masohd') ||
        normalizedSet.has('masohopdong');
      const hasContractDate =
        normalizedSet.has('ngaybanhanhhopdong') ||
        normalizedSet.has('ngaykyhopdong') ||
        normalizedSet.has('ngayky') ||
        normalizedSet.has('thoigiankyhd') ||
        normalizedSet.has('thoigiankyhopdong');
      const requiredContractFields: string[] = [];
      if (!hasContractNumber) requiredContractFields.push('SoHopDong');
      if (!hasContractDate) requiredContractFields.push('NgayBanHanhHopDong');
      if (requiredContractFields.length > 0) {
        fields.unshift(...requiredContractFields);
      }
    }

    return {
      stepKey: step.stepKey,
      procurementMethod: step.contractorSelection.procurementMethod,
      ...template,
      fields,
    };
  }

  // ====================== LIST / GET ======================

  async getApprovedQDKHLCNT(userId: string, projectId?: string) {
    const admin = await this.isAdmin(userId);
    if (projectId && !admin) {
      await this.assertProjectAccess(userId, projectId);
    }
    const where: any = { type: 'QD_KHLCNT', status: 'APPROVED' };
    if (projectId) {
      where.projectId = projectId;
    } else if (!admin) {
      where.project = {
        OR: [
          { createdBy: userId },
          { members: { some: { userId } } },
        ],
      };
    }
    return this.prisma.document.findMany({
      where,
      include: {
        creator: { select: { id: true, name: true, email: true, role: true } },
        project: { select: { id: true, tenDuAn: true, procurementType: true } },
        contractorSelections: {
          include: { steps: { orderBy: { stepOrder: 'asc' } } },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getAllSelections(userId: string, projectId?: string) {
    const admin = await this.isAdmin(userId);
    if (projectId && !admin) {
      await this.assertProjectAccess(userId, projectId);
    }
    const where: any = {};
    if (projectId) {
      where.projectId = projectId;
    } else if (!admin) {
      where.project = {
        OR: [
          { createdBy: userId },
          { members: { some: { userId } } },
        ],
      };
    }
    return this.prisma.contractorSelection.findMany({
      where,
      include: {
        project: { select: { id: true, tenDuAn: true, procurementType: true } },
        qdKhlcnt: { select: { id: true, data: true, status: true } },
        steps: { orderBy: { stepOrder: 'asc' } },
        creator: { select: { id: true, name: true, role: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getSelectionsByQD(userId: string, qdKhlcntId: string, projectId?: string) {
    const admin = await this.isAdmin(userId);
    const qd = await this.prisma.document.findUnique({
      where: { id: qdKhlcntId },
      select: { projectId: true },
    });
    const targetProjectId = projectId || qd?.projectId;
    if (!admin && targetProjectId) {
      await this.assertProjectAccess(userId, targetProjectId);
    }
    const where: any = { qdKhlcntId };
    if (projectId) {
      where.projectId = projectId;
    } else if (!admin) {
      where.project = {
        OR: [
          { createdBy: userId },
          { members: { some: { userId } } },
        ],
      };
    }
    return this.prisma.contractorSelection.findMany({
      where,
      include: {
        project: { select: { id: true, tenDuAn: true, procurementType: true } },
        steps: { orderBy: { stepOrder: 'asc' } },
        creator: { select: { id: true, name: true, role: true } },
      },
      orderBy: { goiThauIndex: 'asc' },
    });
  }

  async getSelection(id: string, userId?: string) {
    const selection = await this.prisma.contractorSelection.findUnique({
      where: { id },
      include: {
        project: { select: { id: true, tenDuAn: true, procurementType: true, status: true } },
        steps: {
          orderBy: { stepOrder: 'asc' },
          include: {
            approvalRequests: { include: { user: { select: { id: true, name: true, role: true } } }, orderBy: { createdAt: 'asc' } },
            approvalWorkflows: {
              where: { status: 'PENDING' },
              select: { id: true, requesterId: true, approverId: true, status: true },
              orderBy: { createdAt: 'desc' },
              take: 1,
            },
          },
        },
        qdKhlcnt: { select: { id: true, data: true, status: true } },
        creator: { select: { id: true, name: true, role: true } },
      },
    });
    if (!selection) throw new NotFoundException('Không tìm thấy quy trình LCNT');
    if (userId) {
      await this.assertProjectAccess(userId, selection.projectId, {
        allowApproverForSelectionId: selection.id,
      });
    }
    return selection;
  }

  async getStep(stepId: string, userId?: string) {
    const step = await this.prisma.procurementStep.findUnique({
      where: { id: stepId },
      include: {
        contractorSelection: {
          include: {
            qdKhlcnt: { select: { id: true, data: true, status: true } },
            steps: { orderBy: { stepOrder: 'asc' } },
          },
        },
        approvalRequests: { include: { user: { select: { id: true, name: true, role: true } } }, orderBy: { createdAt: 'asc' } },
        approvalWorkflows: {
          where: { status: 'PENDING' },
          select: { id: true, requesterId: true, approverId: true, status: true },
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
      },
    });
    if (!step) throw new NotFoundException('Không tìm thấy bước');
    if (userId) {
      await this.assertProjectAccess(userId, step.contractorSelection.projectId, {
        allowApproverForStepId: step.id,
        allowApproverForSelectionId: step.contractorSelectionId,
      });
    }
    return step;
  }

  // ====================== CREATE ======================

  async createSelection(
    userId: string,
    qdKhlcntId: string,
    goiThauIndex?: number,
    projectId?: string,
    packageId?: string,
  ) {
    const doc = await this.prisma.document.findUnique({ where: { id: qdKhlcntId } });
    if (!doc || doc.type !== 'QD_KHLCNT' || doc.status !== 'APPROVED') {
      throw new BadRequestException('QĐ KHLCNT không hợp lệ hoặc chưa được phê duyệt');
    }

    if (projectId && doc.projectId && projectId !== doc.projectId) {
      throw new BadRequestException(
        'Quyết định KHLCNT không thuộc dự án đã chọn',
      );
    }
    const resolvedProjectId = projectId || doc.projectId;
    if (!resolvedProjectId) {
      throw new BadRequestException(
        'Không xác định được dự án của Quyết định KHLCNT',
      );
    }

    const actor = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { role: true },
    });
    if (!actor) {
      throw new ForbiddenException('Tài khoản không còn tồn tại');
    }
    if (actor.role !== Role.ADMIN) {
      const membership = await this.prisma.projectMember.findUnique({
        where: {
          projectId_userId: {
            projectId: resolvedProjectId,
            userId,
          },
        },
        select: { userId: true },
      });
      if (!membership) {
        throw new ForbiddenException(
          'Bạn không phải thành viên của dự án này',
        );
      }
    }

    const data = asRecord(doc.data);
    const packages = Array.isArray(data.goiThau)
      ? data.goiThau
      : (Array.isArray(data.packages) ? data.packages : []);
    let resolvedIndex = Number.isInteger(goiThauIndex) ? Number(goiThauIndex) : -1;
    let matchedPackageId = false;
    if (packageId) {
      const indexById = packages.findIndex((item: any) =>
        String(item?.id || item?.packageId || '') === packageId,
      );
      if (indexById >= 0) {
        resolvedIndex = indexById;
        matchedPackageId = true;
      }
    }
    if (resolvedIndex < 0) {
      throw new BadRequestException(
        packageId
          ? `Không tìm thấy gói thầu có mã "${packageId}" và không có goiThauIndex hợp lệ`
          : 'Vui lòng chọn gói thầu bằng packageId hoặc goiThauIndex',
      );
    }

    const goiThau = packages[resolvedIndex];
    if (!goiThau) {
      throw new BadRequestException('Gói thầu không tồn tại');
    }
    const resolvedPackageId = String(
      firstMeaningful(
        goiThau.id,
        goiThau.packageId,
        matchedPackageId ? packageId : undefined,
      ) || '',
    ) || null;

    const rawProcurementMethod = String(firstMeaningful(
      goiThau.hinhThucLuaChonNhaThau,
      goiThau.hinhThucLuaChon,
      goiThau.procurementMethod,
    ) || '');
    const htlc = rawProcurementMethod.toLowerCase().replace(/_/g, ' ');
    let method: ProcurementMethod;
    if (htlc.includes('chi dinh') || htlc.includes('chỉ định')) {
      method = ProcurementMethod.CHI_DINH_THAU;
    } else if (htlc.includes('chào hàng') || htlc.includes('chao hang') || htlc.includes('chao hang canh tranh')) {
      method = ProcurementMethod.CHAO_HANG_CANH_TRANH;
    } else if (htlc.includes('đấu thầu rộng') || htlc.includes('dau thau rong') || htlc.includes('dau thau')) {
      method = ProcurementMethod.DAU_THAU_RONG_RAI;
    } else {
      throw new BadRequestException(`Không xác định được hình thức LCNT: "${rawProcurementMethod}". Vui lòng kiểm tra lại.`);
    }

    const existing = await this.prisma.contractorSelection.findUnique({
      where: { qdKhlcntId_goiThauIndex: { qdKhlcntId, goiThauIndex: resolvedIndex } },
    });
    if (existing) {
      throw new BadRequestException('Đã tồn tại quy trình LCNT cho gói thầu này');
    }

    const steps = getSteps(method);

    const selection = await this.prisma.contractorSelection.create({
      data: {
        qdKhlcntId,
        goiThauIndex: resolvedIndex,
        packageId: resolvedPackageId,
        tenGoiThau: goiThau.tenGoiThau || `Gói thầu ${resolvedIndex + 1}`,
        procurementMethod: method,
        data: goiThau,
        createdBy: userId,
        projectId: resolvedProjectId,
        steps: {
          create: steps.map(s => ({
            stepKey: s.stepKey,
            stepOrder: s.stepOrder,
            title: s.title,
            status: 'NOT_STARTED',
            requiresApproval: s.requiresApproval,
            approvalStatus: s.requiresApproval ? 'NO_APPROVAL_REQUIRED' : 'NO_APPROVAL_REQUIRED',
          })),
        },
      },
      include: {
        steps: { orderBy: { stepOrder: 'asc' } },
        creator: { select: { id: true, name: true, role: true } },
      },
    });

    await this.prisma.projectLog.create({
      data: {
        projectId: resolvedProjectId,
        stepKey: 'lcnt',
        action: 'CREATE_LCNT',
        message: `Khởi tạo quy trình Lựa chọn nhà thầu cho gói thầu "${goiThau.tenGoiThau || `Gói thầu ${resolvedIndex + 1}`}"`,
        userId,
      },
    });

    return selection;
  }

  // ====================== UPDATE STEP DATA ======================

  async updateStepData(stepId: string, data: any, userId: string) {
    const step = await this.prisma.procurementStep.findUnique({
      where: { id: stepId },
      include: {
        contractorSelection: { select: { projectId: true } },
      },
    });
    if (!step) throw new NotFoundException('Không tìm thấy bước');
    await this.assertProjectAccess(
      userId,
      step.contractorSelection.projectId,
    );

    // Cannot edit completed steps (unless approval is rejected)
    if (step.status === 'COMPLETED') {
      throw new BadRequestException('Bước đã hoàn thành. Cần mở lại trước khi chỉnh sửa.');
    }
    if (step.approvalStatus === 'PENDING_APPROVAL') {
      throw new BadRequestException(
        'Quyết định đang chờ phê duyệt và đã được khóa nội dung',
      );
    }

    // If step was rejected, reset approval status when editing
    const needsReset = step.approvalStatus === 'REJECTED';

    const existingData = (step.data as any) || {};
    const updatedData = { ...existingData, ...data };
    if (
      Object.prototype.hasOwnProperty.call(existingData, '_attachments')
      || Object.prototype.hasOwnProperty.call(data || {}, '_attachments')
    ) {
      updatedData._attachments = filterStepAttachments(
        updatedData._attachments,
        step.contractorSelectionId,
        step.stepKey,
      );
    }
    // Generated document paths are stored in the dedicated database column.
    // Never accept a copied path inside the form payload.
    delete updatedData.attachmentPath;

    const contractIdentity = step.stepKey === 'hop_dong'
      ? getContractIdentity(updatedData)
      : {};

    const res = await this.prisma.$transaction(async (tx) => {
      const updatedStep = await tx.procurementStep.update({
        where: { id: stepId },
        data: {
          data: updatedData,
          attachmentPath: null,
          status: step.status === 'NOT_STARTED' ? 'IN_PROGRESS' : step.status,
          ...(needsReset ? { approvalStatus: 'NO_APPROVAL_REQUIRED' } : {}),
        },
      });

      if (step.stepKey === 'hop_dong'
        && (contractIdentity.soHopDong || contractIdentity.ngayKyHopDong)) {
        await tx.contractorSelection.update({
          where: { id: step.contractorSelectionId },
          data: {
            ...(contractIdentity.soHopDong
              ? { soHopDong: contractIdentity.soHopDong }
              : {}),
            ...(contractIdentity.ngayKyHopDong
              ? { ngayKyHopDong: contractIdentity.ngayKyHopDong }
              : {}),
          } as any,
        });
      }

      return updatedStep;
    });

    await this.writeLog(step.contractorSelectionId, 'UPDATE_STEP', `Cập nhật dữ liệu bước "${step.title}"`, userId);

    return res;
  }

  // ====================== CONTRACT PACKAGE TYPE ======================

  async setContractPackageType(
    selectionId: string,
    packageType: string,
    userId: string,
  ) {
    const valid = ['GOI_THAU_TU_VAN', 'GOI_THAU_PHI_TU_VAN', 'GOI_THAU_TRIEN_KHAI'];
    if (!valid.includes(packageType)) {
      throw new BadRequestException(`Loại gói thầu không hợp lệ: ${packageType}`);
    }
    const selection = await this.prisma.contractorSelection.findUnique({
      where: { id: selectionId },
      select: { projectId: true },
    });
    if (!selection) {
      throw new NotFoundException('Không tìm thấy quy trình LCNT');
    }
    await this.assertProjectAccess(userId, selection.projectId);
    return this.prisma.contractorSelection.update({
      where: { id: selectionId },
      data: { contractPackageType: packageType as any },
    });
  }

  // ====================== STEP COMPLETION ======================

  async completeStep(stepId: string, userId: string) {
    const step = await this.prisma.procurementStep.findUnique({
      where: { id: stepId },
      include: { contractorSelection: true },
    });
    if (!step) throw new NotFoundException('Không tìm thấy bước');
    await this.assertProjectAccess(
      userId,
      step.contractorSelection.projectId,
    );

    // Verify previous steps are completed
    const allSteps = await this.prisma.procurementStep.findMany({
      where: { contractorSelectionId: step.contractorSelectionId },
      orderBy: { stepOrder: 'asc' },
    });

    for (const s of allSteps) {
      if (s.stepOrder < step.stepOrder && s.status !== 'COMPLETED') {
        throw new BadRequestException(`Cần hoàn thành bước "${s.title}" trước`);
      }
    }

    // If step requires approval, must be approved first
    if (step.requiresApproval && step.approvalStatus !== 'APPROVED') {
      if (step.approvalStatus === 'PENDING_APPROVAL') {
        throw new BadRequestException('Bước đang chờ phê duyệt. Vui lòng đợi Giám đốc/Trưởng phòng phê duyệt.');
      }
      if (step.approvalStatus === 'NO_APPROVAL_REQUIRED') {
        throw new BadRequestException('Bước cần được trình lên Giám đốc/Trưởng phòng trước khi hoàn thành.');
      }
      throw new BadRequestException('Bước đang bị từ chối. Vui lòng chỉnh sửa và trình lại.');
    }

    const stepDataRecord = asRecord(step.data);
    const isOptionalSkipped = step.stepKey === 'bao_cao_tham_dinh_hsmt' && stepDataRecord._optional === 'khong';
    if (isAttachmentOnlyStep(step.stepKey) && !isOptionalSkipped) {
      const attachments = filterStepAttachments(
        stepDataRecord._attachments,
        step.contractorSelectionId,
        step.stepKey,
      );
      if (attachments.length === 0 && !step.attachmentPath) {
        throw new BadRequestException('Vui lòng tải lên ít nhất 1 tệp đính kèm trước khi hoàn thành bước này');
      }
    }

    const contractIdentity = step.stepKey === 'hop_dong'
      ? getContractIdentity(step.data)
      : {};
    if (step.stepKey === 'hop_dong' && !contractIdentity.soHopDong) {
      throw new BadRequestException('Vui lòng nhập Số hợp đồng trước khi hoàn thành bước Hợp đồng');
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const updatedStep = await tx.procurementStep.update({
        where: { id: stepId },
        data: { status: 'COMPLETED', completedAt: new Date() },
      });
      if (step.stepKey === 'hop_dong') {
        await tx.contractorSelection.update({
          where: { id: step.contractorSelectionId },
          data: {
            soHopDong: contractIdentity.soHopDong,
            ...(contractIdentity.ngayKyHopDong
              ? { ngayKyHopDong: contractIdentity.ngayKyHopDong }
              : {}),
          } as any,
        });
      }
      return updatedStep;
    });

    const stepData = await this.getStep(stepId);
    const selectionData = stepData.contractorSelection;
    const projectName = (selectionData.data as any)?.tenGoiThau || (selectionData.data as any)?.tenDuAn || '';

    // Notify the creator and the user who submitted the step for approval
    const notificationTargets = new Set<string>([selectionData.createdBy]);
    const approvalRequester = await this.prisma.stepApprovalRequest.findFirst({
      where: { stepId, action: 'PENDING_APPROVAL' },
      orderBy: { createdAt: 'asc' },
    });
    if (approvalRequester) {
      notificationTargets.add(approvalRequester.userId);
    }
    for (const userId of notificationTargets) {
      await this.notificationService.create(userId, {
        type: NotificationType.STEP_COMPLETED,
        title: 'Bước LCNT đã hoàn thành',
        message: `Bước "${stepData.title}" của "${projectName}" đã hoàn thành.`,
        link: `/dashboard/lua-chon-nha-thau/${step.contractorSelectionId}`,
      });
    }

    await this.writeLog(step.contractorSelectionId, 'COMPLETE_STEP', `Hoàn thành bước "${step.title}"`, userId);

    return updated;
  }

  async reopenStep(stepId: string, userId: string) {
    const step = await this.prisma.procurementStep.findUnique({
      where: { id: stepId },
      include: {
        contractorSelection: { select: { projectId: true } },
      },
    });
    if (!step) throw new NotFoundException('Không tìm thấy bước');
    await this.assertProjectAccess(
      userId,
      step.contractorSelection.projectId,
    );
    if (step.status !== 'COMPLETED' && step.approvalStatus !== 'APPROVED') {
      throw new BadRequestException('Bước này chưa hoàn thành hoặc chưa được duyệt, không cần mở lại');
    }

    const res = await this.prisma.procurementStep.update({
      where: { id: stepId },
      data: {
        status: 'IN_PROGRESS',
        completedAt: null,
        approvalStatus: 'NO_APPROVAL_REQUIRED',
        approvedBy: null,
        approvedAt: null,
        approverRole: null,
        approvalComment: null,
      },
    });

    await this.writeLog(step.contractorSelectionId, 'REOPEN_STEP', `Mở lại bước "${step.title}"`, userId);

    return res;
  }

  // ====================== DOCX ======================

  async generateStepDocx(
    stepId: string,
    draftData?: Record<string, any>,
    userId?: string,
  ): Promise<Buffer> {
    const step = await this.prisma.procurementStep.findUnique({
      where: { id: stepId },
      include: {
        contractorSelection: {
          include: {
            qdKhlcnt: { select: { data: true } },
            steps: { orderBy: { stepOrder: 'asc' } },
          },
        },
      },
    });
    if (!step) throw new NotFoundException('Không tìm thấy bước');
    if (userId) {
      await this.assertProjectAccess(userId, step.contractorSelection.projectId, {
        allowApproverForStepId: step.id,
        allowApproverForSelectionId: step.contractorSelectionId,
      });
    }
    if (isAttachmentOnlyStep(step.stepKey)) {
      throw new BadRequestException('Bước này chỉ hỗ trợ đính kèm file, không có mẫu DOCX');
    }

    const selection = step.contractorSelection;
    const previousCompletedData = selection.steps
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
    const docxData = buildWorkflowPayload(
      selection,
      selection.qdKhlcnt.data,
      [...previousCompletedData, currentStepData],
    );

    return generateContractorSelectionDocx(
      selection.procurementMethod,
      step.stepKey,
      docxData,
    );
  }

  async generateAndSaveDocx(
    stepId: string,
    userId: string,
  ): Promise<string> {
    const step = await this.prisma.procurementStep.findUnique({
      where: { id: stepId },
      include: { contractorSelection: true },
    });
    if (!step) throw new NotFoundException('Không tìm thấy bước');
    await this.assertProjectAccess(
      userId,
      step.contractorSelection.projectId,
    );

    const buffer = await this.generateStepDocx(stepId);
    // Keep the object key short and ASCII-safe. The human-readable filename is
    // still supplied by the download response/OnlyOffice title.
    const objectName =
      `lcnt/${step.contractorSelection.id}/${step.stepKey}/document.docx`;
    await this.minio.upload(objectName, buffer, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');

    await this.prisma.procurementStep.update({
      where: { id: stepId },
      data: { attachmentPath: objectName },
    });

    return objectName;
  }

  // ====================== FILE UPLOAD ======================

  async uploadAttachment(stepId: string, file: { buffer: Buffer; originalname: string; mimetype: string; ghiChu?: string }, userId: string): Promise<string> {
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

    const step = await this.prisma.procurementStep.findUnique({
      where: { id: stepId },
      include: { contractorSelection: true },
    });
    if (!step) throw new NotFoundException('Không tìm thấy bước');
    await this.assertProjectAccess(
      userId,
      step.contractorSelection.projectId,
    );
    if (step.status === 'COMPLETED' || step.approvalStatus === 'PENDING_APPROVAL') {
      throw new BadRequestException(
        'Bước đã hoàn thành hoặc đang chờ phê duyệt và không thể thay đổi tệp đính kèm',
      );
    }

    const objectName =
      `lcnt/${step.contractorSelection.id}/${step.stepKey}/${randomUUID()}/${file.originalname}`;

    await this.minio.upload(objectName, file.buffer, file.mimetype);

    const existingData = (step.data as any) || {};
    const attachments = asAttachmentArray(existingData._attachments);
    // Store each attachment with metadata (filename + ghi chu)
    const attachmentMeta: any = { path: objectName, fileName: file.originalname };
    if (file.ghiChu) attachmentMeta.ghiChu = file.ghiChu;
    attachments.push(attachmentMeta);

    await this.prisma.procurementStep.update({
      where: { id: stepId },
      data: {
        data: { ...existingData, _attachments: attachments },
        status: step.status === 'NOT_STARTED' ? 'IN_PROGRESS' : step.status,
      },
    });

    await this.writeLog(step.contractorSelection.id, 'UPLOAD_FILE', `Đính kèm tài liệu "${file.originalname}" vào bước "${step.title}"`, userId);

    return objectName;
  }

  async deleteAttachment(stepId: string, objectPath: string, userId: string) {
    const step = await this.prisma.procurementStep.findUnique({
      where: { id: stepId },
      include: {
        contractorSelection: { select: { projectId: true } },
      },
    });
    if (!step) throw new NotFoundException('Không tìm thấy bước');
    await this.assertProjectAccess(
      userId,
      step.contractorSelection.projectId,
    );
    if (step.status === 'COMPLETED' || step.approvalStatus === 'PENDING_APPROVAL') {
      throw new BadRequestException(
        'Bước đã hoàn thành hoặc đang chờ phê duyệt và không thể thay đổi tệp đính kèm',
      );
    }

    const data = (step.data as any) || {};
    const attachments = asAttachmentArray(data._attachments);
    const remainingAttachments = attachments.filter((attachment) =>
      typeof attachment === 'string'
        ? attachment !== objectPath
        : attachment?.path !== objectPath,
    );

    await this.prisma.procurementStep.update({
      where: { id: stepId },
      data: { data: { ...data, _attachments: remainingAttachments } },
    });

    const fileName = objectPath.split('/').pop() || 'tài liệu';
    await this.writeLog(step.contractorSelectionId, 'DELETE_FILE', `Xóa tài liệu đính kèm "${fileName}" khỏi bước "${step.title}"`, userId);

    try {
      await this.minio.delete(objectPath);
    } catch { /* ignore delete errors */ }
  }

  async assertAttachmentAccess(path: string, userId: string) {
    const [source, id] = (path || '').split('/');
    if (source !== 'lcnt' || !id) throw new NotFoundException('Không tìm thấy tệp');
    const selection = await this.getSelection(id);
    await this.assertProjectAccess(userId, selection.projectId);
    const attached = selection.steps.some(step => {
      const data = step.data as { _attachments?: unknown } | null;
      return step.attachmentPath === path || asAttachmentArray(data?._attachments).some(
        attachment => (typeof attachment === 'string' ? attachment : attachment?.path) === path,
      );
    });
    if (!attached) throw new NotFoundException('Không tìm thấy tệp trong hồ sơ');
  }

  async getFileUrl(objectName: string): Promise<string> {
    return this.minio.getPresignedUrl(objectName, 7200);
  }

  async downloadFile(objectName: string): Promise<Buffer> {
    return this.minio.download(objectName);
  }

  async getOnlyofficeConfigForFile(objectPath: string) {
    const appUrl = getOnlyOfficeAppUrl();
    const onlyofficeUrl = process.env.ONLYOFFICE_URL || 'https://jtsconlyoffice.duckdns.org';
    const onlyofficeSecret = requiredEnv('ONLYOFFICE_JWT_SECRET');

    const downloadToken = this.jwtService.sign(
      { path: objectPath, purpose: 'lcnt-download' },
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
        url: `${appUrl}/api/contractor-selection/file/download-public?token=${downloadToken}`,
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
      if (payload.purpose !== 'lcnt-download' || !payload.path) {
        throw new BadRequestException('Token không hợp lệ');
      }
      return payload.path;
    } catch (e) {
      if (e instanceof BadRequestException) throw e;
      throw new BadRequestException('Token không hợp lệ hoặc đã hết hạn');
    }
  }

  // ====================== COMPLETED CONTRACTS ======================

  async getCompletedContracts(userId: string, projectId?: string) {
    const admin = await this.isAdmin(userId);
    if (projectId && !admin) {
      await this.assertProjectAccess(userId, projectId);
    }
    const where: any = { stepKey: 'hop_dong', status: 'COMPLETED' };
    if (projectId) {
      where.contractorSelection = { projectId };
    } else if (!admin) {
      where.contractorSelection = {
        project: {
          OR: [
            { createdBy: userId },
            { members: { some: { userId } } },
          ],
        },
      };
    }
    const steps = await this.prisma.procurementStep.findMany({
      where,
      include: {
        contractorSelection: {
          include: {
            qdKhlcnt: { select: { id: true, data: true } },
            project: { select: { id: true, tenDuAn: true, procurementType: true } },
            creator: { select: { id: true, name: true, role: true } },
          },
        },
      },
      orderBy: { completedAt: 'desc' },
    });
    return steps;
  }

  getStepDocFilename(stepKey: string, tenGoiThau: string): string {
    const labels: Record<string, string> = {
      cong_van_tham_gia: 'Công văn xin tham gia',
      thu_moi_hoan_thien: 'Thư mời tham gia thương thảo hợp đồng',
      bien_ban_hoan_thien: 'Biên bản thương thảo hợp đồng',
      to_trinh_kqlcnt: 'Tờ trình phê duyệt kết quả lựa chọn nhà thầu',
      quyet_dinh_kqlcnt: 'Quyết định phê duyệt kết quả lựa chọn nhà thầu',
      hop_dong: 'Hợp đồng',
      thong_tin_to_chuyen_gia: 'Thông tin tổ chuyên gia',
      san_pham_hsmt: 'Sản phẩm HSMT',
      to_trinh_hsmt: 'Tờ trình phê duyệt HSMT',
      bao_cao_tham_dinh_hsmt: 'Báo cáo thẩm định HSMT',
      quyet_dinh_hsmt: 'QĐ phê duyệt HSMT',
      dang_tai_hsmt: 'Đăng tải HSMT',
      bao_cao_danh_gia_hsdt: 'Báo cáo đánh giá HSDT',
      bien_ban_doi_chieu: 'Biên bản đối chiếu tài liệu',
      bao_cao_tham_dinh_kqlcnt: 'BC thẩm định KQLCNT',
      quyet_dinh_lcnt: 'QĐ lựa chọn nhà thầu',
      dang_tai_lcnt: 'Đăng tải thông tin LCNT',
    };
    const label = labels[stepKey] || stepKey;
    return `${label} - ${tenGoiThau}`;
  }

  /** List all downloadable files for ZIP preview */
  async getZipFileList(selectionId: string, userId?: string) {
    const selection = await this.prisma.contractorSelection.findUnique({
      where: { id: selectionId },
      include: { steps: { orderBy: { stepOrder: 'asc' } } },
    });
    if (!selection) throw new NotFoundException('Không tìm thấy quy trình LCNT');
    if (userId) {
      await this.assertProjectAccess(userId, selection.projectId, {
        allowApproverForSelectionId: selection.id,
      });
    }

    const files: { stepId: string; stepTitle: string; filename: string; type: string; source: 'generate' | 'minio'; objectPath?: string }[] = [];

    for (const step of selection.steps) {
      const hasDocx = !isAttachmentOnlyStep(step.stepKey);
      // Generated DOCX
      if (hasDocx) {
        const docName = this.getStepDocFilename(step.stepKey, selection.tenGoiThau) + '.docx';
        files.push({ stepId: step.id, stepTitle: step.title, filename: docName, type: 'docx', source: 'generate' });
      }
      // User-uploaded attachments
      const data = (step.data as any) || {};
      const attachments = asAttachmentArray(data._attachments);
      for (const att of attachments) {
        const attObj = typeof att === 'string' ? { path: att, fileName: att.split('/').pop() } : att;
        files.push({ stepId: step.id, stepTitle: step.title, filename: `${step.title} - ${attObj.fileName || attObj.path.split('/').pop()}`, type: 'attachment', source: 'minio', objectPath: attObj.path });
      }
    }

    return { files, zipName: `${selection.tenGoiThau}.zip` };
  }

  private async writeLog(selectionId: string, action: string, message: string, userId: string, data?: any) {
    try {
      const selection = await this.prisma.contractorSelection.findUnique({
        where: { id: selectionId },
        select: { projectId: true }
      });
      if (selection?.projectId) {
        await this.prisma.projectLog.create({
          data: {
            projectId: selection.projectId,
            stepKey: 'lcnt',
            action,
            message,
            userId,
            data: data || {},
          }
        });
      }
    } catch (err) {
      console.error('Error writing LCNT log:', err);
    }
  }
}
