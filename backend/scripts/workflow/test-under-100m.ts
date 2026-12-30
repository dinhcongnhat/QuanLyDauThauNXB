import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { documentText } from '../../src/workflow-engine/docx/docx-template';
import { cast } from './estimate';
import { check, finish, PDF } from './fixtures';
import { boot } from './harness';

const TO_TRINH = { tenGoi: 'Mua máy in văn phòng', noiDung: 'Cung cấp 02 máy in laser', giaGoi: 45_000_000, nguonVon: 'Chi thường xuyên', thoiGianThucHien: '30 ngày', loaiHopDong: 'Trọn gói', tenNhaThau: 'Công ty Thử Nghiệm', mstNhaThau: '0101234567', diaChiNhaThau: 'Hà Nội', soToTrinh: '01/TTr', ngayToTrinh: '2027-01-05', donViTrinh: 'Văn phòng', canCu: ['Căn cứ gõ tay số một;', 'Căn cứ gõ tay số hai;'] };
const QUYET_DINH = { soQuyetDinh: '02/QĐ', ngayQuyetDinh: '2027-01-08', daiDienChuDauTu: 'Trần Thị Bình', chucVuChuDauTu: 'Giám đốc' };
const HOP_DONG = { soHopDong: '03/HĐ', ngayHopDong: '2027-01-12', giaHopDong: 44_000_000, diaChiChuDauTu: 'Hà Nội', mstChuDauTu: '0100000000', daiDienNhaThau: 'Lê Văn Ân', chucVuNhaThau: 'Giám đốc', dienThoaiNhaThau: '0240000000', taiKhoanNhaThau: '123456', nganHangNhaThau: 'Ngân hàng Thử' };
/** Chữ của bản xem nhanh kèm mã trường tại từng chỗ điền. */
const runsOf = (blocks: any[]): any[] => blocks.flatMap((block) => (block.kind === 'table' ? block.rows.flat().flatMap((cell: any) => runsOf(cell.blocks)) : block.runs));
const MARKS = /[\uE000-\uE002]/;

