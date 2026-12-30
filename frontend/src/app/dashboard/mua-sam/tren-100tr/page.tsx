'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, Check, Lock, Plus } from 'lucide-react';
import toast from 'react-hot-toast';
import { caseHref } from '@/components/MyWork';
import { RowActions } from '@/components/RowActions';
import { Empty, Labeled, Loading, Modal } from '@/components/workflow/ui';
import { api } from '@/lib/api';
import { displayDate } from '@/lib/display-date';
import { PROCUREMENT } from '@/lib/procurement';
import { useAuthStore } from '@/lib/store';
import type { ProjectRecord } from '@/lib/types';
import { deleteDraftCase, newKey, wf } from '@/lib/workflow-api';
import { CASE_STATUS, CASE_TYPE_LABELS } from '@/lib/workflow-types';

const FLOW = PROCUREMENT.THAU_THIET_BI;
type StageKey = ProjectRecord['stage'];
const STAGES: Array<{ key: StageKey; title: string; short: string; next: string; types: string[]; wait: string }> = [
  { key: 'ESTIMATE', title: 'Dự toán', short: 'Dự toán', next: 'Lập dự toán', types: ['ESTIMATE'], wait: '' },
  { key: 'PLAN', title: 'Kế hoạch lựa chọn nhà thầu', short: 'KHLCNT', next: 'Lập KHLCNT', types: ['PLAN'], wait: 'Mở được khi quyết định dự toán đã duyệt.' },
  { key: 'SELECTION', title: 'Lựa chọn nhà thầu', short: 'Lựa chọn nhà thầu', next: 'Chọn nhà thầu', types: ['LCNT_CDT', 'LCNT_CHCT', 'LCNT_DTRR'], wait: 'Mở được khi quyết định KHLCNT đã duyệt. Mỗi gói thầu một hồ sơ.' },
  { key: 'PAYMENT', title: 'Thanh toán', short: 'Thanh toán', next: 'Lập hồ sơ thanh toán', types: ['PAYMENT_TV', 'PAYMENT_PTV', 'PAYMENT_TK'], wait: 'Mở được khi gói thầu đã có hợp đồng.' },
];
const KNOWN = new Set(STAGES.flatMap((stage) => stage.types));
const RECORD_STATUS: Record<string, [string, string]> = {
  DRAFT: ['Bản nháp', 'status-neutral'], IN_PROGRESS: ['Đang làm', 'status-processing'], COMPLETED: ['Đã xong', 'status-approved'], APPROVED: ['Đã duyệt', 'status-approved'], REJECTED: ['Cần sửa lại', 'status-rejected'],
  PENDING_APPROVAL: ['Chờ duyệt', 'status-pending'], PENDING_REVIEW: ['Chờ duyệt', 'status-pending'], PENDING_HEAD: ['Chờ duyệt', 'status-pending'], PENDING_DIRECTOR: ['Chờ duyệt', 'status-pending'],
};

/** Một dòng trên trang, không phân biệt hồ sơ lập bằng biểu mẫu có sẵn hay theo quy trình. */
interface Row { key: string; title: string; note: string; status: [string, string]; done: boolean; href: string; open: string; remove?: () => Promise<unknown> }

/** Mọi hồ sơ của dự án, không chỉ trang đầu. Dừng ở 200 hồ sơ để trang không treo với dự án bất thường. */
async function allCases(projectId: string) {
  const items: any[] = [];
  for (let page = 1; page <= 10; page += 1) {
    const result = await wf.cases({ projectId, page: String(page) });
    items.push(...result.items);
    if (items.length >= result.total || !result.items.length) break;
  }
  return items.filter((item) => item.caseType !== 'SHORT');
}

