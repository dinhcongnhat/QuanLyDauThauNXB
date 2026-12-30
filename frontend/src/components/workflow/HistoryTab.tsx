'use client';

import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { displayDate } from '@/lib/display-date';
import { wf } from '@/lib/workflow-api';
import type { WorkflowDraft } from '@/lib/workflow-types';
import { changeLabel, changeText } from './ReleaseTab';
import { Check, Empty, Loading } from './ui';

const ACTIONS: Record<string, string> = { WORKFLOW_CREATED: 'Tạo quy trình', DRAFT_SAVED: 'Lưu bản nháp', TEMPLATE_ATTACHED: 'Gắn mẫu Word', DRAFT_RESTORED: 'Khôi phục bản nháp', UPSTREAM_MERGED: 'Nhận bản chuẩn', RELEASE_PUBLISHED: 'Phát hành', ACTIVATED: 'Đưa vào sử dụng', DEACTIVATED: 'Kết thúc hiệu lực', PRESET_IMPORTED: 'Nhập từ bộ khởi tạo' };

export function HistoryTab({ workflow, draft, dirty, readOnly, onReplaced }: { workflow: any; draft: WorkflowDraft; dirty: boolean; readOnly: boolean; onReplaced: () => Promise<unknown> }) {
  const [rows, setRows] = useState<any[] | null>(null);
  const [asking, setAsking] = useState('');
  useEffect(() => { wf.configHistory(workflow.id).then(setRows).catch((error) => { toast.error(error.message); setRows([]); }); }, [workflow.id, workflow.draftRevision]);
  const restore = async (eventId: string) => { try { await wf.restore(workflow.id, workflow.draftRevision, eventId); toast.success('Đã khôi phục bản nháp'); setAsking(''); await onReplaced(); } catch (error: any) { toast.error(error.message); } };
  return (
    <div className="space-y-5">
      {workflow.baseRelease && <Upstream workflow={workflow} draft={draft} disabled={dirty || readOnly} onReplaced={onReplaced} />}
      <section className="surface-card p-5"><h3 className="mb-3 font-semibold">Nhật ký thay đổi</h3>{!rows ? <Loading /> : !rows.length ? <Empty>Chưa có thay đổi.</Empty> : <ol className="divide-y">{rows.map((row) => <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"><div><p><strong>{ACTIONS[row.action] || row.action}</strong>{row.after?.version ? ` v${row.after.version}` : ''}</p><p className="text-[#667085]">{row.actorName} · {displayDate(row.createdAt, 'dd/MM/yyyy HH:mm')}{row.reason ? ` · ${row.reason}` : ''}</p></div>
        {row.restorable && !readOnly && (asking === row.id ? <span className="flex items-center gap-3">Thay bản nháp hiện tại?<button type="button" className="font-semibold text-primary-800" onClick={() => restore(row.id)}>Khôi phục</button><button type="button" onClick={() => setAsking('')}>Thôi</button></span> : <button type="button" className="font-semibold text-primary-800 disabled:opacity-50" disabled={dirty} title={dirty ? 'Lưu hoặc bỏ thay đổi trước' : undefined} onClick={() => setAsking(row.id)}>Quay về trước thay đổi này</button>)}</li>)}</ol>}</section>
    </div>
  );
}

function Upstream({ workflow, draft, disabled, onReplaced }: { workflow: any; draft: WorkflowDraft; disabled: boolean; onReplaced: () => Promise<unknown> }) {
  const [diff, setDiff] = useState<any>(null);
  const [accepted, setAccepted] = useState<Set<string>>(new Set());
  const [resolutions, setResolutions] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => wf.upstream(workflow.id).then((value) => { setDiff(value); setAccepted(new Set(value.changes.filter((item: any) => !item.conflict).map((item: any) => item.path))); setResolutions({}); }).catch((error) => toast.error(error.message)), [workflow.id]);
  useEffect(() => { load(); }, [load, workflow.draftRevision]);
  if (!diff) return <Loading label="Đang so với bản chuẩn" />;
  const conflicts = diff.changes.filter((item: any) => item.conflict);
  const label = (path: string, item: any) => changeLabel(path, [draft, { [path.split('/')[0]]: { [path.split('/')[1]]: item.theirs } } as any]);
  const merge = async () => { setBusy(true); try { await wf.merge(workflow.id, workflow.draftRevision, { releaseId: diff.targetReleaseId, accepted: [...accepted], resolutions }); toast.success(`Đã nhận bản chuẩn v${diff.targetVersion} vào bản nháp`); await onReplaced(); } catch (error: any) { toast.error(error.message); } finally { setBusy(false); } };
  return (
    <section className="surface-card space-y-3 p-5"><h3 className="font-semibold">Thay đổi từ bản chuẩn {workflow.baseRelease.workflow.code}</h3>
      {diff.baseVersion === diff.targetVersion ? <p className="text-sm text-[#667085]">Đang theo bản chuẩn mới nhất, v{diff.baseVersion}.</p> : <>
        <p className="text-sm">Bản riêng tạo từ v{diff.baseVersion}, bản chuẩn hiện là v{diff.targetVersion}. Tùy chỉnh riêng được giữ nguyên; chọn những thay đổi muốn nhận.</p>
        <ul className="space-y-2">{diff.changes.filter((item: any) => !item.conflict).map((item: any) => <li key={item.path}><Check label={`${label(item.path, item)}: ${changeText(item.base)} → ${changeText(item.theirs)}`} checked={accepted.has(item.path)} onChange={(on) => { const next = new Set(accepted); if (on) next.add(item.path); else next.delete(item.path); setAccepted(next); }} /></li>)}</ul>
        {conflicts.length > 0 && <div className="space-y-2"><p className="text-sm font-medium text-[#B42318]">Hai bên cùng sửa, cần chọn từng mục:</p>{conflicts.map((item: any) => <fieldset key={item.path} className="rounded-md border p-3 text-sm"><legend className="px-1 font-medium">{label(item.path, item)}</legend>{[['OURS', `Giữ của dự án: ${changeText(item.ours)}`], ['THEIRS', `Theo bản chuẩn: ${changeText(item.theirs)}`]].map(([key, name]) => <label key={key} className="mr-6 inline-flex items-center gap-2"><input type="radio" name={item.path} checked={resolutions[item.path] === key} onChange={() => setResolutions({ ...resolutions, [item.path]: key })} />{name}</label>)}</fieldset>)}</div>}
        <button type="button" className="btn-primary disabled:opacity-50" disabled={disabled || busy || conflicts.some((item: any) => !resolutions[item.path])} onClick={merge}>Nhận vào bản nháp</button>
        {disabled && <p className="text-sm text-[#9A6700]">Lưu hoặc bỏ thay đổi hiện tại trước khi nhận.</p>}
      </>}
    </section>
  );
}
