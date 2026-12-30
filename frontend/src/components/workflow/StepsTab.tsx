'use client';

import { useId, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2, GripVertical } from 'lucide-react';
import { Assignee, CASE_TYPE_LABELS, Condition, describeCondition, Directory, FieldDef, STEP_TYPE_LABELS, StepAttachment, StepDef, StepType, toCode, unique, WorkflowDraft } from '@/lib/workflow-types';
import { ConditionEditor, conditionOptions } from './ConditionEditor';
import { addDocument } from './DocumentsTab';
import { Edit, NewField } from './FieldsTab';
import { Check, Labeled, Modal } from './ui';

const isGate = (step?: StepDef) => step?.type === 'REVIEW' || step?.type === 'APPROVAL';
/** Ba việc người dùng có thể phải làm ở một bước. */
const WORK: Record<string, [string, string]> = {
  FORM: ['Điền biểu mẫu', 'Nhập ô, hệ thống in ra Word. Kèm tệp nếu cần.'],
  ATTACHMENT: ['Chỉ đính kèm tệp', 'Tải tệp lên rồi bấm hoàn thành.'],
  CONFIRM: ['Chỉ bấm hoàn thành', 'Không nhập, không nộp tệp.'],
};
const newAttachment = (draft: WorkflowDraft, step: StepDef): StepAttachment => {
  const taken = Object.fromEntries([...Object.keys(draft.documents), ...Object.values(draft.steps).flatMap((item) => (item.attachments || []).map((entry) => entry.code))].map((code) => [code, 1]));
  return { code: unique(`${step.key.slice(0, 50)}_TEP`, taken), label: 'Tệp đính kèm', accept: ['pdf', 'docx'], required: true };
};
function WorkPicker({ value, onChange }: { value: string; onChange: (type: StepType) => void }) {
  // Hộp thêm bước nằm đè lên biểu mẫu bước: hai nhóm nút phải khác tên thì trình duyệt mới không gộp chúng.
  const group = useId();
  return (
    <fieldset><legend className="mb-1 text-sm font-medium text-[#344054]">Người dùng làm gì ở bước này</legend>
      <div className="grid gap-2 sm:grid-cols-3">{Object.entries(WORK).map(([type, [label, hint]]) => (
        <label key={type} className={`flex cursor-pointer gap-2 rounded-md border p-3 text-sm ${value === type ? 'border-primary-700 bg-primary-100' : 'hover:bg-[#F7F7F8]'}`}>
          <input type="radio" name={group} className="mt-1 accent-[#8b1e24]" checked={value === type} onChange={() => onChange(type as StepType)} /><span><span className="block font-medium">{label}</span><span className="text-xs text-[#667085]">{hint}</span></span>
        </label>
      ))}</div>
    </fieldset>
  );
}
const FORMATS = ['pdf', 'docx', 'xlsx', 'jpg', 'png', 'zip'];