const signature = (name: string, at: string) => `${name} lập · ${displayDate(at, 'dd/MM/yyyy HH:mm')}`;
const caseRow = (item: any, userId?: string): Row => ({
  key: item.id, title: item.title, note: `${CASE_TYPE_LABELS[item.caseType] || 'Loại riêng'} · ${signature(item.authorName, item.updatedAt)}`, href: caseHref(item),
  status: item.outcome === 'FAILED' ? ['Kết thúc không thành công', 'status-neutral'] : [CASE_STATUS[item.status]?.label || item.status, CASE_STATUS[item.status]?.cls || 'status-neutral'],
  done: item.status === 'COMPLETED' && item.outcome !== 'FAILED', open: item.currentStep ? `Làm tiếp: ${item.currentStep}` : 'Xem hồ sơ',
  ...(item.createdBy === userId && ['DRAFT', 'IN_PROGRESS'].includes(item.status) ? { remove: () => deleteDraftCase(item.id) } : {}),
});
const recordRow = (item: ProjectRecord, projectId: string): Row => ({
  key: item.id, title: [item.title, item.number && `số ${item.number}`].filter(Boolean).join(' '), note: `${item.progress ? `${item.progress.done}/${item.progress.total} bước · ` : ''}${signature(item.authorName, item.updatedAt)}`, href: item.href,
  status: RECORD_STATUS[item.status] || [item.status, 'status-neutral'], done: ['APPROVED', 'COMPLETED'].includes(item.status),
  open: item.canEdit && !['APPROVED', 'COMPLETED'].includes(item.status) ? 'Làm tiếp' : 'Xem hồ sơ', ...(item.canDelete ? { remove: () => api.deleteProjectRecord(projectId, item.kind, item.id) } : {}),
});

/** Bước kế tiếp của giai đoạn khi làm bằng biểu mẫu có sẵn. */
function formLink(stage: StageKey, records: ProjectRecord[], projectId: string): { href: string; label?: string } | null {
  const query = `?project=${projectId}`;
  const approved = (type: string) => records.find((item) => item.type === type && item.status === 'APPROVED');
  const has = (type: string) => records.some((item) => item.type === type);
  if (stage === 'ESTIMATE') {
    if (!has('TT_DUTOAN') && !has('QD_DUTOAN')) return { href: `/dashboard/mua-sam/thiet-bi/du-toan${query}&start=1` };
    return has('QD_DUTOAN') ? null : { href: `/dashboard/mua-sam/thiet-bi/du-toan${query}`, label: 'Lập quyết định' };
  }
  if (stage === 'PLAN') {
    const source = approved('QD_DUTOAN');
    if (!source || has('QD_KHLCNT')) return null;
    return { href: `/dashboard/mua-sam/khlcnt/${source.id}${query}`, ...(records.some((item) => item.stage === 'PLAN') ? { label: 'Lập văn bản tiếp theo' } : {}) };
  }
  if (stage === 'SELECTION') return approved('QD_KHLCNT') ? { href: `/dashboard/lua-chon-nha-thau${query}` } : null;
  return records.some((item) => item.stage === 'SELECTION' && (item.number || item.status === 'COMPLETED')) ? { href: `/dashboard/thanh-toan${query}` } : null;
}

