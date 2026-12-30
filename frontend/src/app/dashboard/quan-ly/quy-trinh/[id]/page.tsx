'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Redo2, Rocket, Save, Undo2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { displayDate } from '@/lib/display-date';
import { jsonBody, wf } from '@/lib/workflow-api';
import type { Capabilities, Directory, Issue, WorkflowDraft } from '@/lib/workflow-types';
import { DocumentsTab } from '@/components/workflow/DocumentsTab';
import { Edit, FieldsTab } from '@/components/workflow/FieldsTab';
import { HistoryTab } from '@/components/workflow/HistoryTab';
import { ReleaseTab } from '@/components/workflow/ReleaseTab';
import { sampleInput } from '@/components/workflow/sample';
import { SettingsTab } from '@/components/workflow/SettingsTab';
import { Sample, SimulateTab } from '@/components/workflow/SimulateTab';
import { StepsTab } from '@/components/workflow/StepsTab';
import { FilePreview, Loading, ReasonDialog, Tabs } from '@/components/workflow/ui';

type Tab = 'steps' | 'documents' | 'fields' | 'settings' | 'simulate' | 'release' | 'history';
interface Editing { past: WorkflowDraft[]; present: WorkflowDraft; future: WorkflowDraft[]; saved: string }

export default function WorkflowEditorPage() {
  const { id } = useParams<{ id: string }>();
  const [workflow, setWorkflow] = useState<any>(null);
  const [error, setError] = useState('');
  const [state, setState] = useState<Editing | null>(null);
  const [tab, setTab] = useState<Tab>('steps');
  const [step, setStep] = useState('');
  const [focus, setFocus] = useState<{ field?: string; document?: string; at: number }>({ at: 0 });
  const [issues, setIssues] = useState<Issue[] | null>(null);
  const [directory, setDirectory] = useState<Directory | null>(null);
  const [templates, setTemplates] = useState<any[]>([]);
  const [library, setLibrary] = useState<any[]>([]);
  const [rights, setRights] = useState<Capabilities | null>(null);
  const [sample, setSample] = useState<Sample | null>(null);
  const [preview, setPreview] = useState<{ title: string; body: unknown } | null>(null);
  const [conflict, setConflict] = useState(false);
  const [recovered, setRecovered] = useState<{ draft: WorkflowDraft; at: string; stale: boolean } | null>(null);
  const [saving, setSaving] = useState(false);
  const [applying, setApplying] = useState(false);
  const current = useRef<Editing | null>(null);
  const lastEdit = useRef(0);
  const lastInput = useRef<Element | null>(null);
  const storage = `quy-trinh-nhap:${id}`;
  const apply = useCallback((next: Editing) => { current.current = next; setState(next); }, []);
  const dirty = !!state && JSON.stringify(state.present) !== state.saved;

  const load = useCallback(async (keepMine = false) => {
    const next = await wf.workflow(id);
    const old = current.current;
    setWorkflow(next); setConflict(false); setIssues(null);
    // Bản đang sửa vẫn nằm trong Hoàn tác, để lấy lại khi cần đối chiếu.
    apply({ past: keepMine && old ? [...old.past, old.present] : [], present: next.draft, future: [], saved: JSON.stringify(next.draft) });
    return next;
  }, [id, apply]);

  useEffect(() => {
    load().then((next) => {
      setStep(next.draft.entry);
      if (new URLSearchParams(window.location.search).get('tab') === 'documents') setTab('documents');
      const kept = localStorage.getItem(storage);
      if (kept) try { const value = JSON.parse(kept); if (JSON.stringify(value.draft) !== JSON.stringify(next.draft)) setRecovered({ ...value, stale: value.revision !== next.draftRevision }); } catch { localStorage.removeItem(storage); }
    }).catch((failure) => setError(failure.message));
    wf.capabilities().then(setRights).catch(() => undefined);
    wf.directory().then(setDirectory).catch((failure) => toast.error(failure.message));
    wf.templates().then(setTemplates).catch(() => undefined);
    wf.fields().then(setLibrary).catch(() => undefined);
  }, [load, storage]);

  useEffect(() => {
    if (!workflow || !state || recovered) return;
    if (dirty) { try { localStorage.setItem(storage, JSON.stringify({ revision: workflow.draftRevision, draft: state.present, at: new Date().toISOString() })); } catch { /* hết chỗ lưu cục bộ thì vẫn còn cảnh báo khi rời trang */ } }
    else localStorage.removeItem(storage);
  }, [dirty, state, workflow, storage, recovered]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    const guard = (event: MouseEvent) => { const link = (event.target as HTMLElement).closest?.('a[href]') as HTMLAnchorElement | null; if (link && link.target !== '_blank' && !link.download && !window.confirm('Bản nháp có thay đổi chưa lưu. Rời trang?')) { event.preventDefault(); event.stopPropagation(); } };
    window.addEventListener('beforeunload', warn);
    document.addEventListener('click', guard, true);
    return () => { window.removeEventListener('beforeunload', warn); document.removeEventListener('click', guard, true); };
  }, [dirty]);

  const edit: Edit = useCallback((change) => {
    const old = current.current;
    if (!old) return;
    const present = structuredClone(old.present);
    change(present);
    // Chỉ gõ liền tay trong cùng một ô mới gộp thành một lần hoàn tác; bấm, chọn, kéo thả luôn là thao tác riêng.
    const active = document.activeElement;
    const typing = active?.matches('textarea, input:not([type=checkbox])') ? active : null;
    const merge = typing !== null && typing === lastInput.current && Date.now() - lastEdit.current < 700 && old.past.length > 0;
    lastEdit.current = Date.now(); lastInput.current = typing;
    apply({ ...old, past: merge ? old.past : [...old.past.slice(-49), old.present], present, future: [] });
    setIssues(null);
  }, [apply]);
  const undo = useCallback(() => { const old = current.current; if (old?.past.length) { lastEdit.current = 0; apply({ ...old, past: old.past.slice(0, -1), present: old.past.at(-1)!, future: [old.present, ...old.future] }); } }, [apply]);
  const redo = useCallback(() => { const old = current.current; if (old?.future.length) { lastEdit.current = 0; apply({ ...old, past: [...old.past, old.present], present: old.future[0], future: old.future.slice(1) }); } }, [apply]);

  const save = useCallback(async (): Promise<number | null> => {
    const editing = current.current!;
    if (JSON.stringify(editing.present) === editing.saved) return workflow.draftRevision;
    setSaving(true);
    try {
      const saved = await wf.saveDraft(id, workflow.draftRevision, editing.present);
      setWorkflow((old: any) => ({ ...old, draft: saved.draft, draftRevision: saved.draftRevision, updatedAt: saved.updatedAt }));
      apply({ ...current.current!, saved: JSON.stringify(editing.present) });
      toast.success('Đã lưu bản nháp');
      return saved.draftRevision;
    } catch (failure: any) {
      if (failure.status === 409) setConflict(true);
      toast.error(failure.message);
      return null;
    } finally { setSaving(false); }
  }, [apply, id, workflow]);

  const validate = async () => { if ((await save()) === null) return; try { setIssues((await wf.validate(id)).issues); } catch (failure: any) { toast.error(failure.message); } };
  /** Lưu, kiểm tra, phát hành và đưa vào sử dụng trong một lần bấm. Còn lỗi thì dừng và chỉ chỗ cần sửa. */
  const applyNow = async (note: string) => {
    const revision = await save();
    if (revision === null) { setApplying(false); return; }
    try {
      const found = (await wf.validate(id)).issues;
      setIssues(found);
      if (found.some((issue) => issue.level === 'error')) { setApplying(false); setTab('release'); toast.error('Quy trình còn lỗi nên chưa áp dụng. Bấm vào từng dòng để tới chỗ cần sửa.'); return; }
      const result = await wf.applyWorkflow(id, revision, note);
      setApplying(false);
      toast.success(result.open ? `Đã áp dụng bản ${result.version}. Hồ sơ mở từ bây giờ theo bản này.` : `Đã phát hành bản ${result.version}. Luồng chưa bật nên người dùng chưa thấy.`);
      await load();
    } catch (failure: any) {
      setApplying(false);
      if (failure.status === 409) setConflict(true);
      if (failure.code === 'SCOPE_REQUIRED' || failure.issues) { if (failure.issues) setIssues(failure.issues); setTab('release'); }
      toast.error(failure.message);
    }
  };
  const attach = async (code: string, templateVersionId: string, createFields: boolean) => {
    const revision = await save();
    if (revision === null) return null;
    try {
      const result = await wf.attachTemplate(id, revision, { code, templateVersionId, createFields });
      const old = current.current!;
      setWorkflow((value: any) => ({ ...value, draft: result.workflow.draft, draftRevision: result.workflow.draftRevision }));
      apply({ past: [...old.past, old.present], present: result.workflow.draft, future: [], saved: JSON.stringify(result.workflow.draft) });
      setIssues(null);
      return result;
    } catch (failure: any) { if (failure.status === 409) setConflict(true); toast.error(failure.message); return null; }
  };
  const showPreview = async (code: string) => { if ((await save()) !== null) setPreview({ title: `Xem thử: ${current.current!.present.documents[code]?.title}`, body: { code, ...(sample || sampleInput(current.current!.present)) } }); };
  const openIssue = (issue: Issue) => {
    if (issue.documentCode) { setFocus({ document: issue.documentCode, at: Date.now() }); setTab('documents'); }
    else if (issue.stepKey) { setStep(issue.stepKey); setTab('steps'); }
    else if (issue.fieldKey) { setFocus({ field: issue.fieldKey, at: Date.now() }); setTab('fields'); }
    else setTab('settings');
  };
  const invalid = useMemo(() => new Set((issues || []).filter((issue) => issue.level === 'error' && issue.stepKey).map((issue) => issue.stepKey!)), [issues]);

  if (error) return <div role="alert" className="surface-card p-8 text-center"><p>{error}</p><Link href="/dashboard/quan-ly/quy-trinh" className="btn-secondary mt-4">Về danh sách</Link></div>;
  if (!workflow || !state) return <Loading />;
  const draft = state.present;
  const can = (key: string) => !!rights?.permissions.includes(key);
  const readOnly = !(can('workflow:design') || (workflow.projectId && can('workflow:design-project')));
  const published = workflow.releases.length > 0;

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div><Link href="/dashboard/quan-ly/quy-trinh" className="text-sm font-semibold text-primary-800 hover:underline">← Mẫu và quy trình</Link><h1 className="text-heading font-bold">{draft.title}</h1><p className="mt-1 text-sm text-[#667085]">{workflow.code} · {workflow.project ? `Riêng dự án ${workflow.project.tenDuAn}` : 'Bản dùng chung'}{published ? ` · đã phát hành v${workflow.releases[0].version}` : ' · chưa phát hành'}</p></div>
        {!readOnly && <div className="flex items-center gap-2"><span className="text-sm text-[#667085]" aria-live="polite">{saving ? 'Đang lưu…' : dirty ? 'Có thay đổi chưa lưu' : 'Đã lưu'}</span><button type="button" aria-label="Hoàn tác" className="btn-neutral !px-2.5 disabled:opacity-40" disabled={!state.past.length} onClick={undo}><Undo2 className="h-4 w-4" /></button><button type="button" aria-label="Làm lại" className="btn-neutral !px-2.5 disabled:opacity-40" disabled={!state.future.length} onClick={redo}><Redo2 className="h-4 w-4" /></button><button type="button" className={`${can('workflow:publish') ? 'btn-secondary' : 'btn-primary'} disabled:opacity-50`} disabled={!dirty || saving} onClick={save}><Save className="h-4 w-4" />Lưu bản nháp</button>{can('workflow:publish') && <button type="button" className="btn-primary disabled:opacity-50" disabled={saving || (!dirty && published && workflow.releases[0].draftRevision === workflow.draftRevision)} onClick={() => setApplying(true)}><Rocket className="h-4 w-4" />Lưu và áp dụng</button>}</div>}
      </header>
      {conflict && <div role="alert" className="rounded-md border border-[#9A6700] bg-[#FFF8E6] p-3 text-sm">Người khác vừa lưu quy trình này nên bản của bạn chưa được ghi. <button type="button" className="font-semibold underline" onClick={() => load(true).catch((failure) => toast.error(failure.message))}>Tải bản mới nhất</button>. Bản của bạn vẫn lấy lại được bằng nút Hoàn tác.</div>}
      {recovered && <div role="alert" className="rounded-md border bg-white p-3 text-sm">Máy này còn thay đổi chưa lưu lúc {displayDate(recovered.at, 'dd/MM/yyyy HH:mm')}{recovered.stale ? ', trong khi quy trình đã có bản lưu mới hơn' : ''}. <button type="button" className="mr-3 font-semibold text-primary-800" onClick={() => { const kept = recovered.draft; setRecovered(null); edit((next) => { Object.keys(next).forEach((key) => delete (next as any)[key]); Object.assign(next, kept); }); }}>Lấy lại</button><button type="button" className="font-semibold" onClick={() => { localStorage.removeItem(storage); setRecovered(null); }}>Bỏ</button></div>}
      <Tabs<Tab> value={tab} onChange={setTab} items={[['steps', 'Các bước'], ['documents', 'Mẫu Word'], ['fields', 'Trường dữ liệu'], ['settings', 'Thiết lập', Object.values(draft.blockers).filter((item) => !item.resolution?.decision || !item.resolution.owner).length], ['simulate', 'Chạy thử'], ['release', 'Phát hành và áp dụng', issues?.filter((issue) => issue.level === 'error').length], ['history', 'Lịch sử']]} />
      {tab === 'steps' && <StepsTab draft={draft} edit={edit} readOnly={readOnly} directory={directory} library={library} selected={step} onSelect={setStep} onOpenDocument={(code) => { setFocus({ document: code, at: Date.now() }); setTab('documents'); }} invalid={invalid} />}
      {tab === 'documents' && <DocumentsTab key={focus.at} focus={focus.document} draft={draft} edit={edit} readOnly={readOnly} templates={templates} canUpload={can('template:manage')} reloadTemplates={async () => setTemplates(await wf.templates())} workflowCode={workflow.code} releasedFields={workflow.releasedFields} onAttach={attach} onPreview={showPreview} />}
      {tab === 'fields' && <FieldsTab key={focus.at} focus={focus.field} draft={draft} edit={edit} readOnly={readOnly} library={library} releasedFields={workflow.releasedFields} />}
      {tab === 'settings' && <SettingsTab draft={draft} edit={edit} readOnly={readOnly} canDecide={can('workflow:publish') && !readOnly} published={published} />}
      {tab === 'simulate' && <SimulateTab id={id} draft={draft} directory={directory} sample={sample || sampleInput(draft)} onSample={setSample} onPreview={showPreview} />}
      {tab === 'release' && <ReleaseTab workflow={workflow} draft={draft} dirty={dirty} issues={issues} onValidate={validate} onSelectIssue={openIssue} directory={directory} canPublish={can('workflow:publish')} onChanged={() => load()} />}
      {tab === 'history' && <HistoryTab workflow={workflow} draft={draft} dirty={dirty} readOnly={readOnly} onReplaced={() => load()} />}
      {applying && <ReasonDialog title="Lưu và áp dụng" label="Nội dung thay đổi" confirm="Áp dụng" onClose={() => setApplying(false)} onConfirm={applyNow}><p className="text-sm">Hồ sơ mở từ lúc này theo bản mới. Hồ sơ đang làm dở giữ nguyên bản cũ, muốn chuyển thì mở hồ sơ và chọn "Nâng cấp quy trình".</p></ReasonDialog>}
      {preview && <FilePreview title={preview.title} url={`/v2/admin/workflows/${id}/preview?format=pdf`} options={jsonBody(preview.body)} note="Dữ liệu mẫu, không phải hồ sơ thật." onClose={() => setPreview(null)} />}
    </div>
  );
}
