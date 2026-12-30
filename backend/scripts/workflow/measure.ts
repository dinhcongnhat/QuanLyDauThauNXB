import { performance } from 'node:perf_hooks';
import { boot } from './harness';

/** Đo p95 và số thao tác CSDL trên dữ liệu giả. Phần đường cũ chạy được cả trên mã trước khi thay đổi để so cùng dữ liệu. */
async function main() {
  const h = await boot('measure');
  const legacyOnly = process.env.WF_MEASURE === 'legacy';
  let operations = 0;
  h.prisma.$use((params, next) => { operations += 1; return next(params); });
  const rows: string[] = [];
  const measure = async (label: string, work: (index: number) => Promise<unknown>, times = 40) => {
    for (let index = 0; index < 3; index += 1) await work(index);
    operations = 0;
    const spent: number[] = [];
    for (let index = 0; index < times; index += 1) { const start = performance.now(); await work(index + 3); spent.push(performance.now() - start); }
    spent.sort((left, right) => left - right);
    rows.push(`| ${label} | ${spent[Math.floor(times / 2)].toFixed(1)} | ${spent[Math.ceil(times * 0.95) - 1].toFixed(1)} | ${(operations / times).toFixed(1)} |`);
  };
  const author = await h.user('Người lập', ['budget:create', 'plan:create', 'lcnt:create', 'payment:create', 'feature:projects', 'feature:equipment-procurement', 'approval:review']);
  const projects = await Promise.all(Array.from({ length: 20 }, (_, index) => h.prisma.project.create({ data: { tenDuAn: `Dự án ${index}`, procurementType: 'THAU_THIET_BI', createdBy: author.id, members: { create: { userId: author.id, role: 'OWNER', addedBy: author.id } } } })));
  const packages = Array.from({ length: 10 }, (_, index) => ({ id: `p${index}`, TenGoiThau: `Gói ${index}`, GiaDuToanGoiThau: '1.000.000' }));
  await h.prisma.document.createMany({ data: projects.flatMap((project) => Array.from({ length: 10 }, (_, index) => ({ type: index % 2 ? 'QD_DUTOAN' as const : 'TT_DUTOAN' as const, status: 'APPROVED' as const, projectId: project.id, createdBy: author.id, data: { SoVanBan: `${index}`, packages } }))) });
  const document = await h.prisma.document.findFirstOrThrow({ where: { type: 'QD_DUTOAN' } });
  await measure('Đường cũ: số việc chờ duyệt', () => h.ok(author, 'GET', '/approvals/pending-count'));
  await measure('Đường cũ: kho văn bản, 200 văn bản', () => h.ok(author, 'GET', '/document-warehouse'));
  await measure('Đường cũ: dựng Word quyết định dự toán', () => h.ok(author, 'GET', `/documents/${document.id}/download`), 20);
  if (!legacyOnly) {
    const { estimateWorkflow, draftEstimate } = await import('./estimate');
    const { FORM1 } = await import('./estimate');
    const admin = await h.user('Quản trị', [], { role: 'ADMIN' });
    const workflowId = await estimateWorkflow(h, admin);
    await h.activate(admin, (await h.publish(admin, workflowId)).id);
    await h.flag(admin, 'CREATE', true, { caseType: 'ESTIMATE' });
    const cases: string[] = [];
    for (let index = 0; index < 100; index += 1) cases.push((await h.create(author, { projectId: projects[index % 20].id, caseType: 'ESTIMATE' })).id);
    await measure('Quy trình mới: danh sách, 100 hồ sơ', () => h.ok(author, 'GET', '/v2/cases'));
    await measure('Quy trình mới: mở một hồ sơ', (index) => h.current(author, cases[index]));
    await measure('Quy trình mới: lưu ba gói (gồm đọc phiên bản)', (index) => h.save(author, cases[index], FORM1));
    const full = cases[99];
    await draftEstimate(h, author, full);
    await measure('Quy trình mới: xem thử tờ trình có phụ lục', async () => { const reply = await h.call(author, 'GET', `/v2/cases/${full}/preview/DT02`); if (reply.status !== 200) throw new Error(String(reply.status)); }, 20);
    await measure('Đường cũ khi có 100 hồ sơ mới: số việc chờ duyệt', () => h.ok(author, 'GET', '/approvals/pending-count'));
    await measure('Đường cũ khi có 100 hồ sơ mới: kho văn bản', () => h.ok(author, 'GET', '/document-warehouse'));
  }
  console.log(`| Việc đo | Trung vị (ms) | p95 (ms) | Thao tác CSDL |\n|---|---|---|---|\n${rows.join('\n')}\nBộ nhớ tiến trình: ${Math.round(process.memoryUsage().rss / 1048576)} MB`);
  await h.close();
}
main().then(() => process.exit(process.exitCode || 0), (error) => { console.error(error); process.exit(1); });