export default function FullFlowPage() {
  const user = useAuthStore((state) => state.user);
  const [projects, setProjects] = useState<any[] | null>(null);
  const [projectId, setProjectId] = useState('');
  const [data, setData] = useState<{ project: string; cases: any[]; options: any[]; records: ProjectRecord[]; hidden: Partial<Record<StageKey, number>>; failed: boolean } | null>(null);
  const [opening, setOpening] = useState<{ title: string; options: any[] } | null>(null);
  const [removing, setRemoving] = useState<Row | null>(null);

  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get('project') || sessionStorage.getItem('du-an-tren-100tr');
    api.getProjects().then((result) => {
      const mine = (result.projects || []).filter((item: any) => item.procurementType === 'THAU_THIET_BI');
      setProjects(mine);
      setProjectId(mine.some((item: any) => item.id === wanted) ? wanted! : mine[0]?.id || '');
    }).catch((error) => { toast.error(error.message); setProjects([]); });
  }, []);
  const load = useCallback(async () => {
    if (!projectId) return;
    let failed = false;
    const safe = <T,>(work: Promise<T>, empty: T) => work.catch((error) => { failed = true; toast.error(error.message); return empty; });
    const [cases, options, records, hidden] = await Promise.all([safe(allCases(projectId), []), safe(wf.options(projectId), []), safe(api.getProjectRecords(projectId), []), safe(api.getHiddenRecords(projectId), {} as Partial<Record<StageKey, number>>)]);
    setData({ project: projectId, cases, options, records, hidden, failed });
  }, [projectId]);
  useEffect(() => { load(); if (projectId) sessionStorage.setItem('du-an-tren-100tr', projectId); }, [load, projectId]);

  const choose = (id: string) => { setProjectId(id); window.history.replaceState(null, '', `?project=${id}`); };
  const project = projects?.find((item) => item.id === projectId);
  const running = project?.status === 'IN_PROGRESS';
  const ready = data?.project === projectId ? data : null;
  const others = ready ? Array.from(new Set([...ready.options, ...ready.cases].map((item) => item.caseType as string))).filter((type) => !KNOWN.has(type) && type !== 'SHORT') : [];

  const stages = !ready ? [] : STAGES.map((stage) => {
    const options = running ? ready.options.filter((item) => stage.types.includes(item.caseType)) : [];
    const startable = options.filter((item) => !item.unavailable && (item.sourceKind !== 'CASE' || item.sources.some((source: any) => !source.existingCaseId)));
    const rows = [
      ...ready.cases.filter((item) => stage.types.includes(item.caseType)).map((item) => caseRow(item, user?.id)),
      ...ready.records.filter((item) => item.stage === stage.key && !item.caseId).map((item) => recordRow(item, projectId)),
    ];
    // Giai đoạn đã có quy trình riêng thì lập mới theo quy trình; hồ sơ đang làm dở bằng biểu mẫu vẫn mở tiếp ở dòng của nó.
    const form = running && !options.length ? formLink(stage.key, ready.records, projectId) : null;
    const state = rows.length && rows.every((row) => row.done) && !(form && form.label) ? 'done' : rows.length ? 'doing' : startable.length || form ? 'ready' : 'locked';
    return { ...stage, rows, startable, form, state, blocked: options.find((item) => item.unavailable)?.unavailable as string | undefined };
  });
  const current = stages.find((stage) => stage.state === 'doing') || stages.find((stage) => stage.state === 'ready');

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-heading font-bold">{FLOW.label}</h1>
          <p className="mt-1 text-sm text-[#667085]">Chọn dự án rồi làm lần lượt bốn giai đoạn. Xong giai đoạn trước thì giai đoạn sau mở ra.</p>
        </div>
      </div>
      {!projects ? <Loading /> : !projects.length ? <Empty>Chưa có dự án nào thuộc luồng này. <Link className="font-semibold text-primary-800 underline" href="/dashboard/du-an">Tạo dự án</Link> và chọn “{FLOW.label}”.</Empty> : <>
        <Labeled label="Dự án"><select className="input-field max-w-xl" value={projectId} onChange={(event) => choose(event.target.value)}>{projects.map((item) => <option key={item.id} value={item.id}>{item.tenDuAn}</option>)}</select></Labeled>
        {project && !running && <p className="rounded-md bg-[#F7F7F8] p-3 text-sm">Dự án đã đóng nên chỉ xem được, không lập thêm hồ sơ.</p>}
        {!ready ? <Loading /> : <>
          {ready.failed && <p role="alert" className="rounded-md bg-[#FEF3F2] p-3 text-sm text-[#B42318]">Chưa tải được hết hồ sơ của dự án. <button type="button" className="font-semibold underline" onClick={load}>Tải lại</button></p>}
          <ol aria-label="Tiến độ dự án" className="grid gap-2 sm:grid-cols-4">{stages.map((stage, index) => (
            <li key={stage.key}><a href={`#giai-doan-${stage.key}`} aria-current={stage === current ? 'step' : undefined} className={`flex h-full items-center gap-3 rounded-md border px-3 py-2.5 ${stage === current ? 'border-primary-700 bg-primary-50' : 'bg-white hover:bg-[#F7F7F8]'}`}>
              <span className={`flex size-7 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${stage.state === 'done' ? 'bg-[#1F7A4D] text-white' : stage === current ? 'bg-primary-700 text-white' : 'bg-[#E4E7EC] text-[#475467]'}`}>{stage.state === 'done' ? <Check className="h-4 w-4" aria-hidden /> : stage.state === 'locked' ? <Lock className="h-3.5 w-3.5" aria-hidden /> : index + 1}</span>
              <span className="min-w-0"><span className="block text-sm font-semibold">{stage.short}</span><span className="block text-xs text-[#475467]">{{ done: 'Đã xong', doing: 'Đang làm', ready: 'Làm được ngay', locked: 'Chưa tới' }[stage.state]}</span></span>
            </a></li>
          ))}</ol>
          <ol className="space-y-4">
            {stages.map((stage, index) => (
              <li key={stage.key} id={`giai-doan-${stage.key}`} className="scroll-mt-24"><section aria-label={stage.title} className="surface-card">
                <StageHead title={`${index + 1}. ${stage.title}`}>
                  {stage.startable.length > 0 ? <button type="button" className={stage === current && !pending(stage.rows) ? 'btn-primary' : 'btn-secondary'} onClick={() => setOpening({ title: stage.next, options: stage.startable })}><Plus className="h-4 w-4" />{stage.next}</button>
                    : stage.form && <Link className={stage === current && !pending(stage.rows) ? 'btn-primary' : 'btn-secondary'} href={stage.form.href}><Plus className="h-4 w-4" />{stage.form.label || stage.next}</Link>}
                </StageHead>
                <Rows rows={stage.rows} focus={stage === current ? pending(stage.rows)?.key : undefined} onRemove={setRemoving} />
                {!!ready.hidden[stage.key] && <p className="border-b bg-[#F7F7F8] px-5 py-2.5 text-sm text-[#475467]">Người khác đã lập {ready.hidden[stage.key]} hồ sơ ở giai đoạn này. Bạn chỉ xem được hồ sơ của mình; cần xem thêm thì nhờ quản trị viên cấp quyền Theo dõi hồ sơ.</p>}
                {!stage.rows.length && <p className="px-5 py-4 text-sm text-[#667085]">{stage.blocked || (stage.state === 'locked' && running && stage.wait) || 'Chưa có hồ sơ nào.'}</p>}
              </section></li>
            ))}
            {others.length > 0 && <li><section aria-label="Quy trình khác" className="surface-card">
              <StageHead title="Quy trình khác">{running && ready.options.some((item) => others.includes(item.caseType) && !item.unavailable) && <button type="button" className="btn-secondary" onClick={() => setOpening({ title: 'Mở hồ sơ', options: ready.options.filter((item) => others.includes(item.caseType) && !item.unavailable) })}><Plus className="h-4 w-4" />Mở hồ sơ</button>}</StageHead>
              <Rows rows={ready.cases.filter((item) => others.includes(item.caseType)).map((item) => caseRow(item, user?.id))} onRemove={setRemoving} />
            </section></li>}
          </ol>
        </>}
      </>}
      {opening && <OpenDialog {...opening} projectId={projectId} onClose={() => setOpening(null)} />}
      {removing && <RemoveDialog row={removing} onClose={() => setRemoving(null)} onDone={() => { setRemoving(null); load(); }} />}
    </div>
  );
}

