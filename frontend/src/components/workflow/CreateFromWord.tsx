'use client';

import { DragEvent, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { FileUp, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { newKey, wf } from '@/lib/workflow-api';
import { Directory, Occurrence, StepDef, TemplateAnalysis, toCode, unique, WorkflowDraft } from '@/lib/workflow-types';
import { addDocument } from './DocumentsTab';
import { Check, Labeled, Modal } from './ui';

interface Item { id: string; file: File; title: string; versionId?: string; error?: string }
export const titleOf = (name: string) => name.replace(/\.docx$/i, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 150) || 'Văn bản';

const PART_LABELS: Array<[RegExp, string]> = [[/header/, 'đầu trang'], [/footer/, 'chân trang'], [/footnotes|endnotes/, 'chú thích']];
const placeOf = (item: Occurrence) => PART_LABELS.find(([pattern]) => pattern.test(item.part))?.[1] || (item.table ? 'trong bảng' : item.textBox ? 'trong khung chữ' : `đoạn ${item.paragraph}`);

/** Đọc thử tệp vừa chọn, liệt kê từng ô sẽ phải điền và đúng câu chứa ô đó. Chưa lưu gì. */
export function FileFields({ file, compact }: { file: File; compact?: boolean }) {
  const [found, setFound] = useState<{ analysis: TemplateAnalysis; labels: Record<string, string>; repairs: number } | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    wf.inspectTemplate(file).then((result) => { if (live) setFound(result); }).catch((failure) => { if (live) setError(failure.message); });
    return () => { live = false; };
  }, [file]);
  if (error) return <p role="alert" className="text-sm text-[#B42318]">{error}</p>;
  if (!found) return <p role="status" className="text-sm text-[#667085]">Đang đọc các ô cần điền…</p>;
  const { names, occurrences, issues } = found.analysis;
  const errors = issues.filter((issue) => issue.level === 'error');
  const fixed = issues.filter((issue) => issue.code === 'TOKEN_FIXED').length;
  const labelOf = (name: string) => found.labels[name] || name;
  return (
    <div className="space-y-1 text-sm" aria-label="Ô cần điền trong tệp">
      <p className="font-medium">{names.length ? `${names.length} ô cần điền, ở ${occurrences.length} vị trí` : 'Tệp chưa có biến nào. Tải lên rồi mở ra để đặt ô cần điền.'}</p>
      {names.length > 0 && <details open={!compact}><summary className="w-fit cursor-pointer text-primary-800 hover:underline">Xem từng vị trí</summary>
        <ul className="mt-2 max-h-72 divide-y overflow-y-auto rounded-md border bg-white">{names.map(({ name }) => { const places = occurrences.filter((item) => item.name === name); return (
          <li key={name} className="px-3 py-2"><p><span className="font-medium">{labelOf(name)}</span> <code className="text-xs text-[#667085]">{`{{${name}}}`}</code></p>
            {places.slice(0, 4).map((item) => <p key={item.id} className="mt-0.5 break-words text-xs text-[#475467]">{placeOf(item)}: <Sentence text={item.context} /></p>)}
            {places.length > 4 && <p className="mt-0.5 text-xs text-[#667085]">và {places.length - 4} vị trí khác</p>}</li>); })}</ul></details>}
      {fixed > 0 && <p className="text-[#475467]">{fixed} chỗ gõ lệch dấu ngoặc đã được nhận đúng biến.</p>}
      {errors.length > 0 && <div className="text-[#9A6700]"><p>{errors.length} chỗ chưa hiểu được, cần sửa sau khi tải lên:</p><ul className="ml-4 list-disc">{errors.slice(0, 5).map((issue, index) => <li key={index}>{issue.message}</li>)}</ul></div>}
    </div>
  );
}
/** Câu chứa biến, tô đúng chỗ của biến. */
function Sentence({ text }: { text: string }) {
  const [before, rest = ''] = text.split('⟦');
  const [name, after = ''] = rest.split('⟧');
  // Câu trích có thể bị cắt giữa một biến khác: bỏ phần dở để không trông như biến lỗi.
  const head = before.replace(/^[^{}]*\}\}/, '… ');
  const tail = after.replace(/\{\{?[^{}]*$/, '…');
  return <>{head}<mark className="rounded-[2px] bg-[#FFF1C2] px-0.5">{`{{${name}}}`}</mark>{tail}</>;
}

/** Tạo quy trình từ các tệp Word: mỗi tệp một bước nhập liệu, ô nhập lấy từ biến trong tệp. */
export function CreateFromWord({ items: existing, directory, shared, onClose }: { items: any[]; directory: Directory | null; shared: boolean; onClose: () => void }) {
  const router = useRouter();
  const [title, setTitle] = useState('');
  const [projectId, setProjectId] = useState('');
  const [items, setItems] = useState<Item[]>([]);
  const [together, setTogether] = useState(false);
  const [review, setReview] = useState(true);
  const [approval, setApproval] = useState(true);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const created = useRef<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const add = (files: FileList | null) => {
    const picked = [...(files || [])];
    if (picked.some((file) => !/\.docx$/i.test(file.name))) toast.error('Chỉ nhận tệp .docx. Tệp .doc cũ cần lưu lại thành .docx trong Word.');
    const accepted = picked.filter((file) => /\.docx$/i.test(file.name)).map((file) => ({ id: newKey(), file, title: titleOf(file.name) }));
    if (!accepted.length) return;
    setItems((old) => [...old, ...accepted]);
    setTitle((old) => old || accepted[0].title);
  };
  const set = (id: string, patch: Partial<Item>) => setItems((old) => old.map((item) => (item.id === id ? { ...item, ...patch } : item)));

  const build = (base: WorkflowDraft): { draft: WorkflowDraft; codes: string[] } => {
    const draft = structuredClone(base);
    const end = draft.steps[draft.stepOrder.at(-1)!];
    const chain: StepDef[] = [];
    const push = (step: Omit<StepDef, 'key'>, stem: string) => { const key = unique(toCode(stem) || 'BUOC', { ...Object.fromEntries(chain.map((item) => [item.key, 1])), [end.key]: 1 }); chain.push({ key, ...step }); return key; };
    const homes = together ? items.map(() => 0) : items.map((_, index) => index);
    (together ? ['Nhập liệu'] : items.map((item) => item.title.trim())).forEach((name) => push({ title: name, type: 'FORM', fields: [], documents: [] }, name));
    if (review) push({ title: 'Thẩm định', type: 'REVIEW', assignee: { kind: 'PERMISSION', value: 'approval:review' }, returnTo: 'AUTHOR', editableFields: [] }, 'THAM_DINH');
    if (approval) push({ title: 'Phê duyệt', type: 'APPROVAL', assignee: { kind: 'PERMISSION', value: 'approval:final' }, rejectTo: review ? 'REVIEW' : 'AUTHOR' }, 'PHE_DUYET');
    chain.forEach((step, index) => { step.next = [{ to: chain[index + 1]?.key || end.key }]; });
    draft.steps = { ...Object.fromEntries(chain.map((step) => [step.key, step])), [end.key]: end };
    draft.stepOrder = [...chain.map((step) => step.key), end.key];
    draft.entry = chain[0].key;
    draft.documents = {}; draft.fields = {};
    return { codes: items.map((item, index) => addDocument(draft, item.title.trim(), chain[homes[index]].key)), draft };
  };

  const submit = async () => {
    setError('');
    try {
      // Tải hết tệp trước. Tệp nào hỏng thì dừng ở đây, chưa tạo quy trình dở dang.
      let failed = false;
      const versions: string[] = [];
      for (const [index, item] of items.entries()) {
        if (item.versionId) { versions.push(item.versionId); continue; }
        setBusy(`Đang đọc tệp ${index + 1}/${items.length}…`);
        try {
          const saved = await wf.createTemplate(item.file, { code: `${toCode(item.title).slice(0, 50) || 'MAU'}_${newKey().slice(0, 6).toUpperCase()}`, title: item.title.trim() });
          versions.push(saved.versionId); set(item.id, { versionId: saved.versionId, error: undefined });
        } catch (failure: any) { failed = true; set(item.id, { error: failure.message }); }
      }
      if (failed) { setError('Có tệp chưa dùng được. Sửa tệp rồi chọn lại, hoặc bỏ tệp đó ra.'); return; }
      setBusy('Đang tạo quy trình…');
      if (!created.current) {
        const taken = Object.fromEntries(existing.map((item) => [item.code, 1]));
        created.current = (await wf.createWorkflow({ code: unique(toCode(title).slice(0, 55) || 'QUY_TRINH', taken), title: title.trim(), workspace: 'INVESTOR', projectId: projectId || null })).id as string;
      }
      const base = await wf.workflow(created.current);
      const { draft, codes } = build({ ...base.draft, title: title.trim() });
      let made = draft;
      let { draftRevision } = await wf.saveDraft(created.current, base.draftRevision, draft);
      for (const [index, code] of codes.entries()) {
        setBusy(`Đang nhận biến ${index + 1}/${codes.length}…`);
        const result = await wf.attachTemplate(created.current, draftRevision, { code, templateVersionId: versions[index], createFields: true });
        draftRevision = result.workflow.draftRevision; made = result.workflow.draft;
      }
      toast.success(`Đã tạo quy trình với ${Object.values(made.fields).filter((field) => field.source.kind === 'INPUT').length} ô cần điền`);
      router.push(`/dashboard/quan-ly/quy-trinh/${created.current}?tab=documents`);
    } catch (failure: any) { setError(failure.message); } finally { setBusy(''); }
  };
  const ready = items.length > 0 && !!title.trim() && items.every((item) => item.title.trim()) && (shared || !!projectId);
  return (
    <Modal wide title="Tạo quy trình từ mẫu Word" onClose={onClose} footer={<button type="button" className="btn-primary disabled:opacity-50" disabled={!!busy || !ready} onClick={submit}>{busy || 'Tạo quy trình'}</button>}>
      <div onDragOver={(event: DragEvent) => { event.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(event: DragEvent) => { event.preventDefault(); setOver(false); if (!busy) add(event.dataTransfer.files); }} className={`flex flex-wrap items-center gap-3 rounded-md border border-dashed p-5 ${over ? 'border-primary-700 bg-primary-100' : 'border-[#D0D5DD]'}`}>
        <p className="mr-auto text-sm"><span className="block font-medium">Thả các tệp .docx vào đây</span><span className="text-[#667085]">Mỗi biến dạng {'{{hoVaTen}}'} sẽ thành một ô để điền. Biến trùng tên giữa các tệp chỉ phải điền một lần.</span></p>
        <input ref={input} type="file" accept=".docx" multiple className="hidden" aria-label="Các tệp Word" onChange={(event) => { add(event.target.files); event.target.value = ''; }} />
        <button type="button" className="btn-secondary" disabled={!!busy} onClick={() => input.current?.click()}><FileUp className="h-4 w-4" />Chọn tệp Word</button>
      </div>
      {items.length > 0 && <ol className="divide-y border-y">{items.map((item, index) => (
        <li key={item.id} className="py-2"><div className="flex items-center gap-3"><span className="w-5 text-right text-sm text-[#667085]">{index + 1}.</span><input aria-label={`Tên văn bản ${index + 1}`} className="input-field" disabled={!!busy} value={item.title} onChange={(event) => set(item.id, { title: event.target.value })} /><button type="button" aria-label={`Bỏ ${item.title}`} className="rounded-md p-2 text-[#667085] hover:bg-[#F2F4F7]" disabled={!!busy} onClick={() => setItems((old) => old.filter((other) => other.id !== item.id))}><X className="h-4 w-4" /></button></div>
          <p className={`ml-8 mt-1 break-words text-xs ${item.error ? 'text-[#B42318]' : 'text-[#667085]'}`} role={item.error ? 'alert' : undefined}>{item.error || item.file.name}</p>{!item.error && <div className="ml-8 mt-1"><FileFields compact file={item.file} /></div>}</li>))}</ol>}
      <div className="grid gap-4 sm:grid-cols-2">
        <Labeled label="Tên quy trình" required><input className="input-field" value={title} onChange={(event) => setTitle(event.target.value)} /></Labeled>
        <Labeled label="Áp dụng cho"><select className="input-field" value={projectId} onChange={(event) => setProjectId(event.target.value)}><option value="">{shared ? 'Dùng chung' : '— Chọn dự án —'}</option>{directory?.projects.map((project) => <option key={project.id} value={project.id}>{project.tenDuAn}</option>)}</select></Labeled>
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-2">{items.length > 1 && <Check label="Điền tất cả văn bản trên một màn hình" checked={together} onChange={setTogether} />}<Check label="Có bước thẩm định" checked={review} onChange={setReview} /><Check label="Có bước phê duyệt" checked={approval} onChange={setApproval} /></div>
      <p className="text-sm text-[#667085]">Sau khi tạo vẫn sửa được chữ trong tệp Word, thêm, bỏ, đổi thứ tự bước và sửa từng ô.</p>
      {error && <p role="alert" className="text-sm text-[#B42318]">{error}</p>}
    </Modal>
  );
}
