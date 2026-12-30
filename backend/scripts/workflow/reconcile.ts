import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { GetObjectCommand, ListObjectsV2Command } from '@aws-sdk/client-s3';
import { PrismaClient } from '@prisma/client';
import { createStorageClient } from '../../src/minio/s3-client';

/**
 * Đối soát chỉ đọc. Chụp số dòng và mã băm mọi bảng, phân bố trạng thái, danh mục tệp; so hai lần chụp.
 *   ts-node scripts/workflow/reconcile.ts chup truoc.json
 *   ts-node scripts/workflow/reconcile.ts so truoc.json sau.json
 * Tệp kết quả chỉ có số đếm, trạng thái, mã băm và khóa tệp; vẫn lưu ngoài Git.
 */
interface Snapshot { tables: Record<string, { rows: number; hash: string }>; groups: Record<string, number>; objects: Record<string, string>; problems: string[] }
const GROUPS: Array<[string, string]> = [['documents', 'type'], ['documents', 'status'], ['approval_requests', 'status'], ['contractor_selections', 'procurement_method'], ['payments', 'contract_package_type'], ['wf_cases', 'status'], ['wf_cases', 'case_type'], ['wf_tasks', 'status']];

async function capture(): Promise<Snapshot> {
  const prisma = new PrismaClient();
  const client = createStorageClient(); const bucket = process.env.MINIO_BUCKET || 'qldanxb';
  const result: Snapshot = { tables: {}, groups: {}, objects: {}, problems: [] };
  let artifacts: Array<{ path: string; sha256: string }> = [];
  await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
    const columns = await tx.$queryRaw<Array<{ table: string; column: string }>>`SELECT table_name AS "table", column_name AS "column" FROM information_schema.columns WHERE table_schema = 'public' AND table_name <> '_prisma_migrations'`;
    const tables = [...new Set(columns.map((item) => item.table))].sort();
    for (const table of tables) {
      const [row] = await tx.$queryRawUnsafe<any[]>(`SELECT count(*)::int AS rows, md5(coalesce(string_agg(h, '' ORDER BY h), '')) AS hash FROM (SELECT md5(t::text) AS h FROM "${table}" t) s`);
      result.tables[table] = row;
    }
    for (const [table, column] of GROUPS.filter(([table, column]) => columns.some((item) => item.table === table && item.column === column))) {
      for (const row of await tx.$queryRawUnsafe<any[]>(`SELECT "${column}"::text AS value, count(*)::int AS rows FROM "${table}" GROUP BY 1`)) result.groups[`${table}.${column}=${row.value}`] = row.rows;
    }
    if (!tables.includes('wf_cases')) return;
    const issue = async (label: string, sql: string) => { const [row] = await tx.$queryRawUnsafe<any[]>(`SELECT count(*)::int AS rows FROM (${sql}) s`); if (row.rows) result.problems.push(`${label}: ${row.rows}`); };
    await issue('Hồ sơ hoàn tất còn việc đang chờ', `SELECT 1 FROM wf_tasks t JOIN wf_cases c ON c.id = t.case_id WHERE t.status = 'PENDING' AND c.status IN ('COMPLETED', 'CANCELLED')`);
    await issue('Hồ sơ có hơn một việc đang chờ', `SELECT case_id FROM wf_tasks WHERE status = 'PENDING' GROUP BY 1 HAVING count(*) > 1`);
    await issue('Liên kết tới văn bản không còn', `SELECT 1 FROM wf_legacy_links l LEFT JOIN documents d ON d.id = l.legacy_id WHERE l.legacy_type = 'DOCUMENT' AND d.id IS NULL`);
    await issue('Thông báo lỗi chưa xử lý', `SELECT 1 FROM wf_outbox WHERE processed_at IS NULL AND attempts >= 10`);
    artifacts = await tx.$queryRawUnsafe(`SELECT object_path AS path, sha256 FROM wf_artifacts UNION SELECT object_path, sha256 FROM wf_template_versions`);
  }, { timeout: 600_000, maxWait: 30_000 });
  await prisma.$disconnect();
  let token: string | undefined;
  do {
    const page = await client.send(new ListObjectsV2Command({ Bucket: bucket, ContinuationToken: token }));
    for (const item of page.Contents || []) result.objects[item.Key!] = `${item.Size}:${item.ETag}`;
    token = page.NextContinuationToken;
  } while (token);
  for (let index = 0; index < artifacts.length; index += 8) {
    await Promise.all(artifacts.slice(index, index + 8).map(async ({ path, sha256 }) => {
      if (!result.objects[path]) { result.problems.push(`Thiếu tệp ${path}`); return; }
      const body = await (await client.send(new GetObjectCommand({ Bucket: bucket, Key: path }))).Body!.transformToByteArray();
      if (createHash('sha256').update(body).digest('hex') !== sha256) result.problems.push(`Sai mã băm ${path}`);
    }));
  }
  return result;
}

function compare(before: Snapshot, after: Snapshot): string[] {
  const lines: string[] = [];
  const diff = (label: string, left: Record<string, any>, right: Record<string, any>) => {
    for (const key of Object.keys(left)) if (JSON.stringify(left[key]) !== JSON.stringify(right[key])) lines.push(`${label} ${key}: ${JSON.stringify(left[key])} → ${JSON.stringify(right[key]) ?? 'mất'}`);
  };
  diff('Bảng', before.tables, after.tables); diff('Nhóm', before.groups, after.groups); diff('Tệp', before.objects, after.objects);
  return lines;
}

async function main() {
  const [mode, left, right] = process.argv.slice(2);
  if (mode === 'chup' && left) {
    const result = await capture();
    writeFileSync(left, JSON.stringify(result, null, 1));
    console.log(`${Object.keys(result.tables).length} bảng, ${Object.values(result.tables).reduce((sum, item) => sum + item.rows, 0)} dòng, ${Object.keys(result.objects).length} tệp, ${result.problems.length} bất thường`);
    result.problems.forEach((item) => console.log(`  ${item}`));
    process.exitCode = result.problems.length ? 1 : 0;
  } else if (mode === 'so' && left && right) {
    const [before, after] = [left, right].map((path) => JSON.parse(readFileSync(path, 'utf8')) as Snapshot);
    const lines = compare(before, after);
    console.log(lines.length ? lines.join('\n') : 'Mọi bảng, nhóm và tệp có ở lần trước đều không đổi');
    const added = Object.keys(after.tables).filter((name) => !before.tables[name]);
    if (added.length) console.log(`Bảng mới: ${added.join(', ')}`);
    process.exitCode = lines.length ? 1 : 0;
  } else throw new Error('Cách dùng: reconcile.ts chup <tệp> | so <trước> <sau>');
}
main().catch((error) => { console.error(error.message); process.exitCode = 1; });
