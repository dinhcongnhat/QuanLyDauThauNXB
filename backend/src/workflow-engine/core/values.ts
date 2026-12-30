import { randomUUID } from 'node:crypto';
import { numberToVietnameseMoney } from '../../utils/docx-template-renderer';
import { isMissing, lookup } from './conditions';
import { EvalContext, FieldDef, Formatter } from './types';

export interface FieldError { fieldKey: string; rowId?: string; column?: string; message: string }

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MAX_ROWS = 500;

function validDate(value: string): boolean {
  const match = DATE.exec(value);
  if (!match) return false;
  const date = new Date(Date.UTC(+match[1], +match[2] - 1, +match[3]));
  return date.getUTCMonth() === +match[2] - 1 && date.getUTCDate() === +match[3];
}

/**
 * Chuẩn hóa một giá trị theo kiểu. Trả null khi người dùng xóa giá trị; chuỗi
 * rỗng, 0 và false được giữ nguyên nghĩa và không bị coi là một.
 */
export function normalizeValue(field: FieldDef, raw: unknown): { value: any; error?: string } {
  if (raw === null || raw === undefined) return { value: null };
  if (raw === '' && !['text', 'textarea'].includes(field.type)) return { value: null };
  const fail = (error: string) => ({ value: raw, error });
  switch (field.type) {
    case 'text':
    case 'textarea':
    case 'department':
    case 'user':
    case 'reference': {
      if (typeof raw !== 'string') return fail('phải là chữ');
      const value = raw.normalize('NFC');
      if (value.length > (field.maxLength || (field.type === 'textarea' ? 20_000 : 1_000))) return fail('quá dài');
      if (field.pattern && value && !safePattern(field.pattern, value)) return fail('không đúng định dạng yêu cầu');
      return { value };
    }
    case 'integer':
    case 'money': {
      const text = typeof raw === 'number' ? String(raw) : typeof raw === 'string' ? raw.trim().replace(/[.,\s](?=\d{3}(\D|$))/g, '') : '';
      if (!/^-?\d+$/.test(text)) return fail(field.type === 'money' ? 'phải là số nguyên đồng' : 'phải là số nguyên');
      const value = Number(text);
      if (!Number.isSafeInteger(value)) return fail('vượt quá giới hạn số nguyên an toàn');
      return range(field, value);
    }
    case 'decimal': {
      // Lưu dạng chuỗi thập phân để không mất chính xác.
      const text = String(raw).trim().replace(',', '.');
      if (!/^-?\d{1,15}(\.\d{1,6})?$/.test(text)) return fail('phải là số thập phân, tối đa 6 chữ số lẻ');
      return { ...range(field, Number(text)), value: text };
    }
    case 'date':
      return typeof raw === 'string' && validDate(raw) ? { value: raw } : fail('phải là ngày hợp lệ');
    case 'datetime': {
      const time = typeof raw === 'string' ? Date.parse(raw) : NaN;
      return Number.isNaN(time) ? fail('phải là ngày giờ hợp lệ') : { value: new Date(time).toISOString() };
    }
    case 'boolean':
      return typeof raw === 'boolean' ? { value: raw } : fail('phải chọn có hoặc không');
    case 'select':
      return field.options?.some((option) => option.code === raw) ? { value: raw } : fail('không có trong danh mục');
    case 'multiselect':
      return Array.isArray(raw) && raw.every((code) => field.options?.some((option) => option.code === code))
        ? { value: [...new Set(raw)] } : fail('có lựa chọn không nằm trong danh mục');
    case 'list':
      return Array.isArray(raw) && raw.length <= MAX_ROWS && raw.every((item) => typeof item === 'string' && item.length <= 5_000)
        ? { value: raw.map((item) => item.normalize('NFC').trim()).filter(Boolean) } : fail('phải là danh sách chữ');
    default:
      return fail('kiểu dữ liệu không nhận nhập tay');
  }
}

