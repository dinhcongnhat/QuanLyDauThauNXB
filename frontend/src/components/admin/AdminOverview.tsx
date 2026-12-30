'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ArrowRight, CircleCheck, CircleHelp, RefreshCw } from 'lucide-react';
import { adminNavigation } from '@/lib/admin-navigation';
import { api, request } from '@/lib/api';
import { displayDate } from '@/lib/display-date';
import type { LegalDocumentListResponse } from '@/lib/legal-document-api';

const numberFormat = new Intl.NumberFormat('vi-VN');

async function readOverview() {
  const [users, roles, permissions, library, health] = await Promise.all([
    api.getUsers(1, 5).catch(() => null),
    api.getRoles().catch(() => null),
    api.getAllPermissions().catch(() => null),
    request<LegalDocumentListResponse>('/legal-documents?page=1&limit=1').catch(() => null),
    request<{ status: string; database: string }>('/health', { signal: AbortSignal.timeout(8_000) }).catch(() => null),
  ]);
  return {
    users,
    roles,
    permissions,
    library,
    databaseReady: health?.status === 'ok' && health.database === 'ok',
    checkedAt: new Date().toISOString(),
  };
}

export function AdminOverview() {
  const [overview, setOverview] = useState<Awaited<ReturnType<typeof readOverview>> | null>(null);
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let cancelled = false;
    void readOverview().then((result) => {
      if (cancelled) return;
      setOverview(result);
      setLoading(false);
    });
    return () => { cancelled = true; };
  }, [refresh]);

  const metrics = [
    { label: 'Tổng tài khoản', value: overview?.users?.pagination.total },
    { label: 'Vai trò đang hoạt động', value: overview?.roles?.filter((role) => role.isActive).length },
    { label: 'Quyền đang áp dụng', value: overview?.permissions?.filter((permission) => permission.isActive).length },
    { label: 'Văn bản pháp lý', value: overview?.library?.pagination.total },
  ];
  const dataError = overview && metrics.some(({ value }) => value == null);
  const databaseReady = overview?.databaseReady;

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-x-8 gap-y-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-heading font-bold text-slate-950">Tổng quan quản trị</h1>
          <p className="mt-1 text-sm text-slate-600">Theo dõi tài khoản, phân quyền và thư viện văn bản pháp lý.</p>
        </div>
        <button
          type="button"
          className="btn-neutral w-full bg-white disabled:cursor-wait sm:w-auto"
          disabled={loading}
          onClick={() => {
            setLoading(true);
            setRefresh((current) => current + 1);
          }}
        >
          <RefreshCw aria-hidden="true" className={`size-4 ${loading ? 'motion-safe:animate-spin' : ''}`} />
          Làm mới dữ liệu
        </button>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm" role="status">
        <div className="flex items-center gap-2 font-semibold">
          {databaseReady ? (
            <CircleCheck aria-hidden="true" className="size-[18px] shrink-0 text-emerald-700" />
          ) : (
            <CircleHelp aria-hidden="true" className="size-[18px] shrink-0 text-slate-600" />
          )}
          <span className="text-slate-900">
            {loading ? 'Đang kiểm tra hệ thống…' : databaseReady ? 'Cơ sở dữ liệu sẵn sàng' : 'Chưa xác nhận được kết nối cơ sở dữ liệu'}
          </span>
        </div>
        {overview && (
          <span className="text-slate-600">
            Kiểm tra lúc <time dateTime={overview.checkedAt}>{displayDate(overview.checkedAt, 'HH:mm · dd/MM/yyyy')}</time>
          </span>
        )}
      </div>

      {dataError && !loading && (
        <p className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900" role="alert">
          Một số số liệu chưa tải được. Bạn có thể dùng nút Làm mới dữ liệu để thử lại.
        </p>
      )}

      <section aria-label="Số liệu quản trị" aria-busy={loading} className="overflow-hidden rounded-lg border border-slate-200 border-t-2 border-t-primary-700 bg-white">
        <dl className="grid grid-cols-2 divide-slate-200 lg:grid-cols-4">
          {metrics.map(({ label, value }) => (
            <div key={label} className="flex min-w-0 flex-col-reverse gap-1.5 border-slate-200 px-4 py-4 even:border-l max-lg:[&:nth-child(n+3)]:border-t sm:px-5 lg:[&:not(:first-child)]:border-l">
              <dt className="text-sm font-medium leading-snug text-slate-600">{label}</dt>
              <dd className="text-heading font-bold tabular-nums text-slate-950">
                {value == null ? '—' : numberFormat.format(value)}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.8fr)_minmax(0,1fr)]">
        <section aria-labelledby="recent-accounts-title" className="min-w-0 overflow-hidden rounded-lg border border-slate-200 bg-white">
          <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-4 sm:px-5">
            <h2 id="recent-accounts-title" className="text-base font-semibold text-slate-950">Tài khoản mới nhất</h2>
            <Link href="/dashboard/quan-ly/nguoi-dung" className="inline-flex items-center gap-1.5 rounded-sm text-sm font-semibold text-primary-800 hover:underline focus-visible:outline-2">
              Xem danh sách <ArrowRight aria-hidden="true" className="size-4" />
            </Link>
          </header>
          {overview?.users?.users.length ? (
            <ul className="divide-y divide-slate-100">
              {overview.users.users.map((user) => (
                <li key={user.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 px-4 py-3 sm:px-5">
                  <div className="min-w-0">
                    <p className="break-words text-sm font-semibold text-slate-900">{user.name}</p>
                    <p className="break-all text-sm text-slate-600">{user.email}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm sm:justify-end">
                    <span className={`rounded px-2 py-0.5 font-medium ${user.role === 'ADMIN' ? 'bg-primary-100 text-primary-900' : 'bg-slate-100 text-slate-700'}`}>
                      {user.position || (user.role === 'ADMIN' ? 'Quản trị viên' : user.isContractor ? 'Nhà thầu' : 'Người dùng')}
                    </span>
                    {user.createdAt && (
                      <time dateTime={user.createdAt} className="tabular-nums text-slate-600">
                        {displayDate(user.createdAt, 'dd/MM/yyyy')}
                      </time>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-4 py-6 text-sm text-slate-600 sm:px-5">
              {loading ? 'Đang tải tài khoản…' : overview?.users ? 'Chưa có tài khoản để hiển thị.' : 'Không thể tải danh sách tài khoản.'}
            </p>
          )}
        </section>

        <section aria-labelledby="admin-shortcuts-title" className="overflow-hidden rounded-lg border border-slate-200 bg-white">
          <header className="border-b border-slate-200 px-4 py-4 sm:px-5">
            <h2 id="admin-shortcuts-title" className="text-base font-semibold text-slate-950">Thao tác nhanh</h2>
          </header>
          <ul className="divide-y divide-slate-100">
            {adminNavigation.map(({ href, label, description, icon: ShortcutIcon }) => (
              <li key={href}>
                <Link
                  href={href}
                  aria-label={label}
                  className="group grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-4 py-3.5 hover:bg-primary-50 focus-visible:outline-2 focus-visible:outline-offset-[-2px] sm:px-5"
                >
                  <ShortcutIcon aria-hidden="true" className="size-5 text-primary-800" />
                  <div>
                    <p className="text-sm font-semibold text-slate-900 group-hover:text-primary-900">{label}</p>
                    <p className="mt-0.5 text-sm leading-snug text-slate-600">{description}</p>
                  </div>
                  <ArrowRight aria-hidden="true" className="size-4 text-slate-500" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
