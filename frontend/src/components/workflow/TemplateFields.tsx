'use client';

import { useMemo, useState } from 'react';
import { Settings2 } from 'lucide-react';
import { newKey } from '@/lib/workflow-api';
import { Binding, columnsOf, DocumentDef, FIELD_TYPE_LABELS, FORMAT_LABELS, FieldDef, FieldType, Occurrence, SOURCE_LABELS, TemplateAnalysis, unique, WorkflowDraft } from '@/lib/workflow-types';
import { Edit, FieldDialog, fieldUsage } from './FieldsTab';
import { Check, IssueList, Labeled } from './ui';

const rowKey = (item: Occurrence) => (item.table ? `${item.part}|${item.table.replace(/\/C\d+$/, '')}` : `${item.part}|P${item.paragraph}`);
const INLINE_TYPES: FieldType[] = ['text', 'textarea', 'date', 'money', 'integer', 'decimal', 'boolean', 'select', 'list'];
const bindingsOf = (document: DocumentDef) => [...Object.values(document.bindings.byName), ...Object.values(document.bindings.byOccurrence || {})];

/** Đổi kiểu ô nhập và bỏ cách in không còn hợp với kiểu mới. */
function changeType(draft: WorkflowDraft, key: string, type: FieldType) {
  const field = draft.fields[key];
  field.type = type;
  if (type === 'select') field.options ??= [{ code: 'LUA_CHON_1', label: 'Lựa chọn 1' }]; else delete field.options;
  Object.values(draft.documents).flatMap(bindingsOf).filter((binding) => binding.field === key).forEach((binding) => { if (type === 'date') binding.format = 'viShortDate'; else delete binding.format; });
}
/** Bắt buộc nhập và cho phép in trống luôn đi cùng nhau, để không còn ô vừa bỏ trống được vừa chặn in. */
function changeRequired(draft: WorkflowDraft, key: string, required: boolean) {
  Object.values(draft.steps).forEach((step) => step.fields?.forEach((item) => { if (item.key === key) { item.required = required; delete item.requiredWhen; } }));
  delete draft.fields[key].required;
  Object.values(draft.documents).flatMap(bindingsOf).filter((binding) => binding.field === key).forEach((binding) => { if (required) delete binding.allowBlank; else binding.allowBlank = true; });
}

