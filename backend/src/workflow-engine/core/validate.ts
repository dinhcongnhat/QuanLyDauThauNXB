import { conditionFields, evaluate, validateCondition } from './conditions';
import { fieldLabel, own } from './path';
import {
  COMPUTE_FUNCTIONS, Condition, DocumentDef, FIELD_TYPES, FieldDef, FORMATTERS, Issue, MANIFEST_SCHEMA_VERSION, STEP_TYPES, StepDef, WorkflowDraft,
} from './types';
import { computeOrder } from './values';
import { fieldAt, resolveBinding, TemplateAnalysis } from '../docx/docx-template';

const KEY = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
const validKey = (key: string) => KEY.test(key) && !(key in {});

export class DraftShapeError extends Error {}

const record = (value: unknown, name: string): Record<string, any> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new DraftShapeError(`${name} phải là một nhóm khóa`);
  return value as Record<string, any>;
};
const text = (value: unknown, name: string, max = 500, optional = false): void => {
  if (optional && (value === undefined || value === null)) return;
  if (typeof value !== 'string' || value.length > max) throw new DraftShapeError(`${name} không hợp lệ`);
};
const list = (value: unknown, name: string, max = 300): any[] => {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > max) throw new DraftShapeError(`${name} phải là danh sách`);
  return value;
};

/** Kiểm tra hình dạng trước khi lưu nháp. Nháp được phép còn lỗi nghiệp vụ, nhưng không được sai kiểu. */
export function assertDraftShape(raw: unknown): WorkflowDraft {
  const draft = record(raw, 'Bản nháp');
  if (JSON.stringify(draft).length > 2_000_000) throw new DraftShapeError('Bản nháp quá lớn');
  if (draft.schemaVersion !== MANIFEST_SCHEMA_VERSION) throw new DraftShapeError('Phiên bản cấu trúc cấu hình không được hỗ trợ');
  text(draft.title, 'Tên quy trình');
  if (typeof draft.caseType !== 'string' || !/^[A-Z][A-Z0-9_]{1,39}$/.test(draft.caseType)) throw new DraftShapeError('Mã loại hồ sơ chỉ gồm chữ hoa, số và gạch dưới');
  text(draft.exclusiveGroup, 'Nhóm loại trừ', 64);
  if (!['NONE', 'PER_SOURCE', 'PER_CYCLE'].includes(draft.uniqueness)) throw new DraftShapeError('Quy tắc chống trùng không hợp lệ');
  if (!['PROJECT', 'CASE', 'BID', 'NONE'].includes(record(draft.source, 'Nguồn').kind)) throw new DraftShapeError('Loại nguồn không hợp lệ');
  list(draft.source.from, 'Loại hồ sơ nguồn');
  text(draft.entry, 'Bước đầu', 64);
  const steps = record(draft.steps, 'Danh sách bước');
  for (const [key, step] of Object.entries(steps)) {
    record(step, `Bước ${key}`);
    if (!validKey(key) || step.key !== key) throw new DraftShapeError(`Mã bước "${key}" không hợp lệ`);
    if (!STEP_TYPES.includes(step.type)) throw new DraftShapeError(`Loại thao tác của bước ${key} không được hỗ trợ`);
    text(step.title, `Tên bước ${key}`);
    list(step.fields, `Trường của bước ${key}`).forEach((item) => text(record(item, 'Trường').key, 'Mã trường', 64));
    list(step.documents, `Tài liệu của bước ${key}`).forEach((item) => text(item, 'Mã tài liệu', 64));
    list(step.editableFields, `Trường được sửa của bước ${key}`).forEach((item) => text(item, 'Mã trường', 64));
    list(step.next, `Đích của bước ${key}`).forEach((item) => text(record(item, 'Đích').to, 'Bước đích', 64));
    list(step.attachments, `Tệp của bước ${key}`).forEach((item) => {
      text(record(item, 'Tệp').label, 'Tên tệp');
      if (!validKey(item.code)) throw new DraftShapeError(`Mã tệp "${item.code}" không hợp lệ`);
      list(item.accept, 'Định dạng tệp').forEach((format) => text(format, 'Định dạng', 10));
    });
  }
  const order = list(draft.stepOrder, 'Thứ tự bước', 500);
  if (new Set(order).size !== order.length || order.length !== Object.keys(steps).length || order.some((key) => !own(steps, key))) {
    throw new DraftShapeError('Thứ tự bước không khớp danh sách bước');
  }
  Object.entries(record(draft.fields, 'Danh sách trường')).forEach(([key, field]) => assertFieldShape(key, field));
  for (const [code, document] of Object.entries(record(draft.documents, 'Danh sách tài liệu'))) {
    record(document, `Tài liệu ${code}`);
    if (!validKey(code) || document.code !== code) throw new DraftShapeError(`Mã tài liệu "${code}" không hợp lệ`);
    text(document.title, `Tên tài liệu ${code}`);
    text(document.templateVersionId, 'Phiên bản mẫu', 64, true);
    const bindings = record(document.bindings, 'Ánh xạ biến');
    for (const group of [record(bindings.byName, 'Ánh xạ theo tên'), record(bindings.byOccurrence ?? {}, 'Ánh xạ theo vị trí')]) {
      for (const [name, binding] of Object.entries(group)) {
        if (name in {}) throw new DraftShapeError(`Tên biến "${name}" không được phép`);
        text(record(binding, 'Ánh xạ').field, `Nguồn của ${name}`, 200);
        if (binding.format !== undefined && !FORMATTERS.includes(binding.format)) throw new DraftShapeError(`Định dạng của ${name} không được hỗ trợ`);
      }
    }
    for (const [id, region] of Object.entries(record(document.repeats ?? {}, 'Vùng lặp'))) {
      if (!validKey(id) || record(region, 'Vùng lặp').id !== id || !['tableRow', 'paragraph'].includes(region.kind)) throw new DraftShapeError(`Vùng lặp ${id} không hợp lệ`);
      text(region.anchor, 'Vị trí mẫu', 16);
      text(region.collection, 'Bảng dữ liệu', 64);
      const extra = [region.dropFollowing ?? 0, region.numberCell ?? 0];
      if (extra.some((value) => !Number.isInteger(value) || value < 0 || value > 50)) throw new DraftShapeError(`Vùng lặp ${id} có số hàng không hợp lệ`);
    }
    list(document.acknowledged, 'Nội dung đã xem').forEach((item) => text(item, 'Nội dung đã xem', 64));
  }
  record(draft.policy, 'Chính sách duyệt');
  Object.entries(record(draft.exports, 'Đầu ra')).forEach(([key, field]) => {
    if (!validKey(key)) throw new DraftShapeError(`Khóa đầu ra "${key}" không hợp lệ`);
    text(field, `Đầu ra ${key}`, 64);
  });
  list(draft.onCompleted, 'Sự kiện hoàn tất').forEach((item) => text(item, 'Sự kiện', 64));
  Object.entries(record(draft.blockers, 'Điểm chờ quyết định')).forEach(([id, blocker]) => {
    if (!validKey(id)) throw new DraftShapeError(`Mã "${id}" không hợp lệ`);
    text(record(blocker, 'Điểm chờ').question, 'Câu hỏi', 2_000);
  });
  return draft as WorkflowDraft;
}

