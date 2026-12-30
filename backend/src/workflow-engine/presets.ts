import { createHash } from 'node:crypto';
import {
  Blocker, Condition, DocumentDef, FieldDef, FieldSource, FieldType, SourceRule, StepAttachment, StepDef, WorkflowDraft, Workspace,
} from './core/types';

/**
 * Bản nháp khởi tạo cho từng luồng. Đây là dữ liệu cho Admin sửa, không phải
 * quy tắc chạy: bộ thực thi chỉ đọc bản đã phát hành.
 */
export interface Preset {
  code: string;
  workspace: Workspace;
  draft: WorkflowDraft;
  /** Mã tài liệu → tệp mẫu đang có trong ứng dụng. */
  templates: Record<string, { folder: string; file: string }>;
}

/** ID ổn định theo mã để nhập lại nhiều lần không sinh trường mới. */
const stableId = (value: string) => {
  const hash = createHash('sha256').update(`qldt-field|${value}`).digest('hex');
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
};

type FieldExtra = Partial<Omit<FieldDef, 'id' | 'key' | 'label' | 'type'>>;
const field = (key: string, label: string, type: FieldType = 'text', extra: FieldExtra = {}): FieldDef =>
  ({ id: stableId(key), key, label, type, source: { kind: 'INPUT' }, ...extra, ...(extra.columns ? { columnOrder: Object.keys(extra.columns) } : {}) });
const from = (path: string): FieldSource => ({ kind: 'SOURCE', path });
const computed = (fn: any, args: string[], separator?: string): FieldSource => ({ kind: 'COMPUTED', fn, args, ...(separator ? { separator } : {}) });
const keyed = <T extends { key: string }>(items: T[]): Record<string, T> => Object.fromEntries(items.map((item) => [item.key, item]));
const need = (...keys: string[]) => keys.map((key) => ({ key, required: true }));
const maybe = (...keys: string[]) => keys.map((key) => ({ key }));
const pdf = ['pdf'];
const office = ['pdf', 'docx', 'xlsx', 'jpg', 'png'];

const METHODS = [
  { code: 'CHI_DINH_THAU', label: 'Chỉ định thầu' },
  { code: 'CHAO_HANG_CANH_TRANH', label: 'Chào hàng cạnh tranh' },
  { code: 'DAU_THAU_RONG_RAI', label: 'Đấu thầu rộng rãi' },
];
const PACKAGE_TYPES = [
  { code: 'GOI_THAU_TU_VAN', label: 'Tư vấn' },
  { code: 'GOI_THAU_PHI_TU_VAN', label: 'Phi tư vấn' },
  { code: 'GOI_THAU_TRIEN_KHAI', label: 'Triển khai' },
];

const QUESTIONS = {
  Q1: 'Giá trị dự án nào làm căn cứ phân luồng 100 triệu, chốt lúc nào, áp dụng ra sao cho sách và khi điều chỉnh?',
  Q2: 'Nhánh dưới 100 triệu cần những chứng từ thanh toán nào?',
  Q3: 'Chỉ định thầu dùng thư mời và thương thảo, hay gửi dự thảo và công văn đồng ý, hay kết hợp theo trường hợp nào?',
  Q4: 'Khi nào được duyệt trực tiếp, ai được sửa và thu hồi, trường nào phải trình lại, báo cáo thẩm định nào bắt buộc?',
  Q5: 'Tờ trình KHLCNT là toàn văn hay phần ghép, xử lý các nội dung viết sẵn trong mẫu ra sao?',
  Q6: 'Định dạng phụ lục chấp nhận, ghép vào DOCX hay xuất kèm, cách cấp số và hậu tố văn bản?',
  Q7: 'Nguồn từng loại giá, thanh toán nhiều kỳ, thuế, bản 08A được dùng và điều kiện coi hợp đồng đã ký?',
  Q8: 'Xác nhận bộ mẫu còn thiếu và phân biệt tệp người dùng tải lên với mẫu hệ thống phải sinh.',
} as const;
const pending = (...ids: Array<keyof typeof QUESTIONS>): Record<string, Blocker> =>
  Object.fromEntries(ids.map((id) => [id, { id, question: QUESTIONS[id] }]));

const project = [
  field('tenDuAn', 'Tên dự án', 'text', { source: { kind: 'PROJECT', path: 'tenDuAn' }, aliases: ['TenDuAn'] }),
  field('nguoiSoan', 'Người soạn văn bản', 'text', { source: { kind: 'AUTHOR', path: 'name' }, aliases: ['NguoiSoanVanBan'] }),
];

type DocSpec = Pick<DocumentDef, 'code' | 'title' | 'kind'> & { number?: string; date?: string };
const doc = (code: string, title: string, kind: DocumentDef['kind'], number?: string, date?: string): DocSpec => ({ code, title, kind, number, date });

const review = (key: string, title: string, to: string): StepDef => ({
  key, title, type: 'REVIEW', assignee: { kind: 'PERMISSION', value: 'approval:review' }, returnTo: 'AUTHOR', editableFields: [], next: [{ to }],
});
const approval = (key: string, title: string, to: string, extra: Partial<StepDef> = {}): StepDef => ({
  key, title, type: 'APPROVAL', assignee: { kind: 'PERMISSION', value: 'approval:final' }, rejectTo: 'REVIEW', next: [{ to }], ...extra,
});
const end = (key = 'HOAN_TAT', title = 'Hoàn tất', outcome: 'SUCCESS' | 'FAILED' = 'SUCCESS'): StepDef => ({ key, title, type: 'END', outcome });
const attach = (code: string, label: string, accept = office, extra: Partial<StepAttachment> = {}): StepAttachment => ({ code, label, accept, required: true, ...extra });

function build(input: {
  caseType: string; title: string; description: string; steps: StepDef[]; fields: FieldDef[]; documents?: DocSpec[];
  source: SourceRule; uniqueness?: WorkflowDraft['uniqueness']; exclusiveGroup?: string; exports?: Record<string, string>; onCompleted?: string[]; blockers: Record<string, Blocker>;
}): WorkflowDraft {
  return {
    schemaVersion: 1, caseType: input.caseType, title: input.title, description: input.description,
    exclusiveGroup: input.exclusiveGroup || input.caseType, uniqueness: input.uniqueness || 'PER_SOURCE', source: input.source,
    entry: input.steps[0].key, steps: keyed(input.steps), stepOrder: input.steps.map((step) => step.key), fields: keyed(input.fields),
    documents: Object.fromEntries((input.documents || []).map((item) => [item.code, {
      code: item.code, title: item.title, kind: item.kind, templateVersionId: null, required: true,
      ...(item.number ? { numberField: item.number } : {}), ...(item.date ? { dateField: item.date } : {}),
      bindings: { byName: {}, byOccurrence: {} }, repeats: {}, acknowledged: [],
    }])),
    policy: { denySelfApproval: true, recall: 'AUTHOR', returnAfterReject: true },
    exports: input.exports || {}, onCompleted: input.onCompleted || [], blockers: input.blockers,
  };
}

const packageColumns = [
  field('ten', 'Tên gói thầu', 'text', { required: true, aliases: ['TenGoiThau'] }),
  field('giaDuToan', 'Giá dự toán', 'money', { required: true, min: 0, unit: 'đồng', aliases: ['GiaDuToanGoiThau'] }),
  field('congViec', 'Công việc', 'textarea', { aliases: ['CongViec'] }),
  field('ghiChu', 'Ghi chú', 'textarea', { aliases: ['GhiChu'] }),
];

