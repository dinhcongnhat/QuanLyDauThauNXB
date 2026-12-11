import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as JSZip from 'jszip';
import { listDocxPlaceholders, renderDocxTemplate, prepareWorkflowTemplateData } from '../src/utils/docx-template-renderer';
import { getContractorSelectionTemplateInfo } from '../src/contractor-selection/lcnt-docx-generator';
import { getPaymentSteps, getPaymentTemplateFields, getPaymentTemplateInfo, isPaymentAttachmentOnlyStep } from '../src/payment/payment-docx-generator';
import { generateDuToanCoverDocx, generateDuToanDocx, hasDuToanCoverTemplate } from '../src/documents/dutoan-docx-generator';
import { generateKhlcntCoverDocx, generateKhlcntDocx, hasKhlcntCoverTemplate } from '../src/documents/khlcnt-docx-generator';
import { ContractPackageType, ProcurementMethod } from '@prisma/client';

async function main() {
  const edited = prepareWorkflowTemplateData({ SoHopDong: 'NEW_HD', MaSoHD: 'OLD_HD',
    NgayBanHanh: '2026-11-17', Ngay: '1', Thang: '1', Nam: '2025',
    canCu: ['New citation'], TenCacVanBanPhapLyLienQuan: 'Old citation' });
  assert.equal(edited.MaSoHD, 'NEW_HD');
  assert.deepEqual([edited.Ngay, edited.Thang, edited.Nam], ['17', '11', '2026']);
  assert.ok(edited.TenCacVanBanPhapLyLienQuan.includes('New citation'));
  const priorBudget = prepareWorkflowTemplateData({
    packages: [{ tenGoiThau: 'Gói trước khi sửa', giaDuToanGoiThau: '5.000.000' }],
  });
  const updatedBudget = prepareWorkflowTemplateData({
    ...priorBudget,
    packages: [{ tenGoiThau: 'Gói sau khi sửa', giaDuToanGoiThau: '6.000.000' }],
  });
  assert.equal(updatedBudget.TongGiaTriCacGoiThau, '6.000.000');
  assert.equal(updatedBudget.DuToanBangSo, '6.000.000');
  assert.equal(updatedBudget.DuToanBangChu, 'Sáu triệu đồng');
  const base = process.env.FILEMAU_PATH || '/app/FileMau';
  const files: string[] = [];
  function walk(folder: string) {
    for (const item of fs.readdirSync(folder, { withFileTypes: true })) {
      const file = path.join(folder, item.name);
      if (item.isDirectory()) walk(file);
      else if (file.endsWith('.docx')) files.push(file);
    }
  }
  walk(base);
  assert.ok(files.length >= 43, `Expected supplied FileMau inventory, got ${files.length}`);
  for (const file of files) {
    const fields = await listDocxPlaceholders(file);
    assert.ok(fields.every((field) => !/[{}]/.test(field)), `${file}: malformed placeholder key`);
    const values = Object.fromEntries(fields.map((field) => [field, `TEST_DEVICE_${field}`]));
    const buffer = await renderDocxTemplate(file, values);
    const zip = await JSZip.loadAsync(buffer);
    for (const entry of Object.values(zip.files)) {
      if (!entry.name.startsWith('word/') || !entry.name.endsWith('.xml')) continue;
      const xml = await entry.async('text');
      assert.ok(!/\{\{[^}]*\}\}/.test(xml), `${file}: unresolved placeholders`);
      assert.ok(!xml.includes('[object Object]'), `${file}: object leak`);
    }
    console.log(`PASS render ${path.relative(base, file)} (${fields.length} fields)`);
  }
  for (const method of Object.values(ProcurementMethod)) {
    const keys = method === 'CHI_DINH_THAU'
      ? ['thu_moi_hoan_thien', 'bien_ban_hoan_thien', 'to_trinh_kqlcnt', 'quyet_dinh_kqlcnt', 'hop_dong']
      : ['to_trinh_hsmt', 'quyet_dinh_hsmt', 'to_trinh_kqlcnt', 'quyet_dinh_lcnt', 'hop_dong'];
    for (const key of keys) assert.ok(fs.existsSync(getContractorSelectionTemplateInfo(method, key).templatePath));
  }
  for (const type of Object.values(ContractPackageType)) {
    for (const step of getPaymentSteps(type)) {
      if (isPaymentAttachmentOnlyStep(step.stepKey)) {
        const metadata = await getPaymentTemplateFields(type, step.stepKey);
        assert.equal(metadata.attachmentOnly, true);
        assert.equal(metadata.templateName, null);
      } else assert.ok(fs.existsSync(getPaymentTemplateInfo(type, step.stepKey).templatePath));
    }
  }
  assert.ok(hasDuToanCoverTemplate(), 'Dự toán must have a signature-sheet template');
  assert.ok(hasKhlcntCoverTemplate(), 'KHLCNT must have a signature-sheet template');

  const budgetAndPlan = {
    TenDuAn: 'Dự án thiết bị kiểm thử', SoVanBan: 'TEST_DEVICE_01',
    NgayBanHanh: '17/11/2026', NgayKy: '2026-11-16',
    NguoiSoanVanBan: 'Nguyễn Văn Soạn', ThuTruongDonVi: 'Trần Văn Trưởng',
    ChuDauTu: 'Đơn vị chủ đầu tư kiểm thử',
    TongMucDauTu: '5.000.000', NguonVon: 'Nguồn vốn dự án',
    NamThucHien: '2027', DiaDiemDauTu: 'Hà Nội và Hải Phòng',
    canCu: [{ citationSnapshot: 'Quyết định dự toán kiểm thử' }, 'Kế hoạch mua sắm kiểm thử'],
    packages: [
      { tenGoiThau: 'Máy quét', giaGoiThau: 1000000, nguonVon: 'Nguồn vốn riêng' },
      {
        tenGoiThau: 'Máy chủ', giaDuToanGoiThau: '2.000.000', congViec: 'Lắp đặt thiết bị',
        hinhThucLuaChonNhaThau: 'Đấu thầu rộng rãi', phuongThucLuaChonNhaThau: 'Một giai đoạn',
        thoiGianToChucLuaChonNhaThau: '20 ngày', thoiGianBatDauToChucLuaChonNhaThau: 'Tháng 12',
        loaiHopDong: 'Trọn gói', thoiGianThucHienGoiThau: '60 ngày', tuyChonMuaThem: 'Hai máy',
        ghiChu: 'Giao theo tiến độ',
      },
    ],
  };

  async function renderedXml(buffer: Promise<Buffer>) {
    const zip = await JSZip.loadAsync(await buffer);
    const xml = await zip.file('word/document.xml')!.async('text');
    assert.ok(!/\{\{[^}]+\}\}|undefined|\[object Object\]/.test(xml));
    return xml;
  }

  for (const render of [generateDuToanCoverDocx, generateKhlcntCoverDocx]) {
    const xml = await renderedXml(render(budgetAndPlan));
    for (const value of ['Dự án thiết bị kiểm thử', 'Máy quét, Máy chủ',
      'Nguyễn Văn Soạn', 'Trần Văn Trưởng', 'Ngày 16 tháng 11 năm 2026']) {
      assert.ok(xml.includes(value), `Signature sheet is missing ${value}`);
    }
  }

  for (const type of ['TT_DUTOAN', 'QD_DUTOAN'] as const) {
    const xml = await renderedXml(generateDuToanDocx(type, {
      ...budgetAndPlan,
      CanCuMoDau: 'Kế hoạch chuẩn bị mua sắm kiểm thử',
      ThuyetMinh: 'Đề nghị phê duyệt chi phí kiểm thử',
      MucTieuQuyMo: 'Nâng cấp năng lực số hóa',
    }));
    for (const value of ['Dự án thiết bị kiểm thử', 'Nâng cấp năng lực số hóa', '2027']) {
      assert.ok(xml.includes(value), `${type} is missing ${value}`);
    }
    if (type === 'TT_DUTOAN') {
      assert.ok(xml.includes('Kế hoạch chuẩn bị mua sắm kiểm thử'));
      assert.ok(xml.includes('Đề nghị phê duyệt chi phí kiểm thử'));
    }
    const rows = Array.from(xml.matchAll(/<w:tr\b[^>]*>[\s\S]*?<\/w:tr>/g), ([row]) => row);
    assert.ok(rows.some((row) => row.includes('Máy quét') && row.includes('1.000.000')), `${type} first package missing`);
    assert.ok(rows.some((row) => ['Máy chủ', '2.000.000', 'Lắp đặt thiết bị', 'Giao theo tiến độ']
      .every((value) => row.includes(value))), `${type} second package details missing`);
    assert.ok(xml.includes('Căn cứ Quyết định dự toán kiểm thử;'));
    assert.ok(xml.includes('Căn cứ Kế hoạch mua sắm kiểm thử;'));
  }

  for (const type of ['TT_KHLCNT', 'QD_KHLCNT'] as const) {
    const xml = await renderedXml(generateKhlcntDocx(type, budgetAndPlan));
    for (const value of ['TEST_DEVICE_01', 'Ngày 17 tháng 11 năm 2026', 'Dự án thiết bị kiểm thử',
      '5.000.000', 'Năm triệu đồng', '2027', 'Hà Nội và Hải Phòng', 'Căn cứ Quyết định dự toán kiểm thử;',
      'Căn cứ Kế hoạch mua sắm kiểm thử;', '3.000.000']) {
      assert.ok(xml.includes(value), `${type} is missing ${value}`);
    }
    const rows = Array.from(xml.matchAll(/<w:tr\b[^>]*>[\s\S]*?<\/w:tr>/g), ([row]) => row);
    const scanner = rows.find((row) => row.includes('Máy quét'));
    assert.ok(scanner?.includes('1.000.000') && scanner.includes('Nguồn vốn riêng'));
    const server = rows.find((row) => row.includes('Máy chủ'));
    assert.ok(server);
    for (const value of ['2.000.000', 'Nguồn vốn dự án', 'Lắp đặt thiết bị', 'Đấu thầu rộng rãi',
      'Một giai đoạn', '20 ngày', 'Tháng 12', 'Trọn gói', '60 ngày', 'Hai máy', 'Giao theo tiến độ']) {
      assert.ok(server.includes(value), `${type} package row is missing ${value}`);
    }
    console.log(`PASS ${type} document fields and multi-package rows`);
  }
  console.log(`PASS ${files.length} originals, 15 LCNT mappings, 20 payment mappings, 1 attachment-only step, 4 supplementary templates`);
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