function safePattern(pattern: string, value: string): boolean {
  if (pattern.length > 200 || value.length > 1_000) return false;
  try { return new RegExp(`^(?:${pattern})$`, 'u').test(value); } catch { return false; }
}

const readable = (field: FieldDef, limit: number) => (field.type === 'money' ? `${groupDigits(String(limit))} đồng` : String(limit));
function range(field: FieldDef, value: number): { value: number; error?: string } {
  if (field.min !== undefined && value < field.min) return { value, error: `phải từ ${readable(field, field.min)} trở lên` };
  if (field.max !== undefined && value > field.max) return { value, error: `không vượt quá ${readable(field, field.max)}` };
  return { value };
}

const isInput = (field: FieldDef) => field.source.kind === 'INPUT';

/** Chuẩn hóa bảng, giữ ID dòng để mọi liên kết còn đúng khi sắp xếp. */
export function normalizeTable(field: FieldDef, raw: unknown, previous: any[] = []): { value: any[]; errors: FieldError[] } {
  if (!Array.isArray(raw) || raw.length > MAX_ROWS) {
    return { value: previous, errors: [{ fieldKey: field.key, message: `${field.label}: danh sách dòng không hợp lệ` }] };
  }
  const errors: FieldError[] = [];
  const known = new Map(previous.map((row) => [row.id, row]));
  const used = new Set<string>();
  const value = raw.map((item: any) => {
    const id = typeof item?.id === 'string' && /^[\w-]{1,64}$/.test(item.id) && !used.has(item.id) ? item.id : randomUUID();
    used.add(id);
    const old = known.get(id);
    const row: Record<string, any> = { ...(old || {}), id };
    for (const column of Object.values(field.columns || {})) {
      if (!isInput(column) || !item || !Object.prototype.hasOwnProperty.call(item, column.key)) continue;
      const normalized = normalizeValue(column, item[column.key]);
      if (normalized.error) errors.push({ fieldKey: field.key, rowId: id, column: column.key, message: `${field.label} / ${column.label}: ${normalized.error}` });
      row[column.key] = normalized.value;
    }
    return row;
  });
  if (field.rowsLocked && (value.length !== previous.length || value.some((row) => !known.has(row.id)))) {
    errors.push({ fieldKey: field.key, message: `${field.label}: không được thêm hoặc bỏ dòng lấy từ nguồn đã duyệt` });
  }
  return { value, errors };
}

const big = (value: unknown): bigint | null => {
  if (typeof value === 'number' && Number.isSafeInteger(value)) return BigInt(value);
  if (typeof value === 'string' && /^-?\d+$/.test(value)) return BigInt(value);
  return null;
};

function toNumber(value: bigint): number {
  const result = Number(value);
  if (!Number.isSafeInteger(result)) throw new Error('Kết quả tính vượt giới hạn an toàn');
  return result;
}

/** Số thập phân cố định 6 chữ số lẻ, tránh sai số dấu phẩy động. */
const scaled = (value: unknown): bigint | null => {
  const match = /^(-?)(\d+)(?:\.(\d{1,6}))?$/.exec(String(value ?? ''));
  if (!match) return null;
  const amount = BigInt(match[2]) * 1_000_000n + BigInt((match[3] || '').padEnd(6, '0'));
  return match[1] ? -amount : amount;
};

function roundDivide(value: bigint, divisor: bigint): bigint {
  const negative = value < 0n;
  const absolute = negative ? -value : value;
  const rounded = (absolute * 2n + divisor) / (divisor * 2n);
  return negative ? -rounded : rounded;
}