const StageHead = ({ title, children }: { title: string; children?: React.ReactNode }) => <div className="flex min-h-[60px] flex-wrap items-center gap-3 border-b px-5 py-3"><h2 className="mr-auto text-base font-semibold">{title}</h2>{children}</div>;

/** Hồ sơ đang làm dở đầu tiên: nút của nó là việc chính, lập thêm hồ sơ là việc phụ. */
const pending = (rows: Row[]) => rows.find((row) => row.open.startsWith('Làm tiếp'));

const Rows = ({ rows, focus, onRemove }: { rows: Row[]; focus?: string; onRemove: (row: Row) => void }) => (!rows.length ? null : (
  <ul className="divide-y">{rows.map((row) => (
    <li key={row.key} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3">
      <div className="min-w-0 flex-1 basis-64"><Link href={row.href} className="font-semibold text-primary-800 hover:underline">{row.title}</Link><p className="text-sm text-[#667085]">{row.note}</p></div>
      <span className={row.status[1]}>{row.status[0]}</span>
      <Link href={row.href} className={row.key === focus ? 'btn-primary' : 'btn-neutral'} aria-label={`Mở ${row.title}`}>{row.open}<ArrowRight className="h-4 w-4" /></Link>
      {row.remove && <RowActions label={row.title} items={[{ label: 'Xóa bản nháp', destructive: true, run: () => onRemove(row) }]} />}
    </li>
  ))}</ul>
));

