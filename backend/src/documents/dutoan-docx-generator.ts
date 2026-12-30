import {
  getProcurementPackages,
  listDocxPlaceholders,
  renderDocxTemplate,
  resolveFileMauPath,
} from '../utils/docx-template-renderer';
import { markingFields } from '../utils/field-marks';
import { NotFoundException } from '@nestjs/common';

/**
 * Template registry for the Dự toán stage. Keep the filenames exact: the
 * user's supplied DOCX files.
 */
const TEMPLATES = {
  COVER_DUTOAN: '0.Mau phiếu trình ký phê duyệt dự toán.docx',
  TT_DUTOAN: 'Tờ trình phê duyệt dự toán.docx',
  QD_DUTOAN: 'Quyết định phê duyệt dự toán.docx',
} as const;

type BudgetDocumentType = Exclude<keyof typeof TEMPLATES, 'COVER_DUTOAN'>;

function paragraph(text: string, bold = false) {
  const formatting = bold ? '<w:rPr><w:b/></w:rPr>' : '';
  return `<w:p><w:r>${formatting}<w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
}

function packageSchedule() {
  const columns = [
    ['STT', '{{STT}}', 720],
    ['Tên gói thầu', '{{TenGoiThau}}', 2500],
    ['Giá dự toán (đồng)', '{{GiaDuToanGoiThau}}', 2000],
    ['Công việc / nội dung', '{{CongViec}}', 2050],
    ['Ghi chú', '{{GhiChu}}', 1430],
  ] as const;
  const border = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV']
    .map((edge) => `<w:${edge} w:val="single" w:sz="4" w:color="808080"/>`).join('');
  const grid = columns.map(([, , width]) => `<w:gridCol w:w="${width}"/>`).join('');
  const rows = [true, false].map((header) => `<w:tr>${header ? '<w:trPr><w:tblHeader/></w:trPr>' : ''}${columns
    .map(([label, field, width]) => `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/></w:tcPr>${paragraph(header ? label : field, header)}</w:tc>`)
    .join('')}</w:tr>`).join('');
  return paragraph('BẢNG TỔNG HỢP DỰ TOÁN CÁC GÓI THẦU', true)
    + `<w:tbl><w:tblPr><w:tblW w:w="8700" w:type="dxa"/><w:tblBorders>${border}</w:tblBorders></w:tblPr><w:tblGrid>${grid}</w:tblGrid>${rows}</w:tbl>`;
}

function prepareBudgetXml(xml: string, data: Record<string, any>, docType: BudgetDocumentType, hasPackages: boolean) {
  const hasPackageRows = Array.from(xml.matchAll(/<w:tr\b[^>]*>[\s\S]*?<\/w:tr>/g))
    .some(([row]) => row.includes('{{TenGoiThau}}'));
  const supplemental = [
    ['TenDuAn', 'Dự án'],
    ['MucTieuQuyMo', 'Mục tiêu, quy mô'],
    ['NamThucHien', 'Năm thực hiện'],
  ].filter(([key]) => (data[key] || markingFields()) && !xml.includes(`{{${key}}}`))
    .map(([key, label]) => paragraph(`${label}: {{${key}}}`));

  const paragraphs = /<w:p\b[^>]*>[\s\S]*?<\/w:p>/g;
  if (!xml.includes('{{CanCu}}')) {
    xml = xml.replace(paragraphs, (entry) => entry.includes('{{TenCacVanBanPhapLyLienQuan}}')
      ? paragraph('{{CanCu}}') : entry);
  }
  if (docType === 'TT_DUTOAN') {
    const introduction = ['CanCuMoDau', 'ThuyetMinh']
      .filter((key) => (data[key] || markingFields()) && !xml.includes(`{{${key}}}`))
      .map((key) => paragraph(`{{${key}}}`));
    if (introduction.length) {
      const firstSection = Array.from(xml.matchAll(paragraphs)).find(([entry]) =>
        Array.from(entry.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g), ([, text]) => text)
          .join('').includes('I. THÔNG TIN CHUNG'),
      );
      if (firstSection) {
        xml = xml.slice(0, firstSection.index!) + introduction.join('') + xml.slice(firstSection.index!);
      } else {
        supplemental.unshift(...introduction);
      }
    }
  }
  if (hasPackages && !hasPackageRows) {
    if (!xml.includes('{{TenCacGoiThau}}')) {
      xml = xml.replaceAll('{{TenGoiThau}}', '{{TenCacGoiThau}}');
    }
    supplemental.push(packageSchedule());
  }
  if (!supplemental.length) return xml;
  const section = xml.lastIndexOf('<w:sectPr');
  const insertion = section === -1 ? xml.lastIndexOf('</w:body>') : section;
  return xml.slice(0, insertion) + supplemental.join('') + xml.slice(insertion);
}

export function hasDuToanCoverTemplate(): boolean {
  try {
    resolveFileMauPath('DuToan', TEMPLATES.COVER_DUTOAN);
    return true;
  } catch (error) {
    if (error instanceof NotFoundException) return false;
    throw error;
  }
}

export async function generateDuToanCoverDocx(
  data: Record<string, any>,
): Promise<Buffer> {
  return renderDocxTemplate(
    resolveFileMauPath('DuToan', TEMPLATES.COVER_DUTOAN),
    data,
  );
}

export async function generateDuToanDocx(
  docType: BudgetDocumentType,
  data: Record<string, any>,
): Promise<Buffer> {
  const templatePath = resolveFileMauPath('DuToan', TEMPLATES[docType]);
  const attachment = data?.khaiToanAttachment ?? data?._khaiToanAttachment;
  const packageData = getProcurementPackages(data);
  // Bản xem khi gõ giữ chỗ cho mọi ô, kể cả ô còn trống.
  const hasPackages = markingFields() || packageData.some((item) => item.TenGoiThau && (
    item.GiaDuToanGoiThau !== undefined || item.CongViec || item.GhiChu
  ));
  const packages = packageData.map((item) => ({
    ...item,
    GiaDuToanGoiThau: item.GiaDuToanGoiThau ?? '',
    CongViec: item.CongViec ?? '',
    GhiChu: item.GhiChu ?? '',
  }));
  const renderData = {
    ...data,
    ...(hasPackages ? { packages } : {}),
    ...(data.SoVanBan ? { [docType === 'TT_DUTOAN' ? 'SoToTrinh' : 'SoQuyetDinh']: data.SoVanBan } : {}),
    ...(attachment?.objectPath ? { FileKhaiToanDinhKem: '__KHAI_TOAN_SLOT__' } : {}),
  };
  return renderDocxTemplate(templatePath, renderData, {
    prepareDocumentXml: (xml, normalized) => prepareBudgetXml(xml, normalized, docType, hasPackages),
    repeatTableRows: true,
    legalBasisStandaloneOnly: docType === 'TT_DUTOAN',
    repeatParagraphs: docType === 'TT_DUTOAN'
      ? [{ contains: '- Chi phí {{TenGoiThau}}' }]
      : [],
  });
}

export async function getDuToanTemplateFields(
  docType: BudgetDocumentType,
): Promise<string[]> {
  return listDocxPlaceholders(
    resolveFileMauPath('DuToan', TEMPLATES[docType]),
  );
}
