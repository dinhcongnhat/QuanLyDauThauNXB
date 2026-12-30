'use client';

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { AlertCircle, Loader2, X } from 'lucide-react';

export interface LiveRun { t: string; b?: boolean; i?: boolean; u?: boolean; z?: number; k?: string; r?: number; n?: number }
export type LiveBlock =
  | { kind: 'p'; id?: string; runs: LiveRun[]; align?: 'center' | 'right' | 'justify'; indent?: number; bullet?: boolean }
  | { kind: 'table'; grid?: boolean; rows: Array<Array<{ blocks: LiveBlock[]; span?: number; width?: number; joined?: boolean }>> };
export interface LiveDocument { blocks: LiveBlock[]; fields: Record<string, string[]>; labels?: Record<string, string>; truncated?: boolean; /** Người lập đã thay cả tệp: ô nhập không còn in vào đây. */ replaced?: boolean }

/** Gắn vào khung chứa ô nhập để màn hình bên cạnh biết ô đó in ra chỗ nào. */
export const fill = (name: string, row?: number) => ({ 'data-fill': name.toLowerCase(), ...(row === undefined ? {} : { 'data-row': row }) });

interface Focus { name: string; row?: number }
const markId = (run: LiveRun) => `${run.k}#${run.r ?? ''}#${run.n ?? 0}`;
const CONTROL = 'input:not([type="hidden"]):not([type="file"]), textarea, select';

function marksOf(blocks: LiveBlock[], output = new Map<string, { run: LiveRun; text: string }>()) {
  for (const block of blocks) {
    if (block.kind === 'table') block.rows.forEach((row) => row.forEach((cell) => marksOf(cell.blocks, output)));
    else for (const run of block.runs) if (run.k) { const id = markId(run); const old = output.get(id); output.set(id, { run, text: (old?.text || '') + run.t }); }
  }
  return output;
}

function readFocus(target: EventTarget | null): Focus | null {
  const element = target instanceof HTMLElement && target.matches(CONTROL) ? target : null;
  const holder = element?.closest<HTMLElement>('[data-fill]');
  if (!element || !holder) return null;
  const row = element.closest<HTMLElement>('[data-row]');
  return { name: holder.dataset.fill!, ...(row && (holder === row || holder.contains(row) || row.contains(holder)) ? { row: Number(row.dataset.row) } : {}) };
}

/** Chỗ in ra của một ô nhập. Có số dòng thì ưu tiên đúng dòng, không có thì lấy tất cả. */
function placesOf(doc: LiveDocument, focus: Focus): string[] {
  const all = [...marksOf(doc.blocks).entries()].filter(([, { run }]) => run.k!.toLowerCase() === focus.name || doc.fields[run.k!]?.includes(focus.name));
  const exact = focus.row === undefined ? [] : all.filter(([, { run }]) => run.r === focus.row || run.r === undefined);
  return (exact.length ? exact : all).map(([id]) => id);
}

/** Bấm vào chữ trên văn bản thì con trỏ nhảy về đúng ô nhập. */
function goToInput(doc: LiveDocument, run: LiveRun) {
  const names = [run.k!.toLowerCase(), ...(doc.fields[run.k!] || [])];
  for (const name of names) {
    const holders = Array.from(document.querySelectorAll<HTMLElement>(`[data-fill="${CSS.escape(name)}"]`));
    const holder = holders.find((item) => item.dataset.row !== undefined && Number(item.dataset.row) === run.r) || holders[0];
    if (!holder) continue;
    const row = run.r === undefined ? null : holder.querySelector<HTMLElement>(`[data-row="${run.r}"]`);
    const control = (row || holder).querySelector<HTMLElement>(CONTROL) || (row || holder).querySelector<HTMLElement>('button');
    if (!control) continue;
    control.scrollIntoView({ block: 'center', behavior: 'smooth' });
    control.focus({ preventScroll: true });
    return;
  }
}

/**
 * Văn bản dựng lại ngay khi gõ. Ô đang nhập được tô vàng ở mọi chỗ nó in ra và
 * khung tự cuộn tới đó. Đây là bản xem nhanh; ngắt trang và canh dòng xem ở bản in.
 */
