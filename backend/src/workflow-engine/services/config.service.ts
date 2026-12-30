import { Injectable } from '@nestjs/common';
import { Prisma, ProcurementType, WfWorkflow } from '@prisma/client';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { EffectivePermissionsService } from '../../auth/effective-permissions.service';
import { PrismaService } from '../../prisma/prisma.service';
import { findFileMauTemplate } from '../../utils/docx-template-renderer';
import { applyMerge, Resolution, threeWayDiff } from '../core/merge';
import { createMissingFields, suggestBindings, templateLabels } from '../core/suggest';
import { simulate } from '../core/simulate';
import { FieldDef, Issue, Manifest, PARSER_VERSION, RENDERER_VERSION, WorkflowDraft, Workspace } from '../core/types';
import { assertDraftShape, assertFieldShape, Directory, DraftShapeError, validateWorkflow } from '../core/validate';
import { analyzeTemplate, carryBindings, diffLines, documentText, RenderError, renderTemplate, resolveBinding, TemplateAnalysis } from '../docx/docx-template';
import { EditError, editDocument, MAX_EDITS, ParagraphEdit, readEditable, suggestRepairs } from '../docx/docx-edit';
import { DOCX_MIME, DocxRejected, sha256 } from '../docx/docx-package';
import { DIRECT_CHOICES, FLOWS, PRESETS, SHORT_FLOW } from '../presets';
import { WorkflowAccess } from './access.service';
import { Actor, badRequest, conflict, forbidden, hashOf, invalid, isUniqueError, json, lock, notFound, requireText, safeName, stale, toDraft, Tx, TX } from './common';
import { WorkflowStore } from './store.service';

export const FLAG_NAMES = ['ADMIN_UI', 'SIMULATION', 'SHADOW', 'CREATE'] as const;
export type FlagName = (typeof FLAG_NAMES)[number];
const SCOPES = ['PACKAGE', 'PROJECT', 'PROCUREMENT_TYPE', 'WORKSPACE'] as const;
type ScopeKind = (typeof SCOPES)[number];
export interface ResolveScope { packageKey?: string | null; projectId?: string | null; procurementType?: string | null }

const shape = <T>(work: () => T): T => {
  try { return work(); } catch (error) {
    if (error instanceof DraftShapeError) throw invalid('DRAFT_SHAPE_INVALID', error.message);
    throw error;
  }
};
export const readEdits = (value: unknown): ParagraphEdit[] => {
  if (!Array.isArray(value) || !value.length) throw badRequest('EDITS_EMPTY', 'Chưa có chỗ nào được sửa');
  if (value.length > MAX_EDITS) throw badRequest('EDITS_TOO_MANY', `Mỗi lần lưu tối đa ${MAX_EDITS} đoạn sửa`);
  return value.map((item) => {
    if (!item || typeof item !== 'object' || typeof item.id !== 'string' || (item.insertAfter !== undefined && (!Array.isArray(item.insertAfter) || item.insertAfter.length > 50))) throw badRequest('EDITS_INVALID', 'Nội dung sửa không hợp lệ');
    return { id: item.id, ...(item.text === undefined ? {} : { text: item.text }), ...(item.insertAfter ? { insertAfter: item.insertAfter } : {}), ...(item.remove === true ? { remove: true } : {}) };
  });
};
/** Đổi lỗi của bộ sửa Word thành thông báo cho người dùng. */
export const editing = <T>(work: () => T): T => {
  try { return work(); } catch (error) {
    if (error instanceof EditError) throw invalid('EDIT_REJECTED', error.message, { details: { paragraph: error.paragraph } });
    if (error instanceof DocxRejected) throw invalid(error.code, error.message);
    throw error;
  }
};
const parseDate = (value: unknown, name: string): Date | null => {
  if (value === undefined || value === null || value === '') return null;
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) throw badRequest('DATE_INVALID', `${name} không hợp lệ`);
  return date;
};

@Injectable()
export class WorkflowConfigService {
  constructor(
    private readonly prisma: PrismaService, private readonly access: WorkflowAccess,
    private readonly store: WorkflowStore, private readonly effective: EffectivePermissionsService,
  ) {}

  private audit(tx: Tx, actor: Actor, action: string, target: string, targetId: string, extra: { before?: unknown; after?: unknown; reason?: string } = {}) {
    return tx.wfConfigEvent.create({
      data: {
        action, target, targetId, actorId: actor.id, actorName: actor.name, reason: extra.reason,
        ...(extra.before === undefined ? {} : { before: json(extra.before) }), ...(extra.after === undefined ? {} : { after: json(extra.after) }),
      },
    });
  }

  // ── Mẫu Word ──
  async listTemplates(actor: Actor) {
    this.access.require(actor, 'template:manage', 'workflow:design', 'workflow:design-project');
    const [templates, workflows, releases] = await Promise.all([
      this.prisma.wfTemplate.findMany({ include: { versions: { orderBy: { version: 'desc' } } }, orderBy: { title: 'asc' } }),
      this.prisma.wfWorkflow.findMany({ select: { id: true, code: true, draft: true } }),
      this.prisma.wfRelease.findMany({ select: { id: true, version: true, manifest: true, workflow: { select: { code: true } } } }),
    ]);
    const usage = new Map<string, string[]>();
    const note = (versionId: string | null, text: string) => { if (versionId) usage.set(versionId, [...(usage.get(versionId) || []), text]); };
    workflows.forEach((item) => Object.values((item.draft as any).documents || {}).forEach((document: any) => note(document.templateVersionId, `Nháp ${item.code}: ${document.title}`)));
    releases.forEach((item) => Object.values((item.manifest as any).documents || {}).forEach((document: any) => note(document.templateVersionId, `${item.workflow.code} v${item.version}: ${document.title}`)));
    return templates.map((template) => ({
      ...template,
      versions: template.versions.map(({ analysis, objectPath, ...version }) => {
        const detail = analysis as unknown as TemplateAnalysis;
        return {
          ...version, usedBy: usage.get(version.id) || [], occurrences: detail.occurrences.length, names: detail.names.length,
          errors: detail.issues.filter((issue) => issue.level === 'error').length, warnings: detail.issues.filter((issue) => issue.level === 'warning').length,
        };
      }),
    }));
  }

  async uploadTemplate(actor: Actor, input: { templateId?: string; code?: string; title?: string; note?: string; origin?: string; labels?: Record<string, unknown> }, file: { buffer: Buffer; originalname: string }) {
    this.access.require(actor, 'template:manage');
    let analysis: TemplateAnalysis;
    try { analysis = analyzeTemplate(file.buffer); } catch (error) {
      if (error instanceof DocxRejected) throw invalid(error.code, error.message);
      throw invalid('DOCX_INVALID', 'Không đọc được cấu trúc tệp DOCX');
    }
    const labels = analysis.names.flatMap(({ name }): Array<[string, string]> => { const label = Object.prototype.hasOwnProperty.call(input.labels || {}, name) ? input.labels![name] : null; return typeof label === 'string' && label.trim() ? [[name, label.trim().slice(0, 150)]] : []; });
    if (labels.length) analysis.labels = Object.fromEntries(labels);
    if (!input.templateId && !/^[A-Z][A-Z0-9_]{1,63}$/.test(input.code || '')) throw badRequest('TEMPLATE_CODE_INVALID', 'Mã mẫu chỉ gồm chữ hoa, số và gạch dưới');
    const existing = input.templateId
      ? await this.prisma.wfTemplate.findUnique({ where: { id: input.templateId } }) || (() => { throw notFound('Không tìm thấy mẫu'); })()
      : await this.prisma.wfTemplate.findUnique({ where: { code: input.code } });
    const hash = sha256(file.buffer);
    const same = existing && (await this.prisma.wfTemplateVersion.findUnique({ where: { templateId_sha256: { templateId: existing.id, sha256: hash } } }));
    if (same) return { templateId: existing!.id, versionId: same.id, version: same.version, reused: true, analysis: same.analysis };
    const title = existing?.title || requireText(input.title, 'TEMPLATE_TITLE_MISSING', 'Chưa nhập tên mẫu', 200);
    const templateId = existing?.id || randomUUID();
    const stored = await this.store.put(`templates/${templateId}`, 'docx', file.buffer, DOCX_MIME);
    try {
      return await this.prisma.$transaction(async (tx) => {
        await lock(tx, `wf-template:${existing?.code || input.code}`);
        if (!existing) await tx.wfTemplate.create({ data: { id: templateId, code: input.code!, title, createdBy: actor.id } });
        const last = await tx.wfTemplateVersion.aggregate({ where: { templateId }, _max: { version: true } });
        const version = await tx.wfTemplateVersion.create({
          data: { templateId, version: (last._max.version || 0) + 1, fileName: safeName(file.originalname), ...stored, analysis: json(analysis), origin: input.origin || 'UPLOAD', note: input.note?.slice(0, 1_000), createdBy: actor.id },
        });
        await this.audit(tx, actor, 'TEMPLATE_VERSION', 'TEMPLATE', templateId, { after: { version: version.version, sha256: hash }, reason: input.note });
        return { templateId, versionId: version.id, version: version.version, reused: false, analysis };
      }, TX);
    } catch (error) {
      await this.store.discard([stored.objectPath]);
      if (isUniqueError(error)) throw conflict('TEMPLATE_RACE', 'Mẫu vừa được người khác tải lên. Tải lại danh sách rồi thử lại');
      throw error;
    }
  }

