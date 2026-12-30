import * as assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { documentText } from '../../src/workflow-engine/docx/docx-template';
import { browse } from './browser';
import { ANNEX, check, finish, PDF } from './fixtures';

/** Đi trọn hai luồng gói thầu trên giao diện như người dùng. Cần serve-ui.ts và frontend đang chạy. */
async function main() {
  const { base, session, browser, errors, open, shot, button } = await browse();
  const author = await open('author');
  const approver = await open('approver');
  const only = process.env.WF_UI_ONLY;
  const live = (page: any) => page.locator('[data-live-preview]');
  const lit = (page: any) => live(page).locator('[data-active="true"]');
  /** Gõ vào ô rồi chờ đúng chữ đó sáng lên trên văn bản. */
  const typeAndSee = async (page: any, field: any, text: string, shown = text) => {
    await field.click(); await field.fill(''); await field.pressSequentially(text, { delay: 5 });
    await lit(page).filter({ hasText: shown }).first().waitFor();
    // Khung cuộn có hiệu ứng, nên chờ tối đa hai giây cho cuộn xong.
    let inside = false;
    for (let turn = 0; turn < 20 && !inside; turn += 1) {
      if (turn) await page.waitForTimeout(100);
      const [pane, mark] = [await live(page).boundingBox(), await lit(page).filter({ hasText: shown }).first().boundingBox()];
      inside = mark.y >= pane.y - 2 && mark.y < pane.y + pane.height;
    }
    assert.ok(inside, `"${shown}" phải nằm trong khung nhìn`);
  };
  const createProject = async (name: string, kind: string) => {
    await author.goto(`${base}/dashboard/du-an`);
    await button(author, 'Tạo dự án').click();
    await author.getByPlaceholder(/^VD:/).fill(name);
    await author.getByRole('radio', { name: new RegExp(kind) }).click();
    await shot(author, `50-tao-du-an-${/dưới/.test(kind) ? 'duoi' : 'tren'}`);
    await button(author, 'Tạo dự án và bắt đầu').click();
  };

  if (only !== 'tren') {
    await check('Khi chưa bật, hộp tạo dự án nói rõ; quản trị viên bật bằng một nút', async () => {
      const admin = await open('admin');
      await admin.goto(`${base}/dashboard/quan-ly/quy-trinh`);
      const flow = admin.getByRole('region', { name: 'Gói thầu dưới 100 triệu' });
      await flow.waitFor();
      const enable = button(flow, 'Bật luồng này');
      if (await enable.count()) {
        await author.goto(`${base}/dashboard/du-an`);
        await button(author, 'Tạo dự án').click();
        await author.getByText('Quản trị viên chưa bật luồng này.').waitFor();
        await shot(admin, '49-bat-luong');
        await enable.click();
        await enable.waitFor({ state: 'detached' });
      }
      await author.goto(`${base}/dashboard/du-an`);
      await button(author, 'Tạo dự án').click();
      assert.equal(await author.getByRole('radio').count(), 2, 'Chỉ còn hai loại, không có Thầu sách');
    });
    await check('Dưới 100 triệu: tạo dự án vào thẳng tờ trình; gõ tới đâu văn bản sáng tới đó', async () => {
      await createProject('Mua sắm văn phòng phẩm 2027', 'dưới 100 triệu');
      await author.waitForURL(/duoi-100tr\/[0-9a-f-]{36}/);
      await author.getByRole('heading', { name: 'Tờ trình', exact: true }).first().waitFor();
      await typeAndSee(author, author.getByLabel(/^Tên gói thầu/), 'Mua máy in văn phòng');
      await typeAndSee(author, author.getByLabel(/^Giá gói thầu[ *]*\(/), '45000000', '45.000.000');
      await lit(author).filter({ hasText: /bốn mươi lăm triệu/i }).first().waitFor();
      await shot(author, '51-duoi-go-gia');
      await button(author, 'Nhập tay').click();
      const basis = author.getByLabel(/căn cứ 1$/);
      await typeAndSee(author, basis, 'Quyết định số 12 do tôi tự gõ');
      await button(author, 'Nhập tay').click();
      await author.getByLabel(/căn cứ 2$/).evaluate((element: HTMLElement) => { const data = new DataTransfer(); data.setData('text', '- Căn cứ dán một;\n- Căn cứ dán hai;'); element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })); });
      await live(author).getByText('Căn cứ dán hai').waitFor();
      await author.getByLabel(/căn cứ 3$/).waitFor();
      await shot(author, '52-duoi-can-cu');
    });
    await check('Dưới 100 triệu: bấm vào văn bản nhảy về ô; quá 100 triệu báo rõ', async () => {
      await live(author).locator('[data-mark]').filter({ hasText: 'Mua máy in văn phòng' }).first().click();
      assert.equal(await author.evaluate(() => (document.activeElement as HTMLInputElement).value), 'Mua máy in văn phòng');
      await author.getByLabel(/^Giá gói thầu[ *]*\(/).fill('100000000');
      await button(author, 'Lưu nháp').click();
      await author.getByRole('alert').getByText(/99\.999\.999/).first().waitFor();
      await author.getByLabel(/^Giá gói thầu[ *]*\(/).fill('45000000');
    });
    await check('Dưới 100 triệu: đi hết tới thanh toán, tệp Word tải về đủ nội dung', async () => {
      const fill = async (values: Array<[RegExp, string]>) => { for (const [label, value] of values) await author.getByLabel(label).first().fill(value); };
      await fill([[/^Nội dung công việc/, 'Cung cấp 02 máy in laser'], [/^Nguồn vốn/, 'Chi thường xuyên'], [/^Thời gian thực hiện/, '30 ngày kể từ ngày ký'], [/^Tên nhà thầu/, 'Công ty Thử Nghiệm'], [/^Mã số thuế nhà thầu|^Mã số thuế/, '0101234567'], [/^Địa chỉ nhà thầu|^Địa chỉ/, 'Hà Nội'], [/^Số tờ trình/, '01/TTr'], [/^Ngày tờ trình/, '2027-01-05'], [/^Đơn vị trình/, 'Văn phòng']]);
      await button(author, 'Hoàn thành bước').click();
      await author.getByRole('heading', { name: 'Dự thảo quyết định' }).waitFor();
      await fill([[/^Số quyết định/, '02/QĐ'], [/^Ngày quyết định/, '2027-01-08'], [/^Người đại diện chủ đầu tư/, 'Trần Thị Bình'], [/^Chức vụ người đại diện chủ đầu tư/, 'Giám đốc']]);
      await shot(author, '53-duoi-quyet-dinh');
      await button(author, 'Hoàn thành bước').click();
      await button(author, 'Trình: Phê duyệt').click();
      await author.getByRole('dialog').getByLabel('Người nhận').selectOption({ label: 'Duyệt cuối C' });
      await button(author.getByRole('dialog'), 'Trình: Phê duyệt').click();
      await author.getByText('đang chờ').waitFor();
      await approver.goto(author.url());
      await live(approver).getByText('Mua máy in văn phòng').first().waitFor();
      await shot(approver, '54-duoi-nguoi-duyet');
      await button(approver, 'Phê duyệt').click();
      await button(approver.getByRole('dialog'), 'Phê duyệt').click();
      await approver.getByRole('dialog').waitFor({ state: 'detached' });
      await author.reload();
      await author.getByRole('heading', { name: 'Hợp đồng', exact: true }).first().waitFor();
      await fill([[/^Số hợp đồng/, '03/HĐ'], [/^Ngày hợp đồng/, '2027-01-12'], [/^Giá trị hợp đồng/, '44000000'], [/^Địa chỉ chủ đầu tư/, 'Hà Nội'], [/^Mã số thuế chủ đầu tư/, '0100000000'], [/^(Người )?[Đđ]ại diện nhà thầu/, 'Lê Văn Ân'], [/^Chức vụ người đại diện \*/, 'Giám đốc'], [/^Điện thoại/, '0240000000'], [/^(Số )?[Tt]ài khoản/, '123456'], [/^Mở tại ngân hàng/, 'Ngân hàng Thử']]);
      await shot(author, '55-duoi-hop-dong');
      await button(author, 'Hoàn thành bước').click();
      await author.getByRole('heading', { name: 'Hồ sơ thanh toán' }).waitFor();
      for (const [index, name] of ['hop-dong-da-ky.pdf', 'hoa-don.pdf'].entries()) {
        const chooser = author.waitForEvent('filechooser');
        await author.locator('#truong-' + ['HD_DA_KY', 'CHUNG_TU'][index]).click();
        await (await chooser).setFiles(pdfFile(name));
        await author.getByText(name).waitFor();
      }
      await shot(author, '56-duoi-thanh-toan');
      await button(author, 'Hoàn thành bước').click();
      await author.getByText('Hoàn tất', { exact: true }).first().waitFor();
      await author.getByRole('tab', { name: /^Văn bản và tệp/ }).click();
      const download = author.waitForEvent('download');
      await author.getByRole('row', { name: /^Tờ trình/ }).getByRole('button', { name: 'Tải về' }).click();
      const text = documentText(readFileSync(await (await download).path())).join('\n');
      for (const part of ['Mua máy in văn phòng', 'do tôi tự gõ', 'Căn cứ dán hai', '45.000.000']) assert.ok(text.includes(part), part);
      await author.goto(`${base}/dashboard/mua-sam/duoi-100tr`);
      await author.getByRole('link', { name: 'Mua máy in văn phòng', exact: true }).waitFor();
      await shot(author, '57-duoi-danh-sach');
    });
    await check('Dưới 100 triệu trên điện thoại: đoạn đang điền ghim ở đáy, không tràn ngang', async () => {
      const phone = await open('author');
      await phone.setViewportSize({ width: 390, height: 800 });
      await phone.goto(`${base}/dashboard/mua-sam/duoi-100tr`);
      await button(phone, 'Thêm gói thầu').click();
      await phone.getByRole('dialog').getByLabel('Tên gói thầu').fill('Gói thứ hai');
      await phone.getByRole('dialog').getByLabel('Dự án').selectOption({ label: 'Mua sắm văn phòng phẩm 2027' });
      await button(phone, 'Bắt đầu lập tờ trình').click();
      await phone.waitForURL(/duoi-100tr\/[0-9a-f-]{36}/);
      await phone.getByLabel(/^Nguồn vốn/).fill('Vốn tự có');
      await phone.locator('.fixed [data-active="true"]').filter({ hasText: 'Vốn tự có' }).first().waitFor();
      await phone.screenshot({ path: `${process.env.WF_UI_SHOTS}/58-duoi-dien-thoai.png` });
      assert.ok(await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth) <= 1, 'tràn ngang');
    });
  }
  if (only !== 'duoi') await over({ base, session, author, approver, createProject, typeAndSee, live, lit, shot, button });
  await check('Không có lỗi JavaScript', async () => assert.deepEqual(errors, []));
  await browser.close();
  finish();
}

