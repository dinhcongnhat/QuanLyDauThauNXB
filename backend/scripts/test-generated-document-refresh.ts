import * as assert from 'assert';
import { ContractorSelectionService } from '../src/contractor-selection/contractor-selection.service';
import { PaymentService } from '../src/payment/payment.service';

process.env.ONLYOFFICE_JWT_SECRET ||= 'test-onlyoffice-fixture-key';

async function main() {
  for (const kind of ['lcnt', 'payment']) {
    let step: any = {
      id: 'TEST_DEVICE_STEP', status: 'IN_PROGRESS', approvalStatus: 'NO_APPROVAL_REQUIRED',
      stepKey: 'to_trinh_kqlcnt', title: 'TEST_DEVICE', data: { TenNhaThau: 'OLD' },
      attachmentPath: 'old-generated-document.docx', contractorSelectionId: 'TEST_DEVICE_LCNT',
      paymentId: 'TEST_DEVICE_PAYMENT',
      contractorSelection: { projectId: 'TEST_DEVICE_PROJECT', createdBy: 'TEST_DEVICE_ADMIN' },
      payment: { projectId: 'TEST_DEVICE_PROJECT', createdBy: 'TEST_DEVICE_ADMIN' },
    };
    const stepStore = {
      findUnique: async () => step,
      update: async (args: any) => { step = { ...step, ...args.data }; return step; },
    };
    const prisma: any = {
      procurementStep: stepStore, paymentStep: stepStore,
      user: { findUnique: async () => ({ role: 'ADMIN' }) },
      contractorSelection: { findUnique: async () => ({ projectId: 'TEST_DEVICE_PROJECT' }) },
      payment: { findUnique: async () => ({ projectId: 'TEST_DEVICE_PROJECT' }) },
      projectLog: { create: async () => ({}) },
      $transaction: async (run: any) => run(prisma),
    };
    const jwt: any = { sign: () => 'test-token' };
    const service = kind === 'lcnt'
      ? new ContractorSelectionService(prisma, {} as any, jwt, {} as any)
      : new PaymentService(prisma, {} as any, {} as any, jwt);
    const updated = await service.updateStepData(step.id, { TenNhaThau: 'NEW' }, 'TEST_DEVICE_ADMIN');
    assert.equal((updated.data as Record<string, unknown>).TenNhaThau, 'NEW');
    assert.equal(updated.attachmentPath, null, `${kind}: late edit must invalidate previously generated DOCX preview`);
    console.log(`PASS ${kind}: edited form invalidates old generated document`);

    const uploadId = 'cc9cddbd-90d1-4563-afa0-5191b1b69baf';
    const separator = kind === 'lcnt' ? '/' : '-';
    const upload = `${kind}/TEST/workflow/${uploadId}${separator}${'Tên tệp dài '.repeat(20)}.docx`;
    const key = async (path: string) => (await service.getOnlyofficeConfigForFile(path)).editorConfig.document.key;
    const uploadKey = await key(upload);
    assert.match(uploadKey, /^[a-zA-Z0-9._=-]{1,128}$/);
    assert.equal(await key(upload), uploadKey);
    assert.notEqual(await key(`${upload}-another.docx`), uploadKey);

    const mutable = `${kind}/TEST/workflow/document.docx`;
    assert.notEqual(await key(mutable), await key(mutable));
    console.log(`PASS ${kind}: immutable uploads reuse a valid editor key and regenerated files get a fresh key`);
  }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
