-- Chỉ thêm giá trị mới cho loại dự án "Gói thầu dưới 100 triệu".
-- Không sửa hay xóa THAU_SACH, THAU_THIET_BI và dữ liệu đang dùng hai giá trị đó.
ALTER TYPE "ProcurementType" ADD VALUE IF NOT EXISTS 'DUOI_100TR';