const estimate = build({
  caseType: 'ESTIMATE', title: 'Phê duyệt dự toán', description: 'Phiếu trình → tờ trình → quyết định → thẩm định → duyệt cuối.',
  source: { kind: 'PROJECT' }, uniqueness: 'NONE',
  fields: [
    ...project,
    field('goiThau', 'Danh sách gói thầu', 'table', { required: true, minRows: 1, columns: keyed(packageColumns) }),
    field('tenCacGoi', 'Tên các gói thầu', 'text', { source: computed('join', ['goiThau.ten'], ', '), aliases: ['TenCacGoiThau'] }),
    field('tongGia', 'Tổng giá dự toán', 'money', { source: computed('sum', ['goiThau.giaDuToan']), aliases: ['TongGiaDuToanGoiThau', 'DuToanBangSo'] }),
    field('tongGiaChu', 'Tổng giá bằng chữ', 'text', { source: computed('moneyWords', ['tongGia']), aliases: ['TongGiaDuToanGoiThauBangChu', 'DuToanBangChu'] }),
    field('thuTruong', 'Thủ trưởng đơn vị', 'text', { aliases: ['ThuTruongDonVi'] }),
    field('ngayPhieu', 'Ngày lập phiếu trình', 'date'),
    field('canCu', 'Căn cứ pháp lý', 'list', { help: 'Mỗi căn cứ một dòng, có thể chọn từ Thư viện văn bản', aliases: ['CanCu', 'TenCacVanBanPhapLyLienQuan'] }),
    field('thuyetMinh', 'Thuyết minh', 'textarea', { aliases: ['ThuyetMinh'] }),
    field('mucTieu', 'Mục tiêu, quy mô', 'textarea', { aliases: ['MucTieuQuyMo'] }),
    field('namThucHien', 'Năm thực hiện', 'integer', { min: 2000, max: 2100, aliases: ['NamThucHien'] }),
    field('nguonVon', 'Nguồn vốn', 'text', { aliases: ['NguonVon'] }),
    field('soToTrinh', 'Số tờ trình', 'text', { aliases: ['SoToTrinh'] }),
    field('ngayToTrinh', 'Ngày tờ trình', 'date'),
    field('soQuyetDinh', 'Số quyết định', 'text', { material: true, aliases: ['SoQuyetDinh'] }),
    field('ngayQuyetDinh', 'Ngày quyết định', 'date', { material: true }),
    field('khaiToan', 'Phụ lục khái toán', 'file', { aliases: ['FileKhaiToanDinhKem'], help: 'Tệp DOCX được ghép nguyên khối vào tờ trình và quyết định' }),
  ],
  documents: [
    doc('DT01', 'Phiếu trình ký dự toán', 'COVER', undefined, 'ngayPhieu'),
    doc('DT02', 'Tờ trình phê duyệt dự toán', 'PROPOSAL', 'soToTrinh', 'ngayToTrinh'),
    doc('DT03', 'Quyết định phê duyệt dự toán', 'DECISION', 'soQuyetDinh', 'ngayQuyetDinh'),
  ],
  steps: [
    { key: 'PHIEU', title: 'Phiếu trình ký', type: 'FORM', fields: [...maybe('tenDuAn', 'nguoiSoan'), ...need('goiThau', 'thuTruong', 'ngayPhieu')], documents: ['DT01'], next: [{ to: 'TO_TRINH' }] },
    { key: 'TO_TRINH', title: 'Tờ trình dự toán', type: 'FORM', fields: [...need('goiThau', 'canCu', 'thuyetMinh', 'mucTieu', 'namThucHien', 'nguonVon', 'soToTrinh', 'ngayToTrinh', 'khaiToan'), ...maybe('tongGia', 'tongGiaChu')], documents: ['DT02'], next: [{ to: 'QUYET_DINH' }] },
    { key: 'QUYET_DINH', title: 'Dự thảo quyết định', type: 'FORM', fields: [...need('soQuyetDinh', 'ngayQuyetDinh')], documents: ['DT03'], next: [{ to: 'THAM_DINH' }] },
    { ...review('THAM_DINH', 'Thẩm định', 'DUYET_CUOI'), editableFields: ['thuyetMinh', 'mucTieu'] },
    approval('DUYET_CUOI', 'Phê duyệt cuối', 'HOAN_TAT'),
    end(),
  ],
  exports: {
    packages: 'goiThau', tongGia: 'tongGia', soToTrinh: 'soToTrinh', ngayToTrinh: 'ngayToTrinh', soQuyetDinh: 'soQuyetDinh', ngayQuyetDinh: 'ngayQuyetDinh',
    canCu: 'canCu', thuyetMinh: 'thuyetMinh', mucTieu: 'mucTieu', namThucHien: 'namThucHien', nguonVon: 'nguonVon', khaiToan: 'khaiToan',
  },
  onCompleted: ['ESTIMATE_APPROVED'], blockers: pending('Q4', 'Q6'),
});

const readonly = (columns: FieldDef[], ...keys: string[]) => columns.map((column) => (keys.includes(column.key) ? { ...column, source: from(column.key) } : column));

const plan = build({
  caseType: 'PLAN', title: 'Phê duyệt kế hoạch lựa chọn nhà thầu', description: 'Mở từ quyết định dự toán đã duyệt; mỗi gói chọn hình thức riêng.',
  source: { kind: 'CASE', from: ['ESTIMATE', 'LEGACY_QD_DUTOAN'] },
  fields: [
    ...project,
    field('goiThau', 'Danh sách gói thầu', 'table', {
      required: true, source: from('packages'), rowsLocked: true,
      columns: keyed([
        ...readonly(packageColumns, 'ten', 'giaDuToan'),
        field('nguonVon', 'Nguồn vốn', 'text', { required: true, aliases: ['NguonVon'] }),
        field('hinhThuc', 'Hình thức lựa chọn', 'select', { required: true, options: METHODS, aliases: ['HinhThucLuaChonNhaThau'] }),
        field('phuongThuc', 'Phương thức lựa chọn', 'text', { required: true, aliases: ['PhuongThucLuaChonNhaThau'] }),
        field('thoiGianToChuc', 'Thời gian tổ chức lựa chọn', 'text', { required: true, aliases: ['ThoiGianToChucLuaChonNhaThau', 'ThoiGian LuaChonNhaThau'] }),
        field('batDauToChuc', 'Thời gian bắt đầu tổ chức', 'text', { required: true, aliases: ['ThoiGianBatDauToChucLuaChonNhaThau', 'ThoiGianBatDauLuaChonNhaThau'] }),
        field('loaiHopDong', 'Loại hợp đồng', 'text', { required: true, aliases: ['LoaiHopDong'] }),
        field('thoiGianThucHien', 'Thời gian thực hiện gói thầu', 'text', { required: true, aliases: ['ThoiGianThucHienGoiThau', 'ThoiGianThucHienHopDong'] }),
        field('tuyChonMuaThem', 'Tùy chọn mua thêm', 'text', { aliases: ['TuyChonMuaThem'] }),
        field('loaiGoi', 'Loại gói để thanh toán', 'select', { options: PACKAGE_TYPES }),
      ]),
    }),
    field('soQDDuToan', 'Số quyết định dự toán nguồn', 'text', { source: from('soQuyetDinh') }),
    field('ngayQDDuToan', 'Ngày quyết định dự toán nguồn', 'date', { source: from('ngayQuyetDinh') }),
    field('canCu', 'Căn cứ pháp lý', 'list', { aliases: ['CanCu'] }),
    field('soLuongGoi', 'Số lượng gói thầu', 'integer', { source: computed('count', ['goiThau']), aliases: ['SoLuongGoiThau'] }),
    field('tenCacGoi', 'Tên các gói thầu', 'text', { source: computed('join', ['goiThau.ten'], ', '), aliases: ['TenCacGoiThau'] }),
    field('tongGia', 'Tổng giá trị các gói thầu', 'money', { source: computed('sum', ['goiThau.giaDuToan']), aliases: ['TongGiaTriCacGoiThau'] }),
    field('tongGiaChu', 'Tổng giá trị bằng chữ', 'text', { source: computed('moneyWords', ['tongGia']), aliases: ['TongGiaTriCacGoiThauBangChu'] }),
    field('thuTruong', 'Thủ trưởng đơn vị', 'text', { aliases: ['ThuTruongDonVi'] }),
    field('ngayPhieu', 'Ngày lập phiếu trình', 'date'),
    field('soToTrinh', 'Số tờ trình', 'text'), field('ngayToTrinh', 'Ngày tờ trình', 'date'),
    field('coBaoCaoThamDinh', 'Có báo cáo thẩm định', 'boolean'),
    field('soQuyetDinh', 'Số quyết định', 'text', { material: true }), field('ngayQuyetDinh', 'Ngày quyết định', 'date', { material: true }),
  ],
  documents: [
    doc('KH01', 'Phiếu trình ký KHLCNT', 'COVER', undefined, 'ngayPhieu'),
    doc('KH02', 'Tờ trình phê duyệt KHLCNT', 'PROPOSAL', 'soToTrinh', 'ngayToTrinh'),
    doc('KH03', 'Quyết định phê duyệt KHLCNT', 'DECISION', 'soQuyetDinh', 'ngayQuyetDinh'),
  ],
  steps: [
    { key: 'NGUON', title: 'Quyết định dự toán nguồn', type: 'REFERENCE', fields: maybe('soQDDuToan', 'ngayQDDuToan'), next: [{ to: 'PHIEU' }] },
    { key: 'PHIEU', title: 'Phiếu trình ký', type: 'FORM', fields: [...maybe('nguoiSoan', 'tenCacGoi'), ...need('thuTruong', 'ngayPhieu')], documents: ['KH01'], next: [{ to: 'TO_TRINH' }] },
    { key: 'TO_TRINH', title: 'Tờ trình KHLCNT', type: 'FORM', fields: [...need('goiThau', 'canCu', 'soToTrinh', 'ngayToTrinh', 'coBaoCaoThamDinh'), ...maybe('tongGia', 'tongGiaChu')], documents: ['KH02'], next: [{ to: 'BAO_CAO' }] },
    { key: 'BAO_CAO', title: 'Báo cáo thẩm định', type: 'ATTACHMENT', when: { op: 'eq', field: 'coBaoCaoThamDinh', value: true }, skipReason: 'Người lập xác định không áp dụng báo cáo thẩm định', attachments: [attach('KH_BCTD', 'Báo cáo thẩm định KHLCNT', ['pdf', 'docx'])], next: [{ to: 'QUYET_DINH' }] },
    { key: 'QUYET_DINH', title: 'Dự thảo quyết định', type: 'FORM', fields: need('soQuyetDinh', 'ngayQuyetDinh'), documents: ['KH03'], next: [{ to: 'THAM_DINH' }] },
    review('THAM_DINH', 'Thẩm định', 'DUYET_CUOI'), approval('DUYET_CUOI', 'Phê duyệt cuối', 'HOAN_TAT'), end(),
  ],
  exports: { packages: 'goiThau', tongGia: 'tongGia', soToTrinh: 'soToTrinh', ngayToTrinh: 'ngayToTrinh', soQuyetDinh: 'soQuyetDinh', ngayQuyetDinh: 'ngayQuyetDinh', canCu: 'canCu' },
  onCompleted: ['PLAN_APPROVED'], blockers: pending('Q4', 'Q5'),
});