export function StepsTab({ draft, edit, readOnly, directory, library, selected, onSelect, onOpenDocument, invalid }: { draft: WorkflowDraft; edit: Edit; readOnly: boolean; directory: Directory | null; library: any[]; selected: string; onSelect: (key: string) => void; onOpenDocument: (code: string) => void; invalid: Set<string> }) {
  const [dragging, setDragging] = useState('');
  const [target, setTarget] = useState('');
  const [mode, setMode] = useState<'list' | 'diagram'>('list');
  const [adding, setAdding] = useState<{ title: string; type: StepType } | null>(null);
  const step = draft.steps[selected] || draft.steps[draft.entry];

  const insert = () => edit((next) => {
    const key = unique(toCode(adding!.title) || 'BUOC', next.steps);
    const previous = next.steps[step.key];
    const after = previous.type === 'END' ? next.stepOrder.find((item) => next.steps[item].next?.some((to) => to.to === previous.key)) : previous.key;
    const created: StepDef = { key, title: adding!.title.trim(), type: adding!.type, ...(isGate(adding as StepDef) ? { assignee: { kind: 'PERMISSION', value: adding!.type === 'REVIEW' ? 'approval:review' : 'approval:final' } as Assignee, ...(adding!.type === 'REVIEW' ? { returnTo: 'AUTHOR', editableFields: [] } : { rejectTo: 'REVIEW' as const }) } : {}), ...(adding!.type === 'END' ? { outcome: 'SUCCESS' as const } : {}), ...(adding!.type === 'CHILDREN' ? { children: { collection: Object.values(next.fields).find((field) => field.type === 'table')?.key || '', caseTypes: [], join: 'NONE' as const } } : {}) };
    if (created.type === 'ATTACHMENT') created.attachments = [newAttachment(next, created)];
    if (created.type !== 'END' && after) { created.next = structuredClone(next.steps[after].next); next.steps[after].next = [{ to: key }]; }
    next.steps[key] = created;
    next.stepOrder.splice(created.type === 'END' ? next.stepOrder.length : next.stepOrder.indexOf(after || step.key) + 1, 0, key);
    onSelect(key); setAdding(null);
  });
  const remove = () => edit((next) => {
    const target = next.steps[step.key];
    const exit = target.next?.[0]?.to;
    if (next.entry === step.key && exit) next.entry = exit;
    Object.values(next.steps).forEach((item) => { item.next = item.next?.flatMap((to) => (to.to !== step.key ? [to] : exit && !item.next!.some((other) => other.to === exit) ? [{ ...to, to: exit }] : [])); if (item.returnTo === step.key) item.returnTo = 'AUTHOR'; });
    delete next.steps[step.key];
    next.stepOrder = next.stepOrder.filter((key) => key !== step.key);
    onSelect(next.entry);
  });
  /** Đổi chỗ hai bước liền nhau trên một đường thẳng. Có nhánh thì sửa ở mục Đi tiếp. */
  const swap = (firstKey: string) => edit((next) => {
    const first = next.steps[firstKey];
    const second = next.steps[first.next![0].to];
    Object.values(next.steps).forEach((item) => { if (item.key !== firstKey) item.next?.forEach((to) => { if (to.to === firstKey) to.to = second.key; }); });
    if (next.entry === firstKey) next.entry = second.key;
    first.next = second.next; second.next = [{ to: firstKey }];
    next.stepOrder = next.stepOrder.filter((key) => key !== firstKey);
    next.stepOrder.splice(next.stepOrder.indexOf(second.key) + 1, 0, firstKey);
  });
  /** Bước có một lối ra và không phải bước kết thúc thì rút ra đặt chỗ khác được; đường đi hai đầu tự nối lại. */
  const movable = (key: string) => draft.steps[key]?.type !== 'END' && draft.steps[key]?.next?.length === 1;
  const canFollow = (key: string, after: string) => key !== after && movable(key) && draft.steps[after]?.type !== 'END' && !draft.steps[after].next?.some((to) => to.to === key);
  const moveAfter = (key: string, after: string) => { if (canFollow(key, after)) edit((next) => {
    const moved = next.steps[key];
    const exit = moved.next![0].to;
    if (next.entry === key) next.entry = exit;
    Object.values(next.steps).forEach((item) => { if (!item.next?.some((to) => to.to === key)) return; const rest = item.next.flatMap((to) => (to.to !== key ? [to] : item.next!.some((other) => other.to === exit) ? [] : [{ ...to, to: exit }])); item.next = rest.length === 1 ? [{ to: rest[0].to }] : rest; });
    // Bước đích rẽ nhánh thì các nhánh nối tiếp từ bước vừa chuyển tới.
    moved.next = next.steps[after].next;
    next.steps[after].next = [{ to: key }];
    next.stepOrder = next.stepOrder.filter((item) => item !== key);
    next.stepOrder.splice(next.stepOrder.indexOf(after) + 1, 0, key);
    onSelect(key);
  }); };
  const straight = (from?: string) => { const first = from ? draft.steps[from] : undefined; const second = first?.next?.length === 1 ? draft.steps[first.next[0].to] : undefined; return Boolean(second && second.type !== 'END' && second.next?.length === 1 && Object.values(draft.steps).filter((item) => item.next?.some((to) => to.to === second.key)).length === 1); };
  const previous = Object.values(draft.steps).find((item) => item.next?.length === 1 && item.next[0].to === step.key)?.key;

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(280px,360px)_minmax(0,1fr)]">
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex rounded-md border p-0.5 text-sm">{(['list', 'diagram'] as const).map((value) => <button key={value} type="button" aria-pressed={mode === value} className={`rounded px-3 py-1 ${mode === value ? 'bg-primary-100 font-semibold text-primary-800' : ''}`} onClick={() => setMode(value)}>{value === 'list' ? 'Danh sách' : 'Sơ đồ'}</button>)}</div>
          {!readOnly && <button type="button" className="btn-secondary" onClick={() => setAdding({ title: '', type: 'FORM' })}><Plus className="h-4 w-4" />Thêm bước</button>}
        </div>
        {mode === 'list' ? (
          <ol className="surface-card p-2">{draft.stepOrder.map((key, index) => { const item = draft.steps[key]; return (
            <li key={key} className={`flex items-stretch rounded-md border-b-2 ${target === key ? 'border-primary-700' : 'border-transparent'} ${key === step.key ? 'bg-primary-100' : 'hover:bg-[#F7F7F8]'} ${dragging === key ? 'opacity-50' : ''}`}
              draggable={!readOnly && movable(key)} onDragStart={(event) => { event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', key); setDragging(key); }} onDragEnd={() => { setDragging(''); setTarget(''); }}
              onDragOver={(event) => { if (dragging && canFollow(dragging, key)) { event.preventDefault(); setTarget(key); } }} onDragLeave={() => setTarget('')} onDrop={(event) => { event.preventDefault(); if (dragging) moveAfter(dragging, key); setDragging(''); setTarget(''); }}>
              <button type="button" aria-current={key === step.key ? 'true' : undefined} onClick={() => onSelect(key)} className="min-w-0 flex-1 px-3 py-2 text-left text-sm">
              <span className="font-medium">{index + 1}. {item.title}</span>{invalid.has(key) && <span className="ml-2 text-xs font-semibold text-[#B42318]">Có lỗi</span>}
              <span className="block text-xs text-[#667085]">{STEP_TYPE_LABELS[item.type]}{item.fields?.length ? ` · ${item.fields.length} ô` : ''}{item.documents?.length ? ` · ${item.documents.length} văn bản` : ''}{item.when ? ` · khi ${describeCondition(item.when, draft.fields)}` : ''}</span>
            </button>{!readOnly && movable(key) && <span aria-hidden title="Kéo để đổi thứ tự" className="flex cursor-grab items-center px-2 text-[#98A2B3]"><GripVertical className="h-4 w-4" /></span>}</li>); })}</ol>
        ) : <Diagram draft={draft} selected={step.key} onSelect={onSelect} invalid={invalid} />}
      </div>
      <section className="surface-card space-y-5 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-lg font-semibold">{step.title}</h3>
          {!readOnly && <div className="flex flex-wrap items-center gap-1">{movable(step.key) && draft.stepOrder.some((key) => canFollow(step.key, key)) && <select aria-label="Chuyển bước tới" className="input-field !w-44" value="" onChange={(event) => event.target.value && moveAfter(step.key, event.target.value)}><option value="">Chuyển tới sau…</option>{draft.stepOrder.filter((key) => canFollow(step.key, key)).map((key) => <option key={key} value={key}>{draft.steps[key].title}</option>)}</select>}<button type="button" aria-label="Đưa bước lên trước" className="btn-neutral !px-2 disabled:opacity-40" disabled={!straight(previous)} onClick={() => swap(previous!)}><ArrowUp className="h-4 w-4" /></button><button type="button" aria-label="Đưa bước ra sau" className="btn-neutral !px-2 disabled:opacity-40" disabled={!straight(step.key)} onClick={() => swap(step.key)}><ArrowDown className="h-4 w-4" /></button><button type="button" aria-label="Xóa bước" className="btn-neutral !px-2 !text-[#B42318] disabled:opacity-40" disabled={draft.stepOrder.length < 3} onClick={remove}><Trash2 className="h-4 w-4" /></button></div>}
        </div>
        <fieldset disabled={readOnly} className="space-y-5"><StepForm key={step.key} draft={draft} step={step} directory={directory} library={library} onOpenDocument={onOpenDocument} change={(patch) => edit((next) => { const target: any = next.steps[step.key]; Object.entries(patch).forEach(([key, value]) => { if (value === undefined) delete target[key]; else target[key] = value; }); })} edit={edit} /></fieldset>
      </section>
      {adding && <Modal title={`Thêm bước sau "${step.title}"`} onClose={() => setAdding(null)} footer={<button type="button" className="btn-primary disabled:opacity-50" disabled={!adding.title.trim()} onClick={insert}>Thêm bước</button>}>
        <Labeled label="Tên bước" required><input autoFocus className="input-field" value={adding.title} onChange={(event) => setAdding({ ...adding, title: event.target.value })} /></Labeled>
        <Labeled label="Loại bước"><select className="input-field" value={WORK[adding.type] ? 'WORK' : adding.type} onChange={(event) => setAdding({ ...adding, type: (event.target.value === 'WORK' ? 'FORM' : event.target.value) as StepType })}><option value="WORK">Người dùng làm</option>{Object.entries(STEP_TYPE_LABELS).filter(([key]) => !WORK[key]).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></Labeled>
        {WORK[adding.type] && <WorkPicker value={adding.type} onChange={(type) => setAdding({ ...adding, type })} />}
      </Modal>}
    </div>
  );
}

function StepForm({ draft, step, directory, library, onOpenDocument, change, edit }: { draft: WorkflowDraft; step: StepDef; directory: Directory | null; library: any[]; onOpenDocument: (code: string) => void; change: (patch: Partial<StepDef>) => void; edit: Edit }) {
  const conditions = useMemo(() => conditionOptions(draft.fields), [draft.fields]);
  const [creating, setCreating] = useState(false);
  const others = draft.stepOrder.filter((key) => key !== step.key);
  const fields = step.fields || [];
  const unusedFields = Object.values(draft.fields).filter((field) => !field.retired && !fields.some((item) => item.key === field.key));
  const usedDocuments = new Set(Object.values(draft.steps).flatMap((item) => item.documents || []));
  /** Đổi việc của bước. Phần không còn dùng được gỡ khỏi bước, lấy lại bằng Hoàn tác. */
  const setWork = (type: StepType) => {
    const dropped = [...(type !== 'FORM' && fields.length ? [`${fields.length} ô nhập`] : []), ...(type !== 'FORM' && step.documents?.length ? [`${step.documents.length} văn bản`] : []), ...(type === 'CONFIRM' && step.attachments?.length ? [`${step.attachments.length} tệp phải nộp`] : [])];
    if (dropped.length && !window.confirm(`Bước này đang có ${dropped.join(', ')}. Gỡ khỏi bước?`)) return;
    change({ type, ...(type === 'FORM' ? {} : { fields: undefined, documents: undefined }), ...(type === 'CONFIRM' ? { attachments: undefined } : type === 'ATTACHMENT' && !step.attachments?.length ? { attachments: [newAttachment(draft, step)] } : {}) });
  };
  const move = (index: number, by: number) => { const next = [...fields]; [next[index], next[index + by]] = [next[index + by], next[index]]; change({ fields: next }); };
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <Labeled label="Tên bước" required><input className="input-field" value={step.title} onChange={(event) => change({ title: event.target.value })} /></Labeled>
        <Labeled label="Loại bước"><select className="input-field" value={WORK[step.type] ? 'WORK' : step.type} onChange={(event) => { const type = (event.target.value === 'WORK' ? 'FORM' : event.target.value) as StepType; change({ type, ...(type === 'END' ? { next: undefined, outcome: step.outcome || 'SUCCESS' } : { outcome: undefined }) }); }}><option value="WORK">Người dùng làm</option>{Object.entries(STEP_TYPE_LABELS).filter(([key]) => !WORK[key]).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></Labeled>
        <Labeled label="Hướng dẫn cho người dùng" className="sm:col-span-2"><input className="input-field" value={step.help || ''} onChange={(event) => change({ help: event.target.value || undefined })} /></Labeled>
      </div>
      {WORK[step.type] && <WorkPicker value={step.type} onChange={setWork} />}
      {step.type === 'END' && <Labeled label="Kết quả"><select className="input-field sm:!w-72" value={step.outcome || ''} onChange={(event) => change({ outcome: event.target.value as 'SUCCESS' })}><option value="SUCCESS">Thành công, hồ sơ sau dùng được</option><option value="FAILED">Không thành công, chỉ cho làm lại</option></select></Labeled>}
      {step.type !== 'END' && <>
        <AssigneeEditor step={step} directory={directory} onChange={(assignee) => change({ assignee })} />
        <ConditionEditor label="Bước áp dụng khi" value={step.when} fields={conditions} onChange={(when) => change({ when })} />
        {step.when && <Labeled label="Lý do ghi lại khi bỏ qua"><input className="input-field" value={step.skipReason || ''} onChange={(event) => change({ skipReason: event.target.value || undefined })} /></Labeled>}
      </>}
      {!isGate(step) && step.type !== 'END' && <>
        {/* Bước chỉ nộp tệp hoặc chỉ bấm hoàn thành thì ẩn phần không dùng, trừ khi quy trình cũ đã khai sẵn. */}
        {(!['ATTACHMENT', 'CONFIRM'].includes(step.type) || fields.length > 0) && <fieldset className="space-y-2 rounded-md border p-3"><legend className="px-1 text-sm font-medium">Trường trên màn hình</legend>
          {fields.map((item, index) => { const field = draft.fields[item.key]; return (
            <details key={item.key} className="rounded-md border px-3 py-2 text-sm"><summary className="cursor-pointer"><span className="font-medium">{field?.label || `${item.key} (không còn)`}</span><span className="text-[#667085]">{item.required ? ' · bắt buộc' : item.requiredWhen ? ` · bắt buộc khi ${describeCondition(item.requiredWhen, draft.fields)}` : ''}{item.visibleWhen ? ` · hiện khi ${describeCondition(item.visibleWhen, draft.fields)}` : ''}{item.readonly ? ' · chỉ xem' : ''}</span></summary>
              <div className="mt-3 space-y-3"><div className="flex flex-wrap items-center gap-4"><Check label="Bắt buộc" checked={!!item.required} onChange={(required) => change({ fields: fields.map((other, position) => (position === index ? { ...other, required } : other)) })} /><Check label="Chỉ xem" checked={!!item.readonly} onChange={(readonly) => change({ fields: fields.map((other, position) => (position === index ? { ...other, readonly } : other)) })} />
                <button type="button" disabled={!index} className="disabled:opacity-40" onClick={() => move(index, -1)}>Lên</button><button type="button" disabled={index === fields.length - 1} className="disabled:opacity-40" onClick={() => move(index, 1)}>Xuống</button><button type="button" className="text-[#B42318]" onClick={() => change({ fields: fields.filter((_, position) => position !== index) })}>Bỏ khỏi bước</button></div>
                {!item.required && <ConditionEditor label="Bắt buộc khi" empty="Không bắt buộc" value={item.requiredWhen} fields={conditions} onChange={(requiredWhen) => change({ fields: fields.map((other, position) => (position === index ? clean({ ...other, requiredWhen }) : other)) })} />}
                <ConditionEditor label="Hiển thị khi" empty="Luôn hiển thị" value={item.visibleWhen} fields={conditions} onChange={(visibleWhen) => change({ fields: fields.map((other, position) => (position === index ? clean({ ...other, visibleWhen }) : other)) })} /></div></details>); })}
          <Picker label="Thêm trường vào bước" options={unusedFields.map((field) => [field.key, field.label])} onPick={(key) => change({ fields: [...fields, { key, required: draft.fields[key].source.kind === 'INPUT' }] })} />
          <button type="button" className="text-sm font-semibold text-primary-800" onClick={() => setCreating(true)}>Tạo trường mới</button>
          {creating && <NewField draft={draft} library={library} onClose={() => setCreating(false)} onCreate={(field) => { edit((next) => { next.fields[field.key] = field; (next.steps[step.key].fields ??= []).push({ key: field.key, required: field.source.kind === 'INPUT' }); }); setCreating(false); }} />}
        </fieldset>}
        {(!['ATTACHMENT', 'CONFIRM'].includes(step.type) || !!step.documents?.length) && <fieldset className="space-y-2 rounded-md border p-3"><legend className="px-1 text-sm font-medium">Văn bản sinh từ bước này</legend>
          {step.documents?.map((code) => <p key={code} className="flex items-center justify-between gap-3 text-sm"><button type="button" className="text-left font-medium text-primary-800 hover:underline" onClick={() => onOpenDocument(code)}>{draft.documents[code]?.title || code}</button><button type="button" className="text-[#B42318]" onClick={() => change({ documents: step.documents!.filter((item) => item !== code) })}>Bỏ khỏi bước</button></p>)}
          {!step.documents?.length && <p className="text-sm text-[#667085]">Chưa có văn bản nào.</p>}
          <Picker label="Chọn văn bản chưa gắn bước" options={Object.values(draft.documents).filter((document) => !usedDocuments.has(document.code)).map((document) => [document.code, document.title])} onPick={(code) => change({ documents: [...(step.documents || []), code] })} />
          <button type="button" className="text-sm font-semibold text-primary-800" onClick={() => { let code = ''; edit((next) => { code = addDocument(next, step.title, step.key); }); onOpenDocument(code); }}>Thêm mẫu Word cho bước này</button>
        </fieldset>}
        {(step.type !== 'CONFIRM' || !!step.attachments?.length) && <fieldset className="space-y-3 rounded-md border p-3"><legend className="px-1 text-sm font-medium">Tệp người dùng phải nộp</legend>
          {step.attachments?.map((item, index) => { const set = (patch: object) => change({ attachments: step.attachments!.map((other, position) => (position === index ? clean({ ...other, ...patch }) : other)) }); return (
            <div key={item.code} className="space-y-3 rounded-md border p-3"><Labeled label="Tên tệp"><input className="input-field" value={item.label} onChange={(event) => set({ label: event.target.value })} /></Labeled>
              <div className="flex flex-wrap gap-4">{FORMATS.map((format) => <Check key={format} label={format.toUpperCase()} checked={item.accept.includes(format)} onChange={(on) => set({ accept: on ? [...item.accept, format] : item.accept.filter((value) => value !== format) })} />)}</div>
              <div className="flex flex-wrap items-center gap-4"><Check label="Bắt buộc" checked={!!item.required} onChange={(required) => set({ required })} /><Check label="Nhận nhiều tệp" checked={!!item.multiple} onChange={(multiple) => set({ multiple })} /><Check label="Cho nộp sớm trước khi tới bước" checked={!!item.earlyAccess} onChange={(earlyAccess) => set({ earlyAccess })} /><button type="button" className="text-sm text-[#B42318]" onClick={() => change({ attachments: step.attachments!.filter((_, position) => position !== index) })}>Bỏ tệp này</button></div>
              {!item.required && <ConditionEditor label="Bắt buộc khi" empty="Không bắt buộc" value={item.requiredWhen} fields={conditions} onChange={(requiredWhen) => set({ requiredWhen })} />}</div>); })}
          <button type="button" className="text-sm font-semibold text-primary-800" onClick={() => change({ attachments: [...(step.attachments || []), newAttachment(draft, step)] })}>Thêm tệp</button>
        </fieldset>}
        {step.type === 'CHILDREN' && step.children && <fieldset className="grid gap-4 rounded-md border p-3 sm:grid-cols-2"><legend className="px-1 text-sm font-medium">Hồ sơ con</legend>
          <Labeled label="Mở theo từng dòng của bảng"><select className="input-field" value={step.children.collection} onChange={(event) => change({ children: { ...step.children!, collection: event.target.value } })}><option value="">— Chọn bảng —</option>{Object.values(draft.fields).filter((field) => field.type === 'table').map((field) => <option key={field.key} value={field.key}>{field.label}</option>)}</select></Labeled>
          <Labeled label="Khi nào được đi tiếp"><select className="input-field" value={step.children.join} onChange={(event) => change({ children: { ...step.children!, join: event.target.value as 'ALL' } })}><option value="NONE">Không chờ hồ sơ con</option><option value="ANY">Có ít nhất một hồ sơ con xong</option><option value="ALL">Mọi hồ sơ con đều xong</option></select></Labeled>
          <div className="flex flex-wrap gap-3 sm:col-span-2">{Object.entries(CASE_TYPE_LABELS).filter(([key]) => !key.startsWith('LEGACY_')).map(([key, name]) => <Check key={key} label={name} checked={step.children!.caseTypes.includes(key)} onChange={(on) => change({ children: { ...step.children!, caseTypes: on ? [...step.children!.caseTypes, key] : step.children!.caseTypes.filter((item) => item !== key) } })} />)}</div></fieldset>}
      </>}
      {step.type === 'REVIEW' && <>
        <Labeled label="Khi trả hồ sơ, người lập làm lại từ"><select className="input-field" value={step.returnTo || 'AUTHOR'} onChange={(event) => change({ returnTo: event.target.value })}><option value="AUTHOR">Người lập tự chọn chỗ sửa</option>{draft.stepOrder.slice(0, draft.stepOrder.indexOf(step.key)).filter((key) => !isGate(draft.steps[key])).map((key) => <option key={key} value={key}>{draft.steps[key].title}</option>)}</select></Labeled>
        <fieldset className="rounded-md border p-3"><legend className="px-1 text-sm font-medium">Trường người thẩm định được sửa</legend><div className="flex flex-wrap gap-x-5 gap-y-2">{Object.values(draft.fields).filter((field) => field.source.kind === 'INPUT' && !field.material && field.type !== 'file' && !field.retired).map((field) => <Check key={field.key} label={field.label} checked={!!step.editableFields?.includes(field.key)} onChange={(on) => change({ editableFields: on ? [...(step.editableFields || []), field.key] : step.editableFields!.filter((key) => key !== field.key) })} />)}</div></fieldset>
      </>}
      {step.type === 'APPROVAL' && <Labeled label="Khi từ chối"><select className="input-field" value={step.rejectTo || 'AUTHOR'} onChange={(event) => change({ rejectTo: event.target.value as 'REVIEW' })}><option value="REVIEW">Chuyển về người thẩm định để trả người lập</option><option value="AUTHOR">Trả thẳng người lập</option></select></Labeled>}
      {step.type !== 'END' && <Transitions draft={draft} step={step} others={others} conditions={conditions} onChange={(next) => change({ next })} />}
      {draft.entry !== step.key && step.type !== 'END' && <button type="button" className="text-sm font-semibold text-primary-800" onClick={() => edit((next) => { next.entry = step.key; })}>Đặt làm bước đầu tiên</button>}
    </>
  );
}
const clean = <T extends object>(value: T): T => Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)) as T;

