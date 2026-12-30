'use client';

import { Fragment, useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, ScanSearch, SlidersHorizontal } from 'lucide-react';
import toast from 'react-hot-toast';
import { Empty, Loading, ReasonDialog } from '@/components/workflow/ui';
import { request } from '@/lib/api';
import { displayDate } from '@/lib/display-date';
import { RulesPanel } from './RulesPanel';
import { DATA_LEVEL, DlpOverview, Item, Notice, number, Pager, Stat } from './shared';

const BLANK = { q: '', level: '', status: 'NEW' };
const STATUS: Record<Item['status'], [string, string]> = { NEW: ['Chưa xem', 'status-processing'], CONFIRMED: ['Đã xác nhận', 'status-approved'], FALSE_POSITIVE: ['Báo nhầm', 'status-neutral'] };
const NOTE: Record<string, string> = { UNREADABLE: 'Không đọc được chữ trong tệp (ảnh, bản quét hoặc tệp có mật khẩu)', TOO_LARGE: 'Tệp quá lớn', ERROR: 'Lỗi khi dò, sẽ dò lại ở lượt sau', TRUNCATED: 'Tệp dài, chỉ dò phần đầu' };
type Reply = { items: Item[]; total: number; page: number; limit: number };

export function DataTab({ overview, refresh, reload }: { overview: DlpOverview; refresh: number; reload: () => void }) {
  const [filter, setFilter] = useState(BLANK);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Reply | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState('');
  const [rules, setRules] = useState(false);
  const [wrong, setWrong] = useState<Item | null>(null);
  const [busy, setBusy] = useState(false);
  const [local, setLocal] = useState(0);
  const query = new URLSearchParams(Object.entries(filter).filter(([, value]) => value)).toString();
  const { scan } = overview;
  const running = scan?.status === 'RUNNING';

  useEffect(() => {
    if (!overview.installed) return;
    let live = true;
    const timer = setTimeout(() => request<Reply>(`/security-monitor/items?${query}&page=${page}`).then((value) => { if (live) { setData(value); setError(''); } }).catch((failure) => { if (live) setError(failure.message); }), 300);
    return () => { live = false; clearTimeout(timer); };
  }, [query, page, refresh, local, overview.installed, scan?.finishedAt]);
  const change = (patch: Partial<typeof BLANK>) => { setFilter({ ...filter, ...patch }); setPage(1); setOpen(''); };
  const review = async (item: Item, status: Item['status'], note?: string) => {
    setBusy(true);
    try { await request(`/security-monitor/items/${item.id}/review`, { method: 'POST', body: JSON.stringify({ status, note }) }); toast.success('Đã ghi nhận'); setWrong(null); setLocal((value) => value + 1); reload(); }
    catch (failure: any) { toast.error(failure.message); } finally { setBusy(false); }
  };
  const start = async () => { setBusy(true); try { await request('/security-monitor/scans', { method: 'POST' }); toast.success('Đã bắt đầu dò'); } catch (failure: any) { toast.error(failure.message); } finally { setBusy(false); reload(); } };

  if (!overview.installed) return <Notice title="Chưa nối với OpenDLP">Người quản trị máy chủ cài OpenDLP theo hướng dẫn trong thư mục deploy/dlp. Sau đó hệ thống tự dò số căn cước, tài khoản ngân hàng, mật khẩu và dấu mật trong kho tệp.</Notice>;
  return (
    <div className="space-y-5">
      {!overview.engine && <Notice tone="warning" title="Máy dò OpenDLP đang tắt">Kết quả cũ vẫn xem được. Tệp mới chưa được dò cho tới khi máy dò chạy lại.</Notice>}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Tệp rất nhạy cảm" value={number(overview.levels[3])} alarm={!!overview.levels[3]} hint="Căn cước, hộ chiếu, thẻ, mật khẩu, dấu mật" />
        <Stat label="Tệp nhạy cảm" value={number(overview.levels[2])} hint="Tài khoản ngân hàng, bảo hiểm xã hội" />
        <Stat label="Chưa xem" value={number(overview.open)} hint="Cần xác nhận hoặc đánh dấu báo nhầm" />
        <Stat label="Chưa đọc được" value={number(overview.unread)} hint={<button type="button" className="underline" onClick={() => change({ ...BLANK, status: 'UNREAD' })}>Xem các tệp này</button>} />
      </div>
      <section aria-label="Lượt dò" className="surface-card flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
        <div>
          <p className="font-semibold">{!scan ? 'Chưa dò lần nào' : running ? `Đang dò: ${number(scan.scanned + scan.skipped + scan.failed)}/${number(scan.total)} tệp` : scan.status === 'FAILED' ? `Lượt dò lúc ${displayDate(scan.startedAt, 'HH:mm dd/MM/yyyy')} bị dừng` : `Dò xong lúc ${displayDate(scan.finishedAt || scan.startedAt, 'HH:mm dd/MM/yyyy')}`}</p>
          <p className="text-[#667085]">{scan && !running && (scan.status === 'FAILED' ? `${scan.error}. ` : `${number(scan.total)} tệp và biểu mẫu, ${number(scan.scanned)} mới hoặc vừa đổi${scan.failed ? `, ${number(scan.failed)} lỗi` : ''}. `)}{overview.scanMinutes ? `Tự dò mỗi ${overview.scanMinutes} phút.` : 'Đang tắt tự dò.'}</p>
        </div>
        <div className="flex gap-2"><button type="button" className="btn-neutral disabled:opacity-50" disabled={!overview.engine} onClick={() => setRules(true)}><SlidersHorizontal className="h-4 w-4" />Loại dữ liệu cần dò</button><button type="button" className="btn-primary disabled:opacity-50" disabled={busy || running || !overview.engine} onClick={start}><ScanSearch className="h-4 w-4" />{running ? 'Đang dò…' : 'Dò ngay'}</button></div>
      </section>
      <section aria-label="Bộ lọc" className="surface-card grid gap-3 p-4 sm:grid-cols-3">
        <input type="search" className="input-field" aria-label="Tìm tệp" placeholder="Tên tệp" value={filter.q} onChange={(event) => change({ q: event.target.value })} />
        <select className="input-field" aria-label="Tình trạng" value={filter.status} onChange={(event) => change({ status: event.target.value })}><option value="">Mọi tình trạng</option><option value="NEW">Chưa xem</option><option value="CONFIRMED">Đã xác nhận</option><option value="FALSE_POSITIVE">Báo nhầm</option><option value="UNREAD">Tệp chưa đọc được</option></select>
        <select className="input-field disabled:opacity-50" aria-label="Mức nhạy cảm" disabled={filter.status === 'UNREAD'} value={filter.level} onChange={(event) => change({ level: event.target.value })}><option value="">Nhạy cảm trở lên</option><option value="3">Rất nhạy cảm</option><option value="2">Nhạy cảm</option><option value="1">Ít nhạy cảm</option></select>
      </section>
      {error ? <Notice tone="warning" title={error} /> : !data ? <Loading /> : !data.items.length ? <Empty>{scan ? 'Không có tệp nào khớp.' : 'Bấm "Dò ngay" để dò lần đầu.'}</Empty> : (
        <section aria-label="Tệp có dữ liệu nhạy cảm" className="surface-card overflow-x-auto">
          <table className="w-full min-w-[880px] text-sm"><thead><tr>{['Tệp', 'Mức', 'Tìm thấy', 'Dự án', 'Người lập', 'Tình trạng'].map((label) => <th key={label} className="px-4 py-2.5 text-left">{label}</th>)}</tr></thead>
            <tbody>{data.items.map((item) => { const shown = open === item.id; const unread = !!item.note && item.note !== 'TRUNCATED'; return (
              <Fragment key={item.id}>
                <tr className={shown ? 'bg-[#F7F7F8]' : ''}>
                  <td className="max-w-[320px] px-4 py-2.5 align-top"><button type="button" aria-expanded={shown} aria-label={`Chi tiết: ${item.name}`} className="flex items-start gap-1 text-left font-medium" onClick={() => setOpen(shown ? '' : item.id)}>{shown ? <ChevronDown className="mt-0.5 h-4 w-4 shrink-0 text-[#667085]" /> : <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-[#667085]" />}<span className="break-all">{item.name}</span></button></td>
                  <td className="whitespace-nowrap px-4 py-2.5 align-top">{unread ? '—' : <span className={DATA_LEVEL[item.level][1]}>{DATA_LEVEL[item.level][0]}</span>}</td>
                  <td className="max-w-[280px] px-4 py-2.5 align-top">{unread ? NOTE[item.note!] : item.findings.map((found) => found.label).join(', ')}</td>
                  <td className="max-w-[200px] px-4 py-2.5 align-top">{item.project || '—'}</td>
                  <td className="px-4 py-2.5 align-top">{item.owner || '—'}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 align-top">{unread ? '—' : <span className={STATUS[item.status][1]}>{STATUS[item.status][0]}</span>}</td>
                </tr>
                {shown && <tr className="bg-[#F7F7F8]"><td colSpan={6} className="space-y-3 px-4 pb-4 pl-9">
                  {item.findings.length > 0 && <ul className="space-y-1">{item.findings.map((found) => <li key={found.code}><b>{found.label}</b>: {number(found.count)} chỗ{found.samples.length > 0 && <>, ví dụ <code className="break-all">{found.samples.join(' · ')}</code></>}</li>)}</ul>}
                  <p className="text-[#667085]">Dò lúc {displayDate(item.scannedAt, 'HH:mm dd/MM/yyyy')}.{item.note ? ` ${NOTE[item.note] || ''}.` : ''} {item.findings.length > 0 && 'Số liệu đã che, hệ thống không lưu bản đầy đủ.'}</p>
                  {item.status !== 'NEW' && <p>{STATUS[item.status][0]} bởi {item.reviewer || 'tài khoản đã xóa'}{item.reviewedAt && ` lúc ${displayDate(item.reviewedAt, 'HH:mm dd/MM/yyyy')}`}{item.reviewNote && `: ${item.reviewNote}`}</p>}
                  {!unread && <div className="flex flex-wrap gap-2">
                    {item.status !== 'CONFIRMED' && <button type="button" className="btn-secondary" disabled={busy} onClick={() => review(item, 'CONFIRMED')}>Xác nhận có dữ liệu nhạy cảm</button>}
                    {item.status !== 'FALSE_POSITIVE' && <button type="button" className="btn-neutral" disabled={busy} onClick={() => setWrong(item)}>Báo nhầm</button>}
                    {item.status !== 'NEW' && <button type="button" className="btn-neutral" disabled={busy} onClick={() => review(item, 'NEW')}>Đưa về chưa xem</button>}
                  </div>}
                </td></tr>}
              </Fragment>); })}</tbody></table>
          <Pager page={page} limit={data.limit} total={data.total} unit="tệp" onChange={(next) => { setPage(next); setOpen(''); }} />
        </section>
      )}
      {rules && <RulesPanel onClose={() => setRules(false)} />}
      {wrong && <ReasonDialog title="Đánh dấu báo nhầm" confirm="Đánh dấu" onClose={() => setWrong(null)} onConfirm={(reason) => review(wrong, 'FALSE_POSITIVE', reason)}><p className="text-sm text-[#475467]">Lượt tải tệp &quot;{wrong.name}&quot; sẽ không còn báo động. Nếu tệp có thêm loại dữ liệu mới thì phải xem lại.</p></ReasonDialog>}
    </div>
  );
}
