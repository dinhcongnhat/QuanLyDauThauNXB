'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { CheckCircle2, Circle, CircleDot, Download, Eye, Lock, MinusCircle, PencilLine, RotateCcw, Trash2, Upload } from 'lucide-react';
import toast from 'react-hot-toast';
import { displayDate } from '@/lib/display-date';
import { newKey, saveFile, wf } from '@/lib/workflow-api';
import { ACTION_LABELS, CASE_STATUS, CASE_TYPE_LABELS, columnsOf, FieldDef, Issue, STEP_TYPE_LABELS, StepType } from '@/lib/workflow-types';
import { Check, Empty, FilePreview, IssueList, Labeled, Loading, Modal, ReasonDialog, Tabs } from '@/components/workflow/ui';
import { fill, LivePreview } from '@/components/LivePreview';
import { displayValue, ValueInput } from '@/components/workflow/ValueInput';
import { WordEditor } from '@/components/workflow/WordEditor';
import { caseHref } from '@/components/MyWork';
import { accessOf, FULL_HOME } from '@/lib/access';
import { SHORT_HOME } from '@/lib/procurement';
import { useAuthStore } from '@/lib/store';
import type { User } from '@/lib/types';

type Action = { action: string; label: string; needsNote?: boolean; needsRecipient?: string };
const STEP_ICON: Record<string, any> = { DONE: CheckCircle2, ACTIVE: CircleDot, SKIPPED: MinusCircle, PASSED: CheckCircle2, LOCKED: Lock };
const STEP_STATUS: Record<string, string> = { DONE: 'Đã xong', ACTIVE: 'Đang làm', SKIPPED: 'Không áp dụng', PASSED: 'Đã qua', LOCKED: 'Chưa mở' };
const DANGER = new Set(['REJECT', 'CANCEL', 'RETURN']);

const canOpenBack = (user: User, caseType: string) => { const access = accessOf(user); return !access.admin && (caseType === 'SHORT' ? access.short : access.full); };

