import { Injectable } from '@nestjs/common';
import { Document, DocStatus, DocType, ProcurementType, WfArtifact, WfCase } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { getProcurementPackages } from '../../utils/docx-template-renderer';
import { Manifest } from '../core/types';
import { conflict, invalid, json, lock, Tx } from './common';

export interface SourceSnapshot { id: string; kind: 'CASE' | 'LEGACY'; type: string; title: string; projectId: string | null; row?: any; cycle?: number; [key: string]: any }

const record = (value: unknown): Record<string, any> => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, any>) : {});
const first = (...values: unknown[]) => values.find((value) => value !== undefined && value !== null && String(value).trim() !== '') ?? null;
/** Số tiền cũ có thể là số hoặc chuỗi có dấu chấm. Không đọc được thì để trống, không đoán. */
const money = (value: unknown): number | null => {
  const digits = String(value ?? '').replace(/[.,\s](?=\d{3}(\D|$))/g, '').replace(/\s*(đồng|đ|vnd)\s*$/i, '');
  const parsed = /^\d+$/.test(digits) ? Number(digits) : null;
  return parsed !== null && Number.isSafeInteger(parsed) ? parsed : null;
};
const isoDate = (value: unknown): string | null => {
  const text = String(value ?? '');
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const local = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
  return local ? `${local[3]}-${local[2].padStart(2, '0')}-${local[1].padStart(2, '0')}` : null;
};
const METHOD_LABELS: Record<string, string> = { CHI_DINH_THAU: 'Chỉ định thầu', CHAO_HANG_CANH_TRANH: 'Chào hàng cạnh tranh', DAU_THAU_RONG_RAI: 'Đấu thầu rộng rãi' };
const methodCode = (value: unknown): string | null => {
  const text = String(value ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/đ/gi, 'd').toLowerCase().replace(/_/g, ' ');
  return text.includes('chi dinh') ? 'CHI_DINH_THAU' : text.includes('chao hang') ? 'CHAO_HANG_CANH_TRANH' : text.includes('dau thau rong') ? 'DAU_THAU_RONG_RAI' : null;
};

@Injectable()
export class WorkflowLegacyBridge {
  constructor(private readonly prisma: PrismaService) {}

  private readonly documentTypes: Record<string, DocType> = { LEGACY_QD_DUTOAN: DocType.QD_DUTOAN, LEGACY_QD_KHLCNT: DocType.QD_KHLCNT };

  fromDocument(document: Pick<Document, 'id' | 'type' | 'projectId' | 'data'>, type: string): SourceSnapshot {
    const data = record(document.data);
    const packages = getProcurementPackages(data).map((item: any) => ({
      id: String(item.id), ten: first(item.TenGoiThau, item.tenGoiThau), giaDuToan: money(first(item.GiaDuToanGoiThau, item.giaGoiThau, item.GiaGoiThau)),
      congViec: first(item.CongViec), ghiChu: first(item.GhiChu), nguonVon: first(item.NguonVon, data.NguonVon), hinhThuc: methodCode(first(item.HinhThucLuaChonNhaThau, item.hinhThucLuaChonNhaThau, item.hinhThucLuaChon)),
      phuongThuc: first(item.PhuongThucLuaChonNhaThau), thoiGianToChuc: first(item.ThoiGianToChucLuaChonNhaThau), batDauToChuc: first(item.ThoiGianBatDauToChucLuaChonNhaThau),
      loaiHopDong: first(item.LoaiHopDong), thoiGianThucHien: first(item.ThoiGianThucHienGoiThau), tuyChonMuaThem: first(item.TuyChonMuaThem),
    }));
    const number = first(data.SoQuyetDinh, data.SoVanBan, data.soQuyetDinh);
    return {
      id: document.id, kind: 'LEGACY', type, projectId: document.projectId, title: `Quyết định ${number || 'chưa ghi số'}`, packages,
      soQuyetDinh: number, ngayQuyetDinh: isoDate(first(data.NgayBanHanh, data.ngayLap)), soToTrinh: first(data.SoToTrinh), nguonVon: first(data.NguonVon), namThucHien: first(data.NamThucHien),
      thuyetMinh: first(data.ThuyetMinh), mucTieu: first(data.MucTieuQuyMo),
      tongGia: packages.every((item) => item.giaDuToan !== null) ? packages.reduce((total, item) => total + item.giaDuToan!, 0) : null,
    };
  }

