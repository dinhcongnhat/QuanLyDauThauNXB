import * as assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { documentText } from '../../src/workflow-engine/docx/docx-template';
import { browse } from './browser';
import { check, docx, finish, p, table } from './fixtures';

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const word = (name: string, body: string) => ({ name, mimeType: DOCX, buffer: docx(body) });

/** Người dùng tải mẫu Word riêng có biến {{hoVaTen}}: hệ thống tự nhận ô cần điền, luồng đổi được trên màn hình. */
async function main() {
  const { base, session, browser, errors, open, shot, button } = await browse();
  const admin = await open('admin');
  const author = await open('writer');
  const steps = () => admin.locator('li[draggable] > button:first-child').allInnerTexts().then((items: string[]) => items.map((item) => item.split('\n')[0].replace(/^\d+\. /, '')));

  await check('Tạo quy trình từ hai tệp Word, mọi biến thành ô để điền', async () => {
    await admin.goto(`${base}/dashboard/quan-ly/quy-trinh`);
    await admin.getByRole('tab', { name: 'Mọi quy trình' }).click();
    await button(admin, 'Tạo từ mẫu Word').click();
    const dialog = admin.getByRole('dialog');
    await dialog.getByLabel('Các tệp Word').setInputFiles([
      word('Giấy_giới_thiệu.docx', p('Hà Nội, ngày {{ngay}} tháng {{thang}} năm {{nam}}') + p('Giới thiệu ông/bà {{hoVaTen}}, sinh ngày {{ngaySinh}}, chức vụ {{chucVu}}') + p('Mức tạm ứng {{soTien}} đồng ({{soTienBangChu}})')),
      word('Phiếu giao hàng.docx', p('Người nhận: {{HoVaTen}}') + table([p('STT'), p('Tên hàng'), p('Số lượng')], [p('{{stt}}'), p('{{tenHang}}'), p('{{soLuong}}')])),
    ]);
    assert.equal(await dialog.getByLabel('Tên quy trình').inputValue(), 'Giấy giới thiệu');
    await dialog.getByText('8 ô cần điền, ở 8 vị trí').waitFor();
    await dialog.locator('summary').filter({ hasText: 'Xem từng vị trí' }).first().click();
    await dialog.locator('mark').filter({ hasText: '{{hoVaTen}}' }).first().waitFor();
    await dialog.getByLabel('Tên quy trình').fill('Cử người nhận hàng');
    await shot(admin, '11-tao-tu-word');
    await button(dialog, 'Tạo quy trình').click();
    await admin.waitForURL(/quy-trinh\/[0-9a-f-]{36}\?tab=documents/);
    assert.equal(await admin.getByLabel('Nhãn của hoVaTen', { exact: true }).inputValue(), 'Họ và tên');
    await admin.getByText('{{ngay}} {{thang}} {{nam}}', { exact: true }).waitFor();
    await admin.getByText('5 ô người lập điền, 1 ô hệ thống tự điền.').waitFor();
    assert.equal(await admin.getByLabel('Kiểu của ngaySinh').inputValue(), 'date');
    assert.equal(await admin.getByLabel('Kiểu của soTien', { exact: true }).inputValue(), 'money');
    await admin.locator('p').filter({ hasText: /^Số tiền bằng chữ · Hệ thống tính/ }).waitFor();
    await shot(admin, '12-o-can-dien');
    await admin.getByRole('button', { name: /^Phiếu giao hàng/ }).click();
    await admin.getByText('Tên hàng, Số lượng', { exact: false }).waitFor();
    await admin.getByText('Tùy chỉnh · dùng chung với Giấy giới thiệu').waitFor();
    await shot(admin, '13-bang-nhieu-dong');
  });
  await check('Sửa nhãn, đổi bắt buộc ngay trong danh sách ô', async () => {
    await admin.getByRole('button', { name: /^Giấy giới thiệu/ }).click();
    await admin.getByLabel('Nhãn của hoVaTen', { exact: true }).fill('Họ tên người được cử');
    const row = admin.locator('li').filter({ has: admin.getByLabel('Nhãn của chucVu') });
    await row.getByLabel('Bắt buộc').uncheck();
  });
  await check('Đổi luồng: kéo thả, chọn vị trí, thêm bước, tạo trường mới tại bước, hoàn tác', async () => {
    await admin.getByRole('tab', { name: 'Các bước' }).click();
    assert.deepEqual(await steps(), ['Giấy giới thiệu', 'Phiếu giao hàng', 'Thẩm định', 'Phê duyệt', 'Hoàn tất']);
    await admin.locator('li[draggable]').nth(0).dragTo(admin.locator('li[draggable]').nth(1));
    assert.deepEqual((await steps()).slice(0, 3), ['Phiếu giao hàng', 'Giấy giới thiệu', 'Thẩm định']);
    await button(admin, 'Hoàn tác').click();
    assert.deepEqual((await steps()).slice(0, 2), ['Giấy giới thiệu', 'Phiếu giao hàng']);
    await admin.getByRole('button', { name: /^2\. Phiếu giao hàng/ }).click();
    await button(admin, 'Tạo trường mới').click();
    await admin.getByRole('dialog').getByLabel('Tên hiển thị').fill('Ghi chú giao nhận');
    await button(admin.getByRole('dialog'), 'Thêm trường').click();
    await admin.locator('summary').filter({ hasText: 'Ghi chú giao nhận' }).click();
    await admin.locator('details').filter({ hasText: 'Ghi chú giao nhận' }).getByLabel('Bắt buộc', { exact: true }).uncheck();
    await button(admin, 'Thêm bước').click();
    await admin.getByRole('dialog').getByLabel('Tên bước').fill('Xác nhận kho');
    await button(admin.getByRole('dialog'), 'Thêm bước').click();
    await admin.getByLabel('Chuyển bước tới').selectOption({ label: 'Giấy giới thiệu' });
    assert.deepEqual((await steps()).slice(0, 4), ['Giấy giới thiệu', 'Xác nhận kho', 'Phiếu giao hàng', 'Thẩm định']);
    await shot(admin, '14-doi-luong');
    await button(admin, 'Xóa bước').click();
  });
  await check('Thay tệp Word: ô cũ giữ thiết lập, ô thừa được báo và bỏ được', async () => {
    await admin.getByRole('tab', { name: 'Mẫu Word' }).click();
    const chooser = admin.waitForEvent('filechooser');
    await button(admin, 'Tải bản Word mới').click();
    await (await chooser).setFiles(word('Giấy giới thiệu v2.docx', p('Hà Nội, ngày {{ngay}} tháng {{thang}} năm {{nam}}') + p('Giới thiệu ông/bà {{hoVaTen}}, chức vụ {{chucVu}}, số CCCD {{soCCCD}}') + p('Mức tạm ứng {{soTien}} đồng ({{soTienBangChu}})')));
    await admin.getByText('Đã gắn mẫu và tạo 1 trường mới').waitFor();
    await button(admin.getByRole('dialog'), 'Đóng').last().click();
    assert.equal(await admin.getByLabel('Nhãn của hoVaTen', { exact: true }).inputValue(), 'Họ tên người được cử');
    await admin.getByText(/Mẫu mới không in các ô: Ngày sinh/).waitFor();
    await shot(admin, '15-thay-mau');
    await button(admin, 'Bỏ các ô này').click();
    await admin.getByText(/Mẫu mới không in các ô/).waitFor({ state: 'detached' });
  });
  await check('Phát hành ngay không cần sửa gì thêm và mở hồ sơ, in đúng ra Word', async () => {
    await admin.getByRole('tab', { name: /^Phát hành/ }).click();
    await button(admin, 'Kiểm tra').click();
    await admin.getByText(/Có thể phát hành|0 lỗi/).waitFor();
    await button(admin, 'Phát hành').click();
    await admin.getByRole('dialog').getByLabel('Nội dung thay đổi').fill('Bản đầu');
    await button(admin.getByRole('dialog'), 'Phát hành').click();
    await button(admin, 'Đưa vào sử dụng').click();
    await admin.getByRole('dialog').getByLabel('Lý do').fill('Dùng thử');
    await button(admin.getByRole('dialog'), 'Đưa vào sử dụng').click();
    await admin.getByText('(đang dùng)').waitFor();
    await author.goto(`${base}/dashboard/mua-sam/tren-100tr?project=${session.project.id}`);
    await button(author.getByRole('region', { name: 'Quy trình khác' }), 'Mở hồ sơ').click();
    await button(author.getByRole('dialog'), 'Bắt đầu').click();
    await author.getByRole('region', { name: 'Giấy giới thiệu' }).getByRole('heading', { name: 'Giấy giới thiệu', level: 2 }).waitFor();
    assert.equal(await author.getByLabel(/^Ngày sinh/).count(), 0);
    await author.getByLabel(/^Ngày văn bản/).fill('2027-01-05');
    await author.getByLabel(/^Họ tên người được cử/).fill('Nguyễn Thị Ánh');
    await author.getByLabel(/^Số tiền/).fill('5000000');
    await author.getByLabel(/^Số CCCD/).fill('001099012345');
    await shot(author, '16-dien-ho-so');
    await button(author, 'Hoàn thành bước').click();
    await author.getByRole('region', { name: 'Phiếu giao hàng' }).getByRole('heading', { name: 'Phiếu giao hàng', level: 2 }).waitFor();
    assert.equal(await author.getByLabel(/^Họ tên người được cử/).count(), 0);
    await author.getByRole('navigation', { name: 'Các bước' }).getByRole('button', { name: /Giấy giới thiệu/ }).click();
    const download = author.waitForEvent('download');
    await button(author, 'Tải Word').click();
    const text = documentText(readFileSync(await (await download).path()));
    assert.ok(text.includes('Hà Nội, ngày 05 tháng 01 năm 2027'), text.join('|'));
    assert.ok(text.includes('Giới thiệu ông/bà Nguyễn Thị Ánh, chức vụ , số CCCD 001099012345'), text.join('|'));
    assert.ok(text.some((line) => /^Mức tạm ứng 5\.000\.000 đồng \(năm triệu/i.test(line)), text.join('|'));
  });
  await check('Tên nhiều nghĩa, hàng không có STT và chuyển văn bản sang bước khác: chỉnh xong vẫn phát hành được', async () => {
    await admin.goto(`${base}/dashboard/quan-ly/quy-trinh`);
    await admin.getByRole('tab', { name: 'Mọi quy trình' }).click();
    await button(admin, 'Tạo từ mẫu Word').click();
    const dialog = admin.getByRole('dialog');
    await dialog.getByLabel('Các tệp Word').setInputFiles([
      word('Bảng báo giá.docx', p('Giá {{GiaGoiThau}}') + p('Nhắc lại {{GiaGoiThau}}') + table([p('Hạng mục'), p('Đơn giá')], [p('{{hangMuc}}'), p('{{donGia}}')])),
      word('Thư gửi.docx', p('Kính gửi {{nguoiNhan}}')),
    ]);
    await button(dialog, 'Tạo quy trình').click();
    await admin.waitForURL(/tab=documents/);
    await button(admin, 'Dùng một giá trị cho cả 2 chỗ').click();
    const rows = admin.getByLabel('Thêm dòng lặp');
    await rows.selectOption({ label: 'Hàng có {{hangMuc}}, {{donGia}}' });
    await admin.getByText('· Hạng mục, Đơn giá').waitFor();
    assert.equal(await admin.getByLabel('Nhãn của donGia').count(), 0);
    await shot(admin, '18-chinh-bien');
    await admin.getByRole('button', { name: /^Thư gửi/ }).click();
    await admin.getByLabel('Người lập điền ở bước').selectOption({ label: 'Bảng báo giá' });
    await admin.getByRole('tab', { name: 'Các bước' }).click();
    await admin.getByRole('button', { name: /^2\. Thư gửi/ }).click();
    await admin.getByText('Chưa có văn bản nào.').waitFor();
    await button(admin, 'Xóa bước').click();
    assert.deepEqual(await steps(), ['Bảng báo giá', 'Thẩm định', 'Phê duyệt', 'Hoàn tất']);
    await admin.locator('summary').filter({ hasText: 'Người nhận' }).waitFor();
    await admin.getByRole('tab', { name: /^Phát hành/ }).click();
    await button(admin, 'Kiểm tra').click();
    await admin.getByText(/Có thể phát hành|0 lỗi/).waitFor();
  });
  await check('Màn hình mẫu và bước vừa bề ngang 390px; không có lỗi JavaScript', async () => {
    await admin.setViewportSize({ width: 390, height: 800 });
    for (const tab of ['Các bước', 'Mẫu Word']) {
      await admin.getByRole('tab', { name: tab }).click();
      await admin.waitForTimeout(300);
      assert.ok(await admin.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), tab);
    }
    await shot(admin, '17-dien-thoai');
    assert.deepEqual(errors, []);
  });
  await browser.close();
  finish();
}
main().catch((error) => { console.error(error); process.exit(1); });
