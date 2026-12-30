'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { FileUp, Plus } from 'lucide-react';
import { CreateFromWord, FileFields, titleOf } from '@/components/workflow/CreateFromWord';
import { Flows } from '@/components/workflow/Flows';
import { RowActions } from '@/components/RowActions';
import { WordEditor } from '@/components/workflow/WordEditor';
import toast from 'react-hot-toast';
import { displayDate } from '@/lib/display-date';
import { newKey, saveFile, wf } from '@/lib/workflow-api';
import { Capabilities, CASE_TYPE_LABELS, Directory, FIELD_TYPE_LABELS, FieldDef, toCode, toKey, unique } from '@/lib/workflow-types';
import { FieldForm } from '@/components/workflow/FieldsTab';
import { Check, Empty, FilePreview, Labeled, Loading, Modal, ReasonDialog, Tabs } from '@/components/workflow/ui';

type Tab = 'flows' | 'workflows' | 'templates' | 'fields' | 'flags';

export default function WorkflowAdminPage() {
  const [tab, setTab] = useState<Tab | ''>('');
  const [rights, setRights] = useState<Capabilities | null>(null);
  const [directory, setDirectory] = useState<Directory | null>(null);
  useEffect(() => { wf.capabilities().then(setRights).catch((error) => toast.error(error.message)); wf.directory().then(setDirectory).catch(() => undefined); }, []);
  if (!rights) return <Loading />;
  if (!rights.admin) return <Empty>Khu vực cấu hình quy trình chưa được mở cho bạn.</Empty>;
  const can = (key: string) => rights.permissions.includes(key);
  const flows = can('workflow:design') || can('workflow:publish');
  const shown: Tab = tab || (flows ? 'flows' : can('template:manage') ? 'templates' : 'workflows');
  return (
    <div className="space-y-5">
      <div><h1 className="text-heading font-bold">Mẫu và quy trình</h1><p className="mt-1 text-sm text-[#667085]">Sửa mẫu Word, các bước, ô nhập và tệp đính kèm của từng luồng. Hồ sơ đang làm dở giữ nguyên bản cũ; hồ sơ mở sau khi áp dụng mới theo bản mới.</p></div>
      <Tabs<Tab> value={shown} onChange={setTab} items={[...(flows ? [['flows', 'Hai luồng gói thầu'] as [Tab, string]] : []), ['workflows', 'Mọi quy trình'], ['templates', 'Thư viện mẫu Word'], ['fields', 'Thư viện trường'], ...(can('workflow:publish') ? [['flags', 'Mở tính năng'] as [Tab, string]] : [])]} />
      {shown === 'flows' && <Flows can={can} onOther={() => setTab('workflows')} />}
      {shown === 'workflows' && <Workflows can={can} directory={directory} />}
      {shown === 'templates' && <Templates canUpload={can('template:manage')} />}
      {shown === 'fields' && <Fields canEdit={can('workflow:design')} />}
      {shown === 'flags' && <Flags directory={directory} />}
    </div>
  );
}

