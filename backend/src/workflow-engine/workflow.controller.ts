import { Body, Controller, Delete, Get, Headers, HttpCode, Param, Patch, Post, Put, Query, Request, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { DocumentsService } from '../documents/documents.service';
import { convertDocxToPdf } from '../utils/docx-to-pdf';
import { DOCX_MIME } from './docx/docx-package';
import { WorkflowAccess } from './services/access.service';
import { WorkflowCasesService } from './services/cases.service';
import { Actor, badRequest } from './services/common';
import { WorkflowConfigService } from './services/config.service';

const MB = 1024 * 1024;
const object = (value: any): any => { if (!value || typeof value !== 'object' || Array.isArray(value)) throw badRequest('BODY_INVALID', 'Dữ liệu gửi lên không hợp lệ'); return value; };
const revision = (header: string | undefined, body: any): number => Number((header || '').replace(/^W\//, '').replace(/"/g, '') || body?.expectedRevision);
const requireFile = (file: any) => {
  if (!file?.buffer) throw badRequest('FILE_REQUIRED', 'Chưa chọn tệp');
  // Trình duyệt gửi tên tệp UTF-8 nhưng multer đọc theo latin1.
  return { buffer: file.buffer as Buffer, originalname: Buffer.from(file.originalname, 'latin1').toString('utf8') };
};

async function send(res: Response, file: { buffer: Buffer; fileName: string; mime?: string; sha256?: string }, format?: string) {
  const docx = (file.mime || DOCX_MIME) === DOCX_MIME;
  const pdf = format === 'pdf' && docx;
  const body = pdf ? await convertDocxToPdf(file.buffer) : file.buffer;
  const name = pdf ? file.fileName.replace(/\.docx$/i, '.pdf') : file.fileName;
  res.set({
    'Content-Type': pdf ? 'application/pdf' : file.mime || DOCX_MIME, 'Content-Length': String(body.length), 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
    'Content-Disposition': `${format === 'pdf' ? 'inline' : 'attachment'}; filename="tai-lieu"; filename*=UTF-8''${encodeURIComponent(name)}`, ...(file.sha256 && !pdf ? { 'X-Content-SHA256': file.sha256 } : {}),
  });
  res.end(body);
}

@Controller('v2/admin')
@UseGuards(JwtAuthGuard)
export class WorkflowAdminController {
  constructor(private readonly config: WorkflowConfigService, private readonly cases: WorkflowCasesService, private readonly access: WorkflowAccess, private readonly documents: DocumentsService) {}

  private async actor(req: any): Promise<Actor> {
    const actor = await this.access.actor(req.user.sub);
    await this.config.requireAdminUi(actor);
    return actor;
  }

  @Get('templates') async templates(@Request() req: any) { return this.config.listTemplates(await this.actor(req)); }
  @Post('templates') @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 20 * MB } }))
  async createTemplate(@Request() req: any, @Body() body: any, @UploadedFile() file: any) { return this.config.uploadTemplate(await this.actor(req), { code: body?.code, title: body?.title, note: body?.note }, requireFile(file)); }
  @Post('templates/inspect') @HttpCode(200) @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 20 * MB } }))
  async inspectTemplate(@Request() req: any, @UploadedFile() file: any) { return this.config.inspectTemplate(await this.actor(req), requireFile(file)); }
  @Post('templates/:id/versions') @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 20 * MB } }))
  async createVersion(@Request() req: any, @Param('id') id: string, @Body() body: any, @UploadedFile() file: any) { return this.config.uploadTemplate(await this.actor(req), { templateId: id, note: body?.note }, requireFile(file)); }
  @Get('template-versions/:id/analysis') async analysis(@Request() req: any, @Param('id') id: string) { const { objectPath, ...version } = await this.config.templateVersion(await this.actor(req), id); return version; }
  @Get('template-versions/:id/file') async templateFile(@Request() req: any, @Param('id') id: string, @Query('format') format: string, @Res() res: Response) { await send(res, await this.config.templateFile(await this.actor(req), id), format); }
  @Get('template-versions/:id/compare/:other') async compareTemplates(@Request() req: any, @Param('id') id: string, @Param('other') other: string) { return this.config.compareTemplates(await this.actor(req), id, other); }

  @Get('template-versions/:id/content') async templateContent(@Request() req: any, @Param('id') id: string) { return this.config.templateContent(await this.actor(req), id); }
  @Post('template-versions/:id/edit') @HttpCode(200) async editTemplate(@Request() req: any, @Param('id') id: string, @Body() body: any) { return this.config.editTemplate(await this.actor(req), id, object(body)); }
  @Patch('templates/:id') async updateTemplate(@Request() req: any, @Param('id') id: string, @Body() body: any) { return this.config.updateTemplate(await this.actor(req), id, object(body)); }


  @Get('directory') async directory(@Request() req: any) { return this.config.directoryList(await this.actor(req)); }
  @Get('projects/:id/packages') async packages(@Request() req: any, @Param('id') id: string) { return this.cases.packages(await this.actor(req), id); }

  @Get('fields') async fields(@Request() req: any) { return this.config.listFields(await this.actor(req)); }
  @Put('fields') async saveField(@Request() req: any, @Body() body: any) { return this.config.saveField(await this.actor(req), object(body).definition, body.expectedVersion); }

  @Get('presets') async presets(@Request() req: any) { return this.config.listPresets(await this.actor(req)); }
  @Post('presets/import') @HttpCode(200) async importPresets(@Request() req: any, @Body() body: any) { return this.config.importPresets(await this.actor(req), object(body)); }

  @Post('short-flow/enable') @HttpCode(200) async enableShortFlow(@Request() req: any) { return this.config.enableShortFlow(await this.actor(req)); }

  @Get('flows') async flows(@Request() req: any) { return this.config.flows(await this.actor(req)); }
  @Post('flows/:code/enable') @HttpCode(200) async enableFlow(@Request() req: any, @Param('code') code: string, @Body() body: any) { return this.config.enableFlow(await this.actor(req), code, object(body)); }
  @Post('flows/:code/disable') @HttpCode(200) async disableFlow(@Request() req: any, @Param('code') code: string, @Body() body: any) { return this.config.disableFlow(await this.actor(req), code, object(body).reason); }

  @Get('workflows') async workflows(@Request() req: any, @Query('projectId') projectId?: string) { return this.config.listWorkflows(await this.actor(req), projectId); }
  @Post('workflows') async createWorkflow(@Request() req: any, @Body() body: any) { return this.config.createWorkflow(await this.actor(req), object(body)); }
  @Get('workflows/:id') async workflow(@Request() req: any, @Param('id') id: string) { return { ...(await this.config.getWorkflow(await this.actor(req), id)), releasedFields: await this.config.releasedFields(id) }; }
  @Patch('workflows/:id') async updateWorkflow(@Request() req: any, @Param('id') id: string, @Body() body: any) { return this.config.updateWorkflow(await this.actor(req), id, object(body)); }
  @Post('workflows/:id/copy') async copyWorkflow(@Request() req: any, @Param('id') id: string, @Body() body: any) { return this.config.copyWorkflow(await this.actor(req), id, object(body)); }
  @Delete('workflows/:id') async deleteWorkflow(@Request() req: any, @Param('id') id: string) { return this.config.deleteWorkflow(await this.actor(req), id); }
  @Put('workflows/:id/draft') async saveDraft(@Request() req: any, @Param('id') id: string, @Body() body: any, @Headers('if-match') match?: string) { return this.config.saveDraft(await this.actor(req), id, revision(match, object(body)), body.draft); }
  @Post('workflows/:id/validate') @HttpCode(200) async validate(@Request() req: any, @Param('id') id: string) { return this.config.validate(await this.actor(req), id); }
  @Post('workflows/:id/simulate') @HttpCode(200) async simulate(@Request() req: any, @Param('id') id: string, @Body() body: any) { return this.config.simulate(await this.actor(req), id, object(body)); }
  @Post('workflows/:id/preview') @HttpCode(200) async preview(@Request() req: any, @Param('id') id: string, @Body() body: any, @Query('format') format: string, @Res() res: Response) { await send(res, await this.config.previewDocument(await this.actor(req), id, object(body)), format); }
  @Post('workflows/:id/attach-template') @HttpCode(200) async attachTemplate(@Request() req: any, @Param('id') id: string, @Body() body: any, @Headers('if-match') match?: string) { return this.config.attachTemplate(await this.actor(req), id, { ...object(body), expectedRevision: revision(match, body) }); }
  @Post('workflows/:id/apply') @HttpCode(200) async apply(@Request() req: any, @Param('id') id: string, @Body() body: any, @Headers('if-match') match?: string) { return this.config.applyWorkflow(await this.actor(req), id, { note: object(body).note, expectedRevision: revision(match, body) }); }
  @Post('workflows/:id/repair-templates') @HttpCode(200) async repair(@Request() req: any, @Param('id') id: string) { return this.config.repairTemplates(await this.actor(req), id); }
  @Get('workflows/:id/history') async history(@Request() req: any, @Param('id') id: string) { return this.config.history(await this.actor(req), id); }
  @Post('workflows/:id/restore') @HttpCode(200) async restore(@Request() req: any, @Param('id') id: string, @Body() body: any, @Headers('if-match') match?: string) { return this.config.restoreDraft(await this.actor(req), id, { eventId: String(object(body).eventId), expectedRevision: revision(match, body) }); }
  @Get('workflows/:id/upstream') async upstream(@Request() req: any, @Param('id') id: string, @Query('releaseId') releaseId?: string) { return this.config.upstreamDiff(await this.actor(req), id, releaseId); }
  @Post('workflows/:id/merge') @HttpCode(200) async merge(@Request() req: any, @Param('id') id: string, @Body() body: any, @Headers('if-match') match?: string) { return this.config.mergeUpstream(await this.actor(req), id, { ...object(body), expectedRevision: revision(match, body) }); }

  @Post('releases') async publish(@Request() req: any, @Body() body: any, @Headers('if-match') match?: string) { return this.config.publish(await this.actor(req), String(object(body).workflowId), { note: body.note, expectedRevision: revision(match, body) }); }
  @Get('releases/:id') async release(@Request() req: any, @Param('id') id: string) { return this.config.getRelease(await this.actor(req), id); }
  @Get('releases/:id/compare/:other') async compare(@Request() req: any, @Param('id') id: string, @Param('other') other: string) { return this.config.compareReleases(await this.actor(req), id, other); }
  @Post('releases/:id/activate') async activate(@Request() req: any, @Param('id') id: string, @Body() body: any) { return this.config.activate(await this.actor(req), { ...object(body), releaseId: id }); }
  @Get('activations') async activations(@Request() req: any) { return this.config.listActivations(await this.actor(req)); }
  @Post('activations/:id/end') @HttpCode(200) async endActivation(@Request() req: any, @Param('id') id: string, @Body() body: any) { return this.config.endActivation(await this.actor(req), id, object(body).reason); }
  @Get('flags') async flags(@Request() req: any) { return this.config.listFlags(await this.actor(req)); }
  @Put('flags') async setFlag(@Request() req: any, @Body() body: any) { return this.config.setFlag(await this.actor(req), object(body)); }
  @Post('shadow') @HttpCode(200) async shadow(@Request() req: any, @Body() body: any) { return this.cases.shadow(await this.actor(req), String(object(body).documentId), String(body.releaseId), (id) => this.documents.generateDocx(id)); }
}

