/** Hai luồng gói thầu đang dùng. THAU_SACH chỉ còn để đọc dự án cũ. */
export type ProcurementType = 'DUOI_100TR' | 'THAU_THIET_BI' | 'THAU_SACH';

export const PROCUREMENT: Record<ProcurementType, { label: string; range: string; steps: string[]; feature: string }> = {
  DUOI_100TR: { label: 'Gói thầu dưới 100 triệu', range: 'Giá gói thầu dưới 100.000.000 đồng', steps: ['Tờ trình', 'Quyết định', 'Phê duyệt', 'Hợp đồng', 'Thanh toán'], feature: 'feature:book-procurement' },
  THAU_THIET_BI: { label: 'Gói thầu trên 100 triệu', range: 'Giá gói thầu từ 100.000.000 đồng trở lên', steps: ['Dự toán', 'KHLCNT', 'Lựa chọn nhà thầu', 'Thanh toán'], feature: 'feature:equipment-procurement' },
  THAU_SACH: { label: 'Thầu sách (dự án cũ)', range: 'Không tạo mới', steps: ['Đặt sách', 'Dự toán', 'KHLCNT', 'Lựa chọn nhà thầu', 'Thanh toán'], feature: 'feature:book-procurement' },
};
export const OPEN_TYPES: ProcurementType[] = ['DUOI_100TR', 'THAU_THIET_BI'];
export const procurementLabel = (type?: string) => PROCUREMENT[type as ProcurementType]?.label || 'Chưa phân loại';
export const SHORT_HOME = '/dashboard/mua-sam/duoi-100tr';