function Workflows({ can, directory }: { can: (key: string) => boolean; directory: Directory | null }) {
  const [items, setItems] = useState<any[] | null>(null);
  const [dialog, setDialog] = useState<'create' | 'word' | 'import' | null>(null);
  const [managing, setManaging] = useState<{ kind: 'rename' | 'copy' | 'delete'; item: any } | null>(null);
  const [showRetired, setShowRetired] = useState(false);
  const mayDesign = can('workflow:design') || can('workflow:design-project');
  const retired = items?.filter((item) => item.retired).length || 0;
  const retire = async (item: any, value: boolean) => { try { await wf.updateWorkflow(item.id, { retired: value }); toast.success(value ? 'Đã ngừng dùng. Hồ sơ cũ không đổi.' : 'Đã dùng lại quy trình'); await load(); } catch (error: any) { toast.error(error.message); } };
  const load = useCallback(() => wf.workflows().then(setItems).catch((error) => { toast.error(error.message); setItems([]); }), []);
  useEffect(() => { load(); }, [load]);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">{(can('workflow:design') || can('workflow:design-project')) && <>{can('template:manage') && <button type="button" className="btn-primary" onClick={() => setDialog('word')}><FileUp className="h-4 w-4" />Tạo từ mẫu Word</button>}<button type="button" className={can('template:manage') ? 'btn-secondary' : 'btn-primary'} onClick={() => setDialog('create')}><Plus className="h-4 w-4" />Tạo quy trình</button></>}{can('workflow:design') && can('template:manage') && <button type="button" className="btn-secondary" onClick={() => setDialog('import')}>Nhập bộ khởi tạo</button>}{retired > 0 && <span className="ml-auto self-center"><Check label={`Hiện ${retired} quy trình đã ngừng dùng`} checked={showRetired} onChange={setShowRetired} /></span>}</div>
      {!items ? <Loading /> : !items.length ? <Empty>Chưa có quy trình nào. Tạo từ mẫu Word của bạn, hoặc nhập bộ khởi tạo để lấy sẵn các quy trình đang dùng.</Empty> : (
        <div className="surface-card overflow-x-auto"><table className="w-full min-w-[760px] text-sm"><thead><tr>{['Quy trình', 'Loại hồ sơ', 'Phạm vi', 'Bản phát hành', 'Còn chờ', ''].map((label) => <th key={label} className="px-4 py-2.5 text-left">{label || <span className="sr-only">Thao tác</span>}</th>)}</tr></thead><tbody>{items.filter((item) => showRetired || !item.retired).map((item) => <tr key={item.id} className={item.retired ? 'opacity-60' : ''}><td className="px-4 py-2.5"><Link className="font-semibold text-primary-800 hover:underline" href={`/dashboard/quan-ly/quy-trinh/${item.id}`}>{item.title}</Link><span className="block text-xs text-[#667085]">{item.steps} bước{item.workspace === 'CONTRACTOR' ? ' · nhà thầu' : ''}</span></td><td className="px-4 py-2.5">{CASE_TYPE_LABELS[item.caseType] || 'Loại riêng'}</td><td className="px-4 py-2.5">{item.project?.tenDuAn || 'Dùng chung'}</td><td className="px-4 py-2.5">{item.releases[0] ? `v${item.releases[0].version} · ${displayDate(item.releases[0].publishedAt)}${item.releases[0].draftRevision !== item.draftRevision ? ' · nháp có thay đổi' : ''}` : 'Chưa phát hành'}</td><td className="px-4 py-2.5">{item.pendingDecisions.length ? <span className="status-pending">{item.pendingDecisions.length} quyết định</span> : '—'}</td><td className="px-4 py-2.5 text-right">{mayDesign && <RowActions label={item.title} items={[{ label: 'Mở để sửa', href: `/dashboard/quan-ly/quy-trinh/${item.id}` }, !item.retired && { label: 'Đổi tên', run: () => setManaging({ kind: 'rename', item }) }, { label: 'Tạo bản sao', run: () => setManaging({ kind: 'copy', item }) }, { label: item.retired ? 'Dùng lại' : 'Ngừng dùng', run: () => retire(item, !item.retired) }, !item.releases.length && { label: 'Xóa', destructive: true, run: () => setManaging({ kind: 'delete', item }) }]} />}</td></tr>)}</tbody></table></div>
      )}
      {managing && <ManageWorkflow {...managing} items={items || []} onClose={() => setManaging(null)} onDone={() => { setManaging(null); load(); }} />}
      {dialog === 'create' && <CreateWorkflow items={items || []} directory={directory} shared={can('workflow:design')} onClose={() => setDialog(null)} />}
      {dialog === 'word' && <CreateFromWord items={items || []} directory={directory} shared={can('workflow:design')} onClose={() => setDialog(null)} />}
      {dialog === 'import' && <ImportPresets onClose={() => setDialog(null)} onDone={load} />}
    </div>
  );
}

