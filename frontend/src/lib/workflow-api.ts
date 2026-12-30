import type { LiveDocument } from '@/components/LivePreview';
import { request } from './api';
import type { Capabilities, Directory, EditableContent, Issue, ParagraphEdit, TemplateAnalysis, WorkflowDraft } from './workflow-types';

const match = (revision: number) => ({ 'If-Match': `"${revision}"` });
const send = <T = any>(method: string, url: string, body?: unknown, headers?: Record<string, string>) => request<T>(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
const id = encodeURIComponent;

async function raw(url: string, options: RequestInit = {}): Promise<Response> {
  const response = await fetch(`/api${url}`, { ...options, headers: { Authorization: `Bearer ${localStorage.getItem('token')}`, ...(options.headers as Record<string, string>) }, signal: AbortSignal.timeout(120_000) });
  if (response.ok) return response;
  const error = await response.json().catch(() => ({ message: `Máy chủ trả lỗi ${response.status}` }));
  throw Object.assign(new Error(Array.isArray(error.message) ? error.message.join(', ') : error.message), { status: response.status, code: error.code, issues: error.issues, fieldKey: error.fieldKey, details: error.details });
}
async function sendFile<T = any>(url: string, file: File, fields: Record<string, string> = {}, headers?: Record<string, string>): Promise<T> {
  const form = new FormData();
  Object.entries(fields).forEach(([key, value]) => form.append(key, value));
  form.append('file', file);
  return (await raw(url, { method: 'POST', body: form, headers })).json();
}

/** Tải tệp và mở hộp lưu bằng tên máy chủ trả về. */
export async function saveFile(url: string, options: RequestInit = {}): Promise<void> {
  const response = await raw(url, options);
  const name = /filename\*=UTF-8''([^;]+)/.exec(response.headers.get('Content-Disposition') || '')?.[1];
  const href = URL.createObjectURL(await response.blob());
  const anchor = Object.assign(document.createElement('a'), { href, download: name ? decodeURIComponent(name) : 'tai-lieu.docx' });
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(href), 10_000);
}
export const fetchBlob = async (url: string, options: RequestInit = {}) => (await raw(url, options)).blob();
export const jsonBody = (body: unknown): RequestInit => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
export const newKey = () => crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;

/** Xóa bản nháp chưa trình lần nào. Hồ sơ đã trình phải hủy trong trang hồ sơ vì cần ghi lý do. */
export async function deleteDraftCase(caseId: string): Promise<void> {
  const view = await wf.current(caseId);
  const action = view.actions?.find((item: any) => item.action === 'CANCEL');
  if (!action || action.needsNote) throw new Error('Hồ sơ này đã từng được trình. Mở hồ sơ để hủy và ghi lý do.');
  await wf.act(caseId, view.revision, newKey(), { action: 'CANCEL' });
}