  fromCase(item: WfCase & { release: { manifest: any } }): SourceSnapshot {
    const manifest = item.release.manifest as Manifest;
    const data = record(item.data);
    return {
      ...Object.fromEntries(Object.entries(manifest.exports).map(([key, field]) => [key, data[field] ?? null])),
      id: item.id, kind: 'CASE', type: item.caseType, title: item.title, projectId: item.projectId,
    };
  }

  private fromSelection(selection: any): SourceSnapshot {
    const step = selection.steps.find((item: any) => item.stepKey === 'hop_dong');
    const data = { ...record(selection.data), ...record(step?.data) };
    return {
      id: selection.id, kind: 'LEGACY', type: 'LEGACY_CONTRACT', projectId: selection.projectId, title: `Hợp đồng ${selection.soHopDong || ''} · ${selection.tenGoiThau}`, tenGoi: selection.tenGoiThau, loaiGoi: selection.contractPackageType,
      soHopDong: selection.soHopDong, ngayKyHopDong: selection.ngayKyHopDong?.toISOString().slice(0, 10) ?? isoDate(first(data.ThoiGianKyHD, data.ThoiGianKyHopDong)), daKyHopDong: step?.status === 'COMPLETED',
      tenNhaThau: first(data.TenNhaThau, data.NhaThau), mstNhaThau: first(data.MaSoThueNhaThau, data.MSTNhaThau), diaChiNhaThau: first(data.DiaChiNhaThau), daiDienNhaThau: first(data.DaiDienNhaThau), chucVuNhaThau: first(data.ChucVuDaiDienNhaThau),
      dienThoaiNhaThau: first(data.SoDienThoaiNhaThau, data.DienThoaiNhaThau), taiKhoanNhaThau: first(data.ThongTinTaiKhoanNhaThau, data.TaiKhoanNhaThau), giaHopDong: money(first(data.GiaTriHopDongBangSo, data.GiaHDBangSo, data.TongGiaTriHopDongBangSo)),
    };
  }

  /** Danh sách nguồn đã duyệt. Bản cũ do hồ sơ mới sinh ra chỉ hiện một lần, dưới hồ sơ mới. */
  async list(types: string[], projectId: string): Promise<SourceSnapshot[]> {
    const output: SourceSnapshot[] = [];
    const dynamic = types.filter((type) => !type.startsWith('LEGACY_'));
    if (dynamic.length) {
      const cases = await this.prisma.wfCase.findMany({ where: { projectId, caseType: { in: dynamic }, status: 'COMPLETED', outcome: 'SUCCESS' }, include: { release: true }, orderBy: { finishedAt: 'desc' } });
      const replaced = new Set(cases.map((item) => item.adjustsId).filter(Boolean));
      output.push(...cases.filter((item) => !replaced.has(item.id)).map((item) => this.fromCase(item)));
    }
    const documentTypes = types.filter((type) => this.documentTypes[type]);
    if (documentTypes.length) {
      const documents = await this.prisma.document.findMany({ where: { projectId, status: DocStatus.APPROVED, type: { in: documentTypes.map((type) => this.documentTypes[type]) } }, orderBy: { createdAt: 'desc' } });
      const linked = new Set((await this.prisma.wfLegacyLink.findMany({ where: { legacyType: 'DOCUMENT', legacyId: { in: documents.map((item) => item.id) } } })).map((item) => item.legacyId));
      output.push(...documents.filter((item) => !linked.has(item.id)).map((item) => this.fromDocument(item, `LEGACY_${item.type}`)));
    }
    if (types.includes('LEGACY_CONTRACT')) {
      const selections = await this.prisma.contractorSelection.findMany({ where: { projectId, contractPackageType: { not: null }, soHopDong: { not: null } }, include: { steps: true } });
      output.push(...selections.map((item) => this.fromSelection(item)).filter((item) => item.daKyHopDong));
    }
    return output;
  }