// ── Lựa chọn nhà thầu: một hồ sơ cho một gói, ba hình thức cùng nhóm loại trừ ──
const packageFields = [
  ...project,
  field('tenGoi', 'Tên gói thầu', 'text', { source: from('row.ten'), aliases: ['TenGoiThau'] }),
  field('giaDuToan', 'Giá dự toán gói thầu', 'money', { source: from('row.giaDuToan'), aliases: ['GiaDuToanGoiThau', 'GiaTriDuToanDuocDuyet'] }),
  field('hinhThuc', 'Hình thức lựa chọn', 'select', { source: from('row.hinhThuc'), options: METHODS, aliases: ['HinhThucLuaChonNhaThau'] }),
  field('nguonVonGoi', 'Nguồn vốn', 'text', { source: from('row.nguonVon'), aliases: ['NguonVon'] }),
  field('loaiHopDong', 'Loại hợp đồng', 'text', { source: from('row.loaiHopDong'), aliases: ['LoaiHopDong'] }),
  field('soQDKhlcnt', 'Số quyết định KHLCNT nguồn', 'text', { source: from('soQuyetDinh') }),
  field('loaiGoi', 'Loại gói thầu', 'select', { options: PACKAGE_TYPES, help: 'Quyết định bộ hồ sơ thanh toán, không suy từ tên gói' }),
];
const supplier = [
  field('tenNhaThau', 'Tên nhà thầu', 'text', { material: true, aliases: ['NhaThau', 'TenNhaThau'] }),
  field('mstNhaThau', 'Mã số thuế nhà thầu', 'text', { material: true, sensitive: true, pattern: '[0-9-]{10,14}', aliases: ['MaSoThueNhaThau', 'MSTNhaThau'] }),
  field('diaChiNhaThau', 'Địa chỉ nhà thầu', 'text', { aliases: ['DiaChiNhaThau'] }),
  field('daiDienNhaThau', 'Người đại diện nhà thầu', 'text', { aliases: ['DaiDienNhaThau'] }),
  field('chucVuNhaThau', 'Chức vụ người đại diện', 'text', { aliases: ['ChucVuDaiDienNhaThau', 'ChucVuNhaThau'] }),
  field('dienThoaiNhaThau', 'Điện thoại nhà thầu', 'text', { sensitive: true, aliases: ['SoDienThoaiNhaThau'] }),
  field('taiKhoanNhaThau', 'Tài khoản nhà thầu', 'text', { sensitive: true, aliases: ['SoTaiKhoanNhaThau', 'TaiKhoanNhaThau', 'ThongTinTaiKhoanNhaThau'] }),
];
const award = [
  field('giaDuThau', 'Giá dự thầu', 'money', { material: true, min: 0, aliases: ['GiaDuThau'] }),
  field('giaTrungThau', 'Giá trúng thầu', 'money', { material: true, min: 0, aliases: ['GiaTrungThau'] }),
  field('soTTKetQua', 'Số tờ trình kết quả', 'text'), field('ngayTTKetQua', 'Ngày tờ trình kết quả', 'date'),
  field('soQDKetQua', 'Số quyết định kết quả', 'text', { material: true }), field('ngayQDKetQua', 'Ngày quyết định kết quả', 'date', { material: true }),
];
const contract = [
  field('soHopDong', 'Số hợp đồng', 'text', { aliases: ['MaSoHD', 'MaSoHopDong', 'SoHopDong'] }),
  field('giaHopDong', 'Giá hợp đồng', 'money', { min: 0, aliases: ['GiaTriHopDongBangSo', 'GiaHDBangSo', 'TongGiaTriHopDongBangSo'] }),
  field('giaHopDongChu', 'Giá hợp đồng bằng chữ', 'text', { source: computed('moneyWords', ['giaHopDong']), aliases: ['GiaTriHopDongBangChu', 'GiaHDBangChu', 'TongGiaTriHopDongBangChu'] }),
  field('ngayKyHopDong', 'Ngày ký hợp đồng', 'date', { aliases: ['ThoiGianKyHĐ', 'ThoiGianKyHD', 'NgayBanHanhHopdong'] }),
  field('daKyHopDong', 'Hai bên đã ký hợp đồng', 'boolean', { mustBeTrue: true }),
];
const contractStep = (code: string): StepDef[] => [
  { key: 'HOP_DONG', title: 'Soạn hợp đồng', type: 'FORM', fields: [...need('soHopDong', 'giaHopDong', 'ngayKyHopDong', 'loaiGoi'), ...maybe('giaHopDongChu')], documents: [code], next: [{ to: 'KY_HOP_DONG' }] },
  { key: 'KY_HOP_DONG', title: 'Hợp đồng đã ký', type: 'ATTACHMENT', fields: need('daKyHopDong'), attachments: [attach(`${code}_DA_KY`, 'Bản hợp đồng đã ký', pdf)], next: [{ to: 'HOAN_TAT' }] },
  end(),
];
const contractExports = {
  tenGoi: 'tenGoi', loaiGoi: 'loaiGoi', tenNhaThau: 'tenNhaThau', mstNhaThau: 'mstNhaThau', diaChiNhaThau: 'diaChiNhaThau', daiDienNhaThau: 'daiDienNhaThau', chucVuNhaThau: 'chucVuNhaThau',
  dienThoaiNhaThau: 'dienThoaiNhaThau', taiKhoanNhaThau: 'taiKhoanNhaThau', giaHopDong: 'giaHopDong', soHopDong: 'soHopDong', ngayKyHopDong: 'ngayKyHopDong', daKyHopDong: 'daKyHopDong',
};
const planRow = (method: string): SourceRule => ({ kind: 'CASE', from: ['PLAN', 'LEGACY_QD_KHLCNT'], perRow: 'packages', when: { op: 'eq', field: 'source.row.hinhThuc', value: method } });
const supplierKeys = supplier.map((item) => item.key);

const directDraft = build({
  caseType: 'LCNT_CDT', title: 'Chỉ định thầu theo sơ đồ (dự thảo, công văn đồng ý)', description: 'Phương án 1 của Q3: soạn dự thảo → ghi nhận đã gửi → công văn đồng ý → kết quả → hợp đồng.',
  source: planRow('CHI_DINH_THAU'), exclusiveGroup: 'LCNT', exports: contractExports, blockers: pending('Q3', 'Q7'),
  fields: [...packageFields, ...supplier, ...award, ...contract, field('ngayGuiDuThao', 'Thời điểm đã gửi dự thảo', 'datetime')],
  documents: [doc('CDT_TT', 'Tờ trình phê duyệt KQLCNT', 'PROPOSAL', 'soTTKetQua', 'ngayTTKetQua'), doc('CDT_QD', 'Quyết định phê duyệt KQLCNT', 'DECISION', 'soQDKetQua', 'ngayQDKetQua'), doc('CDT_HD', 'Hợp đồng', 'CONTRACT', 'soHopDong', 'ngayKyHopDong')],
  steps: [
    { key: 'DU_THAO', title: 'Dự thảo hợp đồng', type: 'ATTACHMENT', fields: [...maybe('tenGoi', 'giaDuToan'), ...need(...supplierKeys)], attachments: [attach('CDT_DU_THAO', 'Dự thảo hợp đồng', ['docx', 'pdf'])], next: [{ to: 'DA_GUI' }] },
    { key: 'DA_GUI', title: 'Xác nhận đã gửi dự thảo', type: 'CONFIRM', help: 'Chỉ ghi nhận việc đã gửi. Hệ thống không tự gửi ra ngoài.', fields: need('ngayGuiDuThao'), next: [{ to: 'DONG_Y' }] },
    { key: 'DONG_Y', title: 'Công văn đồng ý', type: 'ATTACHMENT', attachments: [attach('CDT_DONG_Y', 'Công văn đồng ý dự thảo của nhà thầu', pdf)], next: [{ to: 'TO_TRINH' }] },
    { key: 'TO_TRINH', title: 'Tờ trình kết quả', type: 'FORM', fields: need('giaDuThau', 'giaTrungThau', 'soTTKetQua', 'ngayTTKetQua'), documents: ['CDT_TT'], next: [{ to: 'QUYET_DINH' }] },
    { key: 'QUYET_DINH', title: 'Quyết định kết quả', type: 'FORM', fields: need('soQDKetQua', 'ngayQDKetQua'), documents: ['CDT_QD'], next: [{ to: 'THAM_DINH' }] },
    review('THAM_DINH', 'Thẩm định kết quả', 'DUYET_CUOI'), approval('DUYET_CUOI', 'Phê duyệt kết quả', 'HOP_DONG'), ...contractStep('CDT_HD'),
  ],
});

