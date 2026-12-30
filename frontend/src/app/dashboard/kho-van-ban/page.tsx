'use client';

import { RowActions } from '@/components/RowActions';

import { AttachmentPreview } from '@/components/AttachmentPreview';

import { displayDate } from '@/lib/display-date';

import Link from 'next/link';
import {
  BookOpen,
  ChevronRight,
  ClipboardList,
  FileCheck2,
  FileText,
  FolderKanban,
  Gavel,
  Loader2,
  Search,
  WalletCards,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Empty, Loading } from '@/components/workflow/ui';
import { procurementLabel } from '@/lib/procurement';
import { api } from '@/lib/api';
import { fetchBlob, saveFile } from '@/lib/workflow-api';
import {
  OnlyOfficePreview,
  type PreviewType,
} from '@/components/OnlyOfficePreview';

type WarehouseTag =
  | 'DUOI_100TR'
  | 'DAT_SACH'
  | 'DU_TOAN'
  | 'KHLCNT'
  | 'LCNT'
  | 'THANH_TOAN';

type WarehouseSourceType =
  | 'DOCUMENT'
  | 'DOCUMENT_COVER'
  | 'DAT_SACH_GDN'
  | 'DAT_SACH_PCDI'
  | 'DAT_SACH_QD'
  | 'LCNT_STEP'
  | 'PAYMENT_STEP'
  | 'ATTACHMENT'
  | 'WORKFLOW_FILE';

interface WarehouseItem {
  id: string;
  sourceType: WarehouseSourceType;
  sourceId: string;
  tag: WarehouseTag;
  title: string;
  documentNumber: string;
  projectId: string | null;
  projectName: string;
  packageName: string;
  status: string;
  updatedAt: string;
  openHref: string;
  objectPath?: string;
  fileName?: string;
}

interface WarehouseResponse {
  items: WarehouseItem[];
  stats: Record<WarehouseTag, number>;
  projects: Array<{
    id: string;
    tenDuAn: string;
    procurementType: string;
    files: number;
    pending: number;
    updatedAt: string;
  }>;
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

/** Thứ tự làm việc của một dự án, cũng là thứ tự xếp hồ sơ. */
const STAGES: Array<{ key: WarehouseTag; label: string; icon: typeof FileText }> = [
  { key: 'DUOI_100TR', label: 'Hồ sơ gói thầu', icon: FileCheck2 },
  { key: 'DAT_SACH', label: 'Đặt sách', icon: BookOpen },
  { key: 'DU_TOAN', label: 'Dự toán', icon: FileCheck2 },
  { key: 'KHLCNT', label: 'Kế hoạch lựa chọn nhà thầu', icon: ClipboardList },
  { key: 'LCNT', label: 'Lựa chọn nhà thầu', icon: Gavel },
  { key: 'THANH_TOAN', label: 'Thanh toán', icon: WalletCards },
];

const STATUS_LABELS: Record<string, string> = {
  DRAFT: 'Bản nháp',
  NOT_STARTED: 'Chưa bắt đầu',
  IN_PROGRESS: 'Đang thực hiện',
  PENDING_APPROVAL: 'Chờ phê duyệt',
  PENDING_REVIEW: 'Chờ rà soát',
  PENDING_HEAD: 'Chờ phê duyệt',
  PENDING_DIRECTOR: 'Chờ phê duyệt',
  APPROVED: 'Đã phê duyệt',
  COMPLETED: 'Hoàn thành',
  REJECTED: 'Bị từ chối',
  REWORK: 'Cần chỉnh sửa',
};

function statusClass(status: string) {
  if (status === 'APPROVED' || status === 'COMPLETED') return 'status-approved';
  if (status.startsWith('PENDING')) return 'status-pending';
  if (status === 'REJECTED' || status === 'REWORK') return 'status-rejected';
  return status === 'IN_PROGRESS' ? 'status-processing' : 'status-neutral';
}

function formatDate(value: string) {
  return displayDate(value);
}

function onlyOfficeType(item: WarehouseItem): PreviewType | null {
  if (item.sourceType === 'DAT_SACH_GDN') return 'gdn';
  if (item.sourceType === 'DAT_SACH_PCDI') return 'pcdi';
  if (item.sourceType === 'DAT_SACH_QD') return 'qd';
  return null;
}

async function ensureResponse(response: Response, fallback: string) {
  if (response.ok) return response;
  const error = await response
    .json()
    .catch(() => ({ message: fallback }));
  throw new Error(error.message || fallback);
}

function WarehousePdfPreview({
  item,
  onClose,
}: {
  item: WarehouseItem;
  onClose: () => void;
}) {
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    let objectUrl = '';
    const load = async () => {
      try {
        let response: Response;
        if (item.sourceType === 'DOCUMENT') {
          response = await api.downloadDocumentPdf(item.sourceId);
        } else if (item.sourceType === 'DOCUMENT_COVER') {
          response = await api.previewDocumentCoverPdf(item.sourceId);
        } else if (item.sourceType === 'WORKFLOW_FILE') {
          const blob = await fetchBlob(`/v2/artifacts/${item.sourceId}/download?format=pdf`);
          if (!/pdf/.test(blob.type)) throw new Error('Loại tệp này không xem trước được. Hãy tải xuống');
          response = new Response(blob);
        } else if (item.sourceType === 'LCNT_STEP') {
          response = await api.downloadLCNTStepPdf(item.sourceId);
        } else {
          response = await api.downloadPaymentStepPdf(item.sourceId);
        }
        await ensureResponse(response, 'Không thể tạo bản xem trước');
        objectUrl = URL.createObjectURL(await response.blob());
        if (!cancelled) setUrl(objectUrl);
      } catch (reason) {
        if (!cancelled) {
          setError(
            reason instanceof Error
              ? reason.message
              : 'Không thể tạo bản xem trước',
          );
        }
      }
    };
    load();
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [item]);

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/65 p-4">
      <div className="flex h-[92vh] w-[96vw] max-w-[1500px] flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <div className="min-w-0">
            <p className="truncate font-semibold text-slate-900">{item.title}</p>
            <p className="mt-0.5 truncate text-sm text-slate-500">
              {item.projectName}
              {item.packageName ? ` · ${item.packageName}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"
            aria-label="Đóng"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="relative flex-1 bg-slate-200">
          {!url && !error && (
            <div className="absolute inset-0 flex items-center justify-center gap-2 text-sm font-medium text-slate-600">
              <Loader2 className="h-5 w-5 animate-spin" />
              Đang dựng PDF từ file Word…
            </div>
          )}
          {error && (
            <div className="absolute inset-0 flex items-center justify-center p-6">
              <div className="rounded-xl border border-rose-200 bg-white p-5 text-center text-sm text-rose-700">
                {error}
              </div>
            </div>
          )}
          {url && (
            <iframe
              src={`${url}#toolbar=1&navpanes=0&view=FitH`}
              title={item.title}
              className="h-full w-full border-0"
            />
          )}
        </div>
      </div>
    </div>
  );
}

