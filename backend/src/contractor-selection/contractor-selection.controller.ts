import {
  BadRequestException, Controller, Get, Post, Param, Body, Res, UseGuards, Request,
  UseInterceptors, UploadedFile, Query,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Response } from 'express';
import { IsString, IsNumber, IsObject, IsOptional } from 'class-validator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Public } from '../auth/public.decorator';
import { ApprovalRequestStatus, ApprovalTargetType } from '@prisma/client';
import { RequirePermissions } from '../auth/permissions.decorator';
import { PermissionsGuard } from '../auth/permissions.guard';
import { ContractorSelectionService } from './contractor-selection.service';
import { ApprovalGuard } from '../approvals/approval.guard';
import { ApprovalsService } from '../approvals/approvals.service';
import { convertDocxToPdf } from '../utils/docx-to-pdf';
import { placeholderSources } from '../utils/docx-template-renderer';
import { withFieldMarks } from '../utils/field-marks';
import { toLivePreview } from '../workflow-engine/docx/live-preview';
import * as JSZip from 'jszip';

class CreateSelectionDto {
  @IsString() qdKhlcntId: string;
  @IsOptional() @IsNumber() goiThauIndex?: number;
  @IsOptional() @IsString() packageId?: string;
  @IsOptional() @IsString() projectId?: string;
}

class UpdateStepDto {
  @IsObject() data: any;
}

class ApprovalDto {
  @IsOptional() @IsString() comment?: string;
  @IsOptional() @IsString() approverId?: string;
}

class UploadDto {
  @IsOptional() @IsString() ghiChu?: string;
}

export function decodeMultipartFilename(originalName: string): string {
  const decoded = Buffer.from(originalName, 'latin1').toString('utf8');
  return (
    decoded.includes('\uFFFD') ? originalName : decoded
  ).normalize('NFC');
}

@Controller('contractor-selection')
@UseGuards(JwtAuthGuard, PermissionsGuard)
@RequirePermissions(
  'feature:book-procurement',
  'feature:equipment-procurement',
)
export class ContractorSelectionController {
  constructor(
    private readonly svc: ContractorSelectionService,
    private readonly approvals: ApprovalsService,
  ) { }

  // ====================== LIST ENDPOINTS ======================

  /** List all LCNT processes */
  @Get()
  async getAllSelections(@Request() req: any, @Query('projectId') projectId?: string) {
    return this.svc.getAllSelections(req.user.sub, projectId);
  }

  @Get('approved-qd')
  async getApprovedQD(@Request() req: any, @Query('projectId') projectId?: string) {
    return this.svc.getApprovedQDKHLCNT(req.user.sub, projectId);
  }

  @Get('contracts')
  async getCompletedContracts(@Request() req: any, @Query('projectId') projectId?: string) {
    return this.svc.getCompletedContracts(req.user.sub, projectId);
  }

  /** Steps pending approval - requires canApprove=true or ADMIN */
  @Get('pending-approvals')
  @UseGuards(ApprovalGuard)
  async getPendingApprovals(@Request() req: any) {
    return this.approvals.list(req.user.sub, {
      status: ApprovalRequestStatus.PENDING,
      targetType: ApprovalTargetType.PROCUREMENT_STEP,
      page: 1,
      limit: 100,
    });
  }

  // ====================== CRUD ======================

  @Post()
  async create(@Body() dto: CreateSelectionDto, @Request() req: any) {
    return this.svc.createSelection(
      req.user.sub,
      dto.qdKhlcntId,
      dto.goiThauIndex,
      dto.projectId,
      dto.packageId,
    );
  }

  @Get(':id')
  async getSelection(@Param('id') id: string, @Request() req: any) {
    return this.svc.getSelection(id, req.user.sub);
  }

  @Get('step/:stepId')
  async getStep(@Param('stepId') stepId: string, @Request() req: any) {
    return this.svc.getStep(stepId, req.user.sub);
  }

  @Get('by-qd/:qdKhlcntId')
  async getByQD(@Param('qdKhlcntId') qdKhlcntId: string, @Request() req: any, @Query('projectId') projectId?: string) {
    return this.svc.getSelectionsByQD(req.user.sub, qdKhlcntId, projectId);
  }

  // ====================== STEP DATA ======================

  /** Get auto-fill data for a step from previous completed steps */
  @Get('step/:stepId/auto-fill')
  async getAutoFill(@Param('stepId') stepId: string, @Request() req: any) {
    return this.svc.getAutoFillDataForStep(stepId, req.user.sub);
  }

  /** Read the placeholders directly from the DOCX used by this step. */
  @Get('step/:stepId/template-fields')
  async getTemplateFields(@Param('stepId') stepId: string, @Request() req: any) {
    return this.svc.getTemplateFieldsForStep(stepId, req.user.sub);
  }

