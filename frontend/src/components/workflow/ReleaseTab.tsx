'use client';

import { PROCUREMENT, procurementLabel } from '@/lib/procurement';
import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { displayDate } from '@/lib/display-date';
import { wf } from '@/lib/workflow-api';
import { CASE_TYPE_LABELS, Directory, Issue, WorkflowDraft } from '@/lib/workflow-types';
import { Check, Empty, IssueList, Labeled, Loading, Modal, ReasonDialog } from './ui';

const SCOPES: Record<string, string> = { WORKSPACE: 'Toàn hệ thống', PROCUREMENT_TYPE: 'Theo loại dự án', PROJECT: 'Một dự án', PACKAGE: 'Một gói thầu' };
const PART: Record<string, string> = { steps: 'Bước', fields: 'Trường', documents: 'Văn bản', exports: 'Đầu ra', blockers: 'Quyết định', policy: 'Chính sách' };
const DETAIL: Record<string, string> = { title: 'tên', label: 'nhãn', type: 'loại', fields: 'trường trên màn hình', next: 'đường đi tiếp', when: 'điều kiện áp dụng', assignee: 'người xử lý', attachments: 'tệp phải nộp', documents: 'văn bản', templateVersionId: 'mẫu Word', bindings: 'gắn biến', repeats: 'dòng lặp', options: 'lựa chọn', source: 'nguồn giá trị', columns: 'cột', help: 'hướng dẫn', resolution: 'nội dung quyết định', editableFields: 'trường thẩm định được sửa', stepOrder: 'thứ tự', acknowledged: 'mục đã xem' };

/** Diễn giải một thay đổi bằng tên bước, trường, văn bản thay vì đường dẫn kỹ thuật. */
export function changeLabel(path: string, drafts: Array<Partial<WorkflowDraft> | undefined>): string {
  const [group, id, ...rest] = path.split('/').map((item) => item.replace(/~1/g, '/').replace(/~0/g, '~'));
  if (!PART[group]) return ({ title: 'Tên quy trình', description: 'Mô tả', source: 'Nguồn mở hồ sơ', entry: 'Bước đầu tiên', uniqueness: 'Chống mở trùng', onCompleted: 'Việc khi hoàn tất' } as Record<string, string>)[group] || group;
  const item: any = drafts.map((draft) => (draft as any)?.[group]?.[id]).find(Boolean);
  const field = (key: string) => drafts.map((draft) => draft?.fields?.[key]?.label).find(Boolean) || key;
  return `${PART[group]} "${item?.title || item?.label || id}"${rest.length ? `: ${DETAIL[rest[0]] || rest[0]}${rest[1] ? ` ${rest[0] === 'fields' ? `"${field(rest[1])}"` : rest.slice(1).filter((key) => !DETAIL[key] && !['byName', 'byOccurrence'].includes(key)).join(' ')}` : ''}` : ''}`;
}
export const changeText = (value: unknown): string => (value === undefined || value === null || value === '' ? '(không có)' : value === true ? 'Có' : value === false ? 'Không' : ['string', 'number'].includes(typeof value) ? String(value) : (value as any).title || (value as any).label || (Array.isArray(value) ? `${value.length} mục` : 'cấu hình chi tiết'));
const KIND: Record<string, string> = { added: 'Thêm', removed: 'Bỏ', changed: 'Sửa' };