const directNegotiation = build({
  caseType: 'LCNT_CDT', title: 'Chỉ định thầu theo bộ Word (thư mời, thương thảo)', description: 'Phương án 2 của Q3: thư mời → biên bản → kết quả → hợp đồng. Ngày biên bản là nguồn bắt buộc của tờ trình.',
  source: planRow('CHI_DINH_THAU'), exclusiveGroup: 'LCNT', exports: contractExports, blockers: pending('Q3', 'Q7'),
  fields: [
    ...packageFields, ...supplier, ...award, ...contract,
    field('ngayThuMoi', 'Ngày thư mời', 'date'), field('henThuongThao', 'Thời gian thương thảo', 'datetime', { aliases: ['ThoiGianThuongThao'] }),
    field('ngayBienBan', 'Ngày biên bản thương thảo', 'date', { aliases: ['NgayBanHanhBienBanThuongThao'] }),
  ],
  documents: [
    doc('CDT_MOI', 'Thư mời hoàn thiện hợp đồng', 'RECORD', undefined, 'ngayThuMoi'), doc('CDT_BB', 'Biên bản hoàn thiện hợp đồng', 'RECORD', undefined, 'ngayBienBan'),
    doc('CDT_TT', 'Tờ trình phê duyệt KQLCNT', 'PROPOSAL', 'soTTKetQua', 'ngayTTKetQua'), doc('CDT_QD', 'Quyết định phê duyệt KQLCNT', 'DECISION', 'soQDKetQua', 'ngayQDKetQua'), doc('CDT_HD', 'Hợp đồng', 'CONTRACT', 'soHopDong', 'ngayKyHopDong'),
  ],
  steps: [
    { key: 'THU_MOI', title: 'Thư mời', type: 'FORM', fields: [...maybe('tenGoi', 'giaDuToan'), ...need(...supplierKeys, 'ngayThuMoi', 'henThuongThao')], documents: ['CDT_MOI'], next: [{ to: 'BIEN_BAN' }] },
    { key: 'BIEN_BAN', title: 'Biên bản thương thảo', type: 'FORM', fields: need('ngayBienBan', 'giaDuThau'), documents: ['CDT_BB'], next: [{ to: 'TO_TRINH' }] },
    { key: 'TO_TRINH', title: 'Tờ trình kết quả', type: 'FORM', fields: [...maybe('ngayBienBan'), ...need('giaTrungThau', 'soTTKetQua', 'ngayTTKetQua')], documents: ['CDT_TT'], next: [{ to: 'QUYET_DINH' }] },
    { key: 'QUYET_DINH', title: 'Quyết định kết quả', type: 'FORM', fields: need('soQDKetQua', 'ngayQDKetQua'), documents: ['CDT_QD'], next: [{ to: 'THAM_DINH' }] },
    review('THAM_DINH', 'Thẩm định kết quả', 'DUYET_CUOI'), approval('DUYET_CUOI', 'Phê duyệt kết quả', 'HOP_DONG'), ...contractStep('CDT_HD'),
  ],
});

/** CHCT và ĐTRR dùng chung 13 thành phần; khác nhau ở báo cáo thẩm định C04 và C10. */
function competitive(prefix: 'CHCT' | 'DTRR', method: string, title: string): WorkflowDraft {
  const open = prefix === 'DTRR';
  const report = (key: string, code: string, label: string, flag: string, to: string): StepDef => ({
    key, title: label, type: 'ATTACHMENT', when: { op: 'eq', field: flag, value: true }, skipReason: 'Không áp dụng, lý do đã ghi trong hồ sơ', attachments: [attach(code, label, ['pdf', 'docx'])], next: [{ to }],
  });
  const flag = (key: string, label: string) => (open
    ? [field(key, label, 'boolean'), field(`${key}LyDo`, `Lý do không áp dụng (${label.toLocaleLowerCase('vi')})`, 'textarea')]
    : []);
  const flagFields = (key: string) => (open ? [...need(key), { key: `${key}LyDo`, requiredWhen: { op: 'eq', field: key, value: false } as Condition, visibleWhen: { op: 'eq', field: key, value: false } as Condition }] : []);
  const draft = build({
    caseType: `LCNT_${prefix}`, title, description: open ? 'Có C04 và C10 khi áp dụng; bỏ qua phải ghi lý do.' : 'Bỏ C04 và C10 theo chú thích sơ đồ.',
    source: planRow(method), exclusiveGroup: 'LCNT', exports: contractExports, blockers: pending('Q4', 'Q8'),
    fields: [
      ...packageFields, ...supplier, ...award, ...contract,
      field('soHDTuVan', 'Số hợp đồng tư vấn đấu thầu', 'text'), field('ngayHDTuVan', 'Ngày hợp đồng tư vấn đấu thầu', 'date'),
      field('soTTHsmt', 'Số tờ trình HSMT', 'text'), field('ngayTTHsmt', 'Ngày tờ trình HSMT', 'date'), field('soQDHsmt', 'Số quyết định HSMT', 'text', { material: true }), field('ngayQDHsmt', 'Ngày quyết định HSMT', 'date', { material: true }),
      ...flag('thamDinhHsmt', 'Áp dụng báo cáo thẩm định HSMT'), ...flag('thamDinhKetQua', 'Áp dụng báo cáo thẩm định kết quả'),
      field('maTbmt', 'Mã TBMT', 'text', { aliases: ['SoTBMT'] }), field('dongThau', 'Thời điểm đóng thầu', 'datetime', { aliases: ['ThoiDiemDongThau'] }), field('moThau', 'Thời điểm mở thầu', 'datetime', { aliases: ['ThoiDiemMoThau'] }),
      field('coBienBanMoThau', 'Có biên bản mở thầu', 'boolean'),
      field('ketQua', 'Kết quả lựa chọn', 'select', { material: true, options: [{ code: 'TRUNG', label: 'Có nhà thầu trúng' }, { code: 'HUY', label: 'Hủy hoặc không có nhà thầu đạt' }] }),
      field('lyDoHuy', 'Lý do hủy hoặc không chọn được nhà thầu', 'textarea'),
    ],
    documents: [
      doc(`${prefix}_TTHSMT`, 'Tờ trình phê duyệt HSMT', 'PROPOSAL', 'soTTHsmt', 'ngayTTHsmt'), doc(`${prefix}_QDHSMT`, 'Quyết định phê duyệt HSMT', 'DECISION', 'soQDHsmt', 'ngayQDHsmt'),
      doc(`${prefix}_TTKQ`, 'Tờ trình phê duyệt KQLCNT', 'PROPOSAL', 'soTTKetQua', 'ngayTTKetQua'), doc(`${prefix}_QDKQ`, 'Quyết định lựa chọn nhà thầu', 'DECISION', 'soQDKetQua', 'ngayQDKetQua'), doc(`${prefix}_HD`, 'Hợp đồng', 'CONTRACT', 'soHopDong', 'ngayKyHopDong'),
    ],
    steps: [
      { key: 'C01', title: 'Tổ chuyên gia và tổ thẩm định', type: 'ATTACHMENT', fields: maybe('tenGoi', 'giaDuToan'), attachments: [attach('C01_CHUYEN_GIA', 'Thông tin tổ chuyên gia'), attach('C01_THAM_DINH', 'Thông tin tổ thẩm định')], next: [{ to: 'C02' }] },
      { key: 'C02', title: 'Sản phẩm hồ sơ mời thầu', type: 'ATTACHMENT', attachments: [attach('C02_HSMT', 'Hồ sơ mời thầu', office, { multiple: true })], next: [{ to: 'C03' }] },
      { key: 'C03', title: 'Tờ trình phê duyệt HSMT', type: 'FORM', fields: [...need('soTTHsmt', 'ngayTTHsmt'), ...flagFields('thamDinhHsmt')], documents: [`${prefix}_TTHSMT`], next: [{ to: open ? 'C04' : 'C05' }] },
      ...(open ? [report('C04', 'C04_BCTD', 'Báo cáo thẩm định HSMT', 'thamDinhHsmt', 'C05')] : []),
      { key: 'C05', title: 'Quyết định phê duyệt HSMT', type: 'FORM', fields: need('soQDHsmt', 'ngayQDHsmt'), documents: [`${prefix}_QDHSMT`], next: [{ to: 'TD_HSMT' }] },
      review('TD_HSMT', 'Thẩm định HSMT', 'DUYET_HSMT'), approval('DUYET_HSMT', 'Phê duyệt HSMT', 'C06'),
      { key: 'C06', title: 'Đăng tải HSMT', type: 'ATTACHMENT', help: 'Nộp bằng chứng đã đăng. Hệ thống không tự đăng lên mạng đấu thầu.', fields: need('maTbmt', 'dongThau', 'moThau', 'coBienBanMoThau'), attachments: [attach('C06_DANG_TAI', 'Bằng chứng đăng tải HSMT', pdf), attach('C06_MO_THAU', 'Biên bản mở thầu', pdf, { required: false, requiredWhen: { op: 'eq', field: 'coBienBanMoThau', value: true } })], next: [{ to: 'C07' }] },
      { key: 'C07', title: 'Báo cáo đánh giá HSDT', type: 'ATTACHMENT', attachments: [attach('C07_DANH_GIA', 'Báo cáo đánh giá HSDT')], next: [{ to: 'C08' }] },
      { key: 'C08', title: 'Biên bản đối chiếu và kết quả', type: 'ATTACHMENT', fields: need('ketQua'), attachments: [attach('C08_DOI_CHIEU', 'Biên bản đối chiếu tài liệu')], next: [{ to: 'KET_QUA' }] },
      { key: 'KET_QUA', title: 'Kết quả lựa chọn', type: 'BRANCH', next: [{ to: 'C09', when: { op: 'eq', field: 'ketQua', value: 'TRUNG' } }, { to: 'LY_DO_HUY', when: { op: 'eq', field: 'ketQua', value: 'HUY' } }] },
      { key: 'LY_DO_HUY', title: 'Ghi lý do hủy', type: 'FORM', fields: need('lyDoHuy'), next: [{ to: 'DUYET_HUY' }] },
      approval('DUYET_HUY', 'Phê duyệt việc hủy', 'KHONG_CHON', { rejectTo: 'AUTHOR', returnTo: 'LY_DO_HUY' }), end('KHONG_CHON', 'Kết thúc, không chọn được nhà thầu', 'FAILED'),
      { key: 'C09', title: 'Tờ trình kết quả', type: 'FORM', fields: [...need(...supplierKeys, 'giaDuThau', 'giaTrungThau', 'soTTKetQua', 'ngayTTKetQua'), ...flagFields('thamDinhKetQua')], documents: [`${prefix}_TTKQ`], next: [{ to: open ? 'C10' : 'C11' }] },
      ...(open ? [report('C10', 'C10_BCTD', 'Báo cáo thẩm định kết quả', 'thamDinhKetQua', 'C11')] : []),
      { key: 'C11', title: 'Quyết định lựa chọn nhà thầu', type: 'FORM', fields: need('soQDKetQua', 'ngayQDKetQua'), documents: [`${prefix}_QDKQ`], next: [{ to: 'TD_KET_QUA' }] },
      review('TD_KET_QUA', 'Thẩm định kết quả', 'DUYET_KET_QUA'), approval('DUYET_KET_QUA', 'Phê duyệt kết quả', 'C12'),
      { key: 'C12', title: 'Công khai kết quả', type: 'ATTACHMENT', attachments: [attach('C12_CONG_KHAI', 'Bằng chứng công khai kết quả', pdf)], next: [{ to: 'HOP_DONG' }] },
      ...contractStep(`${prefix}_HD`),
    ],
  });
  // Tờ trình HSMT căn cứ hợp đồng thuê tư vấn đấu thầu, không phải hợp đồng sẽ ký với nhà thầu trúng.
  draft.documents[`${prefix}_TTHSMT`].bindings.byName = { MaSoHD: { field: 'soHDTuVan' }, 'ThoiGianKyHĐ': { field: 'ngayHDTuVan', format: 'viShortDate' } };
  return draft;
}

