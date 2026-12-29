'use client';

import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Search, ShieldAlert } from 'lucide-react';
import toast from 'react-hot-toast';
import { api } from '@/lib/api';
import { useAuthStore } from '@/lib/store';
import { SecurityAuditLog } from '@/lib/types';
import { displayDate } from '@/lib/display-date';

const severityBadge: Record<string, string> = {
  info: 'bg-slate-100 text-slate-700',
  warning: 'bg-amber-100 text-amber-800',
  crit: 'bg-red-100 text-red-700',
};

const eventTypeLabel: Record<string, string> = {
  ACCESS: 'Truy cập',
  ACCOUNT: 'Tài khoản',
  ALERT: 'Cảnh báo',
};

export default function SecurityAuditLogsPage() {
  const { user } = useAuthStore();
  const [logs, setLogs] = useState<SecurityAuditLog[]>([]);
  const [pagination, setPagination] = useState({ total: 0, page: 1, limit: 30, totalPages: 1 });
  const [loading, setLoading] = useState(true);
  const [eventType, setEventType] = useState('');
  const [action, setAction] = useState('');
  const [targetAccount, setTargetAccount] = useState('');
  const [page, setPage] = useState(1);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getSecurityAuditLogs({
        page,
        limit: 30,
        eventType: eventType || undefined,
        action: action.trim() || undefined,
        targetAccount: targetAccount.trim() || undefined,
      });
      setLogs(res.logs || []);
      setPagination(res.pagination || { total: 0, page: 1, limit: 30, totalPages: 1 });
    } catch (err: any) {
      toast.error(err.message || 'Không thể tải nhật ký bảo mật');
    } finally {
      setLoading(false);
    }
  }, [page, eventType, action, targetAccount]);

  useEffect(() => {
    if (user?.role === 'ADMIN') {
      loadLogs();
    }
  }, [user?.role, loadLogs]);

  if (user?.role !== 'ADMIN') {
    return <div className="py-20 text-center text-gray-400">Bạn không có quyền truy cập trang này</div>;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-heading font-bold text-[#1F2328]">Nhật ký bảo mật hệ thống</h1>
          <p className="mt-1 text-sm text-[#667085]">
            Lưu trữ tập trung 5 trường nhật ký truy cập và 6 trường cảnh báo sự cố (TCVN 14423:2026 mục 4.9.2.2, lưu giữ 365 ngày).
          </p>
        </div>
        <button
          type="button"
          onClick={loadLogs}
          className="btn-secondary inline-flex items-center gap-2"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Làm mới
        </button>
      </div>

      {/* Filters */}
      <div className="grid gap-3 rounded-xl border border-[#E4E7EC] bg-white p-4 sm:grid-cols-4">
        <div>
          <label className="block text-xs font-medium text-[#475467] mb-1">Loại sự kiện</label>
          <select
            value={eventType}
            onChange={(e) => {
              setEventType(e.target.value);
              setPage(1);
            }}
            className="h-9 w-full rounded-md border border-[#D0D5DD] bg-white px-2.5 text-sm outline-none focus:border-primary-700"
          >
            <option value="">Tất cả loại sự kiện</option>
            <option value="ACCESS">Truy cập (ACCESS)</option>
            <option value="ACCOUNT">Tài khoản (ACCOUNT)</option>
            <option value="ALERT">Cảnh báo (ALERT)</option>
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-[#475467] mb-1">Tài khoản mục tiêu</label>
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#98A2B3]" />
            <input
              type="text"
              value={targetAccount}
              onChange={(e) => {
                setTargetAccount(e.target.value);
                setPage(1);
              }}
              placeholder="email@donvi.vn"
              className="h-9 w-full rounded-md border border-[#D0D5DD] pl-8 pr-2.5 text-sm outline-none focus:border-primary-700"
            />
          </div>
        </div>
        <div>
          <label className="block text-xs font-medium text-[#475467] mb-1">Hành động (action)</label>
          <input
            type="text"
            value={action}
            onChange={(e) => {
              setAction(e.target.value);
              setPage(1);
            }}
            placeholder="auth.login.failed, account..."
            className="h-9 w-full rounded-md border border-[#D0D5DD] px-2.5 text-sm outline-none focus:border-primary-700"
          />
        </div>
        <div className="flex items-end justify-between text-xs text-[#667085] pb-2">
          <span>
            Tổng cộng: <strong className="text-[#1F2328]">{pagination.total}</strong> bản ghi
          </span>
        </div>
      </div>

      {/* Table */}
      <div className="overflow-x-auto rounded-xl border border-[#E4E7EC] bg-white shadow-sm">
        <table className="w-full min-w-[920px] text-sm">
          <thead className="bg-gray-50 text-slate-700">
            <tr>
              <th className="px-3 py-3 text-left">Thời gian</th>
              <th className="px-3 py-3 text-left">Loại / Mức độ</th>
              <th className="px-3 py-3 text-left">Hành động</th>
              <th className="px-3 py-3 text-left">IP nguồn</th>
              <th className="px-3 py-3 text-left">Máy chủ đích</th>
              <th className="px-3 py-3 text-left">Tài khoản</th>
              <th className="px-3 py-3 text-left">Chi tiết / Cảnh báo</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {logs.map((log) => (
              <tr key={log.id} className="hover:bg-gray-50">
                <td className="whitespace-nowrap px-3 py-2.5 font-mono text-xs text-[#475467]">
                  {displayDate(log.occurredAt, 'dd/MM/yyyy HH:mm:ss')}
                </td>
                <td className="whitespace-nowrap px-3 py-2.5">
                  <span className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-medium ${severityBadge[log.severity] || 'bg-slate-100 text-slate-700'}`}>
                    {log.eventType === 'ALERT' && <ShieldAlert className="h-3 w-3" />}
                    {eventTypeLabel[log.eventType] || log.eventType} ({log.severity})
                  </span>
                </td>
                <td className="px-3 py-2.5 font-mono text-xs font-medium text-[#1F2328]">{log.action}</td>
                <td className="whitespace-nowrap px-3 py-2.5 font-mono text-xs text-[#475467]">{log.sourceIp}</td>
                <td className="px-3 py-2.5 font-mono text-xs text-[#475467]">{log.targetHost}</td>
                <td className="px-3 py-2.5 text-xs font-medium text-[#344054]">{log.targetAccount || '—'}</td>
                <td className="max-w-xs truncate px-3 py-2.5 font-mono text-xs text-[#667085]" title={JSON.stringify(log.details || {})}>
                  {log.alertType ? `[${log.alertType}] ` : ''}
                  {log.details ? JSON.stringify(log.details) : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!loading && logs.length === 0 && (
          <div className="py-10 text-center text-sm text-[#667085]">Chưa có bản ghi nhật ký phù hợp bộ lọc</div>
        )}
      </div>

      {/* Pagination */}
      {pagination.totalPages > 1 && (
        <div className="flex items-center justify-between text-sm text-[#475467]">
          <span>
            Trang {pagination.page} / {pagination.totalPages}
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="btn-secondary disabled:opacity-50"
            >
              Trang trước
            </button>
            <button
              type="button"
              disabled={page >= pagination.totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="btn-secondary disabled:opacity-50"
            >
              Trang sau
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
