'use client';

import { useMemo, useState } from 'react';
import { Play } from 'lucide-react';
import { wf } from '@/lib/workflow-api';
import { Directory, STEP_TYPE_LABELS, StepType, WorkflowDraft } from '@/lib/workflow-types';
import { sampleInput } from './sample';
import { Empty, IssueList, Loading } from './ui';
import { displayValue, ValueInput } from './ValueInput';

export interface Sample { data: Record<string, any>; source: Record<string, any> }
const STATUS: Record<string, string> = { DONE: 'Đi qua', PASSED: 'Đi qua', ACTIVE: 'Dừng tại đây', SKIPPED: 'Bỏ qua' };

export function SimulateTab({ id, draft, directory, sample, onSample, onPreview }: { id: string; draft: WorkflowDraft; directory: Directory | null; sample: Sample; onSample: (value: Sample) => void; onPreview: (code: string) => void }) {
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const inputs = useMemo(() => Object.values(draft.fields).filter((field) => field.source.kind === 'INPUT' && field.type !== 'file' && !field.retired), [draft.fields]);
  const run = async () => { setBusy(true); setError(null); try { setResult(await wf.simulate(id, { ...sample, draft })); } catch (failure) { setError(failure); setResult(null); } finally { setBusy(false); } };
  const who = (assignee: any) => (!assignee ? 'Người lập' : assignee.kind === 'PERMISSION' ? `Người có quyền ${directory?.permissions.find((item) => item.key === assignee.value)?.displayName || assignee.value}` : assignee.kind === 'DYNAMIC_ROLE' ? `Vai trò ${assignee.value}` : assignee.kind === 'USER' ? directory?.users.find((item) => item.id === assignee.value)?.name || 'Người đã chọn' : assignee.kind === 'PROJECT_OWNER' ? 'Chủ dự án' : assignee.kind === 'PROJECT_MEMBER' ? 'Thành viên dự án' : 'Người lập');
  return (
    <div className="grid gap-5 xl:grid-cols-2">
      <section className="surface-card space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">Dữ liệu thử</h3><div className="flex gap-2"><button type="button" className="btn-neutral" onClick={() => onSample({ data: {}, source: {} })}>Để trống</button><button type="button" className="btn-neutral" onClick={() => onSample(sampleInput(draft))}>Điền mẫu</button><button type="button" className="btn-primary" disabled={busy} onClick={run}><Play className="h-4 w-4" />Chạy thử</button></div></div>
        <p className="text-sm text-[#667085]">Chạy thử dùng cả thay đổi chưa lưu. Không tạo hồ sơ, không giao việc, không gửi thông báo.</p>
        <div className="max-h-[70vh] space-y-3 overflow-y-auto pr-1">{inputs.map((field) => <div key={field.key}><label htmlFor={`thu-${field.key}`} className="mb-1 block text-sm font-medium">{field.label}</label><ValueInput id={`thu-${field.key}`} field={{ ...field, key: 'thu' }} value={sample.data[field.key]} onChange={(value) => { const data = { ...sample.data }; if (value === null) delete data[field.key]; else data[field.key] = value; onSample({ ...sample, data }); }} /></div>)}</div>
      </section>
      <section className="surface-card space-y-4 p-5" aria-live="polite"><h3 className="font-semibold">Đường đi</h3>
        {busy && <Loading label="Đang chạy thử" />}
        {error && <div role="alert"><p className="text-sm text-[#B42318]">{error.message}</p><IssueList issues={error.issues || []} /></div>}
        {!busy && !result && !error && <Empty>Nhập dữ liệu rồi chọn Chạy thử.</Empty>}
        {!busy && result && <>
          <ol className="space-y-2">{result.steps.map((step: any, index: number) => <li key={step.key} className={`rounded-md border p-3 text-sm ${step.status === 'SKIPPED' ? 'border-dashed text-[#667085]' : ''}`}><p><strong>{index + 1}. {step.title}</strong> · {STEP_TYPE_LABELS[step.type as StepType]} · {STATUS[step.status]}</p>{step.reason && <p>{step.reason}</p>}{step.status !== 'SKIPPED' && step.type !== 'END' && <p>Người xử lý: {who(step.assignee)}</p>}{step.attachments.length > 0 && <p>Tệp phải nộp: {step.attachments.join(', ')}</p>}{step.missing.length > 0 && <p className="text-[#9A6700]">Còn thiếu: {step.missing.join('; ')}</p>}{step.documents.length > 0 && <p className="mt-1 flex flex-wrap gap-3">{step.documents.map((code: string) => <button key={code} type="button" className="font-semibold text-primary-800" onClick={() => onPreview(code)}>Xem thử {draft.documents[code]?.title || code}</button>)}</p>}</li>)}</ol>
          {result.blocked ? <p role="alert" className="text-sm text-[#B42318]">Dừng lại: {result.blocked.message}</p> : <p className="text-sm">Kết thúc: <strong>{result.outcome === 'SUCCESS' ? 'thành công' : result.outcome === 'FAILED' ? 'không thành công' : 'chưa xác định'}</strong></p>}
          <details className="text-sm"><summary className="cursor-pointer font-medium">Giá trị hệ thống tính</summary><dl className="mt-2 grid grid-cols-2 gap-1">{Object.values(draft.fields).filter((field) => field.source.kind === 'COMPUTED').map((field) => <div key={field.key} className="contents"><dt>{field.label}</dt><dd>{displayValue(field, result.data[field.key])}</dd></div>)}</dl></details>
        </>}
      </section>
    </div>
  );
}
