'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, Plus } from 'lucide-react';
import toast from 'react-hot-toast';
import { api } from '@/lib/api';
import { displayDate } from '@/lib/display-date';
import { PROCUREMENT, SHORT_HOME } from '@/lib/procurement';
import { RowActions } from '@/components/RowActions';
import { useAuthStore } from '@/lib/store';
import { deleteDraftCase, newKey, wf } from '@/lib/workflow-api';
import { CASE_STATUS, Capabilities } from '@/lib/workflow-types';
import { Empty, Labeled, Loading, Modal } from '@/components/workflow/ui';

const FLOW = PROCUREMENT.DUOI_100TR;

export default function ShortFlowPage() {
  const [rights, setRights] = useState<Capabilities['short'] | null>(null);
  const [projects, setProjects] = useState<any[]>([]);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [data, setData] = useState<{ items: any[]; total: number } | null>(null);
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState(false);
  const user = useAuthStore((state) => state.user);
  const remove = async (item: any) => {
    if (!window.confirm(`Xóa bản nháp "${item.title}"? Nội dung đã nhập sẽ mất.`)) return;
    try { await deleteDraftCase(item.id); toast.success('Đã xóa bản nháp'); await load(); } catch (error: any) { toast.error(error.message); }
  };

  useEffect(() => {
    setProjectId(new URLSearchParams(window.location.search).get('project') || '');
    wf.capabilities().then((value) => setRights(value.short)).catch((error) => { toast.error(error.message); setRights({ ready: false, create: false, enable: false }); });
    api.getProjects().then((result) => setProjects((result.projects || []).filter((item: any) => item.procurementType === 'DUOI_100TR'))).catch((error) => toast.error(error.message));
  }, []);
  const load = useCallback(async () => {
    if (projectId === null) return;
    try { setData(await wf.cases({ caseType: 'SHORT', projectId, page: String(page) })); } catch (error: any) { toast.error(error.message); setData({ items: [], total: 0 }); }
  }, [projectId, page]);
  useEffect(() => { load(); }, [load]);

  const running = projects.filter((item) => item.status === 'IN_PROGRESS');
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-heading font-bold">{FLOW.label}</h1>
          <p className="mt-1 text-sm text-[#667085]">{FLOW.steps.join(' → ')}. Từ 100 triệu trở lên, dùng luồng Gói thầu trên 100 triệu.</p>
        </div>
        {rights?.create && running.length > 0 && <button type="button" className="btn-primary" onClick={() => setAdding(true)}><Plus className="h-4 w-4" />Thêm gói thầu</button>}
      </div>

      {rights && !rights.ready && <p role="alert" className="rounded-md border border-[#9A6700] bg-[#FFF8E6] p-3 text-sm">Luồng này chưa được bật. Quản trị viên bật ở mục <strong>Mẫu và quy trình</strong>.</p>}
      {rights?.ready && !rights.create && <p className="rounded-md bg-[#F7F7F8] p-3 text-sm">Bạn xem được các gói thầu trong dự án của mình. Để lập hồ sơ mới, cần quản trị viên cấp quyền Tạo dự toán và Gói thầu dưới 100 triệu.</p>}

      <section className="surface-card p-4" aria-label="Danh sách gói thầu">
        <select className="input-field max-w-md" aria-label="Lọc theo dự án" value={projectId || ''} onChange={(event) => { setProjectId(event.target.value); setPage(1); }}>
          <option value="">Mọi dự án</option>{projects.map((item) => <option key={item.id} value={item.id}>{item.tenDuAn}</option>)}
        </select>
        {!data ? <Loading /> : !data.items.length ? (
          <Empty>{running.length || !rights?.create ? 'Chưa có gói thầu nào.' : <>Chưa có dự án nào thuộc luồng này. <Link className="font-semibold text-primary-800 underline" href="/dashboard/du-an">Tạo dự án</Link> và chọn “{FLOW.label}”.</>}</Empty>
        ) : (
          <ul className="mt-3 divide-y">{data.items.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
              <div className="min-w-0 flex-1 basis-64">
                <Link href={`${SHORT_HOME}/${item.id}`} className="font-semibold text-primary-800 hover:underline">{item.title}</Link>
                <p className="text-sm text-[#667085]">{item.project?.tenDuAn} · {item.authorName} lập · {displayDate(item.updatedAt, 'dd/MM/yyyy HH:mm')}</p>
              </div>
              <span className={CASE_STATUS[item.status]?.cls}>{CASE_STATUS[item.status]?.label}</span>
              <Link href={`${SHORT_HOME}/${item.id}`} className="btn-neutral" aria-label={`Mở ${item.title}`}>{item.currentStep ? `Đang ở: ${item.currentStep}` : 'Xem hồ sơ'}<ArrowRight className="h-4 w-4" /></Link>
              {item.createdBy === user?.id && ['DRAFT', 'IN_PROGRESS'].includes(item.status) && <RowActions label={item.title} items={[{ label: 'Xóa bản nháp', destructive: true, run: () => remove(item) }]} />}
            </li>
          ))}</ul>
        )}
        {data && data.total > 20 && (
          <div className="mt-3 flex items-center justify-between text-sm"><span>Trang {page}/{Math.ceil(data.total / 20)} · {data.total} gói thầu</span><span className="flex gap-2"><button type="button" className="btn-neutral disabled:opacity-50" disabled={page <= 1} onClick={() => setPage(page - 1)}>Trước</button><button type="button" className="btn-neutral disabled:opacity-50" disabled={page * 20 >= data.total} onClick={() => setPage(page + 1)}>Sau</button></span></div>
        )}
      </section>
      {adding && <AddDialog projects={running} initial={projectId || ''} onClose={() => setAdding(false)} />}
    </div>
  );
}

function AddDialog({ projects, initial, onClose }: { projects: any[]; initial: string; onClose: () => void }) {
  const router = useRouter();
  const key = useRef(newKey());
  const [projectId, setProjectId] = useState(projects.some((item) => item.id === initial) ? initial : projects.length === 1 ? projects[0].id : '');
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true); setError('');
    try { router.push(`${SHORT_HOME}/${await wf.openShort(projectId, name.trim(), key.current)}`); } catch (failure: any) { setError(failure.message); setBusy(false); }
  };
  return (
    <Modal title="Thêm gói thầu" onClose={onClose} footer={<><button type="button" className="btn-neutral" onClick={onClose}>Đóng</button><button type="button" className="btn-primary disabled:opacity-50" disabled={busy || !projectId || !name.trim()} onClick={submit}>{busy ? 'Đang mở…' : 'Bắt đầu lập tờ trình'}</button></>}>
      <Labeled label="Dự án" required><select className="input-field" value={projectId} onChange={(event) => setProjectId(event.target.value)}><option value="">— Chọn dự án —</option>{projects.map((item) => <option key={item.id} value={item.id}>{item.tenDuAn}</option>)}</select></Labeled>
      <Labeled label="Tên gói thầu" required><input className="input-field" value={name} maxLength={300} onChange={(event) => setName(event.target.value)} /></Labeled>
      {error && <p role="alert" className="text-sm text-[#B42318]">{error}</p>}
    </Modal>
  );
}
