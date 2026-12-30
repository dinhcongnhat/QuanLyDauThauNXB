'use client';

import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { LegalBasisField } from '@/components/LegalBasisField';
import { fill } from '@/components/LivePreview';
import { newKey } from '@/lib/workflow-api';
import { columnsOf, FieldDef } from '@/lib/workflow-types';

const digits = (value: string) => value.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const localDateTime = (value: unknown) => { if (!value) return ''; const date = new Date(String(value)); return Number.isNaN(date.getTime()) ? '' : new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16); };

export function displayValue(field: FieldDef, value: any): string {
  if (value === null || value === undefined || value === '') return '—';
  if (value === '••••••') return value;
  switch (field.type) {
    case 'integer': if (field.max !== undefined && field.max <= 9999) return `${value}${field.unit ? ` ${field.unit}` : ''}`; // năm 2027 không chấm hàng nghìn
    case 'money': return `${digits(String(value))}${field.unit ? ` ${field.unit}` : ''}`;
    case 'decimal': return `${String(value).replace('.', ',')}${field.unit ? ` ${field.unit}` : ''}`;
    case 'boolean': return value ? 'Có' : 'Không';
    case 'date': return String(value).split('-').reverse().join('/');
    case 'datetime': return new Date(value).toLocaleString('vi-VN');
    case 'select': return field.options?.find((option) => option.code === value)?.label ?? String(value);
    case 'multiselect': return value.map((code: string) => field.options?.find((option) => option.code === code)?.label ?? code).join(', ');
    case 'list': return value.join('\n');
    case 'file': return value.originalName || value.fileName || 'Đã có tệp';
    default: return String(value);
  }
}

interface Props { field: FieldDef; value: any; onChange: (value: any) => void; disabled?: boolean; id?: string; label?: string; invalid?: boolean }

/** Ô nhập theo kiểu trường. Để trống trả null, khác với 0 và "Không". */
export function ValueInput({ field, value, onChange, disabled, id, label, invalid }: Props) {
  const common = { id, disabled, 'aria-label': label, 'aria-invalid': invalid || undefined, className: `input-field disabled:bg-[#F7F7F8] ${invalid ? '!border-[#B42318]' : ''}` };
  const text = value ?? '';
  switch (field.type) {
    case 'textarea': return <textarea {...common} rows={3} value={text} onChange={(event) => onChange(event.target.value)} />;
    case 'money': case 'integer': return (
      <input {...common} inputMode="numeric" value={field.type === 'integer' && field.max !== undefined && field.max <= 9999 ? String(text) : digits(String(text).replace(/\./g, ''))} onChange={(event) => { const plain = event.target.value.replace(/[^\d-]/g, ''); onChange(plain === '' ? null : /^-?\d{1,15}$/.test(plain) ? Number(plain) : plain); }} />
    );
    case 'decimal': return <input {...common} inputMode="decimal" value={String(text).replace('.', ',')} onChange={(event) => onChange(event.target.value === '' ? null : event.target.value.replace(',', '.'))} />;
    case 'date': return <input {...common} type="date" value={text} onChange={(event) => onChange(event.target.value || null)} />;
    case 'datetime': return <input {...common} type="datetime-local" value={localDateTime(value)} onChange={(event) => onChange(event.target.value ? new Date(event.target.value).toISOString() : null)} />;
    case 'boolean': return (
      <select {...common} value={value === true ? 'yes' : value === false ? 'no' : ''} onChange={(event) => onChange(event.target.value === '' ? null : event.target.value === 'yes')}>
        <option value="">— Chưa chọn —</option><option value="yes">Có</option><option value="no">Không</option>
      </select>
    );
    case 'select': return (
      <select {...common} value={text} onChange={(event) => onChange(event.target.value || null)}>
        <option value="">— Chưa chọn —</option>
        {field.options?.filter((option) => !option.retired || option.code === value).map((option) => <option key={option.code} value={option.code}>{option.label}</option>)}
      </select>
    );
    case 'multiselect': return (
      <div className="flex flex-wrap gap-3">{field.options?.map((option) => (
        <label key={option.code} className="inline-flex items-center gap-1.5 text-sm"><input type="checkbox" disabled={disabled} checked={(value || []).includes(option.code)} onChange={(event) => onChange(event.target.checked ? [...(value || []), option.code] : value.filter((code: string) => code !== option.code))} />{option.label}</label>
      ))}</div>
    );
    case 'list': return /canCu/i.test(field.key)
      ? <LegalBasisField label={field.label} disabled={disabled} value={(value || []).map((item: string) => ({ legalDocumentId: null, source: 'MANUAL' as const, citationSnapshot: item }))} onChange={(items) => onChange(items.map((item) => item.citationSnapshot))} />
      : <textarea {...common} rows={4} placeholder="Mỗi dòng một mục" value={(value || []).join('\n')} onChange={(event) => onChange(event.target.value === '' ? null : event.target.value.split('\n'))} />;
    case 'table': return <TableInput field={field} value={value || []} onChange={onChange} disabled={disabled} />;
    default: return <input {...common} value={text} maxLength={field.maxLength || 1_000} onChange={(event) => onChange(event.target.value)} />;
  }
}

