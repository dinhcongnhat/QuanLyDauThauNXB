import type { LiveBlock } from '@/components/LivePreview';
export type FieldType = 'text' | 'textarea' | 'integer' | 'decimal' | 'money' | 'date' | 'datetime' | 'boolean' | 'select' | 'multiselect' | 'user' | 'department' | 'reference' | 'file' | 'list' | 'table';
export type ComputeFunction = 'sum' | 'join' | 'count' | 'moneyWords' | 'copy' | 'add' | 'subtract' | 'multiply' | 'percent' | 'concat';
export type FieldSource =
  | { kind: 'INPUT' }
  | { kind: 'PROJECT' | 'AUTHOR' | 'SOURCE'; path: string }
  | { kind: 'COMPUTED'; fn: ComputeFunction; args: string[]; separator?: string };
export interface FieldDef {
  id: string; key: string; label: string; type: FieldType; source: FieldSource; help?: string; group?: string; unit?: string;
  options?: Array<{ code: string; label: string; retired?: boolean }>; columns?: Record<string, FieldDef>; columnOrder?: string[]; rowsLocked?: boolean; minRows?: number; required?: boolean; defaultValue?: unknown;
  min?: number; max?: number; maxLength?: number; pattern?: string; mustBeTrue?: boolean; material?: boolean; sensitive?: boolean; retired?: boolean; aliases?: string[]; libraryVersion?: number;
}
export type Condition =
  | { op: 'all' | 'any' | 'not'; args: Condition[] }
  | { op: 'eq' | 'lt' | 'lte' | 'gt' | 'gte'; field: string; value: any }
  | { op: 'in'; field: string; value: any[] }
  | { op: 'exists'; field: string };
export type StepType = 'FORM' | 'ATTACHMENT' | 'REFERENCE' | 'CONFIRM' | 'BRANCH' | 'REVIEW' | 'APPROVAL' | 'CHILDREN' | 'END';
export type Assignee = { kind: 'AUTHOR' | 'PROJECT_MEMBER' | 'PROJECT_OWNER' } | { kind: 'PERMISSION' | 'DYNAMIC_ROLE' | 'USER'; value: string };
export interface StepField { key: string; required?: boolean; readonly?: boolean; requiredWhen?: Condition; visibleWhen?: Condition }
export interface StepAttachment { code: string; label: string; accept: string[]; required?: boolean; requiredWhen?: Condition; multiple?: boolean; earlyAccess?: boolean }
export interface Transition { to: string; when?: Condition; otherwise?: boolean }
export interface StepDef {
  key: string; title: string; type: StepType; help?: string; assignee?: Assignee; when?: Condition; skipReason?: string; fields?: StepField[]; documents?: string[]; attachments?: StepAttachment[]; next?: Transition[];
  editableFields?: string[]; returnTo?: string; rejectTo?: 'REVIEW' | 'AUTHOR'; bundle?: string[]; children?: { collection: string; caseTypes: string[]; join: 'ALL' | 'ANY' | 'NONE' }; outcome?: 'SUCCESS' | 'FAILED';
}
export interface Binding { field: string; format?: string; allowBlank?: boolean; blankText?: string }
export interface RepeatRegion { id: string; kind: 'tableRow' | 'paragraph'; anchor: string; collection: string; dropFollowing?: number; numberCell?: number; onEmpty?: 'error' | 'remove' }
export interface DocumentDef {
  code: string; title: string; kind: string; templateVersionId: string | null; required?: boolean; numberField?: string; dateField?: string;
  bindings: { byName: Record<string, Binding>; byOccurrence?: Record<string, Binding> }; repeats?: Record<string, RepeatRegion>; acknowledged?: string[];
}
export interface Blocker { id: string; question: string; resolution?: { decision: string; owner: string; decidedOn: string } }
export interface WorkflowDraft {
  schemaVersion: number; caseType: string; title: string; description?: string; exclusiveGroup: string; uniqueness: 'NONE' | 'PER_SOURCE' | 'PER_CYCLE';
  source: { kind: 'PROJECT' | 'CASE' | 'BID' | 'NONE'; from?: string[]; perRow?: string; when?: Condition }; entry: string; steps: Record<string, StepDef>; stepOrder: string[]; fields: Record<string, FieldDef>;
  documents: Record<string, DocumentDef>; policy: { denySelfApproval: boolean; recall: 'AUTHOR' | 'DISABLED'; returnAfterReject: boolean }; exports: Record<string, string>; onCompleted?: string[]; blockers: Record<string, Blocker>;
}
export interface Issue { level?: 'error' | 'warning'; code?: string; message: string; stepKey?: string; fieldKey?: string; documentCode?: string; occurrenceId?: string }
export interface Occurrence { textBox?: boolean; id: string; name: string; part: string; paragraph: number; table: string | null; context: string; standard: boolean }
export interface TemplateAnalysis {
  labels?: Record<string, string>;
  occurrences: Occurrence[]; names: Array<{ name: string; count: number; standard: boolean; ambiguous: boolean }>;
  issues: Array<{ level: 'error' | 'warning'; code: string; message: string; part: string; paragraph?: number; occurrenceId?: string; ackId?: string }>; paragraphs: number; tables: number;
}
/** Nội dung một tệp Word mở ra để sửa từng đoạn. */
export interface EditableContent { blocks: LiveBlock[]; paragraphs: Record<string, { text: string; fixed?: true }>; labels?: Record<string, string>; analysis?: TemplateAnalysis; repairs?: Array<{ id: string; before: string; after: string }>; truncated?: boolean }
export interface ParagraphEdit { id: string; text?: string; insertAfter?: string[]; remove?: boolean }
export interface Directory { permissions: Array<{ key: string; displayName: string }>; roles: string[]; users: Array<{ id: string; name: string; department?: string }>; projects: Array<{ id: string; tenDuAn: string; procurementType: string }> }
export interface Capabilities { admin: boolean; /** Chỉ quản trị viên nhận được: người được phân quyền đã vào được khu vực cấu hình chưa. */ adminUi?: boolean; permissions: string[]; create: boolean; contractor: boolean; monitor: boolean; full: { open: boolean; types: string[] }; short: { ready: boolean; create: boolean; enable: boolean } }