  async load(types: string[], type: string, id: string, projectId: string | null): Promise<SourceSnapshot> {
    if (!types.includes(type)) throw invalid('SOURCE_TYPE_INVALID', 'Loại hồ sơ nguồn không phù hợp với quy trình này');
    let source: SourceSnapshot | null = null;
    if (this.documentTypes[type]) {
      const document = await this.prisma.document.findUnique({ where: { id } });
      if (document?.type === this.documentTypes[type]) {
        if (document.status !== DocStatus.APPROVED) throw invalid('SOURCE_NOT_APPROVED', 'Quyết định nguồn chưa được phê duyệt');
        if (await this.linkedArtifact(id)) throw invalid('SOURCE_LINKED', 'Quyết định này thuộc hồ sơ quy trình động. Chọn hồ sơ đó làm nguồn');
        source = this.fromDocument(document, type);
      }
    } else if (type === 'LEGACY_CONTRACT') {
      const selection = await this.prisma.contractorSelection.findUnique({ where: { id }, include: { steps: true } });
      source = selection ? this.fromSelection(selection) : null;
      if (source && !source.daKyHopDong) throw invalid('SOURCE_NOT_APPROVED', 'Hợp đồng nguồn chưa hoàn thành');
    } else {
      const item = await this.prisma.wfCase.findUnique({ where: { id }, include: { release: true, adjusted: { where: { status: 'COMPLETED', outcome: 'SUCCESS' }, select: { id: true } } } });
      if (item?.caseType === type) {
        if (item.status !== 'COMPLETED' || item.outcome !== 'SUCCESS') throw invalid('SOURCE_NOT_APPROVED', 'Hồ sơ nguồn chưa được phê duyệt');
        if (item.adjusted.length) throw invalid('SOURCE_ADJUSTED', 'Hồ sơ nguồn đã có bản điều chỉnh. Chọn bản điều chỉnh mới nhất');
        source = this.fromCase(item);
      }
    }
    if (!source || (projectId && source.projectId !== projectId)) throw invalid('SOURCE_NOT_FOUND', 'Không tìm thấy hồ sơ nguồn trong dự án đã chọn');
    return source;
  }

  /** Khóa chung cho hai hệ khi mở lựa chọn nhà thầu hoặc thanh toán, để chỉ một bên thắng. */
  static packageLock = (documentOrCaseId: string, rowId: string) => `wf-package:${documentOrCaseId}:${rowId}`;

  /** Từ chối khi phân hệ cũ đã mở quy trình cho đúng gói hoặc hợp đồng này. */
  async assertNoLegacy(tx: Tx, caseType: string, source: SourceSnapshot, rowId: string | null): Promise<void> {
    if (caseType.startsWith('LCNT')) {
      const link = source.kind === 'CASE' ? await this.linkedDecision(tx, source.id, DocType.QD_KHLCNT) : null;
      const documentId = source.kind === 'LEGACY' ? source.id : link;
      if (!documentId || !rowId) return;
      await lock(tx, WorkflowLegacyBridge.packageLock(documentId, rowId));
      const index = (source.packages || []).findIndex((item: any) => item.id === rowId);
      const existing = await tx.contractorSelection.count({ where: { qdKhlcntId: documentId, OR: [{ packageId: rowId }, { goiThauIndex: index }] } });
      if (existing) throw conflict('LEGACY_EXISTS', 'Gói này đang được xử lý ở phân hệ lựa chọn nhà thầu hiện hành');
    }
    if (caseType.startsWith('PAYMENT') && source.type === 'LEGACY_CONTRACT') {
      await lock(tx, WorkflowLegacyBridge.packageLock(source.id, 'payment'));
      if (await tx.payment.count({ where: { contractorSelectionId: source.id } })) throw conflict('LEGACY_EXISTS', 'Hợp đồng này đang được thanh toán ở phân hệ hiện hành');
    }
  }

