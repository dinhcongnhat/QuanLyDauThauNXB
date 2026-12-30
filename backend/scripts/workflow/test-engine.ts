import * as assert from 'node:assert/strict';
import AdmZip = require('adm-zip');
import { evaluate } from '../../src/workflow-engine/core/conditions';
import { applyMerge, threeWayDiff } from '../../src/workflow-engine/core/merge';
import { simulate } from '../../src/workflow-engine/core/simulate';
import { createMissingFields, guessType, humanize, suggestBindings } from '../../src/workflow-engine/core/suggest';
import { FieldDef, WorkflowDraft } from '../../src/workflow-engine/core/types';
import { assertDraftShape, validateWorkflow } from '../../src/workflow-engine/core/validate';
import { normalizeTable, normalizeValue, recompute } from '../../src/workflow-engine/core/values';
import { analyzeTemplate, documentText, RenderError, renderTemplate } from '../../src/workflow-engine/docx/docx-template';
import { PRESETS, SHORT_FLOW } from '../../src/workflow-engine/presets';
import { check, docx, DT02, finish, p, PACKAGES, table } from './fixtures';

const field = (key: string, type: FieldDef['type'] = 'text', extra: Partial<FieldDef> = {}): FieldDef => ({ id: `id-${key}`, key, label: key, type, source: { kind: 'INPUT' }, ...extra });
const preset = (code: string): WorkflowDraft => structuredClone(PRESETS.find((item) => item.code === code)!.draft);
const codes = (draft: WorkflowDraft, analyses = new Map()) => validateWorkflow(draft, analyses).filter((issue) => issue.level === 'error').map((issue) => issue.code);
const render = (template: Buffer, bindings: any, fields: FieldDef[], data: any, repeats = {}) => renderTemplate({ template, document: { bindings: { byName: bindings }, repeats }, fields: Object.fromEntries(fields.map((item) => [item.key, item])), context: { data } });
const rejects = (work: () => unknown, code: string) => assert.throws(work, (error: any) => error.code === code || (error instanceof RenderError && error.issues.some((issue) => issue.code === code)) || assert.fail(`${error.code || error.issues?.map((issue: any) => issue.code)} khác ${code}: ${error.message}`));

