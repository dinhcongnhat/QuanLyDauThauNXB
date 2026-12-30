import { conditionFields, describe, evaluate } from './conditions';
import { EvalContext, FieldDef, Issue, StepDef, Transition, WorkflowDraft } from './types';

export interface TrailStep { key: string; status: 'DONE' | 'ACTIVE' | 'SKIPPED' | 'PASSED'; reason?: string }
export interface PathResult {
  trail: TrailStep[];
  active: string | null;
  end: StepDef | null;
  /** Dừng an toàn: thiếu dữ liệu hoặc nhiều nhánh cùng đúng. */
  blocked: Issue | null;
}

type Definition = Pick<WorkflowDraft, 'steps' | 'entry' | 'fields'>;

export const own = <T>(record: Record<string, T> | undefined, key: string): T | undefined =>
  record && Object.prototype.hasOwnProperty.call(record, key) ? record[key] : undefined;

export function fieldLabel(fields: Record<string, FieldDef>): (path: string) => string {
  return (path) => own(fields, path.split('.')[0])?.label ?? path;
}

/**
 * Đường đi là hàm thuần của cấu hình, dữ liệu và tập bước đã xong. Mô phỏng và
 * bộ thực thi dùng chung hàm này nên không thể cho hai kết quả khác nhau.
 */
export function computePath(definition: Definition, context: EvalContext, completed: ReadonlySet<string>): PathResult {
  const trail: TrailStep[] = [];
  const visited = new Set<string>();
  const label = fieldLabel(definition.fields);
  const stop = (stepKey: string, code: string, message: string): PathResult =>
    ({ trail, active: null, end: null, blocked: { level: 'error', code, message, stepKey } });
  let key = definition.entry;
  for (;;) {
    const step = own(definition.steps, key);
    if (!step) return stop(key, 'STEP_MISSING', `Không tìm thấy bước ${key}`);
    if (visited.has(key)) return stop(key, 'PATH_LOOP', `Quy trình quay lại bước ${step.title}`);
    visited.add(key);
    if (step.type === 'END') {
      trail.push({ key, status: 'DONE' });
      return { trail, active: null, end: step, blocked: null };
    }
    let skipped = false;
    if (step.when) {
      const applies = evaluate(step.when, context);
      if (applies === null) {
        return stop(key, 'CONDITION_DATA_MISSING', `Chưa đủ dữ liệu để quyết định bước "${step.title}": cần ${[...conditionFields(step.when)].map(label).join(', ')}`);
      }
      if (!applies) {
        skipped = true;
        trail.push({ key, status: 'SKIPPED', reason: step.skipReason || `Không áp dụng vì không thỏa: ${describe(step.when, label)}` });
      }
    }
    if (!skipped) {
      if (step.type !== 'BRANCH' && !completed.has(key)) {
        trail.push({ key, status: 'ACTIVE' });
        return { trail, active: key, end: null, blocked: null };
      }
      trail.push({ key, status: step.type === 'BRANCH' ? 'PASSED' : 'DONE' });
    }
    const next = chooseTransition(step.next || [], context, label);
    if ('error' in next) return stop(key, next.error.code, `${step.title}: ${next.error.message}`);
    if (step.type === 'BRANCH' && next.reason) trail[trail.length - 1].reason = next.reason;
    key = next.to;
  }
}

export function chooseTransition(
  transitions: Transition[], context: EvalContext, label: (path: string) => string = (path) => path,
): { to: string; reason?: string } | { error: { code: string; message: string } } {
  const conditional = transitions.filter((item) => item.when);
  const fallback = transitions.filter((item) => !item.when);
  if (!conditional.length) {
    return fallback.length === 1 ? { to: fallback[0].to } : { error: { code: 'TRANSITION_MISSING', message: 'chưa có đích tiếp theo' } };
  }
  const results = conditional.map((item) => ({ item, value: evaluate(item.when!, context) }));
  if (results.some(({ value }) => value === null)) {
    const missing = [...new Set(results.filter(({ value }) => value === null).flatMap(({ item }) => [...conditionFields(item.when)]))];
    return { error: { code: 'CONDITION_DATA_MISSING', message: `chờ dữ liệu phân nhánh: ${missing.map(label).join(', ')}` } };
  }
  const matched = results.filter(({ value }) => value);
  if (matched.length > 1) return { error: { code: 'BRANCH_AMBIGUOUS', message: 'nhiều nhánh cùng đúng, hệ thống không tự chọn' } };
  if (matched.length === 1) return { to: matched[0].item.to, reason: describe(matched[0].item.when!, label) };
  return fallback.length === 1 && fallback[0].otherwise
    ? { to: fallback[0].to, reason: 'Không thỏa các điều kiện còn lại' }
    : { error: { code: 'BRANCH_NO_MATCH', message: 'không có nhánh nào phù hợp' } };
}

/** Bước thuộc các vòng duyệt đã đóng: dữ liệu và tài liệu không được sửa nữa. */
export function frozenSteps(definition: Definition, path: PathResult): Set<string> {
  let lastGate = -1;
  path.trail.forEach((item, index) => {
    if (item.status === 'DONE' && definition.steps[item.key].type === 'APPROVAL') lastGate = index;
  });
  return new Set(path.trail.slice(0, lastGate + 1).map((item) => item.key));
}

/** Các bước từ sau lần duyệt trước tới bước hiện tại, tạo nên một bộ trình duyệt. */
export function openSegment(definition: Definition, path: PathResult): TrailStep[] {
  const frozen = frozenSteps(definition, path);
  return path.trail.filter((item) => !frozen.has(item.key) && (item.status === 'DONE' || item.status === 'ACTIVE'));
}

export const isGate = (step: StepDef | undefined) => step?.type === 'REVIEW' || step?.type === 'APPROVAL';