/** Đổi tên, tạo bản sao hoặc xóa một quy trình ngay từ danh sách. */
function ManageWorkflow({ kind, item, items, onClose, onDone }: { kind: 'rename' | 'copy' | 'delete'; item: any; items: any[]; onClose: () => void; onDone: () => void }) {
  const router = useRouter();
  const [title, setTitle] = useState(kind === 'copy' ? `${item.title} (bản sao)` : item.title);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async () => {
    setBusy(true); setError('');
    try {
      if (kind === 'delete') { await wf.deleteWorkflow(item.id); toast.success('Đã xóa quy trình'); onDone(); return; }
      if (kind === 'rename') { await wf.updateWorkflow(item.id, { title: title.trim() }); toast.success(item.releases.length ? 'Đã đổi tên trong bản nháp. Bấm "Lưu và áp dụng" để người dùng thấy.' : 'Đã đổi tên'); onDone(); return; }
      const made = await wf.copyWorkflow(item.id, { title: title.trim(), code: unique(toCode(title).slice(0, 55) || 'QUY_TRINH', Object.fromEntries(items.map((other) => [other.code, 1]))), projectId: item.projectId });
      router.push(`/dashboard/quan-ly/quy-trinh/${made.id}`);
    } catch (failure: any) { setError(failure.message); setBusy(false); }
  };
  const [heading, action] = { rename: ['Đổi tên quy trình', 'Lưu tên'], copy: ['Tạo bản sao', 'Tạo bản sao'], delete: ['Xóa quy trình', 'Xóa'] }[kind];
  return (
    <Modal title={heading} onClose={onClose} footer={<><button type="button" className="btn-neutral" onClick={onClose}>Đóng</button><button type="button" className={`${kind === 'delete' ? 'btn-danger' : 'btn-primary'} disabled:opacity-50`} disabled={busy || !toCode(title)} onClick={submit}>{busy ? 'Đang lưu…' : action}</button></>}>
      {kind === 'delete' ? <p className="text-sm">Xóa “{item.title}”? Quy trình này chưa phát hành nên chưa có hồ sơ nào dùng. Mẫu Word trong thư viện vẫn còn.</p>
        : <Labeled label={kind === 'copy' ? 'Tên bản sao' : 'Tên quy trình'} required><input autoFocus className="input-field" maxLength={200} value={title} onChange={(event) => setTitle(event.target.value)} /></Labeled>}
      {kind === 'copy' && <p className="text-sm text-[#667085]">Bản sao là bản nháp riêng, sửa thoải mái mà không đụng quy trình đang dùng.</p>}
      {error && <p role="alert" className="text-sm text-[#B42318]">{error}</p>}
    </Modal>
  );
}

function CreateWorkflow({ items, directory, shared, onClose }: { items: any[]; directory: Directory | null; shared: boolean; onClose: () => void }) {
  const router = useRouter();
  const [form, setForm] = useState({ title: '', releaseId: '', projectId: '', workspace: 'INVESTOR' });
  const [busy, setBusy] = useState(false);
  const bases = items.filter((item) => item.releases.length && (!item.projectId || item.projectId === form.projectId));
  const submit = async () => {
    setBusy(true);
    const stem = toCode(form.title) || 'QUY_TRINH';
    let code = stem;
    for (let suffix = 2; items.some((item) => item.code === code); suffix += 1) code = `${stem}_${suffix}`;
    try { const created = await wf.createWorkflow({ code, title: form.title.trim(), ...(form.releaseId ? { releaseId: form.releaseId } : { workspace: form.workspace }), projectId: form.projectId || null }); router.push(`/dashboard/quan-ly/quy-trinh/${created.id}`); } catch (error: any) { toast.error(error.message); setBusy(false); }
  };
  return (
    <Modal title="Tạo quy trình" onClose={onClose} footer={<button type="button" className="btn-primary disabled:opacity-50" disabled={busy || !form.title.trim() || (!shared && !form.projectId)} onClick={submit}>{busy ? 'Đang tạo…' : 'Tạo bản nháp'}</button>}>
      <Labeled label="Tên quy trình" required><input autoFocus className="input-field" value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} /></Labeled>
      <Labeled label="Áp dụng cho" hint="Chọn dự án để tạo bản riêng, không ảnh hưởng dự án khác."><select className="input-field" value={form.projectId} onChange={(event) => setForm({ ...form, projectId: event.target.value, releaseId: '' })}><option value="">{shared ? 'Dùng chung' : '— Chọn dự án —'}</option>{directory?.projects.map((project) => <option key={project.id} value={project.id}>{project.tenDuAn}</option>)}</select></Labeled>
      <Labeled label="Bắt đầu từ"><select className="input-field" value={form.releaseId} onChange={(event) => setForm({ ...form, releaseId: event.target.value })}><option value="">Quy trình trống</option>{bases.flatMap((item) => item.releases.map((release: any) => <option key={release.id} value={release.id}>{item.title} · v{release.version}</option>))}</select></Labeled>
      {!form.releaseId && !form.projectId && <Labeled label="Không gian làm việc"><select className="input-field" value={form.workspace} onChange={(event) => setForm({ ...form, workspace: event.target.value })}><option value="INVESTOR">Chủ đầu tư</option><option value="CONTRACTOR">Nhà thầu</option></select></Labeled>}
    </Modal>
  );
}

