import { Injectable } from '@nestjs/common';
import { Prisma, WfArtifact, WfCase, WfTask } from '@prisma/client';
import AdmZip = require('adm-zip');
import { PrismaService } from '../../prisma/prisma.service';
import { evaluate, isMissing, lookup } from '../core/conditions';
import { computePath, frozenSteps, isGate, openSegment, own, PathResult } from '../core/path';
import { effectiveData, hydrate, visible } from '../core/simulate';
import { DocumentDef, EvalContext, FieldDef, Issue, Manifest, StepDef, Workspace } from '../core/types';
import { FieldError, normalizeTable, normalizeValue, recompute, requiredErrors } from '../core/values';
import { mergeAnnex } from '../docx/annex';
import { editDocument, EditTrace, readEditable, replayEdits } from '../docx/docx-edit';
import { DOCX_MIME, readDocxPackage } from '../docx/docx-package';
import { documentText, diffLines, RenderError, renderTemplate } from '../docx/docx-template';
import { toLivePreview } from '../docx/live-preview';
import { WorkflowAccess } from './access.service';
import { Actor, badRequest, conflict, forbidden, hashOf, invalid, isUniqueError, json, lock, notFound, requireText, safeName, stale, Tx, TX } from './common';
import { editing, readEdits, WorkflowConfigService } from './config.service';
import { SourceSnapshot, WorkflowLegacyBridge } from './legacy.service';
import { Notice, WorkflowOutbox } from './outbox.service';
import { WorkflowStore } from './store.service';

type Data = Record<string, any>;
type FullCase = WfCase & { release: { id: string; version: number; manifest: any }; artifacts: WfArtifact[]; tasks: WfTask[] };
interface State { item: FullCase; manifest: Manifest; data: Data; completed: Set<string>; context: EvalContext; path: PathResult; task: WfTask | null }
interface NewArtifact { stepKey: string; code: string; kind: 'RENDERED' | 'ATTACHMENT'; title: string; fileName: string; mime: string; size: number; objectPath: string; sha256: string; templateVersionId?: string; inputHash?: string; meta?: unknown }
interface Change {
  action: string;
  stepKey?: string | null;
  reason?: string | null;
  payload?: unknown;
  status?: string;
  outcome?: string | null;
  data?: Data;
  provenanceKeys?: string[];
  completed?: Set<string>;
  releaseId?: string;
  source?: unknown;
  artifacts?: NewArtifact[];
  supersede?: string[];
  /** Thay đúng một tệp khi bước cho nộp nhiều tệp cùng loại. */
  supersedeIds?: string[];
  closeTask?: { decision: string; status?: 'DONE' | 'CANCELLED' };
  bundle?: boolean;
  nextTask?: { stepKey: string; assigneeId: string; senderId: string; afterReject?: boolean };
  notify?: Notice[];
}
/** Dấu vết sửa tay của một văn bản: từng lượt sửa để áp lại khi dựng lại từ mẫu, `replaced` khi người dùng thay cả tệp. */
interface ManualMeta { rounds?: EditTrace[][]; lost?: EditTrace[]; replaced?: boolean }
export interface Command { key: string; resource: string; body: unknown }
export interface ActionInput {
  action: string; expectedRevision: number; stepKey?: string; bundleRevisionId?: string; note?: string; recipientId?: string; changes?: Data;
}

const OPEN = new Set(['IN_PROGRESS', 'REWORK']);
const CLOSED = new Set(['COMPLETED', 'CANCELLED']);
const MIME: Record<string, string> = {
  pdf: 'application/pdf', docx: DOCX_MIME, xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png',
};
const MAX_ATTACHMENT = 50 * 1024 * 1024;

@Injectable()
export class WorkflowCasesService {
  constructor(
    private readonly prisma: PrismaService, private readonly access: WorkflowAccess, private readonly config: WorkflowConfigService,
    private readonly store: WorkflowStore, private readonly legacy: WorkflowLegacyBridge, private readonly outbox: WorkflowOutbox,
  ) {}

  // ── Đọc trạng thái ──
  private async state(id: string, client: Tx = this.prisma): Promise<State> {
    const item = await client.wfCase.findUnique({
      where: { id }, include: {
        release: { select: { id: true, version: true, manifest: true } }, artifacts: { where: { supersededAt: null }, orderBy: { createdAt: 'asc' } }, tasks: { where: { status: 'PENDING' } },
      },
    });
    if (!item) throw notFound();
    return this.derive(item as FullCase);
  }

  private derive(item: FullCase, patch: { data?: Data; completed?: Set<string>; manifest?: Manifest } = {}): State {
    const manifest = patch.manifest || (item.release.manifest as Manifest);
    const data = patch.data || (item.data as Data);
    const completed = patch.completed || new Set(item.completed as string[]);
    const scope = (item.source || {}) as Data;
    const context: EvalContext = { data, project: scope.project ?? null, source: scope.source ?? null, author: item.author as Data };
    return { item, manifest, data, completed, context, path: computePath(manifest, context, completed), task: item.tasks[0] || null };
  }

  private effective(state: State): Data {
    return effectiveData(state.manifest, state.path, state.context);
  }

  private segment(state: State): StepDef[] {
    return openSegment(state.manifest, state.path).map((item) => state.manifest.steps[item.key]);
  }

  /** Bước người này được soạn: từ sau lần duyệt trước tới bước hiện tại. */
  private async workable(actor: Actor, state: State): Promise<StepDef[]> {
    if (!OPEN.has(state.item.status)) return [];
    const steps = this.segment(state).filter((step) => !isGate(step) && step.type !== 'END');
    const allowed = await Promise.all(steps.map((step) => this.canWork(actor, step, state)));
    return steps.filter((_, index) => allowed[index]);
  }

  private async canWork(actor: Actor, step: StepDef, state: State): Promise<boolean> {
    const { item } = state;
    if (item.workspace === 'CONTRACTOR' && !actor.isContractor && !actor.isAdmin) return false;
    if (item.projectId && !actor.isAdmin && !(await this.access.projectRole(actor, item.projectId))) return false;
    return this.access.satisfies(step.assignee, actor.id, item);
  }

  private async taskHolder(actor: Actor, state: State): Promise<boolean> {
    if (!state.task || state.task.assigneeId !== actor.id) return false;
    if (state.manifest.policy.denySelfApproval && actor.id === state.item.createdBy) return false;
    return this.access.satisfies(state.manifest.steps[state.task.stepKey]?.assignee, actor.id, state.item);
  }

  private editable(state: State, steps: StepDef[]): Map<string, string> {
    const result = new Map<string, string>();
    for (const step of steps) for (const item of step.fields || []) {
      const field = own(state.manifest.fields, item.key);
      if (!field || item.readonly || !visible(step, item.key, state.context) || field.type === 'file') continue;
      const nested = field.type === 'table' && Object.values(field.columns || {}).some((column) => column.source.kind === 'INPUT');
      if (field.source.kind === 'INPUT' || nested) result.set(item.key, step.key);
    }
    return result;
  }

  private reviewFields(state: State): Set<string> {
    const step = state.task && state.manifest.steps[state.task.stepKey];
    if (!step || step.type !== 'REVIEW' || (state.task!.afterReject && state.manifest.policy.returnAfterReject)) return new Set();
    return new Set((step.editableFields || []).filter((key) => { const field = own(state.manifest.fields, key); return field && !field.material && field.source.kind === 'INPUT' && field.type !== 'file'; }));
  }

  // ── Mở hồ sơ ──
  async options(actor: Actor, projectId?: string) {
    const project = projectId ? await this.prisma.project.findUnique({ where: { id: projectId } }) : null;
    if (projectId) { await this.access.requireProject(actor, projectId); if (!project) throw notFound('Không tìm thấy dự án'); }
    const workspace = projectId ? 'INVESTOR' : 'CONTRACTOR';
    if (!projectId && !actor.isContractor && !actor.isAdmin) return [];
    const types = await this.prisma.wfActivation.findMany({ where: { workspace }, distinct: ['caseType'], select: { caseType: true } });
    const output: any[] = [];
    for (const { caseType } of types) {
      if (!(await this.config.flag('CREATE', workspace, projectId, caseType))) continue;
      try { this.access.requireCreate(actor, workspace, caseType, project?.procurementType); } catch { continue; }
      try {
        const { release } = await this.config.resolve(workspace, caseType, { projectId, procurementType: project?.procurementType });
        const manifest = release.manifest as unknown as Manifest;
        const sources = projectId && manifest.source.kind === 'CASE' ? await this.access.readableSources(actor, await this.legacy.list(manifest.source.from || [], projectId)) : [];
        const taken = await this.prisma.wfCase.findMany({ where: { sourceId: { in: sources.map((source) => source.id) }, openKey: { not: null } }, select: { id: true, sourceId: true, sourceRow: true, cycle: true, release: { select: { manifest: true } } } });
        output.push({
          caseType, title: manifest.title, description: manifest.description, sourceKind: manifest.source.kind, releaseVersion: release.version, cycles: manifest.uniqueness === 'PER_CYCLE',
          sources: sources.flatMap((source) => {
            const rows = manifest.source.perRow ? source[manifest.source.perRow] || [] : [null];
            return rows.map((row: any) => ({ source: { ...source, row }, row })).filter(({ source: candidate }: any) => !manifest.source.when || evaluate(manifest.source.when, { data: {}, source: { ...candidate, cycle: 1 } }) === true)
              .map(({ row }: any) => {
                const used = taken.filter((item) => item.sourceId === source.id && (item.sourceRow || null) === (row?.id || null) && (item.release.manifest as any).exclusiveGroup === manifest.exclusiveGroup);
                return { sourceType: source.type, sourceId: source.id, sourceRow: row?.id || null, title: row ? `${source.title} · ${row.ten}` : source.title, existingCaseId: manifest.uniqueness === 'PER_SOURCE' ? used[0]?.id || null : null, nextCycle: used.length + 1 };
              });
          }),
        });
      } catch (error: any) {
        output.push({ caseType, title: caseType, unavailable: error?.getResponse?.()?.message || 'Không xác định được cấu hình', sources: [] });
      }
    }
    return output;
  }