export const FIELD_TYPE_LABELS: Record<FieldType, string> = {
  text: 'Chữ ngắn', textarea: 'Đoạn văn', integer: 'Số nguyên', decimal: 'Số thập phân', money: 'Số tiền (đồng)', date: 'Ngày', datetime: 'Ngày giờ', boolean: 'Có / Không', select: 'Chọn một', multiselect: 'Chọn nhiều',
  user: 'Người dùng', department: 'Đơn vị', reference: 'Hồ sơ liên quan', file: 'Tệp ghép vào văn bản', list: 'Danh sách dòng', table: 'Bảng dữ liệu',
};
export const STEP_TYPE_LABELS: Record<StepType, string> = {
  FORM: 'Điền biểu mẫu', ATTACHMENT: 'Chỉ nộp tệp', REFERENCE: 'Xem nguồn', CONFIRM: 'Chỉ bấm hoàn thành', BRANCH: 'Chọn hướng', REVIEW: 'Thẩm định', APPROVAL: 'Phê duyệt', CHILDREN: 'Hồ sơ con', END: 'Kết thúc',
};
export const SOURCE_LABELS: Record<FieldSource['kind'], string> = { INPUT: 'Người dùng nhập', PROJECT: 'Lấy từ dự án', AUTHOR: 'Lấy từ người lập', SOURCE: 'Lấy từ hồ sơ nguồn đã duyệt', COMPUTED: 'Hệ thống tính' };
export const COMPUTE_LABELS: Record<ComputeFunction, string> = {
  sum: 'Cộng một cột của bảng', join: 'Nối một cột của bảng', count: 'Đếm số dòng', moneyWords: 'Đọc tiền bằng chữ', copy: 'Sao chép', add: 'Cộng', subtract: 'Trừ', multiply: 'Nhân', percent: 'Tính phần trăm (số tiền, tỷ lệ)', concat: 'Ghép chữ',
};
export const FORMAT_LABELS: Record<string, string> = {
  plain: 'Nguyên văn', viInteger: '1.234.567', viDecimal: '1.234,5', viLongDate: 'ngày … tháng … năm …', viShortDate: 'dd/mm/yyyy', viDateTime: 'Giờ và ngày', day: 'Chỉ ngày', month: 'Chỉ tháng', year: 'Chỉ năm', moneyWords: 'Tiền bằng chữ',
  citationList: 'Mỗi căn cứ một đoạn', bulletList: 'Gạch đầu dòng', joinList: 'Nối bằng dấu ;', upper: 'CHỮ HOA', optionLabel: 'Tên lựa chọn', yesNo: 'Có / Không', annexBlock: 'Ghép nguyên khối tệp',
};
export const DOCUMENT_KIND_LABELS: Record<string, string> = { COVER: 'Phiếu trình', PROPOSAL: 'Tờ trình', REPORT: 'Báo cáo', DECISION: 'Quyết định', CONTRACT: 'Hợp đồng', RECORD: 'Biên bản', OTHER: 'Khác' };
export const CASE_TYPE_LABELS: Record<string, string> = {
  SHORT: 'Gói thầu dưới 100 triệu', ESTIMATE: 'Dự toán', PLAN: 'KHLCNT', LCNT_CDT: 'Chỉ định thầu', LCNT_CHCT: 'Chào hàng cạnh tranh', LCNT_DTRR: 'Đấu thầu rộng rãi', PAYMENT_TV: 'Thanh toán tư vấn', PAYMENT_PTV: 'Thanh toán phi tư vấn', PAYMENT_TK: 'Thanh toán triển khai',
  BOOK: 'Đặt sách', ROUTING: 'Phân luồng', BID: 'Hồ sơ dự thầu', LEGACY_QD_DUTOAN: 'Quyết định dự toán (hệ hiện hành)', LEGACY_QD_KHLCNT: 'Quyết định KHLCNT (hệ hiện hành)', LEGACY_CONTRACT: 'Hợp đồng (hệ hiện hành)',
};
export const CASE_STATUS: Record<string, { label: string; cls: string }> = {
  DRAFT: { label: 'Đang soạn', cls: 'status-neutral' }, IN_PROGRESS: { label: 'Đang thực hiện', cls: 'status-processing' }, IN_REVIEW: { label: 'Chờ duyệt', cls: 'status-pending' }, REWORK: { label: 'Cần sửa lại', cls: 'status-rejected' },
  COMPLETED: { label: 'Hoàn tất', cls: 'status-approved' }, CANCELLED: { label: 'Đã hủy', cls: 'status-neutral' },
};
export const ACTION_LABELS: Record<string, string> = {
  CREATE: 'Mở hồ sơ', SAVE_DATA: 'Lưu dữ liệu', RENDER: 'Dựng văn bản', COMPLETE: 'Hoàn thành bước', SUBMIT: 'Trình duyệt', RESUBMIT: 'Trình lại', RECALL: 'Thu hồi', CANCEL: 'Hủy hồ sơ',
  REASSIGN: 'Điều phối lại', UPDATE_FORM: 'Thẩm định sửa nội dung', FORWARD: 'Chuyển duyệt cuối', RETURN: 'Trả người lập', FINAL_APPROVE: 'Phê duyệt', REJECT: 'Từ chối', RESYNC: 'Đồng bộ nguồn', UPGRADE: 'Nâng cấp quy trình', ATTACH: 'Nộp tệp', DETACH: 'Gỡ tệp', EDIT_FILE: 'Sửa tay văn bản', REPLACE_FILE: 'Thay bằng tệp Word riêng', ADJUST: 'Lập bản điều chỉnh',
};