function compute(field: FieldDef, read: (path: string) => any): any {
  if (field.source.kind !== 'COMPUTED') return undefined;
  const { fn, args, separator } = field.source;
  const [first] = args;
  const column = (path: string): any[] | null => {
    const [table, key] = path.split('.');
    const rows = read(table);
    return Array.isArray(rows) ? rows.map((row) => row?.[key]) : null;
  };
  if (fn === 'count') return Array.isArray(read(first)) ? read(first).length : null;
  if (fn === 'copy') return read(first) ?? null;
  if (fn === 'join') {
    const values = column(first);
    return values?.length && !values.some(isMissing) ? values.join(separator ?? ', ') : null;
  }
  if (fn === 'concat') {
    const values = args.map(read);
    return values.some(isMissing) ? null : values.join(separator ?? ' ');
  }
  if (fn === 'moneyWords') return big(read(first)) === null ? null : numberToVietnameseMoney(read(first));
  if (fn === 'multiply') {
    const values = args.map((path) => scaled(read(path)));
    if (values.some((value) => value === null)) return null;
    const product = (values as bigint[]).reduce((total, value) => total * value, 1n);
    return toNumber(roundDivide(product, 1_000_000n ** BigInt(values.length)));
  }
  if (fn === 'percent') {
    const [amount, rate] = [big(read(args[0])), scaled(read(args[1]))];
    return amount === null || rate === null ? null : toNumber(roundDivide(amount * rate, 100_000_000n));
  }
  const values = fn === 'sum' ? column(first) : args.map(read);
  if (!values || !values.length) return null;
  const amounts = values.map(big);
  if (amounts.some((value) => value === null)) return null;
  const [head, ...tail] = amounts as bigint[];
  return toNumber(tail.reduce((total, value) => (fn === 'subtract' ? total - value : total + value), head));
}

/** Thứ tự tính theo phụ thuộc. Trả về vòng lặp nếu có. */
export function computeOrder(fields: Record<string, FieldDef>): { order: string[]; cycle: string[] | null } {
  const order: string[] = [];
  const state = new Map<string, 1 | 2>();
  let cycle: string[] | null = null;
  const visit = (key: string, trail: string[]) => {
    if (cycle || state.get(key) === 2) return;
    if (state.get(key) === 1) { cycle = [...trail.slice(trail.indexOf(key)), key]; return; }
    state.set(key, 1);
    const source = fields[key]?.source;
    if (source?.kind === 'COMPUTED') source.args.forEach((arg) => { if (fields[arg.split('.')[0]]) visit(arg.split('.')[0], [...trail, key]); });
    state.set(key, 2);
    if (source?.kind === 'COMPUTED') order.push(key);
  };
  Object.keys(fields).forEach((key) => visit(key, []));
  return { order, cycle };
}

export function recompute(fields: Record<string, FieldDef>, data: Record<string, any>, context: Omit<EvalContext, 'data'> = {}): Record<string, any> {
  const next = { ...data };
  for (const field of Object.values(fields)) {
    if (field.type !== 'table' || !Array.isArray(next[field.key])) continue;
    const columns = field.columns || {};
    const { order } = computeOrder(columns);
    if (!order.length) continue;
    next[field.key] = next[field.key].map((row: any) => {
      const copy = { ...row };
      for (const key of order) copy[key] = compute(columns[key], (path) => copy[path]);
      return copy;
    });
  }
  for (const key of computeOrder(fields).order) {
    next[key] = compute(fields[key], (path) => lookup({ ...context, data: next }, path));
  }
  return next;
}

/** Mọi trường mà một trường phụ thuộc, gồm chính nó. */
export function dependencies(fields: Record<string, FieldDef>, key: string, output = new Set<string>()): Set<string> {
  const root = key.split('.')[0];
  if (output.has(root)) return output;
  output.add(root);
  const source = fields[root]?.source;
  if (source?.kind === 'COMPUTED') source.args.forEach((arg) => dependencies(fields, arg, output));
  return output;
}

