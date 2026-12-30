/**
 * Nhận biến {{…}} trong tệp Word tải lên: đủ biến, đúng vị trí, đúng tên, và giá trị in ra đúng chỗ đó.
 * Phần mẫu thật được đối chứng bằng một cách đếm khác, không dùng chung mã với bộ nhận biến.
 */
import * as assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import AdmZip = require('adm-zip');
import { analyzeTemplate, documentText, renderTemplate } from '../../src/workflow-engine/docx/docx-template';
import { docx, p, table } from './fixtures';

let passed = 0;
const check = (title: string, run: () => void) => { run(); passed += 1; console.log(`ok ${passed} - ${title}`); };
const T = (text: string) => `<w:t xml:space="preserve">${text}</w:t>`;
const R = (inner: string) => `<w:r>${inner}</w:r>`;
const names = (body: string, options = {}) => analyzeTemplate(docx(body, options)).occurrences.map((item) => item.name);
const errors = (body: string) => analyzeTemplate(docx(body)).issues.filter((item) => item.level === 'error').map((item) => item.message);

/** Điền mỗi biến bằng chính tên của nó trong dấu riêng để thấy giá trị rơi vào đâu. */
function fill(template: Buffer): string[] {
  const found = analyzeTemplate(template).names;
  const fields = Object.fromEntries(found.map((_, index) => [`f${index}`, { id: `f${index}`, key: `f${index}`, label: 'x', type: 'text' as const, source: { kind: 'INPUT' as const } }]));
  const document: any = { code: 'X', title: 'X', bindings: { byName: Object.fromEntries(found.map((item, index) => [item.name, { field: `f${index}`, format: 'plain' }])) } };
  const data = Object.fromEntries(found.map((item, index) => [`f${index}`, `<<${item.name}>>`]));
  return documentText(renderTemplate({ template, document, fields, context: { data } } as any).buffer);
}

check('Word cắt biến thành nhiều mảnh, có in đậm, dấu soát lỗi, đánh dấu trang: vẫn là một biến', () => {
  const split = `<w:p>${R(T('Ông '))}${R(T('{'))}${R(`<w:rPr><w:b/></w:rPr>${T('{ho')}`)}<w:proofErr w:type="spellStart"/>${R(T('Va'))}<w:bookmarkStart w:id="1" w:name="a"/><w:bookmarkEnd w:id="1"/>${R(T('Ten}'))}${R(T('}, chức vụ {{chucVu}}.'))}</w:p>`;
  assert.deepEqual(names(split), ['hoVaTen', 'chucVu']);
  assert.deepEqual(fill(docx(split)), ['Ông <<hoVaTen>>, chức vụ <<chucVu>>.']);
});
check('biến trong bảng, ô lồng, siêu liên kết, ô nội dung có sẵn của Word', () => {
  const body = table([p('Tên'), p('{{tenHang}}')], [table([p('{{oLong}}')]) + p(''), p('{{donGia}}')])
    + `<w:p><w:hyperlink w:anchor="x">${R(T('{{lienKet}}'))}</w:hyperlink></w:p>`
    + `<w:sdt><w:sdtContent><w:p>${R(T('{{trongKhung}}'))}</w:p></w:sdtContent></w:sdt><w:p><w:sdt><w:sdtContent>${R(T('{{cungDong}}'))}</w:sdtContent></w:sdt></w:p>`;
  const analysis = analyzeTemplate(docx(body));
  assert.deepEqual(analysis.occurrences.map((item) => item.name), ['tenHang', 'oLong', 'donGia', 'lienKet', 'trongKhung', 'cungDong']);
  assert.equal(analysis.occurrences[0].table, 'T1/R1/C2');
  assert.deepEqual(fill(docx(body)).filter(Boolean), ['Tên', '<<tenHang>>', '<<oLong>>', '<<donGia>>', '<<lienKet>>', '<<trongKhung>>', '<<cungDong>>']);
});
check('biến ở đầu trang và chú thích chân trang được nhận và điền', () => {
  const note = '<?xml version="1.0" encoding="UTF-8"?><w:footnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:footnote w:id="1"><w:p><w:r><w:t>Theo số {{soThamChieu}}</w:t></w:r></w:p></w:footnote></w:footnotes>';
  const file = docx(p('Thân {{than}}'), { header: p('Đầu trang {{dauTrang}}'), extra: { 'word/footnotes.xml': note } });
  assert.deepEqual(analyzeTemplate(file).occurrences.map((item) => item.name).sort(), ['dauTrang', 'soThamChieu', 'than']);
  assert.deepEqual(fill(file).filter(Boolean).sort(), ['Thân <<than>>', 'Theo số <<soThamChieu>>', 'Đầu trang <<dauTrang>>'].sort());
});
check('khung chữ lưu hai bản trong tệp: tính một chỗ, điền cả hai bản', () => {
  const box = (inner: string) => `<w:txbxContent>${inner}</w:txbxContent>`;
  const body = `<w:p>${R(`<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><mc:Choice Requires="wps"><w:drawing>${box(p('Số {{soPhieu}} / {{soPhieu}}'))}</w:drawing></mc:Choice><mc:Fallback><w:pict>${box(p('Số {{soPhieu}} / {{soPhieu}}'))}</w:pict></mc:Fallback></mc:AlternateContent>`)}</w:p>${p('Sau {{sau}}')}`;
  const analysis = analyzeTemplate(docx(body));
  assert.deepEqual(analysis.occurrences.map((item) => [item.name, item.textBox]), [['soPhieu', true], ['soPhieu', true], ['sau', false]]);
  assert.equal(analysis.names.find((item) => item.name === 'soPhieu')!.count, 2);
  assert.equal(fill(docx(body)).filter((text) => text === 'Số <<soPhieu>> / <<soPhieu>>').length, 2);
});
check('gõ lệch số dấu ngoặc mà chỉ có một cách hiểu: nhận đúng biến, không in dấu ngoặc thừa', () => {
  const body = ['Số {{{MaSoHD}} ngày', 'Số {{MaSoHD}}} ngày', 'Số {{{MaSoHD}}} ngày', 'Số {MaSoHD}} ngày', 'Số {{MaSoHD} ngày', 'Số {{ MaSoHD }} ngày', 'Số {{Ma\u200BSoHD}} ngày'].map((text) => p(text)).join('');
  assert.deepEqual(names(body), Array(7).fill('MaSoHD'));
  assert.deepEqual(errors(body), []);
  assert.deepEqual(fill(docx(body)), Array(7).fill('Số <<MaSoHD>> ngày'));
  const fixed = analyzeTemplate(docx(body)).issues.filter((item) => item.code === 'TOKEN_FIXED');
  assert.deepEqual(fixed.map((item) => item.paragraph), [1, 2, 3, 4, 5]);
  assert.deepEqual(names(p('{{A}{{B}}{C}}')), ['A', 'B', 'C']);
});
check('không đoán bừa: chữ thường trong ngoặc không thành biến, chỗ mập mờ báo đúng đoạn', () => {
  assert.deepEqual(names(p('Tập {a, b} và {{x}} (bên B}}')), ['x']);
  assert.equal(errors(p('(bên B}}')).length, 1);
  assert.equal(errors(p('{{hoVaTen')).length, 1);
  assert.equal(errors(p('{{}}')).length, 1);
  assert.deepEqual(names(p('{{chưa đóng {{dung}}')), ['dung']);
  assert.equal(analyzeTemplate(docx(p('Một') + p('Hai {{hong'))).issues.find((item) => item.level === 'error')!.paragraph, 2);
  assert.equal(analyzeTemplate(docx(p('Số {MaSoHD}'))).issues[0].code, 'SINGLE_BRACE');
});
check('tên có dấu, gạch dưới, gạch chéo, chữ dựng sẵn và tổ hợp', () => {
  assert.deepEqual(names(p('{{Họ và tên}} {{ho_va_ten}} {{ChuDauTu/DonVi}} {{ThoiGianKyHĐ}}')), ['Họ và tên', 'ho_va_ten', 'ChuDauTu/DonVi', 'ThoiGianKyHĐ']);
  assert.equal(new Set(names(p(`{{${'Địa chỉ'.normalize('NFC')}}} {{${'Địa chỉ'.normalize('NFD')}}}`))).size, 1);
});

