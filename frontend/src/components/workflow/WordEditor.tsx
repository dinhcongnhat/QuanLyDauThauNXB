'use client';

import { KeyboardEvent, ReactNode, RefObject, useEffect, useMemo, useRef, useState } from 'react';
import { Braces, Plus, RotateCcw, Trash2, Wand2 } from 'lucide-react';
import { Blocks } from '@/components/LivePreview';
import { EditableContent, Issue, ParagraphEdit, toKey } from '@/lib/workflow-types';
import { IssueList, Labeled, Loading, Modal } from './ui';

/** Cùng cách hiểu với máy chủ: thừa hoặc thiếu một dấu ngoặc quanh một tên rõ ràng vẫn là biến. */
const VARIABLE = /\{\{+\s*([^{}\n]+?)\s*\}\}+|\{\{+\s*([^\s{}]+)\s*\}(?!\})|\{\s*([^\s{}]+)\s*\}\}+/g;
const OBJECT = '\uFFFC';
type Edits = Record<string, ParagraphEdit>;
const namesIn = (text: string) => { const found: string[] = []; text.replace(VARIABLE, (_all, exact?: string, open?: string, close?: string) => { found.push((exact || open || close)!.trim()); return ''; }); return found; };

/**
 * Sửa chữ ngay trên tệp Word. Bấm vào đoạn nào sửa đoạn đó; định dạng của chữ không đổi vẫn giữ nguyên.
 * Lưu luôn tạo phiên bản mới, bản trước còn trong lịch sử.
 */
