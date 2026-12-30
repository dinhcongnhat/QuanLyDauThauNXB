import { evaluate } from './conditions';
import { computePath, isGate, own, PathResult } from './path';
import { EvalContext, FieldDef, StepDef, WorkflowDraft } from './types';
import { recompute, requiredErrors } from './values';

type Definition = Pick<WorkflowDraft, 'steps' | 'entry' | 'fields'>;

/** Chụp giá trị từ dự án, người lập và hồ sơ nguồn vào dữ liệu hồ sơ. */
export function hydrate(fields: Record<string, FieldDef>, context: EvalContext): Record<string, any> {
  const data: Record<string, any> = { ...context.data };
  const pick = (scope: any, path: string): any => path.split('.').reduce((value, key) => (value && typeof value === 'object' && Object.prototype.hasOwnProperty.call(value, key) ? value[key] : undefined), scope);
  for (const field of Object.values(fields)) {
    const { source } = field;
    if (source.kind === 'COMPUTED') continue;
    if (source.kind === 'INPUT') { if (data[field.key] === undefined && field.defaultValue !== undefined) data[field.key] = structuredClone(field.defaultValue); continue; }
    const scope = source.kind === 'PROJECT' ? context.project : source.kind === 'AUTHOR' ? context.author : context.source;
    const value = pick(scope, source.path);
    if (field.type !== 'table') { data[field.key] = value ?? null; continue; }
    const previous = new Map((Array.isArray(data[field.key]) ? data[field.key] : []).map((row: any) => [row.id, row]));
    data[field.key] = (Array.isArray(value) ? value : []).map((row: any) => {
      const kept: any = previous.get(row.id) || {};
      return Object.fromEntries([['id', row.id], ...Object.values(field.columns || {}).map((column) =>
        [column.key, column.source.kind === 'SOURCE' ? pick(row, column.source.path) ?? null : kept[column.key] ?? row[column.key] ?? column.defaultValue ?? null])]);
    });
  }
  return recompute(fields, data, context);
}

export function visible(step: StepDef, key: string, context: EvalContext): boolean {
  const item = step.fields?.find((entry) => entry.key === key);
  return Boolean(item) && (!item!.visibleWhen || evaluate(item!.visibleWhen, context) === true);
}

/** Dữ liệu dùng để in và xuất: bỏ giá trị thuộc bước bị bỏ qua hoặc trường đang ẩn, không xóa khỏi hồ sơ. */
export function effectiveData(definition: Definition, path: PathResult, context: EvalContext): Record<string, any> {
  const shown = new Set<string>();
  const mentioned = new Set<string>();
  for (const step of Object.values(definition.steps)) {
    const reached = path.trail.some((item) => item.key === step.key && item.status !== 'SKIPPED');
    step.fields?.forEach((item) => { mentioned.add(item.key); if (reached && visible(step, item.key, context)) shown.add(item.key); });
  }
  const data = { ...context.data };
  for (const key of mentioned) if (!shown.has(key) && own(definition.fields, key)?.source.kind === 'INPUT') data[key] = null;
  return recompute(definition.fields, data, context);
}

export interface SimulatedStep { key: string; title: string; type: string; status: string; reason?: string; assignee?: unknown; missing: string[]; documents: string[]; attachments: string[] }

/** Chạy thử bằng đúng hàm đường đi của hồ sơ thật. Không ghi dữ liệu, không giao việc. */
export function simulate(draft: WorkflowDraft, context: EvalContext) {
  const data = hydrate(draft.fields, context);
  const live = { ...context, data };
  const completed = new Set<string>();
  let path = computePath(draft, live, completed);
  for (let guard = 0; path.active && guard < 500; guard += 1) { completed.add(path.active); path = computePath(draft, live, completed); }
  const steps: SimulatedStep[] = path.trail.map((item) => {
    const step = draft.steps[item.key];
    const applies = item.status !== 'SKIPPED';
    return {
      key: item.key, title: step.title, type: step.type, status: item.status, reason: item.reason, ...(isGate(step) || step.assignee ? { assignee: step.assignee } : {}),
      missing: !applies ? [] : (step.fields || []).filter((entry) => visible(step, entry.key, live) && (entry.required || (entry.requiredWhen && evaluate(entry.requiredWhen, live) === true)))
        .flatMap((entry) => { const field = own(draft.fields, entry.key); return field ? requiredErrors(field, data[entry.key]).map((error) => error.message) : []; }),
      documents: applies ? step.documents || [] : [],
      attachments: applies ? (step.attachments || []).filter((entry) => entry.required || (entry.requiredWhen && evaluate(entry.requiredWhen, live) === true)).map((entry) => entry.label) : [],
    };
  });
  return { data, steps, blocked: path.blocked, outcome: path.end?.outcome || null, note: 'Mô phỏng không tạo hồ sơ, không giao việc và không gửi thông báo' };
}
