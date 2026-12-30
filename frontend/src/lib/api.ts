import type { LiveDocument } from '@/components/LivePreview';
import { DynamicRole, Permission, ProjectRecord, RoleWithPermissions, SecurityAuditLog, User } from './types';

const API_BASE = '/api';
const pendingReads = new Map<string, Promise<unknown>>();

export function request<T>(url: string, options: RequestInit = {}): Promise<T> {
  const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
  const method = (options.method || 'GET').toUpperCase();
  const shared = typeof window !== 'undefined' && method === 'GET' &&
    !options.signal && !options.headers && Object.keys(options).length <= 1;
  if (typeof window !== 'undefined' && method !== 'GET') {
    pendingReads.clear();
    return fetchJson<T>(url, options, token).finally(() => pendingReads.clear());
  }
  if (!shared || !token) return fetchJson<T>(url, options, token);

  const key = `${token}:${url}`;
  const pending = pendingReads.get(key);
  if (pending) return pending as Promise<T>;
  const result = fetchJson<T>(url, options, token).finally(() => {
    if (pendingReads.get(key) === result) pendingReads.delete(key);
  });
  pendingReads.set(key, result);
  return result;
}

async function fetchJson<T>(url: string, options: RequestInit, token: string | null): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const signal = options.signal ?? AbortSignal.timeout(45_000);
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${url}`, { ...options, headers, signal });
  } catch (error) {
    if (signal.reason instanceof DOMException && signal.reason.name === 'TimeoutError') {
      throw new Error('Máy chủ phản hồi quá chậm. Vui lòng thử lại.');
    }
    throw error;
  }

  if (
    res.status === 401 && token && url !== '/auth/login' &&
    typeof window !== 'undefined' && localStorage.getItem('token') === token
  ) {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    localStorage.removeItem('activeView');
    if (window.location.pathname !== '/login') {
      window.location.replace('/login');
    }
  }

  if (!res.ok) {
    const error = await res.json().catch(() => ({ message: 'Request failed' }));
    const err = new Error(Array.isArray(error.message) ? error.message.join(', ') : (error.message || `HTTP ${res.status}`)) as Error & {
      code?: string;
      mfaRequired?: boolean;
      retryAfter?: number;
      status?: number;
      issues?: any[];
      fieldKey?: string;
      details?: any;
    };
    err.code = error.code;
    err.mfaRequired = Boolean(error.mfaRequired);
    err.retryAfter = error.retryAfter;
    err.status = res.status;
    err.issues = error.issues;
    err.fieldKey = error.fieldKey;
    err.details = error.details;
    throw err;
  }

  return res.json();
}

export const api = {
  // ── Project ────────────────────────────────────────────────
  getProjects: () => request<{ projects: any[]; pagination?: any }>('/projects'),
  getProject: (id: string) => request<any>(`/projects/${encodeURIComponent(id)}`),
  getProjectSummary: (id: string) => request<any>(`/projects/${encodeURIComponent(id)}/summary`),
  getProjectLogs: (id: string, stepKey?: string) =>
    request<any[]>(`/projects/${encodeURIComponent(id)}/logs${stepKey ? `?stepKey=${encodeURIComponent(stepKey)}` : ''}`),
  createProject: (tenDuAn: string, procurementType: string, memberIds?: string[]) =>
    request<any>('/projects', {
      method: 'POST',
      body: JSON.stringify({ tenDuAn, procurementType, memberIds }),
    }),
  updateProject: (id: string, data: { status?: string; tenDuAn?: string; memberIds?: string[] }) =>
    request<any>(`/projects/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),
  deleteProject: (id: string) =>
    request<any>(`/projects/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  getProjectRecords: (id: string) =>
    request<ProjectRecord[]>(`/projects/${encodeURIComponent(id)}/records`),
  /** Số hồ sơ của người khác theo giai đoạn, không kèm nội dung. */
  getHiddenRecords: (id: string) =>
    request<Record<ProjectRecord['stage'], number>>(`/projects/${encodeURIComponent(id)}/records/hidden`),
  deleteProjectRecord: (id: string, kind: string, recordId: string) =>
    request<any>(`/projects/${encodeURIComponent(id)}/records/${encodeURIComponent(kind)}/${encodeURIComponent(recordId)}`, { method: 'DELETE' }),
  getProjectStats: () => request<any>('/projects/stats'),

  getDocumentWarehouse: (params: {
    q?: string;
    tag?: string;
    projectId?: string;
    page?: number;
    limit?: number;
  } = {}) => {
    const search = new URLSearchParams();
    if (params.q) search.set('q', params.q);
    if (params.tag) search.set('tag', params.tag);
    if (params.projectId) search.set('projectId', params.projectId);
    if (params.page) search.set('page', String(params.page));
    if (params.limit) search.set('limit', String(params.limit));
    const suffix = search.toString();
    return request<any>(`/document-warehouse${suffix ? `?${suffix}` : ''}`);
  },

  // ── Project Members ─────────────────────────────────────────
  getProjectMembers: (id: string) =>
    request<any[]>(`/projects/${encodeURIComponent(id)}/members`),
  addProjectMember: (id: string, userId: string) =>
    request<any>(`/projects/${encodeURIComponent(id)}/members`, {
      method: 'POST',
      body: JSON.stringify({ userId }),
    }),
  removeProjectMember: (id: string, userId: string) =>
    request<any>(`/projects/${encodeURIComponent(id)}/members/${encodeURIComponent(userId)}`, {
      method: 'DELETE',
    }),

  // ── Chat ────────────────────────────────────────────────────
  getChatConversations: () =>
    request<any[]>('/chat/conversations'),
  getChatMessages: (projectId: string, module?: string, cursor?: string, limit?: number) => {
    const params = new URLSearchParams();
    if (module) params.set('module', module);
    if (cursor) params.set('cursor', cursor);
    if (limit) params.set('limit', String(limit));
    const qs = params.toString();
    return request<{ messages: any[]; hasMore: boolean; nextCursor: string | null }>(
      `/chat/${encodeURIComponent(projectId)}/messages${qs ? `?${qs}` : ''}`,
    );
  },
  sendChatMessage: (
    projectId: string,
    data: {
      content: string;
      module?: string;
      clientMessageId: string;
      attachmentId?: string;
      mentions?: Array<{
        userId: string;
        start: number;
        length: number;
        label: string;
      }>;
    },
  ) =>
    request<any>(`/chat/${encodeURIComponent(projectId)}/messages`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  toggleChatReaction: (
    projectId: string,
    messageId: string,
    emoji: string,
  ) =>
    request<any>(
      `/chat/${encodeURIComponent(projectId)}/messages/${encodeURIComponent(messageId)}/reactions`,
      {
        method: 'POST',
        body: JSON.stringify({ emoji }),
      },
    ),
  getChatMembers: (projectId: string) =>
    request<any[]>(`/chat/${encodeURIComponent(projectId)}/members`),
  getChatUnreadCount: (projectId: string, module?: string) =>
    request<{ count: number }>(
      `/chat/${encodeURIComponent(projectId)}/unread-count${
        module ? `?module=${encodeURIComponent(module)}` : ''
      }`,
    ),
  markChatRead: (projectId: string, module?: string, messageId?: string) =>
    request<{ count: number }>(`/chat/${encodeURIComponent(projectId)}/read`, {
      method: 'PUT',
      body: JSON.stringify({ module, messageId }),
    }),
  getChatAttachmentUrl: (attachmentId: string) =>
    request<any>(`/chat/attachments/${encodeURIComponent(attachmentId)}/url`),
  getChatOnlyofficeConfig: (attachmentId: string) =>
    request<any>(
      `/chat/attachments/${encodeURIComponent(attachmentId)}/onlyoffice-config`,
    ),
  uploadChatFile: async (projectId: string, file: File) => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    const formData = new FormData();
    formData.append('file', file);
    const baseUrl = typeof window !== 'undefined' ? `${window.location.origin}/api` : '/api';
    const res = await fetch(`${baseUrl}/chat/${encodeURIComponent(projectId)}/upload`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: formData,
    });
    if (!res.ok) {
      const error = await res.json().catch(() => ({ message: 'Tải tệp thất bại' }));
      throw new Error(error.message || 'Tải tệp thất bại');
    }
    return res.json() as Promise<{
      id: string;
      originalName: string;
      mimeType: string;
      size: number;
      kind: 'IMAGE' | 'VIDEO' | 'OFFICE' | 'PDF' | 'FILE';
      url: string;
    }>;
  },

  // ── Unified Approvals ───────────────────────────────────────
  getApprovers: (q?: string) =>
    request<any[]>(`/approvals/approvers${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  submitApproval: (data: {
    targetType: 'DAT_SACH_DECISION' | 'DOCUMENT' | 'PROCUREMENT_STEP';
    targetId: string;
    approverId: string;
    comment?: string;
  }) =>
    request<any>('/approvals/submit', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  getApprovalRequests: (params: {
    status?: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
    targetType?: 'DAT_SACH_DECISION' | 'DOCUMENT' | 'PROCUREMENT_STEP';
    q?: string;
    page?: number;
    limit?: number;
  } = {}) => {
    const search = new URLSearchParams();
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== '') search.set(key, String(value));
    });
    return request<any>(`/approvals${search.size ? `?${search.toString()}` : ''}`);
  },
  getApprovalRequest: (id: string) =>
    request<any>(`/approvals/${encodeURIComponent(id)}`),
  getOutgoingApprovals: (includeCompleted?: boolean) =>
    request<any[]>(
      includeCompleted ? '/approvals/outgoing?includeCompleted=true' : '/approvals/outgoing',
    ),
  recallApprovalRequest: (id: string, expectedVersion?: number) =>
    request<any>(`/approvals/${encodeURIComponent(id)}/recall`, {
      method: 'POST',
      body: JSON.stringify({ expectedVersion }),
    }),
  getApprovalPendingCount: () =>
    request<{ count: number }>('/approvals/pending-count'),
  approveRequest: (id: string, comment?: string) =>
    request<any>(`/approvals/${encodeURIComponent(id)}/approve`, {
      method: 'POST',
      body: JSON.stringify({ comment }),
    }),
  rejectRequest: (id: string, comment: string) =>
    request<any>(`/approvals/${encodeURIComponent(id)}/reject`, {
      method: 'POST',
      body: JSON.stringify({ comment }),
    }),

  createApprovalDossier: (data: {
    workflowType: string;
    projectId?: string;
    targetType?: 'DAT_SACH_DECISION' | 'DOCUMENT' | 'PROCUREMENT_STEP';
    targetId?: string;
    title?: string;
    context?: Record<string, unknown>;
  }) =>
    request<any>('/approval-dossiers', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  getApprovalDossier: (id: string) =>
    request<any>(`/approval-dossiers/${encodeURIComponent(id)}`),
  getAssignedApprovalDossiers: () =>
    request<any[]>('/approval-dossiers'),
  updateApprovalDossierItem: (
    dossierId: string,
    itemId: string,
    data: Record<string, unknown>,
    expectedVersion: number,
    comment?: string,
  ) =>
    request<any>(
      `/approval-dossiers/${encodeURIComponent(dossierId)}/items/${encodeURIComponent(itemId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ data, expectedVersion, comment }),
      },
    ),
  uploadApprovalDossierItem: async (
    dossierId: string,
    itemId: string,
    file: File,
    expectedVersion: number,
  ) => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    const formData = new FormData();
    formData.append('file', file);
    formData.append('expectedVersion', String(expectedVersion));
    const response = await fetch(
      `${API_BASE}/approval-dossiers/${encodeURIComponent(dossierId)}/items/${encodeURIComponent(itemId)}/file`,
      {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: formData,
      },
    );
    if (!response.ok) {
      const error = await response.json().catch(() => ({ message: 'Không thể tải tệp' }));
      throw new Error(error.message || `HTTP ${response.status}`);
    }
    return response.json();
  },
  getApprovalDossierPreviewUrl: (dossierId: string, itemId: string) =>
    `${API_BASE}/approval-dossiers/${encodeURIComponent(dossierId)}/items/${encodeURIComponent(itemId)}/preview-pdf`,
  fetchApprovalDossierPreview: async (dossierId: string, itemId: string) => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    const response = await fetch(
      `${API_BASE}/approval-dossiers/${encodeURIComponent(dossierId)}/items/${encodeURIComponent(itemId)}/preview-pdf`,
      { headers: token ? { Authorization: `Bearer ${token}` } : {} },
    );
    if (!response.ok) {
      const error = await response.json().catch(() => ({ message: 'Không thể tạo bản xem trước' }));
      throw new Error(error.message || `HTTP ${response.status}`);
    }
    return response.blob();
  },
  downloadApprovalDossierItem: async (dossierId: string, itemId: string) => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    const response = await fetch(
      `${API_BASE}/approval-dossiers/${encodeURIComponent(dossierId)}/items/${encodeURIComponent(itemId)}/download`,
      { headers: token ? { Authorization: `Bearer ${token}` } : {} },
    );
    if (!response.ok) {
      const error = await response.json().catch(() => ({ message: 'Không thể tải tài liệu' }));
      throw new Error(error.message || `HTTP ${response.status}`);
    }
    return response.blob();
  },
  getApprovalDossierOnlyOfficeConfig: (dossierId: string, itemId: string) =>
    request<any>(
      `/approval-dossiers/${encodeURIComponent(dossierId)}/items/${encodeURIComponent(itemId)}/onlyoffice-config`,
    ),
  submitApprovalDossier: (
    id: string,
    data: { approverId: string; expectedVersion: number; comment?: string },
  ) =>
    request<any>(`/approval-dossiers/${encodeURIComponent(id)}/submit`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  resubmitApprovalDossier: (
    id: string,
    data: { approverId: string; expectedVersion: number; comment?: string },
  ) =>
    request<any>(`/approval-dossiers/${encodeURIComponent(id)}/resubmit`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  returnApprovalDossier: (
    id: string,
    data: { expectedVersion: number; comment?: string },
  ) =>
    request<any>(`/approval-dossiers/${encodeURIComponent(id)}/return`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  forwardApprovalRequest: (
    id: string,
    data: { approverId: string; expectedVersion: number; comment?: string },
  ) =>
    request<any>(`/approval-requests/${encodeURIComponent(id)}/forward`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  finalApproveRequest: (
    id: string,
    data: { expectedVersion: number; comment?: string },
  ) =>
    request<any>(`/approval-requests/${encodeURIComponent(id)}/final-approve`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  rejectDossierRequest: (
    id: string,
    data: { expectedVersion: number; comment: string },
  ) =>
    request<any>(`/approval-requests/${encodeURIComponent(id)}/reject`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  // Auth
  login: (email: string, password: string, extra?: { totpCode?: string; recoveryCode?: string }) =>
    request<{ access_token: string; user: any }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email,
        password,
        ...(extra?.totpCode ? { totpCode: extra.totpCode } : {}),
        ...(extra?.recoveryCode ? { recoveryCode: extra.recoveryCode } : {}),
      }),
    }),
  logout: () => request<{ ok: boolean }>('/auth/logout', { method: 'POST' }),
  getProfile: () => request<any>('/auth/profile'),
  getMfaStatus: () =>
    request<{ mfaEnabled: boolean; recoveryCodesRemaining: number; idleTimeoutSeconds: number }>('/auth/mfa/status'),
  setupMfa: () =>
    request<{ secret: string; otpauthUri: string; issuer: string; account: string }>('/auth/mfa/setup', {
      method: 'POST',
    }),
  enableMfa: (totpCode: string) =>
    request<{ mfaEnabled: boolean; recoveryCodes: string[]; message: string }>('/auth/mfa/enable', {
      method: 'POST',
      body: JSON.stringify({ totpCode }),
    }),
  disableMfa: (currentPassword: string, extra?: { totpCode?: string; recoveryCode?: string }) =>
    request<{ mfaEnabled: boolean; message: string }>('/auth/mfa/disable', {
      method: 'POST',
      body: JSON.stringify({
        currentPassword,
        ...(extra?.totpCode ? { totpCode: extra.totpCode } : {}),
        ...(extra?.recoveryCode ? { recoveryCode: extra.recoveryCode } : {}),
      }),
    }),
  getSecurityAuditLogs: (params: {
    page?: number;
    limit?: number;
    action?: string;
    targetAccount?: string;
    eventType?: string;
  } = {}) => {
    const search = new URLSearchParams();
    if (params.page) search.set('page', String(params.page));
    if (params.limit) search.set('limit', String(params.limit));
    if (params.action) search.set('action', params.action);
    if (params.targetAccount) search.set('targetAccount', params.targetAccount);
    if (params.eventType) search.set('eventType', params.eventType);
    const qs = search.toString();
    return request<{
      logs: SecurityAuditLog[];
      pagination: { total: number; page: number; limit: number; totalPages: number };
    }>(`/auth/audit-logs${qs ? `?${qs}` : ''}`);
  },

  // Users
  getUsers: (page = 1, limit = 50, q = '') =>
    request<{ users: User[]; pagination: { total: number; page: number; limit: number; totalPages: number } }>(
      `/users?page=${page}&limit=${limit}&q=${encodeURIComponent(q)}`,
    ),
  saveUserAccess: (id: string, data: {
    role?: 'ADMIN' | 'USER'; isInvestor?: boolean; isContractor?: boolean;
    canApprove?: boolean; position?: string | null; permissionIds: string[];
  }) => request<Permission[]>(`/rbac/users/${encodeURIComponent(id)}/access`, {
    method: 'PATCH', body: JSON.stringify(data),
  }),
  createUser: (data: { name: string; email: string; password: string; role: string; department?: string; position?: string; ownerManager?: string; isInvestor?: boolean; isContractor?: boolean; canApprove?: boolean }) =>
    request<any>('/users', { method: 'POST', body: JSON.stringify(data) }),
  updateUser: (id: string, data: { name?: string; email?: string; department?: string; position?: string; ownerManager?: string; isInvestor?: boolean; isContractor?: boolean; canApprove?: boolean }) =>
    request<any>(`/users/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(data) }),
  updateUserCanApprove: (id: string, canApprove: boolean) =>
    request<any>(`/users/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ canApprove }) }),
  deleteUser: (id: string) =>
    request<any>(`/users/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  updateUserRole: (id: string, role: string) =>
    request<any>(`/users/${encodeURIComponent(id)}/role`, { method: 'PATCH', body: JSON.stringify({ role }) }),
  changePassword: (oldPassword: string, newPassword: string) =>
    request<any>('/users/change-password', { method: 'POST', body: JSON.stringify({ oldPassword, newPassword }) }),
  adminResetPassword: (id: string, newPassword: string) =>
    request<any>(`/users/${encodeURIComponent(id)}/reset-password`, { method: 'POST', body: JSON.stringify({ newPassword }) }),
  setUserStatus: (id: string, disabled: boolean) =>
    request<any>(`/users/${encodeURIComponent(id)}/status`, { method: 'PATCH', body: JSON.stringify({ disabled }) }),
  unlockUser: (id: string, reactivate = false) =>
    request<any>(`/users/${encodeURIComponent(id)}/unlock`, { method: 'POST', body: JSON.stringify({ reactivate }) }),
  resetUserMfa: (id: string) =>
    request<any>(`/users/${encodeURIComponent(id)}/mfa/reset`, { method: 'POST' }),
  getPermissions: (role: string) => request<any[]>(`/users/permissions/${encodeURIComponent(role)}`),
  setPermissions: (role: string, permissionKeys: string[]) =>
    request<any>('/users/permissions', { method: 'POST', body: JSON.stringify({ role, permissionKeys }) }),

  // Documents
  createDocument: (
    type: string,
    data: any,
    parentId?: string,
    assignedTo?: string,
    projectId?: string,
    sourceDocumentId?: string,
  ) =>
    request<any>('/documents', {
      method: 'POST',
      body: JSON.stringify({
        type,
        data,
        parentId,
        assignedTo,
        projectId,
        sourceDocumentId,
      }),
    }),

  uploadKhaiToanAttachment: async (documentId: string, file: File) => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    const formData = new FormData();
    formData.append('file', file);
    const response = await fetch(
      `${API_BASE}/documents/${encodeURIComponent(documentId)}/khai-toan-attachment`,
      {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: formData,
      },
    );
    if (!response.ok) {
      const error = await response
        .json()
        .catch(() => ({ message: 'Không thể tải file khái toán' }));
      throw new Error(error.message || `HTTP ${response.status}`);
    }
    return response.json() as Promise<{
      attachment: {
        objectPath: string;
        originalName: string;
        mimeType: string;
        size: number;
        uploadedAt: string;
      };
      document: any;
    }>;
  },

  previewKhaiToanPdf: async (documentId: string, signal?: AbortSignal) => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    const response = await fetch(`${API_BASE}/documents/${encodeURIComponent(documentId)}/khai-toan-attachment/preview`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      signal,
    });
    if (!response.ok || !response.headers.get('Content-Type')?.startsWith('application/pdf')) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.message || 'Không thể xem phụ lục khái toán');
    }
    return response.blob();
  },

  getKhaiToanAttachment: (documentId: string) =>
    request<{
      attachment: {
        objectPath: string;
        originalName: string;
        mimeType: string;
        size: number;
        uploadedAt: string;
      };
      url: string;
    }>(
      `/documents/${encodeURIComponent(documentId)}/khai-toan-attachment`,
    ),

  createDuToanBatch: (ttData: any, qdData: any, assignedTo: string, projectId?: string) =>
    request<any>('/documents/create-du-toan-batch', {
      method: 'POST',
      body: JSON.stringify({ ttData, qdData, assignedTo, projectId }),
    }),

  previewDocument: async (type: string, data: Record<string, any>) => {
    const token =
      typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    const response = await fetch(`${API_BASE}/documents/preview`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ type, data }),
    });
    if (response.status === 401 && typeof window !== 'undefined') {
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      localStorage.removeItem('activeView');
      window.location.replace('/login');
    }
    if (!response.ok) {
      const error = await response
        .json()
        .catch(() => ({ message: 'Không thể tạo bản xem trước Word' }));
      throw new Error(error.message || `HTTP ${response.status}`);
    }
    return response.arrayBuffer();
  },

  /** Nội dung văn bản kèm vị trí từng trường, dựng lại mỗi lần gõ. */
  previewDocumentLive: (type: string, data: Record<string, any>) =>
    request<LiveDocument>('/documents/preview-live', { method: 'POST', body: JSON.stringify({ type, data }) }),
  previewLCNTStepLive: (stepId: string, data: Record<string, any>) =>
    request<LiveDocument>(`/contractor-selection/step/${encodeURIComponent(stepId)}/preview-live`, { method: 'POST', body: JSON.stringify({ data }) }),
  previewPaymentStepLive: (stepId: string, data: Record<string, any>) =>
    request<LiveDocument>(`/payment/step/${encodeURIComponent(stepId)}/preview-live`, { method: 'POST', body: JSON.stringify({ data }) }),

  previewDocumentPdf: async (type: string, data: Record<string, any>) => {
    const token =
      typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    const response = await fetch(`${API_BASE}/documents/preview-pdf`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ type, data }),
    });
    if (response.status === 401 && typeof window !== 'undefined') {
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      localStorage.removeItem('activeView');
      window.location.replace('/login');
    }
    if (!response.ok) {
      const error = await response
        .json()
        .catch(() => ({ message: 'Không thể tạo bản xem trước PDF' }));
      throw new Error(error.message || `HTTP ${response.status}`);
    }
    return response.blob();
  },

  previewDocumentPdfWithAttachment: async (
    type: string,
    data: Record<string, any>,
    file: File,
  ) => {
    const token =
      typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    const formData = new FormData();
    formData.append('type', type);
    formData.append('data', JSON.stringify(data));
    formData.append('file', file);
    const response = await fetch(
      `${API_BASE}/documents/preview-pdf-with-attachment`,
      {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: formData,
      },
    );
    if (!response.ok) {
      const error = await response
        .json()
        .catch(() => ({ message: 'Không thể ghép phụ lục vào bản xem trước' }));
      throw new Error(error.message || `HTTP ${response.status}`);
    }
    return response.blob();
  },

  getUsersByRole: (role: string) =>
    request<any[]>(`/users/by-role/${encodeURIComponent(role)}`),

  getDocumentsByType: (
    types: string[],
    projectId?: string,
    page = 1,
    limit = 100,
    procurementType?: 'THAU_SACH' | 'THAU_THIET_BI' | 'DUOI_100TR',
  ) =>
    request<any[]>(
      `/documents/by-type?types=${encodeURIComponent(types.join(','))}` +
        `${projectId ? `&projectId=${encodeURIComponent(projectId)}` : ''}` +
        `${procurementType ? `&procurementType=${encodeURIComponent(procurementType)}` : ''}` +
        `&page=${page}&limit=${limit}`,
    ),

  getDocumentsByParent: (parentId: string) =>
    request<any[]>(`/documents/by-parent/${encodeURIComponent(parentId)}`),

  getDocument: (id: string) => request<any>(`/documents/${encodeURIComponent(id)}`),

  getApprovedDecisions: (projectId?: string) =>
    request<any[]>(`/documents/approved${projectId ? `?projectId=${encodeURIComponent(projectId)}` : ''}`),

  approveDocument: (id: string, comment?: string) =>
    request<any>(`/documents/${encodeURIComponent(id)}/approve`, {
      method: 'POST',
      body: JSON.stringify({ comment }),
    }),

  rejectDocument: (id: string, comment: string) =>
    request<any>(`/documents/${encodeURIComponent(id)}/reject`, {
      method: 'POST',
      body: JSON.stringify({ comment }),
    }),

  resubmitDocument: (id: string, data?: any) =>
    request<any>(`/documents/${encodeURIComponent(id)}/resubmit`, {
      method: 'POST',
      body: JSON.stringify({ data }),
    }),

  reopenDocument: (id: string) =>
    request<any>(`/documents/${encodeURIComponent(id)}/reopen`, {
      method: 'POST',
    }),

  delegateQDKHLCNT: (parentId: string, employeeId: string) =>
    request<any>(`/documents/delegate/${encodeURIComponent(parentId)}`, {
      method: 'POST',
      body: JSON.stringify({ employeeId }),
    }),

  getStats: () => request<any>('/documents/stats'),

  downloadDocument: (id: string) => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    return fetch(`${API_BASE}/documents/${encodeURIComponent(id)}/download`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
  },

  downloadDocumentBundle: (id: string) => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    return fetch(
      `${API_BASE}/documents/${encodeURIComponent(id)}/download-bundle`,
      {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      },
    );
  },

  downloadDocumentCover: (id: string) => {
    const token =
      typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    return fetch(
      `${API_BASE}/documents/${encodeURIComponent(id)}/download-cover`,
      {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      },
    );
  },

  previewDocumentCoverPdf: (id: string) => {
    const token =
      typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    return fetch(
      `${API_BASE}/documents/${encodeURIComponent(id)}/preview-cover-pdf`,
      {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      },
    );
  },

  downloadDocumentPdf: (id: string) => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    return fetch(`${API_BASE}/documents/${encodeURIComponent(id)}/download-pdf`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
  },

  getOnlyofficeConfig: (id: string) =>
    request<any>(`/documents/${encodeURIComponent(id)}/onlyoffice-config`),

  // Contractor Selection (LCNT)
  getAllLCNTSelections: (projectId?: string) =>
    request<any[]>(`/contractor-selection${projectId ? `?projectId=${encodeURIComponent(projectId)}` : ''}`),
  getApprovedQDForLCNT: (projectId?: string) =>
    request<any[]>(`/contractor-selection/approved-qd${projectId ? `?projectId=${encodeURIComponent(projectId)}` : ''}`),
  getPendingApprovals: () => request<any[]>('/contractor-selection/pending-approvals'),

  createContractorSelection: (
    qdKhlcntId: string,
    goiThauIndex: number,
    projectId?: string,
    packageId?: string,
  ) =>
    request<any>('/contractor-selection', {
      method: 'POST',
      body: JSON.stringify({
        qdKhlcntId,
        goiThauIndex,
        projectId,
        packageId,
      }),
    }),

  getContractorSelection: (id: string) =>
    request<any>(`/contractor-selection/${encodeURIComponent(id)}`),

  getLCNTStep: (stepId: string) =>
    request<any>(`/contractor-selection/step/${encodeURIComponent(stepId)}`),

  getContractorSelectionsByQD: (qdKhlcntId: string, projectId?: string) =>
    request<any[]>(`/contractor-selection/by-qd/${encodeURIComponent(qdKhlcntId)}${projectId ? `?projectId=${encodeURIComponent(projectId)}` : ''}`),

  getLCNTAutoFill: (stepId: string) =>
    request<any>(`/contractor-selection/step/${encodeURIComponent(stepId)}/auto-fill`),

  updateLCNTStep: (stepId: string, data: any) =>
    request<any>(`/contractor-selection/step/${encodeURIComponent(stepId)}/update`, {
      method: 'POST',
      body: JSON.stringify({ data }),
    }),

  requestStepApproval: (stepId: string, comment?: string, approverId?: string) =>
    request<any>(`/contractor-selection/step/${encodeURIComponent(stepId)}/request-approval`, {
      method: 'POST',
      body: JSON.stringify({ comment, approverId }),
    }),

  approveLCNTStep: (stepId: string, comment?: string) =>
    request<any>(`/contractor-selection/step/${encodeURIComponent(stepId)}/approve`, {
      method: 'POST',
      body: JSON.stringify({ comment }),
    }),

  rejectLCNTStep: (stepId: string, comment: string) =>
    request<any>(`/contractor-selection/step/${encodeURIComponent(stepId)}/reject`, {
      method: 'POST',
      body: JSON.stringify({ comment }),
    }),

  completeLCNTStep: (stepId: string) =>
    request<any>(`/contractor-selection/step/${encodeURIComponent(stepId)}/complete`, {
      method: 'POST',
    }),

  reopenLCNTStep: (stepId: string) =>
    request<any>(`/contractor-selection/step/${encodeURIComponent(stepId)}/reopen`, {
      method: 'POST',
    }),

  getCompletedContracts: (projectId?: string) =>
    request<any[]>(`/contractor-selection/contracts${projectId ? `?projectId=${encodeURIComponent(projectId)}` : ''}`),

  downloadLCNTStepPdf: (stepId: string) => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    return fetch(`/api/contractor-selection/step/${encodeURIComponent(stepId)}/download-pdf`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
  },

  previewLCNTStepPdf: async (stepId: string, data: Record<string, any>) => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    const response = await fetch(
      `/api/contractor-selection/step/${encodeURIComponent(stepId)}/preview-pdf`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ data }),
      },
    );
    if (!response.ok) {
      const error = await response.json().catch(() => ({ message: 'Không thể tạo preview LCNT' }));
      throw new Error(error.message || `HTTP ${response.status}`);
    }
    return response.blob();
  },

  downloadLCNTStepDocx: (stepId: string) => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    return fetch(`/api/contractor-selection/step/${encodeURIComponent(stepId)}/download`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
  },

  generateLCNTDocx: (stepId: string) =>
    request<{ objectName: string; url: string }>(`/contractor-selection/step/${encodeURIComponent(stepId)}/generate-docx`, {
      method: 'POST',
    }),

  uploadLCNTAttachment: async (stepId: string, file: File, ghiChu?: string) => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    const formData = new FormData();
    formData.append('file', file);
    if (ghiChu) formData.append('ghiChu', ghiChu);
    const res = await fetch(`/api/contractor-selection/step/${encodeURIComponent(stepId)}/upload`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: formData,
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ message: 'Upload failed' }));
      throw new Error(err.message || `HTTP ${res.status}`);
    }
  },
  deleteLCNTAttachment: (stepId: string, path: string) =>
    request<{ success: boolean }>(`/contractor-selection/step/${encodeURIComponent(stepId)}/delete-attachment`, {
      method: 'POST',
      body: JSON.stringify({ path }),
    }),

  getLCNTFileUrl: (objectPath: string) =>
    request<{ url: string }>(`/contractor-selection/file/url?path=${encodeURIComponent(objectPath)}`),

  getLCNTOnlyofficeConfig: (objectPath: string) =>
    request<{ onlyofficeUrl: string; editorConfig: any }>(`/contractor-selection/file/onlyoffice-config?path=${encodeURIComponent(objectPath)}`),

  setContractPackageType: (selectionId: string, contractPackageType: string) =>
    request<any>(`/contractor-selection/${encodeURIComponent(selectionId)}/set-package-type`, {
      method: 'POST',
      body: JSON.stringify({ contractPackageType }),
    }),

  getLCNTZipPreview: (selectionId: string) =>
    request<{ files: any[]; zipName: string }>(`/contractor-selection/${encodeURIComponent(selectionId)}/zip-preview`),

  downloadLCNTZip: (selectionId: string) => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    return fetch(`/api/contractor-selection/${encodeURIComponent(selectionId)}/download-zip`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
  },

  // ====================== Payment (Thanh toán) ======================
  getAllPayments: (projectId?: string) =>
    request<any[]>(`/payment${projectId ? `?projectId=${encodeURIComponent(projectId)}` : ''}`),
  searchPayments: (q: string, projectId?: string) =>
    request<any[]>(`/payment/search?q=${encodeURIComponent(q)}${projectId ? `&projectId=${encodeURIComponent(projectId)}` : ''}`),
  getPaymentContracts: (projectId?: string) =>
    request<any[]>(`/payment/contracts${projectId ? `?projectId=${encodeURIComponent(projectId)}` : ''}`),
  getPayment: (id: string) => request<any>(`/payment/${encodeURIComponent(id)}`),
  getPaymentStep: (stepId: string) => request<any>(`/payment/step/${encodeURIComponent(stepId)}`),

  createPayment: (contractorSelectionId: string, projectId?: string) =>
    request<any>('/payment', {
      method: 'POST',
      body: JSON.stringify({ contractorSelectionId, projectId }),
    }),

  getPaymentAutoFill: (stepId: string) =>
    request<any>(`/payment/step/${encodeURIComponent(stepId)}/auto-fill`),

  updatePaymentStep: (stepId: string, data: any) =>
    request<any>(`/payment/step/${encodeURIComponent(stepId)}/update`, {
      method: 'POST',
      body: JSON.stringify({ data }),
    }),

  completePaymentStep: (stepId: string) =>
    request<any>(`/payment/step/${encodeURIComponent(stepId)}/complete`, { method: 'POST' }),

  reopenPaymentStep: (stepId: string) =>
    request<any>(`/payment/step/${encodeURIComponent(stepId)}/reopen`, { method: 'POST' }),

  downloadPaymentStepDocx: (stepId: string) => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    return fetch(`/api/payment/step/${encodeURIComponent(stepId)}/download`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
  },

  downloadPaymentStepPdf: (stepId: string) => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    return fetch(`/api/payment/step/${encodeURIComponent(stepId)}/download-pdf`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
  },

  previewPaymentStepPdf: async (stepId: string, data: Record<string, any>) => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    const response = await fetch(
      `/api/payment/step/${encodeURIComponent(stepId)}/preview-pdf`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ data }),
      },
    );
    if (!response.ok) {
      const error = await response.json().catch(() => ({ message: 'Không thể tạo preview thanh toán' }));
      throw new Error(error.message || `HTTP ${response.status}`);
    }
    return response.blob();
  },

  generatePaymentDocx: (stepId: string) =>
    request<{ objectName: string; url: string }>(`/payment/step/${encodeURIComponent(stepId)}/generate-docx`, { method: 'POST' }),

  uploadPaymentAttachment: async (stepId: string, file: File) => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    const formData = new FormData();
    formData.append('file', file);
    const res = await fetch(`/api/payment/step/${encodeURIComponent(stepId)}/upload`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: formData,
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ message: 'Upload failed' }));
      throw new Error(err.message || `HTTP ${res.status}`);
    }
    return res.json() as Promise<{ objectName: string; url: string }>;
  },
  deletePaymentAttachment: (stepId: string, path: string) =>
    request<any>(`/payment/step/${encodeURIComponent(stepId)}/delete-attachment`, {
      method: 'POST',
      body: JSON.stringify({ path }),
    }),

  getPaymentFileUrl: (objectPath: string) =>
    request<{ url: string }>(`/payment/file/url?path=${encodeURIComponent(objectPath)}`),

  getPaymentOnlyofficeConfig: (objectPath: string) =>
    request<{ onlyofficeUrl: string; editorConfig: any }>(`/payment/file/onlyoffice-config?path=${encodeURIComponent(objectPath)}`),

  getPaymentZipPreview: (paymentId: string) =>
    request<{ files: any[]; zipName: string }>(`/payment/${encodeURIComponent(paymentId)}/zip-preview`),

  downloadPaymentZip: (paymentId: string) => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    return fetch(`/api/payment/${encodeURIComponent(paymentId)}/download-zip`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
  },

  // ====================== Bid Participation (Nhà thầu - Tham dự đấu thầu) ======================
  createBidParticipation: (data: { maThongBaoMoiThau: string; tenChuDauTu: string; tenGoiThau?: string }) =>
    request<any>('/bid-participation', { method: 'POST', body: JSON.stringify(data) }),

  getAllBidParticipations: () => request<any[]>('/bid-participation'),

  getMyContracts: () => request<any[]>('/bid-participation/my-contracts'),

  getBidParticipation: (id: string) => request<any>(`/bid-participation/${encodeURIComponent(id)}`),

  getBidStep: (stepId: string) => request<any>(`/bid-participation/step/${encodeURIComponent(stepId)}`),

  updateBidStep: (stepId: string, data: any) =>
    request<any>(`/bid-participation/step/${encodeURIComponent(stepId)}/update`, {
      method: 'POST', body: JSON.stringify({ data }),
    }),

  completeBidStep: (stepId: string) =>
    request<any>(`/bid-participation/step/${encodeURIComponent(stepId)}/complete`, { method: 'POST' }),

  reopenBidStep: (stepId: string) =>
    request<any>(`/bid-participation/step/${encodeURIComponent(stepId)}/reopen`, { method: 'POST' }),

  setBidResult: (bidId: string, result: 'WON' | 'LOST') =>
    request<any>(`/bid-participation/${encodeURIComponent(bidId)}/set-result`, {
      method: 'POST', body: JSON.stringify({ result }),
    }),

  uploadBidAttachment: async (stepId: string, file: File) => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    const formData = new FormData();
    formData.append('file', file);
    const res = await fetch(`/api/bid-participation/step/${encodeURIComponent(stepId)}/upload`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: formData,
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ message: 'Upload failed' }));
      throw new Error(err.message || `HTTP ${res.status}`);
    }
    return res.json() as Promise<{ objectName: string; originalName: string }>;
  },

  deleteBidAttachment: (stepId: string, path: string) =>
    request<any>(`/bid-participation/step/${encodeURIComponent(stepId)}/delete-attachment`, {
      method: 'POST', body: JSON.stringify({ path }),
    }),

  getBidOnlyofficeConfig: (objectPath: string) =>
    request<any>(`/bid-participation/file/onlyoffice-config?path=${encodeURIComponent(objectPath)}`),

  getBidFileUrl: (objectPath: string) =>
    request<{ url: string }>(`/bid-participation/file/url?path=${encodeURIComponent(objectPath)}`),

  generateBidDocx: (stepId: string) =>
    request<{ objectName: string }>(`/bid-participation/step/${encodeURIComponent(stepId)}/generate-docx`, { method: 'POST' }),

  downloadBidDocx: (stepId: string) => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    return fetch(`/api/bid-participation/step/${encodeURIComponent(stepId)}/download`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
  },

  getBidZipPreview: (bidId: string) =>
    request<{ files: any[]; zipName: string }>(`/bid-participation/${encodeURIComponent(bidId)}/zip-preview`),

  downloadBidZip: (bidId: string) => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    return fetch(`/api/bid-participation/${encodeURIComponent(bidId)}/download-zip`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
  },

  // ====================== DatSach / Thầu Sách ======================
  createDatSachProject: (parentId: string, tenDuAn: string, procurementType: string) =>
    request<any>('/dat-sach/projects', {
      method: 'POST',
      body: JSON.stringify({ parentId, tenDuAn, procurementType }),
    }),

  getDatSachProjects: (parentId: string) =>
    request<any[]>(`/dat-sach/projects?parentId=${encodeURIComponent(parentId)}`),

  getDatSachProject: (id: string) =>
    request<any>(`/dat-sach/projects/${encodeURIComponent(id)}`),

  // Create a DatSachProject from a Project entity (auto-links projectId)
  createDatSachProjectFromProject: (projectId: string, tenDuAn: string) =>
    request<any>('/dat-sach/projects', {
      method: 'POST',
      body: JSON.stringify({ projectId, tenDuAn, procurementType: 'THAU_SACH', parentId: projectId }),
    }),

  createGDNInSach: (projectId: string, data: any) =>
    request<any>('/dat-sach/gdn', {
      method: 'POST',
      body: JSON.stringify({ projectId, data }),
    }),

  updateGDNInSach: (id: string, data: any) =>
    request<any>(`/dat-sach/gdn/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ data }),
    }),

  assignUsersForSL: (gdnId: string, userIds: string[]) =>
    request<any>(`/dat-sach/gdn/${encodeURIComponent(gdnId)}/assign`, {
      method: 'POST',
      body: JSON.stringify({ userIds }),
    }),

  fillSL: (gdnId: string, userId: string, soLuong: number) =>
    request<any>(`/dat-sach/gdn/${encodeURIComponent(gdnId)}/fill-sl`, {
      method: 'PATCH',
      body: JSON.stringify({ userId, soLuong }),
    }),

  getMyAssignments: () =>
    request<any[]>('/dat-sach/my-assignments'),

  // Auto-fill endpoints
  getAutoFillForPCDI: (projectId: string) =>
    request<any>(`/dat-sach/project/${encodeURIComponent(projectId)}/auto-fill/pcdi`),

  getAutoFillForDutoan: (projectId: string) =>
    request<any>(`/dat-sach/project/${encodeURIComponent(projectId)}/auto-fill/dutoan`),

  getAutoFillForKHLcnt: (projectId: string) =>
    request<any>(`/dat-sach/project/${encodeURIComponent(projectId)}/auto-fill/khlcnt`),

  approveGDN: (gdnId: string) =>
    request<any>(`/dat-sach/gdn/${encodeURIComponent(gdnId)}/review-approve`, {
      method: 'POST',
    }),

  submitGDNForReview: (gdnId: string, reviewerId: string) =>
    request<any>(`/dat-sach/gdn/${encodeURIComponent(gdnId)}/submit-review`, {
      method: 'POST',
      body: JSON.stringify({ reviewerId }),
    }),

  reworkGDN: (gdnId: string, comment: string) =>
    request<any>(`/dat-sach/gdn/${encodeURIComponent(gdnId)}/review-rework`, {
      method: 'POST',
      body: JSON.stringify({ comment }),
    }),

  submitPCDIForReview: (pcdiId: string, reviewerId: string) =>
    request<any>(`/dat-sach/pcdi/${encodeURIComponent(pcdiId)}/submit-review`, {
      method: 'POST',
      body: JSON.stringify({ reviewerId }),
    }),

  approvePCDI: (pcdiId: string) =>
    request<any>(`/dat-sach/pcdi/${encodeURIComponent(pcdiId)}/review-approve`, {
      method: 'POST',
    }),

  createPCDICoSoIn: (projectId: string, data: any) =>
    request<any>('/dat-sach/pcdi', {
      method: 'POST',
      body: JSON.stringify({ projectId, data }),
    }),

  updatePCDICoSoIn: (id: string, data: any) =>
    request<any>(`/dat-sach/pcdi/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ data }),
    }),

  reworkPCDI: (pcdiId: string, comment: string) =>
    request<any>(`/dat-sach/pcdi/${encodeURIComponent(pcdiId)}/review-rework`, {
      method: 'POST',
      body: JSON.stringify({ comment }),
    }),

  downloadGDNDatSach: (gdnId: string) => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    return fetch(`/api/dat-sach/gdn/${encodeURIComponent(gdnId)}/download`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
  },

  downloadPCDIDatSach: (pcdiId: string) => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    return fetch(`/api/dat-sach/pcdi/${encodeURIComponent(pcdiId)}/download`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
  },

  generateQuyetDinhDatSach: (projectId: string) => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    return fetch(`/api/dat-sach/project/${encodeURIComponent(projectId)}/generate`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
  },

  markDatSachCompleted: (projectId: string) =>
    request<any>(`/dat-sach/projects/${encodeURIComponent(projectId)}/complete`, {
      method: 'PATCH',
    }),

  reopenGDN: (gdnId: string) =>
    request<any>(`/dat-sach/gdn/${encodeURIComponent(gdnId)}/reopen`, {
      method: 'POST',
    }),

  reopenPCDI: (pcdiId: string) =>
    request<any>(`/dat-sach/pcdi/${encodeURIComponent(pcdiId)}/reopen`, {
      method: 'POST',
    }),

  reopenDatSachProject: (projectId: string) =>
    request<any>(`/dat-sach/project/${encodeURIComponent(projectId)}/reopen`, {
      method: 'POST',
    }),

  updateQDQuyetDinhDatSach: (projectId: string, qdData: any) =>
    request<any>(`/dat-sach/project/${encodeURIComponent(projectId)}/qd`, {
      method: 'PATCH',
      body: JSON.stringify({ qdData }),
    }),

  submitQDForReview: (projectId: string, reviewerId: string) =>
    request<any>(`/dat-sach/project/${encodeURIComponent(projectId)}/submit-review`, {
      method: 'POST',
      body: JSON.stringify({ reviewerId }),
    }),

  approveQDQuyetDinhDatSach: (projectId: string, comment?: string) =>
    request<any>(`/dat-sach/project/${encodeURIComponent(projectId)}/review-approve`, {
      method: 'POST',
      body: JSON.stringify({ comment }),
    }),

  reworkQD: (projectId: string, comment: string) =>
    request<any>(`/dat-sach/project/${encodeURIComponent(projectId)}/review-rework`, {
      method: 'POST',
      body: JSON.stringify({ comment }),
    }),

  getPendingReviews: () =>
    request<any>('/dat-sach/my-pending-reviews'),

  downloadQDQuyetDinhDatSach: (projectId: string) => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    return fetch(`/api/dat-sach/project/${encodeURIComponent(projectId)}/download-qd`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
  },

  // OnlyOffice preview
  getOnlyofficeConfigForGdn: (gdnId: string) =>
    request<{ onlyofficeUrl: string; editorConfig: any }>(
      `/dat-sach/gdn/${encodeURIComponent(gdnId)}/onlyoffice-config`
    ),
  getOnlyofficeConfigForPcdi: (pcdiId: string) =>
    request<{ onlyofficeUrl: string; editorConfig: any }>(
      `/dat-sach/pcdi/${encodeURIComponent(pcdiId)}/onlyoffice-config`
    ),
  getOnlyofficeConfigForQD: (projectId: string) =>
    request<{ onlyofficeUrl: string; editorConfig: any }>(
      `/dat-sach/project/${encodeURIComponent(projectId)}/onlyoffice-config`
    ),

  // ====================== Notifications ======================
  getNotifications: (page: number = 1) =>
    request<{ notifications: any[]; total: number; page: number; totalPages: number }>(`/notifications?page=${page}`),

  getUnreadCount: () =>
    request<{ count: number }>('/notifications/unread-count'),

  markNotificationRead: (id: string) =>
    request<any>(`/notifications/${encodeURIComponent(id)}/read`, { method: 'PUT' }),

  markAllNotificationsRead: () =>
    request<any>('/notifications/read-all', { method: 'PUT' }),

  subscribePush: (subscription: { endpoint: string; p256dh: string; auth: string }) =>
    request<any>('/notifications/subscribe', {
      method: 'POST',
      body: JSON.stringify(subscription),
    }),

  unsubscribePush: (endpoint: string) =>
    request<any>('/notifications/unsubscribe', {
      method: 'POST',
      body: JSON.stringify({ endpoint }),
    }),

  getVapidPublicKey: () =>
    request<{ publicKey: string }>('/notifications/vapid-public-key'),

  // ========== Dynamic RBAC ==========

  // Roles
  getRoles: (includeInactive?: boolean) =>
    request<DynamicRole[]>(
      includeInactive ? '/rbac/roles?includeInactive=true' : '/rbac/roles',
    ),
  getRole: (id: string) => request<RoleWithPermissions>(`/rbac/roles/${id}`),
  createRole: (data: { name: string; displayName: string; description?: string }) =>
    request<DynamicRole>('/rbac/roles', { method: 'POST', body: JSON.stringify(data) }),
  updateRole: (id: string, data: { displayName?: string; description?: string; isActive?: boolean }) =>
    request<DynamicRole>(`/rbac/roles/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteRole: (id: string) => request<any>(`/rbac/roles/${id}`, { method: 'DELETE' }),
  getRoleUsers: (roleId: string) => request<any[]>(`/rbac/roles/${roleId}/users`),

  // Permissions
  getAllPermissions: () => request<Permission[]>('/rbac/permissions'),
  getPermissionsByCategory: () => request<Record<string, Permission[]>>('/rbac/permissions/categories'),
  createPermission: (data: { key: string; displayName: string; description?: string; category: string }) =>
    request<Permission>('/rbac/permissions', { method: 'POST', body: JSON.stringify(data) }),
  updatePermission: (id: string, data: { displayName?: string; description?: string; isActive?: boolean }) =>
    request<Permission>(`/rbac/permissions/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deletePermission: (id: string) => request<any>(`/rbac/permissions/${id}`, { method: 'DELETE' }),

  // Role-Permission mapping
  getRolePermissions: (roleId: string) => request<Permission[]>(`/rbac/roles/${roleId}/permissions`),
  setRolePermissions: (roleId: string, permissionIds: string[]) =>
    request<any>(`/rbac/roles/${roleId}/permissions`, { method: 'PUT', body: JSON.stringify({ permissionIds }) }),

  // User-Role mapping
  getUserRoles: (userId: string) => request<DynamicRole[]>(`/rbac/users/${userId}/roles`),
  setUserRoles: (userId: string, roleIds: string[]) =>
    request<any>(`/rbac/users/${userId}/roles`, { method: 'PUT', body: JSON.stringify({ roleIds }) }),
  addUserRole: (userId: string, roleId: string) =>
    request<any>(`/rbac/users/${userId}/roles`, { method: 'POST', body: JSON.stringify({ roleId }) }),

  removeUserRole: (userId: string, roleId: string) =>
    request<any>(`/rbac/users/${userId}/roles/${roleId}`, { method: 'DELETE' }),
  getUserDirectPermissions: (userId: string) =>
    request<Permission[]>(`/rbac/users/${encodeURIComponent(userId)}/direct-permissions`),
  setUserDirectPermissions: (userId: string, permissionIds: string[]) =>
    request<Permission[]>(
      `/rbac/users/${encodeURIComponent(userId)}/direct-permissions`,
      { method: 'PUT', body: JSON.stringify({ permissionIds }) },
    ),
};
