'use client';

import { Fragment, useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, Download, RefreshCw } from 'lucide-react';
import toast from 'react-hot-toast';
import { Empty, Loading } from '@/components/workflow/ui';
import { request } from '@/lib/api';
import { displayDate } from '@/lib/display-date';
import { saveFile } from '@/lib/workflow-api';

interface Row { source: string; id: string; at: string; actor: string | null; action: string; summary: string | null; project: string | null; objectId: string | null; level: string; ip: string | null; details: Record<string, any> | null }
interface Options { sources: Array<{ code: string; label: string }>; users: Array<{ id: string; name: string; email: string }>; projects: Array<{ id: string; tenDuAn: string }> }
const BLANK = { q: '', source: '', userId: '', projectId: '', level: '', from: '', to: '' };
const LEVEL: Record<string, [string, string]> = { info: ['Bình thường', 'status-neutral'], warning: ['Bị từ chối', 'status-pending'], error: ['Lỗi', 'status-rejected'] };
const DETAIL: Record<string, string> = {
  status: 'Mã trả lời', durationMs: 'Thời gian xử lý (ms)', route: 'Đường dẫn', userAgent: 'Trình duyệt', fields: 'Ô đã gửi', files: 'Tệp', action: 'Thao tác', code: 'Mã lỗi', step: 'Bước', from: 'Từ trạng thái', to: 'Sang trạng thái',
  payload: 'Nội dung', target: 'Đối tượng', after: 'Sau khi đổi', fromVersion: 'Từ phiên bản', toVersion: 'Sang phiên bản', eventType: 'Loại sự kiện', device: 'Thiết bị', alertType: 'Loại cảnh báo',
  file: 'Lấy tệp', sensitive: 'Dữ liệu nhạy cảm trong tệp', sensitive_level: 'Mức nhạy cảm',
};
const WORDS: Record<string, string> = { VIEW: 'Mở xem', DOWNLOAD: 'Tải về' };
const text = (value: any): string => (typeof value === 'string' && WORDS[value] ? WORDS[value] : Array.isArray(value) && value.every((item) => typeof item !== 'object') ? value.join(', ') : typeof value === 'object' ? JSON.stringify(value, null, 2) : String(value));
const LIMIT = 50;

