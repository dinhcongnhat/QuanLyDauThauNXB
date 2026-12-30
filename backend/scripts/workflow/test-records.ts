import * as assert from 'node:assert/strict';
import { estimateWorkflow } from './estimate';
import { check, docx, finish, p } from './fixtures';
import { boot, User } from './harness';

/** Danh sách hồ sơ chung của dự án, xóa bản nháp, quản lý quy trình, vai trò ngang hàng và cấu hình mở tệp. */
async function main() {
  const h = await boot('records');
  const maker = ['feature:projects', 'feature:equipment-procurement', 'budget:create', 'budget:read', 'plan:create', 'lcnt:create', 'payment:create', 'doc:read', 'doc:create'];
  const [admin, owner, member, outsider] = [await h.user('Quản trị', [], { role: 'ADMIN' }), await h.user('Chủ dự án', maker), await h.user('Thành viên', maker), await h.user('Người ngoài', maker)];
  const project = await h.ok(owner, 'POST', '/projects', { tenDuAn: 'Dự án thử hồ sơ', procurementType: 'THAU_THIET_BI' });
  await h.prisma.projectMember.create({ data: { projectId: project.id, userId: member.id, role: 'MEMBER', addedBy: owner.id } });
  const add = (type: any, status: any, by: User, extra: any = {}) => h.prisma.document.create({ data: { projectId: project.id, procurementType: 'THAU_THIET_BI', type, status, createdBy: by.id, data: { SoVanBan: `${type}-1` }, ...extra } });
  const records = async (as: User) => (await h.ok(as, 'GET', `/projects/${project.id}/records`)) as any[];
  const remove = (id: string, kind = 'document') => `/projects/${project.id}/records/${kind}/${id}`;

  await check('Một danh sách cho mọi giai đoạn; người ngoài dự án không xem được', async () => {
    const draft = await add('TT_DUTOAN', 'DRAFT', member);
    const approved = await add('QD_DUTOAN', 'APPROVED', owner, { parentId: draft.id });
    const seen = await records(admin);
    assert.deepEqual((await records(owner)).map((item) => item.id), [approved.id], 'Chủ dự án chỉ thấy văn bản của mình');
    assert.deepEqual((await records(member)).map((item) => item.id), [draft.id]);
    assert.deepEqual(await h.ok(owner, 'GET', `/projects/${project.id}/records/hidden`), { ESTIMATE: 1, PLAN: 0, SELECTION: 0, PAYMENT: 0 }, 'Biết có hồ sơ của người khác, không biết nội dung');
    assert.deepEqual(seen.map((item) => [item.id, item.stage, item.canDelete]), [[draft.id, 'ESTIMATE', false], [approved.id, 'ESTIMATE', false]], 'Tờ trình đã có quyết định thì phải giữ');
    assert.ok(seen.every((item) => item.href.includes(project.id)));
    for (const path of ['records', 'records/hidden']) await h.fails(403, null, outsider, 'GET', `/projects/${project.id}/${path}`);
    for (const id of [draft.id, approved.id]) await h.fails(400, null, admin, 'DELETE', remove(id));
    assert.equal(await h.prisma.document.count({ where: { id: { in: [draft.id, approved.id] } } }), 2);
  });
  await check('Xóa bản nháp: người lập và quản trị viên được, chủ dự án và thành viên khác không, có ghi nhật ký', async () => {
    const [mine, theirs] = [await add('TT_KHLCNT', 'DRAFT', member), await add('BC_KHLCNT', 'DRAFT', owner)];
    await h.fails(403, null, outsider, 'DELETE', remove(mine.id));
    await h.fails(404, null, member, 'DELETE', remove(theirs.id));
    await h.fails(404, null, owner, 'DELETE', remove(mine.id));
    await h.fails(404, null, admin, 'DELETE', remove(mine.id, 'payment'));
    await h.ok(member, 'DELETE', remove(mine.id));
    await h.ok(admin, 'DELETE', remove(theirs.id));
    assert.equal(await h.prisma.document.count({ where: { id: { in: [mine.id, theirs.id] } } }), 0);
    assert.equal(await h.prisma.projectLog.count({ where: { projectId: project.id, action: 'DELETE_DRAFT' } }), 2);
  });
  await check('Bản đã từng trình thì giữ, kể cả khi đã thu hồi về nháp', async () => {
    const sent = await add('TT_KHLCNT', 'DRAFT', owner);
    await h.prisma.review.create({ data: { documentId: sent.id, userId: owner.id, action: 'APPROVE' } });
    assert.equal((await records(owner)).find((item) => item.id === sent.id).canDelete, false);
    await h.fails(400, null, owner, 'DELETE', remove(sent.id));
  });
  await check('Hồ sơ chọn nhà thầu: chưa làm gì thì xóa được, đã có bước xong thì giữ', async () => {
    const plan = await add('QD_KHLCNT', 'APPROVED', owner);
    const make = (index: number, status: string) => h.prisma.contractorSelection.create({ data: { projectId: project.id, qdKhlcntId: plan.id, goiThauIndex: index, tenGoiThau: `Gói ${index}`, procurementMethod: 'CHI_DINH_THAU' as any, createdBy: owner.id, steps: { create: [{ stepKey: 'a', stepOrder: 1, title: 'Bước', status }] } } });
    const [empty, started] = [await make(0, 'NOT_STARTED'), await make(1, 'COMPLETED')];
    await h.ok(owner, 'DELETE', remove(empty.id, 'selection'));
    await h.fails(400, null, owner, 'DELETE', remove(started.id, 'selection'));
    assert.equal(await h.prisma.procurementStep.count({ where: { contractorSelectionId: started.id } }), 1);
  });
  await check('Dự án đã đóng: xem được, không xóa được', async () => {
    const draft = await add('TT_KHLCNT', 'DRAFT', owner);
    await h.prisma.project.update({ where: { id: project.id }, data: { status: 'COMPLETED' } });
    assert.ok((await records(owner)).length);
    await h.fails(403, null, owner, 'DELETE', remove(draft.id));
    await h.prisma.project.update({ where: { id: project.id }, data: { status: 'IN_PROGRESS' } });
  });

  const workflow = await estimateWorkflow(h, admin);
  const path = (id: string) => `/v2/admin/workflows/${id}`;
  await check('Quy trình: đổi tên, sao chép, xóa bản chưa phát hành', async () => {
    assert.equal((await h.ok(admin, 'PATCH', path(workflow), { title: 'Dự toán đổi tên' })).draft.title, 'Dự toán đổi tên');
    const copy = await h.ok(admin, 'POST', `${path(workflow)}/copy`, { title: 'Bản sao dự toán', code: 'BAN_SAO' });
    const [from, to] = [await h.ok(admin, 'GET', path(workflow)), await h.ok(admin, 'GET', path(copy.id))];
    assert.deepEqual(to.draft.stepOrder, from.draft.stepOrder);
    assert.deepEqual(Object.keys(to.draft.fields), Object.keys(from.draft.fields));
    await h.fails(409, 'WORKFLOW_CODE_EXISTS', admin, 'POST', `${path(workflow)}/copy`, { title: 'Trùng', code: 'BAN_SAO' });
    for (const [method, url, body] of [['PATCH', path(copy.id), { title: 'x' }], ['POST', `${path(copy.id)}/copy`, { title: 'x', code: 'XX' }], ['DELETE', path(copy.id), undefined]] as const) await h.fails(403, null, owner, method, url, body);
    await h.ok(admin, 'DELETE', path(copy.id));
    await h.fails(404, null, admin, 'GET', path(copy.id));
    assert.equal(await h.prisma.wfConfigEvent.count({ where: { action: 'WORKFLOW_DELETED', targetId: copy.id } }), 1);
  });
  await check('Quy trình đã phát hành: không xóa, đang dùng thì không ngừng được; ngừng rồi thì không sửa', async () => {
    const spare = await h.ok(admin, 'POST', `${path(workflow)}/copy`, { title: 'Dự phòng', code: 'DU_PHONG' });
    await h.editDraft(admin, spare.id, h.decide);
    await h.publish(admin, spare.id);
    await h.fails(409, 'WORKFLOW_RELEASED', admin, 'DELETE', path(spare.id));
    await h.ok(admin, 'PATCH', path(spare.id), { retired: true });
    await h.fails(409, 'WORKFLOW_RETIRED', admin, 'PATCH', path(spare.id), { title: 'Sửa khi đã ngừng' });
    await h.ok(admin, 'PATCH', path(spare.id), { retired: false });
    await h.activate(admin, (await h.publish(admin, workflow)).id);
    await h.fails(409, 'WORKFLOW_ACTIVE', admin, 'PATCH', path(workflow), { retired: true });
  });
  await check('Nhãn gõ khi đặt ô mới được giữ qua các phiên bản và lên đúng ô nhập', async () => {
    const first = await h.template(admin, 'NHAN_RIENG', docx(p('Kính gửi ……')), 'Nhãn riêng');
    const view = await h.ok(admin, 'GET', `/v2/admin/template-versions/${first.versionId}/content`);
    const [id] = Object.entries<any>(view.paragraphs).find(([, item]) => item.text.startsWith('Kính gửi'))!;
    const second = await h.ok(admin, 'POST', `/v2/admin/template-versions/${first.versionId}/edit`, { edits: [{ id, text: 'Kính gửi {{noiNhan}} và {{benB}}' }], labels: { noiNhan: 'Đơn vị nhận văn bản', khongCo: 'Bỏ', benB: 5 } });
    assert.deepEqual(second.analysis.labels, { noiNhan: 'Đơn vị nhận văn bản' });
    const third = await h.ok(admin, 'POST', `/v2/admin/template-versions/${second.versionId}/edit`, { edits: [{ id, text: 'Kính gửi: {{noiNhan}} và {{benB}}' }] });
    assert.equal((await h.ok(admin, 'GET', `/v2/admin/template-versions/${third.versionId}/content`)).labels.noiNhan, 'Đơn vị nhận văn bản');
    const target = await h.ok(admin, 'POST', `${path(workflow)}/copy`, { title: 'Thử nhãn', code: 'THU_NHAN' });
    await h.attach(admin, target.id, Object.keys((await h.ok(admin, 'GET', path(target.id))).draft.documents)[0], third.versionId);
    assert.ok(Object.values<any>((await h.ok(admin, 'GET', path(target.id))).draft.fields).some((field) => field.label === 'Đơn vị nhận văn bản'));
  });

  await check('Vai trò ngang hàng: hai vai trò cùng bộ quyền cho cùng kết quả, chức vụ không cấp quyền', async () => {
    const read = await h.prisma.permission.findUniqueOrThrow({ where: { key: 'approval:final' } });
    const holders: User[] = [];
    for (const [name, position] of [['vai_mot', 'Giám đốc'], ['vai_hai', 'Nhân viên']]) {
      const role = await h.prisma.dynamicRole.create({ data: { name, displayName: name, permissions: { create: { permId: read.id } } } });
      const person = await h.user(name, [], { position });
      await h.prisma.userDynamicRole.create({ data: { userId: person.id, roleId: role.id } });
      holders.push(person);
    }
    const chief = await h.user('Chỉ có chức vụ', [], { position: 'Giám đốc' });
    const { RbacService } = await import('../../src/rbac/rbac.service');
    const rbac: any = h.app.get(RbacService, { strict: false });
    const keys = async (person: User) => { return JSON.stringify((await rbac.getEffectivePermissions(person.id)).effectivePermissions); };
    assert.equal(await keys(holders[0]), await keys(holders[1]));
    assert.ok((await keys(holders[0])).includes('approval:final'));
    assert.ok(!(await keys(chief)).includes('approval:final'));
  });
  await check('Mở tệp để xem dùng bản xem gọn, có chữ ký JWT và không cho sửa', async () => {
    const paper = (await records(owner)).find((item) => item.type === 'QD_DUTOAN');
    const reply = await h.ok(owner, 'GET', `/documents/${paper.id}/onlyoffice-config`);
    const view = reply.editorConfig;
    assert.equal(view.type, 'embedded');
    assert.equal(view.editorConfig.mode, 'view');
    assert.equal(view.editorConfig.callbackUrl, undefined);
    assert.ok(view.token);
  });
  await h.close();
  finish();
}
main().catch((error) => { console.error(error); process.exit(1); });
