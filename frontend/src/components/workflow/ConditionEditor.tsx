'use client';

import { Plus, Trash2 } from 'lucide-react';
import type { Condition, FieldDef } from '@/lib/workflow-types';
import { ValueInput } from './ValueInput';

const OPERATORS: Record<string, string> = { eq: 'bằng', in: 'thuộc một trong', lt: 'nhỏ hơn', lte: 'nhỏ hơn hoặc bằng', gt: 'lớn hơn', gte: 'lớn hơn hoặc bằng', exists: 'đã có giá trị' };
const ORDERED = ['integer', 'money', 'decimal', 'date'];

/** Trường điều kiện được phép đọc; bảng và tệp chỉ kiểm tra đã có. */
export function conditionOptions(fields: Record<string, FieldDef>, sources: Record<string, FieldDef> = {}): Record<string, FieldDef> {
  return { ...Object.fromEntries(Object.entries(fields).filter(([, field]) => !field.retired)), ...sources };
}
const operatorsFor = (field?: FieldDef) => (!field ? ['eq'] : field.type === 'boolean' ? ['eq'] : field.type === 'select' ? ['eq', 'in', 'exists'] : ORDERED.includes(field.type) ? ['eq', 'lt', 'lte', 'gt', 'gte', 'exists'] : ['table', 'file', 'list', 'multiselect'].includes(field.type) ? ['exists'] : ['eq', 'exists']);
const fresh = (key: string, field: FieldDef, op = operatorsFor(field)[0]): Condition => (op === 'exists' ? { op, field: key } : op === 'in' ? { op, field: key, value: [] } : { op: op as 'eq', field: key, value: field.type === 'boolean' ? true : field.type === 'select' ? field.options?.[0]?.code ?? '' : '' });

export function ConditionEditor({ value, fields, onChange, label, empty = 'Luôn áp dụng' }: { value?: Condition; fields: Record<string, FieldDef>; onChange: (value: Condition | undefined) => void; label: string; empty?: string }) {
  const first = Object.entries(fields)[0];
  return (
    <fieldset className="rounded-md border border-[#E4E7EC] p-3">
      <legend className="px-1 text-sm font-medium">{label}</legend>
      {value ? <Node value={value} fields={fields} onChange={onChange} depth={0} />
        : <p className="flex items-center gap-3 text-sm text-[#667085]">{empty}.{first && <button type="button" className="font-semibold text-primary-800" onClick={() => onChange(fresh(first[0], first[1]))}>Đặt điều kiện</button>}</p>}
    </fieldset>
  );
}

function Node({ value, fields, onChange, depth }: { value: Condition; fields: Record<string, FieldDef>; onChange: (value: Condition | undefined) => void; depth: number }) {
  const [firstKey, firstField] = Object.entries(fields)[0] || [];
  const add = firstKey && firstField ? fresh(firstKey, firstField) : null;
  if ('args' in value) {
    const replace = (index: number, next: Condition | undefined) => { const args = value.args.flatMap((item, position) => (position === index ? (next ? [next] : []) : [item])); onChange(args.length ? { ...value, args } : undefined); };
    return (
      <div className={depth ? 'border-l-2 border-[#CBD8E1] pl-3' : ''}>
        <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
          <select aria-label="Cách kết hợp" className="input-field !w-auto" value={value.op} onChange={(event) => onChange({ op: event.target.value as 'all', args: event.target.value === 'not' ? value.args.slice(0, 1) : value.args } as Condition)}>
            <option value="all">Tất cả đều đúng</option><option value="any">Ít nhất một đúng</option>{(value.op === 'not' || value.args.length === 1) && <option value="not">Không đúng</option>}
          </select>
          <button type="button" className="text-[#B42318]" onClick={() => onChange(undefined)}>Bỏ nhóm</button>
        </div>
        <div className="space-y-2">{value.args.map((item, index) => <Node key={index} value={item} fields={fields} depth={depth + 1} onChange={(next) => replace(index, next)} />)}</div>
        {value.op !== 'not' && add && <div className="mt-2 flex gap-4 text-sm font-semibold text-primary-800"><button type="button" onClick={() => onChange({ ...value, args: [...value.args, add] })}>Thêm điều kiện</button>{depth < 3 && <button type="button" onClick={() => onChange({ ...value, args: [...value.args, { op: value.op === 'all' ? 'any' : 'all', args: [add] }] })}>Thêm nhóm</button>}</div>}
      </div>
    );
  }
  const field = fields[value.field];
  const literal: FieldDef | undefined = field && { ...field, key: 'dieuKien', type: field.type === 'textarea' ? 'text' : field.type };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <select aria-label="Trường" className="input-field !w-auto max-w-xs" value={value.field} onChange={(event) => onChange(fresh(event.target.value, fields[event.target.value]))}>
        {!field && <option value={value.field}>{value.field} (không còn)</option>}
        {Object.entries(fields).map(([key, item]) => <option key={key} value={key}>{item.label}</option>)}
      </select>
      <select aria-label="Phép so sánh" className="input-field !w-auto" value={value.op} onChange={(event) => field && onChange(fresh(value.field, field, event.target.value))}>{[...new Set([...operatorsFor(field), value.op])].map((op) => <option key={op} value={op}>{OPERATORS[op]}</option>)}</select>
      {literal && value.op === 'in' && <ValueInput field={{ ...literal, type: 'multiselect' }} label="Giá trị" value={value.value} onChange={(next) => onChange({ ...value, value: next })} />}
      {literal && !['in', 'exists'].includes(value.op) && <div className="w-52"><ValueInput field={literal} label="Giá trị so sánh" value={(value as any).value} onChange={(next) => onChange({ ...value, value: field.type === 'decimal' && next !== null ? Number(next) : next ?? '' } as Condition)} /></div>}
      <button type="button" aria-label="Bỏ điều kiện" className="p-1 text-[#B42318]" onClick={() => onChange(undefined)}><Trash2 className="h-4 w-4" /></button>
      {depth === 0 && add && <button type="button" className="inline-flex items-center gap-1 text-sm font-semibold text-primary-800" onClick={() => onChange({ op: 'all', args: [value, add] })}><Plus className="h-4 w-4" />Thêm điều kiện</button>}
    </div>
  );
}
