'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Plus, Search } from 'lucide-react';
import toast from 'react-hot-toast';
import { api } from '@/lib/api';
import { displayDate } from '@/lib/display-date';
import { useAuthStore } from '@/lib/store';
import { newKey, wf } from '@/lib/workflow-api';
import { CASE_STATUS, CASE_TYPE_LABELS } from '@/lib/workflow-types';
import { caseHref } from '@/components/MyWork';
import { Empty, Labeled, Loading, Modal, Tabs } from '@/components/workflow/ui';

type View = '' | 'mine' | 'tasks';

export default function WorkflowCasesPage() {
  const { user, activeView } = useAuthStore();
  const [view, setView] = useState<View>('');
  const [filter, setFilter] = useState({ q: '', status: '', projectId: '' });
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ items: any[]; total: number } | null>(null);
  const [projects, setProjects] = useState<any[]>([]);
  const [creating, setCreating] = useState(false);
  const contractor = !!user?.isContractor && activeView === 'nha-thau';

  useEffect(() => {
    const projectId = new URLSearchParams(window.location.search).get('project');
    if (projectId) setFilter((old) => ({ ...old, projectId }));
    if (!contractor) api.getProjects().then((result) => setProjects(result.projects || [])).catch(() => setProjects([]));
  }, [contractor]);

  const load = useCallback(async () => {
    try { setData(await wf.cases({ ...filter, view, page: String(page) })); } catch (error: any) { toast.error(error.message); setData({ items: [], total: 0 }); }
  }, [filter, view, page]);
  useEffect(() => { const timer = setTimeout(load, 250); return () => clearTimeout(timer); }, [load]);
  const change = (patch: Partial<typeof filter>) => { setFilter({ ...filter, ...patch }); setPage(1); };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h1 className="text-heading font-bold">{contractor ? 'Hồ sơ của nhà thầu' : 'Theo dõi hồ sơ'}</h1><p className="mt-1 text-sm text-[#667085]">{contractor ? 'Hồ sơ dự thầu và hợp đồng bạn đang làm.' : 'Hồ sơ gói thầu bạn được xem: ai lập, đang ở bước nào, chờ ai.'}</p></div>
        <button type="button" className="btn-primary" onClick={() => setCreating(true)}><Plus className="h-4 w-4" />Mở hồ sơ</button>
      </div>
      <div className="surface-card p-4">
        <Tabs<View> value={view} onChange={(value) => { setView(value); setPage(1); }} items={[['', 'Tất cả'], ['mine', 'Tôi lập'], ['tasks', 'Chờ tôi duyệt']]} />
        {view !== 'tasks' && (
          <div className="mt-4 grid gap-3 md:grid-cols-3">
            <div className="relative"><Search className="absolute left-3 top-3 h-4 w-4 text-[#98A2B3]" /><input className="input-field !pl-9" aria-label="Tìm theo tên hồ sơ" placeholder="Tìm theo tên hồ sơ" value={filter.q} onChange={(event) => change({ q: event.target.value })} /></div>
            <select className="input-field" aria-label="Lọc trạng thái" value={filter.status} onChange={(event) => change({ status: event.target.value })}><option value="">Mọi trạng thái</option>{Object.entries(CASE_STATUS).map(([key, item]) => <option key={key} value={key}>{item.label}</option>)}</select>
            {!contractor && <select className="input-field" aria-label="Lọc dự án" value={filter.projectId} onChange={(event) => change({ projectId: event.target.value })}><option value="">Mọi dự án</option>{projects.map((project) => <option key={project.id} value={project.id}>{project.tenDuAn}</option>)}</select>}
          </div>
        )}
        {!data ? <Loading /> : !data.items.length ? <Empty>{view === 'tasks' ? 'Không có hồ sơ nào chờ bạn duyệt.' : 'Chưa có hồ sơ nào phù hợp.'}</Empty> : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead><tr>{['Hồ sơ', 'Loại', 'Dự án', 'Bước hiện tại', 'Trạng thái', 'Cập nhật'].map((label) => <th key={label} className="px-3 py-2.5 text-left">{label}</th>)}</tr></thead>
              <tbody>{data.items.map((item) => (
                <tr key={item.taskId || item.id}>
                  <td className="px-3 py-2.5"><Link className="font-semibold text-primary-800 hover:underline" href={caseHref(item)}>{item.title}</Link><span className="block text-xs text-[#667085]">{item.authorName} · quy trình v{item.releaseVersion}{item.attempt > 1 ? ` · lần ${item.attempt}` : ''}{item.cycle > 1 ? ` · đợt ${item.cycle}` : ''}</span></td>
                  <td className="px-3 py-2.5">{CASE_TYPE_LABELS[item.caseType] || 'Loại riêng'}</td>
                  <td className="px-3 py-2.5">{item.project?.tenDuAn || '—'}</td>
                  <td className="px-3 py-2.5">{item.currentStep || '—'}</td>
                  <td className="px-3 py-2.5"><span className={CASE_STATUS[item.status]?.cls}>{item.outcome === 'FAILED' ? 'Kết thúc không thành công' : CASE_STATUS[item.status]?.label}</span></td>
                  <td className="whitespace-nowrap px-3 py-2.5">{displayDate(item.sentAt || item.updatedAt, 'dd/MM/yyyy HH:mm')}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
        {data && view !== 'tasks' && data.total > 20 && (
          <div className="mt-3 flex items-center justify-between text-sm"><span>Trang {page}/{Math.ceil(data.total / 20)} · {data.total} hồ sơ</span><span className="flex gap-2"><button type="button" className="btn-neutral disabled:opacity-50" disabled={page <= 1} onClick={() => setPage(page - 1)}>Trước</button><button type="button" className="btn-neutral disabled:opacity-50" disabled={page * 20 >= data.total} onClick={() => setPage(page + 1)}>Sau</button></span></div>
        )}
      </div>
      {creating && <CreateDialog contractor={contractor} projects={projects} projectId={filter.projectId} onClose={() => setCreating(false)} />}
    </div>
  );
}

function CreateDialog({ contractor, projects, projectId: initial, onClose }: { contractor: boolean; projects: any[]; projectId: string; onClose: () => void }) {
  const router = useRouter();
  const key = useRef(newKey());
  const [projectId, setProjectId] = useState(initial);
  const [options, setOptions] = useState<any[] | null>(null);
  const [caseType, setCaseType] = useState('');
  const [source, setSource] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!contractor && !projectId) { setOptions(null); return; }
    let live = true;
    setOptions(null); setCaseType(''); setSource('');
    wf.options(contractor ? undefined : projectId).then((items) => { if (live) setOptions(items); }).catch((failure) => { if (live) { setError(failure.message); setOptions([]); } });
    return () => { live = false; };
  }, [contractor, projectId]);

  const option = options?.find((item) => item.caseType === caseType);
  const chosen = option?.sources.find((item: any) => `${item.sourceId}:${item.sourceRow || ''}` === source);
  const needsSource = option?.sourceKind === 'CASE';
  const submit = async () => {
    setBusy(true); setError('');
    try {
      const created = await wf.createCase({
        workspace: contractor ? 'CONTRACTOR' : 'INVESTOR', caseType, ...(contractor ? {} : { projectId }), ...(reason.trim() ? { reason: reason.trim() } : {}),
        ...(chosen ? { sourceType: chosen.sourceType, sourceId: chosen.sourceId, ...(chosen.sourceRow ? { sourceRow: chosen.sourceRow } : {}), ...(option.cycles ? { cycle: chosen.nextCycle } : {}) } : {}),
      }, key.current);
      router.push(`/dashboard/ho-so-quy-trinh/${created.id}`);
    } catch (failure: any) { setError(failure.message); setBusy(false); }
  };

  return (
    <Modal title="Mở hồ sơ" onClose={onClose} footer={<><button type="button" className="btn-neutral" onClick={onClose}>Đóng</button><button type="button" className="btn-primary disabled:opacity-50" disabled={busy || !option || option.unavailable || (needsSource && (!chosen || chosen.existingCaseId))} onClick={submit}>{busy ? 'Đang mở…' : 'Mở hồ sơ'}</button></>}>
      {!contractor && <Labeled label="Dự án" required><select className="input-field" value={projectId} onChange={(event) => { setProjectId(event.target.value); setError(''); }}><option value="">— Chọn dự án —</option>{projects.map((project) => <option key={project.id} value={project.id}>{project.tenDuAn}</option>)}</select></Labeled>}
      {(contractor || projectId) && !options && <Loading />}
      {options && !options.length && !error && <Empty>Chưa có quy trình nào được mở cho phạm vi này. Hãy dùng các mục hiện hành hoặc liên hệ quản trị viên.</Empty>}
      {options && options.length > 0 && <Labeled label="Loại hồ sơ" required><select className="input-field" value={caseType} onChange={(event) => { setCaseType(event.target.value); setSource(''); }}><option value="">— Chọn loại hồ sơ —</option>{options.map((item) => <option key={item.caseType} value={item.caseType}>{item.title}{item.unavailable ? ' (tạm chưa dùng được)' : ''}</option>)}</select></Labeled>}
      {option?.unavailable && <p role="alert" className="text-sm text-[#B42318]">{option.unavailable}</p>}
      {option?.description && <p className="text-sm text-[#667085]">{option.description}</p>}
      {needsSource && !option.unavailable && (option.sources.length
        ? <Labeled label="Hồ sơ nguồn đã duyệt" required><select className="input-field" value={source} onChange={(event) => setSource(event.target.value)}><option value="">— Chọn nguồn —</option>{option.sources.map((item: any) => <option key={`${item.sourceId}:${item.sourceRow}`} value={`${item.sourceId}:${item.sourceRow || ''}`}>{item.title}{option.cycles ? ` · đợt ${item.nextCycle}` : ''}{item.existingCaseId ? ' (đã có hồ sơ)' : ''}</option>)}</select></Labeled>
        : <p className="text-sm text-[#9A6700]">Dự án chưa có hồ sơ nguồn đã duyệt phù hợp với loại này.</p>)}
      {chosen?.existingCaseId && <p className="text-sm">Nguồn này đã có hồ sơ. <Link className="font-semibold text-primary-800 underline" href={`/dashboard/ho-so-quy-trinh/${chosen.existingCaseId}`}>Mở hồ sơ đó</Link></p>}
      {option && !option.unavailable && <Labeled label="Lý do hoặc căn cứ" hint="Bắt buộc khi mở lại sau lần hủy hoặc không thành công."><input className="input-field" value={reason} onChange={(event) => setReason(event.target.value)} /></Labeled>}
      {error && <p role="alert" className="text-sm text-[#B42318]">{error}</p>}
    </Modal>
  );
}
