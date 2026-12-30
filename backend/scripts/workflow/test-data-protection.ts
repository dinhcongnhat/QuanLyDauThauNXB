import * as assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { check, docx, finish, p } from './fixtures';
import { boot, User } from './harness';
import { LeakGuard } from '../../src/operation-logs/leak-guard';

/** Dò dữ liệu nhạy cảm bằng OpenDLP thật và đọc cảnh báo từ Wazuh thật. Mọi số đều bịa. */
async function main() {
  if (!process.env.OPENDLP_URL) throw new Error('Cần OPENDLP_URL. Dựng cụm thử theo docs/refactor/TEST_REPORT.md mục 6');
  const feed = process.env.WF_TEST_FEED_DIR || mkdtempSync(join(tmpdir(), 'qldt-feed-'));
  process.env.OPERATION_LOG_DIR = feed;
  const h = await boot('data_protection');
  for (const { key } of await h.minio.list()) await h.minio.delete(key);
  const maker = ['feature:projects', 'feature:equipment-procurement', 'budget:create', 'budget:read', 'doc:read', 'doc:create'];
  const [admin, author, watcher, plain] = [await h.user('Quản trị', [], { role: 'ADMIN' }), await h.user('Người lập', maker), await h.user('Người giám sát', ['security:monitor']), await h.user('Người xem nhật ký', ['log:read', 'dossier:monitor'])];
  const db = h.prisma;
  const [cccd, account] = ['001085012345', '0011004288888'];
  const project = await h.ok(author, 'POST', '/projects', { tenDuAn: 'Dự án có dữ liệu nhạy cảm', procurementType: 'THAU_THIET_BI' });
  const make = (data: any) => db.document.create({ data: { projectId: project.id, createdBy: author.id, procurementType: 'THAU_THIET_BI', type: 'TT_DUTOAN', status: 'DRAFT', data } });
  const [bank, clean] = [await make({ TenDuAn: 'A', soTaiKhoan: account }), await make({ TenDuAn: 'B', TongGia: 250_000_000 })];
  const chat = `chat/${project.id}/11111111-1111-4111-8111-111111111111.docx`;
  const put = (path: string, text: string) => h.minio.upload(path, docx(p(text)), 'application/octet-stream');
  await put(chat, `Căn cước ${cccd}`);
  await put('workflow/templates/x/mau.docx', `Mẫu có ${cccd}`);
  await h.minio.upload('chat/anh.png', Buffer.from([0x89, 0x50, 0x4e, 0x47]), 'image/png');

  const overview = (as: User = watcher) => h.ok(as, 'GET', '/security-monitor/overview');
  const items = async (query = '') => (await h.ok(watcher, 'GET', `/security-monitor/items?${query}`)).items as any[];
  const scan = async () => { await h.ok(watcher, 'POST', '/security-monitor/scans'); for (let turn = 0; turn < 60; turn += 1) { await new Promise((resolve) => setTimeout(resolve, 200)); const last = (await overview()).dlp.scan; if (last.status !== 'RUNNING') { assert.equal(last.status, 'DONE', last.error); return last; } } throw new Error('Lượt dò không xong'); };
  const until = async <T>(read: () => Promise<T | undefined>, seconds = 40): Promise<T> => { for (let turn = 0; turn < seconds * 2; turn += 1) { const value = await read(); if (value) return value; await new Promise((resolve) => setTimeout(resolve, 500)); } throw new Error('Chờ quá lâu'); };

  await check('Chỉ người có quyền Giám sát an ninh dữ liệu và quản trị viên mở được', async () => {
    for (const person of [author, plain]) for (const [method, path] of [['GET', 'overview'], ['GET', 'alerts'], ['GET', 'items'], ['GET', 'rules'], ['POST', 'scans'], ['POST', 'items/x/review'], ['POST', 'rules'], ['DELETE', 'rules/CCCD']]) await h.fails(403, null, person, method, `/security-monitor/${path}`, method === 'POST' ? { status: 'NEW' } : undefined);
    assert.equal((await overview(admin)).dlp.installed, true);
    assert.ok((await overview()).dlp.engine.startsWith('OpenDLP'));
  });
  await check('Dò kho tệp và biểu mẫu; tìm đúng loại, đúng dự án, đúng người lập; bỏ qua mẫu Word', async () => {
    const done = await scan();
    assert.deepEqual([done.total, done.scanned, done.flagged, done.failed], [4, 4, 2, 0]);
    const rows = await items();
    assert.deepEqual(rows.map((row) => [row.level, row.findings[0].code, row.project]), [[3, 'CCCD', project.tenDuAn], [2, 'BANK', project.tenDuAn]]);
    assert.equal(rows[1].owner, 'Người lập');
    assert.equal((await items('status=UNREAD')).length, 1, 'Ảnh được báo là chưa đọc được');
    assert.equal((await items('code=BANK')).length, 1);
  });
  await check('Tệp nhật ký hôm nay và ngày mai có sẵn để Wazuh không sót dòng đầu; tạo sẵn không xóa dòng đã ghi', async () => {
    const day = (offset: number) => join(feed, `qldt-${new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10)}.json`);
    const before = readFileSync(day(0), 'utf8');
    assert.ok(before.length > 0); readFileSync(day(1), 'utf8');
    await h.app.get(LeakGuard).prepare();
    assert.ok(readFileSync(day(0), 'utf8').startsWith(before));
  });
  await check('Không lưu dữ liệu tìm thấy ở bất cứ đâu, chỉ lưu bản đã che', async () => {
    const stored = JSON.stringify(await db.dlpItem.findMany()) + JSON.stringify(await db.securityAuditLog.findMany()) + readdirSync(feed).map((name) => readFileSync(join(feed, name), 'utf8')).join('');
    for (const value of [cccd, account]) { assert.ok(!stored.includes(value)); assert.ok(!stored.includes(value.slice(0, 8))); }
    assert.ok(stored.includes('XXXXXXXXXX45'));
  });
  await check('Lượt sau chỉ dò tệp đã đổi; tệp bị xóa thì rời danh sách nhưng giữ kết quả', async () => {
    assert.deepEqual([(await scan()).skipped, (await overview()).dlp.scan.scanned], [4, 0]);
    await db.document.update({ where: { id: clean.id }, data: { data: { TenDuAn: 'B2' } } });
    await h.minio.delete('chat/anh.png');
    const done = await scan();
    assert.deepEqual([done.scanned, done.skipped], [1, 2]);
    assert.equal((await items('status=UNREAD')).length, 0);
    assert.ok((await db.dlpItem.findUniqueOrThrow({ where: { key: 'chat/anh.png' } })).missingAt);
  });
  await check('Tải tệp nhạy cảm bị gắn cờ trong nhật ký; tệp thường thì không', async () => {
    for (const id of [bank.id, clean.id]) assert.equal((await h.call(author, 'GET', `/documents/${id}/download`)).status, 200);
    const rows = await until(async () => { const list = await db.operationLog.findMany({ where: { userId: author.id, path: { contains: '/download' } }, orderBy: { id: 'asc' } }); return list.length === 2 ? list : undefined; });
    const flags = Object.fromEntries(rows.map((row) => [row.objectId, (row.details as any).sensitive || null]));
    assert.deepEqual(flags, { [bank.id]: 'Số tài khoản ngân hàng', [clean.id]: null });
  });
  await check('Báo nhầm phải ghi lý do, ghi ai đánh dấu, thôi gắn cờ; có thêm dữ liệu mới thì phải xem lại', async () => {
    const row = (await items('code=BANK'))[0];
    await h.fails(400, null, watcher, 'POST', `/security-monitor/items/${row.id}/review`, { status: 'FALSE_POSITIVE' });
    const marked = await h.ok(watcher, 'POST', `/security-monitor/items/${row.id}/review`, { status: 'FALSE_POSITIVE', note: 'Tài khoản công khai' });
    assert.deepEqual([marked.status, marked.reviewer], ['FALSE_POSITIVE', 'Người giám sát']);
    await h.call(author, 'GET', `/documents/${bank.id}/download`);
    const last = await until(async () => { const list = await db.operationLog.findMany({ where: { userId: author.id, objectId: bank.id, status: 200 }, orderBy: { id: 'asc' } }); return list.length === 2 ? list[1] : undefined; });
    assert.equal((last.details as any).sensitive, undefined);
    await db.document.update({ where: { id: bank.id }, data: { data: { soTaiKhoan: account, ghiChu: `CCCD ${cccd}` } } });
    await scan();
    const again = await db.dlpItem.findUniqueOrThrow({ where: { id: row.id } });
    assert.deepEqual([again.status, again.level, again.reviewNote], ['NEW', 3, null]);
  });
  await check('Mẫu dò: tắt, đổi mức, thêm cụm từ và biểu thức; biểu thức sai bị từ chối', async () => {
    const base = '/security-monitor/rules';
    await h.ok(watcher, 'POST', base, { code: 'BANK', enabled: false });
    await h.ok(watcher, 'POST', base, { code: 'CCCD', level: 2 });
    const added = (await h.ok(watcher, 'POST', base, { label: 'Giá dự thầu (nội bộ)', level: 3, phrase: 'B2 (nội bộ) 50%' })).find((rule: any) => rule.custom);
    assert.ok(added.code.startsWith('RIENG_'));
    for (const body of [{ label: 'Sai', regex: '(chưa đóng' }, { label: 'Ngắn', regex: 'a' }, { regex: 'thiếu tên' }, { label: 'Mã', regex: '(?{ system("id") })' }, { code: 'KHONG_CO', enabled: false }]) assert.ok((await h.call(watcher, 'POST', base, body)).status >= 400, JSON.stringify(body));
    await db.document.update({ where: { id: clean.id }, data: { data: { TenDuAn: 'Gói B2 (nội bộ)  50% đầu' } } });
    await scan();
    const rows = await items();
    assert.deepEqual(rows.map((row) => [row.level, row.findings.map((item: any) => item.label)]).sort(), [[2, ['Số căn cước công dân']], [2, ['Số căn cước công dân']], [3, ['Giá dự thầu (nội bộ)']]]);
    await h.fails(400, null, watcher, 'DELETE', `${base}/CCCD`);
    await h.ok(watcher, 'DELETE', `${base}/${added.code}`);
    for (const body of [{ code: 'BANK', enabled: true }, { code: 'CCCD', level: 3 }]) await h.ok(watcher, 'POST', base, body);
    await scan();
  });
  await check('Hai yêu cầu dò cùng lúc: chỉ một lượt chạy', async () => {
    const replies = await Promise.all([1, 2, 3].map(() => h.call(watcher, 'POST', '/security-monitor/scans')));
    assert.deepEqual(replies.map((reply) => reply.status).sort(), [201, 409, 409]);
    await until(async () => ((await overview()).dlp.scan.status === 'DONE' ? true : undefined));
  });
  await check('Máy dò tắt: màn hình vẫn mở, báo mất kết nối, không xóa kết quả cũ', async () => {
    const [url, before] = [process.env.OPENDLP_URL, await db.dlpItem.count()];
    process.env.OPENDLP_URL = 'http://127.0.0.1:9';
    assert.equal((await overview()).dlp.engine, null);
    await h.fails(503, null, watcher, 'POST', '/security-monitor/scans');
    process.env.OPENDLP_URL = '';
    assert.equal((await overview()).dlp.installed, false);
    process.env.OPENDLP_URL = url;
    assert.equal(await db.dlpItem.count(), before);
  });

  if (process.env.WAZUH_INDEXER_URL) {
    const alerts = async (query: string) => h.ok(watcher, 'GET', `/security-monitor/alerts?${query}`);
    const mail = (await db.user.findUniqueOrThrow({ where: { id: author.id } })).email;
    await check('Wazuh: tải tệp nhạy cảm thành cảnh báo trên trang quản trị, kèm tên người', async () => {
      await h.call(author, 'GET', `/documents/${bank.id}/download`);
      const found = await until(async () => (await alerts(`group=sensitive&q=${encodeURIComponent(mail)}`)).items.find((item: any) => item.rule === '100210' && item.sensitive?.includes('căn cước')));
      assert.deepEqual([found.user, found.level, found.email], ['Người lập', 7, mail]);
      assert.ok(found.ip && found.path.includes(bank.id));
      assert.ok(await until(async () => (await alerts('group=sensitive&q=100212')).total || undefined), 'Kết quả dò mới cũng báo sang Wazuh');
    });
    await check('Wazuh: lọc theo mức, ngày, chữ; tham số lạ không gây lỗi', async () => {
      assert.ok((await alerts('group=qldt&level=7')).items.every((item: any) => item.level >= 7 && item.groups.includes('qldt')));
      assert.equal((await alerts('from=2020-01-01&to=2020-01-02')).total, 0);
      assert.equal((await alerts(`q=${encodeURIComponent('*\\"{}')}`)).total, 0);
      for (const query of ['page=99999', 'level=abc&from=x&page=-1', 'q=a&q=b', 'group=la']) await alerts(query);
      const { wazuh } = await overview();
      assert.deepEqual([wazuh.connected, wazuh.healthy], [true, true]); assert.ok(wazuh.day.total > 0 && wazuh.days.length === 7 && wazuh.lastAppAt, JSON.stringify(wazuh)); assert.ok(wazuh.days.every((item: any, index: number) => index === 0 || item.date > wazuh.days[index - 1].date) && wazuh.days[6].total > 0);
      assert.ok(wazuh.users.some((item: any) => item.email === mail));
    });
    await check('Wazuh sai mật khẩu hoặc sai chứng chỉ: báo mất kết nối, không lộ chi tiết', async () => {
      const keep = { ...process.env };
      process.env.WAZUH_READER_PASSWORD = 'sai';
      assert.deepEqual((await overview()).wazuh, { installed: true, connected: false });
      const reply = await h.fails(503, null, watcher, 'GET', '/security-monitor/alerts');
      assert.equal(reply.message, 'Không kết nối được Wazuh');
      process.env.WAZUH_READER_PASSWORD = keep.WAZUH_READER_PASSWORD; process.env.WAZUH_CA_FILE = '';
      assert.equal((await overview()).wazuh.connected, false, 'Không có CA thì phải từ chối, không bỏ qua kiểm tra chứng chỉ');
      process.env.WAZUH_CA_FILE = keep.WAZUH_CA_FILE;
      assert.equal((await overview()).wazuh.connected, true);
    });
  } else console.log('BỎ QUA phần Wazuh: chưa đặt WAZUH_INDEXER_URL');
  await h.close();
  finish();
}
main().then(() => process.exit(process.exitCode || 0), (error) => { console.error(error); process.exit(1); });
