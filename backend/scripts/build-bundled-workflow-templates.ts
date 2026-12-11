import { mkdir, writeFile } from 'fs/promises';
import * as path from 'path';
import {
  AlignmentType, BorderStyle, Document, Packer, PageOrientation, Paragraph,
  ShadingType, Table, TableCell, TableLayoutType, TableRow, TextRun,
  VerticalAlign, WidthType, type IParagraphOptions,
} from 'docx';

const publisher = 'NHÀ XUẤT BẢN CHÍNH TRỊ QUỐC GIA SỰ THẬT';
const a4 = { width: 11906, height: 16838 };
const portrait = { size: a4, margin: { top: 1050, bottom: 1050, left: 1410, right: 1410 } };
const coverPage = { size: a4, margin: { top: 900, bottom: 900, left: 1230, right: 1230 } };
const landscape = {
  size: { ...a4, orientation: PageOrientation.LANDSCAPE },
  margin: { top: 1030, bottom: 1030, left: 910, right: 910 },
};
const withoutBorder = { style: BorderStyle.NONE };
const withoutBorders = {
  top: withoutBorder, bottom: withoutBorder, left: withoutBorder, right: withoutBorder,
  insideHorizontal: withoutBorder, insideVertical: withoutBorder,
};

function paragraph(text: string, options: IParagraphOptions = {}) {
  return new Paragraph({ text, spacing: { after: 74, line: 260 }, ...options });
}

function heading(text: string, size = 25, alignment: (typeof AlignmentType)[keyof typeof AlignmentType] = AlignmentType.LEFT) {
  return paragraph('', {
    children: [new TextRun({ text, bold: true, size })],
    alignment,
    keepNext: true,
    spacing: { before: 100, after: 80 },
  });
}

function centered(text: string, options: IParagraphOptions = {}) {
  return paragraph(text, { alignment: AlignmentType.CENTER, ...options });
}

function line() {
  return paragraph('', {
    border: { bottom: { style: BorderStyle.DOTTED, color: '555555', size: 4 } },
    spacing: { after: 35, line: 195 },
  });
}

function columns(left: Paragraph[], right: Paragraph[], widths = [4543, 4543]) {
  return new Table({
    width: { size: widths[0] + widths[1], type: WidthType.DXA }, columnWidths: widths,
    layout: TableLayoutType.FIXED, borders: withoutBorders, alignment: AlignmentType.CENTER,
    rows: [new TableRow({ cantSplit: true, children: [left, right].map((children, index) => new TableCell({
      width: { size: widths[index], type: WidthType.DXA }, children,
      verticalAlign: VerticalAlign.TOP,
    })) })],
  });
}

function signature(label: string, name: string) {
  return [
    heading(label, 24, AlignmentType.CENTER),
    centered('{{NgayKy}}', { spacing: { after: 530 } }),
    centered(name),
  ];
}

function cover(subject: string) {
  return [
    heading(publisher, 24, AlignmentType.CENTER),
    centered('VĂN PHÒNG'),
    heading('PHIẾU TRÌNH KÝ VĂN BẢN', 32, AlignmentType.CENTER),
    centered('Kính gửi: Đồng chí Giám đốc - Tổng Biên tập'),
    paragraph(`Tên văn bản: Hồ sơ phê duyệt ${subject}`),
    paragraph('Dự án: {{TenDuAn}}'),
    heading('1. Đơn vị soạn thảo văn bản'),
    paragraph(`Nội dung trình: Phê duyệt ${subject} các gói thầu sau.`),
    paragraph('Danh sách gói thầu: {{TenCacGoiThau}}'),
    paragraph(`Tài liệu kèm theo: Tờ trình và Quyết định phê duyệt ${subject}.`),
    columns(signature('Người soạn văn bản', '{{NguoiSoanVanBan}}'), signature('Thủ trưởng đơn vị', '{{ThuTruongDonVi}}')),
    heading('2. Đơn vị đồng trình hoặc phối hợp (nếu có)'),
    line(),
    heading('3. Ý kiến của Văn phòng Nhà xuất bản'),
    paragraph('3.1. Phòng Hành chính - Tổng hợp thẩm định thể thức, pháp chế'),
    line(),
    paragraph('3.2. Phòng Quản trị (nếu có)'),
    line(),
    paragraph('3.3. Kế toán trưởng (nếu có)'),
    line(),
    paragraph('3.4. Lãnh đạo Văn phòng'),
    line(),
    paragraph('3.5. Lãnh đạo đơn vị'),
    line(),
    heading('4. Ý kiến của Phó Giám đốc - Phó Tổng Biên tập'),
    line(),
    heading('5. Phê duyệt của Giám đốc - Tổng Biên tập'),
    line(),
  ];
}