export function LivePreview({ load, dataKey, labelOf, note, reading, debounceMs = 180 }: {
  /** Chỉ đọc: không có ô nhập nào bên cạnh. */
  reading?: boolean;
  load: () => Promise<LiveDocument>; dataKey: string; labelOf?: (key: string) => string | undefined; note?: ReactNode; debounceMs?: number;
}) {
  const [doc, setDoc] = useState<LiveDocument | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [active, setActive] = useState<string[]>([]);
  const [status, setStatus] = useState<'idle' | 'found' | 'absent'>('idle');
  const [peek, setPeek] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const loader = useRef(load);
  const current = useRef<LiveDocument | null>(null);
  const focus = useRef<Focus | null>(null);
  loader.current = load;

  const point = useCallback((ids: string[], known: boolean) => { setActive(ids); setStatus(ids.length ? 'found' : known ? 'absent' : 'idle'); }, []);

  useEffect(() => {
    let live = true;
    const timer = window.setTimeout(async () => {
      setBusy(true);
      try {
        const next = await loader.current();
        if (!live) return;
        const before = current.current && marksOf(current.current.blocks);
        const changed = before ? [...marksOf(next.blocks).entries()].filter(([id, { text }]) => before.get(id)?.text !== text).map(([id]) => id) : [];
        current.current = next;
        setDoc(next); setError('');
        // Ô đang gõ có tên thì tô theo tên; ô chưa khai tên thì tô chỗ vừa đổi chữ.
        const places = focus.current ? placesOf(next, focus.current) : [];
        if (places.length) point(places, true);
        else if (changed.length) point(changed, true);
        else if (focus.current) point([], true);
      } catch (reason: any) {
        if (live) setError(reason?.message || 'Chưa dựng được bản xem nhanh');
      } finally { if (live) setBusy(false); }
    }, current.current ? debounceMs : 0);
    return () => { live = false; window.clearTimeout(timer); };
  }, [dataKey, debounceMs, point]);

  useEffect(() => {
    const onFocus = (event: FocusEvent) => {
      if (!(event.target instanceof HTMLElement) || !event.target.matches(CONTROL)) return;
      const found = readFocus(event.target);
      focus.current = found;
      if (found && current.current) point(placesOf(current.current, found), true);
      else point([], false);
      setPeek(true);
    };
    // Rời ô nhập thì thôi ghim đoạn văn ở đáy màn hình hẹp để không che nút thao tác.
    const onLeave = (event: FocusEvent) => { if (event.target instanceof HTMLElement && event.target.matches(CONTROL) && !(event.relatedTarget as HTMLElement | null)?.matches?.(CONTROL)) setPeek(false); };
    document.addEventListener('focusin', onFocus);
    document.addEventListener('focusout', onLeave);
    return () => { document.removeEventListener('focusin', onFocus); document.removeEventListener('focusout', onLeave); };
  }, [point]);

  // Chỉ cuộn trong khung xem trước, không kéo cả trang.
  useEffect(() => {
    const box = scroller.current;
    const target = box?.querySelector<HTMLElement>('[data-active="true"]');
    if (!box || !target) return;
    const place = target.getBoundingClientRect();
    const frame = box.getBoundingClientRect();
    if (place.top < frame.top + 40 || place.bottom > frame.bottom - 60) box.scrollTo({ top: box.scrollTop + place.top - frame.top - frame.height / 3, behavior: 'smooth' });
  }, [active, doc]);

  const lit = useMemo(() => new Set(active), [active]);
  const snippet = useMemo(() => (doc && active.length ? firstBlockWith(doc.blocks, lit) : null), [doc, active, lit]);
  const paint = (blocks: LiveBlock[]) => <Blocks blocks={blocks} lit={lit} labelOf={(key) => labelOf?.(key) || doc?.labels?.[key]} onPick={reading ? undefined : (run) => doc && goToInput(doc, run)} />;

  return (
    <div className="flex h-full min-h-0 flex-col">
      {doc?.replaced ? <p role="status" className="shrink-0 border-b bg-[#FFF8E6] px-4 py-2 text-sm text-[#7A5200]">Đây là tệp Word người lập đã tải lên thay cho bản dựng từ mẫu.{reading ? '' : ' Điền ô bên cạnh không làm đổi tệp này.'}</p> : !reading && <p role="status" className={`flex min-h-10 shrink-0 items-center gap-2 border-b px-4 py-2 text-sm ${status === 'found' ? 'bg-[#FFF8E1] text-[#7A5200]' : 'bg-white text-[#667085]'}`}>
        {busy && <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden />}
        {status === 'found' ? `Ô đang nhập được tô vàng${active.length > 1 ? `, in ra ${active.length} chỗ` : ''}` : status === 'absent' ? (focus.current?.row != null ? 'Dòng này không in ra: mẫu không có chỗ, hoặc đã viết sẵn văn bản cùng số hiệu' : 'Ô này không in ra văn bản đang xem') : 'Bấm vào một ô để thấy nó in ra chỗ nào'}
      </p>}
      {error && <p role="alert" className="flex shrink-0 gap-2 border-b bg-[#FEF3F2] px-4 py-2 text-sm text-[#B42318]"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />{error}</p>}
      <div ref={scroller} data-live-preview tabIndex={0} aria-label="Nội dung văn bản xem nhanh" className="min-h-0 flex-1 overflow-auto bg-[#EEF1F4] p-3">
        {doc ? (
          <article className="mx-auto max-w-[760px] bg-white px-6 py-7 text-[14px] leading-[1.5] text-[#1F2328] shadow-sm sm:px-8" style={{ fontFamily: '"Times New Roman", Tinos, "Liberation Serif", serif' }}>
            {paint(doc.blocks)}
          </article>
        ) : !error && <p className="flex items-center justify-center gap-2 py-16 text-sm text-[#667085]"><Loader2 className="h-4 w-4 animate-spin" />Đang mở mẫu Word</p>}
      </div>
      {note && <p className="shrink-0 border-t bg-white px-4 py-2 text-xs text-[#667085]">{note}</p>}
      {/* Màn hình hẹp không đủ chỗ đặt cạnh nhau: ghim đoạn đang điền ở đáy màn hình. */}
      {snippet && peek && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[#E4C77B] bg-white shadow-[0_-4px_16px_rgba(16,24,40,0.12)] xl:hidden">
          <div className="flex items-start gap-2 px-4 py-2.5">
            <div className="max-h-[22vh] min-w-0 flex-1 overflow-auto text-[14px] leading-[1.45]" style={{ fontFamily: '"Times New Roman", Tinos, serif' }}>{paint([snippet])}</div>
            <button type="button" aria-label="Ẩn đoạn đang điền" className="rounded-md p-1.5 text-[#667085] hover:bg-[#F2F4F7]" onClick={() => setPeek(false)}><X className="h-4 w-4" /></button>
          </div>
        </div>
      )}
    </div>
  );
}