  @Post('step/:stepId/update')
  async updateStep(@Param('stepId') stepId: string, @Body() dto: UpdateStepDto, @Request() req: any) {
    return this.svc.updateStepData(stepId, dto.data, req.user.sub);
  }

  // ====================== APPROVAL WORKFLOW ======================

  /** Request approval for a step - anyone can submit for approval */
  @Post('step/:stepId/request-approval')
  async requestApproval(
    @Param('stepId') stepId: string,
    @Body() dto: ApprovalDto,
    @Request() req: any,
  ) {
    if (!dto.approverId) {
      throw new BadRequestException('Vui lòng chọn người phê duyệt');
    }
    return this.approvals.submit(req.user.sub, {
      targetType: ApprovalTargetType.PROCUREMENT_STEP,
      targetId: stepId,
      approverId: dto.approverId,
      comment: dto.comment,
    });
  }

  /** Approve a step - requires canApprove=true or ADMIN role */
  @Post('step/:stepId/approve')
  async approveStep(
    @Param('stepId') stepId: string,
    @Body() dto: ApprovalDto,
    @Request() req: any,
  ) {
    return this.approvals.approveTarget(
      ApprovalTargetType.PROCUREMENT_STEP,
      stepId,
      req.user.sub,
      dto.comment,
    );
  }

  /** Reject a step - requires canApprove=true or ADMIN role */
  @Post('step/:stepId/reject')
  async rejectStep(
    @Param('stepId') stepId: string,
    @Body() dto: ApprovalDto,
    @Request() req: any,
  ) {
    return this.approvals.rejectTarget(
      ApprovalTargetType.PROCUREMENT_STEP,
      stepId,
      req.user.sub,
      dto.comment || '',
    );
  }

  // ====================== STEP COMPLETION ======================

  @Post(':id/set-package-type')
  async setPackageType(
    @Param('id') id: string,
    @Body() body: { contractPackageType: string },
    @Request() req: any,
  ) {
    return this.svc.setContractPackageType(
      id,
      body.contractPackageType,
      req.user.sub,
    );
  }

  @Post('step/:stepId/complete')
  async completeStep(@Param('stepId') stepId: string, @Request() req: any) {
    return this.svc.completeStep(stepId, req.user.sub);
  }

  @Post('step/:stepId/reopen')
  async reopenStep(@Param('stepId') stepId: string, @Request() req: any) {
    return this.svc.reopenStep(stepId, req.user.sub);
  }

  // ====================== DOCX ======================

  @Get('step/:stepId/download')
  async downloadStepDocx(@Param('stepId') stepId: string, @Request() req: any, @Res() res: Response) {
    const step = await this.svc.getStep(stepId, req.user.sub);
    const filename = this.svc.getStepDocFilename(step.stepKey, step.contractorSelection?.tenGoiThau || 'document') + '.docx';
    const buffer = await this.svc.generateStepDocx(stepId, undefined, req.user.sub);
    const encoded = encodeURIComponent(filename);
    res.set({
      'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'Content-Disposition': `attachment; filename="${encoded}"; filename*=UTF-8''${encoded}`,
      'Content-Length': buffer.length,
    });
    res.end(buffer);
  }

  @Post('step/:stepId/generate-docx')
  async generateAndSaveDocx(
    @Param('stepId') stepId: string,
    @Request() req: any,
  ) {
    const objectName = await this.svc.generateAndSaveDocx(
      stepId,
      req.user.sub,
    );
    const url = await this.svc.getFileUrl(objectName);
    return { objectName, url };
  }