export default function OperationLogPage() {
  const [filter, setFilter] = useState(BLANK);
  const [page, setPage] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const [data, setData] = useState<{ items: Row[]; total: number } | null>(null);
  const [options, setOptions] = useState<Options>({ sources: [], users: [], projects: [] });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState('');
  const [exporting, setExporting] = useState(false);
  const query = new URLSearchParams(Object.entries(filter).filter(([, value]) => value)).toString();

  useEffect(() => { request<Options>('/operation-logs/options').then(setOptions).catch((failure) => toast.error(failure.message)); }, []);
  useEffect(() => {
    let live = true;
    const timer = setTimeout(() => {
      setLoading(true); setError('');
      request<{ items: Row[]; total: number }>(`/operation-logs?${query}&page=${page}&limit=${LIMIT}`)
        .then((value) => { if (live) setData(value); }).catch((failure) => { if (live) setError(failure.message); }).finally(() => { if (live) setLoading(false); });
    }, 300);
    return () => { live = false; clearTimeout(timer); };
  }, [query, page, refresh]);
  const change = (patch: Partial<typeof BLANK>) => { setFilter({ ...filter, ...patch }); setPage(1); setOpen(''); };
  const pages = Math.max(1, Math.ceil((data?.total || 0) / LIMIT));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h1 className="text-heading font-bold">Nhật ký vận hành</h1><p className="mt-1 text-sm text-[#667085]">Ai đã làm gì, lúc nào, trên hồ sơ nào. Gồm thao tác, phê duyệt, thay đổi mẫu và quy trình, đăng nhập và lỗi hệ thống.</p></div>
        <div className="flex gap-2"><button type="button" className="btn-neutral" onClick={() => setRefresh(refresh + 1)}><RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />Tải lại</button>
          <button type="button" className="btn-secondary disabled:opacity-50" disabled={exporting || !data?.total} onClick={async () => { setExporting(true); try { await saveFile(`/operation-logs/export?${query}`); } catch (failure: any) { toast.error(failure.message); } finally { setExporting(false); } }}><Download className="h-4 w-4" />{exporting ? 'Đang xuất…' : 'Xuất Excel (CSV)'}</button></div>
      </div>
      <section aria-label="Bộ lọc" className="surface-card grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <input type="search" className="input-field sm:col-span-2" aria-label="Tìm trong nhật ký" placeholder="Tìm theo thao tác, tên người, hồ sơ hoặc nội dung" value={filter.q} onChange={(event) => change({ q: event.target.value })} />
        <select className="input-field" aria-label="Loại nhật ký" value={filter.source} onChange={(event) => change({ source: event.target.value })}><option value="">Mọi loại</option>{options.sources.map((item) => <option key={item.code} value={item.code}>{item.label}</option>)}</select>
        <select className="input-field" aria-label="Mức" value={filter.level} onChange={(event) => change({ level: event.target.value })}><option value="">Mọi mức</option><option value="problem">Chỉ lỗi và bị từ chối</option></select>
        <select className="input-field" aria-label="Người thực hiện" value={filter.userId} onChange={(event) => change({ userId: event.target.value })}><option value="">Mọi người</option>{options.users.map((item) => <option key={item.id} value={item.id}>{item.name} ({item.email})</option>)}</select>
        <select className="input-field" aria-label="Dự án" value={filter.projectId} onChange={(event) => change({ projectId: event.target.value })}><option value="">Mọi dự án</option>{options.projects.map((item) => <option key={item.id} value={item.id}>{item.tenDuAn}</option>)}</select>
        <label className="flex items-center gap-2 text-sm">Từ<input type="date" className="input-field" value={filter.from} max={filter.to || undefined} onChange={(event) => change({ from: event.target.value })} /></label>
        <label className="flex items-center gap-2 text-sm">Đến<input type="date" className="input-field" value={filter.to} min={filter.from || undefined} onChange={(event) => change({ to: event.target.value })} /></label>
      </section>
      {error ? <div role="alert" className="surface-card p-6 text-center text-sm text-[#B42318]"><p>{error}</p><button type="button" className="btn-secondary mt-3" onClick={() => setRefresh(refresh + 1)}>Thử lại</button></div> : !data ? <Loading /> : !data.items.length ? <Empty>Không có dòng nhật ký nào khớp.{query && <button type="button" className="ml-1 font-semibold text-primary-800 underline" onClick={() => { setFilter(BLANK); setPage(1); }}>Bỏ bộ lọc</button>}</Empty> : (
        <section aria-label="Nhật ký" className="surface-card overflow-x-auto">
          <table className="w-full min-w-[860px] text-sm"><thead><tr>{['Thời gian', 'Người thực hiện', 'Thao tác', 'Dự án', 'Loại', 'Mức'].map((label) => <th key={label} className="px-4 py-2.5 text-left">{label}</th>)}</tr></thead>
            <tbody>{data.items.map((row) => { const key = `${row.source}:${row.id}`; const shown = open === key; return (
              <Fragment key={key}>
                <tr className={shown ? 'bg-[#F7F7F8]' : ''}>
                  <td className="whitespace-nowrap px-4 py-2.5 align-top tabular-nums"><button type="button" aria-expanded={shown} aria-label={`Chi tiết: ${row.action}`} className="inline-flex items-center gap-1" onClick={() => setOpen(shown ? '' : key)}>{shown ? <ChevronDown className="h-4 w-4 text-[#667085]" /> : <ChevronRight className="h-4 w-4 text-[#667085]" />}{displayDate(row.at, 'dd/MM/yyyy HH:mm:ss')}</button></td>
                  <td className="px-4 py-2.5 align-top">{row.actor || 'Hệ thống hoặc chưa đăng nhập'}</td>
                  <td className="max-w-[420px] px-4 py-2.5 align-top"><span className="font-medium">{row.action}</span>{row.summary && <span className="block break-words text-[#667085]">{row.summary}</span>}</td>
                  <td className="max-w-[220px] px-4 py-2.5 align-top">{row.project || '—'}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 align-top">{options.sources.find((item) => item.code === row.source)?.label || row.source}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 align-top"><span className={(LEVEL[row.level] || LEVEL.info)[1]}>{(LEVEL[row.level] || [row.level])[0]}</span></td>
                </tr>
                {shown && <tr className="bg-[#F7F7F8]"><td colSpan={6} className="px-4 pb-4 pl-9"><dl className="grid gap-x-4 gap-y-1 sm:grid-cols-[180px_minmax(0,1fr)]">
                  {([['Mã đối tượng', row.objectId], ['Địa chỉ IP', row.ip], ...Object.entries(row.details || {}).map(([name, value]) => [DETAIL[name] || name, value])] as Array<[string, any]>).filter(([, value]) => value !== null && value !== undefined && value !== '' && !(typeof value === 'object' && !Object.keys(value).length)).map(([name, value]) => <Fragment key={name}><dt className="text-[#667085]">{name}</dt><dd className="whitespace-pre-wrap break-all">{text(value)}</dd></Fragment>)}
                </dl></td></tr>}
              </Fragment>); })}</tbody></table>
          <div className="flex items-center justify-between border-t px-4 py-3 text-sm"><span>Trang {page}/{pages} · {data.total.toLocaleString('vi-VN')} dòng</span><span className="flex gap-2"><button type="button" className="btn-neutral disabled:opacity-50" disabled={page <= 1} onClick={() => setPage(page - 1)}>Trước</button><button type="button" className="btn-neutral disabled:opacity-50" disabled={page >= pages} onClick={() => setPage(page + 1)}>Sau</button></span></div>
        </section>
      )}
    </div>
  );
}