export function WordEditor({ title, load, save, template, readOnly, banner, saveLabel = 'Lưu thành phiên bản mới', onClose }: {
  title: string; load: () => Promise<EditableContent>; save?: (edits: ParagraphEdit[], note: string, labels: Record<string, string>) => Promise<void>;
  /** Tệp mẫu: có danh sách biến, gợi ý sửa lỗi và nút tạo biến. */
  template?: boolean; readOnly?: string; banner?: ReactNode; saveLabel?: string; onClose: () => void;
}) {
  const [content, setContent] = useState<EditableContent | null>(null);
  const [error, setError] = useState('');
  const [edits, setEdits] = useState<Edits>({});
  const [active, setActive] = useState('');
  const [note, setNote] = useState('');
  // Nhãn vừa gõ khi đặt ô mới, để danh sách và ô nhập sau này giữ đúng chữ có dấu.
  const [named, setNamed] = useState<Record<string, string>>({});
  const labelOf = (name: string) => named[name] || content?.labels?.[name] || name;
  const [busy, setBusy] = useState(false);
  const paper = useRef<HTMLDivElement>(null);
  const loader = useRef(load);
  useEffect(() => { let live = true; loader.current().then((value) => { if (live) setContent(value); }).catch((failure) => { if (live) setError(failure.message); }); return () => { live = false; }; }, []);

  const canEdit = !!save && !readOnly;
  const original = (id: string) => content?.paragraphs[id]?.text ?? '';
  const textOf = (id: string) => edits[id]?.text ?? original(id);
  /** Bỏ mục sửa không còn khác bản gốc để số chỗ sửa luôn đúng. */
  const change = (id: string, patch: Partial<ParagraphEdit>) => setEdits((old) => {
    const next: ParagraphEdit = { ...(old[id] || { id }), ...patch };
    if (next.text === original(id)) delete next.text;
    if (!next.remove) delete next.remove;
    if (!next.insertAfter?.length) delete next.insertAfter;
    const { [id]: _dropped, ...rest } = old;
    return Object.keys(next).length > 1 ? { ...rest, [id]: next } : rest;
  });
  const count = Object.values(edits).reduce((sum, item) => sum + (item.text !== undefined || item.remove ? 1 : 0) + (item.insertAfter?.length || 0), 0);

  // Danh sách ô cần điền đọc lại từ chữ đang sửa nên đổi ngay khi gõ, không đợi lưu.
  const fields = useMemo(() => {
    const found = new Map<string, { name: string; places: string[] }>();
    if (!content) return [];
    for (const [id, paragraph] of Object.entries(content.paragraphs)) {
      const edit = edits[id];
      for (const name of [...(edit?.remove ? [] : namesIn(edit?.text ?? paragraph.text)), ...(edit?.insertAfter || []).flatMap(namesIn)]) {
        const entry = found.get(name) || { name, places: [] };
        entry.places.push(id); found.set(name, entry);
      }
    }
    return Array.from(found.values());
  }, [content, edits]);
  const known = useMemo(() => new Set((content?.analysis?.names || []).map((item) => item.name)), [content]);
  const repairs = (content?.repairs || []).filter((item) => !edits[item.id]);
  const issues = useMemo<Array<Issue & { part?: string; paragraph?: number }>>(() => content?.analysis?.issues || [], [content]);

  const show = (id: string) => { const target = paper.current?.querySelector<HTMLElement>(`[data-paragraph="${CSS.escape(id)}"]`); target?.scrollIntoView({ block: 'center', behavior: 'smooth' }); if (target && canEdit) setActive(id); };
  const close = () => { if (!count || window.confirm(`Bỏ ${count} chỗ đã sửa?`)) onClose(); };
  const submit = async () => {
    setBusy(true); setError('');
    try { await save!(Object.values(edits), note.trim(), named); } catch (failure: any) { setError(failure.message); if (failure.details?.paragraph) show(failure.details.paragraph); setBusy(false); }
  };

  return (
    <Modal full title={title} onClose={close} footer={canEdit ? <>
      <span className="mr-auto self-center text-sm text-[#667085]" aria-live="polite">{count ? `${count} chỗ đã sửa, chưa lưu` : 'Bấm vào một đoạn để sửa'}</span>
      <button type="button" className="btn-neutral" onClick={close}>Đóng</button>
      <button type="button" className="btn-primary disabled:opacity-50" disabled={!count || busy} onClick={submit}>{busy ? 'Đang lưu…' : saveLabel}</button>
    </> : <button type="button" className="btn-neutral" onClick={close}>Đóng</button>}>
      {banner}
      {readOnly && <p className="rounded-md bg-[#F7F7F8] p-3 text-sm">{readOnly}</p>}
      {error && <p role="alert" className="rounded-md bg-[#FEF3F2] p-3 text-sm text-[#B42318]">{error}</p>}
      {!content ? !error && <Loading label="Đang mở tệp Word" /> : (
        <div className={template || canEdit ? 'grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]' : ''}>
          <div ref={paper} aria-label="Nội dung tệp Word" className="min-w-0 rounded-md bg-[#EEF1F4] p-3 lg:max-h-[68vh] lg:overflow-auto">
            <article className="mx-auto max-w-[800px] bg-white px-6 py-7 text-[14px] leading-[1.5] text-[#1F2328] shadow-sm sm:px-9" style={{ fontFamily: '"Times New Roman", Tinos, "Liberation Serif", serif' }}>
              <Blocks blocks={content.blocks} lit={new Set()} labelOf={labelOf} wrap={(block, inner) => {
                const { id } = block;
                if (!id || !content.paragraphs[id]) return inner;
                const edit = edits[id];
                return (
                  <div data-paragraph={id}>
                    {active === id && canEdit
                      ? <ParagraphBox value={textOf(id)} fixed={content.paragraphs[id].fixed} template={template} removed={edit?.remove}
                          onChange={(text) => change(id, { text })} onRemove={(remove) => change(id, { remove })} onAdd={() => change(id, { insertAfter: ['', ...(edit?.insertAfter || [])] })}
                          onReset={() => { setEdits((old) => { const { [id]: _dropped, ...rest } = old; return rest; }); }} onDone={() => setActive('')} onName={(name, label) => setNamed((old) => ({ ...old, [name]: label }))} changed={!!edit} />
                      : <div role={canEdit ? 'button' : undefined} tabIndex={canEdit ? 0 : undefined} aria-label={canEdit ? `Sửa đoạn: ${textOf(id).slice(0, 60) || 'đoạn trống'}` : undefined}
                          onClick={canEdit ? () => setActive(id) : undefined} onKeyDown={canEdit ? (event) => { if (event.key === 'Enter') { event.preventDefault(); setActive(id); } } : undefined}
                          className={`rounded-sm ${canEdit ? 'cursor-text hover:bg-[#F3F7F9] hover:outline hover:outline-1 hover:outline-[#AEB8C4]' : ''} ${edit?.remove ? 'text-[#98A2B3] line-through' : edit?.text !== undefined ? 'bg-[#EDF7F1]' : ''}`}>
                          {edit?.text !== undefined && !edit.remove ? <p className="min-h-[1.2em] whitespace-pre-wrap break-words py-[3px]" style={{ textAlign: block.align }}><Marked text={edit.text} /></p> : inner}
                        </div>}
                    {edit?.insertAfter?.map((text, index) => (
                      <div key={index} className="my-1 flex items-start gap-2 rounded-md bg-[#EDF7F1] p-1.5 font-sans">
                        <AutoText label="Đoạn thêm mới" value={text} onChange={(value) => change(id, { insertAfter: edit.insertAfter!.map((item, at) => (at === index ? value : item)) })} />
                        <button type="button" aria-label="Bỏ đoạn thêm mới" className="rounded p-1.5 text-[#B42318] hover:bg-white" onClick={() => change(id, { insertAfter: edit.insertAfter!.filter((_, at) => at !== index) })}><Trash2 className="h-4 w-4" /></button>
                      </div>
                    ))}
                  </div>
                );
              }} />
              {content.truncated && <p className="mt-4 rounded bg-[#FFF8E6] p-2 text-sm">Tệp quá dài nên chỉ hiện phần đầu. Phần sau sửa trong Word rồi tải lên lại.</p>}
            </article>
          </div>
          {(template || canEdit) && <aside className="space-y-4 lg:max-h-[68vh] lg:overflow-auto">
            {template && <section aria-label="Ô cần điền"><h3 className="font-semibold">{fields.length} ô cần điền</h3>
              {!fields.length && <p className="mt-1 text-sm text-[#667085]">Tệp chưa có biến nào. {canEdit ? 'Bấm vào một đoạn, bôi đen chỗ cần thay rồi chọn "Biến thành ô điền".' : ''}</p>}
              <ul className="mt-2 divide-y rounded-md border empty:hidden">{fields.map((field) => (
                <li key={field.name}><button type="button" className="w-full px-3 py-2 text-left text-sm hover:bg-[#F7F7F8]" onClick={() => show(field.places[0])}><span className="font-medium">{labelOf(field.name)}</span>{!known.has(field.name) && content.analysis && <span className="ml-2 rounded bg-[#EDF7F1] px-1.5 text-xs text-[#287A4B]">mới</span>}<span className="block break-all text-xs text-[#667085]">{`{{${field.name}}}`}{field.places.length > 1 ? ` · ${field.places.length} chỗ` : ''}</span></button></li>
              ))}</ul>
            </section>}
            {template && repairs.length > 0 && <section aria-label="Chỗ gõ sai" className="rounded-md bg-[#FFF8E6] p-3"><h3 className="font-semibold text-[#7A5200]">{repairs.length} chỗ gõ sai quanh biến</h3>
              <ul className="mt-2 space-y-2 text-sm">{repairs.slice(0, 6).map((item) => <li key={item.id}><button type="button" className="w-full text-left hover:underline" onClick={() => show(item.id)}><span className="block truncate text-[#B42318] line-through">{near(item.before, item.after)}</span><span className="block truncate text-[#287A4B]">{near(item.after, item.before)}</span></button></li>)}{repairs.length > 6 && <li className="text-[#667085]">và {repairs.length - 6} chỗ khác</li>}</ul>
              {canEdit && <button type="button" className="btn-secondary mt-3" onClick={() => setEdits((old) => ({ ...old, ...Object.fromEntries(repairs.map((item) => [item.id, { ...(old[item.id] || {}), id: item.id, text: item.after }])) }))}><Wand2 className="h-4 w-4" />Sửa hết giúp tôi</button>}
            </section>}
            {template && issues.length > 0 && <details open={issues.some((issue) => issue.level === 'error')}><summary className="cursor-pointer font-semibold">{issues.length} điểm cần xem khi tải lên</summary><div className="mt-1"><IssueList issues={issues} onSelect={(issue) => { const entry = issue as { part?: string; paragraph?: number }; if (entry.part && entry.paragraph) show(`${entry.part}#${entry.paragraph}`); }} /></div><p className="mt-1 text-xs text-[#667085]">Danh sách này được kiểm tra lại khi lưu.</p></details>}
            {canEdit && <Labeled label="Ghi chú lần sửa"><input className="input-field" value={note} maxLength={500} onChange={(event) => setNote(event.target.value)} /></Labeled>}
            <p className="text-xs text-[#667085]">Bảng, hình, căn lề và ngắt trang sửa trong Word rồi tải lên lại. Bản in chính xác xem ở bản PDF.</p>
          </aside>}
        </div>
      )}
    </Modal>
  );
}

