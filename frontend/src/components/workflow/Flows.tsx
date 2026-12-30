'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight } from 'lucide-react';
import toast from 'react-hot-toast';
import { displayDate } from '@/lib/display-date';
import { wf } from '@/lib/workflow-api';
import { Issue } from '@/lib/workflow-types';
import { Check, Empty, IssueList, Labeled, Loading, Modal, ReasonDialog } from './ui';

const href = (id: string, tab?: string) => `/dashboard/quan-ly/quy-trinh/${id}${tab ? `?tab=${tab}` : ''}`;

/** Hai luồng gói thầu, xếp theo thứ tự làm việc: từng giai đoạn sửa bước, mẫu Word và tệp đính kèm ở đâu. */
export function Flows({ can, onOther }: { can: (key: string) => boolean; onOther: () => void }) {
  const router = useRouter();
  const [flows, setFlows] = useState<any[] | null>(null);
  const [enabling, setEnabling] = useState<any>(null);
  const [stopping, setStopping] = useState<any>(null);
  const [busy, setBusy] = useState('');
  const load = useCallback(() => wf.flows().then(setFlows).catch((error) => { toast.error(error.message); setFlows([]); }), []);
  useEffect(() => { load(); }, [load]);
  const mayEnable = ['workflow:publish', 'workflow:design', 'template:manage'].every(can);
  const mayPrepare = can('workflow:design') && can('template:manage');
  const enable = async (flow: any) => {
    if (flow.questions.length || flow.choices.length) { setEnabling(flow); return; }
    setBusy(flow.code);
    try { await wf.enableFlow(flow.code, {}); toast.success(`Đã bật luồng ${flow.title}`); await load(); } catch (error: any) { toast.error(error.message); } finally { setBusy(''); }
  };
  const prepare = async (stage: any) => {
    setBusy(stage.caseType);
    try {
      await wf.importPresets([stage.preset], false);
      const made = (await wf.workflows()).find((item) => item.code === stage.preset);
      if (made) router.push(href(made.id));
    } catch (error: any) { toast.error(error.message); } finally { setBusy(''); }
  };
  if (!flows) return <Loading />;
  if (!flows.length) return <Empty>Không tải được danh sách luồng.</Empty>;
  return (
    <div className="space-y-5">
      {flows.map((flow) => (
        <section key={flow.code} aria-label={flow.title} className="surface-card">
          <div className="flex flex-wrap items-center gap-3 border-b px-5 py-4">
            <div className="mr-auto min-w-0"><h2 className="text-lg font-semibold">{flow.title}</h2><p className="text-sm text-[#667085]">{flow.complete ? 'Người dùng đang lập hồ sơ theo các quy trình dưới đây.' : flow.ready ? 'Mới bật một phần. Bật nốt để cả luồng theo quy trình sửa được.' : flow.code === 'DUOI_100TR' ? 'Chưa bật nên người dùng chưa lập được hồ sơ.' : 'Chưa bật. Người dùng đang lập bằng biểu mẫu có sẵn, chưa theo mẫu và bước sửa ở đây.'}</p></div>
            {!flow.complete && mayEnable && <button type="button" className="btn-primary disabled:opacity-50" disabled={!!busy} onClick={() => enable(flow)}>{busy === flow.code ? 'Đang bật…' : 'Bật luồng này'}</button>}
            {flow.ready && can('workflow:publish') && <button type="button" className="btn-neutral" onClick={() => setStopping(flow)}>Tạm dừng mở hồ sơ mới</button>}
          </div>
          <ul className="divide-y">{flow.stages.map((stage: any, index: number) => (
            <li key={stage.caseType} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3">
              <div className="min-w-0 flex-1 basis-64">
                {stage.group && stage.group !== flow.stages[index - 1]?.group && stage.group !== stage.title && <p className="text-xs font-semibold text-[#667085]">{stage.group}</p>}
                <p className="font-medium">{stage.title}</p>
                <p className="text-sm text-[#667085]">{stage.workflow ? `${stage.workflow.steps} bước` : 'Có sẵn, chưa tạo bản sửa'}{stage.active ? ` · đang dùng bản ${stage.active.version}, từ ${displayDate(stage.active.publishedAt)}` : ''}</p>
              </div>
              <span className={stage.changed ? 'status-pending' : stage.open ? 'status-approved' : 'status-neutral'}>{stage.changed ? 'Có sửa đổi chưa áp dụng' : stage.open ? 'Đang dùng' : 'Chưa bật'}</span>
              {stage.workflow ? <span className="flex flex-wrap gap-2"><Link className="btn-neutral" href={href(stage.workflow.id, 'documents')} aria-label={`Sửa mẫu Word: ${stage.title}`}>Mẫu Word</Link><Link className="btn-secondary" href={href(stage.workflow.id)} aria-label={`Sửa quy trình: ${stage.title}`}>Sửa bước và tệp<ArrowRight className="h-4 w-4" /></Link></span>
                : mayPrepare && <button type="button" className="btn-neutral disabled:opacity-50" disabled={!!busy} onClick={() => prepare(stage)} aria-label={`Sửa trước khi bật: ${stage.title}`}>{busy === stage.caseType ? 'Đang tạo…' : 'Sửa trước khi bật'}</button>}
            </li>
          ))}</ul>
        </section>
      ))}
      <p className="text-sm text-[#667085]">Cần quy trình riêng cho một dự án hoặc loại hồ sơ khác? Tạo ở <button type="button" className="font-semibold text-primary-800 underline" onClick={onOther}>Mọi quy trình</button>.</p>
      {enabling && <EnableDialog flow={enabling} onClose={() => setEnabling(null)} onDone={() => { setEnabling(null); load(); }} />}
      {stopping && <ReasonDialog title={`Tạm dừng ${stopping.title}`} confirm="Tạm dừng" danger onClose={() => setStopping(null)} onConfirm={async (reason) => { try { await wf.disableFlow(stopping.code, reason); toast.success('Đã tạm dừng mở hồ sơ mới'); setStopping(null); await load(); } catch (error: any) { toast.error(error.message); } }}><p className="text-sm">Hồ sơ đang làm vẫn đi tiếp tới hết. Chỉ không mở thêm được hồ sơ mới theo quy trình này.</p></ReasonDialog>}
    </div>
  );
}

