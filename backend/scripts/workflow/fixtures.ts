import AdmZip = require('adm-zip');

const escape = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;');
type Part = string | { text: string; bold?: boolean };
export const run = (part: Part) => { const item = typeof part === 'string' ? { text: part } : part; return `<w:r>${'bold' in item && item.bold ? '<w:rPr><w:b/></w:rPr>' : ''}<w:t xml:space="preserve">${escape(item.text)}</w:t></w:r>`; };
export const p = (...parts: Part[]) => `<w:p>${parts.map(run).join('')}</w:p>`;
export const table = (...rows: string[][]) => `<w:tbl><w:tblPr/><w:tblGrid/>${rows.map((row) => `<w:tr>${row.map((cell) => `<w:tc><w:tcPr/>${cell}</w:tc>`).join('')}</w:tr>`).join('')}</w:tbl>`;
const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';

export function docx(body: string, options: { header?: string; extra?: Record<string, string>; relations?: string } = {}): Buffer {
  const zip = new AdmZip();
  const add = (name: string, value: string) => zip.addFile(name, Buffer.from(value, 'utf8'));
  add('[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>${options.header ? '<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>' : ''}</Types>`);
  add('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  add('word/_rels/document.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${options.header ? '<Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>' : ''}${options.relations || ''}</Relationships>`);
  add('word/document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${NS}><w:body>${body}<w:sectPr>${options.header ? '<w:headerReference w:type="default" r:id="rId9"/>' : ''}<w:pgSz w:w="11906" w:h="16838"/></w:sectPr></w:body></w:document>`);
  if (options.header) add('word/header1.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:hdr ${NS}>${options.header}</w:hdr>`);
  Object.entries(options.extra || {}).forEach(([name, value]) => add(name, value));
  return zip.toBuffer();
}

/** Mẫu dựng riêng cho kiểm thử, mô phỏng cấu trúc DT01–DT03. Không phải 15 tệp gốc. */
export const DT01 = (note = '') => docx(p('PHIẾU TRÌNH KÝ') + p('Dự án: {{TenDuAn}}') + p('Các gói: {{TenCacGoiThau}}') + p('Người soạn: {{NguoiSoanVanBan}}, thủ trưởng: {{ThuTruongDonVi}}') + p('Hà Nội, ngày {{Ngay}} tháng {{Thang}} năm {{Nam}}') + (note ? p(note) : ''));
export const DT02 = () => docx(
  p('TỜ TRÌNH số ', { text: '{{SoTo', bold: true }, 'Trinh}}', ' về dự án {{TenDuAn}}') + p('{{CanCu}}') + p('Thuyết minh: {{ThuyetMinh}}. Mục tiêu: {{MucTieuQuyMo}}. Năm {{NamThucHien}}, nguồn {{NguonVon}}')
  + table([p('STT'), p('Tên gói'), p('Giá dự toán'), p('Công việc'), p('Ghi chú')], [p('{{STT}}'), p({ text: '{{TenGoi', bold: true }, 'Thau}}'), p('{{GiaDuToanGoiThau}}'), p('{{CongViec}}'), p('{{GhiChu}}')])
  + p('Chi phí {{TenGoiThau}}: {{GiaDuToanGoiThau}} đồng') + p('Tổng cộng {{TongGiaDuToanGoiThau}} đồng ({{TongGiaDuToanGoiThauBangChu}})') + p('{{FileKhaiToanDinhKem}}') + p('THỦ TRƯỞNG {{ThuTruongDonVi}}'), { header: p('Dự án {{TenDuAn}}') });
export const DT03 = () => docx(p('QUYẾT ĐỊNH số {{SoQuyetDinh}} phê duyệt dự toán {{TenDuAn}}') + p('Theo tờ trình {{SoToTrinh}}') + p('{{CanCu}}')
  + table([p('STT'), p('Tên gói'), p('Giá dự toán')], [p('{{STT}}'), p('{{TenGoiThau}}'), p('{{GiaDuToanGoiThau}}')]) + p('Tổng {{TongGiaDuToanGoiThau}} đồng') + p('{{FileKhaiToanDinhKem}}'));
export const ANNEX = (label: string) => docx(p(`PHỤ LỤC ${label}`) + table([p('Hạng mục'), p('Thành tiền')], [p('Máy chủ'), p('900.000.000')]));
export const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');

export const PACKAGES = [
  { id: 'P1', ten: 'Gói 1 Máy chủ & lưu trữ', giaDuToan: 120_000_000, congViec: 'Mua sắm', ghiChu: '' },
  { id: 'P2', ten: 'Gói 2 Phần mềm', giaDuToan: 230_000_000, congViec: 'Triển khai', ghiChu: '' },
  { id: 'P3', ten: 'Gói 3 Tư vấn', giaDuToan: 550_000_000, congViec: 'Giám sát', ghiChu: '' },
];

const results: Array<{ id: string; ok: boolean; error?: string }> = [];
export async function check(id: string, work: () => unknown | Promise<unknown>): Promise<void> {
  try { await work(); results.push({ id, ok: true }); console.log(`PASS ${id}`); } catch (error: any) {
    results.push({ id, ok: false, error: error?.stack || String(error) });
    console.log(`FAIL ${id}\n     ${String(error?.stack || error).split('\n').slice(0, 9).join('\n     ')}`);
  }
}
export function finish(): void {
  const failed = results.filter((item) => !item.ok).length;
  console.log(`\n${results.length - failed}/${results.length} ca đạt`);
  if (failed) process.exitCode = 1;
}