  async create(actor: Actor, key: string, input: { workspace: string; caseType: string; projectId?: string; sourceType?: string; sourceId?: string; sourceRow?: string; cycle?: number; adjustsId?: string; parentId?: string; title?: string; reason?: string }) {
    const command: Command = { key, resource: 'case:create', body: input };
    const replay = await this.replay(actor, command);
    if (replay) return replay;
    const original = input.adjustsId ? await this.state(input.adjustsId) : null;
    if (original) {
      await this.access.requireRead(actor, original.item);
      if (original.item.status !== 'COMPLETED' || original.item.outcome !== 'SUCCESS') throw conflict('ADJUST_NOT_ALLOWED', 'Chỉ điều chỉnh hồ sơ đã được phê duyệt');
    }
    const workspace = original?.item.workspace || input.workspace;
    const caseType = original?.item.caseType || input.caseType;
    const projectId = original ? original.item.projectId : input.projectId || null;
    if (!['INVESTOR', 'CONTRACTOR'].includes(workspace) || typeof caseType !== 'string') throw badRequest('CASE_INVALID', 'Chưa chọn loại hồ sơ');
    if ((workspace === 'INVESTOR') !== Boolean(projectId)) throw badRequest('PROJECT_REQUIRED', workspace === 'INVESTOR' ? 'Chưa chọn dự án' : 'Hồ sơ nhà thầu không gắn với dự án của chủ đầu tư');
    const project = projectId ? await this.prisma.project.findUnique({ where: { id: projectId } }) : null;
    if (projectId) { await this.access.requireProject(actor, projectId); if (!project) throw notFound('Không tìm thấy dự án'); if (project.status !== 'IN_PROGRESS') throw conflict('PROJECT_CLOSED', 'Dự án đã kết thúc'); }
    this.access.requireCreate(actor, workspace, caseType, project?.procurementType);
    if (!(await this.config.flag('CREATE', workspace, projectId, caseType))) throw conflict('FEATURE_OFF', 'Quy trình động chưa mở cho loại hồ sơ này. Tiếp tục dùng phân hệ hiện hành');
    const sourceType = original ? original.item.sourceType : input.sourceType || null;
    const sourceId = original ? original.item.sourceId : input.sourceId || null;
    const sourceRow = original ? original.item.sourceRow : input.sourceRow || null;
    const cycle = original ? original.item.cycle : input.cycle ?? 1;
    if (!Number.isInteger(cycle) || cycle < 1 || cycle > 999) throw badRequest('CYCLE_INVALID', 'Số đợt không hợp lệ');
    const { release } = await this.config.resolve(workspace, caseType, { projectId, procurementType: project?.procurementType, packageKey: sourceId && sourceRow ? `${sourceId}:${sourceRow}` : null });
    const manifest = release.manifest as unknown as Manifest;

    let source: SourceSnapshot | null = null;
    if (original) source = ((original.item.source as Data)?.source as SourceSnapshot) || null;
    else if (input.parentId) source = await this.childSource(actor, input.parentId, caseType, projectId, sourceRow);
    else if (manifest.source.kind === 'CASE') {
      if (!sourceType || !sourceId) throw invalid('SOURCE_REQUIRED', 'Chưa chọn hồ sơ nguồn đã duyệt');
      source = await this.legacy.load(manifest.source.from || [], sourceType, sourceId, projectId);
      if (!(await this.access.readableSources(actor, [source])).length) throw invalid('SOURCE_NOT_FOUND', 'Không tìm thấy hồ sơ nguồn trong dự án đã chọn');
      if (manifest.source.perRow) {
        const row = (source[manifest.source.perRow] || []).find((item: any) => item.id === sourceRow);
        if (!row) throw invalid('SOURCE_ROW_REQUIRED', 'Chưa chọn đúng gói trong quyết định nguồn');
        source.row = row;
      }
      source.cycle = cycle;
      if (manifest.source.when && evaluate(manifest.source.when, { data: {}, source }) !== true) throw invalid('SOURCE_CONDITION', 'Nguồn đã chọn không đúng điều kiện của quy trình này, ví dụ sai hình thức, sai loại gói hoặc hợp đồng chưa ký');
    }
    const openKey = original ? `adjust:${original.item.id}`
      : input.parentId ? `child:${input.parentId}:${caseType}:${sourceRow}`
      : manifest.uniqueness === 'NONE' || !sourceId ? null : [manifest.exclusiveGroup, sourceType, sourceId, sourceRow || '-', manifest.uniqueness === 'PER_CYCLE' ? cycle : '-'].join(':');
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: actor.id }, select: { name: true, email: true, department: true, position: true } });
    const scope = { project: project ? { id: project.id, tenDuAn: project.tenDuAn, procurementType: project.procurementType } : null, source };
    const seed = original ? this.carry(original.manifest.fields, manifest.fields, original.data).data : {};
    const data = hydrate(manifest.fields, { data: seed, ...scope, author: user });
    const reason = input.reason?.trim().slice(0, 2_000) || null;
    const title = (input.title?.trim() || [manifest.title, source?.row?.ten || source?.title, manifest.uniqueness === 'PER_CYCLE' ? `đợt ${cycle}` : null].filter(Boolean).join(' · ')).slice(0, 300);

    try {
      const result = await this.prisma.$transaction(async (tx) => {
        const commandId = await this.claim(tx, actor, command);
        await lock(tx, `wf-case:${openKey || key}`);
        if (openKey) {
          const existing = await tx.wfCase.findUnique({ where: { openKey }, select: { id: true } });
          if (existing) throw conflict('CASE_EXISTS', original ? 'Hồ sơ này đang có một bản điều chỉnh chưa xong' : 'Nguồn này đã có hồ sơ đang xử lý hoặc đã duyệt', { details: { caseId: existing.id } });
        }
        if (caseType === 'ESTIMATE' && project?.procurementType === 'THAU_SACH' && !original) await this.legacy.requireBookSource(tx, project.id);
        if (source && !original) await this.legacy.assertNoLegacy(tx, caseType, source, sourceRow);
        const previous = sourceId ? await tx.wfCase.count({ where: { sourceId, sourceRow, cycle, workspace, caseType: { startsWith: caseType.split('_')[0] }, adjustsId: null } }) : 0;
        if ((previous > 0 || original) && !reason) throw invalid('REASON_REQUIRED', original ? 'Cần ghi lý do điều chỉnh hồ sơ đã duyệt' : 'Nguồn này đã có lần thực hiện trước. Cần ghi lý do hoặc quyết định cho phép làm lại');
        const id = (await tx.wfCase.create({
          data: {
            workspace, caseType, releaseId: release.id, projectId, parentId: source?.kind === 'CASE' ? source.id : null, adjustsId: original?.item.id, title, sourceType: sourceType || source?.type, sourceId: sourceId || source?.id, sourceRow, cycle, attempt: previous + 1, openKey,
            source: json(scope), author: json(user), data: json(data), provenance: json(this.initialProvenance(manifest, actor)), currentStep: manifest.entry, createdBy: actor.id,
          },
        })).id;
        await tx.wfCaseRevision.create({ data: { caseId: id, revision: 1, data: json(data), provenance: {}, releaseId: release.id, reason: reason || 'Mở hồ sơ', createdBy: actor.id } });
        await tx.wfEvent.create({ data: { caseId: id, action: original ? 'ADJUST' : 'CREATE', toStatus: 'IN_PROGRESS', actorId: actor.id, actorName: actor.name, reason, payload: json({ releaseId: release.id, releaseVersion: release.version, sourceType, sourceId, sourceRow, cycle, attempt: previous + 1, adjustsId: original?.item.id }), correlationId: actor.correlationId } });
        const response = { id, revision: 1, state: 'IN_PROGRESS', releaseId: release.id, releaseVersion: release.version };
        await tx.wfCommand.update({ where: { id: commandId }, data: { response: json(response) } });
        return response;
      }, TX);
      return result;
    } catch (error) {
      if (!isUniqueError(error)) throw error;
      const repeated = await this.replay(actor, command);
      if (repeated) return repeated;
      throw conflict('CASE_EXISTS', 'Nguồn này vừa được mở hồ sơ ở nơi khác');
    }
  }

  /** Hồ sơ con mở theo từng dòng khi hồ sơ cha đang ở bước tổ chức các hồ sơ con. */
  private async childSource(actor: Actor, parentId: string, caseType: string, projectId: string | null, rowId: string | null): Promise<SourceSnapshot> {
    const parent = await this.state(parentId);
    await this.access.requireRead(actor, parent.item);
    const step = parent.path.active ? parent.manifest.steps[parent.path.active] : null;
    if (step?.type !== 'CHILDREN' || !step.children?.caseTypes.includes(caseType) || parent.item.projectId !== projectId) throw invalid('PARENT_NOT_READY', 'Hồ sơ cha chưa tới bước mở hồ sơ con loại này');
    const row = (parent.data[step.children.collection] || []).find((item: any) => item.id === rowId);
    if (!row) throw invalid('SOURCE_ROW_REQUIRED', 'Chưa chọn đúng dòng trong hồ sơ cha');
    return { ...this.legacy.fromCase({ ...parent.item, release: parent.item.release }), row };
  }

  private initialProvenance(manifest: Manifest, actor: Actor): Data {
    const at = new Date().toISOString();
    return Object.fromEntries(Object.values(manifest.fields).filter((field) => !['INPUT', 'COMPUTED'].includes(field.source.kind)).map((field) => [field.key, { kind: field.source.kind, path: (field.source as any).path, at, by: actor.id }]));
  }

  // ── Chống lặp ──
  private async replay(actor: Actor, command: Command): Promise<any | null> {
    if (!/^[\w.:-]{8,200}$/.test(command.key || '')) throw badRequest('IDEMPOTENCY_KEY_REQUIRED', 'Thiếu khóa chống lặp hợp lệ');
    const saved = await this.prisma.wfCommand.findUnique({ where: { actorId_resource_key: { actorId: actor.id, resource: command.resource, key: command.key } } });
    if (!saved) return null;
    if (saved.requestHash !== hashOf(command.body)) throw conflict('IDEMPOTENCY_KEY_REUSED', 'Khóa chống lặp đã dùng cho một yêu cầu khác');
    const response = saved.response as Data;
    if (response?.id) {
      const item = await this.prisma.wfCase.findUnique({ where: { id: response.id } });
      if (item) await this.access.requireRead(actor, item);
    }
    return { ...response, replayed: true };
  }

  private async claim(tx: Tx, actor: Actor, command: Command): Promise<string> {
    return (await tx.wfCommand.create({ data: { actorId: actor.id, resource: command.resource, key: command.key, requestHash: hashOf(command.body) } })).id;
  }

  // ── Ghi thay đổi trong một giao dịch ──
  private async commit(actor: Actor, state: State, change: Change, command?: Command): Promise<any> {
    const { item } = state;
    const created = change.artifacts || [];
    try {
      const result = await this.prisma.$transaction(async (tx) => {
        const commandId = command ? await this.claim(tx, actor, command) : null;
        const [locked] = await tx.$queryRaw<Array<{ lock_version: number }>>`SELECT lock_version FROM wf_cases WHERE id = ${item.id} FOR UPDATE`;
        if (locked?.lock_version !== item.lockVersion) throw stale();
        const now = new Date();
        let dataRevision = item.dataRevision + (change.data ? 1 : 0);
        const lockVersion = item.lockVersion + 1;
        const replaced = [...(change.supersede || []), ...created.filter((entry) => entry.kind === 'RENDERED').map((entry) => entry.code)];
        if (replaced.length) await tx.wfArtifact.updateMany({ where: { caseId: item.id, code: { in: replaced }, supersededAt: null }, data: { supersededAt: now } });
        if (change.supersedeIds?.length) await tx.wfArtifact.updateMany({ where: { caseId: item.id, id: { in: change.supersedeIds }, supersededAt: null }, data: { supersededAt: now } });
        const saved: WfArtifact[] = [];
        for (const entry of created) {
          const last = await tx.wfArtifact.aggregate({ where: { caseId: item.id, code: entry.code }, _max: { revision: true } });
          saved.push(await tx.wfArtifact.create({ data: { ...entry, meta: entry.meta === undefined ? undefined : json(entry.meta), caseId: item.id, revision: (last._max.revision || 0) + 1, dataRevision, createdBy: actor.id } }));
        }
        let data = change.data || state.data;
        // Trường tệp trỏ tới đúng bản vừa lưu, không trỏ theo tên tệp.
        if (saved.some((entry) => own(state.manifest.fields, entry.code)?.type === 'file')) {
          data = { ...data };
          for (const entry of saved) if (own(state.manifest.fields, entry.code)?.type === 'file') data[entry.code] = { artifactId: entry.id, originalName: entry.fileName, sha256: entry.sha256, size: entry.size };
        }
        let completed = change.completed || state.completed;
        let status = change.status || item.status;
        let outcome = change.outcome === undefined ? item.outcome : change.outcome;
        const manifest = change.releaseId ? ((await tx.wfRelease.findUniqueOrThrow({ where: { id: change.releaseId } })).manifest as unknown as Manifest) : state.manifest;
        const next = this.derive({ ...item, source: (change.source ?? item.source) as any }, { data, completed, manifest });
        if (next.path.end && !CLOSED.has(status)) {
          status = 'COMPLETED';
          outcome = next.path.end.outcome || 'SUCCESS';
          const final = this.effective(next);
          if (!change.data && hashOf(final) !== hashOf(data)) dataRevision += 1;
          data = final;
        }
        const finished = CLOSED.has(status);
        const provenance = { ...(item.provenance as Data) };
        for (const key of change.provenanceKeys || []) provenance[key] = { kind: 'INPUT', by: actor.id, byName: actor.name, at: now.toISOString(), stepKey: change.stepKey };
        if (dataRevision !== item.dataRevision) await tx.wfCaseRevision.create({ data: { caseId: item.id, revision: dataRevision, stepKey: change.stepKey, data: json(data), provenance: json(provenance), releaseId: change.releaseId || item.releaseId, reason: change.reason || change.action, createdBy: actor.id } });
        if (change.closeTask) {
          const closed = await tx.wfTask.updateMany({ where: { id: state.task!.id, status: 'PENDING' }, data: { status: change.closeTask.status || 'DONE', decision: change.closeTask.decision, comment: change.reason, decidedBy: actor.id, decidedAt: now } });
          if (closed.count !== 1) throw stale();
        }
        let bundleId = state.task?.bundleId ?? null;
        if (change.bundle) {
          const last = await tx.wfBundle.aggregate({ where: { caseId: item.id }, _max: { revision: true } });
          const items = await this.bundleItems(tx, next, change.nextTask!.stepKey);
          const source = (next.context.source as SourceSnapshot | null) || null;
          const content = { items, source: source ? { type: source.type, id: source.id, title: source.title } : null };
          bundleId = (await tx.wfBundle.create({ data: { caseId: item.id, revision: (last._max.revision || 0) + 1, dataRevision, items: json(content), hash: hashOf({ ...content, dataRevision }), submittedBy: actor.id } })).id;
        }
        const notices = [...(change.notify || [])];
        if (change.nextTask) {
          const step = manifest.steps[change.nextTask.stepKey];
          await tx.wfTask.create({ data: { caseId: item.id, bundleId: bundleId!, stepKey: step.key, kind: step.type, permission: step.assignee && 'value' in step.assignee ? step.assignee.value : null, assigneeId: change.nextTask.assigneeId, senderId: change.nextTask.senderId, afterReject: Boolean(change.nextTask.afterReject) } });
          notices.push({ userId: change.nextTask.assigneeId, type: 'APPROVAL_SUBMITTED', title: step.type === 'REVIEW' ? 'Hồ sơ chờ thẩm định' : 'Hồ sơ chờ phê duyệt cuối', message: item.title, link: `/dashboard/ho-so-quy-trinh/${item.id}` });
        }
        await tx.wfCase.update({
          where: { id: item.id }, data: {
            // Hồ sơ dưới 100 triệu mang tên gói thầu để phân biệt các gói trong cùng dự án.
            ...(item.caseType === 'SHORT' && change.data && String(data.tenGoi || '').trim() ? { title: String(data.tenGoi).trim().slice(0, 300) } : {}),
            data: json(data), provenance: json(provenance), completed: json([...completed]), status, outcome, currentStep: finished ? null : next.path.active, lockVersion, dataRevision, ...(change.releaseId ? { releaseId: change.releaseId } : {}), ...(change.source ? { source: json(change.source) } : {}),
            ...(finished ? { finishedAt: now, ...(status === 'CANCELLED' || outcome === 'FAILED' || item.adjustsId ? { openKey: null } : {}) } : {}),
          },
        });
        await tx.wfEvent.create({
          data: {
            caseId: item.id, action: change.action, stepKey: change.stepKey, fromStatus: item.status, toStatus: status, actorId: actor.id, actorName: actor.name, reason: change.reason, correlationId: actor.correlationId,
            payload: json({ revision: lockVersion, dataRevision, bundleId, recipientId: change.nextTask?.assigneeId, artifacts: saved.map((entry) => ({ id: entry.id, code: entry.code, revision: entry.revision, sha256: entry.sha256 })), skipped: next.path.trail.filter((entry) => entry.status === 'SKIPPED').map((entry) => ({ key: entry.key, reason: entry.reason })), ...(change.payload as object) }),
          },
        });
        if (status === 'COMPLETED' && outcome === 'SUCCESS') {
          const artifacts = await tx.wfArtifact.findMany({ where: { caseId: item.id, supersededAt: null } });
          for (const handler of manifest.onCompleted || []) await this.legacy.publish(tx, handler, { item: { ...item, data: json(data) as any }, manifest, artifacts, approverId: actor.id, finishedAt: now });
        }
        for (const [index, notice] of notices.entries()) if (notice.userId !== actor.id) await this.outbox.add(tx, `case:${item.id}:${lockVersion}:${index}:${notice.userId}`, notice);
        const response = { id: item.id, revision: lockVersion, dataRevision, state: status, outcome, currentStep: finished ? null : next.path.active, bundleRevisionId: bundleId, artifacts: saved.map((entry) => ({ id: entry.id, code: entry.code })) };
        if (commandId) await tx.wfCommand.update({ where: { id: commandId }, data: { response: json(response) } });
        return response;
      }, TX);
      if (process.env.NODE_ENV !== 'test') this.outbox.kick();
      return result;
    } catch (error) {
      await this.store.discard(created.map((entry) => entry.objectPath));
      if (command && isUniqueError(error)) { const repeated = await this.replay(actor, command); if (repeated) return repeated; }
      throw error;
    }
  }

  private async bundleItems(client: Tx, state: State, gateKey: string) {
    const steps = this.segment(state).map((step) => step.key);
    const only = state.manifest.steps[gateKey]?.bundle;
    const artifacts = await client.wfArtifact.findMany({ where: { caseId: state.item.id, supersededAt: null, stepKey: { in: steps } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    const order = (key: string) => steps.indexOf(key);
    return artifacts.filter((entry) => !only?.length || only.includes(entry.code)).sort((left, right) => order(left.stepKey) - order(right.stepKey))
      .map((entry) => ({ artifactId: entry.id, code: entry.code, title: entry.title, kind: entry.kind, revision: entry.revision, sha256: entry.sha256, fileName: entry.fileName }));
  }

  // ── Nhập liệu ──
  private apply(state: State, changes: Data, allowed: (key: string) => boolean): { data: Data; keys: string[] } {
    if (!changes || typeof changes !== 'object' || Array.isArray(changes)) throw badRequest('DATA_INVALID', 'Dữ liệu gửi lên không hợp lệ');
    const next: Data = { ...state.data };
    const errors: FieldError[] = [];
    const keys = Object.keys(changes);
    for (const key of keys) {
      const field = own(state.manifest.fields, key);
      if (!field || !allowed(key)) throw forbidden(`Bạn không được sửa trường "${field?.label || key}" ở bước này`, 'FIELD_NOT_EDITABLE');
      if (field.type === 'table') {
        const result = normalizeTable({ ...field, rowsLocked: field.rowsLocked || field.source.kind !== 'INPUT' }, changes[key], state.data[key] || []);
        next[key] = result.value;
        errors.push(...result.errors);
      } else {
        const result = normalizeValue(field, changes[key]);
        next[key] = result.value;
        if (result.error) errors.push({ fieldKey: key, message: `${field.label}: ${result.error}` });
      }
    }
    if (errors.length) throw invalid('FIELD_INVALID', errors[0].message, { fieldKey: errors[0].fieldKey, issues: errors });
    return { data: recompute(state.manifest.fields, next, { project: state.context.project, source: state.context.source, author: state.context.author }), keys };
  }

  async saveData(actor: Actor, id: string, input: { expectedRevision: number; changes: Data }) {
    const state = await this.open(actor, id, input.expectedRevision);
    const editable = this.editable(state, await this.workable(actor, state));
    const { data, keys } = this.apply(state, input.changes, (key) => editable.has(key));
    const changed = keys.filter((key) => hashOf(state.data[key]) !== hashOf(data[key]));
    if (!changed.length) return { id, revision: state.item.lockVersion, dataRevision: state.item.dataRevision, state: state.item.status, unchanged: true, staleDocuments: this.staleDocuments(state).map((entry) => entry.code) };
    const next = this.derive(state.item, { data });
    const result = await this.commit(actor, state, { action: 'SAVE_DATA', stepKey: editable.get(changed[0]), data, provenanceKeys: changed, payload: { fields: changed } });
    return { ...result, staleDocuments: this.staleDocuments(next).map((entry) => entry.code) };
  }

  private async open(actor: Actor, id: string, expectedRevision: number): Promise<State> {
    const state = await this.state(id);
    await this.access.requireRead(actor, state.item);
    if (!Number.isInteger(expectedRevision)) throw badRequest('REVISION_REQUIRED', 'Thiếu phiên bản hồ sơ đang xem');
    if (state.item.lockVersion !== expectedRevision) throw stale();
    return state;
  }

  // ── Tệp ──
  async upload(actor: Actor, id: string, input: { expectedRevision: number; code: string }, file: { buffer: Buffer; originalname: string }) {
    const state = await this.open(actor, id, input.expectedRevision);
    const target = await this.fileTarget(actor, state, input.code);
    const extension = (file.originalname.split('.').pop() || '').toLowerCase();
    if (!target.accept.includes(extension === 'jpeg' ? 'jpg' : extension)) throw invalid('FILE_TYPE', `"${target.label}" chỉ nhận: ${target.accept.join(', ')}`);
    if (!file.buffer.length || file.buffer.length > MAX_ATTACHMENT) throw invalid('FILE_SIZE', 'Tệp rỗng hoặc vượt quá 50 MB');
    if (!this.signatureMatches(extension, file.buffer)) throw invalid('FILE_CONTENT', 'Nội dung tệp không đúng định dạng của phần mở rộng');
    if (target.document) {
      // Người lập thay văn bản hệ thống tạo bằng tệp đã chỉnh trong Word. Nội dung không còn đi theo biểu mẫu nên phải ghi rõ.
      editing(() => readDocxPackage(file.buffer));
      const stored = await this.store.put(`cases/${id}/${input.code}`, 'docx', file.buffer, DOCX_MIME);
      const previous = state.item.artifacts.find((entry) => entry.code === input.code);
      return this.commit(actor, state, {
        action: 'REPLACE_FILE', stepKey: target.step.key, payload: { code: input.code, title: target.document.title, fileName: safeName(file.originalname), previous: previous?.sha256 || null },
        artifacts: [{ stepKey: target.step.key, code: input.code, kind: 'RENDERED', title: target.document.title, fileName: safeName(file.originalname), mime: DOCX_MIME, ...stored, ...(target.document.templateVersionId ? { templateVersionId: target.document.templateVersionId } : {}), inputHash: this.inputHash(state, target.document, this.effective(state)), meta: { replaced: true } satisfies ManualMeta }],
      });
    }
    const stored = await this.store.put(`cases/${id}/${input.code}`, extension, file.buffer, MIME[extension]);
    const isField = own(state.manifest.fields, input.code)?.type === 'file';
    return this.commit(actor, state, {
      action: 'ATTACH', stepKey: target.step.key, ...(target.multiple ? {} : { supersede: [input.code] }), ...(isField ? { data: state.data, provenanceKeys: [input.code] } : {}),
      artifacts: [{ stepKey: target.step.key, code: input.code, kind: 'ATTACHMENT', title: target.label, fileName: safeName(file.originalname), mime: MIME[extension], ...stored }],
    });
  }

  /** Đọc nội dung một tệp Word của hồ sơ theo từng đoạn để xem và sửa trên màn hình. */
  async fileContent(actor: Actor, id: string, artifactId: string) {
    const state = await this.state(id);
    await this.access.requireRead(actor, state.item);
    const artifact = state.item.artifacts.find((entry) => entry.id === artifactId);
    if (!artifact) throw notFound('Không tìm thấy tệp hiện hành. Có thể tệp đã được thay bằng bản mới');
    if (artifact.mime !== DOCX_MIME) throw invalid('NOT_DOCX', 'Chỉ xem và sửa trực tiếp được tệp .docx');
    const buffer = await this.store.get(artifact.objectPath, artifact.sha256);
    const target = await this.fileTarget(actor, state, artifact.code).catch(() => null);
    const stale = target?.document ? this.staleDocuments(state).some((document) => document.code === artifact.code) : false;
    return { artifact: this.publicArtifact(artifact), revision: state.item.lockVersion, editable: Boolean(target) && !stale, stale, ...editing(() => readEditable(buffer, { own: artifact.kind === 'RENDERED' })) };
  }

  /** Sửa tay: tạo phiên bản tệp mới, bản trước vẫn còn trong lịch sử. */
  async editFile(actor: Actor, id: string, input: { expectedRevision: number; artifactId: string; edits: unknown; note?: string }) {
    const state = await this.open(actor, id, input.expectedRevision);
    const artifact = state.item.artifacts.find((entry) => entry.id === input.artifactId);
    if (!artifact) throw notFound('Không tìm thấy tệp hiện hành. Có thể tệp đã được thay bằng bản mới');
    if (artifact.mime !== DOCX_MIME) throw invalid('NOT_DOCX', 'Chỉ sửa trực tiếp được tệp .docx');
    const target = await this.fileTarget(actor, state, artifact.code);
    if (target.document && this.staleDocuments(state).some((document) => document.code === artifact.code)) throw conflict('DOCUMENT_STALE', 'Dữ liệu biểu mẫu đã đổi sau lần tạo văn bản này. Tạo lại văn bản trước rồi mới sửa tay');
    const source = await this.store.get(artifact.objectPath, artifact.sha256);
    const { buffer, trace } = editing(() => editDocument(source, readEdits(input.edits), artifact.kind === 'RENDERED'));
    if (!trace.length) throw badRequest('EDITS_EMPTY', 'Nội dung không khác bản đang mở');
    const old = (artifact.meta || {}) as ManualMeta;
    const stored = await this.store.put(`cases/${id}/${artifact.code}`, 'docx', buffer, DOCX_MIME);
    const isField = own(state.manifest.fields, artifact.code)?.type === 'file';
    return this.commit(actor, state, {
      action: 'EDIT_FILE', stepKey: artifact.stepKey, reason: typeof input.note === 'string' ? input.note.trim().slice(0, 2_000) || null : null, supersedeIds: [artifact.id],
      ...(isField ? { data: state.data, provenanceKeys: [artifact.code] } : {}),
      payload: { code: artifact.code, title: artifact.title, edits: trace.slice(0, 100).map(({ before, after }) => ({ before: before?.slice(0, 500) ?? null, after: after?.slice(0, 500) ?? null })), total: trace.length },
      artifacts: [{
        stepKey: artifact.stepKey, code: artifact.code, kind: artifact.kind as NewArtifact['kind'], title: artifact.title, fileName: artifact.fileName, mime: DOCX_MIME, ...stored,
        ...(artifact.templateVersionId ? { templateVersionId: artifact.templateVersionId } : {}), ...(artifact.inputHash ? { inputHash: artifact.inputHash } : {}), meta: { ...(old.replaced ? { replaced: true } : {}), rounds: [...(old.rounds || []), trace] } satisfies ManualMeta,
      }],
    });
  }

  private publicArtifact({ objectPath, inputHash, meta, ...artifact }: WfArtifact) {
    const manual = (meta || {}) as ManualMeta;
    return { ...artifact, manualEdits: (manual.rounds || []).reduce((sum, round) => sum + round.length, 0), replaced: Boolean(manual.replaced), lostEdits: (manual.lost || []).map(({ before, after }) => ({ before, after })) };
  }

  async removeAttachment(actor: Actor, id: string, input: { expectedRevision: number; artifactId: string; reason?: string }) {
    const state = await this.open(actor, id, input.expectedRevision);
    const artifact = state.item.artifacts.find((entry) => entry.id === input.artifactId && entry.kind === 'ATTACHMENT');
    if (!artifact) throw notFound('Không tìm thấy tệp hiện hành');
    const target = await this.fileTarget(actor, state, artifact.code);
    if (target.multiple) {
      await this.prisma.$transaction(async (tx) => {
        const [locked] = await tx.$queryRaw<Array<{ lock_version: number }>>`SELECT lock_version FROM wf_cases WHERE id = ${id} FOR UPDATE`;
        if (locked?.lock_version !== state.item.lockVersion) throw stale();
        await tx.wfArtifact.update({ where: { id: artifact.id }, data: { supersededAt: new Date() } });
        await tx.wfCase.update({ where: { id }, data: { lockVersion: { increment: 1 } } });
        await tx.wfEvent.create({ data: { caseId: id, action: 'DETACH', stepKey: artifact.stepKey, fromStatus: state.item.status, toStatus: state.item.status, actorId: actor.id, actorName: actor.name, reason: input.reason?.slice(0, 2_000), payload: json({ artifactId: artifact.id, sha256: artifact.sha256 }) } });
      }, TX);
      return { id, revision: state.item.lockVersion + 1, state: state.item.status };
    }
    const isField = own(state.manifest.fields, artifact.code)?.type === 'file';
    return this.commit(actor, state, { action: 'DETACH', stepKey: artifact.stepKey, reason: input.reason, supersede: [artifact.code], ...(isField ? { data: { ...state.data, [artifact.code]: null }, provenanceKeys: [artifact.code] } : {}) });
  }

  private async fileTarget(actor: Actor, state: State, code: string): Promise<{ step: StepDef; label: string; accept: string[]; multiple: boolean; document?: DocumentDef }> {
    if (!OPEN.has(state.item.status)) throw conflict('CASE_LOCKED', 'Hồ sơ đang chờ duyệt hoặc đã kết thúc nên không nhận thêm tệp');
    const steps = await this.workable(actor, state);
    const field = own(state.manifest.fields, code);
    if (field?.type === 'file') {
      const step = steps.find((item) => item.fields?.some((entry) => entry.key === code && !entry.readonly));
      if (!step) throw forbidden('Chưa tới bước nộp tệp này hoặc bạn không phải người phụ trách');
      return { step, label: field.label, accept: field.options?.length ? field.options.map((option) => option.code) : ['docx'], multiple: false };
    }
    const document = own(state.manifest.documents, code);
    if (document) {
      const step = steps.find((item) => item.documents?.includes(code));
      if (!step) throw forbidden('Chưa tới bước lập văn bản này, hoặc văn bản đã được duyệt');
      return { step, label: document.title, accept: ['docx'], multiple: false, document };
    }
    const frozen = frozenSteps(state.manifest, state.path);
    for (const step of Object.values(state.manifest.steps)) {
      const attachment = step.attachments?.find((entry) => entry.code === code);
      if (!attachment) continue;
      const early = attachment.earlyAccess && !frozen.has(step.key) && (await this.canWork(actor, step, state));
      if (!early && !steps.some((item) => item.key === step.key)) throw forbidden('Chưa tới bước nộp tệp này hoặc bạn không phải người phụ trách');
      return { step, label: attachment.label, accept: attachment.accept, multiple: Boolean(attachment.multiple) };
    }
    throw notFound('Quy trình không có thành phần này');
  }

  private signatureMatches(extension: string, buffer: Buffer): boolean {
    if (extension === 'pdf') return buffer.subarray(0, 1_024).includes('%PDF-');
    if (extension === 'png') return buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    if (extension === 'jpg' || extension === 'jpeg') return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    try {
      const names = new AdmZip(buffer).getEntries().map((entry) => entry.entryName);
      return names.includes(extension === 'docx' ? 'word/document.xml' : 'xl/workbook.xml') && !names.some((name) => /vbaProject\.bin$/i.test(name));
    } catch { return false; }
  }

  // ── Kết xuất ──
  /** Băm của mẫu, ánh xạ và đúng các giá trị được in. Khác băm nghĩa là tài liệu cần dựng lại. */
  private inputHash(state: State, document: DocumentDef, data: Data): string {
    const context = { ...state.context, data };
    const paths = new Set<string>();
    for (const binding of [...Object.values(document.bindings.byName), ...Object.values(document.bindings.byOccurrence || {})]) if (!binding.field.startsWith('row.')) paths.add(binding.field);
    Object.values(document.repeats || {}).forEach((region) => paths.add(region.collection));
    return hashOf({
      template: state.manifest.templates[document.code]?.sha256, renderer: state.manifest.rendererVersion, bindings: document.bindings, repeats: document.repeats,
      values: Object.fromEntries([...paths].sort().map((path) => [path, lookup(context, path) ?? null])),
    });
  }

  private documentsOf(state: State): Array<{ step: StepDef; document: DocumentDef }> {
    return this.segment(state).filter((step) => state.path.trail.some((entry) => entry.key === step.key && entry.status === 'DONE'))
      .flatMap((step) => (step.documents || []).map((code) => ({ step, document: state.manifest.documents[code] })));
  }

  private staleDocuments(state: State, extra?: StepDef): DocumentDef[] {
    const data = this.effective(state);
    const wanted = [...this.documentsOf(state), ...(extra?.documents || []).map((code) => ({ step: extra!, document: state.manifest.documents[code] }))];
    return [...new Set(wanted.map((entry) => entry.document))].filter((document) => state.item.artifacts.find((entry) => entry.code === document.code)?.inputHash !== this.inputHash(state, document, data));
  }

  private async renderOne(state: State, document: DocumentDef, data: Data): Promise<Buffer> {
    const template = state.manifest.templates[document.code];
    if (!template) throw invalid('TEMPLATE_MISSING', `Bản phát hành không có mẫu cho "${document.title}"`);
    try {
      const source = await this.store.template(template.objectPath, template.sha256);
      const result = renderTemplate({ template: source, expectedSha256: template.sha256, document, fields: state.manifest.fields, context: { ...state.context, data } });
      let { buffer } = result;
      for (const key of result.annexFields) {
        const annex = await this.prisma.wfArtifact.findFirst({ where: { id: data[key]?.artifactId, caseId: state.item.id } });
        const origin = annex || (await this.sourceAnnex(state, data[key]?.artifactId));
        if (!origin) throw invalid('ANNEX_MISSING', `Chưa có tệp "${state.manifest.fields[key].label}"`, { fieldKey: key });
        try { buffer = await mergeAnnex(buffer, await this.store.get(origin.objectPath, origin.sha256)); } catch (error: any) {
          if (error?.getResponse) throw error;
          throw invalid('ANNEX_UNSUPPORTED', `Không ghép được "${state.manifest.fields[key].label}": ${error.message}`, { fieldKey: key });
        }
      }
      return buffer;
    } catch (error) {
      if (error instanceof RenderError) throw invalid('RENDER_FAILED', `Chưa tạo được "${document.title}": ${error.message}`, { issues: error.issues, occurrenceId: error.issues[0]?.occurrenceId });
      throw error;
    }
  }

  /** Phụ lục kế thừa chỉ được lấy từ đúng hồ sơ nguồn đã ghi trong hồ sơ này. */
  private sourceAnnex(state: State, artifactId?: string) {
    const caseId = state.item.adjustsId || state.item.parentId;
    return artifactId && caseId ? this.prisma.wfArtifact.findFirst({ where: { id: artifactId, caseId: { in: [state.item.adjustsId, state.item.parentId].filter((id): id is string => Boolean(id)) } } }) : null;
  }

  /** `reset`: người dùng chọn bỏ phần đã sửa tay hoặc tệp đã thay để lấy lại bản dựng từ mẫu. */
  private async build(state: State, documents: DocumentDef[], reset = false): Promise<NewArtifact[]> {
    const data = this.effective(state);
    const output: NewArtifact[] = [];
    try {
      for (const document of documents) {
        const step = Object.values(state.manifest.steps).find((item) => item.documents?.includes(document.code))!;
        const manual = reset ? {} : ((state.item.artifacts.find((entry) => entry.code === document.code)?.meta || {}) as ManualMeta);
        if (manual.replaced) throw invalid('REPLACED_STALE', `"${document.title}" đang dùng tệp bạn tự tải lên nhưng dữ liệu biểu mẫu đã đổi. Tải lại tệp cho khớp, hoặc chọn "Tạo lại từ mẫu" để bỏ tệp đó`, { stepKey: step.key, details: { documentCode: document.code } });
        let buffer = await this.renderOne(state, document, data);
        const rounds: EditTrace[][] = [];
        const lost: EditTrace[] = [];
        for (const round of manual.rounds || []) {
          const replayed = replayEdits(buffer, round);
          buffer = replayed.buffer;
          if (replayed.trace.length) rounds.push(replayed.trace);
          lost.push(...replayed.lost);
        }
        const stored = await this.store.put(`cases/${state.item.id}/${document.code}`, 'docx', buffer, DOCX_MIME);
        output.push({ stepKey: step.key, code: document.code, kind: 'RENDERED', title: document.title, fileName: `${safeName(document.title)}.docx`, mime: DOCX_MIME, ...stored, templateVersionId: document.templateVersionId!, inputHash: this.inputHash(state, document, data), ...(rounds.length || lost.length ? { meta: { rounds, lost } satisfies ManualMeta } : {}) });
      }
      return output;
    } catch (error) {
      await this.store.discard(output.map((entry) => entry.objectPath));
      throw error;
    }
  }

  async render(actor: Actor, id: string, input: { expectedRevision: number; stepKey?: string; resetCode?: string }) {
    const state = await this.open(actor, id, input.expectedRevision);
    const steps = await this.workable(actor, state);
    const step = steps.find((item) => item.key === (input.stepKey || state.path.active));
    if (!step) throw forbidden('Bạn không phụ trách bước này');
    if (input.resetCode) {
      const document = step.documents?.includes(input.resetCode) ? own(state.manifest.documents, input.resetCode) : undefined;
      if (!document) throw notFound('Không tìm thấy tài liệu ở bước này');
      return this.commit(actor, state, { action: 'RENDER', stepKey: step.key, reason: 'Tạo lại từ mẫu, bỏ phần sửa tay', payload: { code: document.code, reset: true }, artifacts: await this.build(state, [document], true) });
    }
    const documents = this.staleDocuments(state, step).filter((document) => step.documents?.includes(document.code));
    if (!documents.length) return { id, revision: state.item.lockVersion, state: state.item.status, artifacts: [], upToDate: true };
    return this.commit(actor, state, { action: 'RENDER', stepKey: step.key, artifacts: await this.build(state, documents) });
  }

  /** Xem trước bản nháp bằng dữ liệu hiện có, không lưu và không thay bản hiện hành. */
  async preview(actor: Actor, id: string, code: string) {
    const state = await this.state(id);
    await this.access.requireRead(actor, state.item);
    const document = own(state.manifest.documents, code);
    if (!document) throw notFound('Không tìm thấy tài liệu');
    return { buffer: await this.renderOne(state, document, this.effective(state)), fileName: `BAN-NHAP-${safeName(document.title)}.docx` };
  }

  /** Xem nhanh với cả những ô đang gõ dở. Chỉ đọc: không lưu, không tạo tệp, giá trị chưa hợp lệ được bỏ qua. */
  async live(actor: Actor, id: string, code: string, changes: Data) {
    const state = await this.state(id);
    await this.access.requireRead(actor, state.item);
    const document = own(state.manifest.documents, code);
    const template = document && state.manifest.templates[document.code];
    if (!template) throw notFound('Không tìm thấy tài liệu');
    if (typeof changes !== 'object' || Array.isArray(changes)) throw badRequest('DATA_INVALID', 'Dữ liệu gửi lên không hợp lệ');
    // Phải thấy đúng văn bản sẽ trình: tệp đã thay thì hiện chính tệp đó, chỗ sửa tay thì hiện chữ đã sửa.
    const artifact = state.item.artifacts.find((entry) => entry.code === document.code && entry.kind === 'RENDERED');
    const manual = (artifact?.meta || {}) as ManualMeta;
    if (manual.replaced) { const file = await this.store.get(artifact!.objectPath, artifact!.sha256); return { ...editing(() => toLivePreview(file, () => [])), replaced: true }; }
    const { fields } = state.manifest;
    const data: Data = { ...state.data };
    for (const [key, raw] of Object.entries(changes)) {
      const field = own(fields, key);
      if (!field || field.type === 'file') continue;
      if (field.type === 'table') data[key] = normalizeTable({ ...field, rowsLocked: false }, raw, state.data[key] || []).value;
      else { const result = normalizeValue(field, raw); if (!result.error) data[key] = result.value; }
    }
    const context = { ...state.context, data: recompute(fields, data, { project: state.context.project, source: state.context.source, author: state.context.author }) };
    const { buffer } = renderTemplate({ template: await this.store.template(template.objectPath, template.sha256), expectedSha256: template.sha256, document, fields, context, live: true });
    const inputs = (key: string): string[] => { const source = fields[key.split('.')[0]]?.source; return source?.kind === 'COMPUTED' ? source.args.flatMap((arg) => [arg, ...inputs(arg)]) : []; };
    const shown = editing(() => (manual.rounds || []).reduce((current, round) => replayEdits(current, round, true).buffer, buffer));
    return toLivePreview(shown, inputs);
  }

  // ── Điều kiện hoàn thành bước ──
  private async stepIssues(state: State, step: StepDef): Promise<Issue[]> {
    const issues: Issue[] = [];
    const add = (code: string, message: string, extra: Partial<Issue> = {}) => issues.push({ level: 'error', code, message, stepKey: step.key, ...extra });
    for (const item of step.fields || []) {
      const field = own(state.manifest.fields, item.key);
      if (!field || !visible(step, item.key, state.context)) continue;
      const demanded = item.requiredWhen ? evaluate(item.requiredWhen, state.context) : false;
      if (demanded === null) add('CONDITION_DATA_MISSING', `${field.label}: chưa đủ dữ liệu để biết có bắt buộc hay không`, { fieldKey: field.key });
      if (item.required || field.mustBeTrue || demanded === true) requiredErrors(field, state.data[item.key]).forEach((error) => add('FIELD_REQUIRED', error.message, { fieldKey: field.key }));
    }
    for (const attachment of step.attachments || []) {
      const demanded = attachment.requiredWhen ? evaluate(attachment.requiredWhen, state.context) : false;
      if ((attachment.required || demanded === true) && !state.item.artifacts.some((entry) => entry.code === attachment.code)) add('ATTACHMENT_REQUIRED', `Chưa nộp "${attachment.label}"`);
    }
    if (step.type === 'CHILDREN' && step.children && step.children.join !== 'NONE') {
      const rows: any[] = state.data[step.children.collection] || [];
      const children = await this.prisma.wfCase.findMany({ where: { parentId: state.item.id, caseType: { in: step.children.caseTypes }, status: 'COMPLETED' }, select: { sourceRow: true } });
      const done = rows.filter((row) => children.some((child) => child.sourceRow === row.id)).length;
      if (step.children.join === 'ALL' ? done < rows.length : done === 0) add('CHILDREN_PENDING', `Mới có ${done}/${rows.length} hồ sơ con kết thúc`);
    }
    return issues;
  }

  private refuse(issues: Issue[]): void {
    if (issues.length) throw invalid(issues[0].code, issues[0].message, { stepKey: issues[0].stepKey, fieldKey: issues[0].fieldKey, issues });
  }

  // ── Hành động ──
  async act(actor: Actor, id: string, key: string, input: ActionInput) {
    const command: Command = { key, resource: `case:${id}:action`, body: input };
    const replay = await this.replay(actor, command);
    if (replay) return replay;
    const state = await this.open(actor, id, input.expectedRevision);
    if (CLOSED.has(state.item.status)) throw conflict('CASE_CLOSED', 'Hồ sơ đã kết thúc. Tạo hồ sơ điều chỉnh nếu cần thay đổi');
    const note = typeof input.note === 'string' ? input.note.trim().slice(0, 2_000) || null : null;
    switch (input.action) {
      case 'COMPLETE': return this.complete(actor, state, input, note, command);
      case 'SUBMIT': case 'RESUBMIT': return this.submit(actor, state, input, note, command);
      case 'RECALL': return this.recall(actor, state, note, command);
      case 'CANCEL': return this.cancel(actor, state, input, command);
      case 'REASSIGN': return this.reassign(actor, state, input, command);
      case 'UPDATE_FORM': case 'FORWARD': case 'RETURN': case 'FINAL_APPROVE': case 'REJECT': return this.decide(actor, state, input, note, command);
      default: throw badRequest('ACTION_INVALID', 'Hành động không được hỗ trợ');
    }
  }

  private async complete(actor: Actor, state: State, input: ActionInput, note: string | null, command: Command) {
    const step = state.path.active ? state.manifest.steps[state.path.active] : null;
    if (state.path.blocked) throw invalid(state.path.blocked.code, state.path.blocked.message, { stepKey: state.path.blocked.stepKey });
    if (!OPEN.has(state.item.status) || !step || isGate(step)) throw conflict('STEP_NOT_OPEN', 'Bước hiện tại cần trình duyệt, không hoàn thành trực tiếp');
    if (input.stepKey && input.stepKey !== step.key) throw stale();
    if (!(await this.workable(actor, state)).some((item) => item.key === step.key)) throw forbidden('Bạn không phụ trách bước này');
    this.refuse(await this.stepIssues(state, step));
    const completed = new Set([...state.completed, step.key]);
    const next = this.derive(state.item, { completed });
    if (next.path.blocked) throw invalid(next.path.blocked.code, next.path.blocked.message, { stepKey: next.path.blocked.stepKey });
    if (next.path.end) for (const other of this.segment(state).filter((item) => !isGate(item))) this.refuse(await this.stepIssues(state, other));
    const documents = this.staleDocuments(state, step).filter((document) => next.path.end || step.documents?.includes(document.code));
    return this.commit(actor, state, { action: 'COMPLETE', stepKey: step.key, reason: note, completed, artifacts: await this.build(state, documents) }, command);
  }

  private async recipient(state: State, stepKey: string, recipientId: string | undefined): Promise<string> {
    const step = state.manifest.steps[stepKey];
    if (!recipientId) throw invalid('RECIPIENT_REQUIRED', `Chưa chọn người nhận cho bước "${step.title}"`, { stepKey });
    if (state.manifest.policy.denySelfApproval && recipientId === state.item.createdBy) throw invalid('SELF_APPROVAL', 'Người lập không được tự duyệt hồ sơ của mình', { stepKey });
    if (!(await this.access.satisfies(step.assignee, recipientId, state.item))) throw invalid('RECIPIENT_INVALID', 'Người nhận không còn quyền xử lý bước này', { stepKey });
    return recipientId;
  }

  private async submit(actor: Actor, state: State, input: ActionInput, note: string | null, command: Command) {
    const { item, path } = state;
    if (!OPEN.has(item.status)) throw conflict('ALREADY_SUBMITTED', 'Hồ sơ đang chờ xử lý');
    if (actor.id !== item.createdBy) throw forbidden('Chỉ người lập được trình hồ sơ');
    if (path.blocked) throw invalid(path.blocked.code, path.blocked.message, { stepKey: path.blocked.stepKey });
    const gate = path.active ? state.manifest.steps[path.active] : undefined;
    if (!isGate(gate)) throw invalid('NOT_READY', `Cần hoàn thành bước "${gate?.title}" trước khi trình`, { stepKey: gate?.key });
    const issues: Issue[] = [];
    for (const step of this.segment(state).filter((entry) => !isGate(entry))) issues.push(...(await this.stepIssues(state, step)));
    this.refuse(issues);
    const assigneeId = await this.recipient(state, gate!.key, input.recipientId);
    const artifacts = await this.build(state, this.staleDocuments(state));
    return this.commit(actor, state, { action: item.status === 'REWORK' ? 'RESUBMIT' : 'SUBMIT', stepKey: gate!.key, reason: note, status: 'IN_REVIEW', artifacts, bundle: true, nextTask: { stepKey: gate!.key, assigneeId, senderId: actor.id } }, command);
  }

  private withoutGates(state: State): Set<string> {
    const open = new Set(this.segment(state).filter((step) => isGate(step)).map((step) => step.key));
    return new Set([...state.completed].filter((key) => !open.has(key)));
  }

  /** Mở lại từ bước được chỉ định; các bước sau đó phải xác nhận lại. */
  private reopen(state: State, returnTo?: string): Set<string> {
    const completed = this.withoutGates(state);
    if (!returnTo || returnTo === 'AUTHOR') return completed;
    const keys = state.path.trail.map((entry) => entry.key);
    const from = keys.indexOf(returnTo);
    if (from < 0 || frozenSteps(state.manifest, state.path).has(returnTo)) return completed;
    keys.slice(from).forEach((entry) => completed.delete(entry));
    return completed;
  }

  private async recall(actor: Actor, state: State, note: string | null, command: Command) {
    if (state.item.status !== 'IN_REVIEW' || !state.task) throw conflict('NOT_IN_REVIEW', 'Hồ sơ không ở trạng thái chờ xử lý');
    if (actor.id !== state.item.createdBy) throw forbidden('Chỉ người lập được thu hồi hồ sơ');
    if (state.manifest.policy.recall === 'DISABLED') throw forbidden('Quy trình không cho thu hồi hồ sơ đã trình');
    return this.commit(actor, state, {
      action: 'RECALL', stepKey: state.task.stepKey, reason: note, status: 'REWORK', completed: this.withoutGates(state), closeTask: { decision: 'RECALLED', status: 'CANCELLED' },
      notify: [this.notice(state, state.task.assigneeId, 'SYSTEM', 'Hồ sơ đã được thu hồi')],
    }, command);
  }

  private async cancel(actor: Actor, state: State, input: ActionInput, command: Command) {
    const submitted = await this.prisma.wfBundle.count({ where: { caseId: state.item.id } });
    const reason = submitted ? requireText(input.note, 'REASON_REQUIRED', 'Cần ghi lý do hủy hồ sơ') : input.note?.trim().slice(0, 2_000) || 'Xóa bản nháp chưa trình';
    if (actor.id !== state.item.createdBy && !actor.isAdmin) throw forbidden('Chỉ người lập hoặc quản trị viên được hủy hồ sơ');
    return this.commit(actor, state, {
      action: 'CANCEL', stepKey: state.path.active, reason, status: 'CANCELLED', ...(state.task ? { closeTask: { decision: 'CANCELLED', status: 'CANCELLED' as const }, notify: [this.notice(state, state.task.assigneeId, 'SYSTEM', 'Hồ sơ đã bị hủy')] } : {}),
    }, command);
  }

  private async reassign(actor: Actor, state: State, input: ActionInput, command: Command) {
    const reason = requireText(input.note, 'REASON_REQUIRED', 'Cần ghi lý do điều phối lại');
    if (!actor.isAdmin) throw forbidden('Chỉ quản trị viên được điều phối lại việc duyệt');
    if (!state.task) throw conflict('NOT_IN_REVIEW', 'Hồ sơ không có việc đang chờ');
    const assigneeId = await this.recipient(state, state.task.stepKey, input.recipientId);
    return this.commit(actor, state, { action: 'REASSIGN', stepKey: state.task.stepKey, reason, payload: { from: state.task.assigneeId }, closeTask: { decision: 'REASSIGNED', status: 'CANCELLED' }, nextTask: { stepKey: state.task.stepKey, assigneeId, senderId: state.task.senderId, afterReject: state.task.afterReject } }, command);
  }

  private async decide(actor: Actor, state: State, input: ActionInput, note: string | null, command: Command) {
    const { task, manifest, item } = state;
    if (item.status !== 'IN_REVIEW' || !task) throw conflict('NOT_IN_REVIEW', 'Hồ sơ không ở trạng thái chờ xử lý');
    if (!(await this.taskHolder(actor, state))) throw forbidden('Bạn không phải người đang được giao hoặc không còn quyền xử lý bước này');
    if (input.bundleRevisionId !== task.bundleId) throw conflict('BUNDLE_CHANGED', 'Bộ hồ sơ đã có phiên bản mới. Tải lại trước khi quyết định');
    if (input.stepKey && input.stepKey !== task.stepKey) throw stale();
    const step = manifest.steps[task.stepKey];
    const expected = step.type === 'REVIEW' ? ['UPDATE_FORM', 'FORWARD', 'RETURN'] : ['FINAL_APPROVE', 'REJECT'];
    if (!expected.includes(input.action)) throw invalid('ACTION_NOT_ALLOWED', 'Hành động không phù hợp với bước đang xử lý');
    if (task.afterReject && manifest.policy.returnAfterReject && input.action !== 'RETURN') throw invalid('RETURN_REQUIRED', 'Hồ sơ bị từ chối ở vòng duyệt cuối, chỉ được trả người lập kèm lý do');

    if (input.action === 'UPDATE_FORM') {
      const allowed = this.reviewFields(state);
      const { data, keys } = this.apply(state, input.changes || {}, (key) => allowed.has(key));
      const changed = keys.filter((key) => hashOf(state.data[key]) !== hashOf(data[key]));
      if (!changed.length) throw invalid('NO_CHANGE', 'Không có thay đổi để lưu');
      const next = this.derive(item, { data });
      if (next.path.active !== step.key) throw invalid('PATH_CHANGED', 'Thay đổi này làm hồ sơ rẽ sang nhánh khác. Trả người lập để xử lý');
      const issues: Issue[] = [];
      for (const other of this.segment(next).filter((entry) => !isGate(entry))) issues.push(...(await this.stepIssues(next, other)));
      this.refuse(issues);
      return this.commit(actor, state, {
        action: 'UPDATE_FORM', stepKey: step.key, reason: note, data, provenanceKeys: changed, artifacts: await this.build(next, this.staleDocuments(next)), bundle: true, closeTask: { decision: 'UPDATED' },
        payload: { fields: changed, before: Object.fromEntries(changed.map((key) => [key, state.data[key] ?? null])), after: Object.fromEntries(changed.map((key) => [key, data[key]])) }, nextTask: { stepKey: step.key, assigneeId: actor.id, senderId: task.senderId },
      }, command);
    }
    if (input.action === 'RETURN' || (input.action === 'REJECT' && step.rejectTo !== 'REVIEW')) {
      const reason = requireText(note, 'REASON_REQUIRED', input.action === 'RETURN' ? 'Cần ghi lý do trả hồ sơ' : 'Cần ghi lý do từ chối');
      return this.commit(actor, state, { action: input.action, stepKey: step.key, reason, status: 'REWORK', completed: this.reopen(state, step.returnTo), closeTask: { decision: input.action === 'RETURN' ? 'RETURNED' : 'REJECTED' }, notify: [this.notice(state, item.createdBy, 'APPROVAL_REJECTED', 'Hồ sơ được trả lại để sửa', reason)] }, command);
    }
    if (input.action === 'REJECT') {
      const reason = requireText(note, 'REASON_REQUIRED', 'Cần ghi lý do từ chối');
      const forwarded = await this.prisma.wfTask.findFirst({ where: { caseId: item.id, kind: 'REVIEW', decision: 'FORWARDED' }, orderBy: { decidedAt: 'desc' } });
      if (!forwarded?.decidedBy) throw conflict('REVIEWER_MISSING', 'Không xác định được người thẩm định của vòng này');
      const completed = new Set([...state.completed].filter((key) => key !== forwarded.stepKey));
      // Người thẩm định mất quyền thì vẫn giữ việc để quản trị viên điều phối, không chuyển cho người có quyền cao hơn.
      return this.commit(actor, state, { action: 'REJECT', stepKey: step.key, reason, completed, closeTask: { decision: 'REJECTED' }, nextTask: { stepKey: forwarded.stepKey, assigneeId: forwarded.decidedBy, senderId: actor.id, afterReject: true }, notify: [this.notice(state, item.createdBy, 'APPROVAL_REJECTED', 'Hồ sơ bị từ chối ở vòng duyệt cuối', reason)] }, command);
    }

    await this.verifyBundle(state);
    const completed = new Set([...state.completed, step.key]);
    const next = this.derive(item, { completed });
    if (next.path.blocked) throw invalid(next.path.blocked.code, next.path.blocked.message, { stepKey: next.path.blocked.stepKey });
    if (input.action === 'FORWARD') {
      const gate = next.path.active!;
      const assigneeId = await this.recipient(state, gate, input.recipientId);
      return this.commit(actor, state, { action: 'FORWARD', stepKey: step.key, reason: note, completed, closeTask: { decision: 'FORWARDED' }, nextTask: { stepKey: gate, assigneeId, senderId: actor.id } }, command);
    }
    return this.commit(actor, state, { action: 'FINAL_APPROVE', stepKey: step.key, reason: note, status: 'IN_PROGRESS', completed, closeTask: { decision: 'APPROVED' }, notify: [this.notice(state, item.createdBy, 'APPROVAL_APPROVED', 'Hồ sơ đã được phê duyệt')] }, command);
  }

  /** Bộ đang duyệt phải còn đúng thành phần, đúng dữ liệu và đúng mã băm trong kho. */
  private async verifyBundle(state: State): Promise<void> {
    const bundle = await this.prisma.wfBundle.findUniqueOrThrow({ where: { id: state.task!.bundleId } });
    const saved = (bundle.items as any).items as any[];
    const current = await this.bundleItems(this.prisma, state, state.task!.stepKey);
    if (hashOf(saved) !== hashOf(current) || bundle.dataRevision !== state.item.dataRevision || this.staleDocuments(state).length) throw conflict('BUNDLE_CHANGED', 'Thành phần bộ hồ sơ không còn khớp với bộ đã trình');
    const paths = new Map(state.item.artifacts.map((entry) => [entry.id, entry.objectPath]));
    await Promise.all(saved.map((entry) => this.store.get(paths.get(entry.artifactId)!, entry.sha256)));
  }

  private notice(state: State, userId: string, type: Notice['type'], title: string, reason?: string): Notice {
    return { userId, type, title, message: reason ? `${state.item.title}. Lý do: ${reason}`.slice(0, 500) : state.item.title, link: `/dashboard/ho-so-quy-trinh/${state.item.id}` };
  }

  // ── Xem ──
  async list(actor: Actor, query: { projectId?: string; caseType?: string; status?: string; view?: string; q?: string; page?: string }) {
    const page = Math.max(1, Math.min(10_000, Number.parseInt(query.page || '1', 10) || 1));
    const scope = await this.access.caseScope(actor);
    if (query.view === 'tasks') {
      const tasks = await this.pendingTasks(actor.id);
      return { items: tasks, total: tasks.length, page: 1 };
    }
    const where: Prisma.WfCaseWhereInput = { AND: [scope, {
      ...(query.projectId ? { projectId: query.projectId } : {}), ...(query.caseType ? { caseType: query.caseType } : {}), ...(query.status ? { status: query.status } : {}),
      ...(query.view === 'mine' ? { createdBy: actor.id } : {}), ...(query.q?.trim() ? { title: { contains: query.q.trim().slice(0, 100), mode: 'insensitive' } } : {}),
      // Bản nháp đã xóa trước khi trình chỉ hiện khi lọc đúng trạng thái "Đã hủy".
      ...(query.status ? {} : { NOT: { status: 'CANCELLED', bundles: { none: {} } } }),
    }] };
    const [items, total] = await Promise.all([
      this.prisma.wfCase.findMany({ where, include: { project: { select: { id: true, tenDuAn: true } }, release: { select: { version: true, manifest: true } } }, orderBy: { updatedAt: 'desc' }, skip: (page - 1) * 20, take: 20 }),
      this.prisma.wfCase.count({ where }),
    ]);
    return { items: items.map((item) => this.summary(item)), total, page };
  }

  private summary(item: WfCase & { project?: any; release: { version: number; manifest: any } }) {
    const manifest = item.release.manifest as Manifest;
    return { id: item.id, title: item.title, caseType: item.caseType, workspace: item.workspace, project: item.project, status: item.status, outcome: item.outcome, currentStep: item.currentStep ? manifest.steps[item.currentStep]?.title : null, attempt: item.attempt, cycle: item.cycle, releaseVersion: item.release.version, updatedAt: item.updatedAt, createdBy: item.createdBy, authorName: (item.author as any)?.name };
  }

  /** Chỉ đếm và liệt kê việc mà người dùng vẫn còn quyền xử lý. */
  async pendingTasks(userId: string) {
    const tasks = await this.access.pendingTasks(userId);
    return tasks.map((task) => ({ ...this.summary(task.case), taskId: task.id, taskKind: task.kind, sentAt: task.createdAt }));
  }

  async current(actor: Actor, id: string) {
    const state = await this.state(id);
    await this.access.requireRead(actor, state.item);
    const { item, manifest, path, task } = state;
    const [work, holder, participant, submitted, adjusting] = await Promise.all([this.workable(actor, state), this.taskHolder(actor, state), this.prisma.wfTask.count({ where: { caseId: id, assigneeId: actor.id } }),
      this.prisma.wfBundle.count({ where: { caseId: id } }), this.prisma.wfCase.findFirst({ where: { adjustsId: id, status: { notIn: ['CANCELLED'] } }, orderBy: { createdAt: 'desc' }, select: { id: true, status: true, title: true } })]);
    const editable = this.editable(state, work);
    const reviewable = holder ? this.reviewFields(state) : new Set<string>();
    const trusted = actor.isAdmin || actor.id === item.createdBy || participant > 0 || work.length > 0;
    const mask = (field: FieldDef, value: any): any => (!trusted && field.sensitive && !isMissing(value) ? '••••••' : field.type === 'table' && Array.isArray(value)
      ? value.map((row) => Object.fromEntries(Object.entries(row).map(([key, cell]) => { const column = own(field.columns, key); return [key, column ? mask(column, cell) : cell]; }))) : value);
    const staleCodes = new Set(OPEN.has(item.status) || item.status === 'IN_REVIEW' ? this.staleDocuments(state).map((document) => document.code) : []);
    const step = path.active ? manifest.steps[path.active] : null;
    const isAuthor = actor.id === item.createdBy;
    const issues = step && !isGate(step) && work.some((entry) => entry.key === step.key) ? await this.stepIssues(state, step) : [];
    const actions: Array<{ action: string; label: string; needsNote?: boolean; needsRecipient?: string }> = [];
    if (OPEN.has(item.status) && step && !path.blocked) {
      if (isGate(step)) { if (isAuthor) actions.push({ action: item.status === 'REWORK' ? 'RESUBMIT' : 'SUBMIT', label: `${item.status === 'REWORK' ? 'Trình lại' : 'Trình'}: ${step.title}`, needsRecipient: step.key }); }
      else if (work.some((entry) => entry.key === step.key)) actions.push({ action: 'COMPLETE', label: 'Hoàn thành bước' });
    }
    if (holder && task) {
      const gate = manifest.steps[task.stepKey];
      const mustReturn = task.afterReject && manifest.policy.returnAfterReject;
      if (gate.type === 'REVIEW') {
        const after = this.derive(item, { completed: new Set([...state.completed, gate.key]) }).path.active;
        if (!mustReturn && after) actions.push({ action: 'FORWARD', label: 'Chuyển duyệt cuối', needsRecipient: after });
        actions.push({ action: 'RETURN', label: 'Trả người lập', needsNote: true });
      } else actions.push({ action: 'FINAL_APPROVE', label: 'Phê duyệt' }, { action: 'REJECT', label: 'Từ chối', needsNote: true });
    }
    if (item.status === 'IN_REVIEW' && isAuthor && manifest.policy.recall === 'AUTHOR') actions.push({ action: 'RECALL', label: 'Thu hồi' });
    if (item.status === 'IN_REVIEW' && actor.isAdmin && task) actions.push({ action: 'REASSIGN', label: 'Điều phối lại', needsNote: true, needsRecipient: task.stepKey });
    if (!CLOSED.has(item.status) && (isAuthor || actor.isAdmin)) actions.push(submitted ? { action: 'CANCEL', label: 'Hủy hồ sơ', needsNote: true } : { action: 'CANCEL', label: 'Xóa bản nháp' });
    const people = task ? await this.prisma.user.findMany({ where: { id: { in: [task.assigneeId, task.senderId] } }, select: { id: true, name: true } }) : [];
    const trail = new Map(path.trail.map((entry) => [entry.key, entry]));
    const reachable = this.ahead(manifest, path);
    const context = state.context;
    return {
      ...this.summary({ ...item, release: item.release, project: item.projectId ? { id: item.projectId, tenDuAn: (context.project as any)?.tenDuAn } : null }),
      revision: item.lockVersion, dataRevision: item.dataRevision, releaseId: item.releaseId, projectId: item.projectId, parentId: item.parentId, adjustsId: item.adjustsId, createdBy: item.createdBy, author: item.author,
      source: context.source ? { type: context.source.type, id: context.source.id, title: context.source.title, row: context.source.row?.ten } : null,
      // Hồ sơ đã duyệt không sửa tại chỗ; người lập mở bản điều chỉnh, bản cũ giữ nguyên.
      adjustment: adjusting, canAdjust: item.status === 'COMPLETED' && item.outcome === 'SUCCESS' && !(adjusting && !CLOSED.has(adjusting.status)) && (isAuthor || actor.isAdmin),
      activeStep: path.active, blocked: path.blocked, issues, actions, task: task ? { id: task.id, stepKey: task.stepKey, bundleRevisionId: task.bundleId, afterReject: task.afterReject, assignee: people.find((user) => user.id === task.assigneeId)?.name, sender: people.find((user) => user.id === task.senderId)?.name } : null,
      steps: manifest.stepOrder.filter((key) => trail.has(key) || reachable.has(key)).map((key) => {
        const definition = manifest.steps[key];
        const entry = trail.get(key);
        return {
          key, title: definition.title, type: definition.type, help: definition.help, status: entry?.status || 'LOCKED', reason: entry?.reason || (entry ? undefined : 'Mở sau khi hoàn thành các bước trước'), editable: work.some((other) => other.key === key), assignee: definition.assignee,
          fields: (definition.fields || []).filter((other) => own(manifest.fields, other.key) && (!entry || visible(definition, other.key, context))).map((other) => ({ key: other.key, required: Boolean(other.required || manifest.fields[other.key].mustBeTrue || (other.requiredWhen && evaluate(other.requiredWhen, context) === true)), editable: editable.has(other.key) || (reviewable.has(other.key) && item.status === 'IN_REVIEW') })),
          documents: (definition.documents || []).map((code) => ({ code, title: manifest.documents[code].title, stale: staleCodes.has(code), editable: work.some((other) => other.key === key) })),
          attachments: (definition.attachments || []).map((other) => ({ code: other.code, label: other.label, accept: other.accept, multiple: Boolean(other.multiple), required: Boolean(other.required || (other.requiredWhen && evaluate(other.requiredWhen, context) === true)), open: OPEN.has(item.status) && (work.some((entryStep) => entryStep.key === key) || Boolean(other.earlyAccess && (isAuthor || actor.isAdmin))) })),
        };
      }),
      fields: Object.fromEntries(Object.values(manifest.fields).map(({ aliases, ...field }) => [field.key, field])),
      data: Object.fromEntries(Object.values(manifest.fields).map((field) => [field.key, mask(field, state.data[field.key] ?? null)])),
      artifacts: item.artifacts.map((artifact) => this.publicArtifact(artifact)),
    };
  }

  /** Các bước có thể đi tới từ vị trí hiện tại, để người dùng thấy trước phần còn lại. */
  private ahead(manifest: Manifest, path: PathResult): Set<string> {
    const output = new Set<string>();
    const visit = (key: string) => { if (output.has(key) || !own(manifest.steps, key)) return; output.add(key); manifest.steps[key].next?.forEach((item) => visit(item.to)); };
    const from = path.active || path.blocked?.stepKey;
    if (from) visit(from);
    return output;
  }

  async recipients(actor: Actor, id: string, stepKey: string) {
    const state = await this.state(id);
    await this.access.requireRead(actor, state.item);
    if (!(actor.id === state.item.createdBy || actor.isAdmin || (await this.taskHolder(actor, state)))) throw forbidden('Bạn không được chọn người nhận cho hồ sơ này');
    const step = own(state.manifest.steps, stepKey);
    if (!isGate(step)) throw notFound('Không tìm thấy bước duyệt');
    return this.access.candidates(step!, state.item, state.manifest.policy.denySelfApproval);
  }

  async history(actor: Actor, id: string) {
    const state = await this.state(id);
    await this.access.requireRead(actor, state.item);
    const [events, tasks, bundles, artifacts, attempts, children] = await Promise.all([
      this.prisma.wfEvent.findMany({ where: { caseId: id }, orderBy: { id: 'asc' } }), this.prisma.wfTask.findMany({ where: { caseId: id }, orderBy: { createdAt: 'asc' } }), this.prisma.wfBundle.findMany({ where: { caseId: id }, orderBy: { revision: 'asc' } }),
      this.prisma.wfArtifact.findMany({ where: { caseId: id }, orderBy: { createdAt: 'asc' } }),
      this.prisma.wfCase.findMany({ where: { AND: [await this.access.caseScope(actor), { OR: [{ adjustsId: id }, ...(state.item.adjustsId ? [{ id: state.item.adjustsId }] : []), ...(state.item.sourceId ? [{ sourceId: state.item.sourceId, sourceRow: state.item.sourceRow, cycle: state.item.cycle, id: { not: id } }] : [])] }] }, select: { id: true, title: true, caseType: true, attempt: true, status: true, outcome: true } }),
      this.prisma.wfCase.findMany({ where: { AND: [await this.access.caseScope(actor), { parentId: id }] }, select: { id: true, title: true, caseType: true, status: true, outcome: true } }),
    ]);
    const names = new Map((await this.prisma.user.findMany({ where: { id: { in: tasks.map((task) => task.assigneeId) } }, select: { id: true, name: true } })).map((user) => [user.id, user.name]));
    const titles = (key: string | null) => (key ? state.manifest.steps[key]?.title || key : null);
    return {
      events: events.map(({ payload, ...event }) => ({ ...event, id: String(event.id), step: titles(event.stepKey), recipient: names.get((payload as any)?.recipientId) || null, fields: ((payload as any)?.fields || []).map((key: string) => own(state.manifest.fields, key)?.label || key), skipped: (payload as any)?.skipped || [], edits: (payload as any)?.edits || [], document: (payload as any)?.title || null })),
      tasks: tasks.map((task) => ({ ...task, step: titles(task.stepKey), assignee: names.get(task.assigneeId) })), bundles,
      artifacts: artifacts.map((artifact) => this.publicArtifact(artifact)), related: attempts, children,
    };
  }

  async download(actor: Actor, artifactId: string) {
    const artifact = await this.prisma.wfArtifact.findUnique({ where: { id: artifactId }, include: { case: true } });
    if (!artifact) throw notFound();
    await this.access.requireRead(actor, artifact.case);
    return { buffer: await this.store.get(artifact.objectPath, artifact.sha256), fileName: artifact.fileName, mime: artifact.mime, sha256: artifact.sha256 };
  }

  // ── Đồng bộ nguồn và nâng cấp có chọn lọc ──
  async resync(actor: Actor, id: string, input: { expectedRevision: number; apply?: boolean; reason?: string }) {
    const state = await this.open(actor, id, input.expectedRevision);
    if (!OPEN.has(state.item.status) || actor.id !== state.item.createdBy) throw forbidden('Chỉ người lập được đồng bộ lại khi hồ sơ còn là bản nháp');
    const scope = { ...(state.item.source as Data) };
    const project = state.item.projectId ? await this.prisma.project.findUnique({ where: { id: state.item.projectId } }) : null;
    if (project) scope.project = { id: project.id, tenDuAn: project.tenDuAn, procurementType: project.procurementType };
    const data = hydrate(state.manifest.fields, { data: state.data, project: scope.project, source: scope.source, author: state.context.author });
    const frozen = frozenSteps(state.manifest, state.path);
    const changes = Object.values(state.manifest.fields).filter((field) => hashOf(data[field.key]) !== hashOf(state.data[field.key])).map((field) => ({ fieldKey: field.key, label: field.label, before: state.data[field.key] ?? null, after: data[field.key] ?? null }));
    if (!input.apply || !changes.length) return { changes, applied: false, revision: state.item.lockVersion };
    if (frozen.size) throw conflict('ALREADY_APPROVED', 'Hồ sơ đã có phần được duyệt nên giữ nguyên giá trị đã chụp');
    const reason = requireText(input.reason, 'REASON_REQUIRED', 'Cần ghi lý do đồng bộ lại');
    return { ...(await this.commit(actor, state, { action: 'RESYNC', stepKey: state.path.active, reason, data, source: scope, payload: { fields: changes.map((item) => item.fieldKey) } })), changes, applied: true };
  }

  /** Chuyển giá trị theo ID trường. Khác kiểu hoặc mã lựa chọn không còn thì báo mất, không tự ép. */
  private carry(from: Record<string, FieldDef>, to: Record<string, FieldDef>, data: Data, mapping: Record<string, string> = {}) {
    const byId = new Map(Object.values(from).map((field) => [field.id, field]));
    const next: Data = {};
    const lost: Array<{ fieldKey: string; label: string; reason: string; value: unknown }> = [];
    const used = new Set<string>();
    for (const field of Object.values(to)) {
      const old = own(mapping, field.key) ? own(from, mapping[field.key]) : byId.get(field.id);
      if (!old) continue;
      used.add(old.key);
      const value = data[old.key];
      if (field.source.kind === 'COMPUTED' || isMissing(value)) continue;
      if (old.type !== field.type) { lost.push({ fieldKey: field.key, label: field.label, reason: `đổi kiểu từ ${old.type} sang ${field.type}`, value }); continue; }
      if (field.type === 'table' || field.type === 'file' || field.source.kind !== 'INPUT') { next[field.key] = structuredClone(value); continue; }
      const checked = normalizeValue(field, value);
      if (checked.error) lost.push({ fieldKey: field.key, label: field.label, reason: checked.error, value });
      else next[field.key] = checked.value;
    }
    for (const field of Object.values(from)) if (!used.has(field.key) && field.source.kind === 'INPUT' && !isMissing(data[field.key])) lost.push({ fieldKey: field.key, label: field.label, reason: 'không còn trong bản mới', value: data[field.key] });
    return { data: next, lost };
  }

  private async plan(actor: Actor, id: string, input: { expectedRevision: number; releaseId: string; mapping?: Record<string, string> }) {
    const state = await this.open(actor, id, input.expectedRevision);
    if (!this.access.can(actor, 'workflow:publish')) throw forbidden('Bạn không có quyền nâng cấp hồ sơ đang chạy');
    if (CLOSED.has(state.item.status)) throw conflict('CASE_CLOSED', 'Hồ sơ đã kết thúc không nâng cấp tại chỗ. Tạo hồ sơ điều chỉnh');
    if (state.item.status === 'IN_REVIEW') throw conflict('CASE_IN_REVIEW', 'Hồ sơ đang trong vòng duyệt. Thu hồi hoặc trả lại trước khi nâng cấp');
    if (frozenSteps(state.manifest, state.path).size) throw conflict('ALREADY_APPROVED', 'Hồ sơ đã có vòng duyệt đóng. Không thay cấu hình tại chỗ');
    const release = await this.prisma.wfRelease.findUnique({ where: { id: input.releaseId }, include: { workflow: true } });
    if (!release) throw notFound('Không tìm thấy bản phát hành');
    if (release.workflow.caseType !== state.item.caseType || release.workflow.workspace !== state.item.workspace || (release.workflow.projectId && release.workflow.projectId !== state.item.projectId)) throw invalid('RELEASE_MISMATCH', 'Bản phát hành không dùng được cho hồ sơ này');
    if (release.id === state.item.releaseId) throw conflict('ALREADY_ACTIVE', 'Hồ sơ đang dùng đúng bản này');
    const manifest = release.manifest as unknown as Manifest;
    const carried = this.carry(state.manifest.fields, manifest.fields, state.data, input.mapping);
    const data = hydrate(manifest.fields, { data: carried.data, project: state.context.project, source: state.context.source, author: state.context.author });
    const kept = new Set([...state.completed].filter((key) => own(manifest.steps, key)?.type === state.manifest.steps[key]?.type));
    let next = this.derive(state.item, { data, completed: kept, manifest });
    // Bước đã xong nhưng thiếu dữ liệu bắt buộc mới thì mở lại từ bước đó.
    const missing: Issue[] = [];
    for (const entry of next.path.trail.filter((item) => item.status === 'DONE')) {
      const issues = await this.stepIssues(next, manifest.steps[entry.key]);
      if (!issues.length) continue;
      missing.push(...issues);
      const keys = next.path.trail.map((item) => item.key);
      keys.slice(keys.indexOf(entry.key)).forEach((key) => kept.delete(key));
      next = this.derive(state.item, { data, completed: kept, manifest });
      break;
    }
    const gates = Object.values(manifest.steps).filter((step) => isGate(step));
    const noRecipient = (await Promise.all(gates.map(async (step) => ({ step, people: await this.access.candidates(step, state.item, manifest.policy.denySelfApproval) })))).filter((entry) => !entry.people.length).map((entry) => entry.step.title);
    const dropped = state.item.artifacts.filter((artifact) => !manifest.documents[artifact.code] && !own(manifest.fields, artifact.code) && !Object.values(manifest.steps).some((step) => step.attachments?.some((entry) => entry.code === artifact.code)));
    return { state, release, manifest, data, kept, next, lost: carried.lost, missing, noRecipient, dropped };
  }

  async upgradePreview(actor: Actor, id: string, input: { expectedRevision: number; releaseId: string; mapping?: Record<string, string> }) {
    const plan = await this.plan(actor, id, input);
    return {
      from: plan.state.item.release.version, to: plan.release.version, lost: plan.lost, missing: plan.missing, noRecipient: plan.noRecipient, reopened: [...plan.state.completed].filter((key) => !plan.kept.has(key)).map((key) => plan.state.manifest.steps[key]?.title || key),
      currentStep: plan.next.path.active ? plan.manifest.steps[plan.next.path.active].title : null, blocked: plan.next.path.blocked, droppedFiles: plan.dropped.map((artifact) => artifact.title),
      changedDocuments: Object.keys(plan.manifest.templates).filter((code) => plan.manifest.templates[code].sha256 !== plan.state.manifest.templates[code]?.sha256).map((code) => plan.manifest.documents[code].title),
    };
  }

  async upgrade(actor: Actor, id: string, input: { expectedRevision: number; releaseId: string; mapping?: Record<string, string>; acceptLost?: string[]; reason: string }) {
    const reason = requireText(input.reason, 'REASON_REQUIRED', 'Cần ghi lý do nâng cấp hồ sơ');
    const plan = await this.plan(actor, id, input);
    const refused = plan.lost.filter((item) => !input.acceptLost?.includes(item.fieldKey));
    if (refused.length) throw invalid('UPGRADE_DATA_LOSS', `Chưa ánh xạ được ${refused.length} giá trị: ${refused.map((item) => item.label).join(', ')}`, { issues: refused });
    if (plan.noRecipient.length) throw invalid('UPGRADE_NO_RECIPIENT', `Bản mới chưa có người xử lý bước: ${plan.noRecipient.join(', ')}`);
    if (plan.next.path.blocked) throw invalid(plan.next.path.blocked.code, plan.next.path.blocked.message);
    return this.commit(actor, plan.state, { action: 'UPGRADE', reason, data: plan.data, completed: plan.kept, releaseId: plan.release.id, supersede: plan.dropped.map((artifact) => artifact.code), payload: { fromReleaseId: plan.state.item.releaseId, toReleaseId: plan.release.id, lost: plan.lost.map((item) => item.fieldKey) } });
  }

  // ── Chạy song song để đối chiếu ──
  /** Dựng văn bản cũ bằng quy trình mới rồi so chữ. Chỉ đọc: không lưu tệp, không tạo hồ sơ. */
  async shadow(actor: Actor, documentId: string, releaseId: string, legacyDocx: (id: string) => Promise<Buffer>) {
    this.access.require(actor, 'workflow:publish');
    const document = await this.prisma.document.findUnique({ where: { id: documentId } });
    if (!document || !['TT_DUTOAN', 'QD_DUTOAN', 'TT_KHLCNT', 'QD_KHLCNT'].includes(document.type)) throw notFound('Không tìm thấy văn bản để đối chiếu');
    if (document.projectId) await this.access.requireProject(actor, document.projectId);
    if (!(await this.access.readableSources(actor, [{ id: document.id, kind: 'LEGACY', type: document.type }])).length) throw notFound('Không tìm thấy văn bản để đối chiếu');
    const release = await this.prisma.wfRelease.findUnique({ where: { id: releaseId } });
    if (!release) throw notFound('Không tìm thấy bản phát hành');
    const manifest = release.manifest as unknown as Manifest;
    if (!(await this.config.flag('SHADOW', manifest.workspace, document.projectId, manifest.caseType))) throw forbidden('Chế độ chạy song song chưa được mở cho phạm vi này', 'FEATURE_OFF');
    const kind = document.type.startsWith('TT_') ? 'PROPOSAL' : 'DECISION';
    const target = Object.values(manifest.documents).find((entry) => entry.kind === kind);
    if (!target || manifest.caseType !== (document.type.endsWith('DUTOAN') ? 'ESTIMATE' : 'PLAN')) throw invalid('RELEASE_MISMATCH', 'Bản phát hành không cùng loại hồ sơ');
    const source = this.legacy.fromDocument(document, `LEGACY_${document.type}`);
    const project = document.projectId ? await this.prisma.project.findUnique({ where: { id: document.projectId } }) : null;
    const seed: Data = {};
    for (const [key, field] of Object.entries(manifest.exports)) if (source[key] !== undefined && source[key] !== null) seed[field] = source[key];
    const raw = document.data as Data;
    for (const field of Object.values(manifest.fields)) if (field.source.kind === 'INPUT' && seed[field.key] === undefined) {
      const name = [field.key, ...(field.aliases || [])].find((alias) => raw[alias] !== undefined && raw[alias] !== '');
      const value = name ? normalizeValue(field, raw[name]) : null;
      if (value && !value.error) seed[field.key] = value.value;
    }
    const context: EvalContext = { data: {}, project: project && { tenDuAn: project.tenDuAn, procurementType: project.procurementType }, source, author: {} };
    context.data = hydrate(manifest.fields, { ...context, data: seed });
    const template = manifest.templates[target.code];
    const relaxed: DocumentDef = { ...target, bindings: { byName: Object.fromEntries(Object.entries(target.bindings.byName).map(([key, value]) => [key, { ...value, allowBlank: true }])), byOccurrence: Object.fromEntries(Object.entries(target.bindings.byOccurrence || {}).map(([key, value]) => [key, { ...value, allowBlank: true }])) } };
    const [legacy, rendered] = await Promise.all([
      legacyDocx(documentId), this.store.template(template.objectPath, template.sha256).then((buffer) => renderTemplate({ template: buffer, expectedSha256: template.sha256, document: relaxed, fields: manifest.fields, context }).buffer),
    ]);
    const clean = (lines: string[]) => lines.filter((line) => line && !line.includes('KHAI_TOAN_SLOT'));
    const differences = diffLines(clean(documentText(legacy)), clean(documentText(rendered)));
    return { documentId, releaseId, target: target.title, identical: !differences.length, differences, note: 'So chữ theo đoạn, chưa phải kết luận về bố cục trang in' };
  }

  /** Các gói đã duyệt của dự án, dùng khi gán quy trình cho đúng một gói. */
  async packages(actor: Actor, projectId: string) {
    this.access.require(actor, 'workflow:publish');
    return (await this.legacy.list(['PLAN', 'LEGACY_QD_KHLCNT'], projectId)).flatMap((source) => (source.packages || []).map((row: any) => ({ key: `${source.id}:${row.id}`, title: `${source.title} · ${row.ten}` })));
  }
}
export type { Workspace };
