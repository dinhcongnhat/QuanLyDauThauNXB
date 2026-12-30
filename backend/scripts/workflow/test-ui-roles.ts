import * as assert from 'node:assert/strict';
import { browse } from './browser';
import { check, finish } from './fixtures';

/** Ai thấy mục nào, mở được đường dẫn nào; trang phân quyền, Quản lý hồ sơ và Nhật ký vận hành. Cần serve-ui.ts và frontend đang chạy. */
async function main() {
  const { base, session, browser, errors, open, shot, button } = await browse();
  /** Menu đang hiện, kể cả mục nằm trong nhóm gập. */
  const menu = async (page: any): Promise<string[]> => {
    await page.locator('aside nav a, aside nav button').first().waitFor();
    await page.waitForLoadState('networkidle');
    for (const group of await page.locator('aside nav button[aria-expanded="false"]').all()) await group.click();
    return (await page.locator('aside nav a').allInnerTexts()).map((text: string) => text.split('\n')[0].trim());
  };
  const admin = await open('admin');

  await check('Người lập không thấy Phê duyệt và Theo dõi hồ sơ; chỉ thấy đúng luồng được giao', async () => {
    const both = await open('author'); await both.goto(`${base}/dashboard`);
    assert.deepEqual(await menu(both), ['Tổng quan', 'Quản lý dự án', 'Gói thầu dưới 100 triệu', 'Gói thầu trên 100 triệu', 'Quản lý hồ sơ']);
    await shot(both, '80-menu-nguoi-lap');
    const small = await open('small'); await small.goto(`${base}/dashboard`);
    assert.deepEqual(await menu(small), ['Tổng quan', 'Quản lý dự án', 'Gói thầu dưới 100 triệu', 'Quản lý hồ sơ']);
    for (const path of ['mua-sam/tren-100tr', 'mua-sam/thiet-bi/du-toan', 'ho-so-quy-trinh', 'quan-ly/quy-trinh', 'quan-ly/nhat-ky-van-hanh', 'quan-ly/giam-sat-an-ninh', 'quan-ly/phan-quyen']) {
      await small.goto(`${base}/dashboard/${path}`); await small.waitForURL(`${base}/dashboard`);
    }
  });
  await check('Người duyệt chỉ có Phê duyệt; người theo dõi chỉ xem', async () => {
    for (const [who, expected, home] of [['approver', ['Phê duyệt'], 'phe-duyet'], ['watcher', ['Theo dõi hồ sơ'], 'ho-so-quy-trinh']] as const) {
      const page = await open(who); await page.goto(`${base}/dashboard`); await page.waitForURL(`${base}/dashboard/${home}`);
      assert.deepEqual(await menu(page), expected, who);
      await page.goto(`${base}/dashboard/kho-van-ban`); await page.waitForURL(`${base}/dashboard/${home}`);
    }
    const nobody = await open('nobody'); await nobody.goto(`${base}/dashboard`);
    await nobody.getByText('Tài khoản chưa được cấp quyền nghiệp vụ').waitFor();
  });
  await check('Quản trị viên thấy đủ mục quản trị, không lẫn mục lập gói thầu', async () => {
    await admin.goto(`${base}/dashboard`);
    const items = await menu(admin);
    for (const label of ['Phê duyệt', 'Theo dõi hồ sơ', 'Mẫu và quy trình', 'Quản lý người dùng', 'Quản lý phân quyền', 'Giám sát an ninh', 'Nhật ký vận hành', 'Nhật ký bảo mật', 'Quản lý hồ sơ']) assert.ok(items.includes(label), `${label}: ${items}`);
    assert.ok(!items.some((label) => /^Gói thầu|Kho văn bản|theo quy trình/.test(label)), String(items));
    await shot(admin, '81-menu-quan-tri');
  });
  await check('Phân quyền: chọn vai trò thấy ngay menu sẽ hiện, lưu xong mở lại vẫn đúng và người dùng thấy đúng như vậy', async () => {
    await admin.goto(`${base}/dashboard/quan-ly/phan-quyen`);
    await admin.getByText('Chưa cấp quyền H').first().click();
    const preview = admin.getByRole('region', { name: 'Tài khoản này sẽ thấy' });
    await preview.getByText('Chưa có mục nào', { exact: false }).waitFor();
    await admin.getByRole('checkbox', { name: /^Người phê duyệt/ }).check();
    await preview.getByRole('listitem').filter({ hasText: /^Phê duyệt$/ }).waitFor();
    await admin.getByRole('checkbox', { name: /^Gói thầu dưới 100 triệu/ }).check();
    const shown = await preview.getByRole('listitem').allInnerTexts();
    await shot(admin, '82-phan-quyen');
    await admin.getByRole('button', { name: /Lưu thay đổi/ }).first().click();
    await admin.getByText(/thành công|Đã lưu/).first().waitFor();
    await admin.reload();
    await admin.getByText('Chưa cấp quyền H').first().click();
    await preview.getByRole('listitem').first().waitFor();
    assert.equal(await admin.getByRole('checkbox', { name: /^Người phê duyệt/ }).isChecked(), true, 'Vai trò đã lưu phải hiện lại');
    assert.deepEqual(await preview.getByRole('listitem').allInnerTexts(), shown);
    const person = await open('nobody'); await person.goto(`${base}/dashboard`);
    assert.deepEqual(await menu(person), shown, 'Xem trước phải trùng menu thật');
    // Gỡ hết vai trò rồi lưu: tài khoản trở lại không có quyền.
    for (const name of [/^Người phê duyệt/, /^Gói thầu dưới 100 triệu/]) await admin.getByRole('checkbox', { name }).uncheck();
    await admin.getByRole('button', { name: /Lưu thay đổi/ }).first().click();
    await admin.getByText(/thành công|Đã lưu/).first().waitFor();
    await person.reload(); await person.getByText('Tài khoản chưa được cấp quyền nghiệp vụ').waitFor();
  });
  await check('Giao quyền sửa mẫu và quy trình cho người không phải quản trị viên: báo rõ khi khu vực còn đóng, mở bằng một nút', async () => {
    const designer = await open('designer');
    await designer.goto(`${base}/dashboard`);
    await designer.getByText('Khu vực cấu hình quy trình chưa được mở cho bạn.').waitFor();
    await admin.goto(`${base}/dashboard/quan-ly/phan-quyen`);
    await admin.getByText('Quản trị mẫu E').first().click();
    await button(admin, 'Mở cho người được phân quyền').click();
    await admin.getByRole('region', { name: 'Tài khoản này sẽ thấy' }).getByRole('listitem').filter({ hasText: 'Mẫu và quy trình' }).waitFor();
    await designer.reload();
    await designer.getByRole('region', { name: 'Gói thầu dưới 100 triệu' }).waitFor();
    assert.deepEqual(await menu(designer), ['Mẫu và quy trình']);
    await designer.goto(`${base}/dashboard/kho-van-ban`); await designer.waitForURL(`${base}/dashboard/quan-ly/quy-trinh`);
  });
  await check('Vai trò: nhóm quyền bằng tiếng Việt và báo người có vai trò sẽ thấy gì', async () => {
    await admin.goto(`${base}/dashboard/quan-ly/vai-tro`);
    await admin.getByText('Người thẩm định').first().click();
    await admin.getByText('Người chỉ có vai trò này sẽ thấy: Phê duyệt.').waitFor();
    for (const title of ['Lập hồ sơ', 'Thẩm định và phê duyệt', 'Xem hồ sơ và theo dõi', 'Mẫu và quy trình', 'Quản trị hệ thống']) await admin.getByRole('group', { name: title, exact: true }).waitFor();
    await shot(admin, '83-vai-tro');
  });
  await check('Quản lý hồ sơ: mỗi dự án một bộ, hồ sơ đang làm cũng có mặt, tìm chung và quay lại được', async () => {
    const author = await open('author');
    await author.goto(`${base}/dashboard/kho-van-ban`);
    await author.getByRole('heading', { name: 'Quản lý hồ sơ' }).waitFor();
    const list = author.getByRole('region', { name: 'Danh sách dự án' });
    await list.getByRole('button', { name: new RegExp(session.other.name) }).waitFor();
    await shot(author, '84-ho-so-du-an');
    await list.getByRole('button', { name: new RegExp(session.other.name) }).click();
    await author.getByRole('heading', { name: session.other.name }).waitFor();
    assert.match(author.url(), new RegExp(`project=${session.other.id}`));
    await author.reload();
    await author.getByRole('heading', { name: session.other.name }).waitFor();
    await author.goBack();
    await list.waitFor();
    await author.getByRole('searchbox', { name: 'Tìm hồ sơ' }).fill('khong-co-tai-lieu-nay');
    await author.getByText('Không có tài liệu nào khớp', { exact: false }).waitFor();
  });
  await check('Nhật ký vận hành: đọc, lọc, mở chi tiết và xuất tệp', async () => {
    await admin.goto(`${base}/dashboard/quan-ly/nhat-ky-van-hanh`);
    const table = admin.getByRole('region', { name: 'Nhật ký', exact: true });
    await table.getByRole('row').nth(1).waitFor();
    await admin.getByLabel('Tìm trong nhật ký').fill('phân quyền');
    await admin.waitForLoadState('networkidle');
    await admin.getByLabel('Tìm trong nhật ký').fill('');
    await admin.getByLabel('Loại nhật ký').selectOption('CONFIG');
    await table.getByText('Mẫu, quy trình').first().waitFor();
    await table.getByRole('button', { name: /^Chi tiết/ }).first().click();
    await table.getByText('Mã đối tượng').waitFor();
    await shot(admin, '85-nhat-ky');
    const download = admin.waitForEvent('download');
    await button(admin, 'Xuất Excel (CSV)').click();
    assert.match((await download).suggestedFilename(), /\.csv$/);
    await admin.getByLabel('Mức').selectOption('problem');
    await admin.getByLabel('Loại nhật ký').selectOption('');
    await admin.waitForTimeout(600);
    assert.equal(await table.getByText('Bình thường').count(), 0);
  });
  await check('Các trang mới vừa bề ngang 390px; không có lỗi JavaScript', async () => {
    await admin.setViewportSize({ width: 390, height: 800 });
    for (const path of ['quan-ly/nhat-ky-van-hanh', 'quan-ly/giam-sat-an-ninh', 'kho-van-ban', 'quan-ly/quy-trinh', 'quan-ly/vai-tro', 'ho-so-quy-trinh']) {
      await admin.goto(`${base}/dashboard/${path}`); await admin.waitForLoadState('networkidle');
      assert.ok(await admin.evaluate(() => document.documentElement.scrollWidth - window.innerWidth) <= 1, `${path} tràn ngang`);
    }
    await shot(admin, '86-dien-thoai');
    assert.deepEqual(errors, []);
  });
  await browser.close();
  finish();
}
main().then(() => process.exit(process.exitCode || 0), (error) => { console.error(error); process.exit(1); });
