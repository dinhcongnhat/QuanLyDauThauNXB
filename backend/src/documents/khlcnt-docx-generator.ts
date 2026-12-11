import {
  findFileMauTemplate,
  listDocxPlaceholders,
  renderDocxTemplate,
  resolveFileMauPath,
  prepareWorkflowTemplateData,
  getLegalBasisCitations,
  getProcurementPackages,
} from '../utils/docx-template-renderer';
import { NotFoundException } from '@nestjs/common';
import { generateToTrinhKHLCNT, generateQuyetDinhKHLCNT } from './docx-generator';

const TEMPLATES = {
  COVER_KHLCNT: '1. Mẫu phiếu trình ký phê duyệt KHGDCBDT.docx',
  TT_KHLCNT: '2. Tờ trình phê duyệt KHLCNT.docx',
  QD_KHLCNT: '3. Quyết định phê duyệt KHLCNT.docx',
} as const;

const BUILTIN_FIELDS = [
  'TenDuAn', 'SoVanBan', 'NgayBanHanh', 'ChuDauTu', 'NguonVon',
  'TongMucDauTu', 'DiaDanh', 'DonViTrinh', 'KinhGui', 'NguoiPheDuyet',
  'DonViThamDinh', 'CanCu',
];

export function getKhlcntTemplateSource(docType: Exclude<keyof typeof TEMPLATES, 'COVER_KHLCNT'>) {
  return findFileMauTemplate('KHLCNT', TEMPLATES[docType])?.source ?? 'BUILTIN';
}

export function hasKhlcntCoverTemplate(): boolean {
  try {
    resolveFileMauPath('KHLCNT', TEMPLATES.COVER_KHLCNT);
    return true;
  } catch (error) {
    if (error instanceof NotFoundException) return false;
    throw error;
  }
}

function builtinData(raw: Record<string, any>) {
  const data = prepareWorkflowTemplateData(raw);
  const rawDate = data.NgayBanHanh || data.ngayLap;
  const parts = typeof rawDate === 'string' ? rawDate.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/) : null;
  const parsed = parts ? new Date(Date.UTC(+parts[3], +parts[2] - 1, +parts[1])) : new Date(rawDate || Date.now());
  const date = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  return {
    ...raw,
    tenDuAn: data.TenDuAn || '', chuDauTu: data.ChuDauTu || raw.chuDauTu || '',
    soToTrinh: data.SoVanBan || '', soQuyetDinh: data.SoVanBan || '',
    diaDanh: data.DiaDanh || raw.diaDanh || '', ngayLap: date, ngayBanHanh: date,
    donViTrinh: data.DonViTrinh || raw.donViTrinh || '', kinhGui: data.KinhGui || raw.kinhGui || '',
    coQuanPheDuyet: data.CoQuanPheDuyet || data.ChuDauTu || raw.coQuanPheDuyet || '',
    nguoiPheDuyet: data.NguoiPheDuyet || raw.nguoiPheDuyet || '',
    donViThamDinh: data.DonViThamDinh || raw.donViThamDinh || '',
    tongMucDauTu: Number(String(data.TongMucDauTu || 0).replace(/[^\d.-]/g, '')) || 0,
    nguonVon: data.NguonVon || '',
    canCuPhapLy: getLegalBasisCitations(data),
    goiThau: getProcurementPackages(data).map((item: any, index: number) => ({
      ...item, stt: index + 1,
      tenGoiThau: item.tenGoiThau || item.TenGoiThau || '',
      giaGoiThau: Number(String(item.giaGoiThau || item.GiaDuToanGoiThau || item.GiaGoiThau || 0).replace(/[^\d.-]/g, '')) || 0,
      nguonVon: item.nguonVon || item.NguonVon || data.NguonVon || '',
      hinhThucLuaChon: item.hinhThucLuaChon || item.hinhThucLuaChonNhaThau || item.HinhThucLuaChonNhaThau || '',
    })),
  };
}

