import * as assert from 'node:assert/strict';
import { ApprovalTargetType } from '@prisma/client';
import { ApprovalsService } from '../src/approvals/approvals.service';

async function main() {
  const project = {
    id: 'legacy-book-project', createdBy: 'creator', projectId: null,
    reviewStatus: null, qdData: { soQuyetDinh: 'TEST-LEGACY', tenSach: 'TEST Legacy book', soGiayXacNhan: 'TEST-LEGACY-REG', ngayGiayXacNhan: '2026-10-15', soDangKyXuatBan: 'TEST-LEGACY-CODE', ngayHetHanQuyetDinh: '2027-06-30', nguoiPheDuyet: 'TEST Legacy signer' },
    gdnDocuments: [{ status: 'APPROVED' }],
    pcdiDocuments: [{ status: 'COMPLETED' }],
  };
  const prisma: any = {
    user: { findUnique: async () => ({ name: 'Creator', role: 'USER' }) },
    datSachProject: { findUnique: async () => project },
  };
  const service = new ApprovalsService(prisma, {} as any);
  const submit = () => (service as any).validateTargetForSubmission('creator', {
    targetType: ApprovalTargetType.DAT_SACH_DECISION,
    targetId: project.id, approverId: 'approver',
  });
  const result = await submit();
  assert.equal(result.label, 'Quyết định đặt sách');
  project.pcdiDocuments[0].status = 'DRAFT';
  await assert.rejects(submit, /phải hoàn thành/);
  console.log('Legacy approved book sources accepted; unfinished sources rejected.');
}

void main();