export function ReleaseTab({ workflow, draft, dirty, issues, onValidate, onSelectIssue, directory, canPublish, onChanged }: { workflow: any; draft: WorkflowDraft; dirty: boolean; issues: Issue[] | null; onValidate: () => Promise<void>; onSelectIssue: (issue: Issue) => void; directory: Directory | null; canPublish: boolean; onChanged: () => Promise<unknown> }) {
  const [activations, setActivations] = useState<any[] | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [activating, setActivating] = useState<any>(null);
  const [ending, setEnding] = useState<any>(null);
  const [comparing, setComparing] = useState<{ left: any; right: any } | null>(null);
  const [checking, setChecking] = useState(false);
  const reload = useCallback(() => wf.activations().then((rows) => setActivations(rows.filter((row) => row.release.workflow.id === workflow.id))).catch(() => setActivations([])), [workflow.id]);
  useEffect(() => { reload(); }, [reload]);
  const errors = issues?.filter((issue) => issue.level === 'error') || [];
  const check = async () => { setChecking(true); await onValidate(); setChecking(false); };
  return (
    <div className="space-y-5">
      <section className="surface-card space-y-3 p-5">
        <div className="flex flex-wrap items-center gap-2"><h3 className="mr-auto font-semibold">Bản nháp</h3><button type="button" className="btn-secondary" disabled={checking} onClick={check}>{checking ? 'Đang kiểm tra…' : 'Kiểm tra'}</button>{canPublish && <button type="button" className="btn-primary disabled:opacity-50" disabled={dirty || !issues || errors.length > 0} onClick={() => setPublishing(true)}>Phát hành</button>}</div>
        {dirty && <p className="text-sm text-[#9A6700]">Lưu bản nháp trước khi phát hành. Nút Kiểm tra sẽ tự lưu.</p>}
        {issues && (issues.length ? <><p className="text-sm">{errors.length} lỗi, {issues.length - errors.length} cảnh báo. Chọn một dòng để mở chỗ cần sửa.</p><IssueList issues={issues} onSelect={onSelectIssue} /></> : <p className="text-sm text-[#287A4B]">Không có lỗi. Có thể phát hành.</p>)}
      </section>
      <section className="surface-card overflow-x-auto p-5"><h3 className="mb-3 font-semibold">Các bản đã phát hành</h3>
        {!workflow.releases.length ? <Empty>Chưa phát hành bản nào.</Empty> : <table className="w-full min-w-[640px] text-sm"><thead><tr>{['Bản', 'Nội dung thay đổi', 'Ngày', 'Hồ sơ', ''].map((label) => <th key={label} className="px-3 py-2 text-left">{label}</th>)}</tr></thead><tbody>{workflow.releases.map((release: any, index: number) => <tr key={release.id}><td className="px-3 py-2 font-semibold">v{release.version}</td><td className="px-3 py-2">{release.note}</td><td className="whitespace-nowrap px-3 py-2">{displayDate(release.publishedAt, 'dd/MM/yyyy HH:mm')}</td><td className="px-3 py-2">{release._count.cases}</td><td className="space-x-3 whitespace-nowrap px-3 py-2 text-right">{workflow.releases[index + 1] && <button type="button" className="font-semibold text-primary-800" onClick={() => setComparing({ left: workflow.releases[index + 1], right: release })}>So với v{workflow.releases[index + 1].version}</button>}{canPublish && <button type="button" className="font-semibold text-primary-800" onClick={() => setActivating(release)}>Đưa vào sử dụng</button>}</td></tr>)}</tbody></table>}
      </section>
      <section className="surface-card overflow-x-auto p-5"><h3 className="mb-1 font-semibold">Phạm vi đang áp dụng</h3><p className="mb-3 text-sm text-[#667085]">Phạm vi hẹp hơn được ưu tiên. Hồ sơ đang chạy giữ nguyên bản đã mở; muốn quay lui thì đưa bản cũ vào sử dụng lại.</p>
        {!activations ? <Loading /> : !activations.length ? <Empty>Chưa áp dụng ở đâu.</Empty> : <table className="w-full min-w-[640px] text-sm"><thead><tr>{['Bản', 'Phạm vi', 'Hiệu lực', 'Lý do', ''].map((label) => <th key={label} className="px-3 py-2 text-left">{label}</th>)}</tr></thead><tbody>{activations.map((row) => <tr key={row.id} className={row.active ? '' : 'text-[#667085]'}><td className="px-3 py-2 font-semibold">v{row.release.version}</td><td className="px-3 py-2">{SCOPES[row.scopeKind]}{row.scopeKind !== 'WORKSPACE' ? `: ${(row.scopeKind === 'PROCUREMENT_TYPE' && procurementLabel(row.scopeKey)) || row.scopeName}` : ''}{row.exclusive ? ' · bắt buộc dùng bản này' : ''}</td><td className="px-3 py-2">{displayDate(row.effectiveFrom, 'dd/MM/yyyy HH:mm')} → {row.effectiveTo ? displayDate(row.effectiveTo, 'dd/MM/yyyy HH:mm') : 'nay'}{row.active ? ' (đang dùng)' : ''}</td><td className="px-3 py-2">{row.reason}</td><td className="px-3 py-2 text-right">{canPublish && (!row.effectiveTo || new Date(row.effectiveTo) > new Date()) && <button type="button" className="font-semibold text-[#B42318]" onClick={() => setEnding(row)}>Kết thúc</button>}</td></tr>)}</tbody></table>}
      </section>
      {publishing && <ReasonDialog title={`Phát hành bản v${(workflow.releases[0]?.version || 0) + 1}`} label="Nội dung thay đổi" confirm="Phát hành" onClose={() => setPublishing(false)} onConfirm={async (note) => { try { const release = await wf.publish(workflow.id, workflow.draftRevision, note); toast.success(`Đã phát hành v${release.version}. Bản này chưa áp dụng cho tới khi đưa vào sử dụng.`); setPublishing(false); await onChanged(); } catch (error: any) { toast.error(error.message); } }}><p className="text-sm">Bản phát hành không sửa được. Muốn thay đổi thì phát hành bản mới.</p></ReasonDialog>}
      {activating && <ActivateDialog release={activating} workflow={workflow} directory={directory} onClose={() => setActivating(null)} onDone={async () => { setActivating(null); await Promise.all([reload(), onChanged()]); }} />}
      {ending && <ReasonDialog title={`Kết thúc hiệu lực v${ending.release.version}`} confirm="Kết thúc hiệu lực" danger onClose={() => setEnding(null)} onConfirm={async (reason) => { try { await wf.endActivation(ending.id, reason); toast.success('Đã kết thúc'); setEnding(null); await reload(); } catch (error: any) { toast.error(error.message); } }}><p className="text-sm">Hồ sơ mới ở phạm vi này sẽ dùng phạm vi rộng hơn nếu có. Hồ sơ đang chạy không đổi.</p></ReasonDialog>}
      {comparing && <CompareDialog {...comparing} draft={draft} onClose={() => setComparing(null)} />}
    </div>
  );
}

