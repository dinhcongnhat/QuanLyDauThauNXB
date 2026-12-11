import { BadRequestException } from '@nestjs/common';

export const DAT_SACH_DECISION_REQUIRED_FIELDS: Record<string, string> = {
  tenSach: 'Tên xuất bản phẩm',
  soQuyetDinh: 'Số quyết định',
  soGiayXacNhan: 'Số giấy xác nhận đăng ký xuất bản',
  ngayGiayXacNhan: 'Ngày giấy xác nhận đăng ký xuất bản',
  soDangKyXuatBan: 'Số xác nhận ghi trên xuất bản phẩm',
  ngayHetHanQuyetDinh: 'Ngày hết hạn quyết định',
  nguoiPheDuyet: 'Người ký quyết định',
};

export function validateDatSachDecisionData(data: Record<string, any>): void {
  const missing = Object.entries(DAT_SACH_DECISION_REQUIRED_FIELDS)
    .filter(([key]) => typeof data[key] !== 'string' || !data[key].trim())
    .map(([, label]) => label);
  if (missing.length) {
    throw new BadRequestException(`Quyết định chưa đủ thông tin: ${missing.join(', ')}`);
  }
  for (const key of ['ngayGiayXacNhan', 'ngayHetHanQuyetDinh']) {
    const value = data[key];
    const parsed = new Date(value);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
      throw new BadRequestException(`${DAT_SACH_DECISION_REQUIRED_FIELDS[key]} phải là ngày hợp lệ (YYYY-MM-DD)`);
    }
  }
}