export function assertFieldShape(key: string, raw: unknown, nested = false): FieldDef {
  const field = record(raw, `Trường ${key}`);
  if (!validKey(key) || field.key !== key || ['project', 'source', 'author', 'row'].includes(key)) throw new DraftShapeError(`Mã trường "${key}" không hợp lệ`);
  text(field.id, `ID trường ${key}`, 64);
  text(field.label, `Nhãn trường ${key}`);
  if (!field.label.trim()) throw new DraftShapeError(`Trường ${key} chưa có nhãn`);
  if (!FIELD_TYPES.includes(field.type) || (nested && ['table', 'file', 'list'].includes(field.type))) throw new DraftShapeError(`Kiểu của trường ${key} không được hỗ trợ`);
  const source = record(field.source, `Nguồn của ${key}`);
  if (!['INPUT', 'PROJECT', 'AUTHOR', 'SOURCE', 'COMPUTED'].includes(source.kind)) throw new DraftShapeError(`Nguồn của trường ${key} không được phép`);
  if (source.kind === 'COMPUTED') {
    if (!COMPUTE_FUNCTIONS.includes(source.fn)) throw new DraftShapeError(`Hàm tính của trường ${key} không được hỗ trợ`);
    if (!list(source.args, 'Tham số', 20).length) throw new DraftShapeError(`Trường tính ${key} chưa có tham số`);
    source.args.forEach((arg: unknown) => text(arg, 'Tham số', 200));
  } else if (source.kind !== 'INPUT') text(source.path, `Đường dẫn nguồn của ${key}`, 200);
  if (field.pattern !== undefined) {
    text(field.pattern, 'Mẫu kiểm tra', 200);
    // Không cho nhóm lặp để tránh biểu thức chạy lâu bất thường.
    if (/[()]/.test(field.pattern)) throw new DraftShapeError(`Mẫu kiểm tra của ${key} không được dùng nhóm ngoặc`);
    try { new RegExp(field.pattern, 'u'); } catch { throw new DraftShapeError(`Mẫu kiểm tra của ${key} sai cú pháp`); }
  }
  list(field.options, `Danh mục của ${key}`, 1_000).forEach((option) => {
    text(record(option, 'Lựa chọn').code, 'Mã lựa chọn', 80);
    text(option.label, 'Nhãn lựa chọn');
  });
  list(field.aliases, 'Tên gợi ý').forEach((alias) => text(alias, 'Tên gợi ý', 120));
  list(field.columnOrder, `Thứ tự cột của ${key}`).forEach((column) => text(column, 'Mã cột', 80));
  if (field.type === 'table') {
    Object.entries(record(field.columns, `Cột của ${key}`)).forEach(([column, definition]) => {
      if (column === 'id' || column === 'index') throw new DraftShapeError(`Mã cột "${column}" được hệ thống dùng riêng`);
      assertFieldShape(column, definition, true);
    });
  }
  return field as FieldDef;
}