function Picker({ label, options, onPick }: { label: string; options: Array<[string, string]>; onPick: (key: string) => void }) {
  if (!options.length) return null;
  return <select aria-label={label} className="input-field" value="" onChange={(event) => event.target.value && onPick(event.target.value)}><option value="">{label}…</option>{options.map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select>;
}

function AssigneeEditor({ step, directory, onChange }: { step: StepDef; directory: Directory | null; onChange: (value: Assignee | undefined) => void }) {
  const kind = step.assignee?.kind || 'AUTHOR';
  const value = step.assignee && 'value' in step.assignee ? step.assignee.value : '';
  const options: Array<[string, string]> = kind === 'PERMISSION' ? (directory?.permissions || []).map((item) => [item.key, item.displayName]) : kind === 'DYNAMIC_ROLE' ? (directory?.roles || []).map((name) => [name, name]) : (directory?.users || []).map((user) => [user.id, `${user.name}${user.department ? ` · ${user.department}` : ''}`]);
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Labeled label="Người xử lý"><select className="input-field" value={kind} onChange={(event) => { const next = event.target.value as Assignee['kind']; onChange(next === 'AUTHOR' ? undefined : next === 'PROJECT_MEMBER' || next === 'PROJECT_OWNER' ? { kind: next } : { kind: next as 'USER', value: '' }); }}>
        {!isGate(step) && <option value="AUTHOR">Người lập hồ sơ</option>}{isGate(step) && kind === 'AUTHOR' && <option value="AUTHOR">— Chưa chọn —</option>}<option value="PROJECT_OWNER">Chủ dự án</option><option value="PROJECT_MEMBER">Thành viên dự án</option><option value="PERMISSION">Người có quyền</option><option value="DYNAMIC_ROLE">Người có vai trò</option><option value="USER">Một người cụ thể</option></select></Labeled>
      {['PERMISSION', 'DYNAMIC_ROLE', 'USER'].includes(kind) && <Labeled label={kind === 'USER' ? 'Người' : kind === 'PERMISSION' ? 'Quyền' : 'Vai trò'} required><select className="input-field" value={value} onChange={(event) => onChange({ kind: kind as 'USER', value: event.target.value })}><option value="">— Chọn —</option>{value && !options.some(([key]) => key === value) && <option value={value}>{value} (không còn hiệu lực)</option>}{options.map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></Labeled>}
    </div>
  );
}

function Transitions({ draft, step, others, conditions, onChange }: { draft: WorkflowDraft; step: StepDef; others: string[]; conditions: Record<string, FieldDef>; onChange: (next: StepDef['next']) => void }) {
  const next = step.next || [];
  const branching = next.length > 1;
  const set = (index: number, patch: object) => onChange(next.map((item, position) => (position === index ? clean({ ...item, ...patch }) : item)));
  return (
    <fieldset className="space-y-3 rounded-md border p-3"><legend className="px-1 text-sm font-medium">Đi tiếp</legend>
      {next.map((item, index) => (
        <div key={index} className="space-y-2">
          <div className="flex flex-wrap items-center gap-3"><select aria-label={`Đích thứ ${index + 1}`} className="input-field sm:!w-72" value={item.to} onChange={(event) => set(index, { to: event.target.value })}><option value="">— Chọn bước —</option>{others.map((key) => <option key={key} value={key}>{draft.steps[key].title}</option>)}</select>
            {branching && <><Check label="Mọi trường hợp còn lại" checked={!!item.otherwise} onChange={(otherwise) => set(index, { otherwise: otherwise || undefined, when: undefined })} /><button type="button" className="text-sm text-[#B42318]" onClick={() => { const rest = next.filter((_, position) => position !== index); onChange(rest.length === 1 ? [{ to: rest[0].to }] : rest); }}>Bỏ nhánh</button></>}</div>
          {branching && !item.otherwise && <ConditionEditor label={`Đi tới "${draft.steps[item.to]?.title || '…'}" khi`} empty="Chưa có điều kiện" value={item.when} fields={conditions} onChange={(when: Condition | undefined) => set(index, { when })} />}
        </div>
      ))}
      <button type="button" className="text-sm font-semibold text-primary-800" onClick={() => onChange([...next, { to: others.at(-1) || '' }])}>{next.length ? 'Thêm nhánh' : 'Thêm đích'}</button>
    </fieldset>
  );
}

/** Sơ đồ theo tầng: tầng của bước là đường dài nhất từ bước đầu. */
function Diagram({ draft, selected, onSelect, invalid }: { draft: WorkflowDraft; selected: string; onSelect: (key: string) => void; invalid: Set<string> }) {
  const { nodes, edges, width, height } = useMemo(() => {
    const level = new Map<string, number>();
    const visit = (key: string, depth: number, trail: Set<string>) => { if (trail.has(key) || !draft.steps[key] || (level.get(key) ?? -1) >= depth) return; level.set(key, depth); draft.steps[key].next?.forEach((item) => visit(item.to, depth + 1, new Set([...trail, key]))); };
    visit(draft.entry, 0, new Set());
    const deepest = Math.max(0, ...level.values());
    draft.stepOrder.forEach((key) => { if (!level.has(key)) level.set(key, deepest + 1); });
    const rows = new Map<number, string[]>();
    draft.stepOrder.forEach((key) => rows.set(level.get(key)!, [...(rows.get(level.get(key)!) || []), key]));
    const widest = Math.max(...[...rows.values()].map((row) => row.length));
    const width = Math.max(320, widest * 190);
    const nodes = [...rows].flatMap(([depth, row]) => row.map((key, index) => ({ key, x: (width / (row.length + 1)) * (index + 1), y: depth * 96 + 30 })));
    const at = new Map(nodes.map((node) => [node.key, node]));
    const edges = nodes.flatMap((node) => (draft.steps[node.key].next || []).flatMap((item) => { const to = at.get(item.to); return to ? [{ from: node, to, label: item.when ? describeCondition(item.when, draft.fields) : item.otherwise ? 'còn lại' : '' }] : []; }));
    return { nodes, edges, width, height: (Math.max(...level.values()) + 1) * 96 };
  }, [draft]);
  return (
    <div className="surface-card overflow-auto p-2" style={{ maxHeight: '70vh' }}>
      <svg width={width} height={height} role="group" aria-label="Sơ đồ quy trình">
        <defs><marker id="mui-ten" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0 10 5 0 10z" fill="#667085" /></marker></defs>
        {edges.map(({ from, to, label }, index) => { const long = to.y - from.y > 96; const bend = long ? (from.x > width / 2 ? -110 : 110) : 0; return <g key={index}><path d={`M${from.x} ${from.y + 24} C${from.x + bend} ${from.y + 60} ${to.x + bend} ${to.y - 60} ${to.x} ${to.y - 25}`} fill="none" stroke="#98A2B3" strokeWidth={1.5} markerEnd="url(#mui-ten)" />{label && <text x={(from.x + to.x) / 2 + bend * 0.7} y={(from.y + to.y) / 2} textAnchor="middle" fontSize={10} fill="#475467" stroke="#fff" strokeWidth={3} paintOrder="stroke">{label.length > 30 ? `${label.slice(0, 29)}…` : label}<title>{label}</title></text>}</g>; })}
        {nodes.map(({ key, x, y }) => { const step = draft.steps[key]; const active = key === selected; return (
          <g key={key} role="button" tabIndex={0} aria-label={`${step.title}, ${STEP_TYPE_LABELS[step.type]}`} className="cursor-pointer" onClick={() => onSelect(key)} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onSelect(key); } }}>
            <rect x={x - 82} y={y - 24} width={164} height={48} rx={step.type === 'END' ? 24 : 6} fill={active ? '#F5E7E8' : '#fff'} stroke={invalid.has(key) ? '#B42318' : active ? '#8B1E24' : '#D0D5DD'} strokeWidth={active || invalid.has(key) ? 2 : 1} strokeDasharray={step.when ? '5 3' : undefined} />
            <text x={x} y={y - 3} textAnchor="middle" fontSize={12} fontWeight={600} fill="#1F2328">{step.title.length > 23 ? `${step.title.slice(0, 22)}…` : step.title}</text><text x={x} y={y + 13} textAnchor="middle" fontSize={10} fill="#667085">{STEP_TYPE_LABELS[step.type]}</text><title>{step.title}</title>
          </g>); })}
      </svg>
      <p className="px-2 pb-1 text-xs text-[#667085]">Viền đứt: bước chỉ áp dụng khi đủ điều kiện.</p>
    </div>
  );
}
