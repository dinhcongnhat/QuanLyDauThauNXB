'use client';

import Link from 'next/link';

export default function DashboardError({ reset }: { reset: () => void }) {
  return (
    <section className="rounded-lg border bg-white p-6" role="alert">
      <h1>Không thể mở trang này</h1>
      <p className="mt-2 text-slate-700">Thử tải lại nội dung hoặc quay về trang tổng quan.</p>
      <div className="mt-4 flex flex-wrap gap-3">
        <button type="button" className="btn-primary" onClick={reset}>Thử lại</button>
        <Link className="btn-secondary" href="/dashboard">Về tổng quan</Link>
      </div>
    </section>
  );
}
