export const MANIFEST_SCHEMA_VERSION = 1;
export const RENDERER_VERSION = 'qldt-docx/1';
export const PARSER_VERSION = 'qldt-parse/1';

export const FIELD_TYPES = [
  'text', 'textarea', 'integer', 'decimal', 'money', 'date', 'datetime', 'boolean',
  'select', 'multiselect', 'user', 'department', 'reference', 'file', 'list', 'table',
] as const;
export type FieldType = (typeof FIELD_TYPES)[number];

export const COMPUTE_FUNCTIONS = [
  'sum', 'join', 'count', 'moneyWords', 'copy', 'add', 'subtract', 'multiply', 'percent', 'concat',
] as const;
export type ComputeFunction = (typeof COMPUTE_FUNCTIONS)[number];

export type FieldSource =
  | { kind: 'INPUT' }
  | { kind: 'PROJECT'; path: string }
  | { kind: 'AUTHOR'; path: string }
  | { kind: 'SOURCE'; path: string }
  | { kind: 'COMPUTED'; fn: ComputeFunction; args: string[]; separator?: string };

export interface FieldOption { code: string; label: string; retired?: boolean }

export interface FieldDef {
  /** Khóa bất biến, không đổi khi sửa nhãn hoặc mã. */
  id: string;
  key: string;
  label: string;
  type: FieldType;
  source: FieldSource;
  help?: string;
  group?: string;
  unit?: string;
  options?: FieldOption[];
  /** Danh sách cột theo khóa, chỉ dùng cho kiểu bảng. */
  columns?: Record<string, FieldDef>;
  /** Thứ tự cột trên màn hình. PostgreSQL không giữ thứ tự khóa của JSON nên phải lưu riêng. */
  columnOrder?: string[];
  /** Bảng lấy từ nguồn đã duyệt: không thêm hoặc xóa dòng. */
  rowsLocked?: boolean;
  minRows?: number;
  required?: boolean;
  defaultValue?: unknown;
  min?: number;
  max?: number;
  maxLength?: number;
  pattern?: string;
  mustBeTrue?: boolean;
  /** Người thẩm định không được sửa, phải trả người lập. */
  material?: boolean;
  sensitive?: boolean;
  retired?: boolean;
  /** Tên biến Word gợi ý khi gắn mẫu. */
  aliases?: string[];
  libraryVersion?: number;
}

export type ConditionValue = string | number | boolean | null;
export type Condition =
  | { op: 'all'; args: Condition[] }
  | { op: 'any'; args: Condition[] }
  | { op: 'not'; args: Condition[] }
  | { op: 'eq'; field: string; value: ConditionValue }
  | { op: 'lt'; field: string; value: ConditionValue }
  | { op: 'lte'; field: string; value: ConditionValue }
  | { op: 'gt'; field: string; value: ConditionValue }
  | { op: 'gte'; field: string; value: ConditionValue }
  | { op: 'in'; field: string; value: Array<string | number | boolean> }
  | { op: 'exists'; field: string };

export const STEP_TYPES = [
  'FORM', 'ATTACHMENT', 'REFERENCE', 'CONFIRM', 'BRANCH', 'REVIEW', 'APPROVAL', 'CHILDREN', 'END',
] as const;
export type StepType = (typeof STEP_TYPES)[number];

export type Assignee =
  | { kind: 'AUTHOR' }
  | { kind: 'PROJECT_MEMBER' }
  | { kind: 'PROJECT_OWNER' }
  | { kind: 'PERMISSION'; value: string }
  | { kind: 'DYNAMIC_ROLE'; value: string }
  | { kind: 'USER'; value: string };

export interface StepField {
  key: string;
  required?: boolean;
  readonly?: boolean;
  requiredWhen?: Condition;
  visibleWhen?: Condition;
}

export interface StepAttachment {
  code: string;
  label: string;
  accept: string[];
  required?: boolean;
  requiredWhen?: Condition;
  multiple?: boolean;
  /** Được nộp sớm trước khi tới bước, dùng cho nhật ký thực hiện. */
  earlyAccess?: boolean;
}

export interface Transition { to: string; when?: Condition; otherwise?: boolean }

export interface StepDef {
  key: string;
  title: string;
  type: StepType;
  help?: string;
  assignee?: Assignee;
  /** Bước chỉ áp dụng khi điều kiện đúng; không đúng thì bỏ qua và lưu lý do. */
  when?: Condition;
  skipReason?: string;
  fields?: StepField[];
  documents?: string[];
  attachments?: StepAttachment[];
  next?: Transition[];
  /** REVIEW/APPROVAL */
  editableFields?: string[];
  /** Khóa bước mở lại khi trả hồ sơ, hoặc AUTHOR nếu chỉ trả quyền sửa. */
  returnTo?: string;
  /** APPROVAL: REVIEW trả về người chuyển tiếp, AUTHOR trả thẳng người lập. */
  rejectTo?: 'REVIEW' | 'AUTHOR';
  /** Giới hạn thành phần bộ; mặc định mọi tài liệu từ lần duyệt trước. */
  bundle?: string[];
  children?: { collection: string; caseTypes: string[]; join: 'ALL' | 'ANY' | 'NONE' };
  outcome?: 'SUCCESS' | 'FAILED';
}