function firstBlockWith(blocks: LiveBlock[], lit: Set<string>): LiveBlock | null {
  for (const block of blocks) {
    if (block.kind === 'p') { if (block.runs.some((run) => run.k && lit.has(markId(run)))) return block; continue; }
    for (const row of block.rows) for (const cell of row) { const found = firstBlockWith(cell.blocks, lit); if (found) return found; }
  }
  return null;
}

export type Paint = { /** Bọc từng đoạn, dùng cho trình sửa văn bản. */ wrap?: (block: Extract<LiveBlock, { kind: 'p' }>, inner: ReactNode) => ReactNode; lit: Set<string>; labelOf?: (key: string) => string | undefined; onPick?: (run: LiveRun) => void };
export function Blocks({ blocks, ...paint }: { blocks: LiveBlock[] } & Paint) {
  return <>{blocks.map((block, index) => (block.kind === 'table' ? <Grid key={index} block={block} {...paint} /> : paint.wrap ? <Fragment key={block.id || index}>{paint.wrap(block, <Line block={block} {...paint} />)}</Fragment> : <Line key={index} block={block} {...paint} />))}</>;
}

function Line({ block, ...paint }: { block: Extract<LiveBlock, { kind: 'p' }> } & Paint) {
  return (
    <p className="min-h-[1.2em] whitespace-pre-wrap break-words py-[3px]" style={{ textAlign: block.align, ...(block.indent ? { paddingLeft: Math.min(block.indent / 20, 60) } : {}) }}>
      {block.bullet && <span aria-hidden>• </span>}
      {block.runs.map((run, position) => <Run key={position} run={run} {...paint} />)}
    </p>
  );
}

function Grid({ block, ...paint }: { block: Extract<LiveBlock, { kind: 'table' }> } & Paint) {
  const total = Math.max(...block.rows.map((row) => row.reduce((sum, cell) => sum + (cell.width || 0), 0)), 1);
  const wide = block.grid && Math.max(...block.rows.map((row) => row.length)) > 5;
  return (
    <div className="my-1.5 overflow-x-auto"><table className={`w-full border-collapse ${wide ? 'min-w-[720px] text-[12px]' : ''}`}><tbody>
      {block.rows.map((row, index) => <tr key={index}>{row.map((cell, position) => (
        <td key={position} colSpan={cell.span} className={`align-top ${block.grid ? `border border-[#98A2B3] px-1.5 py-0.5 ${cell.joined ? '!border-t-0' : ''}` : 'px-1'}`} style={cell.width ? { width: `${Math.round((cell.width / total) * 100)}%` } : undefined}>
          <Blocks blocks={cell.blocks} {...paint} />
        </td>
      ))}</tr>)}
    </tbody></table></div>
  );
}

function Run({ run, lit, labelOf, onPick }: { run: LiveRun } & Paint) {
  const style: CSSProperties = { fontWeight: run.b ? 700 : undefined, fontStyle: run.i ? 'italic' : undefined, textDecoration: run.u ? 'underline' : undefined, fontSize: run.z && run.z !== 13 ? `${Math.max(0.75, Math.min(run.z / 13, 1.4))}em` : undefined };
  if (!run.k) return run.t ? <span style={style}>{run.t}</span> : <Fragment />;
  const on = lit.has(markId(run));
  const label = labelOf?.(run.k);
  return (
    <span data-mark={run.k} data-active={on || undefined} title={[label, onPick && 'Bấm để sửa'].filter(Boolean).join('. ') || undefined} onClick={onPick && (() => onPick(run))} style={style}
      className={`${onPick ? 'cursor-pointer' : ''} rounded-[2px] transition-colors ${on ? 'bg-[#FFE58F] outline outline-2 outline-[#D9A400]' : run.t ? 'bg-[#F1F6FA] hover:bg-[#DCEAF5]' : 'text-[#98A2B3] hover:bg-[#F2F4F7]'}`}>
      {run.t || (label ? `[${label}]` : '……')}
    </span>
  );
}