function TableInput({ field, value, onChange, disabled }: { field: FieldDef; value: any[]; onChange: (rows: any[]) => void; disabled?: boolean }) {
  const [removing, setRemoving] = useState<string | null>(null);
  const columns = columnsOf(field).filter((column) => !column.retired);
  const set = (rowId: string, key: string, cell: any) => onChange(value.map((row) => (row.id === rowId ? { ...row, [key]: cell } : row)));
  const canResize = !disabled && !field.rowsLocked;
  return (
    <div className="space-y-3">
      {value.map((row, index) => (
        <fieldset key={row.id} data-row={index} className="rounded-md border border-[#E4E7EC] p-3">
          <legend className="px-1 text-sm font-semibold">Dòng {index + 1}</legend>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {columns.map((column) => (
              <div key={column.key} {...fill(`${field.key}.${column.key}`, index)} className={column.type === 'textarea' ? 'sm:col-span-2 xl:col-span-3' : ''}>
                <span className="mb-1 block text-xs font-medium text-[#475467]">{column.label}{column.required && <span className="text-[#B42318]"> *</span>}{column.unit ? ` (${column.unit})` : ''}</span>
                {column.source.kind === 'INPUT'
                  ? <ValueInput field={column} label={`${column.label}, dòng ${index + 1}`} value={row[column.key]} disabled={disabled} onChange={(cell) => set(row.id, column.key, cell)} />
                  : <p className="min-h-10 rounded-md bg-[#F7F7F8] px-3 py-2 text-sm">{displayValue(column, row[column.key])}</p>}
              </div>
            ))}
          </div>
          {canResize && (removing === row.id
            ? <p className="mt-2 flex items-center gap-2 text-sm">Bỏ dòng này? <button type="button" className="font-semibold text-[#B42318]" onClick={() => { onChange(value.filter((item) => item.id !== row.id)); setRemoving(null); }}>Bỏ</button><button type="button" onClick={() => setRemoving(null)}>Giữ lại</button></p>
            : <button type="button" className="mt-2 inline-flex items-center gap-1 text-sm text-[#B42318]" onClick={() => setRemoving(row.id)}><Trash2 className="h-4 w-4" />Bỏ dòng {index + 1}</button>)}
        </fieldset>
      ))}
      {!value.length && <p className="text-sm text-[#667085]">Chưa có dòng nào.</p>}
      {canResize && <button type="button" className="btn-neutral" onClick={() => onChange([...value, { id: newKey().slice(0, 64) }])}><Plus className="h-4 w-4" />Thêm dòng</button>}
      {field.rowsLocked && !disabled && <p className="text-xs text-[#667085]">Số dòng lấy từ hồ sơ nguồn đã duyệt nên không thêm hoặc bỏ được.</p>}
    </div>
  );
}
