import { Condition, EvalContext } from './types';

export function lookup(context: EvalContext, path: string): any {
  const [head, ...rest] = path.split('.');
  const scope = head === 'project' || head === 'source' || head === 'author' ? context[head] : null;
  const keys = scope !== null ? rest : [head, ...rest];
  let value: any = scope !== null ? scope : context.data;
  for (const key of keys) {
    if (value === null || value === undefined || typeof value !== 'object') return undefined;
    value = Object.prototype.hasOwnProperty.call(value, key) ? value[key] : undefined;
  }
  return value;
}

export const isMissing = (value: unknown) =>
  value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0);

/** Logic ba trị: null nghĩa là chưa đủ dữ liệu để kết luận, không được tự chọn nhánh. */
export function evaluate(condition: Condition, context: EvalContext): boolean | null {
  if (condition.op === 'all' || condition.op === 'any') {
    const results = condition.args.map((item) => evaluate(item, context));
    const decisive = condition.op === 'any';
    if (results.includes(decisive)) return decisive;
    return results.includes(null) ? null : !decisive;
  }
  if (condition.op === 'not') {
    const result = evaluate(condition.args[0], context);
    return result === null ? null : !result;
  }
  const value = lookup(context, condition.field);
  if (condition.op === 'exists') return !isMissing(value);
  if (isMissing(value)) return null;
  switch (condition.op) {
    case 'eq': return value === condition.value;
    case 'in': return condition.value.includes(value);
    default: {
      const [left, right] = comparable(value, condition.value);
      if (left === null || right === null) return null;
      if (condition.op === 'lt') return left < right;
      if (condition.op === 'lte') return left <= right;
      if (condition.op === 'gt') return left > right;
      return left >= right;
    }
  }
}

function comparable(left: any, right: any): [number | string | null, number | string | null] {
  if (typeof right === 'number') {
    const numeric = typeof left === 'number' ? left : typeof left === 'string' && /^-?\d+(\.\d+)?$/.test(left) ? Number(left) : NaN;
    return Number.isFinite(numeric) ? [numeric, right] : [null, right];
  }
  // Ngày ISO so sánh được bằng thứ tự chuỗi.
  return typeof left === 'string' && typeof right === 'string' ? [left, right] : [null, null];
}

export function conditionFields(condition: Condition | undefined, output = new Set<string>()): Set<string> {
  if (!condition) return output;
  if ('args' in condition) condition.args.forEach((item) => conditionFields(item, output));
  else output.add(condition.field);
  return output;
}

export function describe(condition: Condition, label: (field: string) => string = (field) => field): string {
  const names: Record<string, string> = { eq: '=', lt: '<', lte: '≤', gt: '>', gte: '≥' };
  if (condition.op === 'all') return condition.args.map((item) => describe(item, label)).join(' và ');
  if (condition.op === 'any') return `(${condition.args.map((item) => describe(item, label)).join(' hoặc ')})`;
  if (condition.op === 'not') return `không phải (${describe(condition.args[0], label)})`;
  if (condition.op === 'exists') return `đã có ${label(condition.field)}`;
  if (condition.op === 'in') return `${label(condition.field)} thuộc [${condition.value.join(', ')}]`;
  const value = condition.value === true ? 'có' : condition.value === false ? 'không' : condition.value;
  return `${label(condition.field)} ${names[condition.op]} ${value}`;
}

export function validateCondition(condition: any, path = 'điều kiện', depth = 0): string[] {
  if (depth > 8) return [`${path} lồng quá sâu`];
  if (!condition || typeof condition !== 'object') return [`${path} không hợp lệ`];
  if (['all', 'any', 'not'].includes(condition.op)) {
    if (!Array.isArray(condition.args) || !condition.args.length || (condition.op === 'not' && condition.args.length !== 1)) {
      return [`${path} thiếu vế so sánh`];
    }
    return condition.args.flatMap((item: any) => validateCondition(item, path, depth + 1));
  }
  if (!['eq', 'in', 'lt', 'lte', 'gt', 'gte', 'exists'].includes(condition.op)) return [`${path} dùng toán tử không hỗ trợ`];
  if (typeof condition.field !== 'string' || !condition.field) return [`${path} chưa chọn trường`];
  if (condition.op === 'in' && (!Array.isArray(condition.value) || !condition.value.length)) return [`${path} chưa có danh sách giá trị`];
  if (!['in', 'exists'].includes(condition.op) && (condition.value === undefined || condition.value === null || condition.value === '')) {
    return [`${path} chưa có giá trị so sánh`];
  }
  return [];
}