function officialHeader(authority: string) {
  return columns([
    heading(authority, 24, AlignmentType.CENTER),
    centered('Số: {{SoVanBan}}'),
  ], [
    heading('CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM', 22, AlignmentType.CENTER),
    heading('Độc lập - Tự do - Hạnh phúc', 24, AlignmentType.CENTER),
    centered('{{DiaDanh}}, {{NgayBanHanh}}'),
  ], [3436, 5650]);
}

function projectSummary() {
  return [
    paragraph('Tên dự án: {{TenDuAn}}'),
    paragraph('Chủ đầu tư: {{ChuDauTu}}'),
    paragraph('Tổng mức đầu tư: {{TongMucDauTu}} đồng (Bằng chữ: {{TongMucDauTuBangChu}}).'),
    paragraph('Nguồn vốn: {{NguonVon}}'),
    paragraph('Năm thực hiện: {{NamThucHien}}'),
    paragraph('Địa điểm đầu tư: {{DiaDiemDauTu}}'),
  ];
}

const packageColumns = [
  ['STT', '{{STT}}', 530],
  ['Tên gói thầu', '{{TenGoiThau}}', 1800],
  ['Công việc', '{{CongViec}}', 1430],
  ['Giá gói thầu (đồng)', '{{GiaDuToanGoiThau}}', 1500],
  ['Nguồn vốn', '{{NguonVon}}', 1050],
  ['Hình thức lựa chọn', '{{HinhThucLuaChonNhaThau}}', 1170],
  ['Phương thức lựa chọn', '{{PhuongThucLuaChonNhaThau}}', 1190],
  ['Thời gian tổ chức lựa chọn', '{{ThoiGianToChucLuaChonNhaThau}}', 980],
  ['Thời gian bắt đầu tổ chức', '{{ThoiGianBatDauToChucLuaChonNhaThau}}', 1080],
  ['Loại hợp đồng', '{{LoaiHopDong}}', 900],
  ['Thời gian thực hiện gói thầu', '{{ThoiGianThucHienGoiThau}}', 1010],
  ['Tùy chọn mua thêm', '{{TuyChonMuaThem}}', 930],
  ['Ghi chú', '{{GhiChu}}', 1448],
] as const;

function annex() {
  const rows = [true, false].map((isHeader) => new TableRow({
    tableHeader: isHeader, cantSplit: true,
    children: packageColumns.map(([label, value, width], index) => new TableCell({
      width: { size: width, type: WidthType.DXA },
      shading: isHeader ? { type: ShadingType.CLEAR, fill: 'E6E6E6' } : undefined,
      verticalAlign: VerticalAlign.CENTER,
      children: [paragraph('', {
        children: [new TextRun({ text: isHeader ? label : value, size: 19, bold: isHeader })],
        spacing: { before: 35, after: 35, line: 220 },
        alignment: isHeader || index === 0 ? AlignmentType.CENTER : index === 3 ? AlignmentType.RIGHT : AlignmentType.LEFT,
      })],
    })),
  }));
  return [
    heading('PHỤ LỤC KẾ HOẠCH LỰA CHỌN NHÀ THẦU', 28, AlignmentType.CENTER),
    centered('Dự án: {{TenDuAn}}'),
    centered('Kèm theo văn bản số {{SoVanBan}}'),
    new Table({
      rows, layout: TableLayoutType.FIXED, columnWidths: packageColumns.map((column) => column[2]),
      width: { size: packageColumns.reduce((sum, column) => sum + column[2], 0), type: WidthType.DXA },
      margins: { left: 65, right: 65 },
    }),
    paragraph('Tổng giá trị các gói thầu: {{TongGiaTriCacGoiThau}} đồng (Bằng chữ: {{TongGiaTriCacGoiThauBangChu}}).', {
      spacing: { before: 100 },
    }),
  ];
}