const pdfFile = (name: string) => ({ name, mimeType: 'application/pdf', buffer: PDF });
async function over({ base, author, approver, createProject, typeAndSee, live, shot, button }: any) {
  await check('Trên 100 triệu: tạo dự án vào trang bốn giai đoạn, bấm một nút là lập dự toán', async () => {
    await createProject('Mua sắm máy chủ 2027', 'trên 100 triệu');
    await author.waitForURL(/mua-sam\/tren-100tr\?project=/);
    await author.getByRole('list', { name: 'Tiến độ dự án' }).getByText('Làm được ngay').waitFor();
    assert.equal(await author.getByText(/màn hình cũ/i).count(), 0);
    await shot(author, '59-tren-bon-giai-doan');
    await author.getByRole('link', { name: 'Lập dự toán' }).click();
    await author.waitForURL(/thiet-bi\/du-toan\?project=/);
    await author.getByRole("heading", { name: "1. Phiếu trình ký phê duyệt dự toán" }).first().waitFor();
    await author.getByLabel('Thủ trưởng đơn vị').fill('Trần Thị Bình');
    await author.getByLabel('Ngày ký Phiếu trình').fill('2027-01-05');
    await author.getByLabel(/^Tên gói thầu/).first().fill('Gói máy chủ');
    await shot(author, '60-tren-phieu');
    await button(author, 'Tiếp tục: 2. Tờ trình dự toán').click();
  });
  await check('Trên 100 triệu: căn cứ gõ tay, văn bản sáng theo ô đang gõ', async () => {
    await typeAndSee(author, author.getByLabel('Số văn bản'), '15/TTr-VP');
    await button(author, 'Nhập tay').first().click();
    await typeAndSee(author, author.getByLabel(/^Căn cứ pháp lý mở đầu, căn cứ 1$/), 'Luật tự gõ mở đầu');
    await button(author, 'Nhập tay').last().click();
    await typeAndSee(author, author.getByLabel(/tại Mục I, căn cứ 1$/), 'Nghị định tự gõ một');
    await typeAndSee(author, author.getByLabel('Nội dung thuyết minh/đề nghị sau căn cứ mở đầu'), 'Trang bị máy chủ mới');
    await typeAndSee(author, author.getByLabel('Giá dự toán gói thầu'), '99000000', '99.000.000');
    await author.getByText(/Tổng giá các gói dưới 100 triệu/).waitFor();
    await typeAndSee(author, author.getByLabel('Giá dự toán gói thầu'), '1500000000', '1.500.000.000');
    await shot(author, '61-tren-to-trinh');
  });
  /** Người duyệt mở mục Phê duyệt, chọn việc đầu tiên của dự án rồi duyệt cuối. */
  const finalApprove = async (shotName?: string) => {
    await approver.goto(`${base}/dashboard/phe-duyet`);
    await approver.getByText('Mua sắm máy chủ 2027').first().click();
    await button(approver, 'Phê duyệt cuối').waitFor();
    if (shotName) await shot(approver, shotName);
    await button(approver, 'Phê duyệt cuối').click();
    await approver.getByText('Mua sắm máy chủ 2027').first().waitFor({ state: 'detached' });
  };
  const pick = async (scope: any) => { const list = scope.locator('select').filter({ hasText: 'Duyệt cuối C' }).first(); await list.waitFor(); await list.selectOption(await list.locator('option', { hasText: 'Duyệt cuối C' }).first().getAttribute('value')); };
  await check('Trên 100 triệu: hoàn thành tờ trình, gửi duyệt quyết định dự toán, người duyệt phê duyệt', async () => {
    for (const [label, value] of [['Mục tiêu, quy mô', 'Một gói'], ['Nguồn vốn', 'NSNN'], ['Năm thực hiện', '2027']]) await author.getByLabel(label, { exact: true }).fill(value);
    await author.locator('input[type="file"][accept^=".docx"]').setInputFiles({ name: 'khai-toan.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: ANNEX('KHÁI TOÁN') });
    let asked = '';
    author.once('dialog', (dialog: any) => { asked = dialog.message(); void dialog.dismiss(); });
    await button(author, 'Hủy').click();
    assert.match(asked, /chưa lưu/);
    assert.equal(await author.getByLabel('Nguồn vốn', { exact: true }).inputValue(), 'NSNN', 'Bấm nhầm Hủy không được mất dữ liệu');
    await button(author, 'Hoàn thành Tờ trình').click();
    await author.getByText('Đã hoàn thành Tờ trình dự toán').waitFor();
    await button(author, '+ Quyết định dự toán').click();
    await typeAndSee(author, author.getByLabel('Số văn bản'), '20/QĐ-NXB');
    assert.equal(await author.getByLabel('Giá dự toán gói thầu').inputValue(), '1.500.000.000', 'Tờ trình duy nhất phải được chọn sẵn');
    await pick(author);
    await shot(author, '62-tren-quyet-dinh');
    await button(author, 'Tạo và gửi duyệt Quyết định').click();
    await author.getByText('Đã tạo và gửi duyệt Quyết định').waitFor();
    await finalApprove('63-tren-nguoi-duyet');
  });
  await check('Trên 100 triệu: KHLCNT bắt chọn hình thức hợp lệ, căn cứ gõ tay, duyệt', async () => {
    await author.getByRole('link', { name: '← Gói thầu trên 100 triệu' }).click();
    await author.waitForURL(/mua-sam\/tren-100tr\?project=/);
    await author.getByRole('region', { name: 'Dự toán', exact: true }).getByText('Đã duyệt').first().waitFor();
    await shot(author, '63b-tren-xong-du-toan');
    await author.setViewportSize({ width: 390, height: 844 });
    await shot(author, '63c-tren-dien-thoai');
    assert.ok(await author.evaluate(() => document.documentElement.scrollWidth - window.innerWidth) <= 1, 'tràn ngang trên điện thoại');
    await author.setViewportSize({ width: 1440, height: 950 });
    await author.getByRole('link', { name: 'Lập KHLCNT' }).click();
    await author.waitForURL(/mua-sam\/khlcnt\/[0-9a-f-]{36}/);
    await author.getByRole('button', { name: /^\+.*KHLCNT|Bắt đầu hồ sơ|Tờ trình/ }).first().click();
    await author.getByLabel('Thủ trưởng đơn vị').fill('Trần Thị Bình');
    await author.getByLabel('Ngày ký Phiếu trình').fill('2027-01-15');
    await button(author, 'Tiếp tục: 2. Tờ trình KHLCNT').click();
    await typeAndSee(author, author.getByLabel('Số văn bản'), '30/TTr');
    await button(author, 'Nhập tay').first().click();
    await typeAndSee(author, author.getByLabel(/^Danh sách căn cứ, căn cứ \d+$/).last(), 'Căn cứ gõ tay ở KHLCNT');
    await button(author, 'Hoàn thành Tờ trình').click();
    await author.getByText(/Gói thầu 1 chưa chọn Hình thức/).waitFor();
    await author.getByLabel('Hình thức lựa chọn nhà thầu').selectOption('Chỉ định thầu');
    await shot(author, '64-tren-khlcnt');
    await button(author, 'Hoàn thành Tờ trình').click();
    await button(author, 'Hoàn thành Tờ trình').waitFor({ state: 'detached' });
    await author.getByRole('button', { name: /^\+.*Quyết định/ }).click();
    await author.getByLabel('Số văn bản').fill('31/QĐ-NXB');
    assert.equal(await author.getByLabel('Hình thức lựa chọn nhà thầu').inputValue(), 'Chỉ định thầu');
    await pick(author);
    await shot(author, '65-tren-qd-khlcnt');
    await button(author, 'Tạo và gửi duyệt').click();
    await button(author, 'Tạo và gửi duyệt').waitFor({ state: 'detached' });
    await finalApprove();
  });
  /** Cuộn tới ô cuối cùng: khung xem trước vẫn phải nằm trong màn hình. */
  const inView = async (page: any) => {
    const field = page.locator('[data-fill] input, [data-fill] textarea').last();
    if (!(await field.count())) return;
    await field.scrollIntoViewIfNeeded();
    const [box, view] = [await live(page).boundingBox(), page.viewportSize()];
    await field.focus();
    assert.ok(await field.evaluate((element: HTMLElement) => { const at = element.getBoundingClientRect(); return element.contains(document.elementFromPoint(at.left + 20, at.top + at.height / 2)); }), 'Ô đang nhập bị thanh nút che');
    const shown = Math.min(box.y + box.height, view.height) - Math.max(box.y, 0);
    assert.ok(shown > view.height * 0.5, `Khung xem trước chỉ còn ${Math.round(shown)}px trên màn hình`);
  };
  let last = '';
  await check('Trên 100 triệu: lựa chọn nhà thầu, tự mở bước đang làm, gõ tay căn cứ có dấu cách', async () => {
    await author.goto(`${base}/dashboard/lua-chon-nha-thau`);
    await author.getByText('31/QĐ-NXB').first().click();
    await author.getByRole('button', { name: /Tạo quy trình LCNT/ }).click();
    await author.waitForURL(/lua-chon-nha-thau\/[0-9a-f-]{36}/);
    let typed = 0;
    let kept = false;
    for (let guard = 0; guard < 8; guard += 1) {
      const title = author.locator('h3.text-base').first();
      await author.waitForFunction((before: string) => { const now = document.querySelector('h3.text-base')?.textContent; return now && now !== before; }, last);
      last = await title.innerText();
      const file = author.locator('input[type="file"]');
      if (/Đính kèm/.test(last)) {
        await file.first().setInputFiles(pdfFile('cong-van.pdf'));
        await author.getByText('cong-van.pdf').first().waitFor();
      } else {
        await live(author).locator('[data-mark]').first().waitFor();
        const manual = button(author, 'Nhập tay');
        if (await manual.count()) { await manual.first().click(); await typeAndSee(author, author.getByLabel(/, căn cứ \d+$/).last(), `Căn cứ tự gõ số ${++typed}`); }
        await inView(author);
        for (const input of await author.locator('[data-fill] input:not([type="hidden"]):not([disabled]):not([readonly])').all()) {
          if (await input.inputValue()) continue;
          const [type, name] = [await input.getAttribute('type'), await input.evaluate((element: HTMLElement) => element.closest('[data-fill]')!.getAttribute('data-fill'))];
          await input.fill(type === 'date' ? '2027-02-01' : type === 'number' || /^gia|thue|sotien|soluong/.test(name) ? '1000000' : /sohopdong|masohd/.test(name) ? '40/HĐ' : `Thử ${name}`).catch(() => undefined);
        }
      }
      await shot(author, `66-tren-lcnt-${guard + 1}`);
      if (/^Biên bản/.test(last)) {
        // Đổi sang bước khác khi chưa bấm Lưu rồi quay lại: chữ vừa gõ phải còn nguyên.
        const field = author.locator('[data-fill] input:not([type="hidden"]):not([disabled]):not([readonly])[type="text"]').last();
        const before = await field.inputValue();
        const first = author.getByRole('button', { name: /Công văn/ }).first();
        await first.click();
        await author.getByText('Đã tự lưu thông tin vừa nhập').waitFor();
        await author.waitForFunction((title: string) => document.querySelector('h3.text-base')?.textContent !== title, last);
        await author.getByRole('button', { name: new RegExp(last.split('\n')[0].trim()) }).first().click();
        await author.waitForFunction((title: string) => document.querySelector('h3.text-base')?.textContent === title, last);
        await author.waitForFunction((value: string) => [...document.querySelectorAll('[data-fill] input')].some((input) => (input as HTMLInputElement).value === value), before);
        kept = true;
      }
      const send = author.getByRole('button', { name: /Trình phê duyệt/ });
      if (await send.count()) {
        await send.click(); await pick(author); await button(author, 'Gửi phê duyệt').click();
        await author.getByText('Đã gửi Quyết định đến người phê duyệt').waitFor();
        await finalApprove();
        await author.reload();
        await author.locator('h3.text-base').first().waitFor();
      }
      if (/^Hợp đồng/.test(last)) await author.locator('select').filter({ hasText: 'Gói thầu phi tư vấn' }).selectOption('GOI_THAU_PHI_TU_VAN');
      await author.getByRole('button', { name: /Hoàn thành bước/ }).click().catch(async (error: Error) => { if (!/Quyết định/.test(last)) throw error; });
      if (/^Hợp đồng/.test(last)) { await author.getByText('Đã hoàn thành mọi bước').waitFor(); break; }
    }
    assert.match(last, /^Hợp đồng/);
    assert.ok(kept, 'Phải thử đổi bước khi chưa lưu');
    assert.ok(typed > 0, 'Phải có ít nhất một bước gõ tay căn cứ');
  });
  await check('Trên 100 triệu: thanh toán, bấm một mạch hết các bước, văn bản sáng theo ô đang gõ', async () => {
    await author.goto(`${base}/dashboard/thanh-toan`);
    await author.getByRole('button', { name: /Tạo hồ sơ thanh toán/ }).first().click();
    await author.getByRole('button', { name: /^Chọn hợp đồng/ }).first().click();
    await author.waitForURL(/thanh-toan\/[0-9a-f-]{36}$/);
    await shot(author, '70-tren-thanh-toan');
    await author.getByRole('link', { name: /^Bắt đầu:/ }).click();
    let typed = 0;
    let steps = 0;
    for (; steps < 20; steps += 1) {
      await author.waitForURL(/thanh-toan\/[0-9a-f-]{36}\/step\//);
      const url = author.url();
      const done = author.getByRole('button', { name: /Hoàn thành bước/ });
      await done.waitFor();
      if (await live(author).count()) {
        await live(author).locator('p').first().waitFor();
        await inView(author);
        // Mẫu thanh toán không có danh sách căn cứ, chỉ có ô chữ "Tài liệu căn cứ nghiệm thu".
        const basis = author.locator('[data-fill="tailieucancunghiemthu"]').locator('input, textarea').first();
        if (await basis.count()) { await typeAndSee(author, basis, `Biên bản bàn giao số ${++typed}`); await shot(author, `71-tren-thanh-toan-${typed}`); }
      } else {
        await author.locator('input[type="file"]').first().setInputFiles(pdfFile('chung-tu.pdf'));
        await author.getByText('chung-tu.pdf').first().waitFor();
      }
      await done.click();
      await author.waitForURL((now: URL) => now.href !== url);
      if (!/\/step\//.test(author.url())) break;
    }
    await author.getByText('Đã hoàn thành mọi bước thanh toán').waitFor();
    assert.ok(steps >= 2 && typed > 0, `${steps} bước, ${typed} căn cứ`);
    await shot(author, '72-tren-thanh-toan-xong');
  });
}
main().then(() => process.exit(process.exitCode || 0), (error) => { console.error(error); process.exit(1); });
