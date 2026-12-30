'use client';

import { useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { columnsOf, COMPUTE_LABELS, ComputeFunction, FIELD_TYPE_LABELS, FieldDef, FieldType, SOURCE_LABELS, toKey, unique, WorkflowDraft } from '@/lib/workflow-types';
import { newKey } from '@/lib/workflow-api';
import { Check, Empty, Labeled, Modal } from './ui';
import { ValueInput } from './ValueInput';

export type Edit = (change: (draft: WorkflowDraft) => void) => void;
const PATHS: Record<string, Array<[string, string]>> = {
  PROJECT: [['tenDuAn', 'Tên dự án'], ['procurementType', 'Loại dự án'], ['id', 'Mã dự án']],
  AUTHOR: [['name', 'Họ tên'], ['department', 'Đơn vị'], ['position', 'Chức vụ'], ['email', 'Email']],
  SOURCE: [['title', 'Tên hồ sơ nguồn'], ['soQuyetDinh', 'Số quyết định'], ['ngayQuyetDinh', 'Ngày quyết định'], ['soToTrinh', 'Số tờ trình'], ['nguonVon', 'Nguồn vốn'], ['packages', 'Danh sách gói'], ['row.ten', 'Tên gói đang mở'], ['row.giaDuToan', 'Giá gói đang mở'], ['cycle', 'Đợt thanh toán']],
};

/** Nơi đang dùng một trường, để không xóa nhầm. */
export function fieldUsage(draft: WorkflowDraft, key: string): string[] {
  const found = new Set<string>();
  const uses = (value: unknown): boolean => (typeof value === 'string' ? value === key || value.startsWith(`${key}.`) : Array.isArray(value) ? value.some(uses) : Boolean(value) && typeof value === 'object' ? Object.values(value as object).some(uses) : false);
  Object.values(draft.steps).forEach((step) => { const { title, help, key: own, skipReason, next, documents, attachments, ...rest } = step; if (uses(rest) || uses(next?.map((item) => item.when)) || uses(attachments?.map((item) => item.requiredWhen))) found.add(`Bước ${title}`); });
  Object.values(draft.documents).forEach((document) => { if (uses([document.numberField, document.dateField, document.bindings, Object.values(document.repeats || {}).map((region) => region.collection)])) found.add(`Văn bản ${document.title}`); });
  Object.values(draft.fields).forEach((field) => { if (field.key !== key && field.source.kind === 'COMPUTED' && uses(field.source.args)) found.add(`Công thức ${field.label}`); });
  if (uses(Object.values(draft.exports))) found.add('Đầu ra cho hồ sơ sau');
  return [...found];
}

export function FieldsTab({ draft, edit, readOnly, library, releasedFields, focus }: { draft: WorkflowDraft; edit: Edit; readOnly: boolean; library: any[]; releasedFields: string[]; focus?: string }) {
  const [open, setOpen] = useState<FieldDef | null>(focus ? draft.fields[focus] || null : null);
  const [creating, setCreating] = useState(false);
  const [query, setQuery] = useState('');
  const groups = useMemo(() => {
    const result = new Map<string, FieldDef[]>();
    Object.values(draft.fields).filter((field) => `${field.label} ${field.key}`.toLocaleLowerCase('vi').includes(query.toLocaleLowerCase('vi'))).forEach((field) => result.set(field.group || 'Chung', [...(result.get(field.group || 'Chung') || []), field]));
    return [...result];
  }, [draft.fields, query]);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-3"><input className="input-field max-w-sm" aria-label="Tìm trường" placeholder="Tìm trường" value={query} onChange={(event) => setQuery(event.target.value)} />{!readOnly && <button type="button" className="btn-secondary" onClick={() => setCreating(true)}><Plus className="h-4 w-4" />Thêm trường</button>}</div>
      {!groups.length && <Empty>Chưa có trường nào. Thêm trường hoặc gắn mẫu Word để hệ thống gợi ý.</Empty>}
      {groups.map(([group, fields]) => (
        <section key={group} className="surface-card overflow-x-auto"><h3 className="border-b px-4 py-2.5 font-semibold">{group}</h3>
          <table className="w-full min-w-[640px] text-sm"><tbody>{fields.map((field) => (
            <tr key={field.id} className={field.retired ? 'opacity-60' : ''}><td className="px-4 py-2"><button type="button" className="text-left font-medium text-primary-800 hover:underline" onClick={() => setOpen(field)}>{field.label}</button><span className="block text-xs text-[#667085]">{field.key}</span></td><td className="px-4 py-2">{FIELD_TYPE_LABELS[field.type]}</td><td className="px-4 py-2">{SOURCE_LABELS[field.source.kind]}</td><td className="px-4 py-2 text-xs">{[field.sensitive && 'Nhạy cảm', field.material && 'Thẩm định không sửa', field.retired && 'Ngừng dùng'].filter(Boolean).join(' · ')}</td></tr>
          ))}</tbody></table></section>
      ))}
      {creating && <NewField draft={draft} library={library} onClose={() => setCreating(false)} onCreate={(field) => { edit((next) => { next.fields[field.key] = field; }); setCreating(false); setOpen(field); }} />}
      {open && draft.fields[open.key] && <FieldDialog key={open.id} draft={draft} field={draft.fields[open.key]} readOnly={readOnly} typeLocked={releasedFields.includes(open.id)} onClose={() => setOpen(null)}
        onChange={(field) => edit((next) => { next.fields[field.key] = field; })} onDelete={() => { edit((next) => { delete next.fields[open.key]; }); setOpen(null); }} />}
    </div>
  );
}