  private async linkedDecision(tx: Tx, caseId: string, type: DocType): Promise<string | null> {
    const links = await tx.wfLegacyLink.findMany({ where: { caseId, legacyType: 'DOCUMENT' }, select: { legacyId: true } });
    return (await tx.document.findFirst({ where: { id: { in: links.map((item) => item.legacyId) }, type }, select: { id: true } }))?.id ?? null;
  }

  /** Chiều ngược lại: phân hệ cũ gọi trước khi mở quy trình cho gói hoặc hợp đồng. */
  async assertNoDynamic(tx: Tx, group: 'LCNT' | 'PAYMENT', legacyId: string, rowId: string): Promise<void> {
    await lock(tx, WorkflowLegacyBridge.packageLock(legacyId, rowId));
    const link = await tx.wfLegacyLink.findUnique({ where: { legacyType_legacyId: { legacyType: 'DOCUMENT', legacyId } } });
    const existing = await tx.wfCase.count({
      where: { caseType: { startsWith: group }, openKey: { not: null }, sourceId: { in: [legacyId, ...(link ? [link.caseId] : [])] }, ...(group === 'LCNT' ? { sourceRow: rowId } : {}) },
    });
    if (existing) throw conflict('DYNAMIC_EXISTS', 'Đã có hồ sơ quy trình động cho gói hoặc hợp đồng này');
  }

  async completedBook(projectId: string, client: Tx = this.prisma): Promise<boolean> {
    return (await client.wfCase.count({ where: { projectId, caseType: 'BOOK', status: 'COMPLETED', outcome: 'SUCCESS' } })) > 0;
  }

  async requireBookSource(tx: Tx, projectId: string): Promise<void> {
    const legacy = await tx.datSachProject.count({ where: { projectId, status: 'COMPLETED' } });
    if (!legacy && !(await this.completedBook(projectId, tx))) throw invalid('BOOK_REQUIRED', 'Phải hoàn thành bước "Đặt sách" trước khi lập dự toán');
  }

  /**
   * Tệp đã chốt của văn bản do hồ sơ quy trình động tạo ra. Trả null với văn bản
   * cũ. Không bao giờ dựng lại văn bản đã duyệt bằng mẫu hiện tại.
   */
  async storedFile(documentId: string, part: 'DOCUMENT' | 'COVER'): Promise<{ objectPath: string; sha256: string; fileName: string } | null> {
    const link = await this.linkedArtifact(documentId);
    if (!link) return null;
    if (part === 'DOCUMENT') {
      const artifact = link.artifactId ? await this.prisma.wfArtifact.findUnique({ where: { id: link.artifactId } }) : null;
      if (!artifact) throw invalid('ARTIFACT_MISSING', 'Hồ sơ quy trình động không tạo tệp cho văn bản này');
      return artifact;
    }
    const item = await this.prisma.wfCase.findUniqueOrThrow({ where: { id: link.caseId }, include: { release: true, artifacts: { where: { supersededAt: null, kind: 'RENDERED' } } } });
    const cover = item.artifacts.find((artifact) => (item.release.manifest as unknown as Manifest).documents[artifact.code]?.kind === 'COVER');
    if (!cover) throw invalid('ARTIFACT_MISSING', 'Hồ sơ quy trình động không có phiếu trình ký');
    return cover;
  }

  async assertEditable(documentId: string): Promise<void> {
    if (await this.linkedArtifact(documentId)) throw conflict('WORKFLOW_DOCUMENT_LOCKED', 'Văn bản đã duyệt trong hồ sơ quy trình động. Tạo hồ sơ điều chỉnh nếu cần thay đổi');
  }

  linkedArtifact(documentId: string, client: Tx = this.prisma) {
    return client.wfLegacyLink.findUnique({ where: { legacyType_legacyId: { legacyType: 'DOCUMENT', legacyId: documentId } } });
  }

