import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { drive, presetWorkflow } from './autofill';
import { AUTHOR, cast } from './estimate';
import { check, finish, PACKAGES, PDF } from './fixtures';
import { boot } from './harness';

async function main() {
  const h = await boot('downstream');
  const { admin, author, reviewer, approver, outsider, project } = await cast(h);
  const people = { author, reviewer, approver };
  const key = () => ({ 'Idempotency-Key': randomUUID() });
  let estimate: any; let plan: any; const selection: Record<string, any> = {};
  const estimateValues = { goiThau: PACKAGES };
  const methods: Record<string, string> = { P1: 'CHI_DINH_THAU', P2: 'CHAO_HANG_CANH_TRANH', P3: 'DAU_THAU_RONG_RAI' };
  const planRows = (rows: any[]) => rows.map((row) => ({ ...row, nguonVon: 'NSNN', hinhThuc: methods[row.id], phuongThuc: 'Một túi', thoiGianToChuc: '30 ngày', batDauToChuc: 'Quý I/2027', loaiHopDong: 'Trọn gói', thoiGianThucHien: '60 ngày', loaiGoi: 'GOI_THAU_TU_VAN' }));

  await check('5A–5F phát hành toàn bộ quy trình trên CSDL thử với quyết định giả định', async () => {
    for (const code of ['DU_TOAN', 'KHLCNT', 'CDT_SO_DO', 'CHCT', 'DTRR', 'TT_TU_VAN', 'TT_PHI_TU_VAN', 'TT_TRIEN_KHAI', 'DAT_SACH', 'NHA_THAU']) await h.activate(admin, (await presetWorkflow(h, admin, code)).release.id);
    await h.flag(admin, 'CREATE', true);
    await h.flag(admin, 'CREATE', true, { workspace: 'CONTRACTOR' });
  });
  await check('T15 5A nguồn chưa duyệt không chọn được; đã duyệt thì KHLCNT nhận đúng gói, dòng khóa', async () => {
    const draft = await h.create(author, { projectId: project.id, caseType: 'ESTIMATE' });
    await h.fails(422, 'SOURCE_NOT_APPROVED', author, 'POST', '/v2/cases', { workspace: 'INVESTOR', projectId: project.id, caseType: 'PLAN', sourceType: 'ESTIMATE', sourceId: draft.id }, key());
    estimate = await drive(h, people, draft.id, estimateValues);
    const options = await h.ok(author, 'GET', `/v2/case-options?projectId=${project.id}`);
    assert.deepEqual(options.find((item: any) => item.caseType === 'PLAN').sources.map((item: any) => item.sourceId), [estimate.id]);
    plan = await h.create(author, { projectId: project.id, caseType: 'PLAN', sourceType: 'ESTIMATE', sourceId: estimate.id });
    const view = await h.current(author, plan.id);
    assert.deepEqual(view.data.goiThau.map((row: any) => [row.id, row.ten, row.giaDuToan]), PACKAGES.map((row) => [row.id, row.ten, row.giaDuToan]));
    await drive(h, people, plan.id, {}, 'TO_TRINH');
    await assert.rejects(h.save(author, plan.id, { goiThau: planRows(view.data.goiThau).slice(0, 2) }), /không được thêm hoặc bỏ dòng/);
    await h.save(author, plan.id, { goiThau: planRows(view.data.goiThau).map((row) => ({ ...row, giaDuToan: 1 })) });
    assert.equal((await h.current(author, plan.id)).data.goiThau[0].giaDuToan, 120_000_000);
    await drive(h, people, plan.id, { coBaoCaoThamDinh: false });
    const legacy = await h.prisma.document.findFirstOrThrow({ where: { type: 'QD_KHLCNT' } });
    assert.equal(legacy.parentId, (await h.prisma.document.findFirstOrThrow({ where: { type: 'QD_DUTOAN' } })).id);
  });
  await check('T18 V02 ba gói ba hình thức độc lập; sai hình thức bị chặn; mở đồng thời chỉ một hồ sơ', async () => {
    const base = { workspace: 'INVESTOR', projectId: project.id, sourceType: 'PLAN', sourceId: plan.id };
    await h.fails(422, 'SOURCE_CONDITION', author, 'POST', '/v2/cases', { ...base, caseType: 'LCNT_DTRR', sourceRow: 'P1' }, key());
    const race = await Promise.all([1, 2, 3].map(() => h.call(author, 'POST', '/v2/cases', { ...base, caseType: 'LCNT_CDT', sourceRow: 'P1' }, key())));
    assert.deepEqual(race.map((reply) => reply.status).sort(), [201, 409, 409]);
    selection.P1 = race.find((reply) => reply.status === 201)!.body;
    selection.P2 = await h.create(author, { ...base, caseType: 'LCNT_CHCT', sourceRow: 'P2' });
    selection.P3 = await h.create(author, { ...base, caseType: 'LCNT_DTRR', sourceRow: 'P3' });
    assert.deepEqual(await Promise.all(['P1', 'P2', 'P3'].map(async (id) => (await h.current(author, selection[id].id)).data.giaDuToan)), [120_000_000, 230_000_000, 550_000_000]);
  });
  await check('T18 phân hệ LCNT hiện hành không mở trùng gói đang ở quy trình động, và ngược lại', async () => {
    const legacy = await h.prisma.document.findFirstOrThrow({ where: { type: 'QD_KHLCNT' } });
    await h.fails(409, 'DYNAMIC_EXISTS', author, 'POST', '/contractor-selection', { qdKhlcntId: legacy.id, packageId: 'P1', projectId: project.id });
    await h.act(author, selection.P1.id, 'CANCEL', { note: 'Chuyển thử sang hệ hiện hành' });
    const old = await h.ok(author, 'POST', '/contractor-selection', { qdKhlcntId: legacy.id, packageId: 'P1', projectId: project.id });
    assert.equal(old.procurementMethod, 'CHI_DINH_THAU');
    await h.fails(409, 'LEGACY_EXISTS', author, 'POST', '/v2/cases', { workspace: 'INVESTOR', projectId: project.id, sourceType: 'PLAN', sourceId: plan.id, caseType: 'LCNT_CDT', sourceRow: 'P1', reason: 'Làm lại' }, key());
    await h.prisma.procurementStep.deleteMany({ where: { contractorSelectionId: old.id } });
    await h.prisma.contractorSelection.delete({ where: { id: old.id } });
  });
  await check('5B chỉ định thầu theo sơ đồ: chỉ ghi đã gửi, có công văn đồng ý, hợp đồng phải xác nhận ký', async () => {
    const again = { workspace: 'INVESTOR', projectId: project.id, sourceType: 'PLAN', sourceId: plan.id, caseType: 'LCNT_CDT', sourceRow: 'P1' };
    await h.fails(422, 'REASON_REQUIRED', author, 'POST', '/v2/cases', again, key());
    selection.P1 = await h.create(author, { ...again, reason: 'Mở lại sau khi hủy lần một' });
    await drive(h, people, selection.P1.id, {}, 'KY_HOP_DONG');
    assert.equal((await h.current(author, selection.P1.id)).attempt, 2);
    await h.save(author, selection.P1.id, { daKyHopDong: false });
    await h.upload(author, selection.P1.id, 'CDT_HD_DA_KY', PDF, 'hd.pdf');
    assert.equal((await h.refuse(422, 'FIELD_REQUIRED', author, selection.P1.id, 'COMPLETE')).fieldKey, 'daKyHopDong');
    await h.fails(422, 'SOURCE_NOT_APPROVED', author, 'POST', '/v2/cases', { workspace: 'INVESTOR', projectId: project.id, caseType: 'PAYMENT_TV', sourceType: 'LCNT_CDT', sourceId: selection.P1.id }, key());
    await h.save(author, selection.P1.id, { daKyHopDong: true });
    assert.equal((await h.act(author, selection.P1.id, 'COMPLETE')).outcome, 'SUCCESS');
  });
  await check('T19 5C ĐTRR: hai vòng duyệt, thiếu biên bản mở thầu bị chặn, phần đã duyệt khóa lại', async () => {
    const id = selection.P3.id;
    await drive(h, people, id, { thamDinhHsmt: false, thamDinhHsmtLyDo: 'Không thuộc diện thẩm định riêng' }, 'C06');
    const view = await h.current(author, id);
    assert.equal(view.steps.find((step: any) => step.key === 'C04').status, 'SKIPPED');
    await assert.rejects(h.save(author, id, { soQDHsmt: 'đổi sau duyệt' }), /không được sửa/);
    await h.save(author, id, { maTbmt: 'IB01', dongThau: '2027-03-01T09:00:00+07:00', moThau: '2027-03-01T09:30:00+07:00', coBienBanMoThau: true });
    await h.upload(author, id, 'C06_DANG_TAI', PDF, 'dang.pdf');
    assert.match((await h.refuse(422, 'ATTACHMENT_REQUIRED', author, id, 'COMPLETE')).message, /mở thầu/);
    await h.upload(author, id, 'C06_MO_THAU', PDF, 'mo.pdf');
    const done = await drive(h, people, id, { ketQua: 'TRUNG', thamDinhKetQua: true, tenNhaThau: 'Công ty Thử', giaDuThau: 540_000_000, giaTrungThau: 530_000_000, giaHopDong: 530_000_000, loaiGoi: 'GOI_THAU_TRIEN_KHAI' });
    assert.equal(done.outcome, 'SUCCESS');
    assert.equal(await h.prisma.wfBundle.count({ where: { caseId: id } }), 2);
  });
  await check('T18 T19 hủy CHCT có duyệt: không có hợp đồng, mở lại cần lý do, hai gói khác nguyên', async () => {
    const id = selection.P2.id;
    const done = await drive(h, people, id, { ketQua: 'HUY', lyDoHuy: 'Không có nhà thầu đạt' });
    assert.deepEqual([done.status, done.outcome], ['COMPLETED', 'FAILED']);
    assert.ok(!done.artifacts.some((item: any) => item.code === 'CHCT_HD'));
    await h.fails(422, 'SOURCE_NOT_APPROVED', author, 'POST', '/v2/cases', { workspace: 'INVESTOR', projectId: project.id, caseType: 'PAYMENT_TV', sourceType: 'LCNT_CHCT', sourceId: id }, key());
    const next = await h.create(author, { projectId: project.id, sourceType: 'PLAN', sourceId: plan.id, caseType: 'LCNT_CHCT', sourceRow: 'P2', reason: 'Quyết định cho làm lại số 5' });
    assert.notEqual(next.id, id);
    assert.equal((await h.current(author, next.id)).attempt, 2);
    assert.ok((await h.ok(author, 'GET', `/v2/cases/${next.id}/history`)).related.some((item: any) => item.id === id));
    for (const other of ['P1', 'P3']) assert.equal((await h.current(author, selection[other].id)).outcome, 'SUCCESS');
  });
  await check('T21 T20 5D thanh toán: đúng loại gói, hai đợt không lẫn, lũy kế, nhật ký sớm, bỏ đào tạo', async () => {
    const pay = (caseType: string, sourceType: string, sourceId: string, cycle: number) => ({ workspace: 'INVESTOR', projectId: project.id, caseType, sourceType, sourceId, cycle });
    await h.fails(422, 'SOURCE_CONDITION', author, 'POST', '/v2/cases', pay('PAYMENT_TK', 'LCNT_CDT', selection.P1.id, 1), key());
    const first = await h.create(author, pay('PAYMENT_TK', 'LCNT_DTRR', selection.P3.id, 1));
    await h.fails(409, 'CASE_EXISTS', author, 'POST', '/v2/cases', pay('PAYMENT_TK', 'LCNT_DTRR', selection.P3.id, 1), key());
    await h.upload(author, first.id, 'TK09_CONG_TAC', PDF, 'nhat-ky-1.pdf');
    await h.upload(author, first.id, 'TK09_CONG_TAC', PDF, 'nhat-ky-2.pdf');
    await assert.rejects(h.upload(author, first.id, 'TK01_TIEN_DO_SAI', PDF, 'x.pdf'));
    const done = await drive(h, people, first.id, { coDaoTao: false, giaTriTruocThue: 200_000_000, thueSuat: '10', luyKeTruoc: 0 });
    assert.equal(done.steps.find((step: any) => step.key === 'TK07').status, 'SKIPPED');
    assert.deepEqual([done.data.giaHopDong, done.data.giaTriKyNay, done.data.conPhaiTra], [530_000_000, 220_000_000, 310_000_000]);
    assert.equal(done.artifacts.filter((item: any) => item.code === 'TK09_CONG_TAC').length, 2);
    const second = await h.create(author, pay('PAYMENT_TK', 'LCNT_DTRR', selection.P3.id, 2));
    const view = await h.current(author, second.id);
    assert.equal(view.data.dot, 2);
    assert.equal(view.artifacts.length, 0);
    assert.equal(view.data.giaTriTruocThue, null);
  });
  await check('T26 5E sách: chưa xong Đặt sách thì chặn dự toán; xong thì mở được ở cả hai hệ', async () => {
    const books = await h.prisma.project.create({ data: { tenDuAn: 'Sách thử', procurementType: 'THAU_SACH', createdBy: author.id, members: { create: { userId: author.id, role: 'OWNER', addedBy: author.id } } } });
    await h.fails(422, 'BOOK_REQUIRED', author, 'POST', '/v2/cases', { workspace: 'INVESTOR', projectId: books.id, caseType: 'ESTIMATE' }, key());
    const book = await h.create(author, { projectId: books.id, caseType: 'BOOK' });
    assert.equal((await drive(h, people, book.id)).outcome, 'SUCCESS');
    assert.ok((await h.create(author, { projectId: books.id, caseType: 'ESTIMATE' })).id);
  });
  await check('T26 5F nhà thầu: trượt kết thúc không có hợp đồng, trúng có hợp đồng, không lẫn quyền', async () => {
    const bidder = await h.user('Nhà thầu T', [], { isContractor: true });
    const rival = await h.user('Nhà thầu V', [], { isContractor: true });
    const own = { author: bidder, reviewer, approver };
    const open = (as: any) => h.ok(as, 'POST', '/v2/cases', { workspace: 'CONTRACTOR', caseType: 'BID' }, key());
    await h.fails(404, null, outsider, 'POST', '/v2/cases', { workspace: 'CONTRACTOR', caseType: 'BID' }, key());
    const lost = await drive(h, own, (await open(bidder)).id, { ketQua: 'LOST' });
    assert.deepEqual([lost.outcome, lost.artifacts.some((item: any) => item.code === 'BID_HD')], ['FAILED', false]);
    const won = await drive(h, own, (await open(bidder)).id, { ketQua: 'WON' });
    assert.deepEqual([won.outcome, won.artifacts.some((item: any) => item.code === 'BID_HD')], ['SUCCESS', true]);
    for (const other of [rival, author]) await h.fails(404, 'NOT_FOUND', other, 'GET', `/v2/cases/${won.id}/current`);
    await h.fails(404, 'NOT_FOUND', bidder, 'GET', `/v2/cases/${estimate.id}/current`);
    assert.equal((await h.ok(bidder, 'GET', '/v2/cases')).total, 2);
  });
  await check('Trường nhạy cảm bị che với người theo dõi; thành viên không có quyền thì không mở được', async () => {
    const [member, plain] = [await h.user('Người theo dõi G', [...AUTHOR, 'dossier:monitor']), await h.user('Thành viên G', AUTHOR)];
    await h.prisma.projectMember.create({ data: { projectId: project.id, userId: plain.id, role: 'MEMBER', addedBy: author.id } });
    await h.fails(404, null, plain, 'GET', `/v2/cases/${selection.P3.id}/current`);
    await h.prisma.projectMember.create({ data: { projectId: project.id, userId: member.id, role: 'MEMBER', addedBy: author.id } });
    const view = await h.current(member, selection.P3.id);
    assert.equal(view.data.taiKhoanNhaThau, '••••••');
    assert.equal(view.data.tenNhaThau, 'Công ty Thử');
    assert.deepEqual(view.actions, []);
  });
  await h.close();
  finish();
}
main().then(() => process.exit(process.exitCode || 0), (error) => { console.error(error); process.exit(1); });