/** Cắt quanh chỗ khác nhau đầu tiên, để đoạn dài vẫn thấy đúng lỗi. */
function near(text: string, other: string): string {
  let at = 0;
  while (at < text.length && text[at] === other[at]) at += 1;
  const from = Math.max(0, at - 18);
  return `${from ? '…' : ''}${text.slice(from, at + 40)}`;
}

function Marked({ text }: { text: string }) {
  const parts = text.split(/(\{\{[^{}\n]+\}\})/);
  return <>{parts.map((part, index) => (index % 2 ? <span key={index} className="rounded-[2px] bg-[#F1F6FA]">{part}</span> : part))}</>;
}

function AutoText({ value, onChange, label, box, autoFocus, onKeyDown }: { value: string; onChange: (value: string) => void; label: string; box?: RefObject<HTMLTextAreaElement | null>; autoFocus?: boolean; onKeyDown?: (event: KeyboardEvent) => void }) {
  const own = useRef<HTMLTextAreaElement>(null);
  const ref = box || own;
  useEffect(() => { const area = ref.current; if (area) { area.style.height = 'auto'; area.style.height = `${area.scrollHeight + 2}px`; } }, [value, ref]);
  return <textarea ref={ref} aria-label={label} autoFocus={autoFocus} rows={1} className="block w-full resize-none rounded border border-primary-700 bg-white px-2 py-1 text-[14px] leading-[1.5] outline-none focus:ring-2 focus:ring-primary-100" value={value} onChange={(event) => onChange(event.target.value)} onKeyDown={onKeyDown} />;
}