export interface Directory {
  permissions: Set<string>;
  roles: Set<string>;
  users: Set<string>;
  /** Số người hợp lệ đang giữ quyền hoặc vai trò, khóa dạng `PERMISSION:approval:final`. */
  eligible: Map<string, number>;
}

/** Đầu ra bắt buộc để hồ sơ sau và phân hệ cũ nhận đúng nguồn. */
export const HANDLER_EXPORTS: Record<string, { exports: string[]; columns?: string[] }> = {
  ESTIMATE_APPROVED: { exports: ['packages', 'soQuyetDinh', 'ngayQuyetDinh'], columns: ['ten', 'giaDuToan'] },
  PLAN_APPROVED: { exports: ['packages', 'soQuyetDinh', 'ngayQuyetDinh'], columns: ['ten', 'giaDuToan', 'hinhThuc'] },
};
const PROJECT_PATHS = new Set(['tenDuAn', 'procurementType', 'id']);
const AUTHOR_PATHS = new Set(['name', 'email', 'department', 'position']);

export function validateWorkflow(draft: WorkflowDraft, analyses: Map<string, TemplateAnalysis>, directory?: Directory): Issue[] {
  const issues: Issue[] = [];
  const add = (level: Issue['level'], code: string, message: string, extra: Partial<Issue> = {}) => issues.push({ level, code, message, ...extra });
  const label = fieldLabel(draft.fields);
  const known = (path: string) => {
    const [head, second] = path.split('.');
    if (head === 'project') return PROJECT_PATHS.has(second);
    if (head === 'author') return AUTHOR_PATHS.has(second);
    if (head === 'source') return Boolean(second);
    const field = own(draft.fields, head);
    return Boolean(field) && (!second || Boolean(own(field!.columns, second)));
  };
  const checkCondition = (condition: Condition | undefined, where: string, extra: Partial<Issue>) => {
    if (!condition) return;
    validateCondition(condition, where).forEach((message) => add('error', 'CONDITION_INVALID', message, extra));
    conditionFields(condition).forEach((field) => { if (field && !known(field)) add('error', 'CONDITION_FIELD_UNKNOWN', `${where} dùng trường không tồn tại: ${field}`, extra); });
  };

  // ── Trường ──
  for (const field of Object.values(draft.fields)) {
    if (['select', 'multiselect'].includes(field.type) && !field.options?.length) add('error', 'OPTIONS_MISSING', `Trường "${field.label}" chưa có danh mục lựa chọn`, { fieldKey: field.key });
    if (field.options && new Set(field.options.map((option) => option.code)).size !== field.options.length) add('error', 'OPTIONS_DUPLICATE', `Trường "${field.label}" có mã lựa chọn trùng`, { fieldKey: field.key });
    if (field.type === 'table' && !Object.keys(field.columns || {}).length) add('error', 'COLUMNS_MISSING', `Bảng "${field.label}" chưa có cột`, { fieldKey: field.key });
    if (field.source.kind === 'PROJECT' && !PROJECT_PATHS.has(field.source.path)) add('error', 'SOURCE_NOT_ALLOWED', `Trường "${field.label}" dùng nguồn dự án không được phép`, { fieldKey: field.key });
    if (field.source.kind === 'AUTHOR' && !AUTHOR_PATHS.has(field.source.path)) add('error', 'SOURCE_NOT_ALLOWED', `Trường "${field.label}" dùng thông tin người lập không được phép`, { fieldKey: field.key });
    if (field.source.kind === 'SOURCE' && !['CASE', 'BID'].includes(draft.source.kind)) add('error', 'SOURCE_NOT_ALLOWED', `Trường "${field.label}" cần hồ sơ nguồn nhưng quy trình không có nguồn`, { fieldKey: field.key });
    if (field.source.kind === 'COMPUTED') field.source.args.forEach((arg) => { if (!known(arg)) add('error', 'COMPUTE_ARG_UNKNOWN', `Trường tính "${field.label}" dùng "${arg}" không tồn tại`, { fieldKey: field.key }); });
    Object.values(field.columns || {}).forEach((column) => {
      if (column.source.kind === 'COMPUTED') column.source.args.forEach((arg) => { if (!own(field.columns, arg)) add('error', 'COMPUTE_ARG_UNKNOWN', `Cột tính "${column.label}" dùng cột "${arg}" không tồn tại`, { fieldKey: field.key }); });
    });
    const inner = computeOrder(field.columns || {}).cycle;
    if (inner) add('error', 'COMPUTE_CYCLE', `Các cột tính của "${field.label}" tạo vòng lặp: ${inner.join(' → ')}`, { fieldKey: field.key });
  }
  const { cycle } = computeOrder(draft.fields);
  if (cycle) add('error', 'COMPUTE_CYCLE', `Trường tính tạo vòng lặp: ${cycle.map(label).join(' → ')}`, { fieldKey: cycle[0] });

  // ── Đồ thị bước ──
  const steps = draft.steps;
  const targets = (step: StepDef) => (step.next || []).map((item) => item.to).filter((key) => own(steps, key));
  if (!own(steps, draft.entry)) add('error', 'ENTRY_MISSING', 'Chưa chọn bước đầu tiên');
  const reachable = new Set<string>();
  const order: string[] = [];
  const state = new Map<string, number>();
  const visit = (key: string) => {
    if (state.get(key) === 2) return;
    if (state.get(key) === 1) { add('error', 'PATH_CYCLE', `Bước "${steps[key].title}" nằm trong vòng lặp tự do. Chỉ được quay lại bằng hành động trả sửa`, { stepKey: key }); return; }
    state.set(key, 1);
    reachable.add(key);
    targets(steps[key]).forEach(visit);
    state.set(key, 2);
    order.unshift(key);
  };
  if (own(steps, draft.entry)) visit(draft.entry);
  if (![...reachable].some((key) => steps[key].type === 'END')) add('error', 'END_MISSING', 'Quy trình không có đường tới bước kết thúc');
  const documentUse = new Map<string, string>();
  const attachmentUse = new Set<string>();
  for (const step of Object.values(steps)) {
    const at = { stepKey: step.key };
    if (!reachable.has(step.key)) { add('error', 'STEP_ORPHAN', `Bước "${step.title}" không có đường đi tới`, at); continue; }
    checkCondition(step.when, `Điều kiện áp dụng của "${step.title}"`, at);
    for (const transition of step.next || []) {
      if (!own(steps, transition.to)) add('error', 'TRANSITION_TARGET_MISSING', `Bước "${step.title}" có đường đi thiếu đích`, at);
      checkCondition(transition.when, `Điều kiện rẽ nhánh của "${step.title}"`, at);
    }
    if (step.type === 'END') { if (!step.outcome) add('error', 'OUTCOME_MISSING', `Bước kết thúc "${step.title}" chưa chọn kết quả`, at); }
    else if (!step.next?.length) add('error', 'TRANSITION_MISSING', `Bước "${step.title}" chưa có đích tiếp theo`, at);
    checkBranch(draft, step, add);
    for (const item of step.fields || []) {
      const field = own(draft.fields, item.key);
      if (!field) add('error', 'STEP_FIELD_UNKNOWN', `Bước "${step.title}" dùng trường không tồn tại: ${item.key}`, at);
      else if (field.retired) add('warning', 'FIELD_RETIRED', `Bước "${step.title}" còn dùng trường đã ngừng: ${field.label}`, { ...at, fieldKey: field.key });
      checkCondition(item.requiredWhen, `Điều kiện bắt buộc của ${item.key}`, at);
      checkCondition(item.visibleWhen, `Điều kiện hiển thị của ${item.key}`, at);
    }
    for (const attachment of step.attachments || []) {
      if (attachmentUse.has(attachment.code) || own(draft.documents, attachment.code)) add('error', 'COMPONENT_DUPLICATE', `Mã thành phần ${attachment.code} bị trùng`, at);
      attachmentUse.add(attachment.code);
      if (!attachment.accept.length) add('error', 'ATTACHMENT_FORMAT_MISSING', `Tệp "${attachment.label}" chưa chọn định dạng nhận`, at);
      checkCondition(attachment.requiredWhen, `Điều kiện bắt buộc của tệp ${attachment.label}`, at);
    }
    for (const code of step.documents || []) {
      if (!own(draft.documents, code)) add('error', 'STEP_DOCUMENT_UNKNOWN', `Bước "${step.title}" dùng tài liệu không tồn tại: ${code}`, at);
      else if (documentUse.has(code)) add('error', 'COMPONENT_DUPLICATE', `Tài liệu ${code} được tạo ở hai bước`, at);
      documentUse.set(code, step.key);
    }
    if (step.type === 'CHILDREN' && (!step.children || own(draft.fields, step.children.collection)?.type !== 'table')) add('error', 'CHILDREN_INVALID', `Bước "${step.title}" chưa chọn bảng để mở hồ sơ con`, at);
    checkAssignee(step, directory, add);
    if (step.type === 'REVIEW' || step.type === 'APPROVAL') checkGate(draft, step, add);
  }

  // ── Nguồn biến trên mọi đường đi tới bước sinh Word ──
  const available = availability(draft, order);
  for (const document of Object.values(draft.documents)) {
    const stepKey = documentUse.get(document.code);
    if (!stepKey) { add('warning', 'DOCUMENT_UNUSED', `Tài liệu "${document.title}" chưa gắn vào bước nào`, { documentCode: document.code }); continue; }
    const analysis = document.templateVersionId ? analyses.get(document.templateVersionId) : undefined;
    if (!analysis) { add('error', 'TEMPLATE_MISSING', `Tài liệu "${document.title}" chưa có mẫu Word hợp lệ`, { documentCode: document.code, stepKey }); continue; }
    checkDocument(draft, document, analysis, stepKey, available.get(stepKey) || new Set(), add);
  }

  // ── Đầu ra, nguồn, điểm chờ ──
  checkCondition(draft.source.when, 'Điều kiện nhận nguồn', {});
  if (draft.source.kind === 'CASE' && !draft.source.from?.length) add('error', 'SOURCE_TYPES_MISSING', 'Chưa chọn loại hồ sơ nguồn');
  Object.entries(draft.exports).forEach(([key, field]) => { if (!own(draft.fields, field)) add('error', 'EXPORT_UNKNOWN', `Đầu ra "${key}" trỏ tới trường không tồn tại`, { fieldKey: field }); });
  for (const handler of draft.onCompleted || []) {
    const need = HANDLER_EXPORTS[handler];
    if (!need) { add('error', 'HANDLER_UNKNOWN', `Sự kiện hoàn tất ${handler} không được hỗ trợ`); continue; }
    need.exports.filter((key) => !draft.exports[key]).forEach((key) => add('error', 'EXPORT_MISSING', `Thiếu đầu ra "${key}" để phân hệ sau nhận nguồn`));
    const table = own(draft.fields, draft.exports.packages || '');
    if (table) need.columns?.filter((key) => !own(table.columns, key)).forEach((key) => add('error', 'EXPORT_MISSING', `Bảng gói thiếu cột "${key}"`, { fieldKey: table.key }));
  }
  Object.values(draft.blockers).filter((blocker) => !blocker.resolution?.decision?.trim() || !blocker.resolution.owner?.trim())
    .forEach((blocker) => add('error', 'BUSINESS_DECISION_PENDING', `${blocker.id}: ${blocker.question}`));
  return issues;
}