function ImportPresets({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [presets, setPresets] = useState<any[] | null>(null);
  const [codes, setCodes] = useState<string[]>([]);
  const [report, setReport] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { wf.presets().then((items) => { setPresets(items); setCodes(items.map((item) => item.code)); }).catch((error) => toast.error(error.message)); }, []);
  const run = async (dryRun: boolean) => { setBusy(true); try { setReport(await wf.importPresets(codes, dryRun)); if (!dryRun) { toast.success('Đã nhập. Các quy trình đang là bản nháp.'); onDone(); } } catch (error: any) { toast.error(error.message); } finally { setBusy(false); } };
  const STATUS: Record<string, string> = { NEW: 'sẽ thêm', EXISTS: 'đã có', MISSING: 'thiếu tệp', REJECTED: 'bị từ chối' };
  return (
    <Modal wide title="Nhập bộ khởi tạo" onClose={onClose} footer={<><button type="button" className="btn-neutral" disabled={busy || !codes.length} onClick={() => run(true)}>Xem trước</button><button type="button" className="btn-primary disabled:opacity-50" disabled={busy || !codes.length || !report?.dryRun} onClick={() => run(false)}>{busy ? 'Đang xử lý…' : 'Nhập'}</button></>}>
      <p className="text-sm">Lấy các quy trình soạn sẵn và mẫu Word đang có trong ứng dụng. Chạy lại không tạo trùng và không ghi đè quy trình đã có.</p>
      {!presets ? <Loading /> : <div className="grid gap-2 sm:grid-cols-2">{presets.map((preset) => <Check key={preset.code} label={`${preset.title}${preset.pendingDecisions.length ? ` (chờ ${preset.pendingDecisions.length} quyết định)` : ''}`} checked={codes.includes(preset.code)} onChange={(on) => { setReport(null); setCodes(on ? [...codes, preset.code] : codes.filter((code) => code !== preset.code)); }} />)}</div>}
      {report && <div className="space-y-3 text-sm">{report.report.map((item: any) => <details key={item.code} open={item.templates.some((template: any) => template.message)}><summary className="cursor-pointer font-medium">{presets?.find((preset) => preset.code === item.code)?.title} · {item.workflow === 'EXISTS' ? 'đã có, giữ nguyên' : report.dryRun ? 'sẽ tạo' : 'đã tạo'}</summary><ul className="ml-5 list-disc">{item.templates.map((template: any) => <li key={template.code}>{template.file}: {!report.dryRun && template.status === 'NEW' ? 'đã thêm' : STATUS[template.status]}{template.message ? ` · ${template.message}` : ''}</li>)}</ul></details>)}</div>}
    </Modal>
  );
}

/** Mở một phiên bản mẫu để xem ô cần điền và sửa chữ. Lưu xong là phiên bản mới, quy trình đang chạy không đổi. */
function TemplateEditor({ version, title, canEdit, onClose, onSaved }: { version: { id: string }; title: string; canEdit: boolean; onClose: () => void; onSaved: () => void }) {
  return <WordEditor template title={title} onClose={onClose} load={() => wf.templateContent(version.id)}
    save={canEdit ? async (edits, note, labels) => { const saved = await wf.editTemplate(version.id, edits, note || undefined, labels); toast.success(`Đã lưu phiên bản ${saved.version}. Vào quy trình để đổi sang bản này.`); onSaved(); } : undefined}
    readOnly={canEdit ? undefined : 'Bạn chỉ được xem mẫu này.'} />;
}