  async templateVersion(actor: Actor, id: string) {
    this.access.require(actor, 'template:manage', 'workflow:design', 'workflow:design-project');
    const version = await this.prisma.wfTemplateVersion.findUnique({ where: { id }, include: { template: true } });
    if (!version) throw notFound('Không tìm thấy phiên bản mẫu');
    return version;
  }

  async templateFile(actor: Actor, id: string) {
    const version = await this.templateVersion(actor, id);
    return { buffer: await this.store.get(version.objectPath, version.sha256), fileName: version.fileName };
  }

  /** Nội dung để xem và sửa ngay trên màn hình: các biến được tô, lỗi và chỗ sửa gợi ý đi kèm. */
  async templateContent(actor: Actor, id: string) {
    const { objectPath, ...version } = await this.templateVersion(actor, id);
    const buffer = await this.store.get(objectPath, version.sha256);
    const content = editing(() => readEditable(buffer, { template: true }));
    const analysis = version.analysis as unknown as TemplateAnalysis;
    return { version: { id: version.id, version: version.version, fileName: version.fileName, sha256: version.sha256, template: version.template }, analysis, ...content, labels: { ...templateLabels(analysis.names.map((item) => item.name)), ...analysis.labels }, repairs: suggestRepairs(content.paragraphs) };
  }

  /** Đọc thử một tệp vừa chọn: thấy ngay các ô cần điền và chỗ gõ sai, chưa lưu gì vào thư viện. */
  inspectTemplate(actor: Actor, file: { buffer: Buffer }) {
    this.access.require(actor, 'template:manage');
    return editing(() => {
      const analysis = analyzeTemplate(file.buffer);
      return { analysis, labels: templateLabels(analysis.names.map((item) => item.name)), repairs: suggestRepairs(readEditable(file.buffer, { template: true }).paragraphs).length };
    });
  }

  /** Sửa chữ trong mẫu: luôn thành phiên bản mới, bản cũ và các quy trình đang dùng nó giữ nguyên. */
  async editTemplate(actor: Actor, id: string, input: { edits: unknown; note?: string; labels?: unknown }) {
    this.access.require(actor, 'template:manage');
    const version = await this.templateVersion(actor, id);
    if (version.template.retired) throw conflict('TEMPLATE_RETIRED', 'Mẫu này đã ngừng dùng. Mở lại mẫu trước khi sửa');
    const source = await this.store.get(version.objectPath, version.sha256);
    const { buffer, trace } = editing(() => editDocument(source, readEdits(input.edits)));
    if (!trace.length) throw badRequest('EDITS_EMPTY', 'Nội dung không khác bản đang mở');
    const saved = await this.uploadTemplate(actor, { templateId: version.templateId, origin: 'EDIT', note: input.note?.trim() || `Sửa ${trace.length} chỗ từ phiên bản ${version.version}`, labels: { ...(version.analysis as unknown as TemplateAnalysis).labels, ...(input.labels as object) } }, { buffer, originalname: version.fileName });
    return { ...saved, changes: trace.length };
  }

  /** Đổi tên hoặc ngừng dùng mẫu. Không xóa phiên bản vì hồ sơ cũ còn cần. */
  async updateTemplate(actor: Actor, id: string, input: { title?: unknown; retired?: unknown }) {
    this.access.require(actor, 'template:manage');
    const current = await this.prisma.wfTemplate.findUnique({ where: { id } });
    if (!current) throw notFound('Không tìm thấy mẫu');
    const data = { ...(input.title === undefined ? {} : { title: requireText(input.title as string, 'TEMPLATE_TITLE_MISSING', 'Chưa nhập tên mẫu', 200) }), ...(typeof input.retired === 'boolean' ? { retired: input.retired } : {}) };
    return this.prisma.$transaction(async (tx) => {
      const saved = await tx.wfTemplate.update({ where: { id }, data });
      await this.audit(tx, actor, 'TEMPLATE_UPDATED', 'TEMPLATE', id, { before: { title: current.title, retired: current.retired }, after: data });
      return saved;
    }, TX);
  }

  /** Sửa các lỗi gõ ngoặc nhận ra chắc chắn trong mọi mẫu của một quy trình rồi gắn bản đã sửa. */
  async repairTemplates(actor: Actor, workflowId: string) {
    this.access.require(actor, 'template:manage');
    const { draft } = await this.getWorkflow(actor, workflowId);
    const report: Array<{ code: string; title: string; fixed: number; remaining: number }> = [];
    for (const document of Object.values((draft as unknown as WorkflowDraft).documents)) {
      if (!document.templateVersionId) continue;
      const version = await this.prisma.wfTemplateVersion.findUniqueOrThrow({ where: { id: document.templateVersionId } });
      const broken = (analysis: TemplateAnalysis) => analysis.issues.filter((issue) => issue.level === 'error' || ['SINGLE_BRACE', 'MISSING_SPACE'].includes(issue.code)).length;
      if (!broken(version.analysis as unknown as TemplateAnalysis)) continue;
      const source = await this.store.get(version.objectPath, version.sha256);
      const repairs = suggestRepairs(editing(() => readEditable(source)).paragraphs);
      if (!repairs.length) { report.push({ code: document.code, title: document.title, fixed: 0, remaining: broken(version.analysis as unknown as TemplateAnalysis) }); continue; }
      const saved = await this.editTemplate(actor, version.id, { edits: repairs.map((item) => ({ id: item.id, text: item.after })), note: `Sửa ${repairs.length} chỗ gõ sai quanh biến` });
      const { draftRevision } = await this.prisma.wfWorkflow.findUniqueOrThrow({ where: { id: workflowId }, select: { draftRevision: true } });
      await this.attachTemplate(actor, workflowId, { expectedRevision: draftRevision, code: document.code, templateVersionId: saved.versionId, createFields: true });
      report.push({ code: document.code, title: document.title, fixed: repairs.length, remaining: broken(saved.analysis as unknown as TemplateAnalysis) });
    }
    return { report };
  }

  async compareTemplates(actor: Actor, leftId: string, rightId: string) {
    const [left, right] = await Promise.all([this.templateFile(actor, leftId), this.templateFile(actor, rightId)]);
    return { changes: diffLines(documentText(left.buffer), documentText(right.buffer)) };
  }

  // ── Thư viện trường ──
  async listFields(actor: Actor) {
    this.access.require(actor, 'workflow:design', 'workflow:design-project', 'template:manage');
    return this.prisma.wfField.findMany({ orderBy: { key: 'asc' } });
  }

  async saveField(actor: Actor, raw: any, expectedVersion?: number) {
    this.access.require(actor, 'workflow:design');
    const definition: FieldDef = shape(() => assertFieldShape(raw?.key, raw));
    return this.prisma.$transaction(async (tx) => {
      await lock(tx, `wf-field:${definition.key}`);
      const current = await tx.wfField.findUnique({ where: { id: definition.id } });
      const byKey = await tx.wfField.findUnique({ where: { key: definition.key } });
      if (byKey && byKey.id !== definition.id) throw conflict('FIELD_KEY_EXISTS', `Mã trường ${definition.key} đã có trong thư viện`);
      if (current && current.key !== definition.key) throw conflict('FIELD_KEY_IMMUTABLE', 'Mã trường không đổi được. Có thể sửa nhãn hoặc tạo trường mới');
      if (current && current.version !== expectedVersion) throw stale();
      const old = current?.definition as unknown as FieldDef | undefined;
      if (old && old.type !== definition.type) throw conflict('FIELD_TYPE_IMMUTABLE', 'Không đổi kiểu của trường đã dùng. Tạo trường mới rồi ánh xạ khi nâng cấp hồ sơ');
      const version = (current?.version || 0) + 1;
      const saved = await tx.wfField.upsert({
        where: { id: definition.id },
        create: { id: definition.id, key: definition.key, version, definition: json({ ...definition, libraryVersion: version }), updatedBy: actor.id },
        update: { version, definition: json({ ...definition, libraryVersion: version }), retired: Boolean(definition.retired), updatedBy: actor.id },
      });
      await this.audit(tx, actor, 'FIELD_SAVED', 'FIELD', definition.id, { before: old, after: definition });
      return saved;
    }, TX);
  }

  // ── Quy trình nháp ──
  private async requireDesign(actor: Actor, workflow: Pick<WfWorkflow, 'projectId'>): Promise<void> {
    if (this.access.can(actor, 'workflow:design')) return;
    const owner = workflow.projectId && this.access.can(actor, 'workflow:design-project') && (await this.access.projectRole(actor, workflow.projectId)) === 'OWNER';
    if (!owner) throw forbidden('Bạn không có quyền sửa quy trình này');
  }

  async listWorkflows(actor: Actor, projectId?: string) {
    this.access.require(actor, 'workflow:design', 'workflow:design-project', 'workflow:publish');
    const all = this.access.can(actor, 'workflow:design') || this.access.can(actor, 'workflow:publish');
    const items = await this.prisma.wfWorkflow.findMany({
      where: {
        ...(projectId ? { OR: [{ projectId }, { projectId: null }] } : {}),
        ...(all ? {} : { AND: [{ OR: [{ projectId: null }, { project: { members: { some: { userId: actor.id, role: 'OWNER' } } } }] }] }),
      },
      include: { project: { select: { id: true, tenDuAn: true } }, releases: { select: { id: true, version: true, publishedAt: true, note: true, draftRevision: true }, orderBy: { version: 'desc' } } },
      orderBy: [{ workspace: 'desc' }, { code: 'asc' }],
    });
    return items.map(({ draft, ...item }) => {
      const value = draft as unknown as WorkflowDraft;
      return { ...item, title: value.title, description: value.description, steps: value.stepOrder.length, pendingDecisions: Object.values(value.blockers).filter((blocker) => !blocker.resolution).map((blocker) => blocker.id) };
    });
  }