function proposal() {
  return [
    officialHeader('{{DonViTrinh}}'),
    heading('TỜ TRÌNH', 32, AlignmentType.CENTER),
    heading('Về việc phê duyệt kế hoạch lựa chọn nhà thầu', 26, AlignmentType.CENTER),
    centered('Kính gửi: {{KinhGui}}'),
    paragraph('{{DonViTrinh}} kính trình phê duyệt kế hoạch lựa chọn nhà thầu dự án {{TenDuAn}}.'),
    heading('I. Mô tả tóm tắt dự án'),
    ...projectSummary(),
    heading('II. Căn cứ pháp lý'),
    paragraph('{{CanCu}}'),
    heading('III. Nội dung kế hoạch lựa chọn nhà thầu'),
    paragraph('Kế hoạch gồm {{SoLuongGoiThau}} gói thầu: {{TenCacGoiThau}}. Chi tiết tại phụ lục kèm theo.'),
    paragraph('- Chi phí {{TenGoiThau}}: {{GiaDuToanGoiThau}} đồng'),
    paragraph('Tổng giá trị các gói thầu: {{TongGiaTriCacGoiThau}} đồng.'),
    paragraph('{{GiaiTrinh}}'),
    paragraph('Kính đề nghị xem xét, phê duyệt.'),
    columns([paragraph('Nơi nhận: Như trên, lưu hồ sơ.')], [
      heading('ĐẠI DIỆN ĐƠN VỊ TRÌNH', 24, AlignmentType.CENTER),
      centered('(Ký, ghi rõ họ tên)', { spacing: { after: 470 } }),
      centered('{{ThuTruongDonVi}}'),
    ]),
  ];
}

function decision() {
  return [
    officialHeader('{{CoQuanPheDuyet}}'),
    heading('QUYẾT ĐỊNH', 32, AlignmentType.CENTER),
    heading('Về việc phê duyệt kế hoạch lựa chọn nhà thầu', 26, AlignmentType.CENTER),
    centered('Dự án {{TenDuAn}}'),
    paragraph('{{CanCu}}'),
    paragraph('Xét đề nghị của {{DonViTrinh}},'),
    heading('QUYẾT ĐỊNH:', 26, AlignmentType.CENTER),
    paragraph('Điều 1. Phê duyệt kế hoạch lựa chọn nhà thầu dự án {{TenDuAn}}, gồm {{SoLuongGoiThau}} gói thầu: {{TenCacGoiThau}}. Chi tiết tại phụ lục kèm theo.'),
    ...projectSummary(),
    paragraph('Điều 2. Chủ đầu tư và các đơn vị liên quan tổ chức thực hiện kế hoạch lựa chọn nhà thầu được phê duyệt.'),
    paragraph('Điều 3. Quyết định này có hiệu lực kể từ ngày ký. Chủ đầu tư và các đơn vị liên quan chịu trách nhiệm thi hành Quyết định này.'),
    columns([paragraph('Nơi nhận: Các đơn vị liên quan, lưu hồ sơ.')], [
      heading('NGƯỜI PHÊ DUYỆT', 24, AlignmentType.CENTER),
      centered('(Ký, ghi rõ họ tên, đóng dấu)', { spacing: { after: 470 } }),
      centered('{{NguoiPheDuyet}}'),
    ]),
  ];
}

async function save(folder: string, file: string, children: (Paragraph | Table)[], withAnnex = false) {
  const output = path.resolve(__dirname, '../templates', folder);
  await mkdir(output, { recursive: true });
  const document = new Document({
    creator: 'QLĐT',
    styles: { default: { document: { run: { font: 'Times New Roman', size: 25 } } } },
    sections: [
      { properties: { page: withAnnex ? portrait : coverPage }, children },
      ...(withAnnex ? [{ properties: { page: landscape }, children: annex() }] : []),
    ],
  });
  await writeFile(path.join(output, file), await Packer.toBuffer(document));
}

async function main() {
  await Promise.all([
    save('DuToan', '0.Mau phiếu trình ký phê duyệt dự toán.docx', cover('dự toán')),
    save('KHLCNT', '1. Mẫu phiếu trình ký phê duyệt KHGDCBDT.docx', cover('kế hoạch lựa chọn nhà thầu')),
    save('KHLCNT', '2. Tờ trình phê duyệt KHLCNT.docx', proposal(), true),
    save('KHLCNT', '3. Quyết định phê duyệt KHLCNT.docx', decision(), true),
  ]);
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
