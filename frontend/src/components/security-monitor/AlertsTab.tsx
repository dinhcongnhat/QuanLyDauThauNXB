'use client';

import { Fragment, useEffect, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { Empty, Loading } from '@/components/workflow/ui';
import { request } from '@/lib/api';
import { displayDate } from '@/lib/display-date';
import { Alert, alertLevel, Notice, number, Pager, RULE_NAMES, Stat, WazuhOverview } from './shared';
import { WeekChart } from './WeekChart';

const plain = (text: string) => text.replace(/^QLDT: /, '');
const BLANK = { q: '', group: 'qldt', level: '', from: '', to: '' };
type Reply = { items: Alert[]; total: number; page: number; limit: number; reach: number };

export function AlertsTab({ overview, refresh }: { overview: WazuhOverview; refresh: number }) {
  const [filter, setFilter] = useState(BLANK);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Reply | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState('');
  const query = new URLSearchParams(Object.entries(filter).filter(([, value]) => value)).toString();
  const ready = overview.installed && overview.connected;

  useEffect(() => {
    if (!ready) return;
    let live = true;
    const timer = setTimeout(() => request<Reply>(`/security-monitor/alerts?${query}&page=${page}`).then((value) => { if (live) { setData(value); setError(''); } }).catch((failure) => { if (live) setError(failure.message); }), 300);
    return () => { live = false; clearTimeout(timer); };
  }, [query, page, refresh, ready]);
  const change = (patch: Partial<typeof BLANK>) => { setFilter({ ...filter, ...patch }); setPage(1); setOpen(''); };

  if (!overview.installed) return <Notice title="Chưa nối với Wazuh">Hệ thống vẫn ghi đủ nhật ký ở mục Nhật ký vận hành. Để có cảnh báo tự động, người quản trị máy chủ cài Wazuh theo hướng dẫn trong thư mục deploy/dlp.</Notice>;
  if (!overview.connected) return <Notice tone="warning" title="Không kết nối được Wazuh">Cảnh báo cũ vẫn nằm trong Wazuh. Trang tự thử lại sau mỗi 30 giây. Nếu kéo dài, hãy kiểm tra các dịch vụ Wazuh trên máy chủ.</Notice>;
  const { day, days = [], users = [], rules = [] } = overview;
  return (
    <div className="space-y-5">
      {!overview.healthy && <Notice tone="warning" title="Kho dữ liệu Wazuh đang gặp lỗi">Cảnh báo có thể thiếu. Hãy kiểm tra dung lượng ổ cứng của máy chủ.</Notice>}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Mức cao, 24 giờ qua" value={number(day?.high)} alarm={!!day?.high} hint="Cần xem ngay" />
        <Stat label="Mức vừa, 24 giờ qua" value={number(day?.middle)} hint="Nên xem trong ngày" />
        <Stat label="Mọi cảnh báo, 24 giờ qua" value={number(day?.total)} hint="Gồm cả lượt mở và tải tệp thường" />
        <Stat label="Nhật ký của hệ thống, lần cuối" value={overview.lastAppAt ? displayDate(overview.lastAppAt, 'HH:mm') : 'Chưa có'} hint={overview.lastAppAt ? displayDate(overview.lastAppAt, 'dd/MM/yyyy') : 'Wazuh chưa nhận dòng nào từ hệ thống'} />
      </div>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <WeekChart days={days} />
        <section aria-label="Cần chú ý" className="surface-card space-y-4 p-4 text-sm">
          <div><h2 className="text-base font-semibold">Cần chú ý trong bảy ngày</h2><p className="text-xs text-[#667085]">Chỉ tính mức vừa và cao</p></div>
          {rules.length ? <ul className="space-y-1">{rules.map((item) => <li key={item.id}><button type="button" className="flex w-full justify-between gap-3 rounded-md px-2 py-1 text-left hover:bg-[#F7F7F8]" onClick={() => change({ q: item.id, group: '' })}><span>{RULE_NAMES[item.id] || `Luật ${item.id}`}</span><b className="tabular-nums">{number(item.count)}</b></button></li>)}</ul> : <p className="text-[#667085]">Không có gì.</p>}
          {users.length > 0 && <div><h3 className="font-semibold">Theo tài khoản</h3><ul className="mt-1 space-y-1">{users.map((item) => <li key={item.email}><button type="button" className="flex w-full justify-between gap-3 rounded-md px-2 py-1 text-left hover:bg-[#F7F7F8]" onClick={() => change({ q: item.email, level: '7' })}><span className="min-w-0 truncate">{item.email}</span><b className="tabular-nums">{number(item.count)}</b></button></li>)}</ul></div>}
        </section>
      </div>
      <section aria-label="Bộ lọc" className="surface-card grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <input type="search" className="input-field sm:col-span-2" aria-label="Tìm cảnh báo" placeholder="Email, địa chỉ IP, đường dẫn hoặc nội dung" value={filter.q} onChange={(event) => change({ q: event.target.value })} />
        <select className="input-field" aria-label="Nguồn cảnh báo" value={filter.group} onChange={(event) => change({ group: event.target.value })}><option value="qldt">Từ hệ thống đấu thầu</option><option value="sensitive">Dữ liệu nhạy cảm</option><option value="other">Từ máy chủ và mạng</option><option value="">Mọi nguồn</option></select>
        <select className="input-field" aria-label="Mức cảnh báo" value={filter.level} onChange={(event) => change({ level: event.target.value })}><option value="">Mọi mức</option><option value="7">Vừa và cao</option><option value="10">Chỉ mức cao</option></select>
        <label className="flex items-center gap-2 text-sm">Từ<input type="date" className="input-field" value={filter.from} max={filter.to || undefined} onChange={(event) => change({ from: event.target.value })} /></label>
        <label className="flex items-center gap-2 text-sm">Đến<input type="date" className="input-field" value={filter.to} min={filter.from || undefined} onChange={(event) => change({ to: event.target.value })} /></label>
      </section>
      {error ? <Notice tone="warning" title={error} /> : !data ? <Loading /> : !data.items.length ? <Empty>Không có cảnh báo nào khớp.<button type="button" className="ml-1 font-semibold text-primary-800 underline" onClick={() => { setFilter(BLANK); setPage(1); }}>Bỏ bộ lọc</button></Empty> : (
        <section aria-label="Danh sách cảnh báo" className="surface-card overflow-x-auto">
          <table className="w-full min-w-[820px] text-sm"><thead><tr>{['Thời gian', 'Mức', 'Cảnh báo', 'Người', 'Địa chỉ IP'].map((label) => <th key={label} className="px-4 py-2.5 text-left">{label}</th>)}</tr></thead>
            <tbody>{data.items.map((row) => { const shown = open === row.id; const [label, tone] = alertLevel(row.level); return (
              <Fragment key={row.id}>
                <tr className={shown ? 'bg-[#F7F7F8]' : ''}>
                  <td className="whitespace-nowrap px-4 py-2.5 align-top tabular-nums"><button type="button" aria-expanded={shown} aria-label={`Chi tiết: ${row.description}`} className="inline-flex items-center gap-1" onClick={() => setOpen(shown ? '' : row.id)}>{shown ? <ChevronDown className="h-4 w-4 text-[#667085]" /> : <ChevronRight className="h-4 w-4 text-[#667085]" />}{displayDate(row.at, 'dd/MM/yyyy HH:mm:ss')}</button></td>
                  <td className="whitespace-nowrap px-4 py-2.5 align-top"><span className={tone}>{label}</span></td>
                  <td className="max-w-[440px] break-words px-4 py-2.5 align-top"><span className="font-medium">{RULE_NAMES[row.rule] || plain(row.description)}</span>{row.sensitive && <span className="block text-[#667085]">{row.sensitive}</span>}</td>
                  <td className="px-4 py-2.5 align-top">{row.user || row.email || '—'}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 align-top tabular-nums">{row.ip || '—'}</td>
                </tr>
                {shown && <tr className="bg-[#F7F7F8]"><td colSpan={5} className="px-4 pb-4 pl-9"><dl className="grid gap-x-4 gap-y-1 sm:grid-cols-[160px_minmax(0,1fr)]">
                  {([['Nội dung', plain(row.description)], ['Tài khoản', row.email], ['Tệp', row.files], ['Đường dẫn', row.path], ['Số lần lặp lại', row.repeated], ['Máy', row.agent], ['Luật Wazuh', `${row.rule}, mức ${row.level}`]] as Array<[string, unknown]>).filter(([, value]) => value !== null && value !== undefined && value !== '').map(([name, value]) => <Fragment key={name}><dt className="text-[#667085]">{name}</dt><dd className="break-all">{String(value)}</dd></Fragment>)}
                </dl></td></tr>}
              </Fragment>); })}</tbody></table>
          <Pager page={page} limit={data.limit} total={data.total} reach={data.reach} unit="cảnh báo" onChange={(next) => { setPage(next); setOpen(''); }} />
        </section>
      )}
    </div>
  );
}
