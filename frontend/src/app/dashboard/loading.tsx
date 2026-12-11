export default function DashboardLoading() {
  return (
    <div className="flex min-h-40 items-center justify-center gap-3 text-sm text-slate-600" role="status">
      <span aria-hidden="true" className="h-5 w-5 rounded-full border-2 border-primary-100 border-t-primary-700 motion-safe:animate-spin" />
      Đang tải trang…
    </div>
  );
}
