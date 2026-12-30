import * as assert from 'node:assert/strict';
import { browse } from './browser';
import { check, finish } from './fixtures';

/** Trang Giám sát an ninh với Wazuh và OpenDLP thật. Chạy serve-ui.ts kèm biến OPENDLP_* và WAZUH_*. Mọi số đều bịa. */
async function main() {
  const { base, session, browser, errors, open, shot, button } = await browse();
  const URL_PAGE = `${base}/dashboard/quan-ly/giam-sat-an-ninh`;
  const guard = await open('guard');
  const files = guard.getByRole('region', { name: 'Tệp có dữ liệu nhạy cảm' });
  const alerts = guard.getByRole('region', { name: 'Danh sách cảnh báo' });
  const box = guard.getByRole('dialog');
  const tab = (name: RegExp) => guard.getByRole('tab', { name });
  const FILE = /giay-to-ca-nhan/;

  await check('Người giám sát vào thẳng trang này và chỉ thấy mục này', async () => {
    await guard.goto(`${base}/dashboard`); await guard.waitForURL(URL_PAGE);
    await guard.waitForLoadState('networkidle');
    for (const group of await guard.locator('aside nav button[aria-expanded="false"]').all()) await group.click();
    assert.deepEqual((await guard.locator('aside nav a').allInnerTexts()).map((text: string) => text.split('\n')[0].trim()), ['Giám sát an ninh']);
  });
  await check('Dò ngay: hiện tệp nhạy cảm kèm dự án, số đã che; ảnh nằm ở mục chưa đọc được', async () => {
    await tab(/^Dữ liệu nhạy cảm/).click();
    await button(guard, 'Dò ngay').click();
    await files.getByRole('button', { name: FILE }).click();
    await files.getByText('XXXXXXXXXX45').first().waitFor();
    assert.ok((await files.innerText()).includes(session.project.name));
    assert.ok(!(await guard.content()).includes('001085012345'));
    await shot(guard, '95-du-lieu-nhay-cam');
    await guard.getByLabel('Tình trạng').selectOption('UNREAD');
    await files.getByText('anh-chup.png').waitFor();
    await files.getByText('Không đọc được chữ trong tệp', { exact: false }).first().waitFor();
    await guard.getByLabel('Tình trạng').selectOption('NEW');
  });
  await check('Báo nhầm bắt buộc lý do; xác nhận lại được', async () => {
    const row = files.getByRole('button', { name: FILE });
    await row.click();
    await button(files, 'Báo nhầm').click();
    assert.equal(await button(box, 'Đánh dấu').isDisabled(), true);
    await box.getByLabel(/^Lý do/).fill('Giấy tờ mẫu');
    await button(box, 'Đánh dấu').click();
    await row.waitFor({ state: 'detached' });
    await guard.getByLabel('Tình trạng').selectOption('FALSE_POSITIVE');
    await row.click();
    await files.getByText('Giấy tờ mẫu', { exact: false }).waitFor();
    await button(files, 'Xác nhận có dữ liệu nhạy cảm').click();
    await guard.getByLabel('Tình trạng').selectOption('CONFIRMED');
    await row.waitFor();
  });
  await check('Loại dữ liệu cần dò: thêm cụm từ, tắt, xóa', async () => {
    await button(guard, 'Loại dữ liệu cần dò').click();
    await button(box, 'Thêm loại dữ liệu').click();
    await box.getByLabel(/^Tên/).fill('Giá dự thầu nội bộ');
    await box.getByLabel(/^Cụm từ/).fill('giá dự kiến');
    await button(box, 'Lưu loại dữ liệu').click();
    const own = box.getByRole('checkbox', { name: 'Dò Giá dự thầu nội bộ' });
    await own.waitFor(); await shot(guard, '96-loai-du-lieu');
    await own.click(); await guard.getByText('Đã tắt').waitFor();
    assert.equal(await own.isChecked(), false);
    guard.once('dialog', (dialog: any) => dialog.accept());
    await button(box, 'Xóa Giá dự thầu nội bộ').click();
    await own.waitFor({ state: 'detached' });
    await button(box, 'Đóng').first().click();
  });
  await check('Cảnh báo Wazuh: bị từ chối quyền thì hiện trên trang trong một phút; lọc và mở chi tiết', async () => {
    const email = (await (await fetch(`${base}/api/auth/profile`, { headers: { Authorization: `Bearer ${session.users.small.token}` } })).json())?.email as string | undefined;
    assert.equal((await fetch(`${base}/api/security-monitor/overview`, { headers: { Authorization: `Bearer ${session.users.small.token}` } })).status, 403);
    await tab(/^Cảnh báo/).click();
    await guard.getByLabel('Tìm cảnh báo').fill(email || '/security-monitor/overview');
    const row = alerts.getByRole('button', { name: /^Chi tiết.*bị từ chối quyền/ }).first();
    for (let turn = 0; turn < 20 && !(await row.count()); turn += 1) { await guard.waitForTimeout(2000); await button(guard, 'Tải lại').click(); }
    await row.click();
    await alerts.getByText('Luật Wazuh').waitFor();
    await alerts.getByText('Người lập gói nhỏ F').first().waitFor();
    await guard.getByLabel('Tìm cảnh báo').fill('');
    await guard.getByLabel('Nguồn cảnh báo').selectOption('');
    await guard.waitForTimeout(800);
    await shot(guard, '97-canh-bao');
    const chart = guard.getByRole('region', { name: 'Cảnh báo bảy ngày qua' });
    assert.equal(await chart.getByRole('button').count(), 7);
    await chart.getByRole('button').last().hover();
    await chart.getByText('Vừa và cao:').waitFor();
    await guard.getByLabel('Tìm cảnh báo').fill('khong-co-canh-bao-nay');
    await guard.getByText('Không có cảnh báo nào khớp', { exact: false }).waitFor();
    await button(guard, 'Bỏ bộ lọc').click();
    await alerts.waitFor();
  });
  await check('Chưa cài hoặc mất kết nối: trang nói rõ, không vỡ', async () => {
    const reply = (wazuh: object, dlp: object) => ({ json: { wazuh, dlp: { engine: null, scanMinutes: 60, scan: null, levels: {}, open: 0, unread: 0, ...dlp } } });
    let body = reply({ installed: false, connected: false }, { installed: false });
    await guard.route('**/api/security-monitor/overview', (route: any) => route.fulfill(body));
    await guard.goto(URL_PAGE);
    await guard.getByText('Chưa nối với Wazuh').waitFor();
    await tab(/^Dữ liệu nhạy cảm/).click(); await guard.getByText('Chưa nối với OpenDLP').waitFor();
    body = reply({ installed: true, connected: false }, { installed: true });
    await button(guard, 'Tải lại').click();
    await guard.getByText('Máy dò OpenDLP đang tắt').waitFor();
    assert.equal(await button(guard, 'Dò ngay').isDisabled(), true);
    await tab(/^Cảnh báo/).click(); await guard.getByText('Không kết nối được Wazuh').waitFor();
    await guard.unroute('**/api/security-monitor/overview');
  });
  await check('Vừa màn hình 390px, không có lỗi JavaScript', async () => {
    await guard.setViewportSize({ width: 390, height: 800 }); await guard.goto(URL_PAGE);
    for (const name of [/^Cảnh báo/, /^Dữ liệu nhạy cảm/]) {
      await tab(name).click(); await guard.waitForLoadState('networkidle');
      assert.ok(await guard.evaluate(() => document.documentElement.scrollWidth - window.innerWidth) <= 1, `${name} tràn ngang`);
    }
    await shot(guard, '98-di-dong');
    assert.deepEqual(errors, []);
  });
  await browser.close();
  finish();
}
main().catch((error) => { console.error(error); process.exit(1); });