type Add = (level: Issue['level'], code: string, message: string, extra?: Partial<Issue>) => void;

function checkBranch(draft: WorkflowDraft, step: StepDef, add: Add): void {
  const transitions = step.next || [];
  if (transitions.length < 2) {
    if (step.type === 'BRANCH') add('error', 'BRANCH_TOO_SMALL', `Bước rẽ nhánh "${step.title}" cần ít nhất hai đường`, { stepKey: step.key });
    return;
  }
  const conditional = transitions.filter((item) => item.when);
  const fallback = transitions.filter((item) => !item.when);
  if (fallback.length > 1 || (fallback.length === 1 && !fallback[0].otherwise)) {
    add('error', 'BRANCH_CONDITION_MISSING', `"${step.title}" có nhiều đường nhưng chưa đủ điều kiện`, { stepKey: step.key });
    return;
  }
  if (conditional.some((item) => validateCondition(item.when).length)) return;
  // Thử mọi tổ hợp giá trị đại diện để tìm nhánh chồng hoặc bỏ sót.
  const samples = new Map<string, any[]>();
  const collect = (condition: Condition) => {
    if ('args' in condition) { condition.args.forEach(collect); return; }
    const values = samples.get(condition.field) || [];
    const field = own(draft.fields, condition.field);
    if (field?.type === 'boolean') values.push(true, false);
    if (field?.options) values.push(...field.options.map((option) => option.code));
    if (condition.op === 'in') values.push(...condition.value);
    else if (condition.op === 'exists') values.push('x');
    else if (typeof condition.value === 'number') values.push(condition.value - 1, condition.value, condition.value + 1);
    else values.push(condition.value);
    if (!field?.options && field?.type !== 'boolean' && condition.op !== 'exists' && typeof (condition as any).value === 'string') values.push('\u0000khác');
    samples.set(condition.field, [...new Set(values)]);
  };
  conditional.forEach((item) => collect(item.when!));
  const names = [...samples.keys()];
  const total = names.reduce((product, name) => product * samples.get(name)!.length, 1);
  if (total > 5_000) { add('warning', 'BRANCH_NOT_PROVEN', `"${step.title}" có điều kiện quá nhiều tổ hợp, hệ thống sẽ kiểm tra khi chạy`, { stepKey: step.key }); return; }
  let overlap = false;
  let gap = false;
  for (let index = 0; index < total; index += 1) {
    let rest = index;
    const data: Record<string, any> = {};
    const context: any = { data, project: {}, source: {}, author: {} };
    for (const name of names) {
      const values = samples.get(name)!;
      const value = values[rest % values.length];
      rest = Math.floor(rest / values.length);
      const [head, ...tail] = name.split('.');
      const target = ['project', 'source', 'author'].includes(head) ? context[head] : data;
      target[['project', 'source', 'author'].includes(head) ? tail.join('.') : name] = value;
    }
    const hits = conditional.filter((item) => evaluate(item.when!, context) === true).length;
    if (hits > 1) overlap = true;
    if (hits === 0 && !fallback.length) gap = true;
  }
  if (overlap) add('error', 'BRANCH_OVERLAP', `"${step.title}" có hai nhánh cùng đúng với một giá trị`, { stepKey: step.key });
  if (gap) add('error', 'BRANCH_GAP', `"${step.title}" bỏ sót trường hợp không thuộc nhánh nào`, { stepKey: step.key });
}