// ── Thanh toán theo hợp đồng và đợt ──
const paymentFields = [
  ...project,
  ...([['tenGoi', 'Tên gói thầu', 'text', ['TenGoiThau']], ['tenNhaThau', 'Tên nhà thầu', 'text', ['NhaThau']], ['mstNhaThau', 'Mã số thuế nhà thầu', 'text', ['MaSoThueNhaThau']], ['diaChiNhaThau', 'Địa chỉ nhà thầu', 'text', ['DiaChiNhaThau']],
    ['daiDienNhaThau', 'Người đại diện nhà thầu', 'text', ['DaiDienNhaThau']], ['chucVuNhaThau', 'Chức vụ người đại diện', 'text', ['ChucVuDaiDienNhaThau']], ['dienThoaiNhaThau', 'Điện thoại nhà thầu', 'text', ['SoDienThoaiNhaThau', 'DienThoaiNhaThau']],
    ['taiKhoanNhaThau', 'Tài khoản nhà thầu', 'text', ['ThongTinTaiKhoanNhaThau']], ['soHopDong', 'Số hợp đồng', 'text', ['MaSoHopDong', 'MaSoHD']], ['ngayKyHopDong', 'Ngày ký hợp đồng', 'date', ['ThoiGianKyHopDong', 'ThoiGianKyHD']],
    ['giaHopDong', 'Giá hợp đồng', 'money', ['GiaHDBangSo']]] as Array<[string, string, FieldType, string[]]>)
    .map(([key, label, type, aliases]) => field(key, label, type, { source: from(key), aliases, ...(['mstNhaThau', 'dienThoaiNhaThau', 'taiKhoanNhaThau'].includes(key) ? { sensitive: true } : {}) })),
  field('giaHopDongChu', 'Giá hợp đồng bằng chữ', 'text', { source: computed('moneyWords', ['giaHopDong']), aliases: ['GiaHDBangChu'] }),
  field('dot', 'Đợt thanh toán', 'integer', { source: from('cycle') }),
  field('giaTriTruocThue', 'Giá trị kỳ này trước thuế', 'money', { material: true, min: 0 }),
  field('thueSuat', 'Thuế suất (%)', 'decimal', { material: true, min: 0, max: 100, help: 'Nhập theo hồ sơ, hệ thống không mặc định thuế suất' }),
  field('tienThue', 'Tiền thuế kỳ này', 'money', { source: computed('percent', ['giaTriTruocThue', 'thueSuat']) }),
  field('giaTriKyNay', 'Đề nghị thanh toán kỳ này', 'money', { source: computed('add', ['giaTriTruocThue', 'tienThue']), aliases: ['SoDeNghiThanhToanKyNay'] }),
  field('luyKeTruoc', 'Lũy kế đã thanh toán đến kỳ trước', 'money', { material: true, min: 0 }),
  field('luyKe', 'Lũy kế đến hết kỳ này', 'money', { source: computed('add', ['luyKeTruoc', 'giaTriKyNay']) }),
  field('conPhaiTra', 'Còn phải thanh toán', 'money', { source: computed('subtract', ['giaHopDong', 'luyKe']) }),
  field('so08a', 'Số bảng 08A', 'text'), field('ngay08a', 'Ngày bảng 08A', 'date'), field('ngayThanhLy', 'Ngày thanh lý', 'date'),
];
const settlement = (prefix: string): StepDef[] => [
  { key: 'BANG_08A', title: 'Bảng xác định giá trị (08A)', type: 'FORM', fields: [...maybe('giaHopDong', 'tienThue', 'giaTriKyNay', 'luyKe', 'conPhaiTra'), ...need('giaTriTruocThue', 'thueSuat', 'luyKeTruoc', 'so08a', 'ngay08a')], documents: [`${prefix}_08A`], next: [{ to: 'THANH_LY' }] },
  { key: 'THANH_LY', title: 'Thanh lý hợp đồng', type: 'FORM', fields: need('ngayThanhLy'), documents: [`${prefix}_TL`], next: [{ to: 'HOAN_TAT' }] }, end(),
];
const payment = (prefix: string, packageType: string, title: string, records: Array<[string, string]>, steps: StepDef[], extra: FieldDef[] = []) => build({
  caseType: `PAYMENT_${prefix}`, title, description: 'Mở theo hợp đồng đã ký và số đợt.', uniqueness: 'PER_CYCLE', exclusiveGroup: 'PAYMENT',
  source: { kind: 'CASE', from: ['LCNT_CDT', 'LCNT_CHCT', 'LCNT_DTRR', 'LEGACY_CONTRACT'], when: { op: 'all', args: [{ op: 'eq', field: 'source.daKyHopDong', value: true }, { op: 'eq', field: 'source.loaiGoi', value: packageType }] } },
  fields: [...paymentFields, ...records.map(([code, label]) => field(`ngay_${code}`, `Ngày ${label.toLocaleLowerCase('vi')}`, 'date')), ...extra],
  documents: [...records.map(([code, label]) => doc(code, label, 'RECORD', undefined, `ngay_${code}`)), doc(`${prefix}_08A`, 'Mẫu 08A', 'RECORD', 'so08a', 'ngay08a'), doc(`${prefix}_TL`, 'Biên bản thanh lý hợp đồng', 'RECORD', undefined, 'ngayThanhLy')],
  steps: [...steps, ...settlement(prefix)], exports: { soHopDong: 'soHopDong', luyKe: 'luyKe', conPhaiTra: 'conPhaiTra' }, blockers: pending('Q7'),
});
const recordStep = (code: string, title: string, to: string, extra: Partial<StepDef> = {}): StepDef => ({ key: code, title, type: 'FORM', fields: need(`ngay_${code}`), documents: [code], next: [{ to }], ...extra });

const paymentConsulting = payment('TV', 'GOI_THAU_TU_VAN', 'Thanh toán gói tư vấn', [['TV01', 'Biên bản bàn giao sản phẩm tư vấn'], ['TV02', 'Biên bản nghiệm thu sản phẩm tư vấn']],
  [recordStep('TV01', 'Bàn giao sản phẩm', 'TV02'), recordStep('TV02', 'Nghiệm thu sản phẩm', 'BANG_08A')]);