@Controller('v2')
@UseGuards(JwtAuthGuard)
export class WorkflowCasesController {
  constructor(private readonly cases: WorkflowCasesService, private readonly config: WorkflowConfigService, private readonly access: WorkflowAccess) {}

  private actor(req: any): Promise<Actor> { return this.access.actor(req.user.sub); }

  @Get('capabilities') async capabilities(@Request() req: any) { return this.config.capabilities(await this.actor(req)); }
  @Get('case-options') async options(@Request() req: any, @Query('projectId') projectId?: string) { return this.cases.options(await this.actor(req), projectId || undefined); }
  @Get('cases') async list(@Request() req: any, @Query() query: any) { return this.cases.list(await this.actor(req), Object.fromEntries(Object.entries(query).filter(([, value]) => typeof value === 'string'))); }
  @Post('cases') async create(@Request() req: any, @Body() body: any, @Headers('idempotency-key') key: string) { return this.cases.create(await this.actor(req), key, object(body)); }
  @Get('cases/:id/current') async current(@Request() req: any, @Param('id') id: string) { return this.cases.current(await this.actor(req), id); }
  @Get('cases/:id/history') async history(@Request() req: any, @Param('id') id: string) { return this.cases.history(await this.actor(req), id); }
  @Get('cases/:id/recipients') async recipients(@Request() req: any, @Param('id') id: string, @Query('stepKey') stepKey: string) { return this.cases.recipients(await this.actor(req), id, stepKey); }
  @Patch('cases/:id/data') async save(@Request() req: any, @Param('id') id: string, @Body() body: any, @Headers('if-match') match?: string) { return this.cases.saveData(await this.actor(req), id, { changes: object(body).changes, expectedRevision: revision(match, body) }); }
  @Post('cases/:id/render') @HttpCode(200) async render(@Request() req: any, @Param('id') id: string, @Body() body: any, @Headers('if-match') match?: string) { return this.cases.render(await this.actor(req), id, { stepKey: object(body).stepKey, resetCode: body.resetCode, expectedRevision: revision(match, body) }); }
  @Get('cases/:id/preview/:code') async preview(@Request() req: any, @Param('id') id: string, @Param('code') code: string, @Query('format') format: string, @Res() res: Response) { await send(res, await this.cases.preview(await this.actor(req), id, code), format); }
  @Post('cases/:id/live/:code') @HttpCode(200) async live(@Request() req: any, @Param('id') id: string, @Param('code') code: string, @Body() body: any) { return this.cases.live(await this.actor(req), id, code, object(body).changes || {}); }
  @Post('cases/:id/files/:code') @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 50 * MB } }))
  async upload(@Request() req: any, @Param('id') id: string, @Param('code') code: string, @Body() body: any, @UploadedFile() file: any, @Headers('if-match') match?: string) { return this.cases.upload(await this.actor(req), id, { code, expectedRevision: revision(match, body) }, requireFile(file)); }
  @Get('cases/:id/files/:artifactId/content') async content(@Request() req: any, @Param('id') id: string, @Param('artifactId') artifactId: string) { return this.cases.fileContent(await this.actor(req), id, artifactId); }
  @Post('cases/:id/files/:artifactId/edit') @HttpCode(200) async edit(@Request() req: any, @Param('id') id: string, @Param('artifactId') artifactId: string, @Body() body: any, @Headers('if-match') match?: string) { return this.cases.editFile(await this.actor(req), id, { artifactId, edits: object(body).edits, note: body.note, expectedRevision: revision(match, body) }); }
  @Delete('cases/:id/files/:artifactId') async detach(@Request() req: any, @Param('id') id: string, @Param('artifactId') artifactId: string, @Query('reason') reason: string, @Headers('if-match') match?: string) { return this.cases.removeAttachment(await this.actor(req), id, { artifactId, reason, expectedRevision: revision(match, null) }); }
  @Post('cases/:id/actions') @HttpCode(200) async act(@Request() req: any, @Param('id') id: string, @Body() body: any, @Headers('idempotency-key') key: string, @Headers('if-match') match?: string) { return this.cases.act(await this.actor(req), id, key, { ...object(body), expectedRevision: revision(match, body) }); }
  @Post('cases/:id/resync') @HttpCode(200) async resync(@Request() req: any, @Param('id') id: string, @Body() body: any, @Headers('if-match') match?: string) { return this.cases.resync(await this.actor(req), id, { ...object(body), expectedRevision: revision(match, body) }); }
  @Post('cases/:id/upgrade/preview') @HttpCode(200) async upgradePreview(@Request() req: any, @Param('id') id: string, @Body() body: any, @Headers('if-match') match?: string) { return this.cases.upgradePreview(await this.actor(req), id, { ...object(body), expectedRevision: revision(match, body) }); }
  @Post('cases/:id/upgrade') @HttpCode(200) async upgrade(@Request() req: any, @Param('id') id: string, @Body() body: any, @Headers('if-match') match?: string) { return this.cases.upgrade(await this.actor(req), id, { ...object(body), expectedRevision: revision(match, body) }); }
  @Get('artifacts/:id/download') async download(@Request() req: any, @Param('id') id: string, @Query('format') format: string, @Res() res: Response) { await send(res, await this.cases.download(await this.actor(req), id), format); }
}