function checkAssignee(step: StepDef, directory: Directory | undefined, add: Add): void {
  const assignee = step.assignee;
  const gate = step.type === 'REVIEW' || step.type === 'APPROVAL';
  if (gate && (!assignee || assignee.kind === 'AUTHOR')) add('error', 'ASSIGNEE_MISSING', `Bước "${step.title}" chưa chọn người xử lý`, { stepKey: step.key });
  if (!assignee || !directory || !('value' in assignee)) return;
  const pool = assignee.kind === 'PERMISSION' ? directory.permissions : assignee.kind === 'DYNAMIC_ROLE' ? directory.roles : directory.users;
  if (!pool.has(assignee.value)) add('error', 'ASSIGNEE_INVALID', `Bước "${step.title}" dùng quyền, vai trò hoặc tài khoản không còn hiệu lực`, { stepKey: step.key });
  else if (gate && !directory.eligible.get(`${assignee.kind}:${assignee.value}`)) add('error', 'ASSIGNEE_EMPTY', `Bước "${step.title}" chưa có người hợp lệ để nhận việc`, { stepKey: step.key });
}

function checkGate(draft: WorkflowDraft, step: StepDef, add: Add): void {
  const at = { stepKey: step.key };
  if (step.type === 'REVIEW') {
    for (const { to } of step.next || []) {
      const next = own(draft.steps, to);
      if (next && next.type !== 'REVIEW' && next.type !== 'APPROVAL') add('error', 'REVIEW_WITHOUT_APPROVAL', `Sau thẩm định "${step.title}" phải là một bước duyệt`, at);
    }
  }
  if (step.type === 'APPROVAL') {
    const previous = Object.values(draft.steps).filter((item) => item.next?.some((transition) => transition.to === step.key));
    if (step.rejectTo === 'REVIEW' && previous.some((item) => item.type !== 'REVIEW')) add('error', 'REJECT_TARGET_INVALID', `"${step.title}" trả về thẩm định nhưng có đường tới không qua thẩm định`, at);
    if (!step.rejectTo) add('error', 'REJECT_TARGET_MISSING', `"${step.title}" chưa chọn nơi nhận khi từ chối`, at);
  }
  if (step.type === 'REVIEW' || step.rejectTo === 'AUTHOR') {
    if (!step.returnTo) add('error', 'RETURN_TARGET_MISSING', `"${step.title}" chưa chọn đích trả sửa`, at);
    else if (step.returnTo !== 'AUTHOR') {
      const target = own(draft.steps, step.returnTo);
      const reached = new Set<string>();
      const walk = (key: string): boolean => {
        if (key === step.key) return true;
        if (reached.has(key)) return false;
        reached.add(key);
        const item = own(draft.steps, key);
        // Không trả ngược qua một lần duyệt cuối đã đóng.
        if (!item || item.type === 'APPROVAL') return false;
        return (item.next || []).some(({ to }) => walk(to));
      };
      if (!target || ['REVIEW', 'APPROVAL', 'BRANCH', 'END'].includes(target.type) || !walk(step.returnTo)) add('error', 'RETURN_TARGET_INVALID', `Đích trả sửa của "${step.title}" không hợp lệ`, at);
    }
  }
  (step.editableFields || []).forEach((key) => {
    const field = own(draft.fields, key);
    if (!field) add('error', 'STEP_FIELD_UNKNOWN', `"${step.title}" cho sửa trường không tồn tại: ${key}`, at);
    else if (field.material) add('error', 'MATERIAL_FIELD_EDITABLE', `Trường trọng yếu "${field.label}" không được sửa tại thẩm định, phải trả người lập`, { ...at, fieldKey: key });
    else if (field.source.kind !== 'INPUT' && field.type !== 'table') add('error', 'STEP_FIELD_READONLY', `"${step.title}" cho sửa trường không nhận nhập tay: ${field.label}`, { ...at, fieldKey: key });
  });
}

