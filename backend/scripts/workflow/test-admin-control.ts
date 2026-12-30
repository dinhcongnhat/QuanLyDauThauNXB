import * as assert from 'node:assert/strict';
import { drive } from './autofill';
import { check, docx, finish, p, PDF } from './fixtures';
import { boot, User } from './harness';
import { documentText } from '../../src/workflow-engine/docx/docx-template';

/** Quyền quản trị: sửa mẫu, hai luồng, bước linh hoạt, sửa tay văn bản và nhật ký vận hành. */
async function main() {
  const h = await boot('admin_control');
  const admin = await h.user('Quản trị', [], { role: 'ADMIN' });
  const maker = ['feature:projects', 'feature:book-procurement', 'feature:equipment-procurement', 'budget:create', 'budget:read', 'plan:create', 'lcnt:create', 'payment:create', 'doc:read', 'doc:create'];
  const author = await h.user('Người lập', maker);
  const other = await h.user('Người ngoài dự án', maker);
  const reviewer = await h.user('Người thẩm định', ['approval:review']);
  const approver = await h.user('Người phê duyệt', ['approval:final']);
  const people = { author, reviewer, approver };
  const project = (as: User, procurementType: string, tenDuAn: string) => h.ok(as, 'POST', '/projects', { tenDuAn, procurementType });
  const flows = async () => Object.fromEntries((await h.ok(admin, 'GET', '/v2/admin/flows')).map((flow: any) => [flow.code, flow]));
  const content = (as: User, id: string, artifactId: string) => h.ok(as, 'GET', `/v2/cases/${id}/files/${artifactId}/content`);
  const paragraph = (view: any, text: string) => { const found = Object.entries<any>(view.paragraphs).find(([, item]) => item.text.includes(text)); assert.ok(found, `Không thấy đoạn "${text}"`); return { id: found![0], text: found![1].text as string }; };

  await check('Chọn tệp là thấy ô cần điền, chưa lưu gì', async () => {
    const file = () => h.file(docx(p('Họ tên {{hoVaTen}}, ngày {{ngaySinh}}') + p('Số {{{so}}')), 'xem-truoc.docx');
    const before = await h.prisma.wfTemplateVersion.count();
    const seen = await h.call(admin, 'POST', '/v2/admin/templates/inspect', file());
    assert.equal(seen.status, 200, JSON.stringify(seen.body));
    for (const name of ['hoVaTen', 'ngaySinh']) assert.ok(seen.body.analysis.names.some((item: any) => item.name === name), name);
    assert.equal(seen.body.labels.hoVaTen, 'Họ và tên');
    assert.equal(seen.body.repairs, 1);
    assert.equal(await h.prisma.wfTemplateVersion.count(), before);
    assert.equal((await h.call(author, 'POST', '/v2/admin/templates/inspect', file())).status, 403);
  });
  await check('Tải mẫu lên: thấy ngay biến cần điền, lỗi ngoặc và chỗ sửa gợi ý; sửa tay thành phiên bản mới', async () => {
    const broken = docx(p('Họ tên: {{hoVaTen}}') + p('Số tiền: {{{soTien}} đồng') + p('Đơn vị {phongBan}') + p('Kính trình {{hoVaTen}}xem xét'));
    const first = await h.template(admin, 'MAU_THU', broken, 'Mẫu thử');
    const view = await h.ok(admin, 'GET', `/v2/admin/template-versions/${first.versionId}/content`);
    assert.equal(view.labels.hoVaTen, 'Họ và tên');
    assert.ok(view.analysis.names.some((item: any) => item.name === 'soTien') && view.analysis.issues.some((issue: any) => issue.code === 'TOKEN_FIXED'), 'Thừa một dấu ngoặc vẫn nhận đúng biến');
    const unclosed = await h.ok(admin, 'POST', '/v2/admin/templates/inspect', h.file(docx(p('Nơi nhận {{noiNhan')), 'thieu.docx'));
    assert.ok(unclosed.analysis.issues.some((issue: any) => issue.level === 'error'), 'Không đoán khi thiếu hẳn ngoặc đóng');
    assert.deepEqual(view.repairs.map((item: any) => item.after), ['Số tiền: {{soTien}} đồng', 'Đơn vị {{phongBan}}', 'Kính trình {{hoVaTen}} xem xét']);
    const title = paragraph(view, 'Họ tên');
    const edits = [...view.repairs.map((item: any) => ({ id: item.id, text: item.after })), { id: title.id, text: 'Họ và tên: {{hoVaTen}}, chức vụ {{chucVu}}', insertAfter: ['Ngày {{ngayKy}}'] }];
    await h.fails(403, null, author, 'POST', `/v2/admin/template-versions/${first.versionId}/edit`, { edits });
    const saved = await h.ok(admin, 'POST', `/v2/admin/template-versions/${first.versionId}/edit`, { edits });
    assert.equal(saved.version, 2);
    assert.deepEqual(saved.analysis.names.map((item: any) => item.name).sort(), ['chucVu', 'hoVaTen', 'ngayKy', 'phongBan', 'soTien']);
    assert.equal(saved.analysis.issues.filter((issue: any) => issue.level === 'error').length, 0);
    const old = await h.call(admin, 'GET', `/v2/admin/template-versions/${first.versionId}/file`);
    assert.ok(old.buffer.equals(broken), 'Bản tải lên phải giữ nguyên từng byte');
    await h.fails(422, 'EDIT_REJECTED', admin, 'POST', `/v2/admin/template-versions/${first.versionId}/edit`, { edits: [{ id: 'word/document.xml#999', text: 'x' }] });
    await h.fails(400, 'EDITS_EMPTY', admin, 'POST', `/v2/admin/template-versions/${first.versionId}/edit`, { edits: [{ id: title.id, text: title.text }] });
    await h.ok(admin, 'PATCH', `/v2/admin/templates/${first.templateId}`, { title: 'Mẫu đã đổi tên', retired: true });
    await h.fails(409, 'TEMPLATE_RETIRED', admin, 'POST', `/v2/admin/template-versions/${saved.versionId}/edit`, { edits });
  });

  const decisions = Object.fromEntries(['Q3', 'Q4', 'Q5', 'Q6', 'Q7', 'Q8'].map((id) => [id, 'Giả định của kiểm thử tự động']));
  await check('Bật luồng trên 100 triệu: phải xác nhận câu hỏi và nội dung viết sẵn, lỗi giữa chừng không mở gì', async () => {
    await h.fails(403, null, author, 'POST', '/v2/admin/flows/THAU_THIET_BI/enable', { decisions });
    const ask = await h.fails(422, 'FIXED_CONTENT_REVIEW', admin, 'POST', '/v2/admin/flows/THAU_THIET_BI/enable', { decisions });
    assert.ok(ask.details.items.some((item: any) => /2025/.test(item.message)));
    assert.ok(!ask.details.items.some((item: any) => /Thiếu khoảng trắng/.test(item.message)), 'Lỗi gõ phải được tự sửa ở phiên bản mới');
    await h.fails(400, 'DECISION_REQUIRED', admin, 'POST', '/v2/admin/flows/THAU_THIET_BI/enable', { reviewed: ask.details.reviewed });
    assert.equal((await flows()).THAU_THIET_BI.ready, false);
    assert.deepEqual((await h.ok(author, 'GET', '/v2/capabilities')).full.types, []);
    const on = await h.ok(admin, 'POST', '/v2/admin/flows/THAU_THIET_BI/enable', { decisions, reviewed: ask.details.reviewed });
    assert.equal(on.full.types.length, 8);
    const count = await h.prisma.wfRelease.count();
    await h.ok(admin, 'POST', '/v2/admin/flows/THAU_THIET_BI/enable', { decisions });
    assert.equal(await h.prisma.wfRelease.count(), count, 'Bật lại không tạo thêm bản');
    await h.ok(admin, 'POST', '/v2/admin/flows/DUOI_100TR/enable', {});
    const all = await flows();
    assert.ok(all.DUOI_100TR.complete && all.THAU_THIET_BI.complete);
    const original = await h.prisma.wfTemplateVersion.findMany({ where: { version: 1, template: { versions: { some: { version: 2 } } } } });
    assert.ok(original.length > 0 && original.every((item) => item.origin !== 'EDIT'), 'Mẫu gốc vẫn là phiên bản 1');
  });

  const big = await project(author, 'THAU_THIET_BI', 'Dự án trên 100 triệu');
  const values = { packages: undefined as any };
  let caseId = '';
  await check('Sửa tay văn bản: có dấu vết, giữ lại khi biểu mẫu đổi, báo chỗ không giữ được, làm lại từ mẫu được', async () => {
    const options = await h.ok(author, 'GET', `/v2/case-options?projectId=${big.id}`);
    assert.deepEqual(options.map((item: any) => item.caseType).filter((type: string) => type === 'ESTIMATE'), ['ESTIMATE']);
    caseId = (await h.create(author, { caseType: 'ESTIMATE', projectId: big.id })).id;
    const first = await h.current(author, caseId);
    const table = first.steps[0].fields.map((item: any) => first.fields[item.key]).find((field: any) => field.type === 'table');
    if (table) values.packages = [Object.fromEntries(Object.values<any>(table.columns).filter((column) => column.source.kind === 'INPUT').map((column) => [column.key, column.type === 'money' ? 150_000_000 : column.type === 'integer' ? 1 : `Thử ${column.label}`]))];
    const view = await drive(h, people, caseId, table ? { [table.key]: values.packages } : {}, first.steps.find((step: any) => step.type === 'REVIEW').key);
    const file = view.artifacts.find((item: any) => item.kind === 'RENDERED');
    const body = await content(author, caseId, file.id);
    assert.equal(body.editable, true);
    const target = Object.entries<any>(body.paragraphs).filter(([, item]) => /^[^\uFFFC]{25,}$/.test(item.text)).at(-1)!;
    const edit = (as: User, artifactId: string, edits: any, revision: number) => h.call(as, 'POST', `/v2/cases/${caseId}/files/${artifactId}/edit`, { edits, note: 'Chỉnh câu chữ' }, { 'If-Match': `"${revision}"` });
    assert.equal((await edit(other, file.id, [{ id: target[0], text: 'x' }], body.revision)).status, 404);
    assert.equal((await edit(approver, file.id, [{ id: target[0], text: 'x' }], body.revision)).status, 404);
    const saved = await edit(author, file.id, [{ id: target[0], text: `${target[1].text} (đã chỉnh tay)`, insertAfter: ['Đoạn thêm bằng tay.'] }], body.revision);
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.equal((await edit(author, file.id, [{ id: target[0], text: 'x' }], body.revision)).status, 409, 'Phiên bản cũ phải bị từ chối');
    let now = await h.current(author, caseId);
    let latest = now.artifacts.find((item: any) => item.code === file.code);
    assert.equal(latest.manualEdits, 2);
    const text = documentText((await h.call(author, 'GET', `/v2/artifacts/${latest.id}/download`)).buffer).map((item: any) => item.text ?? item).join('\n');
    assert.ok(text.includes('(đã chỉnh tay)') && text.includes('Đoạn thêm bằng tay.'));
    // Khung xem trước (người duyệt cũng đọc khung này) phải có chữ sửa tay và vẫn còn dấu ô nhập.
    const live = await h.ok(author, 'POST', `/v2/cases/${caseId}/live/${file.code}`, { changes: {} });
    const words = JSON.stringify(live.blocks).replace(/"\},\{"t":"|","[a-z]":[^{}]*\},\{"t":"/g, '');
    assert.ok(words.includes('(đã chỉnh tay)') && words.includes('Đoạn thêm bằng tay.'), 'Xem trước thiếu chữ sửa tay');
    assert.ok(Object.keys(live.fields).length > 0);
    // Đổi một ô khác rồi trình: chỗ sửa tay vẫn còn trong bản dựng lại.
    const step = now.steps.find((item: any) => item.documents.some((document: any) => document.code === file.code));
    const field = step.fields.find((item: any) => item.editable && now.fields[item.key].type === 'text');
    if (field) {
      await h.save(author, caseId, { [field.key]: 'Giá trị đổi sau khi sửa tay' });
      now = await h.current(author, caseId);
      if (now.steps.flatMap((item: any) => item.documents).some((document: any) => document.code === file.code && document.stale)) {
        assert.equal((await edit(author, latest.id, [{ id: target[0], text: 'x' }], now.revision)).body.code, 'DOCUMENT_STALE');
        await h.ok(author, 'POST', `/v2/cases/${caseId}/render`, { stepKey: step.key }, { 'If-Match': `"${now.revision}"` });
        now = await h.current(author, caseId);
      }
    }
    latest = now.artifacts.find((item: any) => item.code === file.code);
    assert.equal(latest.manualEdits + latest.lostEdits.length, 2);
    assert.ok(latest.manualEdits >= 1);
    const history = await h.ok(author, 'GET', `/v2/cases/${caseId}/history`);
    assert.ok(history.events.some((event: any) => event.action === 'EDIT_FILE' && event.edits.length === 2));
    await h.ok(author, 'POST', `/v2/cases/${caseId}/render`, { stepKey: step.key, resetCode: file.code }, { 'If-Match': `"${now.revision}"` });
    assert.equal((await h.current(author, caseId)).artifacts.find((item: any) => item.code === file.code).manualEdits, 0);
  });

  await check('Thay văn bản bằng tệp Word khác: dùng để trình, đổi biểu mẫu thì phải thay lại hoặc tạo lại', async () => {
    let now = await h.current(author, caseId);
    const step = now.steps.find((item: any) => item.documents.length && item.fields.some((field: any) => field.editable && now.fields[field.key].type === 'text'));
    const code = step.documents[0].code;
    await h.upload(author, caseId, code, docx(p('Bản chỉnh trong Word')), 'to-trinh-sua.docx');
    now = await h.current(author, caseId);
    assert.equal(now.artifacts.find((item: any) => item.code === code).replaced, true);
    const live = await h.ok(author, 'POST', `/v2/cases/${caseId}/live/${code}`, { changes: {} });
    assert.equal(live.replaced, true);
    assert.ok(JSON.stringify(live.blocks).includes('Bản chỉnh trong Word'), 'Xem trước phải là tệp đã thay');
    const refused = await h.call(author, 'POST', `/v2/cases/${caseId}/files/${code}`, h.file(PDF, 'a.pdf'), { 'If-Match': `"${now.revision}"` });
    assert.equal(refused.body.code, 'FILE_TYPE');
    // Trình rồi thu hồi, sửa tiếp và trình lại.
    await h.act(author, caseId, 'SUBMIT', { recipientId: reviewer.id });
    await h.fails(409, 'CASE_LOCKED', author, 'POST', `/v2/cases/${caseId}/files/${code}`, h.file(docx(p('x')), 'x.docx'), { 'If-Match': `"${(await h.current(author, caseId)).revision}"` });
    const seen = await content(reviewer, caseId, (await h.current(reviewer, caseId)).artifacts.find((item: any) => item.code === code).id);
    assert.equal(seen.editable, false);
    await h.act(author, caseId, 'RECALL');
    await h.upload(author, caseId, code, docx(p('Bản chỉnh lần hai')), 'to-trinh-sua-2.docx');
    await h.act(author, caseId, 'RESUBMIT', { recipientId: reviewer.id });
    await h.act(reviewer, caseId, 'FORWARD', { recipientId: approver.id });
    await h.act(approver, caseId, 'FINAL_APPROVE');
    const done = await h.current(author, caseId);
    assert.equal(done.status, 'COMPLETED');
    assert.equal(done.canAdjust, true);
    await h.refuse(409, 'CASE_CLOSED', author, caseId, 'CANCEL', { note: 'x' });
    const adjust = await h.create(author, { caseType: 'ESTIMATE', projectId: big.id, adjustsId: caseId, reason: 'Sai số liệu' });
    assert.equal((await h.current(author, caseId)).canAdjust, false);
    await h.act(author, adjust.id, 'CANCEL');
    const list = await h.ok(author, 'GET', `/v2/cases?projectId=${big.id}`);
    assert.ok(!list.items.some((item: any) => item.id === adjust.id), 'Bản nháp đã xóa không còn trong danh sách');
    assert.ok((await h.ok(author, 'GET', `/v2/cases?projectId=${big.id}&status=CANCELLED`)).items.some((item: any) => item.id === adjust.id), 'Lọc "Đã hủy" vẫn thấy');
  });

  await check('Bước chỉ đính kèm và bước chỉ bấm hoàn thành; "Lưu và áp dụng" không đụng hồ sơ đang làm', async () => {
    const small = await project(author, 'DUOI_100TR', 'Dự án dưới 100 triệu');
    const before = await h.create(author, { caseType: 'SHORT', projectId: small.id });
    const stage = (await flows()).DUOI_100TR.stages[0];
    await h.editDraft(admin, stage.workflow.id, (draft) => {
      const first = draft.stepOrder[0];
      draft.steps.BAO_GIA = { key: 'BAO_GIA', title: 'Nộp báo giá', type: 'ATTACHMENT', attachments: [{ code: 'TEP_BAO_GIA', label: 'Báo giá', accept: ['pdf'], required: true, multiple: true }], next: [{ to: 'DA_DOC' }] };
      draft.steps.DA_DOC = { key: 'DA_DOC', title: 'Xác nhận đã đọc', type: 'CONFIRM', next: [{ to: first }] };
      draft.entry = 'BAO_GIA'; draft.stepOrder = ['BAO_GIA', 'DA_DOC', ...draft.stepOrder];
    });
    assert.equal((await flows()).DUOI_100TR.stages[0].changed, true);
    const workflow = await h.ok(admin, 'GET', `/v2/admin/workflows/${stage.workflow.id}`);
    const applied = await h.ok(admin, 'POST', `/v2/admin/workflows/${workflow.id}/apply`, { note: 'Thêm hai bước' }, { 'If-Match': `"${workflow.draftRevision}"` });
    assert.deepEqual([applied.version, applied.scopes, applied.open], [2, 1, true]);
    assert.equal((await flows()).DUOI_100TR.stages[0].changed, false);
    assert.ok(!(await h.current(author, before.id)).steps.some((step: any) => step.key === 'BAO_GIA'));
    const next = await h.create(author, { caseType: 'SHORT', projectId: small.id });
    await h.refuse(422, 'ATTACHMENT_REQUIRED', author, next.id, 'COMPLETE');
    await h.upload(author, next.id, 'TEP_BAO_GIA', PDF, 'mot.pdf');
    await h.upload(author, next.id, 'TEP_BAO_GIA', PDF, 'hai.pdf');
    await h.act(author, next.id, 'COMPLETE');
    assert.equal((await h.current(author, next.id)).activeStep, 'DA_DOC');
    await h.act(author, next.id, 'COMPLETE');
    await h.fails(403, null, author, 'POST', `/v2/admin/workflows/${workflow.id}/apply`, { note: 'x' });
  });

  await check('Quản lý hồ sơ: gồm cả hồ sơ đang làm, đúng giai đoạn, đúng người được xem', async () => {
    const all = await h.ok(author, 'GET', '/document-warehouse?limit=500');
    const [small, large] = ['Dự án dưới 100 triệu', 'Dự án trên 100 triệu'].map((name) => all.projects.find((item: any) => item.tenDuAn === name));
    assert.ok(small.files > 0 && large.files > 0);
    const files = (await h.ok(author, 'GET', `/document-warehouse?projectId=${small.id}&limit=500`)).items;
    assert.ok(files.length === small.files && files.every((item: any) => item.tag === 'DUOI_100TR' && item.openHref.startsWith('/dashboard/mua-sam/duoi-100tr/')));
    assert.ok(files.some((item: any) => item.title === 'Báo giá' || item.fileName === 'mot.pdf'));
    assert.ok(!(await h.ok(other, 'GET', '/document-warehouse')).projects.length);
    await h.fails(403, null, other, 'GET', `/document-warehouse?projectId=${small.id}`);
  });
  await check('Tạm dừng luồng: không mở hồ sơ mới, hồ sơ đang làm vẫn đi tiếp', async () => {
    const open = await h.create(author, { caseType: 'ESTIMATE', projectId: big.id });
    await h.fails(400, 'REASON_REQUIRED', admin, 'POST', '/v2/admin/flows/THAU_THIET_BI/disable', {});
    await h.ok(admin, 'POST', '/v2/admin/flows/THAU_THIET_BI/disable', { reason: 'Kiểm thử' });
    await h.fails(409, 'FEATURE_OFF', author, 'POST', '/v2/cases', { workspace: 'INVESTOR', caseType: 'ESTIMATE', projectId: big.id }, { 'Idempotency-Key': 'dung-luong-1' });
    assert.equal((await h.current(author, open.id)).status, 'IN_PROGRESS');
    assert.ok((await h.ok(author, 'GET', '/v2/capabilities')).short.ready);
  });

  await check('Nhật ký vận hành: chỉ người có quyền đọc, đủ nguồn, lọc được, không lưu nội dung nhập', async () => {
    await h.fails(403, null, author, 'GET', '/operation-logs');
    const reader = await h.user('Người đọc nhật ký', ['log:read']);
    await h.prisma.projectLog.create({ data: { projectId: big.id, stepKey: 'du_toan', action: 'NOTE', message: 'Ghi chú thử', userId: author.id } });
    await new Promise((resolve) => setTimeout(resolve, 300));
    const all = await h.ok(reader, 'GET', '/operation-logs?limit=100');
    assert.ok(all.total > 100 && all.items.length === 100);
    for (const source of ['OPERATION', 'CASE', 'CONFIG', 'PROJECT']) assert.ok((await h.ok(reader, 'GET', `/operation-logs?source=${source}`)).total > 0, source);
    const mine = await h.ok(reader, 'GET', `/operation-logs?userId=${author.id}&projectId=${big.id}&source=OPERATION&limit=100`);
    assert.ok(mine.items.length > 5 && mine.items.every((item: any) => item.actor === 'Người lập' && item.project === 'Dự án trên 100 triệu'));
    assert.ok((await h.ok(reader, 'GET', `/operation-logs?q=${encodeURIComponent('sửa tay')}`)).items.some((item: any) => item.source === 'CASE'));
    assert.ok((await h.ok(reader, 'GET', '/operation-logs?level=problem')).items.every((item: any) => item.level !== 'info'));
    assert.equal((await h.ok(reader, 'GET', '/operation-logs?to=2020-01-01')).total, 0);
    const raw = JSON.stringify(await h.prisma.operationLog.findMany(), (_key, value) => (typeof value === 'bigint' ? String(value) : value));
    assert.ok(!raw.includes('Giá trị đổi sau khi sửa tay'), 'Nhật ký thao tác không chép nội dung biểu mẫu');
    const csv = (await h.call(reader, 'GET', '/operation-logs/export?source=CASE')).buffer.toString('utf8');
    assert.ok(csv.startsWith('\uFEFF"Thời gian"') && csv.includes('Phê duyệt cuối'));
  });

  await check('Vai trò và quyền mới có sẵn; chạy lại phần khởi tạo không trả lại quyền Admin đã gỡ', async () => {
    const roles = await h.prisma.dynamicRole.findMany({ where: { name: { in: ['nguoi_tham_dinh', 'nguoi_phe_duyet', 'quan_tri_quy_trinh'] } }, include: { permissions: { include: { permission: true } } } });
    assert.equal(roles.length, 3);
    const approve = roles.find((role) => role.name === 'nguoi_phe_duyet')!;
    assert.ok(approve.permissions.some((item) => item.permission.key === 'approval:final') && !approve.permissions.some((item) => /create|manage|design/.test(item.permission.key)));
    const removed = approve.permissions.find((item) => item.permission.key === 'payment:read')!;
    await h.prisma.dynamicRolePermission.delete({ where: { id: removed.id } });
    const { seedRbac } = await import('../../prisma/rbac-seed');
    await seedRbac(h.prisma as any);
    assert.equal(await h.prisma.dynamicRolePermission.count({ where: { roleId: approve.id, permId: removed.permId } }), 0);
  });
  await h.close();
  finish();
}
main().catch((error) => { console.error(error); process.exit(1); });