function CompareDialog({ left, right, draft, onClose }: { left: any; right: any; draft: WorkflowDraft; onClose: () => void }) {
  const [rows, setRows] = useState<any[] | null>(null);
  const [manifests, setManifests] = useState<any[]>([]);
  useEffect(() => { Promise.all([wf.compareReleases(left.id, right.id), wf.release(left.id), wf.release(right.id)]).then(([changes, a, b]) => { setManifests([b.manifest, a.manifest]); setRows(changes); }).catch((error) => { toast.error(error.message); setRows([]); }); }, [left.id, right.id]);
  return <Modal wide title={`Thay đổi từ v${left.version} sang v${right.version}`} onClose={onClose}>{!rows ? <Loading /> : !rows.length ? <Empty>Hai bản giống nhau.</Empty> : <table className="w-full text-sm"><thead><tr>{['', 'Chỗ thay đổi', 'Trước', 'Sau'].map((label) => <th key={label} className="px-3 py-2 text-left">{label}</th>)}</tr></thead><tbody>{rows.map((row) => <tr key={row.path}><td className="px-3 py-2">{KIND[row.kind]}</td><td className="px-3 py-2">{changeLabel(row.path, [...manifests, draft])}</td><td className="px-3 py-2">{changeText(row.before)}</td><td className="px-3 py-2">{changeText(row.after)}</td></tr>)}</tbody></table>}</Modal>;
}

