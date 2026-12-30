import { ANNEX, DT01, DT02, DT03, PACKAGES } from './fixtures';
import { Harness, User } from './harness';

export const FORM1 = { goiThau: PACKAGES, thuTruong: 'Trần Thị Bình', ngayPhieu: '2027-01-05' };
export const FORM2 = { canCu: ['Luật Đấu thầu', 'Nghị định về mua sắm'], thuyetMinh: 'Đầu tư hạ tầng', mucTieu: 'Ba gói thầu', namThucHien: 2027, nguonVon: 'Ngân sách nhà nước', soToTrinh: '15/TTr-VP', ngayToTrinh: '2027-01-06' };
export const FORM3 = { soQuyetDinh: '20/QĐ-NXB', ngayQuyetDinh: '2027-01-10' };

/** Quy trình dự toán dựng từ bộ khởi tạo và ba mẫu tự tạo của kiểm thử. */
export async function estimateWorkflow(h: Harness, admin: User) {
  const workflow = await h.ok(admin, 'POST', '/v2/admin/workflows', { code: 'DU_TOAN', presetCode: 'DU_TOAN' });
  for (const [code, buffer] of [['DT01', DT01()], ['DT02', DT02()], ['DT03', DT03()]] as const) await h.attach(admin, workflow.id, code, (await h.template(admin, code, buffer)).versionId);
  await h.editDraft(admin, workflow.id, (draft) => {
    h.decide(draft);
    const document = draft.documents.DT02;
    const line = Object.entries(document.bindings.byName).filter(([name]) => ['TenGoiThau', 'GiaDuToanGoiThau'].includes(name));
    line.forEach(([name]) => { delete document.bindings.byName[name]; });
  });
  // Đoạn chi phí lặp theo gói, chọn đúng hai vị trí trong đoạn.
  const view = await h.ok(admin, 'GET', `/v2/admin/workflows/${workflow.id}`);
  const analysis = (await h.ok(admin, 'GET', `/v2/admin/template-versions/${view.draft.documents.DT02.templateVersionId}/analysis`)).analysis;
  await h.editDraft(admin, workflow.id, (draft) => {
    const [name, price] = analysis.occurrences.filter((item: any) => item.context.includes('Chi phí'));
    const document = draft.documents.DT02;
    document.repeats.chiPhi = { id: 'chiPhi', kind: 'paragraph', anchor: name.id, collection: 'goiThau' };
    document.bindings.byOccurrence[name.id] = { field: 'row.ten' };
    document.bindings.byOccurrence[price.id] = { field: 'row.giaDuToan' };
    // Trường tạo thừa cho hai vị trí này không còn dùng.
    for (const step of Object.values<any>(draft.steps)) step.fields = step.fields?.filter((item: any) => !/^(tenGoiThau|giaDuToanGoiThau)/.test(item.key));
    for (const key of Object.keys(draft.fields)) if (/^(tenGoiThau|giaDuToanGoiThau)/.test(key)) delete draft.fields[key];
  });
  return workflow.id as string;
}

/** Soạn đủ ba văn bản tới bước chờ trình. */
export async function draftEstimate(h: Harness, author: User, id: string, annex = 'KHÁI TOÁN') {
  await h.save(author, id, FORM1);
  await h.act(author, id, 'COMPLETE');
  await h.save(author, id, FORM2);
  await h.upload(author, id, 'khaiToan', ANNEX(annex), 'Khái toán số 1.docx');
  await h.act(author, id, 'COMPLETE');
  await h.save(author, id, FORM3);
  await h.act(author, id, 'COMPLETE');
}
export async function approve(h: Harness, author: User, reviewer: User, approver: User, id: string) {
  await h.act(author, id, 'SUBMIT', { recipientId: reviewer.id });
  await h.act(reviewer, id, 'FORWARD', { recipientId: approver.id });
  return h.act(approver, id, 'FINAL_APPROVE');
}
export const AUTHOR = ['budget:create', 'plan:create', 'lcnt:create', 'payment:create', 'datsach:create', 'feature:projects', 'feature:equipment-procurement', 'feature:book-procurement'];
export async function cast(h: Harness) {
  const admin = await h.user('Quản trị cấu hình', [], { role: 'ADMIN' });
  const author = await h.user('Người lập A', AUTHOR, { position: 'Chuyên viên' });
  const reviewer = await h.user('Thẩm định B', ['approval:review']);
  const approver = await h.user('Duyệt cuối C', ['approval:final']);
  const outsider = await h.user('Người ngoài D', AUTHOR);
  const project = await h.prisma.project.create({ data: { tenDuAn: 'Dự án thử thiết bị', procurementType: 'THAU_THIET_BI', createdBy: author.id, members: { create: { userId: author.id, role: 'OWNER', addedBy: author.id } } } });
  return { admin, author, reviewer, approver, outsider, project };
}
