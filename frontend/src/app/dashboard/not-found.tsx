import Link from 'next/link';

export default function DashboardNotFoundPage() {
  return (
    <div className="flex min-h-[60vh] items-center justify-center p-6">
      <div className="w-full max-w-md rounded-2xl border border-[#E4E7EC] bg-white p-8 text-center shadow-sm">
        <p className="text-sm font-bold uppercase tracking-widest text-primary-700">
          Lỗi 404
        </p>
        <h1 className="mt-2 text-2xl font-bold text-[#1F2328]">
          Không tìm thấy trang
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-[#667085]">
          Trang hoặc hồ sơ bạn đang tìm kiếm không tồn tại hoặc đã bị xóa.
        </p>
        <div className="mt-6 flex justify-center">
          <Link
            href="/dashboard"
            className="inline-flex items-center justify-center rounded-lg bg-primary-700 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-primary-800"
          >
            ← Về trang tổng quan
          </Link>
        </div>
      </div>
    </div>
  );
}
