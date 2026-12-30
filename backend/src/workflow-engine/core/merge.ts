import { isDeepStrictEqual } from 'node:util';
import { WorkflowDraft } from './types';

/** Nhóm khóa ổn định; mọi phép so khớp theo ID, không theo nhãn hay vị trí. */
const COLLECTIONS = ['steps', 'fields', 'documents', 'exports', 'blockers', 'policy'] as const;
const SCALARS = ['title', 'description', 'caseType', 'exclusiveGroup', 'uniqueness', 'source', 'entry', 'onCompleted'] as const;

export interface MergeChange {
  path: string;
  kind: 'added' | 'removed' | 'changed';
  base: unknown;
  ours: unknown;
  theirs: unknown;
  /** Cả hai phía cùng sửa khác nhau. */
  conflict: boolean;
}
export type Resolution = 'OURS' | 'THEIRS';

const SEPARATOR = '/';
const encode = (key: string) => key.replace(/~/g, '~0').replace(/\//g, '~1');
const decode = (key: string) => key.replace(/~1/g, '/').replace(/~0/g, '~');
const isRecord = (value: unknown): value is Record<string, any> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const same = (left: unknown, right: unknown) => isDeepStrictEqual(plain(left), plain(right));
/** Khóa có giá trị undefined tương đương không có, như sau khi lưu JSON. */
const plain = (value: unknown) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));

/** Độ sâu tách nhỏ dưới mỗi phần tử: thuộc tính, rồi ánh xạ và cột theo khóa. */
function leaves(value: Record<string, any>, prefix: string, output: Map<string, unknown>): void {
  for (const [key, item] of Object.entries(value)) {
    if (item === undefined) continue;
    const path = `${prefix}${SEPARATOR}${encode(key)}`;
    if (['columns', 'bindings', 'byName', 'byOccurrence', 'repeats'].includes(key) && isRecord(item)) leaves(item, path, output);
    else if (key === 'fields' && Array.isArray(item)) item.forEach((entry) => output.set(`${path}${SEPARATOR}${encode(entry.key)}`, entry));
    else output.set(path, item);
  }
}

function change(path: string, base: unknown, ours: unknown, theirs: unknown): MergeChange | null {
  if (same(base, theirs) || same(ours, theirs)) return null;
  return {
    path, base, ours, theirs,
    kind: base === undefined ? 'added' : theirs === undefined ? 'removed' : 'changed',
    conflict: !same(base, ours),
  };
}

export function threeWayDiff(base: WorkflowDraft, ours: WorkflowDraft, theirs: WorkflowDraft): MergeChange[] {
  const changes: MergeChange[] = [];
  const push = (item: MergeChange | null) => { if (item) changes.push(item); };
  for (const key of SCALARS) push(change(key, base[key], ours[key], theirs[key]));
  for (const collection of COLLECTIONS) {
    const [b, o, t] = [base, ours, theirs].map((draft) => (draft[collection] || {}) as Record<string, any>);
    for (const id of new Set([...Object.keys(b), ...Object.keys(o), ...Object.keys(t)])) {
      const path = `${collection}${SEPARATOR}${encode(id)}`;
      if (!isRecord(b[id]) || !isRecord(o[id]) || !isRecord(t[id])) {
        push(change(path, b[id], o[id], t[id]));
        continue;
      }
      const maps = [b[id], o[id], t[id]].map((item) => { const map = new Map<string, unknown>(); leaves(item, path, map); return map; });
      for (const leaf of new Set(maps.flatMap((map) => [...map.keys()]))) push(change(leaf, maps[0].get(leaf), maps[1].get(leaf), maps[2].get(leaf)));
    }
  }
  return changes;
}

export function applyMerge(ours: WorkflowDraft, theirs: WorkflowDraft, changes: MergeChange[], accepted: string[], resolutions: Record<string, Resolution>): WorkflowDraft {
  const unresolved = changes.filter((item) => item.conflict && !['OURS', 'THEIRS'].includes(resolutions[item.path]));
  if (unresolved.length) throw new Error(`Còn ${unresolved.length} xung đột chưa xử lý: ${unresolved.slice(0, 3).map((item) => item.path).join(', ')}`);
  const take = new Set(accepted);
  const next: any = structuredClone(ours);
  for (const item of changes) {
    if (item.conflict ? resolutions[item.path] === 'THEIRS' : take.has(item.path)) write(next, item.path, structuredClone(item.theirs));
  }
  const order = next.stepOrder.filter((key: string) => next.steps[key]);
  for (const key of Object.keys(next.steps)) {
    if (order.includes(key)) continue;
    const before = theirs.stepOrder[theirs.stepOrder.indexOf(key) - 1];
    const position = order.indexOf(before);
    order.splice(position < 0 ? order.length : position + 1, 0, key);
  }
  next.stepOrder = order;
  return next;
}

function write(draft: any, path: string, value: unknown): void {
  const keys = path.split(SEPARATOR).map(decode);
  const last = keys.pop()!;
  let target = draft;
  for (const key of keys) {
    if (Array.isArray(target)) return;
    target[key] = target[key] ?? {};
    target = target[key];
  }
  if (Array.isArray(target)) {
    const index = target.findIndex((entry) => entry.key === last);
    if (value === undefined) { if (index >= 0) target.splice(index, 1); }
    else if (index >= 0) target[index] = value;
    else target.push(value);
  } else if (value === undefined) delete target[last];
  else target[last] = value;
}