export const wf = {
  capabilities: () => request<Capabilities>('/v2/capabilities'),
  // Cấu hình
  directory: () => request<Directory>('/v2/admin/directory'),
  packages: (projectId: string) => request<Array<{ key: string; title: string }>>(`/v2/admin/projects/${id(projectId)}/packages`),
  templates: () => request<any[]>('/v2/admin/templates'),
  createTemplate: (file: File, fields: { code: string; title: string; note?: string }) => sendFile('/v2/admin/templates', file, fields as Record<string, string>),
  addVersion: (templateId: string, file: File, note = '') => sendFile(`/v2/admin/templates/${id(templateId)}/versions`, file, { note }),
  analysis: (versionId: string) => request<{ id: string; version: number; fileName: string; templateId: string; sha256: string; template: { code: string; title: string }; analysis: TemplateAnalysis }>(`/v2/admin/template-versions/${id(versionId)}/analysis`),
  inspectTemplate: (file: File) => sendFile<{ analysis: TemplateAnalysis; labels: Record<string, string>; repairs: number }>('/v2/admin/templates/inspect', file),
  templateContent: (versionId: string) => request<EditableContent>(`/v2/admin/template-versions/${id(versionId)}/content`),
  editTemplate: (versionId: string, edits: ParagraphEdit[], note?: string, labels?: Record<string, string>) => send<{ templateId: string; versionId: string; version: number; analysis: TemplateAnalysis; changes: number }>('POST', `/v2/admin/template-versions/${id(versionId)}/edit`, { edits, note, labels }),
  updateTemplate: (templateId: string, body: { title?: string; retired?: boolean }) => send('PATCH', `/v2/admin/templates/${id(templateId)}`, body),
  flows: () => request<any[]>('/v2/admin/flows'),
  enableFlow: (code: string, body: unknown) => send('POST', `/v2/admin/flows/${id(code)}/enable`, body),
  disableFlow: (code: string, reason: string) => send('POST', `/v2/admin/flows/${id(code)}/disable`, { reason }),
  applyWorkflow: (workflowId: string, revision: number, note: string) => send<{ version: number; scopes: number; open: boolean }>('POST', `/v2/admin/workflows/${id(workflowId)}/apply`, { note }, match(revision)),
  repairTemplates: (workflowId: string) => send<{ report: Array<{ code: string; title: string; fixed: number; remaining: number }> }>('POST', `/v2/admin/workflows/${id(workflowId)}/repair-templates`, {}),
  compareTemplates: (left: string, right: string) => request<{ changes: Array<{ kind: 'added' | 'removed'; text: string }> }>(`/v2/admin/template-versions/${id(left)}/compare/${id(right)}`),
  fields: () => request<any[]>('/v2/admin/fields'),
  saveField: (definition: unknown, expectedVersion?: number) => send('PUT', '/v2/admin/fields', { definition, expectedVersion }),
  enableShortFlow: () => send<Capabilities>('POST', '/v2/admin/short-flow/enable', {}),
  presets: () => request<any[]>('/v2/admin/presets'),
  importPresets: (codes: string[], dryRun: boolean) => send('POST', '/v2/admin/presets/import', { codes, dryRun }),
  workflows: () => request<any[]>('/v2/admin/workflows'),
  updateWorkflow: (workflowId: string, body: { title?: string; retired?: boolean }) => send('PATCH', `/v2/admin/workflows/${id(workflowId)}`, body),
  copyWorkflow: (workflowId: string, body: { title: string; code: string; projectId?: string | null }) => send('POST', `/v2/admin/workflows/${id(workflowId)}/copy`, body),
  deleteWorkflow: (workflowId: string) => send('DELETE', `/v2/admin/workflows/${id(workflowId)}`),
  createWorkflow: (body: unknown) => send('POST', '/v2/admin/workflows', body),
  workflow: (workflowId: string) => request<any>(`/v2/admin/workflows/${id(workflowId)}`),
  saveDraft: (workflowId: string, revision: number, draft: WorkflowDraft) => send('PUT', `/v2/admin/workflows/${id(workflowId)}/draft`, { draft }, match(revision)),
  validate: (workflowId: string) => send<{ draftRevision: number; publishable: boolean; issues: Issue[] }>('POST', `/v2/admin/workflows/${id(workflowId)}/validate`, {}),
  simulate: (workflowId: string, body: unknown) => send('POST', `/v2/admin/workflows/${id(workflowId)}/simulate`, body),
  attachTemplate: (workflowId: string, revision: number, body: unknown) => send('POST', `/v2/admin/workflows/${id(workflowId)}/attach-template`, body, match(revision)),
  configHistory: (workflowId: string) => request<any[]>(`/v2/admin/workflows/${id(workflowId)}/history`),
  restore: (workflowId: string, revision: number, eventId: string) => send('POST', `/v2/admin/workflows/${id(workflowId)}/restore`, { eventId }, match(revision)),
  upstream: (workflowId: string) => request<any>(`/v2/admin/workflows/${id(workflowId)}/upstream`),
  merge: (workflowId: string, revision: number, body: unknown) => send('POST', `/v2/admin/workflows/${id(workflowId)}/merge`, body, match(revision)),
  publish: (workflowId: string, revision: number, note: string) => send('POST', '/v2/admin/releases', { workflowId, note }, match(revision)),
  release: (releaseId: string) => request<any>(`/v2/admin/releases/${id(releaseId)}`),
  compareReleases: (left: string, right: string) => request<any[]>(`/v2/admin/releases/${id(left)}/compare/${id(right)}`),
  activate: (releaseId: string, body: unknown) => send('POST', `/v2/admin/releases/${id(releaseId)}/activate`, body),
  activations: () => request<any[]>('/v2/admin/activations'),
  endActivation: (activationId: string, reason: string) => send('POST', `/v2/admin/activations/${id(activationId)}/end`, { reason }),
  flags: () => request<any[]>('/v2/admin/flags'),
  setFlag: (body: unknown) => send('PUT', '/v2/admin/flags', body),
  shadow: (documentId: string, releaseId: string) => send('POST', '/v2/admin/shadow', { documentId, releaseId }),
  // Hồ sơ
  options: (projectId?: string) => request<any[]>(`/v2/case-options${projectId ? `?projectId=${id(projectId)}` : ''}`),
  cases: (query: Record<string, string>) => request<{ items: any[]; total: number; page: number }>(`/v2/cases?${new URLSearchParams(Object.entries(query).filter(([, value]) => value))}`),
  createCase: (body: unknown, key: string) => send('POST', '/v2/cases', body, { 'Idempotency-Key': key }),
  /** Mở một gói thầu dưới 100 triệu và điền sẵn tên gói. Trả mã hồ sơ. */
  openShort: async (projectId: string, name: string, key: string): Promise<string> => {
    const created = await wf.createCase({ workspace: 'INVESTOR', caseType: 'SHORT', projectId, title: name }, key);
    await wf.saveData(created.id, created.revision, { tenGoi: name }).catch(() => undefined);
    return created.id;
  },
  live: (caseId: string, code: string, changes: unknown) => send<LiveDocument>('POST', `/v2/cases/${id(caseId)}/live/${id(code)}`, { changes }),
  current: (caseId: string) => request<any>(`/v2/cases/${id(caseId)}/current`),
  history: (caseId: string) => request<any>(`/v2/cases/${id(caseId)}/history`),
  recipients: (caseId: string, stepKey: string) => request<any[]>(`/v2/cases/${id(caseId)}/recipients?stepKey=${id(stepKey)}`),
  saveData: (caseId: string, revision: number, changes: unknown) => send('PATCH', `/v2/cases/${id(caseId)}/data`, { changes }, match(revision)),
  upload: (caseId: string, revision: number, code: string, file: File) => sendFile(`/v2/cases/${id(caseId)}/files/${id(code)}`, file, {}, match(revision)),
  fileContent: (caseId: string, artifactId: string) => request<EditableContent & { revision: number; editable: boolean; stale: boolean }>(`/v2/cases/${id(caseId)}/files/${id(artifactId)}/content`),
  editFile: (caseId: string, revision: number, artifactId: string, edits: ParagraphEdit[], note?: string) => send('POST', `/v2/cases/${id(caseId)}/files/${id(artifactId)}/edit`, { edits, note }, match(revision)),
  render: (caseId: string, revision: number, body: { stepKey?: string; resetCode?: string }) => send('POST', `/v2/cases/${id(caseId)}/render`, body, match(revision)),
  removeFile: (caseId: string, revision: number, artifactId: string, reason: string) => send('DELETE', `/v2/cases/${id(caseId)}/files/${id(artifactId)}?reason=${id(reason)}`, undefined, match(revision)),
  act: (caseId: string, revision: number, key: string, body: unknown) => send('POST', `/v2/cases/${id(caseId)}/actions`, body, { ...match(revision), 'Idempotency-Key': key }),
  resync: (caseId: string, revision: number, body: unknown) => send('POST', `/v2/cases/${id(caseId)}/resync`, body, match(revision)),
  upgradePreview: (caseId: string, revision: number, releaseId: string) => send('POST', `/v2/cases/${id(caseId)}/upgrade/preview`, { releaseId }, match(revision)),
  upgrade: (caseId: string, revision: number, body: unknown) => send('POST', `/v2/cases/${id(caseId)}/upgrade`, body, match(revision)),
};