function bundledData(raw: Record<string, any>) {
  const publisher = 'Nhà xuất bản Chính trị quốc gia Sự thật';
  const funding = raw.NguonVon || raw.nguonVon || '';
  return {
    ...raw,
    DiaDanh: raw.DiaDanh || raw.diaDanh || 'Hà Nội',
    ChuDauTu: raw.ChuDauTu || raw.chuDauTu || raw.TenChuDauTu || publisher,
    DonViTrinh: raw.DonViTrinh || raw.donViTrinh || 'Phòng Quản trị, Văn phòng',
    KinhGui: raw.KinhGui || raw.kinhGui || 'Giám đốc - Tổng Biên tập',
    CoQuanPheDuyet: raw.CoQuanPheDuyet || raw.coQuanPheDuyet || publisher,
    NamThucHien: raw.NamThucHien || raw.namThucHien || raw.thoiGianThucHien || '',
    NguonVon: funding,
    packages: getProcurementPackages(raw).map((item) => ({
      ...item,
      NguonVon: item.NguonVon || funding,
      GiaDuToanGoiThau: item.GiaDuToanGoiThau ?? 0,
      CongViec: item.CongViec ?? '',
      HinhThucLuaChonNhaThau: item.HinhThucLuaChonNhaThau ?? '',
      PhuongThucLuaChonNhaThau: item.PhuongThucLuaChonNhaThau ?? '',
      ThoiGianToChucLuaChonNhaThau: item.ThoiGianToChucLuaChonNhaThau ?? '',
      ThoiGianBatDauToChucLuaChonNhaThau: item.ThoiGianBatDauToChucLuaChonNhaThau ?? '',
      LoaiHopDong: item.LoaiHopDong ?? '',
      ThoiGianThucHienGoiThau: item.ThoiGianThucHienGoiThau ?? '',
      TuyChonMuaThem: item.TuyChonMuaThem ?? '',
      GhiChu: item.GhiChu ?? '',
    })),
  };
}

export async function generateKhlcntCoverDocx(
  data: Record<string, any>,
): Promise<Buffer> {
  return renderDocxTemplate(
    resolveFileMauPath('KHLCNT', TEMPLATES.COVER_KHLCNT),
    data,
  );
}

export async function generateKhlcntDocx(
  docType: Exclude<keyof typeof TEMPLATES, 'COVER_KHLCNT'>,
  data: Record<string, any>,
): Promise<Buffer> {
  const template = findFileMauTemplate('KHLCNT', TEMPLATES[docType]);
  // Existing proposals can include separate work schedules from the legacy form.
  const hasLegacyWork = docType === 'TT_KHLCNT' && [
    data.congViecDaThucHien,
    data.congViecKhongApDung,
    data.congViecChuaDuDK,
  ].some((items) => Array.isArray(items) && items.some((item) =>
    item?.noiDung || item?.donViThucHien || item?.giaTri || item?.vanBanPheDuyet,
  ));
  if (!template || (template.source === 'BUNDLED' && hasLegacyWork)) {
    const normalized = builtinData(data);
    return docType === 'TT_KHLCNT'
      ? generateToTrinhKHLCNT(normalized as any)
      : generateQuyetDinhKHLCNT(normalized as any);
  }
  return renderDocxTemplate(template.path, template.source === 'BUNDLED' ? bundledData(data) : data, {
    repeatTableRows: true,
    repeatParagraphs: docType === 'TT_KHLCNT'
      ? [
        { contains: '- Gói thầu {{TenGoiThau}}' },
        { contains: '- Chi phí {{TenGoiThau}}' },
      ]
      : [],
  });
}

export async function getKhlcntTemplateFields(
  docType: Exclude<keyof typeof TEMPLATES, 'COVER_KHLCNT'>,
): Promise<string[]> {
  const template = findFileMauTemplate('KHLCNT', TEMPLATES[docType]);
  return template ? listDocxPlaceholders(template.path) : [...BUILTIN_FIELDS];
}