/** Tập trường nhập chắc chắn có dữ liệu khi hoàn tất từng bước, tính trên mọi đường. */
function availability(draft: WorkflowDraft, order: string[]): Map<string, Set<string>> {
  const input = new Map<string, Set<string> | null>();
  const output = new Map<string, Set<string>>();
  order.forEach((key) => input.set(key, null));
  input.set(draft.entry, new Set());
  for (const key of order) {
    const step = draft.steps[key];
    const before = input.get(key) || new Set<string>();
    const within = new Set(before);
    for (const item of step.fields || []) {
      const field = own(draft.fields, item.key);
      if (field && !item.requiredWhen && !item.visibleWhen && (item.required || field.required || field.mustBeTrue)) within.add(item.key);
    }
    output.set(key, within);
    for (const { to } of step.next || []) {
      if (!input.has(to)) continue;
      const after = step.when ? before : within;
      const merged = input.get(to);
      input.set(to, merged ? new Set([...merged].filter((item) => after.has(item))) : new Set(after));
    }
  }
  return output;
}

function checkDocument(draft: WorkflowDraft, document: DocumentDef, analysis: TemplateAnalysis, stepKey: string, available: Set<string>, add: Add): void {
  const at = { documentCode: document.code, stepKey };
  analysis.issues.filter((issue) => issue.level === 'error').forEach((issue) => add('error', issue.code, `${document.title}: ${issue.message}`, at));
  analysis.issues.filter((issue) => issue.ackId && !document.acknowledged?.includes(issue.ackId))
    .forEach((issue) => add('error', 'FIXED_CONTENT_UNREVIEWED', `${document.title}, đoạn ${issue.paragraph}: ${issue.message}`, at));
  const regions = Object.values(document.repeats || {});
  const regionOf = new Map<string, string>();
  for (const region of regions) {
    const anchor = analysis.occurrences.find((item) => item.id === region.anchor);
    if (!anchor) { add('error', 'REPEAT_INVALID', `${document.title}: vùng lặp ${region.id} không còn vị trí mẫu`, at); continue; }
    if (own(draft.fields, region.collection)?.type !== 'table') add('error', 'REPEAT_INVALID', `${document.title}: vùng lặp ${region.id} chưa chọn bảng dữ liệu`, at);
    if (region.kind === 'tableRow' && !anchor.table) add('error', 'REPEAT_INVALID', `${document.title}: vùng lặp ${region.id} không nằm trong bảng`, at);
    const row = anchor.table?.replace(/\/C\d+$/, '');
    analysis.occurrences.filter((item) => item.part === anchor.part && (region.kind === 'tableRow' ? item.table?.replace(/\/C\d+$/, '') === row : item.paragraph === anchor.paragraph))
      .forEach((item) => regionOf.set(item.id, region.collection));
    if (!available.has(region.collection) && !guaranteed(draft, region.collection, available) && region.onEmpty !== 'remove') {
      add('error', 'BINDING_SOURCE_MISSING_ON_PATH', `${document.title}: bảng "${own(draft.fields, region.collection)?.label ?? region.collection}" chưa chắc có dữ liệu khi tới bước này`, at);
    }
  }
  const reported = new Set<string>();
  for (const occurrence of analysis.occurrences) {
    const where = { ...at, occurrenceId: occurrence.id };
    const binding = resolveBinding(document, occurrence);
    const fail = (code: string, message: string) => {
      const key = `${code}|${occurrence.name}|${binding?.field}`;
      if (!reported.has(key)) add('error', code, `${document.title} · ${occurrence.id} {{${occurrence.name}}}: ${message}`, where);
      reported.add(key);
    };
    if (!binding) { fail('BINDING_MISSING', 'chưa gắn nguồn'); continue; }
    const collection = regionOf.get(occurrence.id);
    if (binding.field === 'row.index' && collection) continue;
    const field = fieldAt(draft.fields, binding.field, collection);
    const outside = ['project.', 'source.', 'author.'].some((prefix) => binding.field.startsWith(prefix));
    if (binding.field.startsWith('row.') && !collection) { fail('BINDING_ROW_OUTSIDE', 'dùng dữ liệu dòng ngoài vùng lặp'); continue; }
    if (!field && !outside) { fail('BINDING_FIELD_UNKNOWN', `nguồn "${binding.field}" không tồn tại`); continue; }
    if (binding.field.startsWith('row.')) {
      if (!binding.allowBlank && field && field.source.kind === 'INPUT' && !field.required) fail('BINDING_SOURCE_OPTIONAL', `cột "${field.label}" không bắt buộc nên có thể trống. Đặt bắt buộc hoặc cho phép in trống`);
      continue;
    }
    if (field?.type === 'table') { fail('BINDING_TABLE', 'bảng dữ liệu phải in bằng vùng lặp'); continue; }
    if (!outside && !binding.allowBlank && !guaranteed(draft, binding.field, available)) {
      fail('BINDING_SOURCE_MISSING_ON_PATH', `"${field!.label}" không chắc có dữ liệu trên mọi nhánh tới bước này`);
    }
  }
  for (const { name } of analysis.names.filter((item) => item.ambiguous)) {
    const places = analysis.occurrences.filter((item) => item.name === name);
    const unresolved = places.filter((item) => !document.bindings.byOccurrence?.[item.id]);
    if (unresolved.length) add('error', 'BINDING_AMBIGUOUS', `${document.title}: {{${name}}} xuất hiện ${places.length} chỗ có thể khác nghĩa. Hãy chọn nguồn cho từng vị trí ${unresolved.map((item) => item.id).join(', ')}`, { ...at, occurrenceId: unresolved[0].id });
  }
}

/** Trường không nhập tay được coi là có nguồn; runtime vẫn kiểm tra giá trị cụ thể. */
function guaranteed(draft: WorkflowDraft, key: string, available: Set<string>, seen = new Set<string>()): boolean {
  const field = own(draft.fields, key.split('.')[0]);
  if (!field || seen.has(field.key)) return true;
  seen.add(field.key);
  if (field.source.kind === 'COMPUTED') return field.source.args.every((arg) => guaranteed(draft, arg, available, seen));
  if (field.source.kind !== 'INPUT') return true;
  return available.has(field.key) || (field.defaultValue !== undefined && field.defaultValue !== null && field.defaultValue !== '');
}