  async getWorkflow(actor: Actor, id: string) {
    const workflow = await this.prisma.wfWorkflow.findUnique({
      where: { id }, include: {
        project: { select: { id: true, tenDuAn: true } }, baseRelease: { select: { id: true, version: true, workflowId: true, workflow: { select: { code: true } } } },
        releases: { select: { id: true, version: true, hash: true, note: true, publishedAt: true, publishedBy: true, draftRevision: true, activations: true, _count: { select: { cases: true } } }, orderBy: { version: 'desc' } },
      },
    });
    if (!workflow) throw notFound('Không tìm thấy quy trình');
    if (!this.access.can(actor, 'workflow:publish')) await this.requireDesign(actor, workflow);
    return workflow;
  }

  async createWorkflow(actor: Actor, input: { workspace?: string; code: string; title?: string; presetCode?: string; releaseId?: string; projectId?: string | null }) {
    if (!/^[A-Z][A-Z0-9_]{1,63}$/.test(input.code || '')) throw badRequest('WORKFLOW_CODE_INVALID', 'Mã quy trình chỉ gồm chữ hoa, số và gạch dưới');
    await this.requireDesign(actor, { projectId: input.projectId || null });
    if (input.projectId && !(await this.prisma.project.count({ where: { id: input.projectId } }))) throw notFound('Không tìm thấy dự án');
    let draft: WorkflowDraft;
    let workspace = input.workspace as Workspace;
    let baseReleaseId: string | null = null;
    if (input.releaseId) {
      const release = await this.prisma.wfRelease.findUnique({ where: { id: input.releaseId }, include: { workflow: true } });
      if (!release) throw notFound('Không tìm thấy bản phát hành gốc');
      if (release.workflow.projectId && release.workflow.projectId !== input.projectId) throw forbidden('Không dùng cấu hình riêng của dự án khác làm bản gốc');
      draft = toDraft(release.manifest as unknown as Manifest);
      workspace = release.workflow.workspace as Workspace;
      baseReleaseId = release.id;
    } else if (input.presetCode) {
      const preset = PRESETS.find((item) => item.code === input.presetCode);
      if (!preset) throw notFound('Không tìm thấy bộ khởi tạo');
      draft = structuredClone(preset.draft);
      workspace = preset.workspace;
    } else {
      if (!['INVESTOR', 'CONTRACTOR'].includes(workspace)) throw badRequest('WORKSPACE_INVALID', 'Chưa chọn không gian làm việc');
      draft = {
        schemaVersion: 1, caseType: input.code.slice(0, 40), title: input.title || input.code, exclusiveGroup: input.code.slice(0, 64), uniqueness: 'NONE',
        source: { kind: workspace === 'INVESTOR' ? 'PROJECT' : 'NONE' }, entry: 'NHAP_LIEU',
        steps: { NHAP_LIEU: { key: 'NHAP_LIEU', title: 'Nhập liệu', type: 'FORM', fields: [], documents: [], next: [{ to: 'HOAN_TAT' }] }, HOAN_TAT: { key: 'HOAN_TAT', title: 'Hoàn tất', type: 'END', outcome: 'SUCCESS' } },
        stepOrder: ['NHAP_LIEU', 'HOAN_TAT'], fields: {}, documents: {}, policy: { denySelfApproval: true, recall: 'AUTHOR', returnAfterReject: true }, exports: {}, onCompleted: [], blockers: {},
      };
    }
    if (input.projectId && workspace !== 'INVESTOR') throw badRequest('WORKSPACE_INVALID', 'Cấu hình theo dự án chỉ dùng cho chủ đầu tư');
    if (input.title) draft.title = input.title;
    shape(() => assertDraftShape(draft));
    try {
      return await this.prisma.$transaction(async (tx) => {
        const created = await tx.wfWorkflow.create({ data: { workspace, code: input.code, caseType: draft.caseType, projectId: input.projectId || null, baseReleaseId, draft: json(draft), createdBy: actor.id, updatedBy: actor.id } });
        await this.audit(tx, actor, 'WORKFLOW_CREATED', 'WORKFLOW', created.id, { after: { code: input.code, baseReleaseId, presetCode: input.presetCode } });
        return created;
      }, TX);
    } catch (error) {
      if (isUniqueError(error)) throw conflict('WORKFLOW_CODE_EXISTS', `Mã quy trình ${input.code} đã tồn tại`);
      throw error;
    }
  }

