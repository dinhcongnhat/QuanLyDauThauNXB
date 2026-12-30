'use client';

import { useState } from 'react';
import { number } from './shared';

const COLORS = { serious: '#B42318', other: '#2E78B7' };
const HEIGHT = 132;
const short = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}`;

/** Cảnh báo bảy ngày qua: cột chồng, mức vừa và cao nằm sát đáy để so được giữa các ngày. */
export function WeekChart({ days }: { days: Array<{ date: string; total: number; serious: number }> }) {
  const [shown, setShown] = useState<number | null>(null);
  const top = Math.max(1, ...days.map((day) => day.total));
  const size = (value: number) => (value ? Math.max(3, Math.round((value / top) * HEIGHT)) : 0);
  return (
    <section aria-label="Cảnh báo bảy ngày qua" className="surface-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">Cảnh báo bảy ngày qua</h2>
        <ul className="flex gap-4 text-xs text-[#475467]">{([['Mức vừa và cao', COLORS.serious], ['Mức thấp', COLORS.other]] as const).map(([label, color]) => <li key={label} className="flex items-center gap-1.5"><span aria-hidden className="h-2.5 w-2.5 rounded-sm" style={{ background: color }} />{label}</li>)}</ul>
      </div>
      <div className="mt-4 grid grid-cols-7 border-b border-[#D0D5DD]" style={{ height: HEIGHT + 28 }}>
        {days.map((day, index) => { const other = day.total - day.serious; return (
          <button key={day.date} type="button" aria-label={`${short(day.date)}: ${number(day.serious)} mức vừa và cao, ${number(other)} mức thấp`} className={`relative flex flex-col items-center justify-end rounded-t-md ${shown === index ? 'bg-[#F7F7F8]' : ''}`}
            onMouseEnter={() => setShown(index)} onMouseLeave={() => setShown(null)} onFocus={() => setShown(index)} onBlur={() => setShown(null)}>
            <span className="mb-1 shrink-0 text-xs leading-4 tabular-nums text-[#475467]">{number(day.total)}</span>
            {other > 0 && <span className="w-6 shrink-0 rounded-t" style={{ height: size(other), background: COLORS.other, marginBottom: day.serious ? 2 : 0 }} />}
            {day.serious > 0 && <span className={`w-6 shrink-0 ${other ? '' : 'rounded-t'}`} style={{ height: size(day.serious), background: COLORS.serious }} />}
            {shown === index && <span className={`pointer-events-none absolute bottom-full z-10 mb-1 whitespace-nowrap rounded-md border border-[#E4E7EC] bg-white px-3 py-2 text-left text-xs text-[#344054] shadow-lg ${index > 4 ? 'right-0' : index < 2 ? 'left-0' : ''}`}><b className="block">{short(day.date)}</b><span className="block">Vừa và cao: <b>{number(day.serious)}</b></span><span className="block">Thấp: <b>{number(other)}</b></span></span>}
          </button>); })}
      </div>
      <div aria-hidden className="grid grid-cols-7 pt-1 text-center text-xs text-[#667085]">{days.map((day) => <span key={day.date}>{short(day.date)}</span>)}</div>
      <details className="mt-3 text-sm"><summary className="cursor-pointer text-[#667085]">Xem dạng bảng</summary>
        <table className="mt-2 w-full"><thead><tr>{['Ngày', 'Vừa và cao', 'Thấp', 'Tổng'].map((label) => <th key={label} className="px-2 py-1 text-left">{label}</th>)}</tr></thead><tbody>{days.map((day) => <tr key={day.date}>{[short(day.date), number(day.serious), number(day.total - day.serious), number(day.total)].map((value, index) => <td key={index} className="px-2 py-1 tabular-nums">{value}</td>)}</tr>)}</tbody></table></details>
    </section>
  );
}
