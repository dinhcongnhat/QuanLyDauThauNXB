import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { documentText } from '../../src/workflow-engine/docx/docx-template';
import { approve, AUTHOR, cast, draftEstimate, estimateWorkflow, FORM1 } from './estimate';
import { check, DT01, docx, finish, p, PDF } from './fixtures';
import { boot } from './harness';

async function main() {
  const h = await boot('config');
  const { admin, author, reviewer, approver, outsider, project } = await cast(h);
  const key = () => ({ 'Idempotency-Key': randomUUID() });
  const newProject = (tenDuAn: string) => h.prisma.project.create({ data: { tenDuAn, procurementType: 'THAU_THIET_BI', createdBy: author.id, members: { create: { userId: author.id, role: 'OWNER', addedBy: author.id } } } });
  const open = (projectId: string) => h.create(author, { projectId, caseType: 'ESTIMATE' });
  const releaseOf = async (id: string) => (await h.prisma.wfCase.findUniqueOrThrow({ where: { id } })).releaseId;
  const firstDocument = async (id: string) => { await h.save(author, id, FORM1); await h.act(author, id, 'COMPLETE'); const artifact = (await h.current(author, id)).artifacts.find((item: any) => item.code === 'DT01'); return documentText((await h.call(author, 'GET', `/v2/artifacts/${artifact.id}/download`)).buffer).join('\n'); };
  const standard = await estimateWorkflow(h, admin);
  const v1 = await h.publish(admin, standard, 'Bản đầu');
  await h.activate(admin, v1.id);
  await h.flag(admin, 'CREATE', true);
  const [a, b] = [await newProject('Dự án A'), await newProject('Dự án B')];
  const running = await open(b.id);
  let variant: any; let variantRelease: any; let v2: any;

  await check('V01 V03 dự án A thêm HoVaTen, thay Word qua API cấu hình; dự án B không đổi', async () => {
    variant = await h.ok(admin, 'POST', '/v2/admin/workflows', { code: 'DU_TOAN_A', releaseId: v1.id, projectId: a.id, title: 'Dự toán riêng của A' });
    const upload = await h.template(admin, 'DT01_A', docx(p('PHIẾU RIÊNG DỰ ÁN A') + p('Dự án {{TenDuAn}}, người phối hợp {{HoVaTen}}') + p('Nhắc lại {{HoVaTen}}')));
    const result = await h.attach(admin, variant.id, 'DT01', upload.versionId);
    assert.deepEqual(result.createdFields, ['hoVaTen']);
    variantRelease = await h.publish(admin, variant.id);
    await h.activate(admin, variantRelease.id, 'PROJECT', a.id, { exclusive: true });
    const [caseA, caseB] = [await open(a.id), await open(b.id)];
    assert.deepEqual([await releaseOf(caseA.id), await releaseOf(caseB.id)], [variantRelease.id, v1.id]);
    await h.save(author, caseA.id, FORM1);
    assert.equal((await h.refuse(422, 'FIELD_REQUIRED', author, caseA.id, 'COMPLETE')).fieldKey, 'hoVaTen');
    await h.save(author, caseA.id, { hoVaTen: 'Lê Văn <Ân> & CS' });
    assert.equal(((await firstDocument(caseA.id)).match(/Lê Văn <Ân> & CS/g) || []).length, 2);
    assert.match(await firstDocument(caseB.id), /PHIẾU TRÌNH KÝ/);
  });
  await check('Ô mới nhận từ mẫu sau khi phát hành vẫn đổi kiểu được; ô đã phát hành thì không', async () => {
    const { id } = await h.ok(admin, 'POST', '/v2/admin/workflows', { code: 'GIAY_TO', title: 'Giấy tờ', workspace: 'INVESTOR' });
    await h.editDraft(admin, id, (draft) => { draft.documents.GT = { code: 'GT', title: 'Giấy giới thiệu', kind: 'OTHER', templateVersionId: null, required: true, bindings: { byName: {}, byOccurrence: {} }, repeats: {} }; });
    const first = await h.template(admin, 'GT_1', docx(p('Người phối hợp {{hoVaTen}}')));
    assert.deepEqual((await h.attach(admin, id, 'GT', first.versionId)).createdFields, ['hoVaTen']);
    assert.deepEqual((await h.ok(admin, 'GET', `/v2/admin/workflows/${id}`)).draft.steps.NHAP_LIEU.fields, [{ key: 'hoVaTen', required: true }]);
    await h.publish(admin, id);
    const later = await h.template(admin, 'GT_2', docx(p('Người phối hợp {{hoVaTen}}, mã thẻ {{maThe}}')));
    assert.deepEqual((await h.attach(admin, id, 'GT', later.versionId)).createdFields, ['maThe']);
    const workflow = await h.ok(admin, 'GET', `/v2/admin/workflows/${id}`);
    const { maThe, hoVaTen } = workflow.draft.fields;
    assert.deepEqual([workflow.releasedFields.includes(hoVaTen.id), workflow.releasedFields.includes(maThe.id)], [true, false]);
    const save = (key: string) => { const draft = structuredClone(workflow.draft); draft.fields[key].type = 'textarea'; return [admin, 'PUT', `/v2/admin/workflows/${id}/draft`, { draft }, { 'If-Match': `"${workflow.draftRevision}"` }] as const; };
    await h.fails(422, 'FIELD_TYPE_IMMUTABLE', ...save('hoVaTen'));
    await h.ok(...save('maThe'));
  });
  await check('Cấu hình riêng của dự án không áp dụng cho dự án khác; người ngoài không sửa được', async () => {
    await h.fails(422, 'SCOPE_MISMATCH', admin, 'POST', `/v2/admin/releases/${variantRelease.id}/activate`, { scopeKind: 'PROJECT', scopeKey: b.id, reason: 'thử' });
    await h.fails(422, 'SCOPE_MISMATCH', admin, 'POST', `/v2/admin/releases/${variantRelease.id}/activate`, { scopeKind: 'WORKSPACE', reason: 'thử' });
    await h.flag(admin, 'ADMIN_UI', true);
    const designer = await h.user('Thiết kế dự án', ['workflow:design-project']);
    await h.fails(403, null, designer, 'PUT', `/v2/admin/workflows/${variant.id}/draft`, { draft: variant.draft }, { 'If-Match': '"1"' });
    await h.prisma.projectMember.create({ data: { projectId: a.id, userId: designer.id, role: 'OWNER', addedBy: author.id } });
    assert.ok(await h.ok(designer, 'GET', `/v2/admin/workflows/${variant.id}`));
    await h.fails(403, null, designer, 'GET', `/v2/admin/workflows/${standard}`);
    await h.fails(403, null, designer, 'POST', '/v2/admin/releases', { workflowId: variant.id, note: 'x' }, { 'If-Match': '"1"' });
    await h.fails(403, null, outsider, 'GET', '/v2/admin/templates');
  });
  await check('T08 V03 thêm bước minh chứng theo boolean ở v2; hồ sơ v1 giữ luồng cũ', async () => {
    await h.editDraft(admin, standard, (draft) => {
      draft.fields.canMinhChung = { id: randomUUID(), key: 'canMinhChung', label: 'Cần minh chứng khảo sát', type: 'boolean', source: { kind: 'INPUT' } };
      draft.steps.QUYET_DINH.fields.push({ key: 'canMinhChung', required: true });
      draft.steps.MINH_CHUNG = { key: 'MINH_CHUNG', title: 'Minh chứng khảo sát', type: 'ATTACHMENT', when: { op: 'eq', field: 'canMinhChung', value: true }, skipReason: 'Không cần khảo sát', attachments: [{ code: 'MC_PDF', label: 'Biên bản khảo sát', accept: ['pdf'], required: true }], next: [{ to: 'THAM_DINH' }] };
      draft.steps.QUYET_DINH.next = [{ to: 'MINH_CHUNG' }];
      draft.stepOrder.splice(draft.stepOrder.indexOf('THAM_DINH'), 0, 'MINH_CHUNG');
    });
    v2 = await h.publish(admin, standard, 'Thêm minh chứng');
    await h.activate(admin, v2.id);
    assert.equal(await releaseOf(running.id), v1.id);
    await draftEstimate(h, author, running.id);
    assert.equal((await h.current(author, running.id)).activeStep, 'THAM_DINH');
    for (const [value, step] of [[true, 'MINH_CHUNG'], [false, 'THAM_DINH']] as const) {
      const { id } = await open(b.id);
      await draftEstimate(h, author, id).catch((error) => assert.match(error.message, /canMinhChung|minh chứng/));
      await h.save(author, id, { canMinhChung: value });
      await h.act(author, id, 'COMPLETE');
      const view = await h.current(author, id);
      assert.equal(view.activeStep, step);
      if (value) { await h.refuse(422, 'ATTACHMENT_REQUIRED', author, id, 'COMPLETE'); await h.upload(author, id, 'MC_PDF', PDF, 'khao-sat.pdf'); await h.act(author, id, 'COMPLETE'); }
      else assert.equal(view.steps.find((item: any) => item.key === 'MINH_CHUNG').reason, 'Không cần khảo sát');
    }
  });
  await check('T23 V09 quay lui con trỏ: hồ sơ mới về v1; hồ sơ v1 và v2 đang chạy vẫn duyệt xong', async () => {
    const onV2 = await open(b.id);
    assert.equal(await releaseOf(onV2.id), v2.id);
    await h.activate(admin, v1.id);
    const after = await open(b.id);
    assert.equal(await releaseOf(after.id), v1.id);
    assert.equal((await approve(h, author, reviewer, approver, running.id)).state, 'COMPLETED');
    await draftEstimate(h, author, onV2.id).catch(() => undefined);
    await h.save(author, onV2.id, { canMinhChung: false });
    await h.act(author, onV2.id, 'COMPLETE');
    assert.equal((await approve(h, author, reviewer, approver, onV2.id)).state, 'COMPLETED');
    assert.equal(await releaseOf(onV2.id), v2.id);
  });
  await check('V05 nhận bản chuẩn v2 vào biến thể A: giữ tùy chỉnh, chặn xung đột chưa chọn', async () => {
    await h.editDraft(admin, variant.id, (draft) => { draft.steps.QUYET_DINH.title = 'Quyết định của A'; });
    await h.editDraft(admin, standard, (draft) => { draft.steps.QUYET_DINH.title = 'Quyết định dự toán'; draft.fields.nguonVon.label = 'Nguồn vốn thực hiện'; });
    const v3 = await h.publish(admin, standard, 'Đổi nhãn');
    const diff = await h.ok(admin, 'GET', `/v2/admin/workflows/${variant.id}/upstream`);
    assert.deepEqual([diff.baseVersion, diff.targetVersion], [1, 3]);
    const clash = diff.changes.filter((item: any) => item.conflict).map((item: any) => item.path);
    assert.deepEqual(clash, ['steps/QUYET_DINH/title']);
    const accepted = diff.changes.map((item: any) => item.path);
    const revision = { 'If-Match': `"${diff.draftRevision}"` };
    await h.fails(409, 'MERGE_CONFLICT', admin, 'POST', `/v2/admin/workflows/${variant.id}/merge`, { releaseId: v3.id, accepted }, revision);
    const merged = await h.ok(admin, 'POST', `/v2/admin/workflows/${variant.id}/merge`, { releaseId: v3.id, accepted, resolutions: { [clash[0]]: 'OURS' } }, revision);
    assert.equal(merged.draft.steps.QUYET_DINH.title, 'Quyết định của A');
    assert.ok(merged.draft.fields.hoVaTen && merged.draft.steps.MINH_CHUNG && merged.draft.fields.nguonVon.label === 'Nguồn vốn thực hiện');
    assert.equal(merged.draft.documents.DT01.templateVersionId, (await h.ok(admin, 'GET', `/v2/admin/releases/${variantRelease.id}`)).manifest.documents.DT01.templateVersionId);
    await h.publish(admin, variant.id, 'Nhận bản chuẩn v3');
  });
  await check('V07 hai người cùng sửa, cùng phát hành, cùng kích hoạt: không có hai bản cùng hiệu lực', async () => {
    const view = await h.ok(admin, 'GET', `/v2/admin/workflows/${standard}`);
    const save = (title: string) => h.call(admin, 'PUT', `/v2/admin/workflows/${standard}/draft`, { draft: { ...view.draft, title } }, { 'If-Match': `"${view.draftRevision}"` });
    assert.deepEqual((await Promise.all([save('Một'), save('Hai')])).map((reply) => reply.status).sort(), [200, 409]);
    const { draftRevision } = await h.ok(admin, 'GET', `/v2/admin/workflows/${standard}`);
    const publish = () => h.call(admin, 'POST', '/v2/admin/releases', { workflowId: standard, note: 'song song' }, { 'If-Match': `"${draftRevision}"` });
    assert.deepEqual((await Promise.all([publish(), publish()])).map((reply) => reply.status).sort(), [201, 409]);
    await Promise.all([v1.id, v2.id, v1.id, v2.id].map((id) => h.call(admin, 'POST', `/v2/admin/releases/${id}/activate`, { scopeKind: 'WORKSPACE', reason: 'đua' })));
    const active = (await h.ok(admin, 'GET', '/v2/admin/activations')).filter((item: any) => item.active && item.scopeKind === 'WORKSPACE' && item.caseType === 'ESTIMATE');
    assert.equal(active.length, 1);
  });
  await check('Dự án ép dùng bản riêng đã hết hạn: dừng và giải thích, không rơi về bản chung', async () => {
    const c = await newProject('Dự án C');
    await h.activate(admin, v1.id, 'PROJECT', c.id, { exclusive: true, effectiveTo: new Date(Date.now() + 1_500).toISOString() });
    await new Promise((resolve) => setTimeout(resolve, 1_700));
    await h.fails(409, 'PROJECT_CONFIG_EXPIRED', author, 'POST', '/v2/cases', { workspace: 'INVESTOR', projectId: c.id, caseType: 'ESTIMATE' }, key());
  });
  await check('V04 V08 nâng cấp có chọn lọc: báo mất dữ liệu, thiếu trường mới; đang duyệt và đã duyệt thì không cho', async () => {
    const { id } = await open(project.id);
    const from = await releaseOf(id);
    await draftEstimate(h, author, id).catch(() => undefined);
    const copy = await h.ok(admin, 'POST', '/v2/admin/workflows', { code: 'DU_TOAN_MOI', releaseId: from });
    await h.editDraft(admin, copy.id, (draft) => {
      draft.fields.namThucHien = { ...draft.fields.namThucHien, id: randomUUID(), type: 'text', min: undefined, max: undefined };
      draft.fields.donViPhoiHop = { id: randomUUID(), key: 'donViPhoiHop', label: 'Đơn vị phối hợp', type: 'text', source: { kind: 'INPUT' } };
      draft.steps.PHIEU.fields.push({ key: 'donViPhoiHop', required: true });
      draft.fields.nguonVon.label = 'Nhãn mới của nguồn vốn';
    });
    const target = await h.publish(admin, copy.id);
    const revision = async () => ({ 'If-Match': `"${(await h.current(author, id)).revision}"` });
    await h.fails(403, null, author, 'POST', `/v2/cases/${id}/upgrade/preview`, { releaseId: target.id }, await revision());
    const preview = await h.ok(admin, 'POST', `/v2/cases/${id}/upgrade/preview`, { releaseId: target.id }, await revision());
    assert.deepEqual(preview.lost.map((item: any) => item.fieldKey), ['namThucHien']);
    assert.ok(preview.missing.some((item: any) => item.fieldKey === 'donViPhoiHop'));
    assert.equal(await releaseOf(id), from);
    await h.fails(422, 'UPGRADE_DATA_LOSS', admin, 'POST', `/v2/cases/${id}/upgrade`, { releaseId: target.id, reason: 'thử' }, await revision());
    const before = (await h.current(author, id)).data;
    await h.ok(admin, 'POST', `/v2/cases/${id}/upgrade`, { releaseId: target.id, reason: 'Theo đề nghị của người lập', acceptLost: ['namThucHien'] }, await revision());
    const view = await h.current(author, id);
    assert.equal(view.activeStep, 'PHIEU');
    assert.equal(view.data.nguonVon, before.nguonVon);
    assert.equal(view.fields.nguonVon.label, 'Nhãn mới của nguồn vốn');
    assert.deepEqual(view.data.goiThau, before.goiThau);
    assert.ok((await h.prisma.wfCaseRevision.findMany({ where: { caseId: id } })).some((item) => (item.data as any).namThucHien === 2027));
    await h.fails(409, 'CASE_CLOSED', admin, 'POST', `/v2/cases/${running.id}/upgrade`, { releaseId: target.id, reason: 'x' }, { 'If-Match': `"${(await h.current(author, running.id)).revision}"` });
    await h.save(author, id, { donViPhoiHop: 'Phòng CNTT' });
    await h.act(author, id, 'COMPLETE'); await h.save(author, id, { namThucHien: 'Năm 2027' }); await h.act(author, id, 'COMPLETE');
    const rest = await h.current(author, id);
    if (rest.activeStep === 'QUYET_DINH') { await h.save(author, id, { soQuyetDinh: '21/QĐ', ngayQuyetDinh: '2027-01-12', ...(rest.fields.canMinhChung ? { canMinhChung: false } : {}) }); await h.act(author, id, 'COMPLETE'); }
    await h.act(author, id, 'SUBMIT', { recipientId: reviewer.id });
    await h.fails(409, 'CASE_IN_REVIEW', admin, 'POST', `/v2/cases/${id}/upgrade`, { releaseId: from, reason: 'x' }, await revision());
    // V06: phát hành và đổi con trỏ khi đang duyệt không đụng tới bộ đang duyệt.
    await h.activate(admin, v2.id, 'PROJECT', project.id);
    await h.act(reviewer, id, 'FORWARD', { recipientId: approver.id });
    assert.equal((await h.act(approver, id, 'FINAL_APPROVE')).state, 'COMPLETED');
    assert.equal(await releaseOf(id), target.id);
  });
  await check('T22 V10 nhập bộ khởi tạo: thử trước không ghi, ngắt giữa chừng rồi chạy lại không nhân đôi', async () => {
    const count = async () => [await h.prisma.wfTemplateVersion.count(), await h.prisma.wfWorkflow.count()];
    const start = await count();
    const dry = await h.ok(admin, 'POST', '/v2/admin/presets/import', { dryRun: true });
    assert.deepEqual(await count(), start);
    assert.ok(dry.report.every((item: any) => item.templates.every((template: any) => template.status !== 'MISSING')), JSON.stringify(dry.report.flatMap((item: any) => item.templates.filter((template: any) => template.status === 'MISSING'))));
    const upload = h.minio.upload.bind(h.minio); let left = 5;
    (h.minio as any).upload = async (...args: [string, Buffer, string]) => { left -= 1; if (left < 0) throw new Error('ngắt thử'); return upload(...args); };
    assert.equal((await h.call(admin, 'POST', '/v2/admin/presets/import', { codes: ['KHLCNT', 'TT_TRIEN_KHAI'] })).status, 500);
    (h.minio as any).upload = upload;
    await h.ok(admin, 'POST', '/v2/admin/presets/import', { codes: ['KHLCNT', 'TT_TRIEN_KHAI'] });
    const once = await count();
    const again = await h.ok(admin, 'POST', '/v2/admin/presets/import', { codes: ['KHLCNT', 'TT_TRIEN_KHAI'] });
    assert.deepEqual(await count(), once);
    assert.ok(again.report.every((item: any) => item.workflow === 'EXISTS' && item.templates.every((template: any) => template.status === 'EXISTS')));
    const versions = await h.prisma.wfTemplateVersion.findMany();
    assert.equal(new Set(versions.map((item) => `${item.templateId}:${item.sha256}`)).size, versions.length);
    const imported = await h.prisma.wfWorkflow.findFirstOrThrow({ where: { code: 'KHLCNT' } });
    const error = await h.fails(422, 'RELEASE_INVALID', admin, 'POST', '/v2/admin/releases', { workflowId: imported.id, note: 'x' }, { 'If-Match': '"1"' });
    assert.ok(error.issues.some((issue: any) => issue.code === 'BUSINESS_DECISION_PENDING'));
  });
  await check('Chạy song song: so văn bản hệ cũ với quy trình mới, không ghi gì', async () => {
    const legacy = await h.ok(author, 'POST', '/documents', { type: 'TT_DUTOAN', projectId: project.id, data: { SoVanBan: '15/TTr', NgayBanHanh: '2027-01-05', CanCu: ['Luật'], packages: [{ TenGoiThau: 'Gói 1', GiaDuToanGoiThau: 1_000_000 }] } });
    await h.fails(403, 'FEATURE_OFF', admin, 'POST', '/v2/admin/shadow', { documentId: legacy.id, releaseId: v1.id });
    await h.flag(admin, 'SHADOW', true);
    const before = [await h.prisma.wfCase.count(), await h.prisma.wfArtifact.count(), await h.prisma.document.count()];
    const result = await h.ok(admin, 'POST', '/v2/admin/shadow', { documentId: legacy.id, releaseId: v1.id });
    assert.ok(Array.isArray(result.differences) && result.differences.length > 0);
    assert.deepEqual([await h.prisma.wfCase.count(), await h.prisma.wfArtifact.count(), await h.prisma.document.count()], before);
  });
  await check('Lịch sử cấu hình đầy đủ, khôi phục được bản nháp cũ; thư viện trường giữ ID và kiểu', async () => {
    const history = await h.ok(admin, 'GET', `/v2/admin/workflows/${standard}/history`);
    assert.ok(history.every((item: any) => item.actorName && item.createdAt));
    const target = history.filter((item: any) => item.restorable).at(-1);
    const view = await h.ok(admin, 'GET', `/v2/admin/workflows/${standard}`);
    const restored = await h.ok(admin, 'POST', `/v2/admin/workflows/${standard}/restore`, { eventId: target.id }, { 'If-Match': `"${view.draftRevision}"` });
    assert.equal(restored.draftRevision, view.draftRevision + 1);
    const definition = { id: randomUUID(), key: 'hoTenChung', label: 'Họ và tên', type: 'text', source: { kind: 'INPUT' } };
    const saved = await h.ok(admin, 'PUT', '/v2/admin/fields', { definition });
    await h.fails(409, 'FIELD_TYPE_IMMUTABLE', admin, 'PUT', '/v2/admin/fields', { definition: { ...definition, type: 'integer' }, expectedVersion: saved.version });
    await h.fails(409, 'REVISION_CONFLICT', admin, 'PUT', '/v2/admin/fields', { definition, expectedVersion: 99 });
    assert.equal((await h.ok(admin, 'PUT', '/v2/admin/fields', { definition: { ...definition, label: 'Họ tên đầy đủ' }, expectedVersion: 1 })).version, 2);
  });
  await check('T04 tệp mẫu hỏng bị từ chối, không tạo phiên bản, không để lại tệp', async () => {
    const before = await h.prisma.wfTemplateVersion.count();
    await h.fails(422, null, admin, 'POST', '/v2/admin/templates', h.file(PDF, 'x.docx', { code: 'HONG', title: 'Hỏng' }));
    await h.fails(422, null, admin, 'POST', '/v2/admin/templates', h.file(docx(p('a'), { extra: { 'word/vbaProject.bin': 'x' } }), 'x.docx', { code: 'HONG', title: 'Hỏng' }));
    assert.equal(await h.prisma.wfTemplateVersion.count(), before);
    assert.equal(await h.prisma.wfTemplate.count({ where: { code: 'HONG' } }), 0);
    const buffer = DT01('gửi hai lần');
    await h.template(admin, 'DT01', buffer);
    const same = await h.template(admin, 'DT01', buffer);
    assert.equal(same.reused, true);
    await h.fails(403, null, await h.user('Chỉ thiết kế', ['workflow:design', ...AUTHOR]), 'POST', '/v2/admin/templates', h.file(DT01('khác'), 'x.docx', { code: 'DT01', title: 'x' }));
  });
  await h.close();
  finish();
}
main().then(() => process.exit(process.exitCode || 0), (error) => { console.error(error); process.exit(1); });