function Templates({ canUpload }: { canUpload: boolean }) {
  const [items, setItems] = useState<any[] | null>(null);
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);
  const [preview, setPreview] = useState<any>(null);
  const [open, setOpen] = useState<{ version: any; title: string; canEdit: boolean } | null>(null);
  const [comparing, setComparing] = useState<any>(null);
  const [renaming, setRenaming] = useState<any>(null);
  const [showRetired, setShowRetired] = useState(false);
  const target = useRef<any>(null);
  const file = useRef<HTMLInputElement>(null);
  const load = useCallback(() => wf.templates().then(setItems).catch((error) => { toast.error(error.message); setItems([]); }), []);
  useEffect(() => { load(); }, [load]);
  const addVersion = async (picked: File) => {
    try {
      const result = await wf.addVersion(target.current.id, picked);
      toast.success(result.reused ? 'Tệp giống phiên bản đã có, không tạo thêm' : `Đã thêm phiên bản ${result.version}. Quy trình đang dùng bản cũ không đổi.`);
      setOpen({ version: { id: result.versionId }, title: `${target.current.title} · phiên bản ${result.version}`, canEdit: true });
      await load();
    } catch (error: any) { toast.error(error.message); }
  };
  const retire = async (template: any, retired: boolean) => { try { await wf.updateTemplate(template.id, { retired }); toast.success(retired ? 'Đã ngừng dùng. Hồ sơ cũ vẫn mở được mẫu này.' : 'Đã dùng lại mẫu'); await load(); } catch (error: any) { toast.error(error.message); } };
  const shown = items?.filter((item) => (showRetired || !item.retired) && `${item.title} ${item.code}`.toLocaleLowerCase('vi').includes(query.toLocaleLowerCase('vi')));
  const retired = items?.filter((item) => item.retired).length || 0;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3"><input className="input-field max-w-sm" placeholder="Tìm mẫu" aria-label="Tìm mẫu" value={query} onChange={(event) => setQuery(event.target.value)} />{canUpload && <button type="button" className="btn-primary" onClick={() => setAdding(true)}><Plus className="h-4 w-4" />Thêm mẫu</button>}{retired > 0 && <Check label={`Hiện ${retired} mẫu ngừng dùng`} checked={showRetired} onChange={setShowRetired} />}</div>
      <input ref={file} type="file" accept=".docx" className="hidden" onChange={(event) => { const picked = event.target.files?.[0]; event.target.value = ''; if (picked) addVersion(picked); }} />
      {!shown ? <Loading /> : !shown.length ? <Empty>Chưa có mẫu nào.</Empty> : shown.map((template) => (
        <section key={template.id} aria-label={template.title} className="surface-card overflow-x-auto"><div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3"><h2 className="text-base font-semibold">{template.title}{template.retired && <span className="status-neutral ml-2">Ngừng dùng</span>}</h2>{canUpload && <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm font-semibold text-primary-800">{!template.retired && <button type="button" onClick={() => { target.current = template; file.current?.click(); }}>Tải phiên bản mới</button>}<button type="button" onClick={() => setRenaming(template)}>Đổi tên</button><button type="button" className={template.retired ? '' : 'text-[#B42318]'} onClick={() => retire(template, !template.retired)}>{template.retired ? 'Dùng lại' : 'Ngừng dùng'}</button></div>}</div>
          <table className="w-full min-w-[760px] text-sm"><tbody>{template.versions.map((version: any, index: number) => { const title = `${template.title} · phiên bản ${version.version}`; const canEdit = canUpload && !template.retired; return <tr key={version.id}><td className="px-4 py-2 font-medium">Phiên bản {version.version}</td><td className="px-4 py-2">{version.fileName}<span className="block text-xs text-[#667085]">{displayDate(version.createdAt, 'dd/MM/yyyy HH:mm')} · {version.names} ô cần điền</span></td><td className="px-4 py-2">{version.errors ? <span className="status-rejected">{version.errors} lỗi biến</span> : version.warnings ? <span className="status-pending">{version.warnings} cảnh báo</span> : <span className="status-approved">Không lỗi</span>}</td><td className="px-4 py-2 text-xs">{version.usedBy.length ? version.usedBy.join('; ') : 'Chưa dùng'}</td><td className="space-x-3 whitespace-nowrap px-4 py-2 text-right font-semibold text-primary-800"><button type="button" onClick={() => setOpen({ version, title, canEdit })}>{canEdit ? 'Xem và sửa' : 'Xem ô cần điền'}</button><button type="button" onClick={() => setPreview({ title, url: `/v2/admin/template-versions/${version.id}/file?format=pdf` })}>Bản PDF</button><button type="button" onClick={() => saveFile(`/v2/admin/template-versions/${version.id}/file`).catch((error) => toast.error(error.message))}>Tải về</button>{template.versions[index + 1] && <button type="button" onClick={() => setComparing({ left: template.versions[index + 1], right: version })}>So bản trước</button>}</td></tr>; })}</tbody></table></section>
      ))}
      {adding && <NewTemplate onClose={() => setAdding(false)} onDone={(saved) => { setAdding(false); setOpen(saved); load(); }} />}
      {preview && <FilePreview {...preview} onClose={() => setPreview(null)} />}
      {open && <TemplateEditor key={open.version.id} {...open} onClose={() => setOpen(null)} onSaved={() => { setOpen(null); load(); }} />}
      {comparing && <TemplateDiff {...comparing} onClose={() => setComparing(null)} />}
      {renaming && <RenameTemplate template={renaming} onClose={() => setRenaming(null)} onDone={() => { setRenaming(null); load(); }} />}
    </div>
  );
}

