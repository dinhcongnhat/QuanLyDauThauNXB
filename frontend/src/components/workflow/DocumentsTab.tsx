'use client';

import { DragEvent, useEffect, useRef, useState } from 'react';
import { Download, Eye, FileUp, PencilLine, Plus, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { saveFile, wf } from '@/lib/workflow-api';
import { DOCUMENT_KIND_LABELS, DocumentDef, toCode, unique, WorkflowDraft } from '@/lib/workflow-types';
import type { Edit } from './FieldsTab';
import { hideField, removable, TemplateFields } from './TemplateFields';
import { Empty, Labeled, Loading, Modal } from './ui';
import { WordEditor } from './WordEditor';

type Version = Awaited<ReturnType<typeof wf.analysis>>;
interface Props {
  draft: WorkflowDraft; edit: Edit; readOnly: boolean; templates: any[]; canUpload: boolean; reloadTemplates: () => Promise<void>; workflowCode: string; releasedFields: string[]; focus?: string;
  onAttach: (code: string, versionId: string, createFields: boolean) => Promise<{ review: string[]; createdFields: string[] } | null>; onPreview: (code: string) => void;
}
const inputSteps = (draft: WorkflowDraft) => draft.stepOrder.map((key) => draft.steps[key]).filter((step) => !['REVIEW', 'APPROVAL', 'END', 'BRANCH'].includes(step.type));

/** Thêm văn bản vào quy trình. Không chỉ rõ bước thì để máy chủ đặt vào bước nhập liệu phù hợp khi gắn mẫu. */
export function addDocument(draft: WorkflowDraft, title: string, stepKey?: string): string {
  const code = unique('VAN_BAN', { ...draft.documents, ...Object.fromEntries(Object.values(draft.steps).flatMap((step) => (step.attachments || []).map((item) => [item.code, 1]))) });
  draft.documents[code] = { code, title, kind: 'OTHER', templateVersionId: null, required: true, bindings: { byName: {}, byOccurrence: {} }, repeats: {} };
  if (stepKey) (draft.steps[stepKey].documents ??= []).push(code);
  return code;
}

export function DocumentsTab(props: Props) {
  const { draft, edit, readOnly, focus } = props;
  // Xếp theo thứ tự bước dùng tới; văn bản chưa gắn bước nào đứng cuối.
  const order = draft.stepOrder.flatMap((key) => draft.steps[key]?.documents || []);
  const documents = Object.values(draft.documents).sort((left, right) => (order.indexOf(left.code) + 1 || 999) - (order.indexOf(right.code) + 1 || 999));
  const [selected, setSelected] = useState(focus || documents[0]?.code || '');
  const document = draft.documents[selected] || documents[0];
  const add = () => edit((next) => { setSelected(addDocument(next, 'Văn bản mới')); });
  return (
    <div className="grid gap-5 lg:grid-cols-[260px_minmax(0,1fr)]">
      <div className="space-y-3">
        <ul className="surface-card p-2">{documents.map((item) => <li key={item.code}><button type="button" aria-current={item.code === document?.code ? 'true' : undefined} onClick={() => setSelected(item.code)} className={`w-full rounded-md px-3 py-2 text-left text-sm ${item.code === document?.code ? 'bg-primary-100' : 'hover:bg-[#F7F7F8]'}`}><span className="font-medium">{item.title}</span><span className="block text-xs text-[#667085]">{item.templateVersionId ? Object.values(draft.steps).find((step) => step.documents?.includes(item.code))?.title.replace(/^/, 'Điền ở: ') || 'Chưa thuộc bước nào' : 'Chưa có mẫu Word'}</span></button></li>)}{!documents.length && <li className="p-3 text-sm text-[#667085]">Chưa có văn bản nào.</li>}</ul>
        {!readOnly && <button type="button" className="btn-secondary w-full" onClick={add}><Plus className="h-4 w-4" />Thêm văn bản</button>}
      </div>
      {document ? <DocumentEditor key={document.code} {...props} document={document} onRemoved={() => setSelected('')} /> : <Empty>Thêm văn bản rồi tải mẫu Word lên. Biến viết dạng {'{{hoVaTen}}'} sẽ thành ô nhập.</Empty>}
    </div>
  );
}

function DocumentEditor({ draft, edit, readOnly, templates, canUpload, reloadTemplates, workflowCode, releasedFields, onAttach, onPreview, document, onRemoved }: Props & { document: DocumentDef; onRemoved: () => void }) {
  const [version, setVersion] = useState<Version | null>(null);
  const [error, setError] = useState('');
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [review, setReview] = useState<string[]>([]);
  const [dropped, setDropped] = useState<string[]>([]);
  const [over, setOver] = useState(false);
  const [editing, setEditing] = useState<{ id: string; title: string } | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const change = (patch: (target: DocumentDef) => void) => edit((next) => patch(next.documents[document.code]));
  const { templateVersionId } = document;
  const step = Object.values(draft.steps).find((item) => item.documents?.includes(document.code));
  useEffect(() => {
    setVersion(null); setError('');
    if (!templateVersionId) return;
    let live = true;
    wf.analysis(templateVersionId).then((value) => { if (live) setVersion(value); }).catch((failure) => { if (live) setError(failure.message); });
    return () => { live = false; };
  }, [templateVersionId]);
  const attach = async (versionId: string) => {
    const before = [...Object.values(document.bindings.byName), ...Object.values(document.bindings.byOccurrence || {})].map((binding) => binding.field);
    setBusy(true);
    const result = await onAttach(document.code, versionId, true);
    setBusy(false);
    if (!result) return false;
    setPicking(false); setReview(result.review); setDropped([...new Set(before)]);
    toast.success(result.createdFields.length ? `Đã gắn mẫu và tạo ${result.createdFields.length} trường mới` : 'Đã gắn mẫu');
    return true;
  };
  const upload = async (picked: File) => {
    if (!/\.docx$/i.test(picked.name)) { toast.error('Chỉ nhận tệp .docx. Tệp .doc cũ cần lưu lại thành .docx trong Word.'); return; }
    setBusy(true);
    try {
      const code = toCode(`${workflowCode}_${document.code}`);
      const known = version ? { id: version.templateId } : templates.find((item) => item.code === code);
      const saved = known ? await wf.addVersion(known.id, picked) : await wf.createTemplate(picked, { code, title: document.title });
      await reloadTemplates();
      if (saved.reused) toast('Tệp này đã có trong thư viện, dùng lại phiên bản cũ');
      // Gắn xong mở ngay tệp vừa tải để soát ô cần điền và sửa chỗ sai.
      if (await attach(saved.versionId)) setEditing({ id: saved.versionId, title: `${document.title} · phiên bản ${saved.version}` });
    } catch (failure: any) { toast.error(failure.message); } finally { setBusy(false); }
  };
  const place = (key: string) => edit((next) => {
    // Chuyển văn bản sang bước khác thì các ô chỉ phục vụ văn bản này đi theo.
    const from = Object.values(next.steps).find((item) => item.documents?.includes(document.code));
    if (from) from.documents = from.documents!.filter((item) => item !== document.code);
    if (!key) return;
    const target = next.steps[key];
    (target.documents ??= []).push(document.code);
    const printed = (item: DocumentDef) => [...Object.values(item.bindings.byName), ...Object.values(item.bindings.byOccurrence || {})].map((binding) => binding.field.split('.')[0]).concat(Object.values(item.repeats || {}).map((region) => region.collection));
    const elsewhere = new Set(Object.values(next.documents).filter((item) => item.code !== document.code).flatMap(printed));
    const mine = new Set(printed(document).filter((item) => !elsewhere.has(item)));
    const shown = Object.values(next.steps).flatMap((item) => (item.fields || []).map((entry) => entry.key));
    const moving = from?.fields?.filter((item) => mine.has(item.key) && !item.readonly) || [];
    if (from && moving.length) from.fields = from.fields!.filter((item) => !moving.includes(item));
    const missing = [...mine].filter((item) => next.fields[item]?.source.kind === 'INPUT' && !shown.includes(item)).map((item) => ({ key: item, required: true }));
    target.fields = [...(target.fields || []), ...moving.filter((item) => !target.fields?.some((entry) => entry.key === item.key)), ...missing];
  });
  const unused = dropped.filter((key) => draft.fields[key]?.source.kind === 'INPUT' && Object.values(draft.steps).some((item) => item.fields?.some((entry) => entry.key === key)) && removable(draft, key));
  const drop = { onDragOver: (event: DragEvent) => { if (readOnly || !canUpload) return; event.preventDefault(); setOver(true); }, onDragLeave: () => setOver(false), onDrop: (event: DragEvent) => { if (readOnly || !canUpload) return; event.preventDefault(); setOver(false); const picked = event.dataTransfer.files[0]; if (picked && !busy) upload(picked); } };
  return (
    <div className="min-w-0 space-y-5">
      <section className="surface-card space-y-4 p-5">
        <fieldset disabled={readOnly} className="grid gap-4 sm:grid-cols-2">
          <Labeled label="Tên văn bản" required><input className="input-field" value={document.title} onChange={(event) => change((target) => { target.title = event.target.value; })} /></Labeled>
          <Labeled label="Người lập điền ở bước"><select className="input-field" value={step?.key || ''} onChange={(event) => place(event.target.value)}><option value="">{templateVersionId ? '— Không dùng —' : 'Tự chọn khi gắn mẫu'}</option>{inputSteps(draft).map((item) => <option key={item.key} value={item.key}>{item.title}</option>)}</select></Labeled>
        </fieldset>
        <div {...drop} className={`space-y-3 rounded-md border border-dashed p-4 ${over ? 'border-primary-700 bg-primary-100' : 'border-[#D0D5DD]'}`}>
          <div className="min-w-0 text-sm">{version ? <><p className="break-words font-medium">{version.fileName}</p><p className="text-[#667085]">{version.template.title}, phiên bản {version.version}{!readOnly && canUpload ? '. Thả tệp .docx mới vào đây để thay.' : ''}</p></> : templateVersionId ? 'Đang tải thông tin mẫu…' : <><p className="font-medium">Chưa có mẫu Word</p><p className="text-[#667085]">{canUpload && !readOnly ? 'Thả tệp .docx vào đây. ' : ''}Mỗi biến dạng {'{{hoVaTen}}'} trong tệp sẽ thành một ô để điền.</p></>}</div>
          <div className="flex flex-wrap items-center gap-2">
          {!readOnly && <>{canUpload && <><input ref={file} type="file" accept=".docx" className="hidden" onChange={(event) => { const picked = event.target.files?.[0]; event.target.value = ''; if (picked) upload(picked); }} /><button type="button" className="btn-primary" disabled={busy} onClick={() => file.current?.click()}><FileUp className="h-4 w-4" />{busy ? 'Đang xử lý…' : version ? 'Tải bản Word mới' : 'Tải mẫu Word lên'}</button></>}<button type="button" className="btn-secondary" disabled={busy} onClick={() => setPicking(true)}>Chọn từ thư viện</button></>}
          {version && <><button type="button" className="btn-secondary" disabled={busy} onClick={() => setEditing({ id: version.id, title: `${document.title} · phiên bản ${version.version}` })}><PencilLine className="h-4 w-4" />{!readOnly && canUpload ? 'Xem và sửa nội dung' : 'Xem ô cần điền'}</button><button type="button" className="btn-neutral" onClick={() => onPreview(document.code)}><Eye className="h-4 w-4" />Xem thử</button><button type="button" className="btn-neutral" onClick={() => saveFile(`/v2/admin/template-versions/${version.id}/file`).catch((failure) => toast.error(failure.message))}><Download className="h-4 w-4" />Tải mẫu</button></>}
          </div>
        </div>
        {unused.length > 0 && <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md bg-[#FFF8E6] p-3 text-sm text-[#7A5200]"><p className="mr-auto">Mẫu mới không in các ô: {unused.map((key) => draft.fields[key].label).join(', ')}. Người lập vẫn phải điền nếu giữ lại.</p><button type="button" className="font-semibold underline" onClick={() => edit((next) => unused.forEach((key) => hideField(next, key)))}>Bỏ các ô này</button></div>}
        {review.length > 0 && <details className="rounded-md bg-[#FFF8E6] p-3 text-sm text-[#7A5200]"><summary className="cursor-pointer font-medium">{review.length} điểm thay đổi so với mẫu trước</summary><ul className="ml-5 mt-1 list-disc">{review.map((item) => <li key={item}>{item}</li>)}</ul></details>}
        {error && <p role="alert" className="text-sm text-[#B42318]">{error}</p>}
        <details className="text-sm"><summary className="w-fit cursor-pointer font-medium text-[#475467]">Loại, số và ngày của văn bản</summary><fieldset disabled={readOnly} className="mt-3 grid gap-4 sm:grid-cols-3">
          <Labeled label="Loại văn bản"><select className="input-field" value={document.kind} onChange={(event) => change((target) => { target.kind = event.target.value; })}>{Object.entries(DOCUMENT_KIND_LABELS).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></Labeled>
          {([['numberField', 'Ô ghi số văn bản', 'text'], ['dateField', 'Ô ghi ngày văn bản', 'date']] as const).map(([key, label, type]) => <Labeled key={key} label={label}><select className="input-field" value={document[key] || ''} onChange={(event) => change((target) => { if (event.target.value) target[key] = event.target.value; else delete target[key]; })}><option value="">— Không có —</option>{Object.values(draft.fields).filter((field) => field.type === type).map((field) => <option key={field.key} value={field.key}>{field.label}</option>)}</select></Labeled>)}
        </fieldset></details>
        {!readOnly && !step && <p className="flex flex-wrap items-center gap-3 text-sm text-[#667085]">{templateVersionId ? 'Văn bản này chưa thuộc bước nào nên chưa được dùng.' : ''}<button type="button" className="inline-flex items-center gap-1 font-semibold text-[#B42318]" onClick={() => { edit((next) => { delete next.documents[document.code]; }); onRemoved(); }}><Trash2 className="h-4 w-4" />Xóa khỏi quy trình</button></p>}
      </section>
      {templateVersionId && !error && (version ? <TemplateFields draft={draft} edit={edit} document={document} analysis={version.analysis} readOnly={readOnly} releasedFields={releasedFields} busy={busy} onDetect={() => attach(version.id)} /> : <Loading />)}
      {editing && <WordEditor key={editing.id} template title={editing.title} saveLabel="Lưu và dùng bản này" load={() => wf.templateContent(editing.id)} onClose={() => setEditing(null)}
        save={!readOnly && canUpload ? async (edits, note) => { const saved = await wf.editTemplate(editing.id, edits, note || undefined); await reloadTemplates(); setEditing(null); await attach(saved.versionId); } : undefined}
        readOnly={readOnly || !canUpload ? 'Bạn chỉ được xem mẫu này.' : undefined} />}
      {picking && <LibraryPicker templates={templates} busy={busy} current={templateVersionId} onClose={() => setPicking(false)} onPick={attach} />}
    </div>
  );
}

function LibraryPicker({ templates, current, busy, onClose, onPick }: { templates: any[]; current: string | null; busy: boolean; onClose: () => void; onPick: (id: string) => void }) {
  const [query, setQuery] = useState('');
  const shown = templates.filter((item) => !item.retired && `${item.title} ${item.code}`.toLocaleLowerCase('vi').includes(query.toLocaleLowerCase('vi')));
  return (
    <Modal wide title="Thư viện mẫu Word" onClose={onClose}>
      <input className="input-field" placeholder="Tìm mẫu" aria-label="Tìm mẫu" value={query} onChange={(event) => setQuery(event.target.value)} />
      <ul className="divide-y">{shown.map((template) => <li key={template.id} className="py-3"><p className="font-medium">{template.title}</p><div className="mt-1 flex flex-wrap gap-2">{template.versions.map((version: any) => <button key={version.id} type="button" disabled={busy || version.id === current} className="btn-neutral !min-h-0 !py-1 disabled:opacity-50" onClick={() => onPick(version.id)}>Phiên bản {version.version}{version.id === current ? ' (đang dùng)' : ''}{version.errors ? ` · ${version.errors} lỗi biến` : ''}</button>)}</div></li>)}</ul>
      {!shown.length && <Empty>Không có mẫu phù hợp.</Empty>}
    </Modal>
  );
}