const PAGE = 50;

/** Bộ tài liệu của mọi dự án: chọn dự án, rồi xem theo từng giai đoạn. Có từ khóa thì tìm trên tất cả. */
export default function RecordsPage() {
  const [searchInput, setSearchInput] = useState('');
  const [query, setQuery] = useState('');
  const [tag, setTag] = useState<WarehouseTag | ''>('');
  const [projectId, setProjectId] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [projectPage, setProjectPage] = useState(1);
  const [data, setData] = useState<WarehouseResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [previewItem, setPreviewItem] = useState<WarehouseItem | null>(null);

  useEffect(() => { setProjectId(new URLSearchParams(window.location.search).get('project') || ''); }, []);
  useEffect(() => {
    const timer = window.setTimeout(() => { setQuery(searchInput.trim()); setPage(1); setProjectPage(1); }, 350);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  // Xem một dự án thì lấy trọn bộ để xếp theo giai đoạn; tìm kiếm chung thì phân trang.
  const whole = !!projectId;
  useEffect(() => {
    if (projectId === null) return;
    let cancelled = false;
    setLoading(true); setError('');
    api
      .getDocumentWarehouse({ q: query, tag: tag || undefined, projectId: projectId || undefined, page: whole ? 1 : page, limit: whole ? 500 : PAGE })
      .then((response: WarehouseResponse) => { if (!cancelled) setData(response); })
      .catch((reason: any) => { if (!cancelled) setError(reason?.message || 'Không tải được hồ sơ'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [query, tag, projectId, page, whole, attempt]);

  const open = (id: string) => {
    setProjectId(id); setTag(''); setPage(1); setData(null);
    window.history.pushState(null, '', id ? `?project=${id}` : window.location.pathname);
  };
  useEffect(() => {
    const back = () => { setProjectId(new URLSearchParams(window.location.search).get('project') || ''); setTag(''); setData(null); };
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, []);

  const handleDownload = async (item: WarehouseItem) => {
    try {
      if (item.sourceType === 'ATTACHMENT' && item.objectPath) {
        const { url } = item.tag === 'THANH_TOAN'
          ? await api.getPaymentFileUrl(item.objectPath)
          : await api.getLCNTFileUrl(item.objectPath);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = item.fileName || item.title;
        anchor.target = '_blank';
        anchor.click();
        return;
      }

      if (item.sourceType === 'WORKFLOW_FILE') {
        await saveFile(`/v2/artifacts/${item.sourceId}/download`);
        return;
      }

      let response: Response;
      if (item.sourceType === 'DOCUMENT') {
        response = await api.downloadDocument(item.sourceId);
      } else if (item.sourceType === 'DOCUMENT_COVER') {
        response = await api.downloadDocumentCover(item.sourceId);
      } else if (item.sourceType === 'DAT_SACH_GDN') {
        response = await api.downloadGDNDatSach(item.sourceId);
      } else if (item.sourceType === 'DAT_SACH_PCDI') {
        response = await api.downloadPCDIDatSach(item.sourceId);
      } else if (item.sourceType === 'DAT_SACH_QD') {
        response = await api.downloadQDQuyetDinhDatSach(item.sourceId);
      } else if (item.sourceType === 'LCNT_STEP') {
        response = await api.downloadLCNTStepDocx(item.sourceId);
      } else {
        response = await api.downloadPaymentStepDocx(item.sourceId);
      }
      await ensureResponse(response, 'Không thể tải văn bản');
      const url = URL.createObjectURL(await response.blob());
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `${item.title.replace(/[\\/:*?"<>|]/g, '-')}.docx`;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (reason) {
      toast.error(
        reason instanceof Error ? reason.message : 'Không thể tải văn bản',
      );
    }
  };

  const selectedOnlyOfficeType = previewItem
    ? onlyOfficeType(previewItem)
    : null;
  const project = data?.projects.find((item) => item.id === projectId);
  const stages = STAGES.map((stage) => ({ ...stage, items: (data?.items || []).filter((item) => item.tag === stage.key) })).filter((stage) => stage.items.length);
  const table = (items: WarehouseItem[]) => <FileTable items={items} showProject={!projectId} onPreview={setPreviewItem} onDownload={handleDownload} />;
  const pager = (current: number, total: number, set: (page: number) => void) => total > 1 && (
    <div className="flex items-center justify-between px-5 py-3 text-sm text-[#667085]"><span>Trang {current}/{total}</span><span className="flex gap-2">
      <button type="button" className="btn-neutral disabled:opacity-50" disabled={current <= 1} onClick={() => set(current - 1)}>Trước</button>
      <button type="button" className="btn-neutral disabled:opacity-50" disabled={current >= total} onClick={() => set(current + 1)}>Sau</button></span></div>
  );

  return (
    <div className="space-y-5">
      <div>
        {projectId && <button type="button" className="text-sm font-semibold text-primary-800 hover:underline" onClick={() => { setSearchInput(''); open(''); }}>← Mọi dự án</button>}
        <h1 className="text-heading font-bold">{project?.tenDuAn || 'Quản lý hồ sơ'}</h1>
        <p className="mt-1 text-sm text-[#667085]">{project ? `${procurementLabel(project.procurementType)} · ${project.files} tài liệu${project.pending ? ` · ${project.pending} đang chờ hoặc cần sửa` : ''}` : 'Hồ sơ bạn lập, được giao duyệt hoặc được cấp quyền theo dõi, gồm cả hồ sơ đang làm.'}</p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <label className="relative min-w-0 flex-1 basis-72"><span className="sr-only">Tìm hồ sơ</span><Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-[#98A2B3]" />
          <input type="search" value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder={projectId ? 'Tìm trong dự án này' : 'Tìm theo tên, số văn bản, gói thầu hoặc nội dung đã nhập'} className="input-field !pl-9" /></label>
        {(projectId || query) && data && <select aria-label="Lọc giai đoạn" className="input-field sm:!w-72" value={tag} onChange={(event) => { setTag(event.target.value as WarehouseTag | ''); setPage(1); }}><option value="">Mọi giai đoạn</option>{STAGES.filter((stage) => data.stats[stage.key] || tag === stage.key).map((stage) => <option key={stage.key} value={stage.key}>{stage.label} ({data.stats[stage.key] || 0})</option>)}</select>}
        {loading && data && <Loader2 className="h-4 w-4 animate-spin text-[#667085]" aria-label="Đang cập nhật" />}
      </div>

      {error ? <div role="alert" className="surface-card p-6 text-center text-sm text-[#B42318]"><p>{error}</p><button type="button" className="btn-secondary mt-3" onClick={() => setAttempt(attempt + 1)}>Thử lại</button></div>
        : !data ? <Loading />
        : projectId ? (stages.length ? <>{stages.map(({ key, label, icon: Icon, items }) => (
            <section key={key} aria-label={label} className="surface-card overflow-hidden"><h2 className="flex items-center gap-2 border-b px-5 py-3 text-base font-semibold"><Icon className="h-4 w-4 text-[#667085]" />{label}<span className="font-normal text-[#667085]">({items.length})</span></h2>{table(items)}</section>
          ))}{data.pagination.total > data.items.length && <p className="text-sm text-[#9A6700]">Đang hiện {data.items.length} tài liệu mới nhất trên {data.pagination.total}. Lọc theo giai đoạn hoặc tìm để thấy phần còn lại.</p>}</> : <Empty>{query || tag ? 'Không có tài liệu nào khớp.' : 'Dự án chưa có tài liệu nào.'}</Empty>)
        : query ? (data.items.length ? <section aria-label="Kết quả tìm" className="surface-card overflow-hidden"><h2 className="border-b px-5 py-3 text-base font-semibold">{data.pagination.total.toLocaleString('vi-VN')} tài liệu khớp “{query}”</h2>{table(data.items)}{pager(data.pagination.page, data.pagination.totalPages, setPage)}</section> : <Empty>Không có tài liệu nào khớp “{query}”.</Empty>)
        : data.projects.length ? <section aria-label="Danh sách dự án" className="surface-card"><ul className="divide-y">{data.projects.slice((projectPage - 1) * PAGE, projectPage * PAGE).map((item) => (
            <li key={item.id}><button type="button" onClick={() => open(item.id)} className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 text-left hover:bg-[#F7F7F8]">
              <FolderKanban className="h-5 w-5 shrink-0 text-[#667085]" />
              <span className="min-w-0 flex-1 basis-64"><span className="block font-semibold text-primary-800">{item.tenDuAn}</span><span className="block text-sm text-[#667085]">{procurementLabel(item.procurementType)}{item.updatedAt ? ` · cập nhật ${formatDate(item.updatedAt)}` : ''}</span></span>
              {item.pending > 0 && <span className="status-pending">{item.pending} chờ hoặc cần sửa</span>}
              <span className="text-sm tabular-nums">{item.files ? `${item.files} tài liệu` : 'Chưa có tài liệu'}</span><ChevronRight className="h-4 w-4 text-[#98A2B3]" />
            </button></li>))}</ul>{pager(projectPage, Math.ceil(data.projects.length / PAGE), setProjectPage)}</section>
        : <Empty>Bạn chưa tham gia dự án nào.</Empty>}

      {previewItem && selectedOnlyOfficeType && <OnlyOfficePreview documentId={previewItem.sourceId} type={selectedOnlyOfficeType} onClose={() => setPreviewItem(null)} />}
      {previewItem?.sourceType === 'ATTACHMENT' && previewItem.objectPath && <AttachmentPreview path={previewItem.objectPath} source={previewItem.tag === 'THANH_TOAN' ? 'payment' : 'lcnt'} onClose={() => setPreviewItem(null)} />}
      {previewItem && !selectedOnlyOfficeType && previewItem.sourceType !== 'ATTACHMENT' && <WarehousePdfPreview item={previewItem} onClose={() => setPreviewItem(null)} />}
    </div>
  );
}

function FileTable({ items, showProject, onPreview, onDownload }: { items: WarehouseItem[]; showProject: boolean; onPreview: (item: WarehouseItem) => void; onDownload: (item: WarehouseItem) => void }) {
  return (
    <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-sm">
      <thead><tr>{['Tài liệu', showProject ? 'Dự án, gói thầu' : 'Gói thầu', 'Số văn bản', 'Trạng thái', 'Cập nhật', ''].map((label, index) => <th key={index} className="px-5 py-2.5 text-left">{label || <span className="sr-only">Thao tác</span>}</th>)}</tr></thead>
      <tbody>{items.map((item) => (
        <tr key={item.id}>
          <td className="max-w-[320px] px-5 py-2.5"><Link href={item.openHref} className="font-medium text-primary-800 hover:underline">{item.title}</Link>{item.sourceType === 'ATTACHMENT' && <span className="block text-xs text-[#667085]">Tệp đính kèm</span>}</td>
          <td className="max-w-[260px] px-5 py-2.5">{showProject && <span className="block truncate">{item.projectName}</span>}<span className={showProject ? 'block truncate text-[#667085]' : ''}>{item.packageName || '—'}</span></td>
          <td className="px-5 py-2.5">{item.documentNumber || '—'}</td>
          <td className="px-5 py-2.5"><span className={statusClass(item.status || '')}>{STATUS_LABELS[item.status] || item.status}</span></td>
          <td className="whitespace-nowrap px-5 py-2.5 text-[#667085]">{formatDate(item.updatedAt)}</td>
          <td className="px-5 py-2.5"><RowActions label={item.title} items={[{ label: 'Xem trước', run: () => onPreview(item) }, { label: 'Tải xuống', run: () => onDownload(item) }, { label: 'Mở hồ sơ', href: item.openHref }]} /></td>
        </tr>
      ))}</tbody>
    </table></div>
  );
}