function RenameTemplate({ template, onClose, onDone }: { template: any; onClose: () => void; onDone: () => void }) {
  const [title, setTitle] = useState(template.title);
  const [busy, setBusy] = useState(false);
  const submit = async () => { setBusy(true); try { await wf.updateTemplate(template.id, { title: title.trim() }); toast.success('Đã đổi tên'); onDone(); } catch (error: any) { toast.error(error.message); setBusy(false); } };
  return <Modal title="Đổi tên mẫu" onClose={onClose} footer={<button type="button" className="btn-primary disabled:opacity-50" disabled={busy || !title.trim()} onClick={submit}>Lưu tên</button>}><Labeled label="Tên mẫu" required><input autoFocus className="input-field" maxLength={200} value={title} onChange={(event) => setTitle(event.target.value)} /></Labeled></Modal>;
}

function NewTemplate({ onClose, onDone }: { onClose: () => void; onDone: (saved: { version: any; title: string; canEdit: boolean }) => void }) {
  const [title, setTitle] = useState('');
  const [picked, setPicked] = useState<File | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async () => { setBusy(true); setError(''); try { const saved = await wf.createTemplate(picked!, { code: `${toCode(title).slice(0, 50)}_${newKey().slice(0, 6).toUpperCase()}`, title: title.trim() }); toast.success('Đã thêm mẫu'); onDone({ version: { id: saved.versionId }, title: `${title.trim()} · phiên bản ${saved.version}`, canEdit: true }); } catch (failure: any) { setError(failure.message); setBusy(false); } };
  return <Modal title="Thêm mẫu Word" onClose={onClose} footer={<button type="button" className="btn-primary disabled:opacity-50" disabled={busy || !picked || !toCode(title)} onClick={submit}>{busy ? 'Đang tải lên…' : 'Thêm mẫu'}</button>}><Labeled label="Tệp Word" required hint="Chỉ nhận .docx không có macro hoặc liên kết ngoài. Biến viết dạng {{hoVaTen}}."><input type="file" accept=".docx" className="input-field" onChange={(event) => { const next = event.target.files?.[0] || null; setPicked(next); if (next && !title) setTitle(titleOf(next.name)); }} /></Labeled><Labeled label="Tên mẫu" required><input className="input-field" value={title} onChange={(event) => setTitle(event.target.value)} /></Labeled>{picked && <FileFields key={`${picked.name}:${picked.size}:${picked.lastModified}`} file={picked} />}{error && <p role="alert" className="text-sm text-[#B42318]">{error}</p>}</Modal>;
}