const paymentService = payment('PTV', 'GOI_THAU_PHI_TU_VAN', 'Thanh toán gói phi tư vấn', [['PTV01', 'Biên bản bàn giao dịch vụ'], ['PTV02', 'Biên bản nghiệm thu dịch vụ']],
  [recordStep('PTV01', 'Bàn giao dịch vụ', 'PTV02'), recordStep('PTV02', 'Nghiệm thu dịch vụ', 'PTV03'), { key: 'PTV03', title: 'Vận hành thử', type: 'ATTACHMENT', attachments: [attach('PTV03_TEP', 'Biên bản vận hành thử')], next: [{ to: 'BANG_08A' }] }]);
const deployRecords: Array<[string, string]> = [
  ['TK02', 'Biên bản kiểm tra điều kiện triển khai'], ['TK03', 'Biên bản kiểm tra năng lực triển khai'], ['TK04', 'Biên bản kiểm tra vật tư'], ['TK05', 'Biên bản nghiệm thu cài đặt'],
  ['TK06', 'Biên bản vận hành thử'], ['TK07', 'Biên bản nghiệm thu đào tạo'], ['TK08', 'Biên bản nghiệm thu tổng thể'],
];
const paymentDeploy = payment('TK', 'GOI_THAU_TRIEN_KHAI', 'Thanh toán gói triển khai', deployRecords, [
  { key: 'TK01', title: 'Bảng tiến độ cung cấp', type: 'ATTACHMENT', fields: need('coDaoTao'), attachments: [attach('TK01_TIEN_DO', 'Bảng tiến độ cung cấp')], next: [{ to: 'TK02' }] },
  ...deployRecords.map(([code, label], index) => recordStep(code, label.replace('Biên bản ', '').replace(/^./, (first) => first.toLocaleUpperCase('vi')), deployRecords[index + 1]?.[0] || 'NHAT_KY',
    code === 'TK07' ? { when: { op: 'eq', field: 'coDaoTao', value: true }, skipReason: 'Gói thầu không có đào tạo' } : {})),
  { key: 'NHAT_KY', title: 'Tập hợp nhật ký', type: 'ATTACHMENT', help: 'Nhật ký được nộp dần từ khi bắt đầu thực hiện.', attachments: [attach('TK09_CONG_TAC', 'Nhật ký công tác triển khai', office, { multiple: true, earlyAccess: true }), attach('TK10_GIAM_SAT', 'Nhật ký giám sát triển khai', office, { multiple: true, earlyAccess: true })], next: [{ to: 'BANG_08A' }] },
], [field('coDaoTao', 'Gói thầu có đào tạo', 'boolean')]);

const book = build({
  caseType: 'BOOK', title: 'Đặt sách', description: 'Giấy đề nghị in → phiếu chỉ định cơ sở in → quyết định đặt sách.', source: { kind: 'PROJECT' }, blockers: pending('Q8'),
  fields: [
    ...project, field('tenSach', 'Tên sách', 'text', { aliases: ['TenSach'] }), field('tacGia', 'Tác giả', 'text', { aliases: ['TacGia'] }), field('khoSach', 'Khổ sách', 'text', { aliases: ['KhoSach', 'khuonKho'] }),
    field('soTrang', 'Số trang', 'integer', { min: 1, aliases: ['SoTrang', 'SoTrangCuaXuatBanPhamIn'] }), field('soLuongIn', 'Số lượng in', 'integer', { min: 1, aliases: ['SoLuongIn', 'SLDeNghiIn'] }), field('coSoIn', 'Cơ sở in', 'text', { aliases: ['CoSoIn'] }),
    field('ngayGdn', 'Ngày giấy đề nghị in', 'date'), field('soPcdi', 'Số phiếu chỉ định', 'text'), field('ngayPcdi', 'Ngày phiếu chỉ định', 'date'), field('soQuyetDinh', 'Số quyết định', 'text', { material: true }), field('ngayQuyetDinh', 'Ngày quyết định', 'date', { material: true }),
  ],
  documents: [doc('GDN', 'Giấy đề nghị in', 'PROPOSAL', undefined, 'ngayGdn'), doc('PCDI', 'Phiếu chỉ định cơ sở in', 'RECORD', 'soPcdi', 'ngayPcdi'), doc('QDDS', 'Quyết định đặt sách', 'DECISION', 'soQuyetDinh', 'ngayQuyetDinh')],
  steps: [
    { key: 'GDN', title: 'Giấy đề nghị in', type: 'FORM', fields: need('tenSach', 'tacGia', 'khoSach', 'soTrang', 'soLuongIn', 'ngayGdn'), documents: ['GDN'], next: [{ to: 'PCDI' }] },
    { key: 'PCDI', title: 'Phiếu chỉ định cơ sở in', type: 'FORM', fields: need('coSoIn', 'soPcdi', 'ngayPcdi'), documents: ['PCDI'], next: [{ to: 'QUYET_DINH' }] },
    { key: 'QUYET_DINH', title: 'Quyết định đặt sách', type: 'FORM', fields: need('soQuyetDinh', 'ngayQuyetDinh'), documents: ['QDDS'], next: [{ to: 'THAM_DINH' }] },
    review('THAM_DINH', 'Thẩm định', 'DUYET_CUOI'), approval('DUYET_CUOI', 'Phê duyệt cuối', 'HOAN_TAT'), end(),
  ],
  exports: { tenSach: 'tenSach', soLuongIn: 'soLuongIn', soQuyetDinh: 'soQuyetDinh', ngayQuyetDinh: 'ngayQuyetDinh' }, onCompleted: [],
});

const routing = build({
  caseType: 'ROUTING', title: 'Phân luồng theo giá trị dự án', description: 'Dưới 100 triệu đi nhánh rút gọn, từ 100 triệu đi luồng đầy đủ. Chỉ mô phỏng cho tới khi chốt Q1 và Q2.',
  source: { kind: 'PROJECT' }, blockers: pending('Q1', 'Q2'),
  fields: [...project, field('giaTriDuAn', 'Giá trị toàn dự án dùng để phân luồng', 'money', { min: 0, material: true, help: 'Giá trị đã xác nhận của cả dự án, không lấy từng gói hay giá trúng' })],
  steps: [
    { key: 'GIA_TRI', title: 'Xác nhận giá trị dự án', type: 'FORM', fields: [...maybe('tenDuAn'), ...need('giaTriDuAn')], next: [{ to: 'PHAN_LUONG' }] },
    { key: 'PHAN_LUONG', title: 'Phân luồng 100 triệu', type: 'BRANCH', next: [{ to: 'RG_TO_TRINH', when: { op: 'lt', field: 'giaTriDuAn', value: 100_000_000 } }, { to: 'DAY_DU', when: { op: 'gte', field: 'giaTriDuAn', value: 100_000_000 } }] },
    { key: 'RG_TO_TRINH', title: 'Tờ trình rút gọn', type: 'ATTACHMENT', attachments: [attach('RG_TT', 'Tờ trình')], next: [{ to: 'RG_QUYET_DINH' }] },
    { key: 'RG_QUYET_DINH', title: 'Quyết định rút gọn', type: 'ATTACHMENT', attachments: [attach('RG_QD', 'Quyết định')], next: [{ to: 'RG_DUYET' }] },
    approval('RG_DUYET', 'Phê duyệt quyết định rút gọn', 'RG_HOP_DONG', { rejectTo: 'AUTHOR', returnTo: 'RG_TO_TRINH' }),
    { key: 'RG_HOP_DONG', title: 'Hợp đồng rút gọn', type: 'ATTACHMENT', attachments: [attach('RG_HD', 'Hợp đồng đã ký', pdf)], next: [{ to: 'RG_THANH_TOAN' }] },
    { key: 'RG_THANH_TOAN', title: 'Hồ sơ thanh toán rút gọn', type: 'ATTACHMENT', help: 'Danh mục bắt buộc chờ quyết định Q2.', attachments: [attach('RG_TTOAN', 'Hồ sơ thanh toán', office, { multiple: true })], next: [{ to: 'HOAN_TAT' }] },
    end('HOAN_TAT', 'Hoàn tất nhánh rút gọn'), end('DAY_DU', 'Chuyển sang luồng đầy đủ'),
  ],
  exports: { giaTriDuAn: 'giaTriDuAn' },
});

/** Mốc phân luồng: đúng 100 triệu thuộc luồng "Gói thầu trên 100 triệu". */
const UNDER_LIMIT = 99_999_999;
const LIMIT_HELP = 'Phải dưới 100 triệu đồng. Từ 100 triệu trở lên, hãy tạo dự án loại "Gói thầu trên 100 triệu"';
const PUBLISHER = 'Nhà xuất bản Chính trị quốc gia Sự thật';
const inGroup = (group: string, items: FieldDef[]): FieldDef[] => items.map((item) => ({ ...item, group }));