export const FORMATTERS = [
  'plain', 'viInteger', 'viDecimal', 'viLongDate', 'viShortDate', 'viDateTime', 'day', 'month', 'year',
  'moneyWords', 'citationList', 'bulletList', 'joinList', 'upper', 'optionLabel', 'yesNo', 'annexBlock',
] as const;
export type Formatter = (typeof FORMATTERS)[number];

export interface Binding {
  /** `truong`, `cot` trong vùng lặp viết là `row.cot`, số thứ tự là `row.index`. */
  field: string;
  format?: Formatter;
  /** Cho phép in trống. Không đặt thì giá trị trống sẽ chặn kết xuất. */
  allowBlank?: boolean;
  blankText?: string;
}

export interface RepeatRegion {
  id: string;
  kind: 'tableRow' | 'paragraph';
  /** Mã một vị trí nằm trong hàng hoặc đoạn mẫu. */
  anchor: string;
  collection: string;
  /** Số hàng/đoạn mẫu liền sau được gộp vào vùng này và bỏ đi. */
  dropFollowing?: number;
  /** Ô đánh số thứ tự, tính từ 1, dùng khi mẫu ghi sẵn số. */
  numberCell?: number;
  onEmpty?: 'error' | 'remove';
}

export interface DocumentDef {
  code: string;
  title: string;
  kind: 'COVER' | 'PROPOSAL' | 'REPORT' | 'DECISION' | 'CONTRACT' | 'RECORD' | 'OTHER';
  templateVersionId: string | null;
  required?: boolean;
  /** Trường số và ngày của chính tài liệu, dùng cho kho và gợi ý gắn biến. */
  numberField?: string;
  dateField?: string;
  bindings: {
    byName: Record<string, Binding>;
    byOccurrence?: Record<string, Binding>;
  };
  repeats?: Record<string, RepeatRegion>;
  /** Cảnh báo của mẫu đã được người có thẩm quyền xem và chấp nhận. */
  acknowledged?: string[];
}

export interface SourceRule {
  kind: 'PROJECT' | 'CASE' | 'BID' | 'NONE';
  /** Loại hồ sơ nguồn, gồm cả nguồn cũ như LEGACY_QD_DUTOAN. */
  from?: string[];
  /** Mở theo từng dòng của bảng đầu ra này. */
  perRow?: string;
  when?: Condition;
}

export interface Blocker {
  id: string;
  question: string;
  resolution?: { decision: string; owner: string; decidedOn: string };
}

export interface WorkflowPolicy {
  denySelfApproval: boolean;
  recall: 'AUTHOR' | 'DISABLED';
  /** Sau khi duyệt cuối từ chối, thẩm định chỉ được trả người lập. */
  returnAfterReject: boolean;
}

export interface WorkflowDraft {
  schemaVersion: number;
  caseType: string;
  title: string;
  description?: string;
  /** Hồ sơ cùng nhóm tranh chấp một nguồn, ví dụ ba hình thức của một gói. */
  exclusiveGroup: string;
  uniqueness: 'NONE' | 'PER_SOURCE' | 'PER_CYCLE';
  source: SourceRule;
  entry: string;
  steps: Record<string, StepDef>;
  stepOrder: string[];
  fields: Record<string, FieldDef>;
  documents: Record<string, DocumentDef>;
  policy: WorkflowPolicy;
  /** Khóa đầu ra chuẩn → trường, là hợp đồng dữ liệu cho hồ sơ kế tiếp. */
  exports: Record<string, string>;
  onCompleted?: string[];
  blockers: Record<string, Blocker>;
}

export interface PinnedTemplate {
  templateId: string;
  templateCode: string;
  version: number;
  sha256: string;
  objectPath: string;
  parserVersion: string;
}

export interface Manifest extends WorkflowDraft {
  workspace: Workspace;
  workflowId: string;
  workflowCode: string;
  rendererVersion: string;
  templates: Record<string, PinnedTemplate>;
}

export type Workspace = 'INVESTOR' | 'CONTRACTOR';

export interface EvalContext {
  data: Record<string, any>;
  project?: Record<string, any> | null;
  source?: Record<string, any> | null;
  author?: Record<string, any> | null;
}

export interface Issue {
  level: 'error' | 'warning';
  code: string;
  message: string;
  stepKey?: string;
  fieldKey?: string;
  documentCode?: string;
  occurrenceId?: string;
}