function TemplateDiff({ left, right, onClose }: { left: any; right: any; onClose: () => void }) {
  const [changes, setChanges] = useState<any[] | null>(null);
  useEffect(() => { wf.compareTemplates(left.id, right.id).then((value) => setChanges(value.changes)).catch((error) => { toast.error(error.message); setChanges([]); }); }, [left.id, right.id]);
  return <Modal wide title={`Phiên bản ${left.version} và ${right.version}`} onClose={onClose}><p className="text-sm text-[#667085]">Chỉ so phần chữ. Hãy mở cả hai tệp để so bố cục.</p>{!changes ? <Loading /> : !changes.length ? <Empty>Phần chữ giống nhau.</Empty> : <ul className="space-y-1 text-sm">{changes.map((item, index) => <li key={index} className={`rounded px-2 py-1 ${item.kind === 'added' ? 'bg-[#EDF7F1]' : 'bg-[#FEF3F2]'}`}><strong>{item.kind === 'added' ? 'Thêm: ' : 'Bỏ: '}</strong>{item.text}</li>)}</ul>}</Modal>;
}

function Fields({ canEdit }: { canEdit: boolean }) {
  const [items, setItems] = useState<any[] | null>(null);
  const [open, setOpen] = useState<{ field: FieldDef; version?: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => wf.fields().then(setItems).catch((error) => { toast.error(error.message); setItems([]); }), []);
  useEffect(() => { load(); }, [load]);
  const save = async () => { setBusy(true); try { const field = open!.version ? open!.field : { ...open!.field, key: toKey(open!.field.label) || open!.field.key }; await wf.saveField(field, open!.version); toast.success('Đã lưu. Quy trình đang dùng trường này không tự đổi.'); setOpen(null); await load(); } catch (error: any) { toast.error(error.message); } finally { setBusy(false); } };
  return (
    <div className="space-y-4"><div className="flex flex-wrap items-center gap-3">{canEdit && <button type="button" className="btn-primary" onClick={() => setOpen({ field: { id: newKey(), key: 'truongMoi', label: '', type: 'text', source: { kind: 'INPUT' } } })}><Plus className="h-4 w-4" />Thêm trường chung</button>}<p className="text-sm text-[#667085]">Trường chung được chép vào quy trình khi chọn dùng.</p></div>
      {!items ? <Loading /> : !items.length ? <Empty>Chưa có trường dùng chung.</Empty> : <div className="surface-card overflow-x-auto"><table className="w-full text-sm"><tbody>{items.map((item) => <tr key={item.id}><td className="px-4 py-2.5"><button type="button" className="font-semibold text-primary-800" disabled={!canEdit} onClick={() => setOpen({ field: item.definition, version: item.version })}>{item.definition.label}</button><span className="block text-xs text-[#667085]">{item.key}</span></td><td className="px-4 py-2.5">{FIELD_TYPE_LABELS[item.definition.type as FieldDef['type']]}</td><td className="px-4 py-2.5">Lần sửa {item.version}</td><td className="px-4 py-2.5">{item.retired ? 'Ngừng dùng' : ''}</td></tr>)}</tbody></table></div>}
      {open && <Modal wide title={open.version ? open.field.label : 'Thêm trường chung'} onClose={() => setOpen(null)} footer={<><Check label="Ngừng dùng" checked={!!open.field.retired} onChange={(retired) => setOpen({ ...open, field: { ...open.field, retired } })} /><button type="button" className="btn-primary disabled:opacity-50" disabled={busy || !open.field.label.trim()} onClick={save}>Lưu</button></>}><FieldForm field={open.field} siblings={{}} typeLocked={!!open.version} onChange={(field) => setOpen({ ...open, field })} /></Modal>}
    </div>
  );
}

const FLAG_LABELS: Record<string, [string, string]> = {
  CREATE: ['Mở hồ sơ mới', 'Cho người dùng mở hồ sơ bằng quy trình đã đưa vào sử dụng. Tắt đi thì hồ sơ đang chạy vẫn xử lý tiếp.'],
  ADMIN_UI: ['Khu vực cấu hình', 'Cho người được cấp quyền ngoài quản trị viên vào khu vực này.'],
  SIMULATION: ['Chạy thử', 'Cho người thiết kế ngoài quản trị viên chạy thử quy trình.'],
  SHADOW: ['Đối chiếu song song', 'Cho so văn bản của hệ hiện hành với quy trình mới, không ghi dữ liệu.'],
};

