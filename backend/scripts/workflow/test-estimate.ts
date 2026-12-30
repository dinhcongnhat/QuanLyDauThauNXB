import * as assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { documentText } from '../../src/workflow-engine/docx/docx-template';
import { approve, cast, draftEstimate, estimateWorkflow, FORM1, FORM2, FORM3 } from './estimate';
import { ANNEX, check, DT01, docx, finish, p, PACKAGES, PDF } from './fixtures';
import { boot } from './harness';

const sha = (buffer: Buffer) => createHash('sha256').update(buffer).digest('hex');

async function main() {
  const h = await boot('estimate');
  const { admin, author, reviewer, approver, outsider, project } = await cast(h);
  const base = { projectId: project.id, caseType: 'ESTIMATE' };
  let workflowId = ''; let v1: any; let main = ''; let approved: any;

  await check('Cờ mặc định tắt: hồ sơ mới bị từ chối, giao diện quản trị chỉ mở cho quản trị viên', async () => {
    assert.equal(await h.prisma.wfFlag.count(), 0);
    await h.fails(409, 'FEATURE_OFF', author, 'POST', '/v2/cases', { workspace: 'INVESTOR', ...base }, { 'Idempotency-Key': randomUUID() });
    await h.fails(403, 'FEATURE_OFF', author, 'GET', '/v2/admin/workflows');
    assert.deepEqual(await h.ok(author, 'GET', '/v2/capabilities'), { admin: false, permissions: [], create: false, contractor: false, short: { ready: false, create: false, enable: false }, monitor: false, full: { open: false, types: [] } });
  });
  await check('Phát hành bị chặn khi còn câu hỏi nghiệp vụ hoặc biến chưa có nguồn', async () => {
    const preset = await h.ok(admin, 'POST', '/v2/admin/workflows', { code: 'NHAP_THU', presetCode: 'DU_TOAN' });
    const error = await h.fails(422, 'RELEASE_INVALID', admin, 'POST', '/v2/admin/releases', { workflowId: preset.id, note: 'thử' }, { 'If-Match': '"1"' });
    const codes = error.issues.map((issue: any) => issue.code);
    assert.ok(codes.includes('BUSINESS_DECISION_PENDING') && codes.includes('TEMPLATE_MISSING'));
  });
  await check('P4 dựng quy trình từ bộ khởi tạo và ba mẫu, phát hành, đưa vào dùng', async () => {
    workflowId = await estimateWorkflow(h, admin);
    const report = await h.ok(admin, 'POST', `/v2/admin/workflows/${workflowId}/validate`);
    assert.deepEqual(report.issues.filter((issue: any) => issue.level === 'error'), []);
    v1 = await h.publish(admin, workflowId);
    await h.activate(admin, v1.id);
    await h.flag(admin, 'CREATE', true, { caseType: 'ESTIMATE' });
  });
  await check('T07 mô phỏng không sinh hồ sơ, việc, thông báo', async () => {
    const result = await h.ok(admin, 'POST', `/v2/admin/workflows/${workflowId}/simulate`, { data: { ...FORM1, ...FORM2, ...FORM3 } });
    assert.deepEqual(result.steps.map((step: any) => step.key), ['PHIEU', 'TO_TRINH', 'QUYET_DINH', 'THAM_DINH', 'DUYET_CUOI', 'HOAN_TAT']);
    assert.equal(result.data.tongGia, 900_000_000);
    assert.deepEqual([await h.prisma.wfCase.count(), await h.prisma.wfTask.count(), await h.prisma.wfOutbox.count(), await h.prisma.notification.count()], [0, 0, 0, 0]);
  });
  await check('T12 mở hồ sơ: cùng khóa trả kết quả cũ, cùng khóa khác nội dung bị 409', async () => {
    const key = randomUUID();
    const first = await h.create(author, base, key);
    const second = await h.create(author, base, key);
    assert.equal(first.id, second.id);
    assert.equal(second.replayed, true);
    await h.fails(409, 'IDEMPOTENCY_KEY_REUSED', author, 'POST', '/v2/cases', { workspace: 'INVESTOR', ...base, title: 'Khác' }, { 'Idempotency-Key': key });
    main = first.id;
  });
  await check('T13 người ngoài phạm vi nhận 404 ở mọi đường, không thấy tên hay số đếm', async () => {
    for (const path of ['current', 'history', 'recipients?stepKey=THAM_DINH', 'preview/DT01']) await h.fails(404, 'NOT_FOUND', outsider, 'GET', `/v2/cases/${main}/${path}`);
    assert.equal((await h.ok(outsider, 'GET', '/v2/cases')).total, 0);
    await h.fails(404, null, outsider, 'POST', '/v2/cases', { workspace: 'INVESTOR', ...base }, { 'Idempotency-Key': randomUUID() });
    await h.fails(404, null, outsider, 'GET', `/v2/case-options?projectId=${project.id}`);
  });
  await check('T05 bước đầu chặn 0 gói; lưu ba gói tính 900 triệu; bỏ P2 còn 670 triệu; đổi thứ tự giữ ID', async () => {
    await h.save(author, main, { ...FORM1, goiThau: [] });
    const error = await h.refuse(422, 'FIELD_REQUIRED', author, main, 'COMPLETE');
    assert.equal(error.fieldKey, 'goiThau');
    await h.save(author, main, { goiThau: PACKAGES });
    assert.equal((await h.current(author, main)).data.tongGia, 900_000_000);
    await h.save(author, main, { goiThau: [PACKAGES[2], PACKAGES[0]] });
    const view = await h.current(author, main);
    assert.equal(view.data.tongGia, 670_000_000);
    assert.deepEqual(view.data.goiThau.map((row: any) => row.id), ['P3', 'P1']);
    await h.save(author, main, { goiThau: PACKAGES });
  });
  await check('T12 hai người lưu cùng phiên bản: một thắng, một nhận 409', async () => {
    const { revision } = await h.current(author, main);
    const replies = await Promise.all(['Ông X', 'Ông Y'].map((name) => h.call(author, 'PATCH', `/v2/cases/${main}/data`, { changes: { thuTruong: name } }, { 'If-Match': `"${revision}"` })));
    assert.deepEqual(replies.map((reply) => reply.status).sort(), [200, 409]);
    await h.save(author, main, { thuTruong: FORM1.thuTruong });
  });
  await check('Trường chỉ đọc, trường tính và trường lạ bị máy chủ từ chối', async () => {
    const { revision } = await h.current(author, main);
    for (const changes of [{ tongGia: 1 }, { tenDuAn: 'X' }, { soQuyetDinh: '1' }, { laLung: 1 }, { __proto__x: 1 }]) await h.fails(403, 'FIELD_NOT_EDITABLE', author, 'PATCH', `/v2/cases/${main}/data`, { changes }, { 'If-Match': `"${revision}"` });
    await h.fails(422, 'FIELD_INVALID', author, 'PATCH', `/v2/cases/${main}/data`, { changes: { ngayPhieu: '2027-02-31' } }, { 'If-Match': `"${revision}"` });
  });
  await check('T06 thiếu khái toán bị chặn; tệp sai loại và sai nội dung bị chặn', async () => {
    await h.act(author, main, 'COMPLETE');
    await h.save(author, main, FORM2);
    assert.equal((await h.refuse(422, 'FIELD_REQUIRED', author, main, 'COMPLETE')).fieldKey, 'khaiToan');
    const { revision } = await h.current(author, main);
    await h.fails(422, 'FILE_TYPE', author, 'POST', `/v2/cases/${main}/files/khaiToan`, h.file(PDF, 'a.pdf'), { 'If-Match': `"${revision}"` });
    await h.fails(422, 'FILE_CONTENT', author, 'POST', `/v2/cases/${main}/files/khaiToan`, h.file(PDF, 'a.docx'), { 'If-Match': `"${revision}"` });
    await h.upload(author, main, 'khaiToan', ANNEX('BẢN MỘT'), 'Khái toán.docx');
    await h.act(author, main, 'COMPLETE');
    await h.save(author, main, FORM3);
    await h.act(author, main, 'COMPLETE');
  });
  const textOf = async (as: any, id: string, code: string) => { const artifact = (await h.current(as, id)).artifacts.find((item: any) => item.code === code); return documentText((await h.call(as, 'GET', `/v2/artifacts/${artifact.id}/download`)).buffer); };
  await check('T06 DT02 và DT03 ghép đúng phụ lục, không in đường dẫn; thay phụ lục thì cả hai cần dựng lại', async () => {
    for (const code of ['DT02', 'DT03']) {
      const text = await textOf(author, main, code);
      assert.ok(text.includes('PHỤ LỤC BẢN MỘT'), code);
      assert.ok(!text.join(' ').includes('workflow/') && !text.join(' ').includes('SLOT') && !text.join(' ').includes('{{'));
    }
    await h.upload(author, main, 'khaiToan', ANNEX('BẢN HAI'), 'Khái toán.docx');
    const view = await h.current(author, main);
    assert.deepEqual(view.steps.flatMap((step: any) => step.documents).filter((item: any) => item.stale).map((item: any) => item.code).sort(), ['DT02', 'DT03']);
  });
  await check('T13 người lập không tự duyệt; người nhận không đủ quyền bị từ chối', async () => {
    await h.refuse(422, 'RECIPIENT_REQUIRED', author, main, 'SUBMIT');
    await h.refuse(422, 'SELF_APPROVAL', author, main, 'SUBMIT', { recipientId: author.id });
    await h.refuse(422, 'RECIPIENT_INVALID', author, main, 'SUBMIT', { recipientId: outsider.id });
    const people = await h.ok(author, 'GET', `/v2/cases/${main}/recipients?stepKey=THAM_DINH`);
    assert.ok(people.some((item: any) => item.id === reviewer.id) && !people.some((item: any) => [author.id, outsider.id].includes(item.id)));
  });
  await check('T06 trình tự dựng lại tài liệu cũ, bộ chứa đúng phụ lục mới', async () => {
    await h.act(author, main, 'SUBMIT', { recipientId: reviewer.id });
    assert.ok((await textOf(reviewer, main, 'DT03')).includes('PHỤ LỤC BẢN HAI'));
    const history = await h.ok(author, 'GET', `/v2/cases/${main}/history`);
    assert.deepEqual(history.bundles[0].items.items.map((item: any) => item.code), ['DT01', 'khaiToan', 'DT02', 'DT03']);
    await h.fails(403, 'FIELD_NOT_EDITABLE', author, 'PATCH', `/v2/cases/${main}/data`, { changes: { thuyetMinh: 'lén sửa' } }, { 'If-Match': `"${(await h.current(author, main)).revision}"` });
  });
  await check('T09 thẩm định chỉ sửa trường được phép, tạo bộ mới, bản đã gửi giữ nguyên', async () => {
    const before = await h.ok(reviewer, 'GET', `/v2/cases/${main}/history`);
    await h.refuse(403, 'FIELD_NOT_EDITABLE', reviewer, main, 'UPDATE_FORM', { changes: { soQuyetDinh: '99' } });
    await h.refuse(422, 'ACTION_NOT_ALLOWED', reviewer, main, 'FINAL_APPROVE');
    await h.act(reviewer, main, 'UPDATE_FORM', { changes: { thuyetMinh: 'Đầu tư hạ tầng, thẩm định bổ sung' }, note: 'Làm rõ' });
    const after = await h.ok(reviewer, 'GET', `/v2/cases/${main}/history`);
    assert.equal(after.bundles.length, 2);
    assert.deepEqual(after.bundles[0], before.bundles[0]);
    const old = before.bundles[0].items.items.find((item: any) => item.code === 'DT02');
    const reply = await h.call(reviewer, 'GET', `/v2/artifacts/${old.artifactId}/download`);
    assert.equal(sha(reply.buffer), old.sha256);
    assert.ok(!documentText(reply.buffer).join(' ').includes('thẩm định bổ sung'));
    assert.ok((await textOf(reviewer, main, 'DT02')).join(' ').includes('thẩm định bổ sung'));
  });
  await check('T10 chuyển → thu hồi → gửi lại → từ chối → trả → sửa → gửi lại → duyệt', async () => {
    await h.act(reviewer, main, 'FORWARD', { recipientId: approver.id });
    await h.act(author, main, 'RECALL', { note: 'Thu hồi để bổ sung' });
    await h.fails(409, null, approver, 'POST', `/v2/cases/${main}/actions`, { action: 'FINAL_APPROVE' }, { 'If-Match': '"999"', 'Idempotency-Key': randomUUID() });
    assert.equal((await h.current(author, main)).status, 'REWORK');
    await h.act(author, main, 'RESUBMIT', { recipientId: reviewer.id });
    await h.act(reviewer, main, 'FORWARD', { recipientId: approver.id });
    await h.refuse(400, 'REASON_REQUIRED', approver, main, 'REJECT');
    await h.act(approver, main, 'REJECT', { note: 'Thiếu thuyết minh nguồn vốn' });
    assert.equal((await h.current(reviewer, main)).task.assignee, reviewer.name);
    await h.refuse(422, 'RETURN_REQUIRED', reviewer, main, 'FORWARD', { recipientId: approver.id });
    await h.act(reviewer, main, 'RETURN', { note: 'Bổ sung theo ý kiến duyệt cuối' });
    await h.save(author, main, { nguonVon: 'Ngân sách nhà nước năm 2027' });
    await h.act(author, main, 'RESUBMIT', { recipientId: reviewer.id });
    await h.act(reviewer, main, 'FORWARD', { recipientId: approver.id });
    const history = await h.ok(author, 'GET', `/v2/cases/${main}/history`);
    assert.deepEqual(history.events.map((event: any) => event.action).filter((action: string) => !['SAVE_DATA', 'ATTACH', 'COMPLETE', 'CREATE', 'RENDER'].includes(action)), ['SUBMIT', 'UPDATE_FORM', 'FORWARD', 'RECALL', 'RESUBMIT', 'FORWARD', 'REJECT', 'RETURN', 'RESUBMIT', 'FORWARD']);
    assert.ok(history.events.some((event: any) => event.reason === 'Thiếu thuyết minh nguồn vốn'));
    assert.equal(history.tasks.filter((task: any) => task.status === 'PENDING').length, 1);
  });
  await check('T12 duyệt và thu hồi đồng thời chỉ một lệnh thắng; duyệt lặp không nhân đôi văn bản và thông báo', async () => {
    const [mine, theirs] = await Promise.all([h.body(author, main, 'RECALL'), h.body(approver, main, 'FINAL_APPROVE')]);
    const key = randomUUID();
    const send = (as: any, item: any, id: string) => h.call(as, 'POST', `/v2/cases/${main}/actions`, item.payload, { 'If-Match': `"${item.revision}"`, 'Idempotency-Key': id });
    const replies = await Promise.all([send(author, mine, randomUUID()), send(approver, theirs, key)]);
    assert.deepEqual(replies.map((reply) => reply.status).sort(), [200, 409]);
    if (replies[0].status === 200) { await h.act(author, main, 'RESUBMIT', { recipientId: reviewer.id }); await h.act(reviewer, main, 'FORWARD', { recipientId: approver.id }); approved = await h.act(approver, main, 'FINAL_APPROVE', {}, `${key}-2`); }
    else { approved = replies[1].body; assert.equal((await send(approver, theirs, key)).body.replayed, true); }
    assert.equal(approved.state, 'COMPLETED');
    assert.deepEqual(await h.prisma.document.groupBy({ by: ['type'], _count: true, orderBy: { type: 'asc' } }), [{ type: 'TT_DUTOAN', _count: 1 }, { type: 'QD_DUTOAN', _count: 1 }]);
    await h.outbox.drain();
    const first = await h.prisma.notification.count();
    await h.outbox.drain();
    assert.equal(await h.prisma.notification.count(), first);
    const events = await h.prisma.notification.findMany();
    assert.equal(new Set(events.map((item) => (item.metadata as any).workflowEvent)).size, events.length);
    assert.ok(events.every((item) => item.link === `/dashboard/ho-so-quy-trinh/${main}`));
  });
  await check('T16 đổi tên người dùng, dự án, mẫu sau phê duyệt: tải lại cùng mã băm', async () => {
    const list = (await h.current(author, main)).artifacts;
    const before = await Promise.all(list.map((item: any) => h.call(author, 'GET', `/v2/artifacts/${item.id}/download`)));
    await h.prisma.user.update({ where: { id: author.id }, data: { name: 'Tên mới' } });
    await h.prisma.project.update({ where: { id: project.id }, data: { tenDuAn: 'Dự án đã đổi tên' } });
    await h.template(admin, 'DT01', DT01('Mẫu mới'));
    const after = await Promise.all(list.map((item: any) => h.call(author, 'GET', `/v2/artifacts/${item.id}/download`)));
    after.forEach((reply, index) => { assert.equal(sha(reply.buffer), list[index].sha256); assert.equal(sha(reply.buffer), sha(before[index].buffer)); assert.equal(reply.headers.get('x-content-sha256'), list[index].sha256); });
    const view = await h.current(author, main);
    assert.equal(view.data.nguoiSoan, 'Người lập A');
    assert.equal(view.data.tenDuAn, 'Dự án thử thiết bị');
  });
  await check('T15 văn bản cũ nhận đúng quyết định đã duyệt và trả đúng tệp đã chốt', async () => {
    const decision = await h.prisma.document.findFirstOrThrow({ where: { type: 'QD_DUTOAN' } });
    assert.equal(decision.status, 'APPROVED');
    const data = decision.data as any;
    assert.deepEqual(data.packages.map((item: any) => [item.id, item.GiaDuToanGoiThau]), PACKAGES.map((item) => [item.id, item.giaDuToan]));
    const file = await h.call(author, 'GET', `/documents/${decision.id}/download`);
    const artifact = (await h.current(author, main)).artifacts.find((item: any) => item.code === 'DT03');
    assert.equal(sha(file.buffer), artifact.sha256);
    await h.fails(409, 'WORKFLOW_DOCUMENT_LOCKED', author, 'POST', `/documents/${decision.id}/reopen`);
    const plan = await h.ok(author, 'POST', '/documents', { type: 'TT_KHLCNT', projectId: project.id, parentId: decision.id, data: { SoVanBan: '1' } });
    assert.equal(plan.data.packages.length, 3);
    const stock = await h.ok(author, 'GET', `/document-warehouse?projectId=${project.id}&limit=100`);
    assert.equal(stock.items.filter((item: any) => item.title.includes('Quyết định phê duyệt dự toán')).length, 1);
    assert.equal((await h.ok(outsider, 'GET', '/document-warehouse?limit=100')).pagination.total, 0);
  });
  await check('Hồ sơ đã duyệt không sửa, không xóa, kể cả ghi thẳng CSDL; dự án và người lập không xóa được', async () => {
    await h.refuse(409, 'CASE_CLOSED', author, main, 'RECALL');
    await assert.rejects(h.prisma.wfCase.update({ where: { id: main }, data: { title: 'x' } }), /WF_IMMUTABLE/);
    await assert.rejects(h.prisma.wfEvent.deleteMany({ where: { caseId: main } }), /WF_IMMUTABLE/);
    await assert.rejects(h.prisma.wfRelease.updateMany({ data: { note: 'x' } }), /WF_IMMUTABLE/);
    await assert.rejects(h.prisma.wfArtifact.updateMany({ where: { caseId: main }, data: { sha256: 'x' } }), /WF_IMMUTABLE/);
    await h.fails(400, null, author, 'DELETE', `/projects/${project.id}`);
    await h.fails(409, null, admin, 'DELETE', `/users/${reviewer.id}`);
  });
  await check('T13 người duyệt mất quyền sau khi giao: không thấy, không tải, không duyệt, số đếm về 0', async () => {
    const { id } = await h.create(author, base);
    await draftEstimate(h, author, id);
    await h.act(author, id, 'SUBMIT', { recipientId: reviewer.id });
    const { payload, revision } = await h.body(reviewer, id, 'RETURN', { note: 'x' });
    const artifact = (await h.current(reviewer, id)).artifacts[0];
    assert.equal((await h.ok(reviewer, 'GET', '/v2/cases?view=tasks')).total, 1);
    const grant = await h.prisma.userPermission.findFirstOrThrow({ where: { userId: reviewer.id } });
    await h.prisma.userPermission.delete({ where: { id: grant.id } });
    await h.fails(404, 'NOT_FOUND', reviewer, 'POST', `/v2/cases/${id}/actions`, payload, { 'If-Match': `"${revision}"`, 'Idempotency-Key': randomUUID() });
    await h.fails(404, 'NOT_FOUND', reviewer, 'GET', `/v2/artifacts/${artifact.id}/download`);
    assert.equal((await h.ok(reviewer, 'GET', '/v2/cases?view=tasks')).total, 0);
    await h.refuse(422, 'RECIPIENT_INVALID', admin, id, 'REASSIGN', { note: 'Người cũ mất quyền', recipientId: outsider.id });
    const other = await h.user('Thẩm định E', ['approval:review']);
    await h.act(admin, id, 'REASSIGN', { note: 'Người cũ mất quyền', recipientId: other.id });
    await h.act(other, id, 'RETURN', { note: 'Trả để hủy' });
    await h.act(author, id, 'CANCEL', { note: 'Kết thúc thử' });
    await h.prisma.userPermission.create({ data: { permId: grant.permId, userId: grant.userId } });
  });
  await check('T14 kho lỗi giữa chừng: giữ bản trước, không đưa bản lỗi vào bộ, thử lại được', async () => {
    const { id } = await h.create(author, base);
    await h.save(author, id, FORM1);
    const upload = h.minio.upload;
    (h.minio as any).upload = async () => { throw new Error('kho thử bị ngắt'); };
    const reply = await (async () => { const { payload, revision } = await h.body(author, id, 'COMPLETE'); return h.call(author, 'POST', `/v2/cases/${id}/actions`, payload, { 'If-Match': `"${revision}"`, 'Idempotency-Key': randomUUID() }); })();
    h.minio.upload = upload;
    assert.equal(reply.status, 500);
    assert.ok(!JSON.stringify(reply.body).includes('kho thử'));
    assert.equal((await h.current(author, id)).artifacts.length, 0);
    await h.act(author, id, 'COMPLETE');
    assert.equal((await h.current(author, id)).artifacts.length, 1);
  });
  await check('T14 dữ liệu đổi khi đang dựng: kết quả cũ về trễ không thành bản hiện hành', async () => {
    const { id } = await h.create(author, base);
    await h.save(author, id, FORM1);
    const { revision } = await h.current(author, id);
    const original = h.minio.upload.bind(h.minio);
    let release: () => void = () => undefined; let started: () => void = () => undefined;
    const waiting = new Promise<void>((resolve) => { release = resolve; }); const reached = new Promise<void>((resolve) => { started = resolve; });
    (h.minio as any).upload = async (...args: [string, Buffer, string]) => { started(); await waiting; return original(...args); };
    const slow = h.call(author, 'POST', `/v2/cases/${id}/render`, { stepKey: 'PHIEU' }, { 'If-Match': `"${revision}"` });
    await reached;
    await h.save(author, id, { thuTruong: 'Người mới' });
    release();
    assert.equal((await slow).status, 409);
    (h.minio as any).upload = original;
    assert.equal((await h.current(author, id)).artifacts.length, 0);
    await h.act(author, id, 'COMPLETE');
    assert.ok((await textOf(author, id, 'DT01')).join(' ').includes('Người mới'));
  });
  await check('Điều chỉnh hồ sơ đã duyệt: hồ sơ mới liên kết bản gốc, cần lý do, bản gốc nguyên vẹn', async () => {
    await h.fails(422, 'REASON_REQUIRED', author, 'POST', '/v2/cases', { workspace: 'INVESTOR', caseType: 'ESTIMATE', adjustsId: main }, { 'Idempotency-Key': randomUUID() });
    const { id } = await h.create(author, { caseType: 'ESTIMATE', adjustsId: main, reason: 'Điều chỉnh giá gói 2' });
    const view = await h.current(author, id);
    assert.equal(view.adjustsId, main);
    assert.equal(view.data.tongGia, 900_000_000);
    assert.equal(view.artifacts.length, 0);
    await h.fails(409, 'CASE_EXISTS', author, 'POST', '/v2/cases', { workspace: 'INVESTOR', caseType: 'ESTIMATE', adjustsId: main, reason: 'Lần hai' }, { 'Idempotency-Key': randomUUID() });
    assert.equal((await h.current(author, main)).status, 'COMPLETED');
  });
  await check('T11 nhánh duyệt trực tiếp: từ chối trả thẳng người lập, không sinh việc thẩm định', async () => {
    const copy = await h.ok(admin, 'POST', '/v2/admin/workflows', { code: 'DU_TOAN_TRUC_TIEP', releaseId: v1.id });
    await h.editDraft(admin, copy.id, (draft) => {
      delete draft.steps.THAM_DINH; draft.stepOrder = draft.stepOrder.filter((key: string) => key !== 'THAM_DINH');
      draft.steps.QUYET_DINH.next = [{ to: 'DUYET_CUOI' }]; Object.assign(draft.steps.DUYET_CUOI, { rejectTo: 'AUTHOR', returnTo: 'AUTHOR' });
    });
    const release = await h.publish(admin, copy.id);
    const second = await h.prisma.project.create({ data: { tenDuAn: 'Dự án trực tiếp', procurementType: 'THAU_THIET_BI', createdBy: author.id, members: { create: { userId: author.id, role: 'OWNER', addedBy: author.id } } } });
    await h.activate(admin, release.id, 'PROJECT', second.id);
    const { id } = await h.create(author, { caseType: 'ESTIMATE', projectId: second.id });
    await draftEstimate(h, author, id);
    await h.act(author, id, 'SUBMIT', { recipientId: approver.id });
    await h.act(approver, id, 'REJECT', { note: 'Sai căn cứ' });
    const view = await h.current(author, id);
    assert.equal(view.status, 'REWORK');
    assert.equal(await h.prisma.wfTask.count({ where: { caseId: id, kind: 'REVIEW' } }), 0);
    await h.act(author, id, 'RESUBMIT', { recipientId: approver.id });
    assert.equal((await h.act(approver, id, 'FINAL_APPROVE')).state, 'COMPLETED');
  });
  await check('T25 tắt cờ: hồ sơ mới bị chặn, hồ sơ đang chạy vẫn xử lý được; sách vẫn cần bước Đặt sách', async () => {
    const { id } = await h.create(author, base);
    const books = await h.prisma.project.create({ data: { tenDuAn: 'Dự án sách', procurementType: 'THAU_SACH', createdBy: author.id, members: { create: { userId: author.id, role: 'OWNER', addedBy: author.id } } } });
    await h.fails(422, 'BOOK_REQUIRED', author, 'POST', '/v2/cases', { workspace: 'INVESTOR', caseType: 'ESTIMATE', projectId: books.id }, { 'Idempotency-Key': randomUUID() });
    await h.flag(admin, 'CREATE', false, { caseType: 'ESTIMATE' });
    await h.fails(409, 'FEATURE_OFF', author, 'POST', '/v2/cases', { workspace: 'INVESTOR', ...base }, { 'Idempotency-Key': randomUUID() });
    await draftEstimate(h, author, id);
    assert.equal((await approve(h, author, reviewer, approver, id)).state, 'COMPLETED');
    await h.fails(400, null, author, 'POST', '/documents/create-du-toan-batch', { projectId: books.id, ttData: {}, qdData: {}, assignedTo: '' });
  });
  await h.close();
  finish();
}
main().then(() => process.exit(process.exitCode || 0), (error) => { console.error(error); process.exit(1); });