/** Cách đếm đối chứng: chỉ dùng biểu thức trên XML thô, không dùng bộ đọc của hệ thống. */
function control(file: string): Map<string, number> {
  const result = new Map<string, number>();
  for (const entry of new AdmZip(file).getEntries()) {
    if (!/^word\/(document|header\d*|footer\d*|footnotes|endnotes)\.xml$/.test(entry.entryName)) continue;
    const xml = entry.getData().toString('utf8').replace(/<mc:Fallback>[\s\S]*?<\/mc:Fallback>/g, '');
    const text = xml.replace(/<w:p[ >]|<w:p\/>|<\/w:p>|<w:br[ />]|<w:tab\/>/g, '\n$&').replace(/<w:instrText[\s\S]*?<\/w:instrText>/g, '').replace(/<[^>]*>/g, '');
    for (const match of text.matchAll(/\{*\{([^{}\n]+)\}\}+|\{\{+([^{}\n]+)\}/g)) { const name = (match[1] || match[2]).trim().normalize('NFC'); result.set(name, (result.get(name) || 0) + 1); }
  }
  return result;
}
const walk = (dir: string): string[] => readdirSync(dir).flatMap((name) => { const path = join(dir, name); return statSync(path).isDirectory() ? walk(path) : /\.docx$/i.test(name) && !name.startsWith('~$') ? [path] : []; });
const root = join(__dirname, '../../..');
const files = [join(root, 'backend/templates'), process.env.FILEMAU_PATH || join(root, 'FileMau')].filter(existsSync).flatMap(walk);
let places = 0;
check(`${files.length} mẫu Word thật: số biến và tên khớp cách đếm đối chứng`, () => {
  assert.ok(files.length >= 7);
  for (const file of files) {
    const mine = new Map<string, number>();
    analyzeTemplate(readFileSync(file)).occurrences.forEach((item) => mine.set(item.name, (mine.get(item.name) || 0) + 1));
    assert.deepEqual([...mine].sort(), [...control(file)].sort(), file);
    places += [...mine.values()].reduce((sum, count) => sum + count, 0);
  }
});
let filled = 0;
check('mẫu thật: từng giá trị in ra đúng vị trí của biến, chữ xung quanh không đổi', () => {
  for (const file of files) {
    const source = readFileSync(file);
    if (analyzeTemplate(source).issues.some((item) => item.level === 'error')) continue; // còn chỗ mập mờ, hệ thống không cho in
    const expected = documentText(source).map((text) => text.replace(/\{*\{([^{}\n]+)\}\}+|\{\{+([^{}\n]+)\}/g, (_all, a, b) => `<<${(a || b).trim().normalize('NFC')}>>`));
    assert.deepEqual(fill(source), expected, file);
    filled += 1;
  }
});
console.log(`Nhận biến: ${passed}/${passed} · ${files.length} mẫu, ${places} chỗ, in thử ${filled} mẫu`);