  @Get('step/:stepId/download-pdf')
  async downloadStepPdf(@Param('stepId') stepId: string, @Request() req: any, @Res() res: Response) {
    const step = await this.svc.getStep(stepId, req.user.sub);
    const filename = this.svc.getStepDocFilename(step.stepKey, step.contractorSelection?.tenGoiThau || 'document') + '.pdf';
    const docxBuffer = await this.svc.generateStepDocx(stepId, undefined, req.user.sub);
    const pdfBuffer = await convertDocxToPdf(docxBuffer);
    const encoded = encodeURIComponent(filename);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${encoded}"; filename*=UTF-8''${encoded}`,
      'Content-Length': pdfBuffer.length,
    });
    res.end(pdfBuffer);
  }

  @Post('step/:stepId/preview-live')
  async previewStepLive(
    @Param('stepId') stepId: string,
    @Body() dto: UpdateStepDto,
    @Request() req: any,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.set('Cache-Control', 'no-store, max-age=0');
    return toLivePreview(await withFieldMarks(() => this.svc.generateStepDocx(stepId, dto.data, req.user.sub)), placeholderSources);
  }

  @Post('step/:stepId/preview-pdf')
  async previewStepPdf(
    @Param('stepId') stepId: string,
    @Body() dto: UpdateStepDto,
    @Request() req: any,
    @Res() res: Response,
  ) {
    const docxBuffer = await this.svc.generateStepDocx(stepId, dto.data, req.user.sub);
    const pdfBuffer = await convertDocxToPdf(docxBuffer);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': 'inline; filename="preview.pdf"',
      'Content-Length': pdfBuffer.length,
      'Cache-Control': 'no-store, max-age=0',
    });
    res.end(pdfBuffer);
  }

  // ====================== ZIP DOWNLOAD ======================

  /** List all downloadable files for a selection (preview before ZIP download) */
  @Get(':id/zip-preview')
  async zipPreview(@Param('id') id: string, @Request() req: any) {
    return this.svc.getZipFileList(id, req.user.sub);
  }

  /** Download all DOCX files for a selection as ZIP */
  @Get(':id/download-zip')
  async downloadZip(@Param('id') id: string, @Request() req: any, @Res() res: Response) {
    const { files, zipName } = await this.svc.getZipFileList(id, req.user.sub);
    const zip = new JSZip();
    for (const f of files) {
      try {
        if (f.source === 'generate') {
          const buffer = await this.svc.generateStepDocx(f.stepId, undefined, req.user.sub);
          zip.file(f.filename, buffer);
        } else if (f.source === 'minio' && f.objectPath) {
          const buffer = await this.svc.downloadFile(f.objectPath);
          zip.file(f.filename, buffer);
        }
      } catch { /* skip files that fail */ }
    }
    const zipBuffer = await zip.generateAsync({ type: 'nodebuffer' });
    const encoded = encodeURIComponent(zipName);
    res.set({
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="${encoded}"; filename*=UTF-8''${encoded}`,
      'Content-Length': zipBuffer.length,
    });
    res.end(zipBuffer);
  }

  // ====================== FILE UPLOAD ======================

  @Post('step/:stepId/upload')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 50 * 1024 * 1024 } }))
  async uploadAttachment(
    @Param('stepId') stepId: string,
    @UploadedFile() file: Express.Multer.File,
    @Body() dto: UploadDto,
    @Request() req: any,
  ) {
    if (!file) throw new Error('No file uploaded');
    const originalname = decodeMultipartFilename(file.originalname);
    const objectName = await this.svc.uploadAttachment(stepId, {
      buffer: file.buffer,
      originalname,
      mimetype: file.mimetype,
      ghiChu: dto.ghiChu,
    }, req.user.sub);
    const url = await this.svc.getFileUrl(objectName);
    return { objectName, url };
  }

  @Post('step/:stepId/delete-attachment')
  async deleteAttachment(
    @Param('stepId') stepId: string,
    @Body() body: { path: string },
    @Request() req: any,
  ) {
    await this.svc.deleteAttachment(stepId, body.path, req.user.sub);
    return { success: true };
  }

  // ====================== FILE SERVING ======================

  @Get('file/url')
  async getFileUrl(@Query('path') objectPath: string, @Request() req: any) {
    await this.svc.assertAttachmentAccess(objectPath, req.user.sub);
    const url = await this.svc.getFileUrl(objectPath);
    return { url };
  }

  @Get('file/onlyoffice-config')
  async getOnlyofficeConfig(@Query('path') objectPath: string, @Request() req: any) {
    await this.svc.assertAttachmentAccess(objectPath, req.user.sub);
    return this.svc.getOnlyofficeConfigForFile(objectPath);
  }

  @Public()
  @Get('file/download-public')
  async downloadPublic(@Query('token') token: string, @Res() res: Response) {
    const objectPath = this.svc.verifyFileDownloadToken(token);
    const buffer = await this.svc.downloadFile(objectPath);
    const filename = objectPath.split('/').pop() || 'file';
    const ext = filename.split('.').pop()?.toLowerCase() || 'bin';
    const mimeTypes: Record<string, string> = {
      docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      doc: 'application/msword',
      pdf: 'application/pdf',
      xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      xls: 'application/vnd.ms-excel',
      jpg: 'image/jpeg',
      jpeg: 'image/jpeg',
      png: 'image/png',
    };
    const safeFilename = encodeURIComponent(filename);
    res.set({
      'Content-Type': mimeTypes[ext] || 'application/octet-stream',
      'Content-Disposition': `attachment; filename="${safeFilename}"; filename*=UTF-8''${safeFilename}`,
      'Content-Length': buffer.length,
    });
    res.end(buffer);
  }
}