const short = build({
  caseType: 'SHORT', title: 'Gói thầu dưới 100 triệu', description: 'Tờ trình → quyết định → phê duyệt → hợp đồng → thanh toán.',
  source: { kind: 'PROJECT' }, uniqueness: 'NONE', blockers: {},
  fields: [
    ...inGroup('Gói thầu', [
      project[0],
      field('tenGoi', 'Tên gói thầu', 'text', { aliases: ['TenGoiThau'] }),
      field('noiDung', 'Nội dung công việc hoặc hàng hóa', 'textarea', { aliases: ['NoiDungCongViec'] }),
      field('giaGoi', 'Giá gói thầu', 'money', { min: 1, max: UNDER_LIMIT, unit: 'đồng', material: true, help: LIMIT_HELP, aliases: ['GiaTriGoiThau'] }),
      field('giaGoiChu', 'Giá gói thầu bằng chữ', 'text', { source: computed('moneyWords', ['giaGoi']), aliases: ['GiaTriGoiThauBangChu'] }),
      field('nguonVon', 'Nguồn vốn', 'text', { aliases: ['NguonVon'] }),
      field('thoiGianThucHien', 'Thời gian thực hiện', 'text', { help: 'Ví dụ: 30 ngày kể từ ngày ký hợp đồng', aliases: ['ThoiGianThucHien'] }),
      field('loaiHopDong', 'Loại hợp đồng', 'text', { defaultValue: 'Trọn gói', aliases: ['LoaiHopDong'] }),
    ]),
    ...inGroup('Đơn vị thực hiện', [
      ...supplier,
      field('nganHangNhaThau', 'Mở tại ngân hàng', 'text', { aliases: ['NganHangNhaThau'] }),
    ]),
    ...inGroup('Văn bản', [
      field('soToTrinh', 'Số tờ trình', 'text', { aliases: ['SoToTrinh'] }), field('ngayToTrinh', 'Ngày tờ trình', 'date'),
      field('donViTrinh', 'Đơn vị trình', 'text', { aliases: ['DonViTrinh'] }),
      field('kinhGui', 'Kính gửi', 'text', { defaultValue: `Giám đốc - Tổng Biên tập ${PUBLISHER}`, aliases: ['KinhGui'] }),
      field('diaDanh', 'Địa danh', 'text', { defaultValue: 'Hà Nội', aliases: ['DiaDanh'] }),
      field('canCu', 'Căn cứ pháp lý', 'list', { aliases: ['CanCu'] }),
      field('soQuyetDinh', 'Số quyết định', 'text', { material: true, aliases: ['SoQuyetDinh'] }), field('ngayQuyetDinh', 'Ngày quyết định', 'date', { material: true }),
      field('soHopDong', 'Số hợp đồng', 'text', { aliases: ['SoHopDong'] }), field('ngayHopDong', 'Ngày hợp đồng', 'date'),
      field('giaHopDong', 'Giá trị hợp đồng', 'money', { min: 1, max: UNDER_LIMIT, unit: 'đồng', help: LIMIT_HELP, aliases: ['GiaTriHopDong'] }),
      field('giaHopDongChu', 'Giá trị hợp đồng bằng chữ', 'text', { source: computed('moneyWords', ['giaHopDong']), aliases: ['GiaTriHopDongBangChu'] }),
    ]),
    ...inGroup('Chủ đầu tư', [
      field('chuDauTu', 'Chủ đầu tư', 'text', { defaultValue: PUBLISHER, aliases: ['ChuDauTu'] }),
      field('daiDienChuDauTu', 'Người đại diện chủ đầu tư', 'text', { aliases: ['DaiDienChuDauTu'] }),
      field('chucVuChuDauTu', 'Chức vụ người đại diện chủ đầu tư', 'text', { aliases: ['ChucVuDaiDienChuDauTu'] }),
      field('diaChiChuDauTu', 'Địa chỉ chủ đầu tư', 'text', { aliases: ['DiaChiChuDauTu'] }),
      field('mstChuDauTu', 'Mã số thuế chủ đầu tư', 'text', { aliases: ['MaSoThueChuDauTu'] }),
    ]),
  ],
  documents: [
    doc('TT', 'Tờ trình', 'PROPOSAL', 'soToTrinh', 'ngayToTrinh'), doc('QD', 'Quyết định', 'DECISION', 'soQuyetDinh', 'ngayQuyetDinh'), doc('HD', 'Hợp đồng', 'CONTRACT', 'soHopDong', 'ngayHopDong'),
  ],
  steps: [
    { key: 'TO_TRINH', title: 'Tờ trình', type: 'FORM', fields: [
      ...maybe('tenDuAn'), ...need('tenGoi', 'noiDung', 'giaGoi'), ...maybe('giaGoiChu'), ...need('nguonVon', 'thoiGianThucHien', 'loaiHopDong', 'tenNhaThau', 'mstNhaThau', 'diaChiNhaThau', 'soToTrinh', 'ngayToTrinh', 'donViTrinh', 'kinhGui', 'diaDanh', 'canCu', 'chuDauTu'),
    ], documents: ['TT'], next: [{ to: 'QUYET_DINH' }] },
    { key: 'QUYET_DINH', title: 'Dự thảo quyết định', type: 'FORM', fields: need('soQuyetDinh', 'ngayQuyetDinh', 'daiDienChuDauTu', 'chucVuChuDauTu'), documents: ['QD'], next: [{ to: 'DUYET' }] },
    approval('DUYET', 'Phê duyệt', 'HOP_DONG', { rejectTo: 'AUTHOR', returnTo: 'TO_TRINH' }),
    { key: 'HOP_DONG', title: 'Hợp đồng', type: 'FORM', fields: [...need('soHopDong', 'ngayHopDong', 'giaHopDong'), ...maybe('giaHopDongChu'), ...need('diaChiChuDauTu', 'mstChuDauTu', 'daiDienNhaThau', 'chucVuNhaThau', 'dienThoaiNhaThau', 'taiKhoanNhaThau', 'nganHangNhaThau')], documents: ['HD'], next: [{ to: 'THANH_TOAN' }] },
    { key: 'THANH_TOAN', title: 'Hồ sơ thanh toán', type: 'ATTACHMENT', help: 'Nộp hợp đồng đã ký và ít nhất một chứng từ thanh toán (nghiệm thu, hóa đơn, thanh lý, đề nghị thanh toán...).',
      attachments: [attach('HD_DA_KY', 'Hợp đồng đã ký', pdf), attach('CHUNG_TU', 'Chứng từ thanh toán', office, { multiple: true })], next: [{ to: 'HOAN_TAT' }] },
    end(),
  ],
  exports: { tenGoi: 'tenGoi', tenNhaThau: 'tenNhaThau', soHopDong: 'soHopDong', giaHopDong: 'giaHopDong', soQuyetDinh: 'soQuyetDinh', ngayQuyetDinh: 'ngayQuyetDinh' },
});

const bid = build({
  caseType: 'BID', title: 'Tham dự thầu của nhà thầu', description: 'Bảy bước; trượt kết thúc hợp lệ ở bước 6, trúng mới mở hợp đồng.', source: { kind: 'NONE' }, uniqueness: 'NONE', blockers: pending('Q8'),
  fields: [
    field('nguoiSoan', 'Người lập', 'text', { source: { kind: 'AUTHOR', path: 'name' } }), field('maTbmt', 'Mã TBMT', 'text', { aliases: ['SoHSMT'] }), field('tenChuDauTu', 'Chủ đầu tư', 'text', { aliases: ['ChuDauTu', 'TenBenMoiThau'] }), field('tenGoi', 'Tên gói thầu', 'text', { aliases: ['TenGoiThau'] }),
    field('giaDuThau', 'Giá dự thầu', 'money', { min: 0, material: true, aliases: ['GiaDuThauBangSo'] }), field('giaDuThauChu', 'Giá dự thầu bằng chữ', 'text', { source: computed('moneyWords', ['giaDuThau']), aliases: ['GiaDuThauBangChu'] }),
    field('soToTrinh', 'Số tờ trình', 'text', { aliases: ['SoToTrinh'] }), field('ngayToTrinh', 'Ngày tờ trình', 'date'), field('soQuyetDinh', 'Số quyết định', 'text'), field('ngayQuyetDinh', 'Ngày quyết định', 'date'), field('ngayNop', 'Thời điểm nộp HSDT', 'datetime'),
    field('ketQua', 'Kết quả', 'select', { options: [{ code: 'WON', label: 'Trúng thầu' }, { code: 'LOST', label: 'Trượt thầu' }] }),
    field('soHopDong', 'Số hợp đồng', 'text', { aliases: ['MaSoHD'] }), field('ngayHopDong', 'Ngày hợp đồng', 'date', { aliases: ['ThoiGianKyHĐ'] }),
  ],
  documents: [doc('BID_TT', 'Tờ trình xin ý kiến', 'PROPOSAL', 'soToTrinh', 'ngayToTrinh'), doc('BID_QD', 'Quyết định phê duyệt HSDT', 'DECISION', 'soQuyetDinh', 'ngayQuyetDinh'), doc('BID_HD', 'Hợp đồng thực hiện', 'CONTRACT', 'soHopDong', 'ngayHopDong')],
  steps: [
    { key: 'THONG_TIN', title: 'Thông tin gói thầu', type: 'ATTACHMENT', fields: need('maTbmt', 'tenChuDauTu', 'tenGoi'), attachments: [attach('BID_HSMT', 'Hồ sơ mời thầu', office, { multiple: true })], next: [{ to: 'HSDT' }] },
    { key: 'HSDT', title: 'Hồ sơ dự thầu', type: 'ATTACHMENT', fields: need('giaDuThau'), attachments: [attach('BID_HSDT', 'Hồ sơ dự thầu', office, { multiple: true })], next: [{ to: 'TO_TRINH' }] },
    { key: 'TO_TRINH', title: 'Tờ trình xin ý kiến', type: 'FORM', fields: need('soToTrinh', 'ngayToTrinh'), documents: ['BID_TT'], next: [{ to: 'QUYET_DINH' }] },
    { key: 'QUYET_DINH', title: 'Quyết định phê duyệt HSDT', type: 'FORM', fields: need('soQuyetDinh', 'ngayQuyetDinh'), documents: ['BID_QD'], next: [{ to: 'DUYET_HSDT' }] },
    approval('DUYET_HSDT', 'Duyệt hồ sơ dự thầu', 'DA_NOP', { rejectTo: 'AUTHOR', returnTo: 'HSDT' }),
    { key: 'DA_NOP', title: 'Bằng chứng đã nộp', type: 'ATTACHMENT', fields: need('ngayNop'), attachments: [attach('BID_DA_NOP', 'Thông báo đã nộp trên hệ thống', pdf)], next: [{ to: 'KET_QUA' }] },
    { key: 'KET_QUA', title: 'Kết quả tham dự', type: 'FORM', fields: need('ketQua'), next: [{ to: 'HOP_DONG', when: { op: 'eq', field: 'ketQua', value: 'WON' } }, { to: 'TRUOT', when: { op: 'eq', field: 'ketQua', value: 'LOST' } }] },
    end('TRUOT', 'Kết thúc, không trúng thầu', 'FAILED'),
    { key: 'HOP_DONG', title: 'Hợp đồng thực hiện', type: 'FORM', fields: need('soHopDong', 'ngayHopDong'), documents: ['BID_HD'], next: [{ to: 'HOAN_TAT' }] }, end(),
  ],
  exports: { soHopDong: 'soHopDong' },
});