export default function WorkflowCasePage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuthStore();
  const [view, setView] = useState<any>(null);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState('');
  const [changes, setChanges] = useState<Record<string, any>>({});
  const [issues, setIssues] = useState<Issue[]>([]);
  const [tab, setTab] = useState<'work' | 'files' | 'history'>('work');
  const [action, setAction] = useState<Action | null>(null);
  const [preview, setPreview] = useState<{ title: string; url: string; note?: string } | null>(null);
  const [dialog, setDialog] = useState<'resync' | 'upgrade' | null>(null);
  const [removing, setRemoving] = useState<any>(null);
  const [editing, setEditing] = useState<any>(null);
  const [resetting, setResetting] = useState<any>(null);
  const [adjusting, setAdjusting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState(false);
  const dirty = Object.keys(changes).length > 0;

  const load = useCallback(async () => {
    try { const next = await wf.current(id); setView(next); setIssues([]); setConflict(false); return next; } catch (failure: any) { setError(failure.message); return null; }
  }, [id]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    const guard = (event: MouseEvent) => {
      const link = (event.target as HTMLElement).closest?.('a[href]') as HTMLAnchorElement | null;
      if (link && link.target !== '_blank' && !window.confirm('Bạn có thay đổi chưa lưu. Rời trang và bỏ thay đổi?')) { event.preventDefault(); event.stopPropagation(); }
    };
    window.addEventListener('beforeunload', warn);
    document.addEventListener('click', guard, true);
    return () => { window.removeEventListener('beforeunload', warn); document.removeEventListener('click', guard, true); };
  }, [dirty]);

  const step = useMemo(() => view?.steps.find((item: any) => item.key === (selected || view.activeStep)) || view?.steps[0], [view, selected]);
  const fail = (failure: any) => {
    setIssues(failure.issues?.length ? failure.issues : [{ message: failure.message, fieldKey: failure.fieldKey, level: 'error' }]);
    if (failure.status === 409) setConflict(true);
    toast.error(failure.message);
  };
  const run = async (work: () => Promise<any>, done?: string) => {
    setBusy(true);
    try { const result = await work(); await load(); if (done) toast.success(done); return result ?? true; } catch (failure) { fail(failure); return null; } finally { setBusy(false); }
  };
  const save = async () => {
    if (!dirty) return view.revision;
    const saved = view.status === 'IN_REVIEW'
      ? await wf.act(id, view.revision, newKey(), { action: 'UPDATE_FORM', stepKey: view.task.stepKey, bundleRevisionId: view.task.bundleRevisionId, changes })
      : await wf.saveData(id, view.revision, changes);
    // Lấy lại hồ sơ trước khi bỏ bản đang gõ: thao tác sau đó có lỗi thì ô nhập vẫn hiện đúng dữ liệu đã lưu.
    const fresh = await wf.current(id).catch(() => null);
    if (fresh) { setView(fresh); setChanges({}); }
    return fresh?.revision ?? saved.revision;
  };

  /** Mở văn bản để sửa tay. Chưa dựng hoặc dữ liệu vừa đổi thì dựng lại trước, để không sửa trên bản cũ. */
  const openEditor = async (document: any) => {
    const current = view.artifacts.find((item: any) => item.code === document.code);
    if (current && !document.stale && !dirty) { setEditing(current); return; }
    const fresh = await run(async () => { const revision = await save(); await wf.render(id, revision, { stepKey: step.key }); return wf.current(id); });
    const made = fresh?.artifacts?.find((item: any) => item.code === document.code);
    if (made) setEditing(made);
  };
  const back = view?.caseType === 'SHORT' ? `${SHORT_HOME}?project=${view.projectId || ''}` : view?.workspace === 'INVESTOR' && view.projectId ? `${FULL_HOME}?project=${view.projectId}` : '';

  if (error) return <div role="alert" className="surface-card p-8 text-center"><p>{error}</p><Link href="/dashboard" className="btn-secondary mt-4">Về Tổng quan</Link></div>;
  if (!view) return <Loading />;
  const editable = step?.fields.some((item: any) => item.editable) && (view.status !== 'CANCELLED' && view.status !== 'COMPLETED');
  const open = ['DRAFT', 'IN_PROGRESS', 'REWORK'].includes(view.status);
  const mine = user?.id === view.createdBy;
  const liveDocuments = documentsBeside(view, step);
  // Bước duyệt không có ô nhập thì dành cả chiều ngang cho văn bản.
  const reading = liveDocuments.length > 0 && !step.fields.length && !step.attachments.length && !step.documents.length;

  return (
    <div className="space-y-5">
      <header className="surface-card p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            {back && user && canOpenBack(user, view.caseType) && <Link href={back} className="text-sm font-semibold text-primary-800 hover:underline">← Các gói thầu của dự án</Link>}
            <h1 className="text-heading font-bold">{view.title}</h1>
            <p className="mt-1 text-sm text-[#667085]">{CASE_TYPE_LABELS[view.caseType] || 'Loại riêng'}{view.project?.tenDuAn ? ` · ${view.project.tenDuAn}` : ''} · {view.authorName} lập · quy trình v{view.releaseVersion}{view.attempt > 1 ? ` · lần ${view.attempt}` : ''}{view.cycle > 1 ? ` · đợt ${view.cycle}` : ''}</p>
            {view.source && <p className="mt-1 text-sm">Nguồn: <strong>{view.source.title}</strong>{view.source.row ? ` · ${view.source.row}` : ''} (đã duyệt)</p>}
            {view.task && <p className="mt-1 text-sm">{view.task.sender} đã gửi · đang chờ <strong>{view.task.assignee}</strong> xử lý{view.task.afterReject ? ' sau khi bị từ chối ở vòng cuối' : ''}</p>}
          </div>
          <span className={CASE_STATUS[view.status]?.cls}>{view.outcome === 'FAILED' ? 'Kết thúc không thành công' : CASE_STATUS[view.status]?.label}</span>
        </div>
        <div className="mt-3 flex flex-wrap gap-2 empty:hidden">
          {view.canAdjust && <button type="button" className="btn-secondary" onClick={() => setAdjusting(true)}><PencilLine className="h-4 w-4" />Lập bản điều chỉnh</button>}
          {view.adjustment && <Link className="btn-neutral" href={caseHref({ id: view.adjustment.id, caseType: view.caseType })}>Mở bản điều chỉnh ({CASE_STATUS[view.adjustment.status]?.label})</Link>}
          {view.adjustsId && <Link className="btn-neutral" href={caseHref({ id: view.adjustsId, caseType: view.caseType })}>Mở bản gốc đã duyệt</Link>}
          {open && mine && view.source && <button type="button" className="btn-neutral" onClick={() => setDialog('resync')}>So với nguồn</button>}
          {open && (user?.role === 'ADMIN' || user?.permissions?.includes('workflow:publish')) && <button type="button" className="btn-neutral" onClick={() => setDialog('upgrade')}>Nâng cấp quy trình</button>}
        </div>
      </header>

      {conflict && <div role="alert" className="rounded-md border border-[#9A6700] bg-[#FFF8E6] p-3 text-sm">Hồ sơ vừa được cập nhật ở nơi khác. Các ô bạn đã sửa vẫn giữ nguyên. <button type="button" className="font-semibold underline" onClick={load}>Tải bản mới rồi thử lại</button></div>}
      {view.blocked && <div role="alert" className="rounded-md border border-[#B42318] bg-[#FEF3F2] p-3 text-sm text-[#B42318]">Chưa xác định được bước tiếp theo: {view.blocked.message}</div>}

      <Tabs value={tab} onChange={setTab} items={[['work', 'Nội dung'], ['files', 'Văn bản và tệp', view.artifacts.length], ['history', 'Lịch sử']]} />

      {tab === 'work' && (
        <div className="space-y-4">
          <nav aria-label="Các bước" className="surface-card overflow-x-auto p-2">
            <ol className="flex min-w-max gap-1">{view.steps.map((item: any) => {
              const Icon = STEP_ICON[item.status] || Circle;
              return (
                <li key={item.key} className="flex-1"><button type="button" aria-current={item.key === step.key ? 'step' : undefined} onClick={() => setSelected(item.key)} className={`flex h-full w-full min-w-36 max-w-64 gap-2 rounded-md px-3 py-2 text-left text-sm ${item.key === step.key ? 'bg-primary-100' : 'hover:bg-[#F7F7F8]'}`}>
                  <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${item.status === 'DONE' ? 'text-[#287A4B]' : item.status === 'ACTIVE' ? 'text-primary-700' : 'text-[#98A2B3]'}`} />
                  <span><span className="font-medium">{item.title}</span><span className="block text-xs text-[#667085]">{STEP_STATUS[item.status]}{item.status === 'SKIPPED' && item.reason ? `: ${item.reason}` : ''}</span></span>
                </button></li>
              );
            })}</ol>
          </nav>
          <div className={reading ? 'space-y-4' : liveDocuments.length ? 'grid gap-4 xl:grid-cols-2' : ''}>
          <section className="surface-card space-y-5 p-5" aria-label={step.title}>
            <div><h2 className="text-lg font-semibold">{step.title}</h2><p className="text-sm text-[#667085]">{STEP_TYPE_LABELS[step.type as StepType]} · {STEP_STATUS[step.status]}{step.reason ? ` · ${step.reason}` : ''}</p>{(step.help || reading) && <p className="mt-1 text-sm">{step.help || (view.status === 'REWORK' ? 'Hồ sơ đang ở chỗ người lập. Bấm vào bước đã xong ở trên để sửa, rồi trình lại ở cuối trang.' : 'Đọc các văn bản bên dưới rồi chọn thao tác ở cuối trang.')}</p>}</div>
            {issues.length > 0 && <div role="alert" className="rounded-md bg-[#FEF3F2] p-3"><IssueList issues={issues} onSelect={(issue) => { const target = view.steps.find((item: any) => item.key === issue.stepKey || item.fields.some((field: any) => field.key === issue.fieldKey)); if (target) setSelected(target.key); setTimeout(() => document.getElementById(`truong-${issue.fieldKey}`)?.focus(), 50); }} /></div>}
            {fieldGroups(step.fields, view.fields).map(([group, items]) => (
              <div key={group || 'chung'} role={group ? 'group' : undefined} aria-label={group || undefined} className="space-y-3">
                {group && group !== step.title && <h3 className="border-b pb-1.5 font-semibold">{group}</h3>}
                <div className={`grid gap-4 ${liveDocuments.length ? 'md:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2' : 'md:grid-cols-2'}`}>
                  {items.map((item: any) => {
                    const field: FieldDef = view.fields[item.key];
                    const wide = ['table', 'list', 'textarea', 'file'].includes(field.type);
                    const value = item.key in changes ? changes[item.key] : view.data[item.key];
                    return (
                      <div key={item.key} {...fill(item.key)} className={wide ? 'md:col-span-2 xl:col-span-1 2xl:col-span-2' : ''}>
                        <label htmlFor={`truong-${item.key}`} className={item.editable && field.type === 'list' && /canCu/i.test(item.key) ? 'sr-only' : 'mb-1 block text-sm font-medium text-[#344054]'}>{field.label}{item.required && <span className="text-[#B42318]"> *</span>}{field.unit ? ` (${field.unit})` : ''}</label>
                        {field.type === 'file' ? <FileBox view={view} step={step} code={item.key} accept={field.options?.map((option) => option.code) || ['docx']} open={open && step.editable} busy={busy} onUpload={(file) => run(async () => wf.upload(id, await save(), item.key, file), 'Đã nộp tệp')} onPreview={setPreview} />
                          : item.editable ? <ValueInput id={`truong-${item.key}`} field={field} value={value} disabled={busy} invalid={issues.some((issue) => issue.fieldKey === item.key)} onChange={(next) => setChanges((old) => ({ ...old, [item.key]: next }))} />
                          : field.type === 'table' ? <TableView field={field} rows={value || []} /> : <p id={`truong-${item.key}`} tabIndex={-1} className="min-h-10 whitespace-pre-wrap rounded-md bg-[#F7F7F8] px-3 py-2 text-sm">{displayValue(field, value)}</p>}
                        {field.help && <p className="mt-1 text-xs text-[#667085]">{field.help}</p>}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
            {step.attachments.length > 0 && <div className="space-y-3"><h3 className="font-semibold">Tệp cần nộp</h3>{step.attachments.map((item: any) => (
              <div key={item.code}><p className="text-sm font-medium">{item.label}{item.required && <span className="text-[#B42318]"> *</span>}<span className="font-normal text-[#667085]"> · nhận {item.accept.join(', ')}{item.multiple ? ' · nhiều tệp' : ''}</span></p>
                <FileBox view={view} step={step} code={item.code} accept={item.accept} open={item.open} busy={busy} onUpload={(file) => run(async () => wf.upload(id, await save(), item.code, file), 'Đã nộp tệp')} onPreview={setPreview} onRemove={item.open ? setRemoving : undefined} onEdit={item.open ? setEditing : undefined} /></div>
            ))}</div>}
            {step.documents.length > 0 && <div className="space-y-2"><h3 className="font-semibold">Văn bản sinh từ bước này</h3>{step.documents.map((document: any) => {
              const artifact = view.artifacts.find((item: any) => item.code === document.code);
              const mayEdit = open && document.editable;
              const custom = artifact && (artifact.manualEdits > 0 || artifact.replaced);
              return (
                <div key={document.code} className="space-y-2 rounded-md border px-3 py-2 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="min-w-0 flex-1 basis-52 font-medium">{document.title}<FileMarks artifact={artifact} /><span className="block text-xs font-normal text-[#667085]">{artifact ? (document.stale ? (artifact.replaced ? 'Biểu mẫu đã đổi sau khi thay tệp. Tải lại tệp đúng hoặc tạo lại từ mẫu' : 'Dữ liệu đã đổi, văn bản sẽ được dựng lại khi hoàn thành hoặc trình') : 'Đã lưu') : 'Chưa dựng'}</span></span>
                    <button type="button" className="btn-neutral" disabled={dirty} title={dirty ? 'Lưu trước khi xem' : undefined} onClick={() => setPreview(artifact && !document.stale ? { title: document.title, url: `/v2/artifacts/${artifact.id}/download?format=pdf` } : { title: document.title, url: `/v2/cases/${id}/preview/${document.code}?format=pdf`, note: 'Bản nháp, chưa lưu vào hồ sơ.' })}><Eye className="h-4 w-4" />Xem</button>
                    {mayEdit && !(document.stale && artifact?.replaced) && <button type="button" className="btn-neutral" disabled={busy} aria-label={`Sửa trên văn bản: ${document.title}`} onClick={() => openEditor(document)}><PencilLine className="h-4 w-4" />Sửa trên văn bản</button>}
                    {artifact && !document.stale && <button type="button" className="btn-neutral" onClick={() => saveFile(`/v2/artifacts/${artifact.id}/download`).catch(fail)}><Download className="h-4 w-4" />Tải Word</button>}
                  </div>
                  {mayEdit && <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                    <PickWord label="Thay bằng tệp Word của tôi" busy={busy} onPick={(file) => run(async () => wf.upload(id, await save(), document.code, file), 'Đã thay bằng tệp của bạn')} />
                    {custom && <button type="button" className="inline-flex items-center gap-1 font-semibold text-[#475467] hover:underline" disabled={busy} onClick={() => setResetting(document)}><RotateCcw className="h-4 w-4" />Tạo lại từ mẫu</button>}
                  </div>}
                  {artifact?.lostEdits?.length > 0 && <div role="status" className="rounded bg-[#FFF8E6] p-2 text-[#7A5200]"><p>Văn bản đã dựng lại vì biểu mẫu đổi. {artifact.lostEdits.length} chỗ sửa tay không còn khớp nên chưa đưa vào, cần sửa lại:</p><ul className="ml-5 list-disc">{artifact.lostEdits.slice(0, 5).map((item: any, index: number) => <li key={index}>{item.after ?? `Xóa đoạn “${item.before}”`}</li>)}</ul></div>}
                </div>
              );
            })}</div>}
          </section>
          {liveDocuments.length > 0 && <LiveDocuments key={step.key} caseId={id} view={view} documents={liveDocuments} changes={changes} reading={reading} />}
          </div>
        </div>
      )}
      {tab === 'files' && <FilesTab view={view} onPreview={setPreview} onError={fail} onEdit={setEditing} />}
      {tab === 'history' && <HistoryTab id={id} revision={view.revision} />}

      {(view.actions.length > 0 || editable) && (
        <div role="group" aria-label="Thao tác với hồ sơ" className="sticky bottom-3 z-20 flex flex-wrap items-center gap-2 rounded-xl border border-[#E4E7EC] bg-white/95 p-3 shadow-lg backdrop-blur">
          {view.actions.map((item: Action, index: number) => (
            <button key={item.action} type="button" disabled={busy} className={DANGER.has(item.action) ? 'btn-neutral !text-[#B42318]' : index === 0 ? 'btn-primary' : 'btn-secondary'} onClick={() => (item.action === 'COMPLETE' ? run(async () => { const revision = await save(); await wf.act(id, revision, newKey(), { action: 'COMPLETE', stepKey: view.activeStep }); setSelected(''); }, 'Đã hoàn thành bước') : setAction(item))}>{item.label}</button>
          ))}
          {editable && <button type="button" className="btn-neutral disabled:opacity-50" disabled={!dirty || busy} onClick={() => run(save, 'Đã lưu')}>{view.status === 'IN_REVIEW' ? 'Lưu chỉnh sửa thẩm định' : 'Lưu nháp'}</button>}
          {dirty && <span className="text-sm text-[#9A6700]">Có thay đổi chưa lưu</span>}
        </div>
      )}

      {action && <ActionDialog caseId={id} action={action} dirty={dirty} onClose={() => setAction(null)} onSubmit={async (extra) => {
        const done = await run(async () => { const revision = await save(); const fresh = revision === view.revision ? view : await wf.current(id); return wf.act(id, revision, extra.key, { action: action.action, stepKey: fresh.task?.stepKey || fresh.activeStep, bundleRevisionId: fresh.task?.bundleRevisionId, note: extra.note, recipientId: extra.recipientId }); }, `${action.label}: đã ghi nhận`);
        if (done) { setAction(null); setSelected(''); }
      }} />}
      {removing && <ReasonDialog title={`Gỡ tệp ${removing.fileName}`} confirm="Gỡ tệp" danger onClose={() => setRemoving(null)} onConfirm={async (reason) => { if (await run(async () => wf.removeFile(id, await save(), removing.id, reason), 'Đã gỡ tệp, bản cũ vẫn nằm trong lịch sử')) setRemoving(null); }} />}
      {resetting && <Modal title={`Tạo lại ${resetting.title}`} onClose={() => setResetting(null)} footer={<><button type="button" className="btn-neutral" onClick={() => setResetting(null)}>Đóng</button><button type="button" className="btn-danger" disabled={busy} onClick={async () => { if (await run(async () => wf.render(id, await save(), { stepKey: step.key, resetCode: resetting.code }), 'Đã tạo lại từ mẫu')) setResetting(null); }}>Bỏ phần sửa tay và tạo lại</button></>}><p className="text-sm">Văn bản sẽ được dựng lại từ mẫu và dữ liệu trên biểu mẫu. Bản đang sửa tay vẫn nằm trong lịch sử.</p></Modal>}
      {adjusting && <AdjustDialog view={view} onClose={() => setAdjusting(false)} />}
      {editing && <WordEditor key={editing.id} title={editing.title} saveLabel="Lưu bản sửa" load={() => wf.fileContent(id, editing.id)} onClose={() => setEditing(null)}
        banner={editing.kind === 'RENDERED' ? <p className="rounded-md bg-[#F3F7F9] p-3 text-sm">Chỉ sửa ở đây chữ của riêng văn bản này. Số tiền, ngày, tên đã có ô nhập thì sửa ở biểu mẫu để các văn bản khác cùng đổi.</p> : undefined}
        save={async (edits, note) => { const saved = await wf.editFile(id, view.revision, editing.id, edits, note || undefined).catch((failure) => { if (failure.status === 409) setConflict(true); throw failure; }); if (saved) { setEditing(null); toast.success('Đã lưu bản sửa'); await load(); } }} />}
      {dialog === 'resync' && <ResyncDialog view={view} onClose={() => setDialog(null)} onDone={() => { setDialog(null); load(); }} />}
      {dialog === 'upgrade' && <UpgradeDialog view={view} onClose={() => setDialog(null)} onDone={() => { setDialog(null); setSelected(''); load(); }} />}
      {preview && <FilePreview key={preview.url} {...preview} onClose={() => setPreview(null)} />}
    </div>
  );
}

/** Bước lập văn bản xem văn bản của chính nó; bước duyệt xem các văn bản đã lập trước đó. */
function documentsBeside(view: any, step: any): Array<{ code: string; title: string }> {
  if (step.documents.length) return step.documents;
  if (!['REVIEW', 'APPROVAL'].includes(step.type)) return [];
  return view.steps.slice(0, view.steps.indexOf(step)).filter((item: any) => item.status !== 'SKIPPED').flatMap((item: any) => item.documents);
}

function fieldGroups(items: any[], fields: Record<string, FieldDef>): Array<[string, any[]]> {
  const groups = new Map<string, any[]>();
  for (const item of items) { const group = fields[item.key].group || ''; groups.set(group, [...(groups.get(group) || []), item]); }
  return groups.size > 1 ? [...groups] : [['', items]];
}

function LiveDocuments({ caseId, view, documents, changes, reading }: { reading: boolean; caseId: string; view: any; documents: Array<{ code: string; title: string }>; changes: Record<string, any> }) {
  const [code, setCode] = useState(documents[0].code);
  const active = documents.find((item) => item.code === code) || documents[0];
  return (
    <aside aria-label="Xem trước văn bản" className="surface-card flex h-[70vh] flex-col overflow-hidden xl:sticky xl:top-4 xl:h-[calc(100vh-10.5rem)]">
      <div className="shrink-0 border-b px-4 pt-3">
        <h2 className="pb-2 font-semibold">{documents.length === 1 ? active.title : 'Xem trước văn bản'}</h2>
        {documents.length > 1 && <Tabs value={active.code} onChange={setCode} items={documents.map((item) => [item.code, item.title] as [string, string])} />}
      </div>
      <div className="min-h-0 flex-1"><LivePreview key={active.code} reading={reading} load={() => wf.live(caseId, active.code, changes)} dataKey={`${view.revision}:${JSON.stringify(changes)}`} labelOf={(key) => { const [field, column] = key.split('.'); return column ? view.fields[field]?.columns?.[column]?.label : view.fields[field]?.label; }} /></div>
    </aside>
  );
}

function TableView({ field, rows }: { field: FieldDef; rows: any[] }) {
  const columns = columnsOf(field);
  return rows.length ? (
    <div className="overflow-x-auto rounded-md border"><table className="w-full text-sm"><thead><tr><th className="px-3 py-2 text-left">STT</th>{columns.map((column) => <th key={column.key} className="px-3 py-2 text-left">{column.label}</th>)}</tr></thead>
      <tbody>{rows.map((row, index) => <tr key={row.id}><td className="px-3 py-2">{index + 1}</td>{columns.map((column) => <td key={column.key} className="px-3 py-2">{displayValue(column, row[column.key])}</td>)}</tr>)}</tbody></table></div>
  ) : <p className="text-sm text-[#667085]">Chưa có dữ liệu.</p>;
}

/** Cho biết văn bản không còn đúng nguyên bản hệ thống dựng ra. */
function FileMarks({ artifact }: { artifact?: any }) {
  if (!artifact) return null;
  return <>{artifact.replaced && <span className="ml-2 rounded bg-[#F3F7F9] px-1.5 py-0.5 text-xs font-medium text-[#2F4858]">Tệp thay thế</span>}{artifact.manualEdits > 0 && <span className="ml-2 rounded bg-[#FFF8E6] px-1.5 py-0.5 text-xs font-medium text-[#7A5200]">Đã sửa tay {artifact.manualEdits} chỗ</span>}</>;
}

function PickWord({ label, busy, onPick }: { label: string; busy: boolean; onPick: (file: File) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return <><input ref={input} type="file" accept=".docx" className="hidden" aria-label={label} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file) onPick(file); }} /><button type="button" className="inline-flex items-center gap-1 font-semibold text-[#475467] hover:underline" disabled={busy} onClick={() => input.current?.click()}><Upload className="h-4 w-4" />{label}</button></>;
}

function AdjustDialog({ view, onClose }: { view: any; onClose: () => void }) {
  const router = useRouter();
  const key = useRef(newKey());
  return <ReasonDialog title="Lập bản điều chỉnh" label="Lý do điều chỉnh" confirm="Lập bản điều chỉnh" onClose={onClose} onConfirm={async (reason) => { try { const created = await wf.createCase({ workspace: view.workspace, caseType: view.caseType, adjustsId: view.id, reason }, key.current); router.push(caseHref({ id: created.id, caseType: view.caseType })); } catch (failure: any) { toast.error(failure.message); } }}><p className="text-sm">Bản đã duyệt giữ nguyên. Hệ thống mở một hồ sơ mới chép sẵn dữ liệu để bạn sửa rồi trình duyệt lại.</p></ReasonDialog>;
}

function FileBox({ view, code, accept, open, busy, onUpload, onPreview, onRemove, onEdit }: { view: any; step: any; code: string; accept: string[]; open: boolean; busy: boolean; onUpload: (file: File) => void; onPreview: (value: any) => void; onRemove?: (artifact: any) => void; onEdit?: (artifact: any) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const files = view.artifacts.filter((item: any) => item.code === code);
  return (
    <div className="mt-1 space-y-2">
      {files.map((file: any) => (
        <div key={file.id} className="flex flex-wrap items-center gap-3 rounded-md border px-3 py-2 text-sm">
          <span className="min-w-0 flex-1 truncate">{file.fileName}<FileMarks artifact={file} /></span>
          {/\.docx$/i.test(file.fileName) || /\.pdf$/i.test(file.fileName) ? <button type="button" className="text-primary-800" onClick={() => onPreview({ title: file.fileName, url: `/v2/artifacts/${file.id}/download?format=pdf` })}>Xem</button> : null}
          {onEdit && /\.docx$/i.test(file.fileName) && <button type="button" className="text-primary-800" onClick={() => onEdit(file)}>Sửa trên văn bản</button>}
          <button type="button" className="text-primary-800" onClick={() => saveFile(`/v2/artifacts/${file.id}/download`).catch((error) => toast.error(error.message))}>Tải về</button>
          {onRemove && <button type="button" aria-label={`Gỡ ${file.fileName}`} className="text-[#B42318]" onClick={() => onRemove(file)}><Trash2 className="h-4 w-4" /></button>}
        </div>
      ))}
      {open && <><input ref={input} type="file" className="hidden" accept={accept.map((item) => `.${item}`).join(',')} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file) onUpload(file); }} />
        <button id={`truong-${code}`} type="button" className="btn-neutral" disabled={busy} onClick={() => input.current?.click()}><Upload className="h-4 w-4" />{files.length ? 'Nộp tệp khác' : 'Chọn tệp'}</button></>}
      {!open && !files.length && <p className="text-sm text-[#667085]">Chưa có tệp.</p>}
    </div>
  );
}

function FilesTab({ view, onPreview, onError, onEdit }: { view: any; onPreview: (value: any) => void; onError: (error: any) => void; onEdit: (artifact: any) => void }) {
  const opened = ['DRAFT', 'IN_PROGRESS', 'REWORK'].includes(view.status);
  const editable = new Set(view.steps.flatMap((step: any) => [...step.documents.filter((item: any) => item.editable && !item.stale), ...step.attachments.filter((item: any) => item.open)].map((item: any) => item.code)));
  if (!view.artifacts.length) return <Empty>Hồ sơ chưa có văn bản hoặc tệp nào.</Empty>;
  return (
    <div className="surface-card overflow-x-auto"><table className="w-full min-w-[640px] text-sm"><thead><tr>{['Tên', 'Tệp', 'Loại', 'Ngày', ''].map((label) => <th key={label} className="px-4 py-2.5 text-left">{label}</th>)}</tr></thead>
      <tbody>{view.artifacts.map((item: any) => (
        <tr key={item.id}><td className="px-4 py-2.5 font-medium">{item.title}<FileMarks artifact={item} /></td><td className="px-4 py-2.5">{item.fileName}</td><td className="px-4 py-2.5">{item.kind === 'RENDERED' ? 'Hệ thống dựng' : 'Người dùng nộp'}</td><td className="whitespace-nowrap px-4 py-2.5">{displayDate(item.createdAt, 'dd/MM/yyyy HH:mm')}</td>
          <td className="space-x-3 whitespace-nowrap px-4 py-2.5 text-right">{opened && editable.has(item.code) && /\.docx$/i.test(item.fileName) && <button type="button" className="font-semibold text-primary-800" onClick={() => onEdit(item)}>Sửa</button>}<button type="button" className="font-semibold text-primary-800" onClick={() => onPreview({ title: item.title, url: `/v2/artifacts/${item.id}/download?format=pdf` })}>Xem</button><button type="button" className="font-semibold text-primary-800" onClick={() => saveFile(`/v2/artifacts/${item.id}/download`).catch(onError)}>Tải về</button></td></tr>
      ))}</tbody></table></div>
  );
}

function HistoryTab({ id, revision }: { id: string; revision: number }) {
  const [data, setData] = useState<any>(null);
  useEffect(() => { wf.history(id).then(setData).catch((error) => { toast.error(error.message); setData({ events: [], related: [], children: [], artifacts: [] }); }); }, [id, revision]);
  if (!data) return <Loading />;
  const links = [...data.related.map((item: any) => ({ ...item, note: `Lần ${item.attempt}` })), ...data.children.map((item: any) => ({ ...item, note: 'Hồ sơ con' }))];
  return (
    <div className="space-y-4">
      {links.length > 0 && <div className="surface-card p-4"><h2 className="font-semibold">Hồ sơ liên quan</h2><ul className="mt-2 space-y-1 text-sm">{links.map((item) => <li key={item.id}><Link className="text-primary-800 underline" href={caseHref(item)}>{item.title}</Link> · {item.note} · {CASE_STATUS[item.status]?.label}</li>)}</ul></div>}
      <ol className="surface-card divide-y">{[...data.events].reverse().map((event: any) => (
        <li key={event.id} className="px-4 py-3 text-sm">
          <p><strong>{ACTION_LABELS[event.action] || event.action}</strong>{event.step ? ` · ${event.step}` : ''}{event.recipient ? ` → ${event.recipient}` : ''}</p>
          <p className="text-[#667085]">{event.actorName} · {displayDate(event.createdAt, 'dd/MM/yyyy HH:mm')}</p>
          {event.reason && <p className="mt-1 whitespace-pre-wrap">“{event.reason}”</p>}
          {event.document && <p className="mt-1 text-[#667085]">Văn bản: {event.document}</p>}
          {event.edits?.length > 0 && <details className="mt-1"><summary className="cursor-pointer font-medium text-[#475467]">{event.edits.length} chỗ đã sửa</summary><ul className="mt-1 space-y-1">{event.edits.map((edit: any, index: number) => <li key={index} className="rounded bg-[#F7F7F8] px-2 py-1">{edit.before !== null && <span className="block text-[#B42318] line-through">{edit.before || '(đoạn trống)'}</span>}{edit.after !== null && <span className="block text-[#287A4B]">{edit.after || '(đoạn trống)'}</span>}</li>)}</ul></details>}
          {event.fields.length > 0 && <p className="mt-1 text-[#667085]">Trường thay đổi: {event.fields.join(', ')}</p>}
        </li>
      ))}</ol>
    </div>
  );
}

function ActionDialog({ caseId, action, dirty, onClose, onSubmit }: { caseId: string; action: Action; dirty: boolean; onClose: () => void; onSubmit: (extra: { key: string; note?: string; recipientId?: string }) => Promise<void> }) {
  const key = useRef(newKey());
  const [people, setPeople] = useState<any[] | null>(null);
  const [recipientId, setRecipientId] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (action.needsRecipient) wf.recipients(caseId, action.needsRecipient).then((items) => { setPeople(items); if (items.length === 1) setRecipientId(items[0].id); }).catch((error) => { toast.error(error.message); setPeople([]); }); }, [caseId, action.needsRecipient]);
  const ready = (!action.needsNote || note.trim()) && (!action.needsRecipient || recipientId);
  return (
    <Modal title={action.label} onClose={onClose} footer={<><button type="button" className="btn-neutral" onClick={onClose}>Đóng</button><button type="button" disabled={!ready || busy} className={`${DANGER.has(action.action) ? 'btn-danger' : 'btn-primary'} disabled:opacity-50`} onClick={async () => { setBusy(true); await onSubmit({ key: key.current, note: note.trim() || undefined, recipientId: recipientId || undefined }); setBusy(false); }}>{busy ? 'Đang xử lý…' : action.label}</button></>}>
      {dirty && <p className="text-sm text-[#9A6700]">Các thay đổi chưa lưu sẽ được lưu trước khi thực hiện.</p>}
      {action.needsRecipient && (people === null ? <Loading /> : people.length ? <Labeled label="Người nhận" required><select className="input-field" value={recipientId} onChange={(event) => setRecipientId(event.target.value)}><option value="">— Chọn người nhận —</option>{people.map((person) => <option key={person.id} value={person.id}>{person.name}{person.position || person.department ? ` · ${[person.position, person.department].filter(Boolean).join(', ')}` : ''}</option>)}</select></Labeled> : <p role="alert" className="text-sm text-[#B42318]">Chưa có ai đủ quyền xử lý bước này. Liên hệ quản trị viên để cấp quyền.</p>)}
      <Labeled label={action.needsNote ? 'Lý do' : 'Ý kiến'} required={action.needsNote}><textarea className="input-field" rows={3} value={note} onChange={(event) => setNote(event.target.value)} /></Labeled>
    </Modal>
  );
}

function ResyncDialog({ view, onClose, onDone }: { view: any; onClose: () => void; onDone: () => void }) {
  const [changes, setChanges] = useState<any[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { wf.resync(view.id, view.revision, {}).then((result) => setChanges(result.changes)).catch((failure) => setError(failure.message)); }, [view.id, view.revision]);
  const show = (item: any, value: any) => { const field = view.fields[item.fieldKey]; return field.type === 'table' ? `${value?.length || 0} dòng` : displayValue(field, value); };
  if (error || !changes?.length) return <Modal title="So với nguồn" onClose={onClose}>{error ? <p role="alert" className="text-sm text-[#B42318]">{error}</p> : changes ? <p className="text-sm">Dữ liệu trong hồ sơ đang khớp với nguồn.</p> : <Loading />}</Modal>;
  return (
    <ReasonDialog title="So với nguồn" confirm="Nhận dữ liệu mới" onClose={onClose} onConfirm={async (reason) => { try { await wf.resync(view.id, view.revision, { apply: true, reason }); toast.success('Đã đồng bộ'); onDone(); } catch (failure: any) { toast.error(failure.message); } }}>
      <table className="w-full text-sm"><thead><tr><th className="px-2 py-1 text-left">Trường</th><th className="px-2 py-1 text-left">Trong hồ sơ</th><th className="px-2 py-1 text-left">Ở nguồn</th></tr></thead><tbody>{changes.map((item) => <tr key={item.fieldKey}><td className="px-2 py-1 font-medium">{item.label}</td><td className="px-2 py-1">{show(item, item.before)}</td><td className="px-2 py-1">{show(item, item.after)}</td></tr>)}</tbody></table>
    </ReasonDialog>
  );
}

function UpgradeDialog({ view, onClose, onDone }: { view: any; onClose: () => void; onDone: () => void }) {
  const [releases, setReleases] = useState<any[] | null>(null);
  const [releaseId, setReleaseId] = useState('');
  const [plan, setPlan] = useState<any>(null);
  const [error, setError] = useState('');
  const [accepted, setAccepted] = useState<string[]>([]);
  useEffect(() => {
    wf.workflows().then((items) => setReleases(items.filter((item) => item.caseType === view.caseType && item.workspace === view.workspace && (!item.projectId || item.projectId === view.projectId)).flatMap((item) => item.releases.map((release: any) => ({ id: release.id, label: `${item.title} · v${release.version}${item.project ? ' · riêng dự án' : ''}` }))).filter((item) => item.id !== view.releaseId))).catch((failure) => { setError(failure.message); setReleases([]); });
  }, [view]);
  const choose = async (value: string) => {
    setReleaseId(value); setPlan(null); setError(''); setAccepted([]);
    if (value) try { setPlan(await wf.upgradePreview(view.id, view.revision, value)); } catch (failure: any) { setError(failure.message); }
  };
  const ready = plan && !plan.blocked && !plan.noRecipient.length && plan.lost.every((item: any) => accepted.includes(item.fieldKey));
  const picker = <Labeled label="Bản quy trình mới"><select className="input-field" value={releaseId} onChange={(event) => choose(event.target.value)}><option value="">— Chọn bản phát hành —</option>{releases?.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></Labeled>;
  const report = plan && (
    <div className="space-y-3 text-sm">
      <p>Từ v{plan.from} sang v{plan.to}. Bước sau khi nâng cấp: <strong>{plan.currentStep || '—'}</strong>.</p>
      {plan.reopened.length > 0 && <p>Bước phải làm lại: {plan.reopened.join(', ')}</p>}
      {plan.changedDocuments.length > 0 && <p>Văn bản dùng mẫu khác: {plan.changedDocuments.join(', ')}</p>}
      {plan.droppedFiles.length > 0 && <p className="text-[#9A6700]">Tệp không còn chỗ trong bản mới, chỉ giữ trong lịch sử: {plan.droppedFiles.join(', ')}</p>}
      {plan.missing.length > 0 && <div><p className="font-medium">Cần bổ sung:</p><IssueList issues={plan.missing.map((item: any) => ({ ...item, level: 'warning' }))} /></div>}
      {plan.noRecipient.length > 0 && <p role="alert" className="text-[#B42318]">Chưa có người xử lý bước: {plan.noRecipient.join(', ')}</p>}
      {plan.blocked && <p role="alert" className="text-[#B42318]">{plan.blocked.message}</p>}
      {plan.lost.length > 0 && <div className="rounded-md bg-[#FEF3F2] p-3"><p className="font-medium text-[#B42318]">Dữ liệu không chuyển được. Đánh dấu từng mục nếu đồng ý bỏ:</p>{plan.lost.map((item: any) => <div key={item.fieldKey} className="mt-1"><Check label={`${item.label}: ${item.reason}`} checked={accepted.includes(item.fieldKey)} onChange={(value) => setAccepted(value ? [...accepted, item.fieldKey] : accepted.filter((key) => key !== item.fieldKey))} /></div>)}</div>}
    </div>
  );
  if (!ready) return <Modal title="Nâng cấp quy trình của hồ sơ" onClose={onClose}>{releases ? picker : <Loading />}{releaseId && !plan && !error && <Loading label="Đang xem trước" />}{report}{error && <p role="alert" className="text-sm text-[#B42318]">{error}</p>}</Modal>;
  return <ReasonDialog title="Nâng cấp quy trình của hồ sơ" confirm="Nâng cấp hồ sơ này" onClose={onClose} onConfirm={async (reason) => { try { await wf.upgrade(view.id, view.revision, { releaseId, reason, acceptLost: accepted }); toast.success('Đã nâng cấp'); onDone(); } catch (failure: any) { toast.error(failure.message); } }}>{picker}{report}</ReasonDialog>;
}