function RemoveDialog({ row, onClose, onDone }: { row: Row; onClose: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async () => { setBusy(true); setError(''); try { await row.remove!(); toast.success('Đã xóa bản nháp'); onDone(); } catch (failure: any) { setError(failure.message); setBusy(false); } };
  return (
    <Modal title="Xóa bản nháp" onClose={onClose} footer={<><button type="button" className="btn-neutral" onClick={onClose}>Giữ lại</button><button type="button" className="btn-danger disabled:opacity-50" disabled={busy} onClick={submit}>{busy ? 'Đang xóa…' : 'Xóa'}</button></>}>
      <p className="text-sm">Xóa “{row.title}”? Nội dung đã nhập trong bản nháp này sẽ mất.</p>
      {error && <p role="alert" className="text-sm text-[#B42318]">{error}</p>}
    </Modal>
  );
}

function OpenDialog({ title, options, projectId, onClose }: { title: string; options: any[]; projectId: string; onClose: () => void }) {
  const router = useRouter();
  // Gửi lại cùng nội dung thì dùng lại khóa cũ, nên mạng chập chờn không tạo hai hồ sơ.
  const keys = useRef<Record<string, string>>({});
  const [caseType, setCaseType] = useState<string>(options.length === 1 ? options[0].caseType : '');
  const [source, setSource] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const option = options.find((item) => item.caseType === caseType);
  const needsSource = option?.sourceKind === 'CASE';
  const free = (needsSource && option.sources.filter((item: any) => !item.existingCaseId)) || [];
  const idOf = (item: any) => `${item.sourceId}:${item.sourceRow || ''}`;
  const chosen = needsSource ? (free.length === 1 ? free[0] : free.find((item: any) => idOf(item) === source)) : null;
  const submit = async () => {
    setBusy(true); setError('');
    try {
      const body = {
        workspace: 'INVESTOR', caseType, projectId, ...(reason.trim() ? { reason: reason.trim() } : {}),
        ...(chosen ? { sourceType: chosen.sourceType, sourceId: chosen.sourceId, ...(chosen.sourceRow ? { sourceRow: chosen.sourceRow } : {}), ...(option.cycles ? { cycle: chosen.nextCycle } : {}) } : {}),
      };
      const created = await wf.createCase(body, (keys.current[JSON.stringify(body)] ??= newKey()));
      router.push(caseHref(created.caseType ? created : { id: created.id, caseType }));
    } catch (failure: any) { setError(failure.message); setBusy(false); }
  };
  return (
    <Modal title={title} onClose={onClose} footer={<><button type="button" className="btn-neutral" onClick={onClose}>Đóng</button><button type="button" className="btn-primary disabled:opacity-50" disabled={busy || !option || (needsSource && !chosen)} onClick={submit}>{busy ? 'Đang mở…' : 'Bắt đầu'}</button></>}>
      {options.length > 1 && <Labeled label="Hình thức" required><select className="input-field" value={caseType} onChange={(event) => { setCaseType(event.target.value); setSource(''); }}><option value="">— Chọn —</option>{options.map((item) => <option key={item.caseType} value={item.caseType}>{item.title}</option>)}</select></Labeled>}
      {option?.description && <p className="text-sm text-[#667085]">{option.description}</p>}
      {needsSource && (free.length === 1 ? <p className="text-sm">Lập từ: <strong>{free[0].title}</strong>{option.cycles ? ` · đợt ${free[0].nextCycle}` : ''}</p>
        : <Labeled label="Lập từ hồ sơ đã duyệt" required><select className="input-field" value={source} onChange={(event) => setSource(event.target.value)}><option value="">— Chọn —</option>{free.map((item: any) => <option key={idOf(item)} value={idOf(item)}>{item.title}{option.cycles ? ` · đợt ${item.nextCycle}` : ''}</option>)}</select></Labeled>)}
      {(error || reason) && <Labeled label="Lý do" hint="Cần khi làm lại sau lần hủy hoặc không thành công."><input className="input-field" value={reason} onChange={(event) => setReason(event.target.value)} /></Labeled>}
      {error && <p role="alert" className="text-sm text-[#B42318]">{error}</p>}
      {!needsSource && !error && option && <p className="text-sm">Hồ sơ mới được lưu nháp ngay, xóa được khi chưa trình.</p>}
    </Modal>
  );
}