const files = (folder: string, entries: Record<string, string>) => Object.fromEntries(Object.entries(entries).map(([code, file]) => [code, { folder, file }]));
const competitiveFiles = (prefix: string, folder: string) => files(folder, {
  [`${prefix}_TTHSMT`]: 'Tờ trình phê duyệt HSMT.docx', [`${prefix}_QDHSMT`]: 'Quyết định phê duyệt hồ sơ mời thầu.docx', [`${prefix}_TTKQ`]: 'Tờ trình phê duyệt KQLCNT.docx',
  [`${prefix}_QDKQ`]: 'Quyết định lựa chọn nhà thầu.docx', [`${prefix}_HD`]: 'Hợp đồng.docx',
});
const directFiles = { CDT_TT: 'Tờ trình phê duyệt KQLCNT.docx', CDT_QD: 'Quyết định phê duyệt KQLCNT.docx', CDT_HD: 'Hợp đồng.docx' };

/** Mã quy trình chạy luồng "Gói thầu dưới 100 triệu", dùng cho nút bật nhanh. */
export const SHORT_FLOW = 'DUOI_100TR';
/** Hai cách làm chỉ định thầu đang có; người bật luồng chọn một. */
export const DIRECT_CHOICES = ['CDT_THUONG_THAO', 'CDT_SO_DO'];
export interface FlowStage { caseType: string; preset: string; title: string; group: string }
/** Hai luồng gói thầu và các giai đoạn của từng luồng. */
export const FLOWS: Array<{ code: 'DUOI_100TR' | 'THAU_THIET_BI'; title: string; stages: FlowStage[] }> = [
  { code: 'DUOI_100TR', title: 'Gói thầu dưới 100 triệu', stages: [{ caseType: 'SHORT', preset: SHORT_FLOW, title: 'Hồ sơ gói thầu', group: 'Hồ sơ' }] },
  { code: 'THAU_THIET_BI', title: 'Gói thầu trên 100 triệu', stages: [
    { caseType: 'ESTIMATE', preset: 'DU_TOAN', title: 'Dự toán', group: 'Dự toán' },
    { caseType: 'PLAN', preset: 'KHLCNT', title: 'Kế hoạch lựa chọn nhà thầu', group: 'KHLCNT' },
    { caseType: 'LCNT_CDT', preset: 'CDT_THUONG_THAO', title: 'Chỉ định thầu', group: 'Lựa chọn nhà thầu' },
    { caseType: 'LCNT_CHCT', preset: 'CHCT', title: 'Chào hàng cạnh tranh', group: 'Lựa chọn nhà thầu' },
    { caseType: 'LCNT_DTRR', preset: 'DTRR', title: 'Đấu thầu rộng rãi', group: 'Lựa chọn nhà thầu' },
    { caseType: 'PAYMENT_TV', preset: 'TT_TU_VAN', title: 'Thanh toán gói tư vấn', group: 'Thanh toán' },
    { caseType: 'PAYMENT_PTV', preset: 'TT_PHI_TU_VAN', title: 'Thanh toán gói phi tư vấn', group: 'Thanh toán' },
    { caseType: 'PAYMENT_TK', preset: 'TT_TRIEN_KHAI', title: 'Thanh toán gói triển khai', group: 'Thanh toán' },
  ] },
];

export const PRESETS: Preset[] = [
  { code: SHORT_FLOW, workspace: 'INVESTOR', draft: short, templates: files('GoiThauDuoi100Trieu', { TT: 'Tờ trình.docx', QD: 'Quyết định.docx', HD: 'Hợp đồng.docx' }) },
  { code: 'DU_TOAN', workspace: 'INVESTOR', draft: estimate, templates: files('DuToan', { DT01: '0.Mau phiếu trình ký phê duyệt dự toán.docx', DT02: 'Tờ trình phê duyệt dự toán.docx', DT03: 'Quyết định phê duyệt dự toán.docx' }) },
  { code: 'KHLCNT', workspace: 'INVESTOR', draft: plan, templates: files('KHLCNT', { KH01: '1. Mẫu phiếu trình ký phê duyệt KHGDCBDT.docx', KH02: '2. Tờ trình phê duyệt KHLCNT.docx', KH03: '3. Quyết định phê duyệt KHLCNT.docx' }) },
  { code: 'CDT_SO_DO', workspace: 'INVESTOR', draft: directDraft, templates: files('ChiDinhThau', directFiles) },
  { code: 'CDT_THUONG_THAO', workspace: 'INVESTOR', draft: directNegotiation, templates: files('ChiDinhThau', { ...directFiles, CDT_MOI: 'Thư mời hoàn thiện hợp đồng.docx', CDT_BB: 'Biên bản hoàn thiện hợp đồng.docx' }) },
  { code: 'CHCT', workspace: 'INVESTOR', draft: competitive('CHCT', 'CHAO_HANG_CANH_TRANH', 'Chào hàng cạnh tranh'), templates: competitiveFiles('CHCT', 'ChaoHangCanhTranh') },
  { code: 'DTRR', workspace: 'INVESTOR', draft: competitive('DTRR', 'DAU_THAU_RONG_RAI', 'Đấu thầu rộng rãi'), templates: competitiveFiles('DTRR', 'DauThauRongRai') },
  { code: 'TT_TU_VAN', workspace: 'INVESTOR', draft: paymentConsulting, templates: files('GoiThauTuVan', { TV01: 'Biên bản bàn giao sản phẩm tư vấn.docx', TV02: 'Biên bản nghiệm thu sản phẩm tư vấn.docx', TV_08A: 'Mẫu 08A.docx', TV_TL: 'Biên bản thanh lý hợp đồng.docx' }) },
  { code: 'TT_PHI_TU_VAN', workspace: 'INVESTOR', draft: paymentService, templates: files('GoiThauPhiTuVan', { PTV01: 'Biên bản bàn giao dịch vụ.docx', PTV02: 'Biên bản nghiệm thu dịch vụ.docx', PTV_08A: 'Mẫu 08A.docx', PTV_TL: 'Biên bản thanh lý hợp đồng.docx' }) },
  { code: 'TT_TRIEN_KHAI', workspace: 'INVESTOR', draft: paymentDeploy, templates: files('GoiThauTrienKhai', {
    TK02: 'Biên bản kiểm tra điều kiện triển khai.docx', TK03: 'Biên bản kiểm tra năng lực triển khai.docx', TK04: 'Biên bản kiểm tra Vật tư.docx', TK05: 'Biên bản nghiệm thu cài đặt.docx', TK06: 'Biên bản vận hành thử.docx',
    TK07: 'Biên bản nghiệm thu đào tạo.docx', TK08: 'Biên bản nghiệm thu tổng thể.docx', TK_08A: 'Mẫu 08A.docx', TK_TL: 'Biên bản thanh lý hợp đồng.docx' }) },
  { code: 'DAT_SACH', workspace: 'INVESTOR', draft: book, templates: files('DatSach', { GDN: 'giay_de_nghi_in.docx', PCDI: 'phieu_chi_dinh_co_so_in.docx', QDDS: 'quyet_dinh.docx' }) },
  { code: 'PHAN_LUONG', workspace: 'INVESTOR', draft: routing, templates: {} },
  { code: 'NHA_THAU', workspace: 'CONTRACTOR', draft: bid, templates: files('NhaThau-ThamDuThau', { BID_TT: 'Tờ trình xin ý kiến.docx', BID_QD: 'Quyết định Phê duyệt HSDT.docx', BID_HD: 'Hợp đồng thực hiện.docx' }) },
];