/** Bật luồng cần người có thẩm quyền trả lời các câu còn chờ và xem các nội dung mẫu đang viết sẵn. */
function EnableDialog({ flow, onClose, onDone }: { flow: any; onClose: () => void; onDone: () => void }) {
  const [direct, setDirect] = useState('');
  const [decisions, setDecisions] = useState<Record<string, string>>({});
  const [review, setReview] = useState<{ reviewed: string; items: any[] } | null>(null);
  const [seen, setSeen] = useState(false);
  const reviewBox = useRef<HTMLElement>(null);
  // Phần này hiện ra ở cuối hộp: đưa tới đó để người bấm biết còn việc gì.
  useEffect(() => { if (review) reviewBox.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }); }, [review]);
  const [issues, setIssues] = useState<Issue[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true); setError(''); setIssues([]);
    try {
      await wf.enableFlow(flow.code, { decisions, direct, ...(review && seen ? { reviewed: review.reviewed } : {}) });
      toast.success(`Đã bật luồng ${flow.title}`); onDone();
    } catch (failure: any) {
      if (failure.code === 'FIXED_CONTENT_REVIEW') { setReview(failure.details); setSeen(false); }
      else { setError(failure.message); setIssues(failure.issues || []); }
    } finally { setBusy(false); }
  };
  const answered = (!flow.choices.length || direct) && flow.questions.every((item: any) => decisions[item.id]?.trim());
  const groups = (review?.items || []).reduce((all: Record<string, any[]>, item) => { const key = `${item.workflow} · ${item.title}`; (all[key] ??= []).push(item); return all; }, {});
  return (
    <Modal wide title={`Bật luồng ${flow.title}`} onClose={onClose} footer={<><button type="button" className="btn-neutral" onClick={onClose}>Đóng</button><button type="button" className="btn-primary disabled:opacity-50" disabled={busy || !answered || (!!review && !seen)} onClick={submit}>{busy ? 'Đang bật, có thể mất một lúc…' : review ? 'Đồng ý và bật' : 'Tiếp tục'}</button></>}>
      <p className="text-sm">Bật xong, hồ sơ mới đi theo mẫu và bước bạn sửa ở đây. Hồ sơ đang làm dở vẫn làm tiếp như cũ, trong cùng một danh sách. Câu trả lời dưới đây được ghi tên bạn và ngày xác nhận.</p>
      {flow.choices.length > 0 && <fieldset className="space-y-2"><legend className="mb-1 text-sm font-medium">Chỉ định thầu làm theo cách nào? <span className="text-[#B42318]" aria-hidden>*</span></legend>{flow.choices.map((choice: any) => <label key={choice.code} className={`flex cursor-pointer gap-3 rounded-md border p-3 text-sm ${direct === choice.code ? 'border-primary-700 bg-primary-100' : ''}`}><input type="radio" name="cach-chi-dinh" className="mt-1 accent-[#8b1e24]" checked={direct === choice.code} onChange={() => setDirect(choice.code)} /><span><span className="block font-medium">{choice.title}</span><span className="text-[#667085]">{choice.description}</span></span></label>)}</fieldset>}
      {flow.questions.map((item: any) => <Labeled key={item.id} label={item.question} required><textarea className="input-field" rows={2} value={decisions[item.id] || ''} onChange={(event) => setDecisions({ ...decisions, [item.id]: event.target.value })} /></Labeled>)}
      {review && <section ref={reviewBox} aria-label="Nội dung viết sẵn trong mẫu" className="rounded-md border border-[#E4C77B] bg-[#FFF8E6] p-4">
        <h3 className="font-semibold">Mẫu đang viết sẵn {review.items.length} nội dung, hãy xem trước khi bật</h3>
        <p className="mt-1 text-sm">Các chữ này in nguyên vào mọi hồ sơ. Chỗ nào sai thì mở mẫu để sửa trước.</p>
        <div className="mt-3 max-h-72 space-y-3 overflow-y-auto">{Object.entries(groups).map(([title, items]) => <div key={title}><p className="text-sm font-medium">{title} <Link className="ml-1 font-semibold text-primary-800 underline" target="_blank" href={href(items[0].workflowId, 'documents')}>Mở mẫu</Link></p><ul className="ml-5 list-disc text-sm">{items.map((item, index) => <li key={index}>{item.message}</li>)}</ul></div>)}</div>
        <div className="mt-3"><Check label="Tôi đã xem và chấp nhận các nội dung này" checked={seen} onChange={setSeen} /></div>
      </section>}
      {error && <div role="alert" className="text-sm text-[#B42318]"><p>{error}</p><IssueList issues={issues} /></div>}
    </Modal>
  );
}