async function main() {
  const h = await boot('under100');
  const { admin, author, approver, outsider, project: large } = await cast(h);
  const other = await h.user('Người chỉ có quyền thiết bị', ['budget:create', 'feature:projects', 'feature:equipment-procurement']);
  let projectId = '';
  let id = '';

  await check('Trước khi bật: chỉ quản trị viên bật được, bật hai lần không tạo trùng', async () => {
    assert.deepEqual((await h.ok(author, 'GET', '/v2/capabilities')).short, { ready: false, create: false, enable: false });
    assert.equal((await h.ok(admin, 'GET', '/v2/capabilities')).short.enable, true);
    await h.fails(403, null, author, 'POST', '/v2/admin/short-flow/enable', {});
    await h.ok(admin, 'POST', '/v2/admin/short-flow/enable', {});
    const counts = () => Promise.all([h.prisma.wfWorkflow.count(), h.prisma.wfRelease.count(), h.prisma.wfActivation.count()]);
    const before = await counts();
    const again = await h.ok(admin, 'POST', '/v2/admin/short-flow/enable', {});
    assert.deepEqual(await counts(), before);
    assert.equal(again.short.ready, true);
    assert.equal((await h.ok(author, 'GET', '/v2/capabilities')).short.create, true);
    assert.equal((await h.ok(other, 'GET', '/v2/capabilities')).short.create, false);
  });

  await check('Tạo dự án theo mức giá; loại Thầu sách không tạo mới được, dự án cũ vẫn đọc được', async () => {
    const made = await h.ok(author, 'POST', '/projects', { tenDuAn: 'Mua sắm nhỏ 2027', procurementType: 'DUOI_100TR' });
    projectId = made.id;
    await h.ok(author, 'POST', '/projects', { tenDuAn: 'Mua sắm lớn 2027', procurementType: 'THAU_THIET_BI' });
    await h.fails(400, null, author, 'POST', '/projects', { tenDuAn: 'Sách mới', procurementType: 'THAU_SACH' });
    const old = await h.prisma.project.create({ data: { tenDuAn: 'Sách cũ', procurementType: 'THAU_SACH', createdBy: author.id, members: { create: { userId: author.id, role: 'OWNER', addedBy: author.id } } } });
    const list = await h.ok(author, 'GET', '/projects');
    assert.ok(list.projects.some((item: any) => item.id === old.id));
    assert.ok((await h.ok(author, 'GET', `/projects/${old.id}/summary`)).steps.some((step: any) => step.key === 'dat_sach'));
  });

  await check('Hai luồng không lẫn nhau', async () => {
    const open = (as: any, project: string, caseType: string) => h.call(as, 'POST', '/v2/cases', { workspace: 'INVESTOR', caseType, projectId: project, title: 'Thử sai luồng' }, { 'Idempotency-Key': randomUUID() });
    const replies = { shortInLarge: await open(author, large.id, 'SHORT'), estimateInShort: await open(author, projectId, 'ESTIMATE'), noFeature: await open(other, projectId, 'SHORT') };
    assert.deepEqual([replies.estimateInShort.status, replies.estimateInShort.body.code], [403, 'FLOW_MISMATCH']);
    assert.ok([403, 404, 409, 422].includes(replies.shortInLarge.status), JSON.stringify(replies.shortInLarge.body));
    assert.ok([403, 404].includes(replies.noFeature.status), JSON.stringify(replies.noFeature.body));
    for (const type of ['TT_DUTOAN', 'QD_DUTOAN', 'TT_KHLCNT']) {
      const reply = await h.call(author, 'POST', '/documents', { type, projectId, data: { TenDuAn: 'Nhầm luồng' } });
      assert.equal(reply.status, 400, `${type}: ${JSON.stringify(reply.body)}`);
      assert.match(JSON.stringify(reply.body), /dưới 100 triệu/);
    }
  });

  await check('Xem ngay khi gõ: đúng ô, đúng chỗ, không ghi gì vào hồ sơ', async () => {
    id = (await h.create(author, { caseType: 'SHORT', projectId, title: 'Mua máy in văn phòng' })).id;
    const before = await h.current(author, id);
    const live = await h.ok(author, 'POST', `/v2/cases/${id}/live/TT`, { changes: { tenGoi: 'Gói đang gõ dở', giaGoi: 45_000_000, canCu: ['Dòng một', 'Dòng hai'] } });
    const runs = runsOf(live.blocks);
    const name = runs.filter((run) => run.t.includes('Gói đang gõ dở'));
    assert.ok(name.length >= 1 && name.every((run) => run.k), 'Giá trị phải mang mã trường');
    assert.ok(live.fields[name[0].k].includes('tengoi'));
    assert.deepEqual(runs.filter((run) => /Dòng (một|hai)/.test(run.t)).map((run) => run.r), [0, 1]);
    const words = runs.find((run) => /Bốn mươi lăm triệu/i.test(run.t));
    assert.ok(words && live.fields[words.k].includes('giagoi'), 'Gõ số tiền phải tô cả chỗ viết bằng chữ');
    assert.ok(runs.some((run) => run.k && run.t === ''), 'Ô chưa nhập phải giữ chỗ');
    assert.ok(!MARKS.test(JSON.stringify(live)), 'Ký hiệu nội bộ không được lộ ra');
    const wrong = await h.ok(author, 'POST', `/v2/cases/${id}/live/TT`, { changes: { giaGoi: 'abc', ngayToTrinh: '2027-13-45' } });
    assert.ok(wrong.blocks.length, 'Giá trị gõ dở không được làm hỏng bản xem');
    const after = await h.current(author, id);
    assert.equal(after.revision, before.revision);
    assert.equal(after.artifacts.length, 0);
    const refused = await h.call(outsider, 'POST', `/v2/cases/${id}/live/TT`, { changes: {} });
    assert.ok([403, 404].includes(refused.status));
  });

  await check('Đúng 100 triệu bị từ chối và chỉ sang luồng kia; 99.999.999 được nhận', async () => {
    const reply = await h.call(author, 'PATCH', `/v2/cases/${id}/data`, { changes: { giaGoi: 100_000_000 } }, { 'If-Match': `"${(await h.current(author, id)).revision}"` });
    assert.equal(reply.status, 422, JSON.stringify(reply.body));
    assert.match(JSON.stringify(reply.body), /99\.999\.999/);
    await h.save(author, id, { giaGoi: 99_999_999 });
  });

  await check('Đi hết luồng: tờ trình, quyết định, bị từ chối, sửa, duyệt, hợp đồng, thanh toán', async () => {
    await h.save(author, id, TO_TRINH); await h.act(author, id, 'COMPLETE');
    await h.save(author, id, QUYET_DINH); await h.act(author, id, 'COMPLETE');
    await h.act(author, id, 'SUBMIT', { recipientId: approver.id });
    // Người duyệt xem được bản dựng nhanh của văn bản đang duyệt.
    assert.ok(runsOf((await h.ok(approver, 'POST', `/v2/cases/${id}/live/QD`, { changes: {} })).blocks).some((run) => run.t.includes('02/QĐ')));
    await h.act(approver, id, 'REJECT', { note: 'Sửa lại nội dung' });
    let view = await h.current(author, id);
    assert.equal(view.status, 'REWORK');
    assert.equal(view.data.tenNhaThau, TO_TRINH.tenNhaThau);
    await h.save(author, id, { noiDung: 'Cung cấp 03 máy in laser' });
    for (let guard = 0; guard < 4 && (await h.current(author, id)).activeStep !== 'DUYET'; guard += 1) await h.act(author, id, 'COMPLETE');
    await h.act(author, id, 'RESUBMIT', { recipientId: approver.id });
    await h.act(approver, id, 'FINAL_APPROVE');
    await h.save(author, id, HOP_DONG); await h.act(author, id, 'COMPLETE');
    await h.refuse(422, null, author, id, 'COMPLETE');
    await h.upload(author, id, 'HD_DA_KY', PDF, 'hop-dong.pdf');
    await h.upload(author, id, 'CHUNG_TU', PDF, 'hoa-don.pdf');
    await h.act(author, id, 'COMPLETE');
    view = await h.current(author, id);
    assert.equal(view.status, 'COMPLETED');
  });

  await check('Ba tệp Word lưu lại đủ dữ liệu, không còn biến và không dính ký hiệu xem nhanh', async () => {
    const view = await h.current(author, id);
    for (const [code, expected] of [['TT', ['Mua máy in văn phòng', 'Cung cấp 03 máy in laser', '45.000.000', 'Căn cứ gõ tay số hai']], ['QD', ['02/QĐ', 'Công ty Thử Nghiệm']], ['HD', ['03/HĐ', '44.000.000', 'Lê Văn Ân']]] as Array<[string, string[]]>) {
      const artifact = view.artifacts.find((item: any) => item.code === code);
      const text = documentText((await h.call(author, 'GET', `/v2/artifacts/${artifact.id}/download`)).buffer).join('\n');
      expected.forEach((part) => assert.ok(text.includes(part), `${code} thiếu "${part}"`));
      assert.ok(!/\{\{|\}\}/.test(text) && !MARKS.test(text), `${code} còn biến hoặc ký hiệu`);
    }
  });

  await check('Tiến độ dự án lấy theo hồ sơ của luồng; một dự án có nhiều gói', async () => {
    const summary = await h.ok(author, 'GET', `/projects/${projectId}/summary`);
    assert.ok(summary.steps.length >= 4 && summary.steps.every((step: any) => step.status === 'COMPLETED'), JSON.stringify(summary.steps));
    await h.create(author, { caseType: 'SHORT', projectId, title: 'Gói thứ hai' });
    assert.equal((await h.ok(author, 'GET', `/v2/cases?caseType=SHORT&projectId=${projectId}`)).total, 2);
  });

  await check('Xem ngay khi gõ ở mẫu Dự toán cũ: căn cứ gõ tay và từng gói đúng dòng', async () => {
    const data = { SoVanBan: '15/TTr', NgayBanHanh: '2027-01-06', TenDuAn: 'Dự án thử', ThuyetMinh: 'Thuyết minh đang gõ', CanCuMoDau: 'Mở đầu gõ tay', canCuMoDau: [{ legalDocumentId: null, source: 'MANUAL', citationSnapshot: 'Mở đầu gõ tay' }], canCu: [{ legalDocumentId: null, source: 'MANUAL', citationSnapshot: 'Căn cứ gõ tay A' }, { legalDocumentId: null, source: 'MANUAL', citationSnapshot: 'Căn cứ gõ tay B' }], packages: [{ TenGoiThau: 'Gói A', GiaDuToanGoiThau: 120_000_000 }, { TenGoiThau: 'Gói B', GiaDuToanGoiThau: 130_000_000 }] };
    const live = await h.ok(author, 'POST', '/documents/preview-live', { type: 'TT_DUTOAN', data });
    const runs = runsOf(live.blocks);
    assert.ok(runs.some((run) => run.k && run.t.includes('Thuyết minh đang gõ')));
    assert.ok(runs.some((run) => run.k === 'CanCuMoDau' && run.t.includes('Mở đầu gõ tay')));
    assert.deepEqual([...new Set(runs.filter((run) => /Căn cứ gõ tay [AB]/.test(run.t)).map((run) => run.r))], [0, 1]);
    assert.ok(runs.some((run) => run.r === 1 && run.t.includes('Gói B')));
    const empty = await h.ok(author, 'POST', '/documents/preview-live', { type: 'TT_DUTOAN', data: {} });
    const blanks = new Set(runsOf(empty.blocks).filter((run) => run.k && !run.t).flatMap((run) => [run.k, ...live.fields[run.k] || []]).map((key: string) => key.toLowerCase()));
    for (const key of ['thuyetminh', 'cancumodau', 'cancu', 'tengoithau', 'giadutoangoithau', 'muctieuquymo', 'namthuchien']) assert.ok(blanks.has(key), `Ô trống ${key} chưa có chỗ trên bản xem`);
  });
  await check('Lựa chọn nhà thầu: căn cứ gõ tay được in đủ, đúng thứ tự, giữ gạch đầu dòng của mẫu', async () => {
    const { generateContractorSelectionDocx } = await import('../../src/contractor-selection/lcnt-docx-generator');
    const canCu = ['Quyết định gõ tay A', 'Căn cứ Hợp đồng gõ tay B;'].map((citationSnapshot) => ({ legalDocumentId: null, source: 'MANUAL', citationSnapshot }));
    for (const [method, step] of [['CHI_DINH_THAU', 'thu_moi_hoan_thien'], ['CHI_DINH_THAU', 'to_trinh_kqlcnt'], ['CHI_DINH_THAU', 'quyet_dinh_kqlcnt'], ['CHAO_HANG_CANH_TRANH', 'to_trinh_hsmt'], ['CHAO_HANG_CANH_TRANH', 'quyet_dinh_hsmt'], ['CHAO_HANG_CANH_TRANH', 'quyet_dinh_lcnt'], ['DAU_THAU_RONG_RAI', 'to_trinh_hsmt'], ['DAU_THAU_RONG_RAI', 'quyet_dinh_hsmt'], ['DAU_THAU_RONG_RAI', 'quyet_dinh_lcnt']] as Array<[any, string]>) {
      const lines = documentText(await generateContractorSelectionDocx(method, step, { CanCu: canCu })).map((line) => line.trim());
      const typed = lines.filter((line) => line.includes('gõ tay')).map((line) => line.replace(/^- /, ''));
      assert.ok(typed.length >= 2 && typed.length % 2 === 0, `${method}/${step}: ${JSON.stringify(typed)}`);
      assert.deepEqual(typed.slice(0, 2), ['Căn cứ Quyết định gõ tay A;', 'Căn cứ Hợp đồng gõ tay B;'], `${method}/${step}`);
    }
  });

  await check('Lựa chọn nhà thầu: căn cứ mẫu đã viết sẵn không bị in hai lần', async () => {
    const { generateContractorSelectionDocx } = await import('../../src/contractor-selection/lcnt-docx-generator');
    const canCu = ['Luật Đấu thầu số 22/2023/QH15 ngày 23/6/2023', 'Nghị định số 999/2026/NĐ-CP', 'Căn cứ gõ tay không số hiệu'];
    for (const step of ['thu_moi_hoan_thien', 'to_trinh_kqlcnt', 'quyet_dinh_kqlcnt']) {
      const count = async (list: string[], text: string) => documentText(await generateContractorSelectionDocx('CHI_DINH_THAU', step, { CanCu: list })).filter((line) => line.includes(text)).length;
      assert.equal(await count(canCu, '22/2023/QH15'), await count([], '22/2023/QH15'), step);
      assert.equal(await count(canCu, '999/2026/NĐ-CP'), 1, step);
      assert.equal(await count(canCu, 'gõ tay không số hiệu'), 1, step);
    }
  });

  await check('Đọc số thành chữ: giao diện và máy chủ giống nhau, không thừa chữ "lẻ"', async () => {
    const [{ numberToVietnameseWords }, { numberToVietnameseMoney }] = await Promise.all([import('../../../frontend/src/lib/format-utils'), import('../../src/utils/docx-template-renderer')]);
    assert.equal(numberToVietnameseWords('1.500.000.000'), 'Một tỷ năm trăm triệu đồng');
    assert.equal(numberToVietnameseWords(5_000_000), 'Năm triệu đồng');
    const samples = [1, 9, 10, 15, 21, 105, 1_005, 99_999_999, 100_000_000, 1_000_000_001, 12_345_678_901];
    for (let i = 0, n = 7; i < 3_000; i += 1) { n = (n * 48_271) % 2_147_483_647; samples.push(n, n * 97, n % 100_000); }
    for (const n of samples) if (n) assert.equal(numberToVietnameseWords(n), numberToVietnameseMoney(n), String(n));
  });

  await check('Mọi mẫu Word đang có đều dựng được bản xem nhanh và không lộ ký hiệu nội bộ', async () => {
    const [{ renderDocxTemplate, placeholderSources }, { withFieldMarks }, { toLivePreview }, { readdirSync }, { join }] = await Promise.all([import('../../src/utils/docx-template-renderer'), import('../../src/utils/field-marks'), import('../../src/workflow-engine/docx/live-preview'), import('node:fs'), import('node:path')]);
    const root = process.env.FILEMAU_PATH!;
    const files = (readdirSync(root, { recursive: true }) as string[]).filter((name) => /\.docx$/.test(name));
    assert.ok(files.length > 30, `Chỉ thấy ${files.length} mẫu`);
    for (const name of files) {
      const live = toLivePreview(await withFieldMarks(() => renderDocxTemplate(join(root, name), {})), placeholderSources);
      assert.ok(live.blocks.length && !MARKS.test(JSON.stringify(live)), name);
    }
  });
  await h.close();
  finish();
}
main().then(() => process.exit(process.exitCode || 0), (error) => { console.error(error); process.exit(1); });
