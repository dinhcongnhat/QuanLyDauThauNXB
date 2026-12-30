import * as assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { check, finish } from './fixtures';
import { boot, User } from './harness';

/** Ai đọc được văn bản nào, trên mọi đường đọc; nhật ký xem và tải; cảnh báo lấy hàng loạt. */
async function main() {
  const feed = process.env.WF_TEST_FEED_DIR || mkdtempSync(join(tmpdir(), 'qldt-feed-'));
  Object.assign(process.env, { OPERATION_LOG_DIR: feed, DLP_ALERT_FILES_PER_HOUR: '4' });
  const h = await boot('access');
  const maker = ['feature:projects', 'feature:equipment-procurement', 'feature:book-procurement', 'budget:create', 'budget:read', 'plan:create', 'lcnt:create', 'payment:create', 'doc:read', 'doc:create'];
  const admin = await h.user('Quản trị', [], { role: 'ADMIN' });
  const author = await h.user('Người lập', maker);
  const member = await h.user('Thành viên cùng dự án', maker);
  const monitor = await h.user('Người theo dõi', [...maker, 'dossier:monitor']);
  const farMonitor = await h.user('Theo dõi dự án khác', [...maker, 'dossier:monitor']);
  const outsider = await h.user('Người ngoài', maker);
  const approver = await h.user('Người duyệt', [...maker, 'approval:final']);
  const recalled = await h.user('Người duyệt đã bị thu hồi việc', [...maker, 'approval:final']);
  const demoted = await h.user('Người duyệt đã mất quyền', maker);
  const db = h.prisma;
  const secret = 'BI-MAT-8842';

  const project = await h.ok(author, 'POST', '/projects', { tenDuAn: 'Dự án phân quyền đọc', procurementType: 'THAU_THIET_BI' });
  for (const person of [member, monitor]) await db.projectMember.create({ data: { projectId: project.id, userId: person.id, role: 'MEMBER', addedBy: author.id } });
  const base = { projectId: project.id, createdBy: author.id };
  const document = (type: any, extra: any = {}) => db.document.create({ data: { ...base, procurementType: 'THAU_THIET_BI', type, status: 'APPROVED', data: { SoVanBan: secret, tenGoiThau: secret, goiThau: [{ tenGoiThau: secret }] }, ...extra } });
  const proposal = await document('TT_DUTOAN');
  const decision = await document('QD_DUTOAN', { parentId: proposal.id });
  const plan = await document('QD_KHLCNT', { parentId: decision.id });
  const selection = await db.contractorSelection.create({ data: { ...base, qdKhlcntId: plan.id, goiThauIndex: 0, tenGoiThau: secret, soHopDong: secret, procurementMethod: 'CHI_DINH_THAU', steps: { create: [{ stepKey: 'hop_dong', stepOrder: 1, title: 'Bước', status: 'COMPLETED' }] } }, include: { steps: true } });
  const payment = await db.payment.create({ data: { ...base, contractorSelectionId: selection.id, contractPackageType: 'GOI_THAU_TU_VAN', maSoHD: secret, steps: { create: [{ stepKey: 'thanh_ly_hop_dong', stepOrder: 1, title: 'Bước' }] } } as any, include: { steps: true } });
  const attached = { lcnt: `lcnt/${selection.id}/hop_dong/tep.docx`, payment: `payment/${payment.id}/thanh_ly/tep.docx` };
  await db.procurementStep.update({ where: { id: selection.steps[0].id }, data: { attachmentPath: attached.lcnt } });
  await db.paymentStep.update({ where: { id: payment.steps[0].id }, data: { attachmentPath: attached.payment } });
  const book = await db.datSachProject.create({ data: { ...base, parentId: project.id, tenDuAn: secret, qdData: { SoVanBan: secret } } as any });
  const dossier = await db.approvalDossier.create({ data: { ...base, workflowType: 'DU_TOAN' as any, title: secret, items: { create: [{ itemKey: 'a', label: 'Tờ trình', kind: 'PROPOSAL' as any, source: 'FORM' as any, entityType: 'DOCUMENT', entityId: proposal.id }] } } as any });
  for (const [person, status] of [[approver, 'PENDING'], [recalled, 'CANCELLED'], [demoted, 'REJECTED']] as const) {
    const request = { requesterId: author.id, approverId: person.id, status };
    for (const target of [{ targetType: 'DOCUMENT', documentId: proposal.id }, { targetType: 'DOCUMENT', documentId: decision.id }, { targetType: 'DOCUMENT', documentId: plan.id }, { targetType: 'PROCUREMENT_STEP', procurementStepId: selection.steps[0].id }, { targetType: 'DAT_SACH_DECISION', datSachProjectId: book.id }]) await db.approvalRequest.create({ data: { ...request, ...target } as any });
  }

  // Đường dẫn đọc nội dung của từng loại hồ sơ. Người không được đọc phải nhận 403, không phải danh sách rỗng hay 200.
  const single = {
    document: [`/documents/${proposal.id}`, `/documents/${proposal.id}/onlyoffice-config`, `/documents/${proposal.id}/download`, `/documents/${proposal.id}/khai-toan-attachment`, `/documents/${proposal.id}/khai-toan-attachment/preview`, `/documents/${decision.id}`, `/documents/${plan.id}`, `/documents/${plan.id}/download-pdf`, `/documents/${plan.id}/download-bundle`, `/documents/${plan.id}/download-cover`, `/documents/${plan.id}/preview-cover-pdf`],
    selection: [`/contractor-selection/${selection.id}`, `/contractor-selection/${selection.id}/zip-preview`, `/contractor-selection/${selection.id}/download-zip`, ...['', '/auto-fill', '/template-fields', '/download', '/download-pdf'].map((tail) => `/contractor-selection/step/${selection.steps[0].id}${tail}`)],
    payment: [`/payment/${payment.id}`, `/payment/${payment.id}/zip-preview`, `/payment/${payment.id}/download-zip`, ...['', '/auto-fill', '/template-fields', '/download', '/download-pdf'].map((tail) => `/payment/step/${payment.steps[0].id}${tail}`)],
    book: [`/dat-sach/projects/${book.id}`, `/dat-sach/project/${book.id}/download-qd`, `/dat-sach/project/${book.id}/onlyoffice-config`, `/dat-sach/project/${book.id}/auto-fill/pcdi`, `/dat-sach/project/${book.id}/auto-fill/dutoan`],
  };
  // Biết đúng đường dẫn tệp cũng không mở được nếu không được đọc hồ sơ.
  for (const [kind, module] of [['selection', 'contractor-selection'], ['payment', 'payment']] as const) single[kind].push(...['url', 'onlyoffice-config'].map((tail) => `/${module}/file/${tail}?path=${encodeURIComponent(kind === 'payment' ? attached.payment : attached.lcnt)}`));
  const lists = ['/document-warehouse', '/documents/approved', ...['TT_DUTOAN', 'QD_DUTOAN', 'QD_KHLCNT'].map((type) => `/documents/by-type?type=${type}&types=${type}`), `/documents/by-project/${project.id}`, `/documents/by-parent/${proposal.id}`, `/documents/by-parent/${decision.id}`, '/contractor-selection', '/contractor-selection/contracts', '/contractor-selection/approved-qd', `/contractor-selection/by-qd/${plan.id}`, '/payment', '/payment/contracts', `/payment/search?q=${secret}`, `/payment/contracts/search?q=${secret}`, '/dat-sach/projects', '/approval-dossiers', `/projects/${project.id}`, `/projects/${project.id}/summary`, `/projects/${project.id}/logs`, `/projects/${project.id}/records`, `/v2/cases?workspace=INVESTOR`];
  const leaks = async (as: User) => {
    const found: string[] = [];
    for (const path of lists) { const reply = await h.call(as, 'GET', path); assert.ok(reply.status < 500, `${path} → ${reply.status} ${JSON.stringify(reply.body)}`); if (reply.status < 400 && reply.buffer.toString('utf8').includes(secret)) found.push(path); }
    return found;
  };
  const refused = async (as: User, paths: string[]) => { for (const path of paths) { const reply = await h.call(as, 'GET', path); assert.equal(reply.status, 403, `${as.name}: ${path} → ${reply.status} ${JSON.stringify(reply.body)?.slice(0, 200)}`); assert.ok(!reply.buffer.toString('utf8').includes(secret)); } };
  const allowed = async (as: User, paths: string[]) => { for (const path of paths) { const reply = await h.call(as, 'GET', path); assert.ok(![401, 403].includes(reply.status) && reply.status < 500, `${as.name}: ${path} → ${reply.status} ${JSON.stringify(reply.body)?.slice(0, 200)}`); } };
  const every = Object.values(single).flat();

  await check('Người lập và quản trị viên đọc được mọi đường', async () => {
    for (const person of [author, admin]) { await allowed(person, every); await allowed(person, [`/approval-dossiers/${dossier.id}`]); }
    const seen = await leaks(author);
    for (const path of ['/document-warehouse', `/documents/by-project/${project.id}`, '/contractor-selection', '/payment', '/dat-sach/projects', `/projects/${project.id}`, `/projects/${project.id}/records`]) assert.ok(seen.includes(path), `Người lập phải thấy hồ sơ của mình ở ${path}; thấy: ${seen.join(' ')}`);
  });
  await check('Người ngoài dự án: 403 mọi đường, danh sách không lộ gì', async () => {
    for (const person of [outsider, farMonitor]) {
      await refused(person, [...every, `/approval-dossiers/${dossier.id}`, `/projects/${project.id}`, `/projects/${project.id}/summary`, `/projects/${project.id}/logs`, `/projects/${project.id}/records`]);
      assert.deepEqual(await leaks(person), [], person.name);
    }
  });
  await check('Thành viên cùng dự án nhưng không có quyền theo dõi: vẫn không đọc được văn bản của người khác', async () => {
    await refused(member, [...every, `/approval-dossiers/${dossier.id}`]);
    assert.deepEqual(await leaks(member), []);
    assert.equal((await h.ok(member, 'GET', `/projects/${project.id}`)).id, project.id, 'Vẫn mở được dự án để làm việc của mình');
  });
  await check('Quyền Theo dõi hồ sơ: đọc được trong dự án mình tham gia, không sửa được', async () => {
    await allowed(monitor, every);
    await h.ok(monitor, 'GET', `/approval-dossiers/${dossier.id}`);
    const before = await db.procurementStep.findUniqueOrThrow({ where: { id: selection.steps[0].id } });
    for (const [method, path, body] of [['POST', `/contractor-selection/step/${selection.steps[0].id}/update`, { data: { a: 1 } }], ['POST', `/payment/step/${payment.steps[0].id}/update`, { data: { a: 1 } }]] as const) await h.fails(403, null, monitor, method, path, body);
    const draft = await document('TT_KHLCNT', { status: 'DRAFT' });
    await h.fails(403, null, monitor, 'DELETE', `/projects/${project.id}/records/document/${draft.id}`);
    await h.fails(404, null, member, 'DELETE', `/projects/${project.id}/records/document/${draft.id}`);
    await h.ok(author, 'DELETE', `/projects/${project.id}/records/document/${draft.id}`);
    assert.deepEqual(await db.procurementStep.findUniqueOrThrow({ where: { id: selection.steps[0].id } }), before);
  });
  await check('Người đang được giao duyệt đọc được; việc đã thu hồi hoặc đã mất quyền duyệt thì không', async () => {
    const target = [...single.document.slice(0, 3), ...single.selection.slice(0, 1), ...single.book.slice(0, 1)];
    await allowed(approver, target);
    for (const person of [recalled, demoted]) { await refused(person, target); assert.deepEqual(await leaks(person), [], person.name); }
    await refused(approver, single.payment);
  });
  await check('Không lập được văn bản mới từ văn bản mình không được đọc', async () => {
    const count = () => Promise.all([db.document.count(), db.contractorSelection.count(), db.payment.count(), db.approvalDossier.count()]);
    const before = await count();
    for (const person of [member, outsider]) {
      await h.fails(403, null, person, 'POST', '/documents', { type: 'QD_DUTOAN', projectId: project.id, parentId: proposal.id, data: {} });
      await h.fails(403, null, person, 'POST', '/payment', { contractorSelectionId: selection.id });
      await h.fails(403, null, person, 'POST', '/contractor-selection', { qdKhlcntId: plan.id, goiThauIndex: 1 });
    }
    assert.deepEqual(await count(), before);
  });
  await check('Lịch sử dự án: thành viên thấy việc của mình, không thấy tên gói thầu của người khác', async () => {
    await db.projectLog.createMany({ data: [{ projectId: project.id, stepKey: 'lcnt', action: 'A', message: secret, userId: author.id, data: { selectionId: selection.id } }, { projectId: project.id, stepKey: 'lcnt', action: 'B', message: 'Việc của thành viên', userId: member.id, data: {} }] });
    const text = async (as: User) => JSON.stringify(await h.ok(as, 'GET', `/projects/${project.id}/logs`));
    assert.ok((await text(member)).includes('Việc của thành viên')); assert.ok(!(await text(member)).includes(secret));
    for (const person of [author, monitor, admin]) assert.ok((await text(person)).includes(secret), person.name);
  });

  // ── Nhật ký và chống lấy hàng loạt ──
  const settle = () => new Promise((resolve) => setTimeout(resolve, 400));
  await check('Mở xem và tải tệp đều vào nhật ký; mở lại ngay không ghi trùng; người bị từ chối cũng được ghi', async () => {
    const reader = await h.user('Người xem tệp', maker);
    await db.document.update({ where: { id: proposal.id }, data: { createdBy: reader.id } });
    for (let index = 0; index < 2; index += 1) await h.ok(reader, 'GET', `/documents/${proposal.id}/onlyoffice-config`);
    assert.equal((await h.call(reader, 'GET', `/documents/${proposal.id}/download`)).status, 200);
    await h.fails(403, null, reader, 'GET', `/documents/${plan.id}/download`);
    await settle();
    const rows = await db.operationLog.findMany({ where: { userId: reader.id }, orderBy: { id: 'asc' } });
    assert.deepEqual(rows.map((row) => [(row.details as any)?.file || null, row.status, row.objectId]), [['VIEW', 200, proposal.id], ['DOWNLOAD', 200, proposal.id], [null, 403, plan.id]]);
    const shown = (await h.ok(admin, 'GET', `/operation-logs?userId=${reader.id}`)).items.map((item: any) => item.action);
    assert.ok(shown.includes('Mở xem tệp') && shown.includes('Tải tệp'), shown.join(', '));
  });
  await check('Trình xem không có nút tải, in, sao chép', async () => {
    const { permissions } = (await h.ok(monitor, 'GET', `/documents/${plan.id}/onlyoffice-config`)).editorConfig.document;
    assert.deepEqual([permissions.edit, permissions.download, permissions.print, permissions.copy], [false, false, false, false]);
  });
  await check('Lấy nhiều hồ sơ khác nhau: một cảnh báo; bật ngưỡng chặn thì bị dừng', async () => {
    const collector = await h.user('Người gom tệp', maker);
    const own = [];
    for (let index = 0; index < 6; index += 1) own.push(await document('TT_DUTOAN', { createdBy: collector.id }));
    for (const item of own.slice(0, 5)) await h.ok(collector, 'GET', `/documents/${item.id}/onlyoffice-config`);
    await settle();
    const alerts = await db.securityAuditLog.findMany({ where: { action: 'dlp.bulk_files', actorId: collector.id } });
    assert.equal(alerts.length, 1); assert.equal((alerts[0].details as any).threshold, 4);
    process.env.DLP_BLOCK_FILES_PER_HOUR = '5';
    await h.fails(429, 'FILE_LIMIT', collector, 'GET', `/documents/${own[5].id}/onlyoffice-config`);
    await h.ok(collector, 'GET', `/documents/${own[5].id}`);
    await h.ok(member, 'GET', `/projects/${project.id}`);
    delete process.env.DLP_BLOCK_FILES_PER_HOUR;
    await h.ok(collector, 'GET', `/documents/${own[5].id}/onlyoffice-config`);
  });
  await check('Dòng JSON cho Wazuh: đọc được từng dòng, có người và địa chỉ, không có nội dung văn bản hay mật khẩu', async () => {
    await h.call(author, 'POST', '/auth/login', { email: 'ai-do@example.test', password: 'MAT-KHAU-LO' });
    await settle();
    const text = readdirSync(feed).map((name) => readFileSync(join(feed, name), 'utf8')).join('');
    const rows = text.trim().split('\n').map((line) => JSON.parse(line));
    assert.ok(rows.length > 50 && rows.every((row) => row.app === 'qldt' && row.time && row.http_status));
    assert.ok(rows.some((row) => row.file === 'DOWNLOAD' && row.user_id && row.srcip) && rows.some((row) => row.event === 'dlp.bulk_files') && rows.some((row) => row.http_status === '403'));
    assert.ok(!text.includes('MAT-KHAU-LO')); assert.ok(!/Bearer |eyJ/.test(text), 'Không được có mã đăng nhập');
  });
  await check('Nhật ký chỉ ghi thêm: cơ sở dữ liệu từ chối sửa và xóa', async () => {
    const total = await db.operationLog.count();
    await assert.rejects(db.operationLog.deleteMany({}), /chỉ được ghi thêm/);
    await assert.rejects(db.operationLog.updateMany({ data: { message: 'x' } }), /chỉ được ghi thêm/);
    assert.equal(await db.operationLog.count(), total);
  });
  await h.close();
  finish();
}
main().catch((error) => { console.error(error); process.exit(1); });
