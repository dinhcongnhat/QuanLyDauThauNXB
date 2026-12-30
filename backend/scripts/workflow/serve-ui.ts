import { writeFileSync } from 'node:fs';
import { cast, estimateWorkflow } from './estimate';
import { docx, p } from './fixtures';
import { boot } from './harness';

/** Máy chủ thử cho kiểm thử giao diện: CSDL riêng, người dùng giả, đã có quy trình dự toán v1. Không dùng cho môi trường thật. */
async function main() {
  const output = process.env.WF_UI_SESSION;
  if (!output || !process.env.WF_TEST_PORT) throw new Error('Cần WF_TEST_PORT và WF_UI_SESSION (tệp ghi phiên thử)');
  const h = await boot('ui');
  const { admin, author, reviewer, approver, project } = await cast(h);
  const writer = await h.user('Người soạn D', ['feature:equipment-procurement', 'doc:create', 'feature:projects']);
  await h.prisma.projectMember.create({ data: { projectId: project.id, userId: writer.id, role: 'MEMBER', addedBy: author.id } });
  const other = await h.prisma.project.create({ data: { tenDuAn: 'Dự án B thử', procurementType: 'THAU_THIET_BI', createdBy: author.id, members: { create: { userId: author.id, role: 'OWNER', addedBy: author.id } } } });
  // Mỗi người chỉ có đúng một loại quyền, để kiểm tra menu và đường dẫn theo vai trò.
  const designer = await h.user('Quản trị mẫu E', ['template:manage', 'workflow:design', 'workflow:publish']);
  const small = await h.user('Người lập gói nhỏ F', ['feature:book-procurement', 'feature:projects', 'budget:create', 'budget:read']);
  const watcher = await h.user('Người theo dõi G', ['dossier:monitor']);
  const guard = await h.user('Người giám sát I', ['security:monitor']);
  const nobody = await h.user('Chưa cấp quyền H', []);
  // WF_UI_PLAIN=1: chưa bật luồng nào, dùng để thử biểu mẫu có sẵn và việc bật luồng.
  let workflowId = ''; let releaseId = '';
  if (!process.env.WF_UI_PLAIN) {
    workflowId = await estimateWorkflow(h, admin);
    releaseId = (await h.publish(admin, workflowId, 'Bản đầu')).id;
    await h.activate(admin, releaseId);
    await h.flag(admin, 'CREATE', true);
  }
  // Có OPENDLP_URL thì thêm tệp chứa số bịa để thử trang Giám sát an ninh.
  if (process.env.OPENDLP_URL) {
    for (const { key } of await h.minio.list()) if (key.startsWith('chat/')) await h.minio.delete(key);
    await h.minio.upload(`chat/${project.id}/giay-to-ca-nhan.docx`, docx(p('Căn cước công dân số 001085012345') + p('Tài khoản ngân hàng: 0011004288888')), 'application/octet-stream');
    await h.minio.upload(`chat/${project.id}/anh-chup.png`, Buffer.from([0x89, 0x50, 0x4e, 0x47]), 'image/png');
    if (!process.env.WF_UI_PLAIN) await h.prisma.document.create({ data: { projectId: project.id, createdBy: author.id, procurementType: 'THAU_THIET_BI', type: 'TT_DUTOAN', status: 'DRAFT', data: { soTaiKhoan: '0011004288888' } } });
  }
  const template = `${output}.mau-rieng.docx`;
  writeFileSync(template, docx(p('PHIẾU RIÊNG CỦA DỰ ÁN') + p('Dự án {{TenDuAn}}. Người phối hợp: {{HoVaTen}}') + p('Nhắc lại: {{HoVaTen}}')));
  writeFileSync(output, JSON.stringify({ users: { admin, author, reviewer, approver, writer, designer, small, watcher, guard, nobody }, project: { id: project.id, name: project.tenDuAn }, other: { id: other.id, name: other.tenDuAn }, workflowId, releaseId, template }), { mode: 0o600 });
  console.log(`Máy chủ thử: ${h.url}`);
}
main().catch((error) => { console.error(error); process.exit(1); });