async function main() {
  await check('T02 HoVaTen hai chỗ, tách run, tiếng Việt và ký tự XML', () => {
    const source = docx(p({ text: '{{HoVa', bold: true }, 'Ten}} ký tại đầu') + p('Cuối: {{', 'HoVaTen', '}}.'));
    const analysis = analyzeTemplate(source);
    assert.deepEqual(analysis.names.map((item) => [item.name, item.count]), [['HoVaTen', 2]]);
    const result = render(source, { HoVaTen: { field: 'hoTen' } }, [field('hoTen')], { hoTen: 'Nguyễn <Đức> & "Ân" {{HoVaTen}}' });
    assert.deepEqual(documentText(result.buffer), ['Nguyễn <Đức> & "Ân" {{HoVaTen}} ký tại đầu', 'Cuối: Nguyễn <Đức> & "Ân" {{HoVaTen}}.']);
    const xml = new AdmZip(result.buffer).readAsText('word/document.xml');
    assert.match(xml, /<w:rPr><w:b\/><\/w:rPr><w:t[^>]*>Nguyễn &lt;Đức/);
    assert.equal((xml.match(/<w:b\/>/g) || []).length, 1);
  });
  await check('T03 thiếu ngoặc, biến qua đoạn, hộp chữ và theo dõi thay đổi báo đúng vị trí', () => {
    const broken = analyzeTemplate(docx(p('Số {{SoVanBan') + p('}} ngày') + p('{{Mot {{Hai}}') + p('{{{Thua}}')));
    // Ba chỗ sai ở ba đoạn: thiếu đóng ngoặc, thừa đóng ngoặc, hai tên lồng nhau. Thừa một dấu quanh một tên rõ ràng thì vẫn nhận.
    assert.equal(new Set(broken.issues.filter((issue) => issue.level === 'error').map((issue) => issue.paragraph)).size, 3);
    assert.ok(broken.names.some((item) => item.name === 'Thua') && broken.issues.some((issue) => issue.code === 'TOKEN_FIXED'));
    const tracked = analyzeTemplate(docx('<w:p><w:ins w:id="1" w:author="a"><w:r><w:t>{{A}}</w:t></w:r></w:ins></w:p>'));
    assert.ok(tracked.issues.some((issue) => issue.level === 'error'));
    const header = analyzeTemplate(docx(p('Thân'), { header: p('Đầu trang {{TenDuAn}}') }));
    assert.match(header.occurrences[0].part, /header1/);
    rejects(() => render(docx(p('{{ChuaGan}}')), {}, [], {}), 'BINDING_MISSING');
  });
  await check('T03 giá trị trống bị chặn, chỉ in trống khi cho phép', () => {
    const source = docx(p('[{{A}}]'));
    assert.throws(() => render(source, { A: { field: 'a' } }, [field('a')], { a: null }), RenderError);
    assert.deepEqual(documentText(render(source, { A: { field: 'a', allowBlank: true } }, [field('a')], { a: null }).buffer), ['[]']);
    assert.deepEqual(documentText(render(source, { A: { field: 'a' } }, [field('a', 'integer')], { a: 0 }).buffer), ['[0]']);
  });
  await check('T04 chặn tệp sai loại, macro, liên kết ngoài, đường dẫn lạ, thực thể XML', () => {
    assert.throws(() => analyzeTemplate(Buffer.from('không phải docx')));
    assert.throws(() => analyzeTemplate(docx(p('a'), { extra: { 'word/vbaProject.bin': 'x' } })));
    assert.throws(() => analyzeTemplate(docx(p('a'), { relations: '<Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="http://10.0.0.1/a.png" TargetMode="External"/>' })));
    const entity = new AdmZip(docx(p('a')));
    entity.updateFile('word/document.xml', Buffer.from('<!DOCTYPE x [<!ENTITY a SYSTEM "file:///etc/passwd">]><w:document/>'));
    assert.throws(() => analyzeTemplate(entity.toBuffer()));
  });
  await check('T05 DT02 lặp bảng và đoạn theo ID, 900 triệu; bỏ P2 còn 670 triệu; 0 gói bị chặn', () => {
    const draft = preset('DU_TOAN');
    const analysis = analyzeTemplate(DT02());
    draft.documents.DT02 = suggestBindings(draft, { ...draft.documents.DT02, templateVersionId: 'v' }, analysis);
    const line = analysis.occurrences.filter((item) => item.context.includes('Chi phí'));
    draft.documents.DT02.repeats!.chiPhi = { id: 'chiPhi', kind: 'paragraph', anchor: line[0].id, collection: 'goiThau' };
    draft.documents.DT02.bindings.byOccurrence![line[0].id] = { field: 'row.ten' };
    draft.documents.DT02.bindings.byOccurrence![line[1].id] = { field: 'row.giaDuToan' };
    const base = { tenDuAn: 'DA & 1', thuTruong: 'Ông A', soToTrinh: '01/TTr', canCu: ['Luật A', 'Nghị định B'], thuyetMinh: 'TM', mucTieu: 'MT', namThucHien: 2027, nguonVon: 'NS', khaiToan: { artifactId: 'x' } };
    const text = (rows: any[]) => documentText(renderTemplate({ template: DT02(), document: draft.documents.DT02, fields: draft.fields, context: { data: recompute(draft.fields, { ...base, goiThau: rows }) } }).buffer);
    const three = text(PACKAGES);
    assert.deepEqual(three.filter((entry) => entry.startsWith('Chi phí')), ['Chi phí Gói 1 Máy chủ & lưu trữ: 120.000.000 đồng', 'Chi phí Gói 2 Phần mềm: 230.000.000 đồng', 'Chi phí Gói 3 Tư vấn: 550.000.000 đồng']);
    assert.ok(three.some((entry) => entry.includes('Tổng cộng 900.000.000 đồng (') && /chín trăm triệu/i.test(entry)));
    assert.ok(three.includes('Luật A') && three.includes('Nghị định B'));
    assert.deepEqual(['1', '2', '3'].map((number) => three.filter((entry) => entry === number).length), [1, 1, 1]);
    assert.ok(text([PACKAGES[2], PACKAGES[0]]).some((entry) => entry.includes('670.000.000')));
    assert.deepEqual(text([PACKAGES[2], PACKAGES[0]]).filter((entry) => entry.startsWith('Chi phí')).map((entry) => entry.slice(8, 13)), ['Gói 3', 'Gói 1']);
    assert.equal(text([PACKAGES[0]]).filter((entry) => entry.startsWith('Chi phí')).length, 1);
    assert.throws(() => text([]), RenderError);
  });
  await check('T07 D06 chặn vòng lặp tự do, bước mồ côi, đích thiếu, nhánh chồng và bỏ sót', () => {
    const draft = preset('PHAN_LUONG');
    draft.steps.RG_THANH_TOAN.next = [{ to: 'RG_TO_TRINH' }];
    assert.ok(codes(draft).includes('PATH_CYCLE'));
    const missing = preset('PHAN_LUONG'); missing.steps.RG_TO_TRINH.next = [{ to: 'KHONG_CO' }];
    assert.ok(codes(missing).includes('TRANSITION_TARGET_MISSING') && codes(missing).includes('STEP_ORPHAN'));
    const overlap = preset('PHAN_LUONG'); overlap.steps.PHAN_LUONG.next![0].when = { op: 'lte', field: 'giaTriDuAn', value: 100_000_000 };
    assert.ok(codes(overlap).some((code) => /BRANCH/.test(code)));
    const gap = preset('PHAN_LUONG'); gap.steps.PHAN_LUONG.next![1].when = { op: 'gt', field: 'giaTriDuAn', value: 100_000_000 };
    assert.ok(codes(gap).some((code) => /BRANCH/.test(code)));
    const target = preset('PHAN_LUONG'); target.steps.RG_DUYET.returnTo = 'KHONG_CO';
    assert.ok(codes(target).some((code) => /RETURN/.test(code)));
  });
  await check('T17 D03 ngưỡng 100 triệu trên giá trị dự án: ngắn, đầy đủ, đầy đủ, chờ dữ liệu', () => {
    const route = (value: number | null) => { const result = simulate(preset('PHAN_LUONG'), { data: { giaTriDuAn: value } }); return result.blocked ? result.blocked.code : result.steps.some((step) => step.key === 'RG_TO_TRINH') ? 'NGAN' : 'DAY_DU'; };
    assert.deepEqual([99_999_999, 100_000_000, 100_000_001, null].map(route), ['NGAN', 'DAY_DU', 'DAY_DU', 'CONDITION_DATA_MISSING']);
    assert.equal(route(900_000_000), 'DAY_DU');
    assert.ok(codes(preset('PHAN_LUONG')).includes('BUSINESS_DECISION_PENDING'));
  });
  await check('T19 CHCT bỏ C04 và C10; ĐTRR theo khai báo và lưu lý do', () => {
    const chct = simulate(preset('CHCT'), { data: { ketQua: 'TRUNG' } }).steps.map((step) => step.key);
    assert.ok(!chct.includes('C04') && !chct.includes('C10') && chct.includes('HOP_DONG'));
    const dtrr = simulate(preset('DTRR'), { data: { ketQua: 'TRUNG', thamDinhHsmt: true, thamDinhKetQua: false, coBienBanMoThau: true } });
    assert.equal(dtrr.steps.find((step) => step.key === 'C04')!.status, 'DONE');
    assert.equal(dtrr.steps.find((step) => step.key === 'C10')!.status, 'SKIPPED');
    assert.ok(dtrr.steps.find((step) => step.key === 'C10')!.reason);
    assert.ok(dtrr.steps.find((step) => step.key === 'C06')!.attachments.includes('Biên bản mở thầu'));
    assert.ok(dtrr.steps.some((step) => step.missing.some((message) => message.startsWith('Lý do không áp dụng'))));
    const failed = simulate(preset('DTRR'), { data: { ketQua: 'HUY', thamDinhHsmt: false } });
    assert.equal(failed.outcome, 'FAILED');
    assert.ok(!failed.steps.some((step) => step.key === 'HOP_DONG'));
  });
  await check('T20 HD04 hai giá cùng tên biến tách theo vị trí; thanh toán không lấy giá dự toán', () => {
    const source = docx(p('Giá dự thầu {{GiaGoiThau}}') + p('Giá trúng thầu {{GiaGoiThau}}'));
    const analysis = analyzeTemplate(source);
    assert.ok(analysis.names[0].ambiguous);
    const fields = { giaDuThau: field('giaDuThau', 'money'), giaTrungThau: field('giaTrungThau', 'money') };
    const document = { bindings: { byName: {}, byOccurrence: { [analysis.occurrences[0].id]: { field: 'giaDuThau' }, [analysis.occurrences[1].id]: { field: 'giaTrungThau' } } } };
    assert.deepEqual(documentText(renderTemplate({ template: source, document, fields, context: { data: { giaDuThau: 100_000_000, giaTrungThau: 95_000_000 } } }).buffer), ['Giá dự thầu 100.000.000', 'Giá trúng thầu 95.000.000']);
    const draft = preset('CDT_SO_DO');
    draft.documents.CDT_QD.templateVersionId = 'v';
    draft.documents.CDT_QD = suggestBindings(draft, draft.documents.CDT_QD, analysis);
    assert.equal(draft.documents.CDT_QD.bindings.byName.GiaGoiThau, undefined);
    assert.ok(codes(draft, new Map([['v', analysis]])).some((code) => code.startsWith('BINDING')));
    const pay = simulate(preset('TT_TU_VAN'), { data: { giaTriTruocThue: 40_000_000, thueSuat: '8', luyKeTruoc: 20_000_000 }, source: { giaHopDong: 95_000_000, giaDuToan: 550_000_000, cycle: 2 } }).data;
    assert.deepEqual([pay.giaHopDong, pay.tienThue, pay.giaTriKyNay, pay.luyKe, pay.conPhaiTra, pay.dot], [95_000_000, 3_200_000, 43_200_000, 63_200_000, 31_800_000, 2]);
  });
  await check('T21 thanh toán 4, 5 và 12 thành phần; tắt đào tạo có lý do; nhật ký nộp sớm', () => {
    const count = (code: string) => { const draft = preset(code); return Object.values(draft.steps).reduce((total, step) => total + (step.documents?.length || 0) + (step.attachments?.length || 0), 0); };
    assert.deepEqual(['TT_TU_VAN', 'TT_PHI_TU_VAN', 'TT_TRIEN_KHAI'].map(count), [4, 5, 12]);
    const off = simulate(preset('TT_TRIEN_KHAI'), { data: { coDaoTao: false }, source: {} });
    assert.equal(off.steps.find((step) => step.key === 'TK07')!.status, 'SKIPPED');
    assert.match(off.steps.find((step) => step.key === 'TK07')!.reason!, /đào tạo/);
    assert.ok(preset('TT_TRIEN_KHAI').steps.NHAT_KY.attachments!.every((item) => item.earlyAccess && item.multiple));
  });
  await check('T26 nhà thầu: trượt kết thúc trước hợp đồng, trúng mới có hợp đồng', () => {
    const keys = (value: string) => simulate(preset('NHA_THAU'), { data: { ketQua: value } });
    assert.equal(keys('LOST').outcome, 'FAILED');
    assert.ok(!keys('LOST').steps.some((step) => step.key === 'HOP_DONG'));
    assert.equal(keys('WON').outcome, 'SUCCESS');
    assert.ok(keys('WON').steps.some((step) => step.key === 'HOP_DONG'));
  });
  await check('D01 D02 HD03 thiếu ngày biên bản thương thảo ở luồng dự thảo, đủ ở luồng thương thảo', () => {
    const analysis = analyzeTemplate(docx(p('Căn cứ biên bản ngày {{NgayBanHanhBienBanThuongThao}}')));
    for (const [code, blocked] of [['CDT_SO_DO', true], ['CDT_THUONG_THAO', false]] as const) {
      const draft = preset(code);
      draft.documents.CDT_TT = suggestBindings(draft, { ...draft.documents.CDT_TT, templateVersionId: 'v' }, analysis);
      const issues = validateWorkflow(draft, new Map([['v', analysis]])).filter((issue) => issue.documentCode === 'CDT_TT' && issue.level === 'error');
      assert.equal(issues.length > 0, blocked, `${code}: ${issues.map((issue) => issue.message)}`);
    }
  });
  await check('D04 KH02 có "04 gói thầu" viết sẵn phải được xem lại trước khi phát hành', () => {
    const analysis = analyzeTemplate(docx(p('Dự án gồm 04 gói thầu') + p('{{SoLuongGoiThau}}')));
    const draft = preset('KHLCNT');
    draft.documents.KH02 = suggestBindings(draft, { ...draft.documents.KH02, templateVersionId: 'v' }, analysis);
    const found = validateWorkflow(draft, new Map([['v', analysis]])).filter((issue) => issue.code === 'FIXED_CONTENT_UNREVIEWED');
    assert.equal(found.length, 1);
    assert.equal(found[0].level, 'error');
  });
  await check('D05 nhánh rút gọn không tự nhận 12 thành phần thanh toán', () => {
    const draft = preset('PHAN_LUONG');
    assert.equal(draft.steps.RG_THANH_TOAN.attachments!.length, 1);
    assert.ok(draft.blockers.Q2 && !draft.blockers.Q2.resolution);
  });
  await check('V05 hợp nhất ba phía: xung đột phải chọn, phần khác nhận được, tùy chỉnh còn nguyên', () => {
    const base = preset('DU_TOAN');
    const ours = structuredClone(base); const theirs = structuredClone(base);
    ours.fields.thuyetMinh.label = 'Thuyết minh của dự án A';
    ours.steps.PHIEU.title = 'Phiếu trình dự án A';
    theirs.fields.thuyetMinh.label = 'Thuyết minh chi tiết';
    theirs.fields.nguonVon.label = 'Nguồn vốn thực hiện';
    theirs.steps.MINH_CHUNG = { key: 'MINH_CHUNG', title: 'Minh chứng', type: 'ATTACHMENT', attachments: [], next: [{ to: 'THAM_DINH' }] };
    theirs.steps.QUYET_DINH.next = [{ to: 'MINH_CHUNG' }];
    theirs.stepOrder.splice(theirs.stepOrder.indexOf('THAM_DINH'), 0, 'MINH_CHUNG');
    const changes = threeWayDiff(base, ours, theirs);
    const clash = changes.filter((item) => item.conflict);
    assert.deepEqual(clash.map((item) => item.path), ['fields/thuyetMinh/label']);
    assert.throws(() => applyMerge(ours, theirs, changes, changes.map((item) => item.path), {}));
    const merged = applyMerge(ours, theirs, changes, changes.map((item) => item.path), { [clash[0].path]: 'OURS' });
    assert.equal(merged.fields.thuyetMinh.label, 'Thuyết minh của dự án A');
    assert.equal(merged.fields.nguonVon.label, 'Nguồn vốn thực hiện');
    assert.equal(merged.steps.PHIEU.title, 'Phiếu trình dự án A');
    assert.equal(merged.stepOrder.indexOf('MINH_CHUNG'), merged.stepOrder.indexOf('THAM_DINH') - 1);
    assertDraftShape(merged);
  });
  await check('Giá trị: 0, trống, false phân biệt; tiền nguyên; ngày sai; bảng khóa dòng', () => {
    assert.equal(normalizeValue(field('a', 'money'), '900.000.000').value, 900_000_000);
    assert.ok(normalizeValue(field('a', 'money'), '12,5').error);
    assert.ok(normalizeValue(field('a', 'date'), '2027-02-30').error);
    assert.equal(normalizeValue(field('a', 'boolean'), false).value, false);
    assert.equal(evaluate({ op: 'eq', field: 'a', value: 0 }, { data: { a: 0 } }), true);
    assert.equal(evaluate({ op: 'lt', field: 'a', value: 5 }, { data: {} }), null);
    const locked = field('t', 'table', { rowsLocked: true, columns: { ten: field('ten') } });
    assert.equal(normalizeTable(locked, [{ id: 'a', ten: 'x' }, { ten: 'mới' }], [{ id: 'a', ten: 'cũ' }]).errors.length, 1);
    assert.equal(normalizeTable(locked, [{ id: 'a', ten: 'x' }], [{ id: 'a', ten: 'cũ' }]).value[0].ten, 'x');
  });
  await check('Mọi bộ khởi tạo đúng cấu trúc; chỉ luồng dưới 100 triệu đã được quyết nên không bị chặn phát hành', () => {
    for (const item of PRESETS) { assertDraftShape(item.draft); assert.equal(codes(structuredClone(item.draft)).includes('BUSINESS_DECISION_PENDING'), item.code !== SHORT_FLOW, item.code); }
  });
  await check('Vùng lặp giữ tiêu đề, dòng tổng và ô ngoài vùng', () => {
    const source = docx(table([p('Tên')], [p('{{Ten}}')], [p('Cộng {{Tong}}')]));
    const [name] = analyzeTemplate(source).occurrences;
    const result = renderTemplate({ template: source, document: { bindings: { byName: { Ten: { field: 'row.ten' }, Tong: { field: 'tong' } } }, repeats: { r: { id: 'r', kind: 'tableRow', anchor: name.id, collection: 'ds' } } }, fields: { ds: field('ds', 'table', { columns: { ten: field('ten') } }), tong: field('tong') }, context: { data: { ds: [{ id: '1', ten: 'A' }, { id: '2', ten: 'B' }], tong: 'hai' } } });
    assert.deepEqual(documentText(result.buffer), ['Tên', 'A', 'B', 'Cộng hai']);
  });
  const blank = (): WorkflowDraft => ({
    schemaVersion: 1, caseType: 'THU', title: 'Thử', exclusiveGroup: 'THU', uniqueness: 'NONE', source: { kind: 'PROJECT' }, entry: 'NHAP_LIEU',
    steps: { NHAP_LIEU: { key: 'NHAP_LIEU', title: 'Nhập liệu', type: 'FORM', fields: [], documents: [], next: [{ to: 'HOAN_TAT' }] }, HOAN_TAT: { key: 'HOAN_TAT', title: 'Hoàn tất', type: 'END', outcome: 'SUCCESS' } },
    stepOrder: ['NHAP_LIEU', 'HOAN_TAT'], fields: {}, documents: { VB: { code: 'VB', title: 'Giấy giới thiệu', kind: 'OTHER', templateVersionId: 'v', required: true, bindings: { byName: {}, byOccurrence: {} }, repeats: {} } },
    policy: { denySelfApproval: true, recall: 'AUTHOR', returnAfterReject: true }, exports: {}, onCompleted: [], blockers: {},
  });
  await check('Nhận biến {{hoVaTen}}: nhãn tiếng Việt và kiểu ô nhập từ tên biến', () => {
    const labels: Array<[string, string]> = [['hoVaTen', 'Họ và tên'], ['HoVaTen', 'Họ và tên'], ['ho_va_ten', 'Họ và tên'], ['Họ và tên', 'Họ và tên'], ['ngaySinh', 'Ngày sinh'], ['diaChi', 'Địa chỉ'], ['soTienBangChu', 'Số tiền bằng chữ'], ['phongBan', 'Phòng ban'], ['tenCongTy', 'Tên công ty'], ['chuDauTu', 'Chủ đầu tư'], ['donViTinh', 'Đơn vị tính'], ['soCCCD', 'Số CCCD'], ['email', 'Email'], ['hangMuc', 'Hạng mục'], ['hinhThucThanhToan', 'Hình thức thanh toán'], ['tongCong', 'Tổng cộng'], ['tenGoiThau', 'Tên gói thầu'], ['thanhVienHoiDong', 'Thành viên hội đồng']];
    labels.forEach(([name, label]) => assert.equal(humanize(name), label));
    const types: Array<[string, string]> = [['hoVaTen', 'text'], ['ngaySinh', 'date'], ['NgayKy', 'date'], ['tuNgay', 'date'], ['Ngày cấp', 'date'], ['soNgay', 'integer'], ['soLuong', 'integer'], ['soQuyetDinh', 'text'], ['soHopDong', 'text'], ['soDienThoai', 'text'], ['maSoThue', 'text'], ['soTien', 'money'], ['giaTriHopDong', 'money'], ['GiaGoiThau', 'money'], ['giaTriBangChu', 'text'], ['giaDinh', 'text'], ['danhGia', 'text'], ['tacGia', 'text'], ['tienDo', 'text'], ['nam', 'text'], ['namThucHien', 'text'], ['noiDung', 'textarea'], ['tyLe', 'decimal'], ['thoiGianThucHien', 'text']];
    types.forEach(([name, type]) => assert.equal(guessType(name), type, name));
  });
  await check('Mẫu tải lên quy trình trống: mọi biến có ô nhập trên màn hình, qua kiểm tra và in đúng', () => {
    const source = docx(p('Hà Nội, ngày {{Ngay}} tháng {{Thang}} năm {{Nam}}') + p('Ông/bà: {{ho', 'VaTen}}, sinh ngày {{ngaySinh}}, viết hoa {{HoVaTen}}') + p('Số tiền {{soTien}} đồng ({{soTienBangChu}})') + p('Ký tại Hà Nội, {{ngayKy}}')
      + table([p('STT'), p('Tên hàng'), p('Số lượng')], [p('{{STT}}'), p('{{tenHang}}'), p('{{soLuong}}')]));
    const analysis = analyzeTemplate(source);
    const draft = blank();
    draft.documents.VB = suggestBindings(draft, draft.documents.VB, analysis);
    const created = createMissingFields(draft, 'VB', analysis);
    assert.deepEqual([...created].sort(), ['bangChiTiet', 'hoVaTen', 'ngayKy', 'ngaySinh', 'ngayVanBan', 'soTien', 'soTienBangChu']);
    assert.deepEqual(draft.steps.NHAP_LIEU.documents, ['VB']);
    assert.deepEqual(draft.fields.bangChiTiet.columnOrder, ['tenHang', 'soLuong']);
    assert.deepEqual(draft.steps.NHAP_LIEU.fields!.map((item) => item.key).sort(), created.filter((key) => key !== 'soTienBangChu').sort());
    assert.deepEqual(validateWorkflow(draft, new Map([['v', analysis]])).filter((issue) => issue.level === 'error'), []);
    const { data } = simulate(draft, { data: { ngayVanBan: '2027-01-05', hoVaTen: 'Lê Thị An', ngaySinh: '1990-02-03', soTien: 120_000_000, ngayKy: '2027-01-06', bangChiTiet: [{ id: 'a', tenHang: 'Giấy', soLuong: 5 }, { id: 'b', tenHang: 'Mực', soLuong: 2 }] } });
    const printed = documentText(renderTemplate({ template: source, document: draft.documents.VB, fields: draft.fields, context: { data } }).buffer);
    assert.ok(printed.includes('Hà Nội, ngày 05 tháng 01 năm 2027'));
    assert.ok(printed.includes('Ông/bà: Lê Thị An, sinh ngày 03/02/1990, viết hoa Lê Thị An'));
    assert.ok(printed.some((line) => /^Số tiền 120\.000\.000 đồng \(một trăm hai mươi triệu/i.test(line)));
    assert.ok(printed.includes('Ký tại Hà Nội, ngày 06 tháng 01 năm 2027'));
    assert.equal(printed.filter((line) => ['Giấy', 'Mực'].includes(line)).length, 2);
    assert.ok(!printed.join().includes('{{'));
    // Văn bản thứ hai dùng lại ô đã có, không hỏi lại; bước đã có văn bản thì vẫn hiện đủ ô.
    const second = analyzeTemplate(docx(p('Người nhận {{hoVaTen}}, chức vụ {{chucVu}}')));
    draft.documents.VB2 = suggestBindings(draft, { ...structuredClone(draft.documents.VB), code: 'VB2', title: 'Phiếu giao', bindings: { byName: {}, byOccurrence: {} }, repeats: {} }, second);
    assert.deepEqual(createMissingFields(draft, 'VB2', second), ['chucVu']);
    assert.deepEqual(draft.steps.NHAP_LIEU.documents, ['VB', 'VB2']);
  });
  finish();
}
void main();
