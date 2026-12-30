import * as assert from 'node:assert/strict';
import AdmZip = require('adm-zip');
import { check, docx, finish, p, table } from './fixtures';

/** Máy dò OpenDLP chạy riêng ở OPENDLP_URL. Mọi số trong tệp này đều bịa, chỉ đúng cấu trúc. */
const base = process.env.OPENDLP_URL || '';
const card = (prefix: string, length = 16) => { for (let last = 0; last < 10; last += 1) { const text = prefix.padEnd(length - 1, '1') + last; let sum = 0; [...text].reverse().forEach((digit, index) => { const value = Number(digit) * (index % 2 ? 2 : 1); sum += value > 9 ? value - 9 : value; }); if (sum % 10 === 0) return text; } throw new Error(); };
const tax = (head: string) => { const sum = [31, 29, 23, 19, 17, 13, 7, 5, 3].reduce((total, weight, index) => total + weight * Number(head[index]), 0); return head + (10 - (sum % 11)); };
const scan = async (body: Buffer | string, options: object = {}) => {
  const reply = await fetch(`${base}/scan`, { method: 'POST', headers: { 'X-Options': Buffer.from(JSON.stringify(options)).toString('base64') }, body: new Uint8Array(Buffer.from(body as any)) });
  return { status: reply.status, ...(await reply.json() as any) };
};
const codes = async (body: Buffer | string, options?: object) => (await scan(body, options)).findings.map((item: any) => item.code).sort();
const pdf = (text: string) => { const stream = `BT /F1 12 Tf 50 700 Td (${text}) Tj ET`; const objects = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>', '<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>', `<</Length ${stream.length}>>stream\n${stream}\nendstream`, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>']; let out = '%PDF-1.4\n'; const at: number[] = []; objects.forEach((item, index) => { at.push(out.length); out += `${index + 1} 0 obj${item}endobj\n`; }); const start = out.length; return Buffer.from(`${out}xref\n0 6\n0000000000 65535 f \n${at.map((value) => `${String(value).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${start}\n%%EOF`); };

async function main() {
  if (!base) throw new Error('Cần OPENDLP_URL trỏ tới máy dò thử');
  const visa = card('4');
  await check('Căn cước: đúng cấu trúc mới tính, kể cả khi Word cắt số thành nhiều đoạn', async () => {
    assert.deepEqual(await codes(docx(p('Số CCCD: 0010', { text: '85012', bold: true }, '345 cấp ngày'))), ['CCCD']);
    assert.deepEqual(await codes('001 085 012 345'), ['CCCD']);
    for (const text of ['999085012345', '001.085.012.345.678', '1.001.085.012.345', 'Tổng 250.000.000.000 đồng', '003085012345', '001485012345']) assert.deepEqual(await codes(text), [], text);
  });
  await check('Thẻ ngân hàng: qua phép Luhn mới tính, số thường không bị nhầm', async () => {
    assert.deepEqual(await codes(`Thẻ ${visa.replace(/(\d{4})(?=\d)/g, '$1 ')}`), ['CARD_VISA']);
    assert.deepEqual(await codes(`Thẻ ${visa.slice(0, 15)}${(Number(visa[15]) + 1) % 10}`), []);
    assert.deepEqual(await codes(`Thẻ ${card('970436')}`), ['CARD_NAPAS']);
  });
  await check('Lỗi bản gốc: mẫu đứng sau mẫu thẻ vẫn được dò đủ', async () => {
    assert.deepEqual(await codes('4111 1111 1111 1112 rồi mật khẩu: Abc@12345 và email a.b@example.test'), ['CREDENTIAL', 'EMAIL']);
  });
  await check('Tài khoản, mã số thuế, hộ chiếu, BHXH cần có chữ đi kèm; đọc được tên trường biểu mẫu', async () => {
    assert.deepEqual(await codes('Số tài khoản: 0011 0042 88888 tại ngân hàng'), ['BANK']);
    assert.deepEqual(await codes('so Tai Khoan: 001100428888'), ['BANK']);
    assert.deepEqual(await codes('Số văn bản 001100428888'), []);
    const good = tax('010753275');
    assert.deepEqual(await codes(`Mã số thuế ${good}`), ['TAX']);
    assert.deepEqual(await codes(`Mã số thuế ${good.slice(0, 9)}${(Number(good[9]) + 1) % 10}`), []);
    assert.deepEqual(await codes('Hộ chiếu số C1234567. Bảo hiểm xã hội: 0123456789'), ['PASSPORT', 'SOCIAL']);
  });
  await check('Dấu độ mật chỉ tính khi đứng riêng một dòng', async () => {
    assert.deepEqual(await codes(docx(p('TUYỆT MẬT') + p('Nội dung'))), ['SECRET_MARK']);
    assert.deepEqual(await codes('Hồ sơ dự thầu phải được bảo mật'), []);
  });
  await check('Bảng Word, Excel, PDF, ZIP lồng nhau, tệp .doc cũ', async () => {
    assert.deepEqual(await codes(docx(table([p('Số tài khoản'), p('0011004288888')]))), ['BANK']);
    const sheet = new AdmZip(); sheet.addFile('[Content_Types].xml', Buffer.from('<Types/>')); sheet.addFile('xl/sharedStrings.xml', Buffer.from('<sst><si><t>001085012345</t></si></sst>'));
    assert.deepEqual(await codes(sheet.toBuffer()), ['CCCD']);
    assert.deepEqual(await codes(pdf('CCCD 001085012345')), ['CCCD']);
    const outer = new AdmZip(); outer.addFile('ho-so/hop-dong.docx', docx(p('CCCD 001085012345')));
    assert.deepEqual(await codes(outer.toBuffer()), ['CCCD']);
    assert.deepEqual(await codes(Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0]), Buffer.from('CCCD 001085012345 ', 'utf16le')])), ['CCCD']);
  });
  await check('Mẫu tìm thấy luôn bị che; mật khẩu không lộ ký tự nào', async () => {
    const reply = await scan(`001085012345 ${visa} mật khẩu: Abc@12345`);
    const text = JSON.stringify(reply);
    for (const secret of ['001085012345', '0010850', visa, visa.slice(0, 8), 'Abc@', '12345']) assert.ok(!text.includes(secret), secret);
    assert.equal(reply.findings.find((item: any) => item.code === 'CCCD').samples[0], 'XXXXXXXXXX45');
  });
  await check('Đếm số lần và số giá trị khác nhau', async () => {
    const [hit] = (await scan('001085012345\n001085012345\n079190000001')).findings;
    assert.deepEqual([hit.count, hit.distinct, hit.samples.length], [3, 2, 2]);
  });
  await check('Tắt mẫu, thêm mẫu riêng; biểu thức sai bị từ chối, không chạy được mã', async () => {
    assert.deepEqual(await codes('001085012345 a@example.test', { disabled: ['EMAIL'] }), ['CCCD']);
    const custom = (regex: string) => ({ custom: [{ code: 'RIENG', label: 'Giá dự thầu', level: 3, regex }] });
    assert.deepEqual(await codes('Giá dự thầu của Công ty', custom('(?i)giá dự thầu')), ['RIENG']);
    assert.equal((await scan('a', custom('(chưa đóng'))).status, 422);
    assert.equal((await scan('a', custom('(?{ system("id") })a'))).status, 422);
  });
  await check('Không đọc được thì nói rõ; tệp hỏng không làm sập', async () => {
    for (const body of [Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2]), Buffer.from('PK\x03\x04 hỏng'), Buffer.from('%PDF-1.4 hỏng'), Buffer.alloc(0)]) { const reply = await scan(body); assert.equal(reply.status, 200); assert.equal(reply.readable, false); }
  });
  await check('ZIP bom và biểu thức chạy vô tận không giữ máy dò', async () => {
    const bomb = new AdmZip(); for (let index = 0; index < 8; index += 1) bomb.addFile(`${index}.txt`, Buffer.alloc(40 * 1024 * 1024, 48));
    assert.equal((await scan(bomb.toBuffer())).truncated, true);
    const stuck = scan('a'.repeat(5000) + '!', { custom: [{ code: 'TREO', label: 'x', level: 1, regex: '^(?:(a+)+|b)\\1{7}(a+)+(a+)+$' }] }).then(() => 'xong', () => 'bị ngắt');
    const start = Date.now();
    assert.deepEqual(await codes('001085012345'), ['CCCD']);
    assert.ok(Date.now() - start < 5000, 'Yêu cầu khác vẫn được trả lời');
    void stuck;
  });
  finish();
  process.exit(process.exitCode || 0);
}
main().catch((error) => { console.error(error); process.exit(1); });