function ActivateDialog({ release, workflow, directory, onClose, onDone }: { release: any; workflow: any; directory: Directory | null; onClose: () => void; onDone: () => Promise<void> }) {
  const [scopeKind, setScopeKind] = useState(workflow.projectId ? 'PROJECT' : 'WORKSPACE');
  const [projectId, setProjectId] = useState(workflow.projectId || '');
  const [scopeKey, setScopeKey] = useState(workflow.projectId || '');
  const [packages, setPackages] = useState<any[] | null>(null);
  const [exclusive, setExclusive] = useState(false);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const contractor = workflow.workspace === 'CONTRACTOR';
  useEffect(() => { if (scopeKind !== 'PACKAGE' || !projectId) return; setPackages(null); wf.packages(projectId).then(setPackages).catch(() => setPackages([])); }, [scopeKind, projectId]);
  const scopes = Object.entries(SCOPES).filter(([key]) => (contractor ? key === 'WORKSPACE' : !workflow.projectId || key === 'PROJECT' || key === 'PACKAGE'));
  const iso = (value: string) => (value ? new Date(value).toISOString() : undefined);
  return (
    <ReasonDialog title={`Đưa v${release.version} vào sử dụng`} confirm="Đưa vào sử dụng" onClose={onClose} onConfirm={async (reason) => { try { await wf.activate(release.id, { scopeKind, scopeKey: scopeKind === 'WORKSPACE' ? undefined : scopeKind === 'PROJECT' ? projectId : scopeKey, exclusive, effectiveFrom: iso(from), effectiveTo: iso(to), reason }); toast.success('Đã đưa vào sử dụng'); await onDone(); } catch (error: any) { toast.error(error.message); } }}>
      <p className="text-sm">Chỉ hồ sơ mở sau thời điểm này dùng v{release.version}. Hồ sơ mới chỉ mở được khi cờ "Mở hồ sơ mới" đã bật.{!contractor && !CASE_TYPE_LABELS[workflow.caseType] ? ' Người lập cần quyền "Tạo tài liệu" để mở loại hồ sơ này.' : ''}</p>
      <Labeled label="Phạm vi"><select className="input-field" value={scopeKind} onChange={(event) => { setScopeKind(event.target.value); setScopeKey(''); }}>{scopes.map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></Labeled>
      {scopeKind === 'PROCUREMENT_TYPE' && <Labeled label="Loại dự án" required><select className="input-field" value={scopeKey} onChange={(event) => setScopeKey(event.target.value)}><option value="">— Chọn —</option>{Object.entries(PROCUREMENT).map(([code, item]) => <option key={code} value={code}>{item.label}</option>)}</select></Labeled>}
      {['PROJECT', 'PACKAGE'].includes(scopeKind) && <Labeled label="Dự án" required><select className="input-field" disabled={!!workflow.projectId} value={projectId} onChange={(event) => { setProjectId(event.target.value); setScopeKey(''); }}><option value="">— Chọn dự án —</option>{directory?.projects.map((project) => <option key={project.id} value={project.id}>{project.tenDuAn}</option>)}</select></Labeled>}
      {scopeKind === 'PACKAGE' && projectId && (packages ? packages.length ? <Labeled label="Gói thầu" required><select className="input-field" value={scopeKey} onChange={(event) => setScopeKey(event.target.value)}><option value="">— Chọn gói —</option>{packages.map((item) => <option key={item.key} value={item.key}>{item.title}</option>)}</select></Labeled> : <p className="text-sm text-[#9A6700]">Dự án chưa có KHLCNT đã duyệt.</p> : <Loading />)}
      {scopeKind !== 'WORKSPACE' && <Check label="Bắt buộc dùng bản riêng, hết hạn thì dừng chứ không dùng bản chung" checked={exclusive} onChange={setExclusive} />}
      <div className="grid gap-4 sm:grid-cols-2"><Labeled label="Bắt đầu" hint="Để trống: ngay bây giờ"><input type="datetime-local" className="input-field" value={from} onChange={(event) => setFrom(event.target.value)} /></Labeled><Labeled label="Kết thúc" hint="Để trống: không giới hạn"><input type="datetime-local" className="input-field" value={to} onChange={(event) => setTo(event.target.value)} /></Labeled></div>
    </ReasonDialog>
  );
}