  /** Ghi quyết định đã duyệt sang bảng văn bản để kho, KHLCNT và LCNT hiện hành nhận nguồn. */
  async publish(tx: Tx, handler: string, input: { item: WfCase; manifest: Manifest; artifacts: WfArtifact[]; approverId: string; finishedAt: Date }): Promise<void> {
    const { item, manifest, artifacts, approverId } = input;
    if (!item.projectId) return;
    const exported = this.fromCase({ ...item, release: { manifest } });
    const project = await tx.project.findUniqueOrThrow({ where: { id: item.projectId } });
    const estimate = handler === 'ESTIMATE_APPROVED';
    const packages = (exported.packages || []).map((row: any) => ({
      id: row.id, packageId: row.id, tenGoiThau: row.ten, TenGoiThau: row.ten, giaGoiThau: row.giaDuToan, GiaDuToanGoiThau: row.giaDuToan, CongViec: row.congViec ?? '', GhiChu: row.ghiChu ?? '',
      ...(estimate ? {} : {
        NguonVon: row.nguonVon ?? '', hinhThucLuaChonNhaThau: METHOD_LABELS[row.hinhThuc] ?? row.hinhThuc, HinhThucLuaChonNhaThau: METHOD_LABELS[row.hinhThuc] ?? row.hinhThuc, PhuongThucLuaChonNhaThau: row.phuongThuc ?? '',
        ThoiGianToChucLuaChonNhaThau: row.thoiGianToChuc ?? '', ThoiGianBatDauToChucLuaChonNhaThau: row.batDauToChuc ?? '', LoaiHopDong: row.loaiHopDong ?? '', ThoiGianThucHienGoiThau: row.thoiGianThucHien ?? '', TuyChonMuaThem: row.tuyChonMuaThem ?? '',
      }),
    }));
    const base = {
      TenDuAn: project.tenDuAn, tenDuAn: project.tenDuAn, packages, goiThau: packages, CanCu: exported.canCu ?? [], NguonVon: exported.nguonVon ?? '', NamThucHien: exported.namThucHien ?? '', ThuyetMinh: exported.thuyetMinh ?? '', MucTieuQuyMo: exported.mucTieu ?? '',
      SoToTrinh: exported.soToTrinh ?? '', TongGiaDuToanGoiThau: exported.tongGia, workflowCaseId: item.id,
    };
    let parentId: string | null = null;
    if (!estimate) {
      const source = record(record(item.source).source);
      parentId = source.kind === 'LEGACY' ? source.id : await this.linkedDecision(tx, source.id, DocType.QD_DUTOAN);
    }
    const create = async (type: DocType, extra: Record<string, unknown>, artifact: WfArtifact | undefined, sourceDocumentId: string | null) => {
      const document = await tx.document.create({
        data: { id: randomUUID(), type, status: DocStatus.APPROVED, projectId: item.projectId, procurementType: project.procurementType as ProcurementType, parentId, sourceDocumentId, createdBy: item.createdBy, data: json({ ...base, ...extra }) },
      });
      await tx.review.create({ data: { documentId: document.id, userId: approverId, action: 'APPROVE', comment: 'Phê duyệt trong hồ sơ quy trình động' } });
      await tx.wfLegacyLink.create({ data: { caseId: item.id, legacyType: 'DOCUMENT', legacyId: document.id, artifactId: artifact?.id } });
      return document.id;
    };
    const pick = (kind: string) => artifacts.find((artifact) => artifact.kind === 'RENDERED' && manifest.documents[artifact.code]?.kind === kind);
    const proposal = pick('PROPOSAL');
    const proposalId = proposal
      ? await create(estimate ? DocType.TT_DUTOAN : DocType.TT_KHLCNT, { SoVanBan: exported.soToTrinh ?? '', NgayBanHanh: exported.ngayToTrinh ?? '' }, proposal, null) : null;
    await create(estimate ? DocType.QD_DUTOAN : DocType.QD_KHLCNT, { SoVanBan: exported.soQuyetDinh, SoQuyetDinh: exported.soQuyetDinh, NgayBanHanh: exported.ngayQuyetDinh }, pick('DECISION'), proposalId);
  }
}