function ParagraphBox({ value, fixed, template, removed, changed, onChange, onRemove, onAdd, onReset, onDone, onName }: { value: string; fixed?: boolean; template?: boolean; removed?: boolean; changed: boolean; onChange: (value: string) => void; onRemove: (value: boolean) => void; onAdd: () => void; onReset: () => void; onDone: () => void; onName: (name: string, label: string) => void }) {
  const box = useRef<HTMLTextAreaElement>(null);
  const [naming, setNaming] = useState<{ from: number; to: number; name: string } | null>(null);
  const start = () => { const area = box.current!; const from = area.selectionStart; const to = area.selectionEnd; const picked = value.slice(from, to).replace(/\{|\}/g, ''); setNaming({ from, to, name: /[…._]{2,}/.test(picked) ? '' : picked.trim().slice(0, 60) }); };
  const put = () => {
    const typed = naming!.name.trim();
    const plain = /^[A-Za-z_][A-Za-z0-9_]*$/.test(typed);
    const name = plain ? typed : toKey(typed);
    if (!name) return;
    if (!plain) onName(name, typed.charAt(0).toUpperCase() + typed.slice(1));
    onChange(`${value.slice(0, naming!.from)}{{${name}}}${value.slice(naming!.to)}`); setNaming(null);
  };
  return (
    <div className="my-1 rounded-md border border-primary-700 bg-white p-2 font-sans shadow-sm">
      <AutoText autoFocus label="Nội dung đoạn" box={box} value={value} onChange={onChange} onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onDone(); } }} />
      {fixed && <p className="mt-1 text-xs text-[#667085]">Ký hiệu {OBJECT} là hình hoặc mã tự động, giữ nguyên khi sửa.</p>}
      {naming && <div className="mt-2 flex flex-wrap items-end gap-2 rounded bg-[#F7F7F8] p-2">
        <Labeled label="Tên ô cần điền" className="min-w-0 flex-1 basis-44"><input autoFocus className="input-field" placeholder="Ví dụ: Họ và tên" value={naming.name} onChange={(event) => setNaming({ ...naming, name: event.target.value })} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); put(); } }} /></Labeled>
        <button type="button" className="btn-primary disabled:opacity-50" disabled={!toKey(naming.name)} onClick={put}>Đặt ô</button><button type="button" className="btn-neutral" onClick={() => setNaming(null)}>Thôi</button>
      </div>}
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        <button type="button" className="font-semibold text-primary-800" onClick={onDone}>Xong</button>
        {template && !naming && <button type="button" className="inline-flex items-center gap-1" onMouseDown={(event) => event.preventDefault()} onClick={start}><Braces className="h-4 w-4" />Biến thành ô điền</button>}
        <button type="button" className="inline-flex items-center gap-1" onClick={onAdd}><Plus className="h-4 w-4" />Thêm đoạn dưới</button>
        {!fixed && <button type="button" className="inline-flex items-center gap-1 text-[#B42318]" onClick={() => onRemove(!removed)}><Trash2 className="h-4 w-4" />{removed ? 'Không xóa nữa' : 'Xóa đoạn'}</button>}
        {changed && <button type="button" className="inline-flex items-center gap-1 text-[#667085]" onClick={onReset}><RotateCcw className="h-4 w-4" />Về như cũ</button>}
      </div>
    </div>
  );
}