export function requiredErrors(field: FieldDef, value: any): FieldError[] {
  const errors: FieldError[] = [];
  if (field.mustBeTrue && value !== true) return [{ fieldKey: field.key, message: `${field.label}: phải xác nhận` }];
  if (field.type !== 'table') {
    return isMissing(value) || (typeof value === 'string' && !value.trim())
      ? [{ fieldKey: field.key, message: `${field.label}: chưa có dữ liệu` }] : [];
  }
  const rows: any[] = Array.isArray(value) ? value : [];
  if (rows.length < Math.max(1, field.minRows ?? 1)) {
    return [{ fieldKey: field.key, message: `${field.label}: cần ít nhất ${Math.max(1, field.minRows ?? 1)} dòng` }];
  }
  rows.forEach((row, index) => {
    for (const column of Object.values(field.columns || {})) {
      if (column.required && isMissing(row[column.key])) {
        errors.push({ fieldKey: field.key, rowId: row.id, column: column.key, message: `${field.label} dòng ${index + 1}: thiếu ${column.label}` });
      }
    }
  });
  return errors;
}

const groupDigits = (value: string) => value.replace(/\B(?=(\d{3})+(?!\d))/g, '.');

export function defaultFormatter(field?: FieldDef): Formatter {
  switch (field?.type) {
    // Số nhỏ như năm 2027 không chấm hàng nghìn.
    case 'integer': return field.max !== undefined && field.max <= 9999 ? 'plain' : 'viInteger';
    case 'money': return 'viInteger';
    case 'decimal': return 'viDecimal';
    case 'date': return 'viLongDate';
    case 'datetime': return 'viDateTime';
    case 'select': case 'multiselect': return 'optionLabel';
    case 'boolean': return 'yesNo';
    case 'list': return 'citationList';
    case 'file': return 'annexBlock';
    default: return 'plain';
  }
}

export function formatValue(value: any, format: Formatter, field?: FieldDef): string | string[] {
  if (isMissing(value)) return '';
  const label = (code: string) => field?.options?.find((option) => option.code === code)?.label ?? String(code);
  switch (format) {
    case 'viInteger': {
      const amount = big(value);
      if (amount === null) throw new Error('giá trị không phải số nguyên');
      return `${amount < 0n ? '-' : ''}${groupDigits((amount < 0n ? -amount : amount).toString())}`;
    }
    case 'viDecimal': {
      const [whole, fraction] = String(value).split('.');
      const trimmed = (fraction || '').replace(/0+$/, '');
      return `${whole.startsWith('-') ? '-' : ''}${groupDigits(whole.replace('-', ''))}${trimmed ? `,${trimmed}` : ''}`;
    }
    case 'viLongDate': case 'viShortDate': case 'day': case 'month': case 'year': {
      const iso = String(value).slice(0, 10);
      if (!validDate(iso)) throw new Error('giá trị không phải ngày');
      const [year, month, day] = iso.split('-');
      if (format === 'day') return day;
      if (format === 'month') return month;
      if (format === 'year') return year;
      return format === 'viShortDate' ? `${day}/${month}/${year}` : `ngày ${day} tháng ${month} năm ${year}`;
    }
    case 'viDateTime': {
      const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric', hourCycle: 'h23',
      }).formatToParts(new Date(value)).map((part) => [part.type, part.value]));
      return `${parts.hour} giờ ${parts.minute} phút, ngày ${parts.day} tháng ${parts.month} năm ${parts.year}`;
    }
    case 'moneyWords': return numberToVietnameseMoney(value);
    case 'citationList': return (Array.isArray(value) ? value : String(value).split('\n')).map((item) => String(item).trim()).filter(Boolean);
    case 'bulletList': return (Array.isArray(value) ? value : [value]).map((item) => `- ${item}`);
    case 'joinList': return (Array.isArray(value) ? value : [value]).map(label).join('; ');
    case 'optionLabel': return (Array.isArray(value) ? value : [value]).map(label).join(', ');
    case 'yesNo': return value ? 'Có' : 'Không';
    case 'upper': return String(value).toLocaleUpperCase('vi');
    default: return typeof value === 'object' ? (Array.isArray(value) ? value.join('; ') : String(value.originalName ?? '')) : String(value);
  }
}