  /** Đổi tên hoặc ngừng dùng một quy trình. Ngừng dùng chỉ ẩn khỏi danh sách; hồ sơ đã mở và các bản phát hành giữ nguyên. */
  async updateWorkflow(actor: Actor, id: string, input: { title?: unknown; retired?: unknown }) {
    const current = await this.getWorkflow(actor, id);
    await this.requireDesign(actor, current);
    if (input.title !== undefined) {
      const title = requireText(input.title as string, 'WORKFLOW_TITLE_MISSING', 'Chưa nhập tên quy trình', 200);
      await this.saveDraft(actor, id, current.draftRevision, { ...(current.draft as object), title }, 'WORKFLOW_RENAMED');
    }
    if (typeof input.retired === 'boolean' && input.retired !== current.retired) {
      const retired = input.retired;
      await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM wf_workflows WHERE id = ${id} FOR UPDATE`;
        if (retired && (await this.inUse(id, tx))) throw conflict('WORKFLOW_ACTIVE', 'Quy trình đang được dùng để mở hồ sơ mới. Hãy kết thúc hiệu lực ở mục Phát hành trước');
        await tx.wfWorkflow.update({ where: { id }, data: { retired, updatedBy: actor.id } });
        await this.audit(tx, actor, retired ? 'WORKFLOW_RETIRED' : 'WORKFLOW_REOPENED', 'WORKFLOW', id, { before: { retired: current.retired }, after: { retired } });
      }, TX);
    }
    return this.getWorkflow(actor, id);
  }

  private async inUse(workflowId: string, tx: Tx): Promise<boolean> {
    const now = new Date();
    return (await tx.wfActivation.count({ where: { release: { workflowId }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }] } })) > 0;
  }

  /** Bản sao để sửa thử, không đụng bản gốc. Các câu hỏi nghiệp vụ phải xác nhận lại cho bản sao. */
  async copyWorkflow(actor: Actor, id: string, input: { title?: unknown; code?: unknown; projectId?: unknown }) {
    const source = await this.getWorkflow(actor, id);
    const title = requireText(input.title as string, 'WORKFLOW_TITLE_MISSING', 'Chưa nhập tên bản sao', 200);
    const projectId = typeof input.projectId === 'string' && input.projectId ? input.projectId : null;
    await this.requireDesign(actor, { projectId });
    if (source.projectId && source.projectId !== projectId) throw forbidden('Không dùng cấu hình riêng của dự án khác làm bản gốc');
    if (projectId && (source.workspace !== 'INVESTOR' || !(await this.prisma.project.count({ where: { id: projectId } })))) throw badRequest('WORKSPACE_INVALID', 'Dự án không hợp lệ cho quy trình này');
    const code = String(input.code || '');
    if (!/^[A-Z][A-Z0-9_]{1,63}$/.test(code)) throw badRequest('WORKFLOW_CODE_INVALID', 'Mã quy trình chỉ gồm chữ hoa, số và gạch dưới');
    const draft = structuredClone(source.draft) as unknown as WorkflowDraft;
    draft.title = title;
    Object.values(draft.blockers).forEach((blocker) => { delete blocker.resolution; });
    try {
      return await this.prisma.$transaction(async (tx) => {
        const created = await tx.wfWorkflow.create({ data: { workspace: source.workspace, code, caseType: draft.caseType, projectId, baseReleaseId: source.releases[0]?.id || null, draft: json(draft), createdBy: actor.id, updatedBy: actor.id } });
        await this.audit(tx, actor, 'WORKFLOW_COPIED', 'WORKFLOW', created.id, { after: { code, from: source.code } });
        return created;
      }, TX);
    } catch (error) {
      if (isUniqueError(error)) throw conflict('WORKFLOW_CODE_EXISTS', `Mã quy trình ${code} đã tồn tại`);
      throw error;
    }
  }

  /** Chỉ xóa bản nháp chưa phát hành lần nào. Nội dung bị xóa vẫn nằm trong lịch sử cấu hình. */
  async deleteWorkflow(actor: Actor, id: string) {
    await this.requireDesign(actor, await this.getWorkflow(actor, id));
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM wf_workflows WHERE id = ${id} FOR UPDATE`;
      const current = await tx.wfWorkflow.findUnique({ where: { id }, include: { _count: { select: { releases: true } } } });
      if (!current) throw notFound('Không tìm thấy quy trình');
      if (current._count.releases) throw conflict('WORKFLOW_RELEASED', 'Quy trình đã phát hành nên không xóa được. Hãy chọn Ngừng dùng');
      await tx.wfWorkflow.delete({ where: { id } });
      await this.audit(tx, actor, 'WORKFLOW_DELETED', 'WORKFLOW', id, { before: { code: current.code, draft: current.draft } });
      return { deleted: true, code: current.code };
    }, TX);
  }

  async saveDraft(actor: Actor, id: string, expectedRevision: number, raw: unknown, action = 'DRAFT_SAVED', extra: { baseReleaseId?: string; reason?: string } = {}) {
    const draft = shape(() => assertDraftShape(raw));
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM wf_workflows WHERE id = ${id} FOR UPDATE`;
      const current = await tx.wfWorkflow.findUnique({ where: { id } });
      if (!current) throw notFound('Không tìm thấy quy trình');
      await this.requireDesign(actor, current);
      if (current.retired) throw conflict('WORKFLOW_RETIRED', 'Quy trình đã ngừng dùng. Hãy dùng lại trước khi sửa');
      if (current.draftRevision !== expectedRevision) throw stale();
      const before = current.draft as unknown as WorkflowDraft;
      if (draft.caseType !== current.caseType && (await tx.wfRelease.count({ where: { workflowId: id } }))) throw conflict('CASE_TYPE_IMMUTABLE', 'Không đổi loại hồ sơ của quy trình đã phát hành');
      if (hashOf(before.blockers) !== hashOf(draft.blockers) && !this.access.can(actor, 'workflow:publish')) throw forbidden('Chỉ người có quyền phát hành được ghi quyết định nghiệp vụ');
      const identity = new Map(Object.values(before.fields).map((field) => [field.id, field]));
      for (const field of Object.values(draft.fields)) {
        const old = identity.get(field.id);
        if (old && old.type !== field.type && (await this.releasedFields(id, tx)).includes(field.id)) throw invalid('FIELD_TYPE_IMMUTABLE', `Trường "${old.label}" đã phát hành nên không đổi kiểu. Tạo trường mới thay thế`, { fieldKey: field.key });
      }
      const saved = await tx.wfWorkflow.update({ where: { id }, data: { draft: json(draft), caseType: draft.caseType, draftRevision: { increment: 1 }, updatedBy: actor.id, ...(extra.baseReleaseId ? { baseReleaseId: extra.baseReleaseId } : {}) } });
      await this.audit(tx, actor, action, 'WORKFLOW', id, { before, after: { draftRevision: saved.draftRevision, hash: hashOf(draft) }, reason: extra.reason });
      return saved;
    }, TX);
  }

  /** Khóa các trường đã nằm trong một bản phát hành; chỉ các trường này bị khóa kiểu. */
  async releasedFields(workflowId: string, tx: Pick<PrismaService, '$queryRaw'> | Prisma.TransactionClient = this.prisma): Promise<string[]> {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`SELECT DISTINCT field.value->>'id' AS id FROM wf_releases release, jsonb_each(release.manifest->'fields') field WHERE release.workflow_id = ${workflowId}`;
    return rows.map((row) => row.id);
  }

  private async analyses(draft: WorkflowDraft): Promise<Map<string, TemplateAnalysis>> {
    const ids = Object.values(draft.documents).map((document) => document.templateVersionId).filter((id): id is string => Boolean(id));
    const versions = await this.prisma.wfTemplateVersion.findMany({ where: { id: { in: ids } }, select: { id: true, analysis: true } });
    return new Map(versions.map((version) => [version.id, version.analysis as unknown as TemplateAnalysis]));
  }

  private async directory(draft: WorkflowDraft): Promise<Directory> {
    const [permissions, roles, users] = await Promise.all([
      this.prisma.permission.findMany({ where: { isActive: true }, select: { key: true } }),
      this.prisma.dynamicRole.findMany({ where: { isActive: true }, select: { name: true } }),
      this.prisma.user.findMany({ where: { disabled: false }, select: { id: true } }),
    ]);
    const eligible = new Map<string, number>();
    for (const step of Object.values(draft.steps)) {
      if (!step.assignee || !('value' in step.assignee)) continue;
      const key = `${step.assignee.kind}:${step.assignee.value}`;
      if (!eligible.has(key)) eligible.set(key, (await this.access.candidates(step, { projectId: null, createdBy: '' }, false)).length);
    }
    return { permissions: new Set(permissions.map((item) => item.key)), roles: new Set(roles.map((item) => item.name)), users: new Set(users.map((item) => item.id)), eligible };
  }

  async validateDraft(draft: WorkflowDraft): Promise<Issue[]> {
    const [analyses, directory] = await Promise.all([this.analyses(draft), this.directory(draft)]);
    return validateWorkflow(draft, analyses, directory);
  }

  async validate(actor: Actor, id: string) {
    const workflow = await this.getWorkflow(actor, id);
    const issues = await this.validateDraft(workflow.draft as unknown as WorkflowDraft);
    return { draftRevision: workflow.draftRevision, publishable: !issues.some((issue) => issue.level === 'error'), issues };
  }

  /** Gắn hoặc thay mẫu: giữ ánh xạ còn đúng, gợi ý phần mới và liệt kê chỗ cần xem lại. */
  async attachTemplate(actor: Actor, id: string, input: { expectedRevision: number; code: string; templateVersionId: string; createFields?: boolean }) {
    const workflow = await this.getWorkflow(actor, id);
    const draft = structuredClone(workflow.draft) as unknown as WorkflowDraft;
    const document = Object.prototype.hasOwnProperty.call(draft.documents, input.code) ? draft.documents[input.code] : null;
    if (!document) throw notFound('Không tìm thấy tài liệu trong quy trình');
    const [next, previous] = await Promise.all([
      this.prisma.wfTemplateVersion.findUnique({ where: { id: input.templateVersionId } }),
      document.templateVersionId ? this.prisma.wfTemplateVersion.findUnique({ where: { id: document.templateVersionId } }) : null,
    ]);
    if (!next) throw notFound('Không tìm thấy phiên bản mẫu');
    const analysis = next.analysis as unknown as TemplateAnalysis;
    const carried = carryBindings(document, (previous?.analysis as unknown as TemplateAnalysis) || null, analysis);
    draft.documents[input.code] = suggestBindings(draft, { ...carried.document, templateVersionId: next.id }, analysis);
    const created = input.createFields ? createMissingFields(draft, input.code, analysis) : [];
    const unbound = new Set(analysis.occurrences.filter((item) => !resolveBinding(draft.documents[input.code], item)).map((item) => item.name));
    const saved = await this.saveDraft(actor, id, input.expectedRevision, draft, 'TEMPLATE_ATTACHED', { reason: `${input.code} → ${next.fileName} v${next.version}` });
    return { workflow: saved, review: [...carried.review, ...[...unbound].map((name) => `Biến {{${name}}} chưa gắn nguồn`)], createdFields: created };
  }

  async simulate(actor: Actor, id: string, input: { data?: any; project?: any; source?: any; draft?: unknown }) {
    const workflow = await this.getWorkflow(actor, id);
    if (!actor.isAdmin && !(await this.flag('SIMULATION', workflow.workspace, workflow.projectId, workflow.caseType))) throw forbidden('Mô phỏng chưa được mở cho phạm vi này', 'FEATURE_OFF');
    const draft = input.draft ? shape(() => assertDraftShape(input.draft)) : (workflow.draft as unknown as WorkflowDraft);
    return simulate(draft, { data: input.data || {}, project: input.project || { tenDuAn: 'Dự án mô phỏng' }, source: input.source || null, author: { name: 'Người lập thử' } });
  }

  /** Dựng thử bằng dữ liệu giả. Không tạo hồ sơ, không lưu tệp. */
  async previewDocument(actor: Actor, id: string, input: { code: string; data?: any; project?: any; source?: any }) {
    const workflow = await this.getWorkflow(actor, id);
    const draft = workflow.draft as unknown as WorkflowDraft;
    const document = Object.values(draft.documents).find((item) => item.code === input.code);
    if (!document?.templateVersionId) throw invalid('TEMPLATE_MISSING', 'Tài liệu chưa có mẫu Word');
    const version = await this.prisma.wfTemplateVersion.findUniqueOrThrow({ where: { id: document.templateVersionId } });
    const { data } = simulate(draft, { data: input.data || {}, project: input.project || { tenDuAn: 'Dự án mô phỏng' }, source: input.source || null, author: { name: 'Người lập thử' } });
    try {
      const result = renderTemplate({ template: await this.store.template(version.objectPath, version.sha256), expectedSha256: version.sha256, document, fields: draft.fields, context: { data, project: input.project, source: input.source, author: { name: 'Người lập thử' } } });
      return { buffer: result.buffer, fileName: `BAN-NHAP-${document.code}.docx` };
    } catch (error) {
      if (error instanceof RenderError) throw invalid('RENDER_FAILED', error.message, { issues: error.issues });
      throw error;
    }
  }

  // ── Phát hành ──
  async publish(actor: Actor, id: string, input: { expectedRevision: number; note: string }) {
    this.access.require(actor, 'workflow:publish');
    const note = requireText(input.note, 'NOTE_REQUIRED', 'Cần ghi nội dung thay đổi của bản phát hành');
    const workflow = await this.prisma.wfWorkflow.findUnique({ where: { id } });
    if (!workflow) throw notFound('Không tìm thấy quy trình');
    if (workflow.retired) throw conflict('WORKFLOW_RETIRED', 'Quy trình đã ngừng dùng. Hãy dùng lại trước khi phát hành');
    if (workflow.draftRevision !== input.expectedRevision) throw stale();
    const draft = workflow.draft as unknown as WorkflowDraft;
    const issues = await this.validateDraft(draft);
    const errors = issues.filter((issue) => issue.level === 'error');
    if (errors.length) throw invalid('RELEASE_INVALID', `Chưa phát hành được: còn ${errors.length} lỗi`, { issues });
    const used = Object.values(draft.documents).filter((document) => document.templateVersionId);
    const versions = await this.prisma.wfTemplateVersion.findMany({ where: { id: { in: used.map((document) => document.templateVersionId!) } }, include: { template: { select: { code: true } } } });
    const manifest: Manifest = {
      ...draft, workspace: workflow.workspace as Workspace, workflowId: id, workflowCode: workflow.code, rendererVersion: RENDERER_VERSION,
      templates: Object.fromEntries(used.map((document) => {
        const version = versions.find((item) => item.id === document.templateVersionId)!;
        return [document.code, { templateId: version.templateId, templateCode: version.template.code, version: version.version, sha256: version.sha256, objectPath: version.objectPath, parserVersion: PARSER_VERSION }];
      })),
    };
    await Promise.all(Object.values(manifest.templates).map((template) => this.store.get(template.objectPath, template.sha256)));
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM wf_workflows WHERE id = ${id} FOR UPDATE`;
      const current = await tx.wfWorkflow.findUniqueOrThrow({ where: { id } });
      if (current.draftRevision !== input.expectedRevision) throw stale();
      const last = await tx.wfRelease.findFirst({ where: { workflowId: id }, orderBy: { version: 'desc' } });
      const hash = hashOf(manifest);
      if (last?.hash === hash) throw conflict('RELEASE_UNCHANGED', `Bản nháp không khác bản phát hành v${last.version}`);
      const release = await tx.wfRelease.create({ data: { workflowId: id, version: (last?.version || 0) + 1, manifest: json(manifest), hash, note, draftRevision: current.draftRevision, publishedBy: actor.id } });
      await this.audit(tx, actor, 'RELEASE_PUBLISHED', 'WORKFLOW', id, { after: { releaseId: release.id, version: release.version, hash }, reason: note });
      return { id: release.id, version: release.version, hash, warnings: issues };
    }, TX);
  }

  async getRelease(actor: Actor, id: string) {
    this.access.require(actor, 'workflow:design', 'workflow:design-project', 'workflow:publish');
    const release = await this.prisma.wfRelease.findUnique({ where: { id }, include: { workflow: { select: { projectId: true, code: true } } } });
    if (!release) throw notFound('Không tìm thấy bản phát hành');
    if (release.workflow.projectId) await this.getWorkflow(actor, release.workflowId);
    return release;
  }

  async compareReleases(actor: Actor, leftId: string, rightId: string) {
    const [left, right] = await Promise.all([this.getRelease(actor, leftId), this.getRelease(actor, rightId)]);
    const [base, next] = [left, right].map((item) => toDraft(item.manifest as unknown as Manifest));
    return threeWayDiff(base, base, next).map(({ path, kind, base: before, theirs: after }) => ({ path, kind, before, after }));
  }

  // ── Hiệu lực theo phạm vi ──
  async activate(actor: Actor, input: { releaseId: string; scopeKind: string; scopeKey?: string; exclusive?: boolean; effectiveFrom?: string; effectiveTo?: string; reason: string }) {
    this.access.require(actor, 'workflow:publish');
    const reason = requireText(input.reason, 'REASON_REQUIRED', 'Cần ghi lý do đưa vào sử dụng');
    if (!SCOPES.includes(input.scopeKind as ScopeKind)) throw badRequest('SCOPE_INVALID', 'Phạm vi áp dụng không hợp lệ');
    const release = await this.prisma.wfRelease.findUnique({ where: { id: input.releaseId }, include: { workflow: true } });
    if (!release) throw notFound('Không tìm thấy bản phát hành');
    const { workspace, caseType, projectId } = release.workflow;
    const scopeKey = input.scopeKind === 'WORKSPACE' ? '*' : requireText(input.scopeKey, 'SCOPE_KEY_REQUIRED', 'Chưa chọn dự án, gói hoặc loại dự án áp dụng', 200);
    if (projectId && !((input.scopeKind === 'PROJECT' && scopeKey === projectId) || input.scopeKind === 'PACKAGE')) throw invalid('SCOPE_MISMATCH', 'Cấu hình riêng của dự án chỉ áp dụng cho chính dự án đó');
    if (input.scopeKind === 'PROJECT' && !(await this.prisma.project.count({ where: { id: scopeKey } }))) throw notFound('Không tìm thấy dự án');
    if (input.scopeKind === 'PROCUREMENT_TYPE' && !Object.keys(ProcurementType).includes(scopeKey)) throw badRequest('SCOPE_INVALID', 'Loại dự án không hợp lệ');
    if (input.scopeKind === 'PACKAGE') {
      const [sourceId, rowId] = scopeKey.split(':');
      if (!rowId) throw badRequest('SCOPE_INVALID', 'Phạm vi gói cần đủ hồ sơ nguồn và mã gói');
      const owner = (await this.prisma.wfCase.findUnique({ where: { id: sourceId }, select: { projectId: true } })) || (await this.prisma.document.findUnique({ where: { id: sourceId }, select: { projectId: true } }));
      if (!owner) throw notFound('Không tìm thấy hồ sơ nguồn của gói');
      if (projectId && owner.projectId !== projectId) throw invalid('SCOPE_MISMATCH', 'Gói không thuộc dự án của cấu hình riêng');
    }
    const now = new Date();
    const requested = parseDate(input.effectiveFrom, 'Ngày hiệu lực');
    const from = requested && requested > now ? requested : now;
    const to = parseDate(input.effectiveTo, 'Ngày hết hiệu lực');
    if (to && to <= from) throw badRequest('PERIOD_INVALID', 'Ngày hết hiệu lực phải sau ngày bắt đầu');
    const scope = { workspace, caseType, scopeKind: input.scopeKind, scopeKey };
    return this.prisma.$transaction(async (tx) => {
      await lock(tx, `wf-activation:${workspace}:${caseType}:${input.scopeKind}:${scopeKey}`);
      const rows = await tx.wfActivation.findMany({ where: { ...scope, OR: [{ effectiveTo: null }, { effectiveTo: { gt: from } }] } });
      const open = rows.find((row) => !row.effectiveTo && row.effectiveFrom <= from);
      const clash = rows.find((row) => row.id !== open?.id && (!to || row.effectiveFrom < to));
      if (clash) throw conflict('ACTIVATION_OVERLAP', 'Phạm vi này đã có bản khác hiệu lực trong cùng thời gian. Kết thúc bản đó trước', { details: { activationId: clash.id } });
      if (open) {
        if (open.releaseId === release.id && !to && open.exclusive === Boolean(input.exclusive)) throw conflict('ALREADY_ACTIVE', `Bản v${release.version} đang được dùng ở phạm vi này`);
        await tx.wfActivation.update({ where: { id: open.id }, data: { effectiveTo: from, endedBy: actor.id, endedAt: now } });
      }
      const created = await tx.wfActivation.create({ data: { ...scope, releaseId: release.id, exclusive: Boolean(input.exclusive), effectiveFrom: from, effectiveTo: to, reason, createdBy: actor.id } });
      await this.audit(tx, actor, 'ACTIVATED', 'WORKFLOW', release.workflowId, { before: open ? { releaseId: open.releaseId } : undefined, after: { ...scope, releaseId: release.id, version: release.version, from, to }, reason });
      return created;
    }, TX);
  }

  async endActivation(actor: Actor, id: string, reasonInput: string) {
    this.access.require(actor, 'workflow:publish');
    const reason = requireText(reasonInput, 'REASON_REQUIRED', 'Cần ghi lý do kết thúc hiệu lực');
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.wfActivation.findUnique({ where: { id }, include: { release: true } });
      if (!row) throw notFound('Không tìm thấy cấu hình đang áp dụng');
      const now = new Date();
      if (row.effectiveTo && row.effectiveTo <= now) throw conflict('ALREADY_ENDED', 'Cấu hình này đã hết hiệu lực');
      const ended = await tx.wfActivation.update({ where: { id }, data: { effectiveTo: row.effectiveFrom > now ? row.effectiveFrom : now, endedBy: actor.id, endedAt: now } });
      await this.audit(tx, actor, 'DEACTIVATED', 'WORKFLOW', row.release.workflowId, { before: { activationId: id, releaseId: row.releaseId }, reason });
      return ended;
    }, TX);
  }

  async listActivations(actor: Actor) {
    this.access.require(actor, 'workflow:design', 'workflow:design-project', 'workflow:publish');
    const all = this.access.can(actor, 'workflow:design') || this.access.can(actor, 'workflow:publish');
    const rows = await this.prisma.wfActivation.findMany({ ...(all ? {} : { where: { release: { workflow: { project: { members: { some: { userId: actor.id, role: 'OWNER' } } } } } } }), include: { release: { select: { version: true, workflow: { select: { id: true, code: true } } } } }, orderBy: { createdAt: 'desc' }, take: 500 });
    const projects = await this.prisma.project.findMany({ where: { id: { in: rows.filter((row) => row.scopeKind === 'PROJECT').map((row) => row.scopeKey) } }, select: { id: true, tenDuAn: true } });
    const now = new Date();
    return rows.map((row) => ({ ...row, scopeName: projects.find((project) => project.id === row.scopeKey)?.tenDuAn || row.scopeKey, active: row.effectiveFrom <= now && (!row.effectiveTo || row.effectiveTo > now) }));
  }

  /** Chọn đúng một bản theo phạm vi hẹp nhất. Dự án đã ghim bản riêng thì không rơi về bản chung. */
  async resolve(workspace: string, caseType: string, scope: ResolveScope, client: Tx = this.prisma) {
    const keys: Array<[ScopeKind, string | null | undefined]> = [['PACKAGE', scope.packageKey], ['PROJECT', scope.projectId], ['PROCUREMENT_TYPE', scope.procurementType], ['WORKSPACE', '*']];
    const now = new Date();
    for (const [scopeKind, scopeKey] of keys) {
      if (!scopeKey) continue;
      const rows = await client.wfActivation.findMany({ where: { workspace, caseType, scopeKind, scopeKey }, include: { release: true }, orderBy: { createdAt: 'desc' } });
      const active = rows.filter((row) => row.effectiveFrom <= now && (!row.effectiveTo || row.effectiveTo > now));
      if (active.length > 1) throw conflict('ACTIVATION_AMBIGUOUS', 'Có nhiều cấu hình cùng hiệu lực ở một phạm vi. Hệ thống không tự chọn');
      if (active.length === 1) return { activation: active[0], release: active[0].release };
      // Bản riêng hết hạn mà chưa ai chủ động kết thúc: dừng, không âm thầm dùng bản chung.
      const last = rows[0];
      if (last?.exclusive && !last.endedAt) throw conflict('PROJECT_CONFIG_EXPIRED', 'Phạm vi này bắt buộc dùng cấu hình riêng nhưng cấu hình chưa hoặc không còn hiệu lực');
    }
    throw conflict('CONFIG_MISSING', 'Chưa có quy trình nào được đưa vào sử dụng cho loại hồ sơ này');
  }

  // ── Cờ mở tính năng, mặc định tắt ──
  async flag(name: FlagName, workspace: string, projectId: string | null | undefined, caseType: string, client: Tx = this.prisma): Promise<boolean> {
    const rows = await client.wfFlag.findMany({ where: { workspace, name, scopeKey: { in: ['*', ...(projectId ? [projectId] : [])] }, caseType: { in: ['*', caseType] } } });
    const rank = (row: { scopeKey: string; caseType: string }) => (row.scopeKey !== '*' ? 2 : 0) + (row.caseType !== '*' ? 1 : 0);
    return rows.sort((left, right) => rank(right) - rank(left))[0]?.enabled || false;
  }

  async listFlags(actor: Actor) {
    this.access.require(actor, 'workflow:publish');
    return this.prisma.wfFlag.findMany({ orderBy: [{ workspace: 'asc' }, { name: 'asc' }] });
  }

  async setFlag(actor: Actor, input: { workspace: string; name: string; scopeKey?: string; caseType?: string; enabled: boolean; reason: string }) {
    this.access.require(actor, 'workflow:publish');
    const reason = requireText(input.reason, 'REASON_REQUIRED', 'Cần ghi lý do đổi cờ');
    if (!FLAG_NAMES.includes(input.name as FlagName) || !['INVESTOR', 'CONTRACTOR'].includes(input.workspace) || typeof input.enabled !== 'boolean') throw badRequest('FLAG_INVALID', 'Cờ không hợp lệ');
    const key = { workspace: input.workspace, name: input.name, scopeKey: input.scopeKey || '*', caseType: input.caseType || '*' };
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.wfFlag.findUnique({ where: { workspace_name_scopeKey_caseType: key } });
      const saved = await tx.wfFlag.upsert({ where: { workspace_name_scopeKey_caseType: key }, create: { ...key, enabled: input.enabled, reason, updatedBy: actor.id }, update: { enabled: input.enabled, reason, updatedBy: actor.id } });
      await this.audit(tx, actor, 'FLAG_SET', 'FLAG', saved.id, { before: before || undefined, after: saved, reason });
      return saved;
    }, TX);
  }

  // ── Nhận thay đổi từ bản chuẩn ──
  private async upstream(actor: Actor, id: string, targetReleaseId?: string) {
    const workflow = await this.getWorkflow(actor, id);
    if (!workflow.baseReleaseId) throw invalid('NOT_A_VARIANT', 'Quy trình này không tạo từ bản chuẩn');
    const base = await this.prisma.wfRelease.findUniqueOrThrow({ where: { id: workflow.baseReleaseId } });
    const target = targetReleaseId
      ? await this.prisma.wfRelease.findFirst({ where: { id: targetReleaseId, workflowId: base.workflowId } })
      : await this.prisma.wfRelease.findFirst({ where: { workflowId: base.workflowId }, orderBy: { version: 'desc' } });
    if (!target) throw notFound('Không tìm thấy bản chuẩn mới');
    const theirs = toDraft(target.manifest as unknown as Manifest);
    const ours = workflow.draft as unknown as WorkflowDraft;
    return { workflow, base, target, theirs, ours, changes: threeWayDiff(toDraft(base.manifest as unknown as Manifest), ours, theirs) };
  }

  async upstreamDiff(actor: Actor, id: string, releaseId?: string) {
    const { workflow, base, target, changes } = await this.upstream(actor, id, releaseId);
    return { draftRevision: workflow.draftRevision, baseVersion: base.version, targetVersion: target.version, targetReleaseId: target.id, changes };
  }

  async mergeUpstream(actor: Actor, id: string, input: { expectedRevision: number; releaseId: string; accepted?: string[]; resolutions?: Record<string, Resolution> }) {
    const { ours, theirs, target, changes } = await this.upstream(actor, id, input.releaseId);
    let merged: WorkflowDraft;
    try { merged = applyMerge(ours, theirs, changes, input.accepted || [], input.resolutions || {}); } catch (error) { throw conflict('MERGE_CONFLICT', (error as Error).message, { issues: changes.filter((item) => item.conflict) }); }
    return this.saveDraft(actor, id, input.expectedRevision, merged, 'UPSTREAM_MERGED', { baseReleaseId: target.id, reason: `Nhận bản chuẩn v${target.version}` });
  }

  async history(actor: Actor, workflowId: string) {
    await this.getWorkflow(actor, workflowId);
    const rows = await this.prisma.wfConfigEvent.findMany({ where: { target: 'WORKFLOW', targetId: workflowId }, orderBy: { id: 'desc' }, take: 200 });
    return rows.map(({ before, ...row }) => ({ ...row, id: String(row.id), restorable: Boolean((before as any)?.steps) }));
  }

  async restoreDraft(actor: Actor, id: string, input: { expectedRevision: number; eventId: string }) {
    if (!/^\d+$/.test(input.eventId || '')) throw badRequest('EVENT_INVALID', 'Mốc lịch sử không hợp lệ');
    const event = await this.prisma.wfConfigEvent.findUnique({ where: { id: BigInt(input.eventId) } });
    if (event?.target !== 'WORKFLOW' || event.targetId !== id || !(event.before as any)?.steps) throw notFound('Không có bản nháp ở mốc lịch sử này');
    return this.saveDraft(actor, id, input.expectedRevision, event.before, 'DRAFT_RESTORED', { reason: `Khôi phục bản nháp trước mốc ${input.eventId}` });
  }

  // ── Nhập bộ khởi tạo ──
  listPresets(actor: Actor) {
    this.access.require(actor, 'workflow:design');
    return PRESETS.map((preset) => ({ code: preset.code, workspace: preset.workspace, title: preset.draft.title, description: preset.draft.description, pendingDecisions: Object.values(preset.draft.blockers), templates: Object.keys(preset.templates).length }));
  }

  /** Chạy lại nhiều lần an toàn: mẫu so theo mã băm, quy trình đã có thì giữ nguyên. */
  async importPresets(actor: Actor, input: { codes?: string[]; dryRun?: boolean }) {
    this.access.require(actor, 'workflow:design');
    this.access.require(actor, 'template:manage');
    const report: Array<{ code: string; workflow: 'NEW' | 'EXISTS'; templates: Array<{ code: string; file: string; status: string; message?: string }> }> = [];
    for (const preset of PRESETS.filter((item) => !input.codes?.length || input.codes.includes(item.code))) {
      const existing = await this.prisma.wfWorkflow.findUnique({ where: { workspace_code: { workspace: preset.workspace, code: preset.code } } });
      const draft = structuredClone(preset.draft);
      const templates: (typeof report)[number]['templates'] = [];
      for (const [code, location] of Object.entries(preset.templates)) {
        const file = `${location.folder}/${location.file}`;
        const found = findFileMauTemplate(location.folder, location.file);
        if (!found) { templates.push({ code, file, status: 'MISSING', message: 'Chưa có tệp mẫu trong ứng dụng' }); continue; }
        try {
          const buffer = await readFile(found.path);
          const analysis = analyzeTemplate(buffer);
          const errors = analysis.issues.filter((issue) => issue.level === 'error').length;
          const templateCode = this.templateCode(location.folder, location.file);
          let versionId: string | null = null;
          let status = 'NEW';
          const known = await this.prisma.wfTemplateVersion.findFirst({ where: { sha256: sha256(buffer), template: { code: templateCode } } });
          if (known) { versionId = known.id; status = 'EXISTS'; }
          else if (!input.dryRun) versionId = (await this.uploadTemplate(actor, { code: templateCode, title: `${location.folder} · ${location.file.replace(/\.docx$/i, '')}`.normalize('NFC'), note: `Nhập từ ${file}`, origin: found.source }, { buffer, originalname: location.file })).versionId;
          templates.push({ code, file, status, ...(errors ? { message: `${errors} lỗi biến cần sửa trong Word trước khi phát hành` } : {}) });
          if (!existing && versionId) {
            draft.documents[code] = suggestBindings(draft, { ...draft.documents[code], templateVersionId: versionId }, analysis);
            createMissingFields(draft, code, analysis);
          }
        } catch (error) {
          if (!(error instanceof DocxRejected)) throw error;
          templates.push({ code, file, status: 'REJECTED', message: error.message });
        }
      }
      if (!existing && !input.dryRun) {
        shape(() => assertDraftShape(draft));
        try {
          await this.prisma.$transaction(async (tx) => {
            const created = await tx.wfWorkflow.create({ data: { workspace: preset.workspace, code: preset.code, caseType: draft.caseType, draft: json(draft), createdBy: actor.id, updatedBy: actor.id } });
            await this.audit(tx, actor, 'PRESET_IMPORTED', 'WORKFLOW', created.id, { after: { code: preset.code } });
          }, TX);
        } catch (error) { if (!isUniqueError(error)) throw error; }
      }
      report.push({ code: preset.code, workflow: existing ? 'EXISTS' : 'NEW', templates });
    }
    return { dryRun: Boolean(input.dryRun), report };
  }

  /** Bật luồng "Gói thầu dưới 100 triệu" bằng một thao tác. Gọi lại nhiều lần không tạo thêm bản. */
  async enableShortFlow(actor: Actor) {
    this.access.require(actor, 'workflow:publish');
    const scope = { workspace: 'INVESTOR', caseType: 'SHORT', scopeKind: 'PROCUREMENT_TYPE', scopeKey: ProcurementType.DUOI_100TR };
    const reason = 'Bật luồng gói thầu dưới 100 triệu';
    const active = await this.shortRelease();
    if (!active) {
      const { report } = await this.importPresets(actor, { codes: [SHORT_FLOW] });
      const broken = report[0].templates.find((item) => ['MISSING', 'REJECTED'].includes(item.status));
      const workflow = await this.prisma.wfWorkflow.findUniqueOrThrow({ where: { workspace_code: { workspace: 'INVESTOR', code: SHORT_FLOW } }, include: { releases: { orderBy: { version: 'desc' }, take: 1 } } });
      if (broken && !workflow.releases.length) throw invalid('TEMPLATE_MISSING', `Chưa có mẫu Word "${broken.file}" nên chưa bật được luồng này`);
      const releaseId = workflow.releases[0]?.id ?? (await this.publish(actor, workflow.id, { expectedRevision: workflow.draftRevision, note: 'Bản đầu của luồng gói thầu dưới 100 triệu' })).id;
      await this.activate(actor, { ...scope, releaseId, reason });
    }
    await this.setFlag(actor, { workspace: 'INVESTOR', name: 'CREATE', caseType: 'SHORT', enabled: true, reason });
    return this.capabilities(actor);
  }

  // ── Hai luồng gói thầu ──
  /** Các quy trình đang phục vụ một luồng: bộ dựng sẵn và quy trình Admin tự thêm cho loại dự án đó. */
  async flows(actor: Actor) {
    this.access.require(actor, 'workflow:design', 'workflow:publish');
    const [workflows, activations] = await Promise.all([this.listWorkflows(actor), this.listActivations(actor)]);
    return Promise.all(FLOWS.map(async (flow) => {
      const extra = activations.filter((row) => row.active && row.workspace === 'INVESTOR' && row.scopeKind === 'PROCUREMENT_TYPE' && row.scopeKey === flow.code && !flow.stages.some((stage) => stage.caseType === row.caseType));
      const stages = [...flow.stages, ...extra.map((row) => ({ caseType: row.caseType, title: '', preset: row.release.workflow.code, group: 'Quy trình thêm' }))];
      const items = await Promise.all(stages.map(async (stage) => {
        const active = await this.resolve('INVESTOR', stage.caseType, { procurementType: flow.code }).catch(() => null);
        const workflow = workflows.find((item) => item.id === active?.release.workflowId) || workflows.find((item) => item.workspace === 'INVESTOR' && item.code === stage.preset) || null;
        const open = await this.flag('CREATE', 'INVESTOR', null, stage.caseType);
        return {
          caseType: stage.caseType, preset: stage.preset, title: stage.title || workflow?.title || stage.caseType, group: stage.group, open: open && Boolean(active),
          workflow: workflow && { id: workflow.id, code: workflow.code, title: workflow.title, draftRevision: workflow.draftRevision, steps: workflow.steps, pendingDecisions: workflow.pendingDecisions },
          active: active && { releaseId: active.release.id, version: active.release.version, publishedAt: active.release.publishedAt },
          changed: Boolean(active && workflow && workflow.draftRevision !== active.release.draftRevision),
        };
      }));
      const presets = flow.stages.map((stage) => PRESETS.find((item) => item.code === stage.preset)!);
      return {
        code: flow.code, title: flow.title, ready: items.some((item) => item.open), complete: items.every((item) => item.open), stages: items,
        // Câu hỏi nghiệp vụ còn chờ: người bật luồng phải tự xác nhận, hệ thống không tự quyết.
        questions: [...new Map(presets.flatMap((preset) => Object.values(preset.draft.blockers)).map((item) => [item.id, item.question])).entries()].map(([id, question]) => ({ id, question })),
        choices: flow.code === ProcurementType.THAU_THIET_BI ? DIRECT_CHOICES.map((code) => { const preset = PRESETS.find((item) => item.code === code)!; return { code, title: preset.draft.title, description: preset.draft.description }; }) : [],
      };
    }));
  }

  /** Đưa một luồng lên quy trình động. Chỉ mở cờ khi mọi giai đoạn đã phát hành được, nên lỗi giữa chừng không đổi gì với người dùng. */
  async enableFlow(actor: Actor, code: string, input: { decisions?: Record<string, string>; direct?: string; reviewed?: string }) {
    this.access.require(actor, 'workflow:publish');
    const flow = FLOWS.find((item) => item.code === code);
    if (!flow) throw notFound('Không tìm thấy luồng');
    if (flow.code === ProcurementType.DUOI_100TR) return this.enableShortFlow(actor);
    this.access.require(actor, 'template:manage'); this.access.require(actor, 'workflow:design');
    const reason = `Bật ${flow.title}`;
    const direct = input.direct || DIRECT_CHOICES[0];
    if (!DIRECT_CHOICES.includes(direct)) throw badRequest('CHOICE_INVALID', 'Chưa chọn cách làm chỉ định thầu');
    const plan: Array<{ caseType: string; workflowId: string; active: boolean }> = [];
    for (const stage of flow.stages) {
      const presetCode = DIRECT_CHOICES.includes(stage.preset) ? direct : stage.preset;
      const active = await this.resolve('INVESTOR', stage.caseType, { procurementType: flow.code }).catch(() => null);
      if (active) { plan.push({ caseType: stage.caseType, workflowId: active.release.workflowId, active: true }); continue; }
      const { report } = await this.importPresets(actor, { codes: [presetCode] });
      const workflow = await this.prisma.wfWorkflow.findUniqueOrThrow({ where: { workspace_code: { workspace: 'INVESTOR', code: presetCode } } });
      const missing = Object.values((workflow.draft as unknown as WorkflowDraft).documents).find((document) => !document.templateVersionId);
      if (missing) throw invalid('TEMPLATE_MISSING', `Chưa có mẫu Word cho "${missing.title}" nên chưa bật được luồng này. Mở quy trình ${workflow.code} để tải mẫu lên`, { details: { workflowId: workflow.id, report } });
      if (!(await this.prisma.wfRelease.count({ where: { workflowId: workflow.id } }))) await this.repairTemplates(actor, workflow.id);
      plan.push({ caseType: stage.caseType, workflowId: workflow.id, active: false });
    }
    // Nội dung viết sẵn trong mẫu (năm, tỷ lệ, tên dự án cũ…) phải có người xem. Mã băm bảo đảm danh sách được nhận đúng là danh sách đã hiện.
    const fixed: Array<{ workflowId: string; workflow: string; code: string; title: string; versionId: string; paragraph?: number; message: string; ackId: string }> = [];
    for (const item of plan.filter((entry) => !entry.active)) {
      const { draft: raw } = await this.prisma.wfWorkflow.findUniqueOrThrow({ where: { id: item.workflowId } });
      const draft = raw as unknown as WorkflowDraft;
      const analyses = await this.analyses(draft);
      for (const document of Object.values(draft.documents)) for (const issue of analyses.get(document.templateVersionId!)?.issues || []) {
        if (issue.ackId && !document.acknowledged?.includes(issue.ackId)) fixed.push({ workflowId: item.workflowId, workflow: draft.title, code: document.code, title: document.title, versionId: document.templateVersionId!, paragraph: issue.paragraph, message: issue.message, ackId: issue.ackId });
      }
    }
    const seen = hashOf(fixed.map((item) => [item.versionId, item.ackId]));
    if (fixed.length && input.reviewed !== seen) throw invalid('FIXED_CONTENT_REVIEW', `Mẫu đang viết sẵn ${fixed.length} nội dung cần xem trước khi bật`, { details: { reviewed: seen, items: fixed } });
    const today = new Date().toISOString().slice(0, 10);
    const issues: Issue[] = [];
    for (const item of plan.filter((entry) => !entry.active)) {
      let workflow = await this.prisma.wfWorkflow.findUniqueOrThrow({ where: { id: item.workflowId } });
      const draft = structuredClone(workflow.draft) as unknown as WorkflowDraft;
      const open = Object.values(draft.blockers).filter((blocker) => !blocker.resolution);
      for (const blocker of open) blocker.resolution = { decision: requireText(input.decisions?.[blocker.id], 'DECISION_REQUIRED', `Cần xác nhận trước khi bật: ${blocker.question}`), owner: actor.name, decidedOn: today };
      const notes = fixed.filter((entry) => entry.workflowId === item.workflowId);
      for (const entry of notes) (draft.documents[entry.code].acknowledged ??= []).push(entry.ackId);
      if (open.length || notes.length) workflow = await this.saveDraft(actor, workflow.id, workflow.draftRevision, draft, 'DECISION_RECORDED', { reason });
      issues.push(...(await this.validateDraft(draft)).filter((issue) => issue.level === 'error').map((issue) => ({ ...issue, message: `${draft.title}: ${issue.message}` })));
    }
    if (issues.length) throw invalid('RELEASE_INVALID', `Chưa bật được luồng: còn ${issues.length} lỗi trong quy trình`, { issues });
    for (const item of plan.filter((entry) => !entry.active)) {
      const workflow = await this.prisma.wfWorkflow.findUniqueOrThrow({ where: { id: item.workflowId }, include: { releases: { orderBy: { version: 'desc' }, take: 1 } } });
      const latest = workflow.releases[0];
      const releaseId = latest?.draftRevision === workflow.draftRevision ? latest.id : (await this.publish(actor, workflow.id, { expectedRevision: workflow.draftRevision, note: reason })).id;
      await this.activate(actor, { releaseId, scopeKind: 'PROCUREMENT_TYPE', scopeKey: flow.code, reason });
    }
    for (const item of plan) await this.setFlag(actor, { workspace: 'INVESTOR', name: 'CREATE', caseType: item.caseType, enabled: true, reason });
    return this.capabilities(actor);
  }

  /** Ngừng mở hồ sơ mới theo quy trình động; hồ sơ đang làm vẫn đi tiếp tới hết. */
  async disableFlow(actor: Actor, code: string, reasonInput: string) {
    this.access.require(actor, 'workflow:publish');
    const flow = FLOWS.find((item) => item.code === code);
    if (!flow) throw notFound('Không tìm thấy luồng');
    const reason = requireText(reasonInput, 'REASON_REQUIRED', 'Cần ghi lý do tạm dừng luồng');
    for (const stage of flow.stages) if (await this.flag('CREATE', 'INVESTOR', null, stage.caseType)) await this.setFlag(actor, { workspace: 'INVESTOR', name: 'CREATE', caseType: stage.caseType, enabled: false, reason });
    return this.capabilities(actor);
  }

  /**
   * "Lưu và áp dụng": kiểm tra, phát hành rồi thay bản đang dùng ở đúng các phạm vi hiện có.
   * Hồ sơ đang làm dở giữ bản cũ tới khi được nâng cấp có chủ đích.
   */
  async applyWorkflow(actor: Actor, id: string, input: { expectedRevision: number; note: string }) {
    this.access.require(actor, 'workflow:publish');
    const workflow = await this.prisma.wfWorkflow.findUnique({ where: { id }, include: { releases: { orderBy: { version: 'desc' }, take: 1 } } });
    if (!workflow) throw notFound('Không tìm thấy quy trình');
    const note = requireText(input.note, 'NOTE_REQUIRED', 'Cần ghi nội dung thay đổi');
    const now = new Date();
    const current = await this.prisma.wfActivation.findMany({ where: { release: { workflowId: id }, effectiveFrom: { lte: now }, effectiveTo: null } });
    const flow = FLOWS.find((item) => item.stages.some((stage) => stage.caseType === workflow.caseType));
    const scopes = current.length ? current.map(({ scopeKind, scopeKey, exclusive }) => ({ scopeKind, scopeKey, exclusive }))
      : workflow.projectId ? [{ scopeKind: 'PROJECT', scopeKey: workflow.projectId, exclusive: false }]
      : flow && workflow.workspace === 'INVESTOR' ? [{ scopeKind: 'PROCUREMENT_TYPE', scopeKey: flow.code as string, exclusive: false }] : [];
    if (!scopes.length) throw invalid('SCOPE_REQUIRED', 'Quy trình này chưa áp dụng cho đâu. Chọn phạm vi ở mục Phát hành');
    const latest = workflow.releases[0];
    const release = latest && latest.draftRevision === workflow.draftRevision && workflow.draftRevision === input.expectedRevision
      ? { id: latest.id, version: latest.version } : await this.publish(actor, id, { expectedRevision: input.expectedRevision, note });
    for (const scope of scopes) {
      if (current.some((row) => row.releaseId === release.id && row.scopeKind === scope.scopeKind && row.scopeKey === scope.scopeKey)) continue;
      await this.activate(actor, { releaseId: release.id, ...scope, reason: note });
    }
    return { version: release.version, scopes: scopes.length, open: await this.flag('CREATE', workflow.workspace, workflow.projectId, workflow.caseType) };
  }

  private async shortRelease() {
    return this.resolve('INVESTOR', 'SHORT', { procurementType: ProcurementType.DUOI_100TR }).catch(() => null);
  }

  private templateCode(folder: string, file: string): string {
    const plain = `${folder}_${file.replace(/\.docx$/i, '')}`.normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/đ/gi, 'd').toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '');
    return plain.length <= 60 ? plain : `${plain.slice(0, 51)}_${hashOf(plain).slice(0, 8).toUpperCase()}`;
  }

  /** Danh bạ để người thiết kế chọn quyền, vai trò, người và dự án thay vì gõ mã. */
  async directoryList(actor: Actor) {
    this.access.require(actor, 'workflow:design', 'workflow:design-project', 'workflow:publish');
    const all = this.access.can(actor, 'workflow:design') || this.access.can(actor, 'workflow:publish');
    const [permissions, roles, users, projects] = await Promise.all([
      this.prisma.permission.findMany({ where: { isActive: true }, select: { key: true, displayName: true }, orderBy: { key: 'asc' } }),
      this.prisma.dynamicRole.findMany({ where: { isActive: true }, select: { name: true }, orderBy: { name: 'asc' } }),
      this.prisma.user.findMany({ where: { disabled: false }, select: { id: true, name: true, department: true }, orderBy: { name: 'asc' } }),
      this.prisma.project.findMany({ where: all ? {} : { members: { some: { userId: actor.id, role: 'OWNER' } } }, select: { id: true, tenDuAn: true, procurementType: true }, orderBy: { tenDuAn: 'asc' } }),
    ]);
    return { permissions, roles: roles.map((role) => role.name), users, projects };
  }

  /** Phạm vi giao diện quản trị được mở cho người dùng hiện tại. */
  async capabilities(actor: Actor) {
    const keys = ['template:manage', 'workflow:design', 'workflow:design-project', 'workflow:publish'];
    const granted = keys.filter((key) => this.access.can(actor, key));
    const shared = await this.prisma.wfFlag.count({ where: { name: 'ADMIN_UI', enabled: true } });
    const open = actor.isAdmin || shared > 0;
    // Luồng dưới 100 triệu có mục riêng nên không tính vào mục "Hồ sơ theo quy trình" chung.
    const full = FLOWS.find((flow) => flow.code === ProcurementType.THAU_THIET_BI)!;
    const inUse = async (workspace: string) => (await this.prisma.wfFlag.count({ where: { name: 'CREATE', enabled: true, workspace, caseType: { not: 'SHORT' } } })) > 0
      || (await this.prisma.wfCase.count({ where: { AND: [await this.access.caseScope(actor), { workspace, caseType: { not: 'SHORT' } }] } })) > 0;
    const [investor, contractor, ready, types] = await Promise.all([
      inUse('INVESTOR'), actor.isAdmin || actor.isContractor ? inUse('CONTRACTOR') : false,
      this.flag('CREATE', 'INVESTOR', null, 'SHORT').then(async (on) => on && Boolean(await this.shortRelease())),
      Promise.all(full.stages.map(async ({ caseType }) => ((await this.flag('CREATE', 'INVESTOR', null, caseType)) && (await this.resolve('INVESTOR', caseType, { procurementType: full.code }).catch(() => null)) ? caseType : null))),
    ]);
    return {
      admin: open && granted.length > 0, ...(actor.isAdmin ? { adminUi: Boolean(shared) } : {}), permissions: granted, create: investor || contractor, contractor,
      // Danh sách mọi hồ sơ theo quy trình là màn hình theo dõi, chỉ dành cho người được giao quyền.
      monitor: this.access.can(actor, 'dossier:monitor'), full: { open: investor, types: types.filter((item): item is string => Boolean(item)) },
      short: {
        ready, create: ready && this.access.can(actor, 'budget:create') && this.access.can(actor, 'feature:book-procurement'),
        enable: !ready && open && ['workflow:publish', 'workflow:design', 'template:manage'].every((key) => this.access.can(actor, key)),
      },
    };
  }

  async requireAdminUi(actor: Actor): Promise<void> {
    if (!(await this.capabilities(actor)).admin) throw forbidden('Khu vực cấu hình quy trình chưa được mở cho bạn', 'FEATURE_OFF');
  }
}