function Flags({ directory }: { directory: Directory | null }) {
  const [rows, setRows] = useState<any[] | null>(null);
  const [form, setForm] = useState({ workspace: 'INVESTOR', name: 'CREATE', scopeKey: '*', caseType: '*' });
  const [changing, setChanging] = useState<any>(null);
  const load = useCallback(() => wf.flags().then(setRows).catch((error) => { toast.error(error.message); setRows([]); }), []);
  useEffect(() => { load(); }, [load]);
  const scope = (row: any) => `${row.workspace === 'CONTRACTOR' ? 'Nhà thầu' : 'Chủ đầu tư'} · ${row.scopeKey === '*' ? 'mọi dự án' : directory?.projects.find((project) => project.id === row.scopeKey)?.tenDuAn || 'một dự án'} · ${row.caseType === '*' ? 'mọi loại hồ sơ' : CASE_TYPE_LABELS[row.caseType] || row.caseType}`;
  return (
    <div className="space-y-5">
      <section className="surface-card space-y-4 p-5"><h2 className="text-base font-semibold">Thêm phạm vi mở</h2><p className="text-sm text-[#667085]">Mọi tính năng mặc định tắt. Nên mở thử cho một dự án trước.</p>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"><Labeled label="Tính năng" hint={FLAG_LABELS[form.name][1]}><select className="input-field" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })}>{Object.entries(FLAG_LABELS).map(([key, [name]]) => <option key={key} value={key}>{name}</option>)}</select></Labeled>
          <Labeled label="Không gian"><select className="input-field" value={form.workspace} onChange={(event) => setForm({ ...form, workspace: event.target.value, scopeKey: '*' })}><option value="INVESTOR">Chủ đầu tư</option><option value="CONTRACTOR">Nhà thầu</option></select></Labeled>
          {form.workspace === 'INVESTOR' && <Labeled label="Dự án"><select className="input-field" value={form.scopeKey} onChange={(event) => setForm({ ...form, scopeKey: event.target.value })}><option value="*">Mọi dự án</option>{directory?.projects.map((project) => <option key={project.id} value={project.id}>{project.tenDuAn}</option>)}</select></Labeled>}
          <Labeled label="Loại hồ sơ"><select className="input-field" value={form.caseType} onChange={(event) => setForm({ ...form, caseType: event.target.value })}><option value="*">Mọi loại</option>{Object.entries(CASE_TYPE_LABELS).filter(([key]) => !key.startsWith('LEGACY_')).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></Labeled></div>
        <button type="button" className="btn-secondary" onClick={() => setChanging({ ...form, enabled: true })}>Mở cho phạm vi này</button>
      </section>
      {!rows ? <Loading /> : !rows.length ? <Empty>Chưa mở tính năng nào.</Empty> : <div className="surface-card overflow-x-auto"><table className="w-full min-w-[640px] text-sm"><tbody>{rows.map((row) => <tr key={row.id}><td className="px-4 py-2.5 font-semibold">{FLAG_LABELS[row.name]?.[0] || row.name}</td><td className="px-4 py-2.5">{scope(row)}</td><td className="px-4 py-2.5"><span className={row.enabled ? 'status-approved' : 'status-neutral'}>{row.enabled ? 'Đang mở' : 'Đang tắt'}</span></td><td className="px-4 py-2.5">{row.reason}</td><td className="px-4 py-2.5 text-right"><button type="button" className="font-semibold text-primary-800" onClick={() => setChanging({ workspace: row.workspace, name: row.name, scopeKey: row.scopeKey, caseType: row.caseType, enabled: !row.enabled })}>{row.enabled ? 'Tắt' : 'Mở'}</button></td></tr>)}</tbody></table></div>}
      {changing && <ReasonDialog title={`${changing.enabled ? 'Mở' : 'Tắt'} "${FLAG_LABELS[changing.name][0]}"`} confirm={changing.enabled ? 'Mở' : 'Tắt'} onClose={() => setChanging(null)} onConfirm={async (reason) => { try { await wf.setFlag({ ...changing, reason }); setChanging(null); await load(); toast.success('Đã cập nhật'); } catch (error: any) { toast.error(error.message); } }}><p className="text-sm">{scope(changing)}</p></ReasonDialog>}
    </div>
  );
}
