'use client';

import { ReactNode, useEffect, useId, useRef, useState } from 'react';
import { AlertTriangle, Loader2, X, XCircle } from 'lucide-react';
import { PdfCanvasViewer } from '@/components/PdfCanvasViewer';
import { fetchBlob } from '@/lib/workflow-api';
import type { Issue } from '@/lib/workflow-types';

export function Labeled({ label, hint, required, children, className = '' }: { label: string; hint?: ReactNode; required?: boolean; children: ReactNode; className?: string }) {
  return (
    <label className={`block text-sm ${className}`}>
      <span className="mb-1 block font-medium text-[#344054]">{label}{required && <span className="text-[#B42318]" aria-hidden> *</span>}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-[#667085]">{hint}</span>}
    </label>
  );
}

export function Check({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange: (value: boolean) => void; disabled?: boolean }) {
  return <label className="inline-flex items-center gap-2 text-sm text-[#344054]"><input type="checkbox" className="h-4 w-4 accent-[#8b1e24]" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />{label}</label>;
}

export function Modal({ title, onClose, children, footer, wide, full }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean; full?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useId();
  useEffect(() => { const dialog = ref.current; if (dialog && !dialog.open) dialog.showModal(); }, []);
  return (
    <dialog ref={ref} aria-labelledby={heading} onCancel={(event) => { event.preventDefault(); onClose(); }} className={`m-auto w-[calc(100vw-2rem)] ${full ? 'max-w-[1360px]' : wide ? 'max-w-5xl' : 'max-w-xl'} rounded-lg border border-[#E4E7EC] bg-white p-0 shadow-xl backdrop:bg-black/40`}>
      <div className="flex max-h-[90vh] flex-col">
        <header className="flex items-center justify-between border-b px-5 py-3">
          <h2 id={heading} className="text-base font-semibold">{title}</h2>
          <button type="button" aria-label="Đóng" onClick={onClose} className="rounded-md p-1.5 text-[#667085] hover:bg-[#F2F4F7]"><X className="h-5 w-5" /></button>
        </header>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">{children}</div>
        {footer && <footer className="flex flex-wrap justify-end gap-2 border-t px-5 py-3">{footer}</footer>}
      </div>
    </dialog>
  );
}

export function IssueList({ issues, onSelect }: { issues: Issue[]; onSelect?: (issue: Issue) => void }) {
  if (!issues.length) return null;
  return (
    <ul className="space-y-1.5">
      {issues.map((issue, index) => {
        const warning = issue.level === 'warning';
        const Icon = warning ? AlertTriangle : XCircle;
        const body = <><Icon className={`mt-0.5 h-4 w-4 shrink-0 ${warning ? 'text-[#9A6700]' : 'text-[#B42318]'}`} aria-label={warning ? 'Cảnh báo' : 'Lỗi'} /><span>{issue.message}</span></>;
        return <li key={index}>{onSelect ? <button type="button" onClick={() => onSelect(issue)} className="flex w-full gap-2 rounded-md px-2 py-1 text-left text-sm hover:bg-[#F7F7F8]">{body}</button> : <span className="flex gap-2 px-2 py-1 text-sm">{body}</span>}</li>;
      })}
    </ul>
  );
}

export const Loading = ({ label = 'Đang tải' }: { label?: string }) => <p role="status" className="flex items-center justify-center gap-2 py-12 text-sm text-[#667085]"><Loader2 className="h-4 w-4 animate-spin" />{label}…</p>;
export const Empty = ({ children }: { children: ReactNode }) => <p className="py-10 text-center text-sm text-[#667085]">{children}</p>;

/** Xem trước một tệp bằng PDF do máy chủ chuyển đổi. */
export function FilePreview({ title, url, options, note, onClose }: { title: string; url: string; options?: RequestInit; note?: string; onClose: () => void }) {
  const [state, setState] = useState<{ url?: string; error?: string; issues?: Issue[] }>({});
  const request = useRef({ url, options });
  useEffect(() => {
    let objectUrl = '';
    let live = true;
    fetchBlob(request.current.url, request.current.options)
      .then((blob) => { if (!live) return; objectUrl = URL.createObjectURL(blob); setState({ url: objectUrl }); })
      .catch((error) => { if (live) setState({ error: error.message, issues: error.issues }); });
    return () => { live = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, []);
  return (
    <Modal wide title={title} onClose={onClose}>
      {note && <p className="rounded-md bg-[#FFF8E6] px-3 py-2 text-sm text-[#9A6700]">{note}</p>}
      {state.error && <div role="alert" className="rounded-md bg-[#FEF3F2] p-3 text-sm text-[#B42318]"><p>{state.error}</p><IssueList issues={state.issues || []} /></div>}
      {!state.error && (state.url ? <div className="h-[70vh]"><PdfCanvasViewer url={state.url} title={title} /></div> : <Loading label="Đang dựng bản xem trước" />)}
    </Modal>
  );
}

/** Hỏi lý do trước khi làm thao tác có ghi nhật ký. */
export function ReasonDialog({ title, label = 'Lý do', confirm, danger, children, onClose, onConfirm }: { title: string; label?: string; confirm: string; danger?: boolean; children?: ReactNode; onClose: () => void; onConfirm: (reason: string) => Promise<unknown> }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async () => { setBusy(true); try { await onConfirm(reason.trim()); } finally { setBusy(false); } };
  return (
    <Modal title={title} onClose={onClose} footer={<><button type="button" className="btn-neutral" onClick={onClose}>Đóng</button><button type="button" className={danger ? 'btn-danger' : 'btn-primary'} disabled={busy || !reason.trim()} onClick={submit}>{busy ? 'Đang xử lý…' : confirm}</button></>}>
      {children}
      <Labeled label={label} required><textarea className="input-field" rows={3} value={reason} onChange={(event) => setReason(event.target.value)} /></Labeled>
    </Modal>
  );
}

export function Tabs<T extends string>({ value, items, onChange }: { value: T; items: Array<[T, string, number?]>; onChange: (value: T) => void }) {
  return (
    <div role="tablist" className="flex gap-1 overflow-x-auto border-b">
      {items.map(([key, label, count]) => (
        <button key={key} role="tab" type="button" aria-selected={value === key} onClick={() => onChange(key)} className={`whitespace-nowrap border-b-2 px-3 py-2 text-sm font-semibold ${value === key ? 'border-primary-700 text-primary-800' : 'border-transparent text-[#667085] hover:text-[#344054]'}`}>
          {label}{count ? <span className="ml-1.5 rounded-full bg-primary-100 px-1.5 text-xs text-primary-800">{count}</span> : null}
        </button>
      ))}
    </div>
  );
}