/** Các cột theo thứ tự đã xếp; cột chưa xếp nằm cuối. */
export const columnsOf = (field?: FieldDef): FieldDef[] => { const columns = field?.columns || {}; const order = (field?.columnOrder || []).filter((key) => columns[key]); return [...order, ...Object.keys(columns).filter((key) => !order.includes(key))].map((key) => columns[key]); };

export const fold = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, 'd').replace(/Đ/g, 'D');
/** Mã trường gợi ý từ nhãn: "Tên nhà thầu" → tenNhaThau. */
export const toKey = (label: string) => fold(label).replace(/[^A-Za-z0-9]+/g, ' ').trim().split(' ').map((word, index) => (index ? word.charAt(0).toUpperCase() + word.slice(1).toLowerCase() : word.toLowerCase())).join('').replace(/^\d+/, '').slice(0, 60);
export const toCode = (label: string) => fold(label).toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^[_\d]+|_$/g, '').slice(0, 60);
export const unique = (stem: string, taken: Record<string, unknown>, separator = '_') => { let key = stem; for (let n = 2; key in taken; n += 1) key = `${stem}${separator}${n}`; return key; };

export function describeCondition(condition: Condition | undefined, fields: Record<string, FieldDef>): string {
  if (!condition) return 'luôn áp dụng';
  const name = (path: string) => { const [root, column] = path.split('.'); const field = fields[root]; return field ? (column ? `${field.label} › ${field.columns?.[column]?.label || column}` : field.label) : path; };
  const show = (path: string, value: any) => (value === true ? 'Có' : value === false ? 'Không' : fields[path]?.options?.find((option) => option.code === value)?.label ?? String(value));
  switch (condition.op) {
    case 'all': return condition.args.map((item) => describeCondition(item, fields)).join(' và ');
    case 'any': return `(${condition.args.map((item) => describeCondition(item, fields)).join(' hoặc ')})`;
    case 'not': return `không phải (${describeCondition(condition.args[0], fields)})`;
    case 'exists': return `đã có ${name(condition.field)}`;
    case 'in': return `${name(condition.field)} thuộc ${condition.value.map((item) => show(condition.field, item)).join(', ')}`;
    default: return `${name(condition.field)} ${{ eq: '=', lt: '<', lte: '≤', gt: '>', gte: '≥' }[condition.op]} ${show(condition.field, condition.value)}`;
  }
}