export function TemplateFields({ draft, edit, document, analysis, readOnly, releasedFields, busy, onDetect }: { draft: WorkflowDraft; edit: Edit; document: DocumentDef; analysis: TemplateAnalysis; readOnly: boolean; releasedFields: string[]; busy: boolean; onDetect: () => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const change = (patch: (target: DocumentDef) => void) => edit((next) => patch(next.documents[document.code]));
  const regions = Object.values(document.repeats || {});
  const regionOf = useMemo(() => {
    const result = new Map<string, string>();
    for (const region of regions) { const anchor = analysis.occurrences.find((item) => item.id === region.anchor); if (anchor) analysis.occurrences.filter((item) => rowKey(item) === rowKey(anchor)).forEach((item) => result.set(item.id, region.id)); }
    return result;
  }, [regions, analysis]);
  const names = analysis.names.map((item) => ({ ...item, places: analysis.occurrences.filter((place) => place.name === item.name && !regionOf.has(place.id)) })).filter((item) => item.places.length)
    .map((item) => { const own = document.bindings.byName[item.name]; const each = item.places.map((place) => document.bindings.byOccurrence?.[place.id] || (item.ambiguous ? undefined : own)); return { ...item, binding: own || each.find(Boolean), missing: each.some((binding) => !binding) }; });
  const missing = names.filter((item) => item.missing);
  // Nhiều biến cùng lấy từ một ô, như ngày, tháng, năm, thì hiện thành một dòng.
  const groups = names.reduce<Array<typeof names>>((result, item) => { const same = item.missing ? undefined : result.find(([first]) => !first.missing && first.binding!.field === item.binding!.field); if (same) same.push(item); else result.push([item]); return result; }, []);
  const typed = groups.filter(([item]) => !item.missing && draft.fields[item.binding!.field]?.source.kind === 'INPUT').length;
  const scalar: Array<[string, string]> = Object.values(draft.fields).filter((field) => field.type !== 'table' && !field.retired).map((field) => [field.key, field.label]);
  const setOccurrence = (id: string, binding: Binding | undefined) => change((target) => { target.bindings.byOccurrence ??= {}; if (binding) target.bindings.byOccurrence[id] = binding; else delete target.bindings.byOccurrence[id]; });
  const setName = (name: string, binding: Binding | undefined) => change((target) => { if (binding) target.bindings.byName[name] = binding; else delete target.bindings.byName[name]; });
  const sameEverywhere = (name: string, places: Occurrence[]) => { const field = Object.values(draft.fields).find((item) => item.type !== 'table' && !item.retired && (item.aliases?.includes(name) || item.key.toLowerCase() === name.toLowerCase())); return field ? () => change((target) => { target.bindings.byOccurrence ??= {}; places.forEach((place) => { target.bindings.byOccurrence![place.id] = { field: field.key }; }); }) : null; };
  const review = analysis.issues.filter((issue) => issue.ackId);
  const problems = analysis.issues.filter((issue) => !issue.ackId && issue.code !== 'NON_STANDARD_NAME');

  return (
    <fieldset disabled={readOnly} className="min-w-0 space-y-5">
      {(problems.length > 0 || review.length > 0) && <section className="surface-card p-5"><h3 className="font-semibold">Điểm cần xem trong tệp Word</h3><IssueList issues={problems} />
        {review.map((issue) => <div key={issue.ackId} className="mt-2"><Check label={`Đã xem và chấp nhận: ${issue.message}`} checked={!!document.acknowledged?.includes(issue.ackId!)} onChange={(on) => change((target) => { target.acknowledged = on ? [...(target.acknowledged || []), issue.ackId!] : target.acknowledged!.filter((item) => item !== issue.ackId); })} /></div>)}</section>}
      <section className="surface-card p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><div><h3 className="font-semibold">Ô cần điền</h3><p className="text-sm text-[#667085]">{names.length ? `${[`${typed} ô người lập điền`, groups.length - typed - missing.length ? `${groups.length - typed - missing.length} ô hệ thống tự điền` : '', missing.length ? `${missing.length} biến chưa có ô` : ''].filter(Boolean).join(', ')}.` : 'Mẫu không có biến ngoài bảng nhiều dòng.'}</p></div>
          {missing.some((item) => !item.ambiguous) && <button type="button" className="btn-secondary" disabled={busy} onClick={onDetect}>Tự tạo ô còn thiếu</button>}</div>
        <ul className="divide-y border-y">{groups.map((group) => {
          const [item] = group;
          const field = item.binding && draft.fields[item.binding.field];
          const input = field?.source.kind === 'INPUT' && field.type !== 'table' ? field : null;
          const shared = field ? Object.values(draft.documents).filter((other) => other.code !== document.code && bindingsOf(other).some((binding) => binding.field === field.key)).map((other) => other.title) : [];
          const required = !!input && Object.values(draft.steps).some((step) => step.fields?.some((entry) => entry.key === input.key && entry.required));
          const useOne = item.ambiguous && item.missing ? sameEverywhere(item.name, item.places) : null;
          return (
            <li key={item.name} className="py-3">
              <div className="grid items-center gap-x-4 gap-y-2 md:grid-cols-[minmax(130px,1fr)_minmax(180px,1.6fr)_150px_100px]">
                <p className="break-words text-sm font-medium">{group.map((entry) => `{{${entry.name}}}`).join(' ')}{group.length === 1 && item.places.length > 1 && <span className="font-normal text-[#667085]"> · {item.places.length} chỗ</span>}</p>
                {item.missing ? <div className="text-sm text-[#B42318] md:col-span-3">{item.ambiguous ? <>Tên này có thể chỉ nhiều loại giá. {useOne && <button type="button" className="font-semibold text-primary-800 underline" onClick={useOne}>Dùng một giá trị cho cả {item.places.length} chỗ</button>}{useOne ? ' hoặc chọn riêng ở dưới.' : 'Chọn riêng từng chỗ ở dưới.'}</> : 'Chưa có ô nhập.'}</div>
                  : input ? <>
                    <input aria-label={`Nhãn của ${item.name}`} className="input-field" value={input.label} onChange={(event) => edit((next) => { next.fields[input.key].label = event.target.value; })} />
                    <select aria-label={`Kiểu của ${item.name}`} className="input-field" value={input.type} disabled={releasedFields.includes(input.id)} title={releasedFields.includes(input.id) ? 'Ô đã phát hành không đổi kiểu được' : undefined} onChange={(event) => { const type = event.target.value as FieldType; edit((next) => changeType(next, input.key, type)); if (type === 'select') setOpen(input.key); }}>{(INLINE_TYPES.includes(input.type) ? INLINE_TYPES : [input.type, ...INLINE_TYPES]).map((type) => <option key={type} value={type}>{FIELD_TYPE_LABELS[type]}</option>)}</select>
                    <Check label="Bắt buộc" checked={required} onChange={(on) => edit((next) => changeRequired(next, input.key, on))} />
                  </> : <p className="text-sm md:col-span-3">{field?.label || item.binding!.field} <span className="text-[#667085]">· {field ? SOURCE_LABELS[field.source.kind] : 'Lấy từ hệ thống'}</span></p>}
              </div>
              <details className="mt-1 text-sm" open={item.missing && item.ambiguous ? true : undefined}><summary className="w-fit cursor-pointer text-[#667085] hover:text-primary-800">Tùy chỉnh{shared.length ? ` · dùng chung với ${shared.join(', ')}` : ''}</summary>
                <div className="mt-2 space-y-3 rounded-md bg-[#F7F7F8] p-3">
                  {field && <button type="button" className="inline-flex items-center gap-1.5 font-semibold text-primary-800" onClick={() => setOpen(field.key)}><Settings2 className="h-4 w-4" />Thiết lập đầy đủ của ô này</button>}
                  {group.map((entry) => <div key={entry.name} className="space-y-2">
                    {group.length > 1 && <p className="font-medium">{`{{${entry.name}}}`}</p>}
                    {!entry.ambiguous && <BindingInput label={entry.name} value={document.bindings.byName[entry.name]} options={scalar} fields={draft.fields} onChange={(binding) => setName(entry.name, binding)} />}
                    {(entry.places.length > 1 || entry.ambiguous) ? <div className="space-y-3"><p className="font-medium">Chọn riêng từng chỗ</p>{entry.places.map((place) => <div key={place.id}><p className="mb-1 text-xs text-[#475467]">…{place.context}…</p><BindingInput label={`${entry.name}, chỗ "${place.context.slice(0, 40)}"`} empty={entry.ambiguous ? undefined : 'Theo lựa chọn chung'} value={document.bindings.byOccurrence?.[place.id]} options={scalar} fields={draft.fields} onChange={(binding) => setOccurrence(place.id, binding)} /></div>)}</div>
                      : <p className="text-xs text-[#475467]">…{entry.places[0].context}…</p>}
                  </div>)}
                </div></details>
            </li>); })}</ul>
      </section>
      <RepeatRows {...{ draft, edit, document, analysis, regionOf, scalar, setOccurrence, releasedFields }} onOpenField={setOpen} />
      {open && draft.fields[open] && <FieldDialog draft={draft} field={draft.fields[open]} readOnly={readOnly} typeLocked={releasedFields.includes(draft.fields[open].id)} onClose={() => setOpen(null)} onChange={(field) => edit((next) => { next.fields[field.key] = field; })} onDelete={() => { edit((next) => { delete next.fields[open]; }); setOpen(null); }} />}
    </fieldset>
  );
}

function RepeatRows({ draft, edit, document, analysis, regionOf, scalar, setOccurrence, releasedFields, onOpenField }: { draft: WorkflowDraft; edit: Edit; document: DocumentDef; analysis: TemplateAnalysis; regionOf: Map<string, string>; scalar: Array<[string, string]>; setOccurrence: (id: string, binding: Binding | undefined) => void; releasedFields: string[]; onOpenField: (key: string) => void }) {
  const regions = Object.values(document.repeats || {});
  const tables = Object.values(draft.fields).filter((field) => field.type === 'table');
  const rows = analysis.occurrences.filter((item, index, all) => !regionOf.has(item.id) && all.findIndex((other) => rowKey(other) === rowKey(item)) === index);
  const tableRows = rows.filter((item) => item.table);
  if (!regions.length && !tableRows.length && !tables.length) return null;
  const change = (patch: (target: DocumentDef) => void) => edit((next) => patch(next.documents[document.code]));
  const label = (anchor: Occurrence) => { const cells = analysis.occurrences.filter((item) => rowKey(item) === rowKey(anchor)).map((item) => `{{${item.name}}}`); return `${anchor.table ? 'Hàng' : 'Đoạn'} có ${cells.slice(0, 4).join(', ')}${cells.length > 4 ? '…' : ''}`; };

  /** Các ô lẻ trong một hàng thành các cột của một bảng nhập nhiều dòng. */
  const makeTable = (anchor: Occurrence) => edit((next) => {
    const target = next.documents[document.code];
    const cells = analysis.occurrences.filter((item) => rowKey(item) === rowKey(anchor));
    const key = unique('bangChiTiet', next.fields);
    const columns: Record<string, FieldDef> = {};
    const old = new Set<string>();
    target.bindings.byOccurrence ??= {};
    for (const cell of cells) {
      if (/^stt$/i.test(cell.name)) { target.bindings.byOccurrence[cell.id] = { field: 'row.index' }; continue; }
      const binding: Binding | undefined = target.bindings.byOccurrence[cell.id] || target.bindings.byName[cell.name];
      const source: FieldDef | undefined = binding && next.fields[binding.field];
      const columnKey = Object.keys(columns).find((item) => columns[item].aliases?.includes(cell.name)) || unique(source?.key || `cot${Object.keys(columns).length + 1}`, { ...columns, id: 1, index: 1 });
      columns[columnKey] ??= { id: newKey(), key: columnKey, label: source?.label || cell.name, type: source && !['table', 'file', 'list'].includes(source.type) ? source.type : 'text', ...(source?.options ? { options: structuredClone(source.options) } : {}), source: { kind: 'INPUT' }, required: true, aliases: [cell.name] };
      target.bindings.byOccurrence[cell.id] = { field: `row.${columnKey}`, ...(columns[columnKey].type === 'date' ? { format: 'viShortDate' } : {}) };
      if (analysis.occurrences.every((item) => item.name !== cell.name || rowKey(item) === rowKey(anchor))) { delete target.bindings.byName[cell.name]; if (source?.source.kind === 'INPUT') old.add(source.key); }
    }
    next.fields[key] = { id: newKey(), key, label: 'Bảng chi tiết', type: 'table', source: { kind: 'INPUT' }, group: document.title, columns, columnOrder: Object.keys(columns), minRows: 1 };
    target.repeats ??= {};
    const id = unique('lap', target.repeats);
    target.repeats[id] = { id, kind: anchor.table ? 'tableRow' : 'paragraph', anchor: anchor.id, collection: key, onEmpty: 'error' };
    const step = Object.values(next.steps).find((item) => item.documents?.includes(document.code));
    if (step) (step.fields ??= []).push({ key, required: true });
    // Ô lẻ cũ không còn in ở đâu thì gỡ khỏi màn hình; trường đã phát hành được giữ lại cho hồ sơ cũ.
    old.forEach((item) => { if (!removable(next, item)) return; hideField(next, item); if (!releasedFields.includes(next.fields[item].id)) delete next.fields[item]; });
  });
  return (
    <section className="surface-card p-5"><h3 className="font-semibold">Bảng nhiều dòng</h3><p className="mb-3 text-sm text-[#667085]">Mỗi dòng người lập nhập sinh một dòng trong Word, giữ định dạng của dòng mẫu.</p>
      <div className="space-y-3">{regions.map((region) => { const table: FieldDef | undefined = draft.fields[region.collection]; const places = analysis.occurrences.filter((item) => regionOf.get(item.id) === region.id); const update = (patch: object) => change((target) => { Object.assign(target.repeats![region.id], patch); }); return (
        <div key={region.id} className="space-y-3 rounded-md border p-3">
          <div className="flex flex-wrap items-center gap-3"><p className="mr-auto text-sm"><strong>{table?.label || 'Không còn bảng'}</strong>{table && <span className="text-[#667085]"> · {columnsOf(table).map((column) => column.label).join(', ')}</span>}</p>{table && <button type="button" className="text-sm font-semibold text-primary-800" onClick={() => onOpenField(table.key)}>Sửa bảng và các cột</button>}</div>
          {!places.length && <p role="alert" className="text-sm text-[#B42318]">Không còn tìm thấy dòng mẫu này trong tệp Word.</p>}
          <details className="text-sm"><summary className="w-fit cursor-pointer text-[#667085] hover:text-primary-800">Tùy chỉnh</summary><div className="mt-2 space-y-3 rounded-md bg-[#F7F7F8] p-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Labeled label="Bảng dữ liệu"><select className="input-field" value={region.collection} onChange={(event) => update({ collection: event.target.value })}>{!table && <option value={region.collection}>Không còn bảng</option>}{tables.map((field) => <option key={field.key} value={field.key}>{field.label}</option>)}</select></Labeled>
              <Labeled label="Khi bảng trống"><select className="input-field" value={region.onEmpty || 'error'} onChange={(event) => update({ onEmpty: event.target.value })}><option value="error">Báo lỗi</option><option value="remove">Bỏ dòng mẫu</option></select></Labeled>
              <Labeled label="Số dòng mẫu thừa bên dưới"><input type="number" min={0} max={50} className="input-field" value={region.dropFollowing ?? 0} onChange={(event) => update({ dropFollowing: Number(event.target.value) || 0 })} /></Labeled>
              <Labeled label="Ô tự đánh số" hint="0: không đánh số"><input type="number" min={0} max={50} className="input-field" value={region.numberCell ?? 0} onChange={(event) => update({ numberCell: Number(event.target.value) || 0 })} /></Labeled></div>
            {places.map((place) => <div key={place.id}><p className="mb-1 break-words font-medium">{`{{${place.name}}}`}</p><BindingInput label={place.name} value={document.bindings.byOccurrence?.[place.id]} options={[['row.index', 'Số thứ tự'], ...columnsOf(table).map((column): [string, string] => [`row.${column.key}`, column.label]), ...scalar]} fields={{ ...draft.fields, ...Object.fromEntries(Object.values(table?.columns || {}).map((column) => [`row.${column.key}`, column])) }} onChange={(binding) => setOccurrence(place.id, binding)} /></div>)}
            <button type="button" className="text-[#B42318]" onClick={() => change((target) => { delete target.repeats![region.id]; places.forEach((place) => { if (target.bindings.byOccurrence?.[place.id]?.field.startsWith('row.')) delete target.bindings.byOccurrence[place.id]; }); })}>Bỏ lặp dòng này</button></div></details>
        </div>); })}
        {(tableRows.length > 0 || (tables.length > 0 && rows.length > 0)) && <select aria-label="Thêm dòng lặp" className="input-field" value="" onChange={(event) => { const [mode, id] = event.target.value.split('|'); const anchor = analysis.occurrences.find((item) => item.id === id); if (!anchor) return; if (mode === 'new') makeTable(anchor); else change((target) => { target.repeats ??= {}; const key = unique('lap', target.repeats); target.repeats[key] = { id: key, kind: anchor.table ? 'tableRow' : 'paragraph', anchor: anchor.id, collection: tables[0].key }; }); }}>
          <option value="">Cho nhập nhiều dòng từ…</option>
          {tableRows.length > 0 && <optgroup label="Tạo bảng nhập mới">{tableRows.map((item) => <option key={item.id} value={`new|${item.id}`}>{label(item)}</option>)}</optgroup>}
          {tables.length > 0 && <optgroup label="Dùng bảng đã có">{rows.map((item) => <option key={item.id} value={`old|${item.id}`}>{label(item)}</option>)}</optgroup>}</select>}
      </div></section>
  );
}

export function hideField(draft: WorkflowDraft, key: string) { Object.values(draft.steps).forEach((step) => { if (step.fields) step.fields = step.fields.filter((item) => item.key !== key); if (step.editableFields) step.editableFields = step.editableFields.filter((item) => item !== key); }); }
/** Trường chỉ còn nằm trên màn hình nhập, không in ra, không dùng trong điều kiện hay công thức. */
export function removable(draft: WorkflowDraft, key: string): boolean {
  if (!draft.fields[key]) return false;
  const copy = structuredClone(draft);
  hideField(copy, key);
  return fieldUsage(copy, key).length === 0;
}

function BindingInput({ value, options, fields, onChange, label, empty = '— Chưa chọn trường —' }: { value?: Binding; options: Array<[string, string]>; fields: Record<string, FieldDef>; onChange: (value: Binding | undefined) => void; label: string; empty?: string }) {
  return (
    <div className="grid items-center gap-3 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto]">
      <select aria-label={`Trường cho ${label}`} className="input-field" value={value?.field || ''} onChange={(event) => onChange(event.target.value ? { field: event.target.value } : undefined)}><option value="">{empty}</option>{value && !options.some(([key]) => key === value.field) && <option value={value.field}>{fields[value.field]?.label || `${value.field} (không còn)`}</option>}{options.map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select>
      <select aria-label={`Cách in ${label}`} className="input-field" disabled={!value} value={value?.format || ''} onChange={(event) => { const { format, ...rest } = value!; onChange(event.target.value ? { ...rest, format: event.target.value } : rest); }}><option value="">In theo kiểu</option>{Object.entries(FORMAT_LABELS).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select>
      {value && <Check label="Cho trống" checked={!!value.allowBlank} onChange={(allowBlank) => onChange({ ...value, allowBlank })} />}
    </div>
  );
}