export function NewField({ draft, library, onClose, onCreate }: { draft: WorkflowDraft; library: any[]; onClose: () => void; onCreate: (field: FieldDef) => void }) {
  const [label, setLabel] = useState('');
  const [type, setType] = useState<FieldType>('text');
  const [picked, setPicked] = useState('');
  const available = library.filter((item) => !item.retired && !draft.fields[item.key]);
  const create = () => {
    const found = available.find((item) => item.id === picked);
    if (found) return onCreate(structuredClone(found.definition));
    const key = unique(toKey(label) || 'truong', { ...draft.fields, project: 1, source: 1, author: 1, row: 1 });
    onCreate({ id: newKey(), key, label: label.trim(), type, source: { kind: 'INPUT' }, ...(type === 'table' ? { columns: {} } : {}), ...(type === 'select' || type === 'multiselect' ? { options: [{ code: 'LUA_CHON_1', label: 'Lựa chọn 1' }] } : {}) });
  };
  return (
    <Modal title="Thêm trường" onClose={onClose} footer={<button type="button" className="btn-primary disabled:opacity-50" disabled={!picked && !label.trim()} onClick={create}>Thêm trường</button>}>
      {available.length > 0 && <Labeled label="Lấy từ thư viện trường dùng chung"><select className="input-field" value={picked} onChange={(event) => setPicked(event.target.value)}><option value="">— Tạo trường mới —</option>{available.map((item) => <option key={item.id} value={item.id}>{item.definition.label}</option>)}</select></Labeled>}
      {!picked && <><Labeled label="Tên hiển thị" required hint="Ví dụ: Họ và tên người phối hợp"><input autoFocus className="input-field" value={label} onChange={(event) => setLabel(event.target.value)} /></Labeled>
        <Labeled label="Kiểu dữ liệu"><select className="input-field" value={type} onChange={(event) => setType(event.target.value as FieldType)}>{Object.entries(FIELD_TYPE_LABELS).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></Labeled></>}
    </Modal>
  );
}

export function FieldDialog({ draft, field, readOnly, typeLocked, onChange, onDelete, onClose }: { draft: WorkflowDraft; field: FieldDef; readOnly: boolean; typeLocked: boolean; onChange: (field: FieldDef) => void; onDelete: () => void; onClose: () => void }) {
  const usage = fieldUsage(draft, field.key);
  return (
    <Modal wide title={field.label} onClose={onClose} footer={<>{!readOnly && (usage.length ? <button type="button" className="btn-neutral" onClick={() => onChange({ ...field, retired: !field.retired })}>{field.retired ? 'Dùng lại' : 'Ngừng dùng'}</button> : <button type="button" className="btn-neutral !text-[#B42318]" onClick={onDelete}>Xóa trường</button>)}<button type="button" className="btn-primary" onClick={onClose}>Xong</button></>}>
      <p className="text-sm text-[#667085]">Mã {field.key} giữ nguyên khi đổi tên. {usage.length ? `Đang dùng ở: ${usage.join(', ')}.` : 'Chưa dùng ở đâu.'}</p>
      <fieldset disabled={readOnly} className="space-y-4"><FieldForm field={field} siblings={draft.fields} onChange={onChange} typeLocked={typeLocked} /></fieldset>
    </Modal>
  );
}

export function FieldForm({ field, siblings, onChange, column, typeLocked }: { field: FieldDef; siblings: Record<string, FieldDef>; onChange: (field: FieldDef) => void; column?: boolean; typeLocked?: boolean }) {
  const set = (patch: Partial<FieldDef>) => onChange({ ...field, ...patch });
  const number = (value: string) => (value === '' ? undefined : Number(value));
  const choice = field.type === 'select' || field.type === 'multiselect';
  const numeric = ['integer', 'money', 'decimal'].includes(field.type);
  const { source } = field;
  const setKind = (kind: FieldDef['source']['kind']) => set({ source: kind === 'INPUT' ? { kind } : kind === 'COMPUTED' ? { kind, fn: 'copy', args: [''] } : { kind, path: column ? field.key : PATHS[kind][0][0] } });
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <Labeled label="Tên hiển thị" required><input className="input-field" value={field.label} onChange={(event) => set({ label: event.target.value })} /></Labeled>
        <Labeled label="Kiểu dữ liệu" hint={typeLocked ? 'Trường đã phát hành không đổi kiểu được; hãy tạo trường mới.' : undefined}><select className="input-field" value={field.type} onChange={(event) => { const type = event.target.value as FieldType; set({ type, columns: type === 'table' ? field.columns || {} : undefined, options: ['select', 'multiselect'].includes(type) ? field.options || [{ code: 'LUA_CHON_1', label: 'Lựa chọn 1' }] : undefined }); }}>{Object.entries(FIELD_TYPE_LABELS).filter(([key]) => !column || !['table', 'file', 'list'].includes(key)).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></Labeled>
        <Labeled label="Giá trị lấy từ"><select className="input-field" value={source.kind} onChange={(event) => setKind(event.target.value as FieldDef['source']['kind'])}>{Object.entries(SOURCE_LABELS).filter(([key]) => !column || ['INPUT', 'SOURCE', 'COMPUTED'].includes(key)).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></Labeled>
        {source.kind !== 'INPUT' && source.kind !== 'COMPUTED' && <Labeled label="Thuộc tính ở nguồn" hint="Chọn gợi ý hoặc nhập mã đầu ra của hồ sơ nguồn"><input className="input-field" list={`nguon-${field.id}`} value={source.path} onChange={(event) => set({ source: { ...source, path: event.target.value.trim() } })} /><datalist id={`nguon-${field.id}`}>{PATHS[source.kind].map(([path, name]) => <option key={path} value={path}>{name}</option>)}</datalist></Labeled>}
        {!column && <Labeled label="Nhóm trên màn hình"><input className="input-field" value={field.group || ''} onChange={(event) => set({ group: event.target.value || undefined })} /></Labeled>}
        <Labeled label="Hướng dẫn nhập"><input className="input-field" value={field.help || ''} onChange={(event) => set({ help: event.target.value || undefined })} /></Labeled>
        {numeric && <><Labeled label="Đơn vị"><input className="input-field" value={field.unit || ''} onChange={(event) => set({ unit: event.target.value || undefined })} /></Labeled><Labeled label="Nhỏ nhất"><input type="number" className="input-field" value={field.min ?? ''} onChange={(event) => set({ min: number(event.target.value) })} /></Labeled><Labeled label="Lớn nhất"><input type="number" className="input-field" value={field.max ?? ''} onChange={(event) => set({ max: number(event.target.value) })} /></Labeled></>}
        {['text', 'textarea'].includes(field.type) && <Labeled label="Số ký tự tối đa"><input type="number" min={1} className="input-field" value={field.maxLength ?? ''} onChange={(event) => set({ maxLength: number(event.target.value) })} /></Labeled>}
        {!column && source.kind === 'INPUT' && !['file', 'table'].includes(field.type) && <Labeled label="Giá trị điền sẵn" hint="Hồ sơ mới có sẵn giá trị này, người lập vẫn sửa được"><ValueInput field={field} label="Giá trị điền sẵn" value={field.defaultValue} onChange={(value) => set({ defaultValue: value === null || value === '' || (Array.isArray(value) && !value.length) ? undefined : value })} /></Labeled>}
        <Labeled label="Tên biến trong Word" hint="Cách nhau bằng dấu phẩy; dùng để gợi ý khi gắn mẫu"><input className="input-field" defaultValue={(field.aliases || []).join(', ')} onBlur={(event) => set({ aliases: event.target.value.split(',').map((item) => item.trim()).filter(Boolean) })} /></Labeled>
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        {column && <Check label="Bắt buộc nhập" checked={!!field.required} onChange={(required) => set({ required })} />}
        {field.type === 'boolean' && !column && <Check label="Phải chọn Có mới được đi tiếp" checked={!!field.mustBeTrue} onChange={(mustBeTrue) => set({ mustBeTrue })} />}
        {!column && <><Check label="Người thẩm định không được sửa" checked={!!field.material} onChange={(material) => set({ material })} /><Check label="Dữ liệu nhạy cảm, che với người không xử lý" checked={!!field.sensitive} onChange={(sensitive) => set({ sensitive })} /></>}
        {column && <Check label="Dữ liệu nhạy cảm" checked={!!field.sensitive} onChange={(sensitive) => set({ sensitive })} />}
        {field.type === 'table' && <Check label="Giữ nguyên số dòng từ nguồn đã duyệt" checked={!!field.rowsLocked} onChange={(rowsLocked) => set({ rowsLocked })} />}
      </div>
      {source.kind === 'COMPUTED' && <Formula field={field} siblings={siblings} column={column} onChange={onChange} />}
      {choice && <fieldset className="rounded-md border p-3"><legend className="px-1 text-sm font-medium">Các lựa chọn</legend><div className="space-y-2">{field.options?.map((option, index) => (
        <div key={index} className="flex flex-wrap items-center gap-2"><input aria-label={`Tên lựa chọn ${index + 1}`} className="input-field !w-64" value={option.label} onChange={(event) => set({ options: field.options!.map((item, position) => (position === index ? { ...item, label: event.target.value } : item)) })} /><span className="text-xs text-[#667085]">{option.code}</span><Check label="Ngừng dùng" checked={!!option.retired} onChange={(retired) => set({ options: field.options!.map((item, position) => (position === index ? { ...item, retired } : item)) })} /></div>
      ))}<button type="button" className="text-sm font-semibold text-primary-800" onClick={() => { const taken = Object.fromEntries((field.options || []).map((item) => [item.code, 1])); const code = unique('LUA_CHON', taken); set({ options: [...(field.options || []), { code, label: 'Lựa chọn mới' }] }); }}>Thêm lựa chọn</button></div></fieldset>}
      {field.type === 'table' && <Columns field={field} onChange={onChange} />}
    </>
  );
}

function Formula({ field, siblings, column, onChange }: { field: FieldDef; siblings: Record<string, FieldDef>; column?: boolean; onChange: (field: FieldDef) => void }) {
  if (field.source.kind !== 'COMPUTED') return null;
  const { source } = field;
  const set = (patch: object) => onChange({ ...field, source: { ...source, ...patch } });
  const perColumn = source.fn === 'sum' || source.fn === 'join';
  const single = perColumn || ['count', 'moneyWords', 'copy'].includes(source.fn);
  const options: Array<[string, string]> = Object.values(siblings).filter((item) => item.key !== field.key).flatMap((item): Array<[string, string]> => (perColumn ? Object.values(item.columns || {}).map((cell) => [`${item.key}.${cell.key}`, `${item.label} › ${cell.label}`]) : source.fn === 'count' ? (item.type === 'table' ? [[item.key, item.label]] : []) : item.type === 'table' ? [] : [[item.key, item.label]]));
  const args = single ? source.args.slice(0, 1) : source.args;
  return (
    <fieldset className="space-y-3 rounded-md border p-3"><legend className="px-1 text-sm font-medium">Cách tính</legend>
      <Labeled label="Phép tính"><select className="input-field" value={source.fn} onChange={(event) => set({ fn: event.target.value as ComputeFunction, args: [''] })}>{Object.entries(COMPUTE_LABELS).filter(([key]) => !column || !['sum', 'join', 'count'].includes(key)).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></Labeled>
      {args.map((arg, index) => <div key={index} className="flex gap-2"><select aria-label={`Trường thứ ${index + 1}`} className="input-field" value={arg} onChange={(event) => set({ args: args.map((item, position) => (position === index ? event.target.value : item)) })}><option value="">— Chọn trường —</option>{arg && !options.some(([key]) => key === arg) && <option value={arg}>{arg}</option>}{options.map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select>{args.length > 1 && <button type="button" className="text-sm text-[#B42318]" onClick={() => set({ args: args.filter((_, position) => position !== index) })}>Bỏ</button>}</div>)}
      {!single && <button type="button" className="text-sm font-semibold text-primary-800" onClick={() => set({ args: [...args, ''] })}>Thêm trường</button>}
      {['join', 'concat'].includes(source.fn) && <Labeled label="Dấu nối"><input className="input-field !w-32" value={source.separator ?? (source.fn === 'join' ? ', ' : ' ')} onChange={(event) => set({ separator: event.target.value })} /></Labeled>}
    </fieldset>
  );
}

function Columns({ field, onChange }: { field: FieldDef; onChange: (field: FieldDef) => void }) {
  const [open, setOpen] = useState('');
  const columns = field.columns || {};
  const reorder = (all: FieldDef[], index: number, by: number) => { const order = all.map((item) => item.key); [order[index], order[index + by]] = [order[index + by], order[index]]; onChange({ ...field, columnOrder: order }); };
  return (
    <fieldset className="space-y-3 rounded-md border p-3"><legend className="px-1 text-sm font-medium">Các cột</legend>
      <Labeled label="Số dòng tối thiểu"><input type="number" min={0} className="input-field !w-32" value={field.minRows ?? ''} onChange={(event) => onChange({ ...field, minRows: event.target.value === '' ? undefined : Number(event.target.value) })} /></Labeled>
      {columnsOf(field).map((column, index, all) => (
        <div key={column.id} className="rounded-md border p-3"><div className="flex items-center justify-between text-sm"><button type="button" aria-expanded={open === column.key} className="font-medium text-primary-800" onClick={() => setOpen(open === column.key ? '' : column.key)}>{column.label} · {FIELD_TYPE_LABELS[column.type]}{column.required ? ' · bắt buộc' : ''}</button><span className="flex items-center gap-3"><button type="button" aria-label={`Đưa cột ${column.label} lên`} disabled={!index} className="disabled:opacity-40" onClick={() => reorder(all, index, -1)}>Lên</button><button type="button" aria-label={`Đưa cột ${column.label} xuống`} disabled={index === all.length - 1} className="disabled:opacity-40" onClick={() => reorder(all, index, 1)}>Xuống</button><button type="button" className="text-[#B42318]" onClick={() => { const next = { ...columns }; delete next[column.key]; onChange({ ...field, columns: next, columnOrder: all.map((item) => item.key).filter((key) => key !== column.key) }); }}>Bỏ cột</button></span></div>
          {open === column.key && <div className="mt-3 space-y-4"><FieldForm column field={column} siblings={columns} onChange={(next) => onChange({ ...field, columns: { ...columns, [next.key]: next } })} /></div>}</div>
      ))}
      <button type="button" className="text-sm font-semibold text-primary-800" onClick={() => { const key = unique('cot', { ...columns, id: 1, index: 1 }); onChange({ ...field, columnOrder: [...columnsOf(field).map((item) => item.key), key], columns: { ...columns, [key]: { id: newKey(), key, label: 'Cột mới', type: 'text', source: { kind: 'INPUT' } } } }); setOpen(key); }}>Thêm cột</button>
    </fieldset>
  );
}
