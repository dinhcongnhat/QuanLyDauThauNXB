import {
  Controller, Get, Post, Param, Body, Res, Query, UseGuards,
  Request, UseInterceptors, UploadedFile,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Response } from 'express';
import { IsString, IsObject, IsOptional } from 'class-validator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Public } from '../auth/public.decorator';
import { PermissionsGuard } from '../auth/permissions.guard';
import { RequirePermissions } from '../auth/permissions.decorator';
import { PaymentService } from './payment.service';
import { convertDocxToPdf } from '../utils/docx-to-pdf';
import { placeholderSources } from '../utils/docx-template-renderer';
import { withFieldMarks } from '../utils/field-marks';
import { toLivePreview } from '../workflow-engine/docx/live-preview';
import * as JSZip from 'jszip';

class CreatePaymentDto {
  @IsString() contractorSelectionId: string;
  @IsOptional() @IsString() projectId?: string;
}

class UpdateStepDto {
  @IsObject() data: any;
}

@Controller('payment')
@UseGuards(JwtAuthGuard, PermissionsGuard)
@RequirePermissions(
  'feature:book-procurement',
  'feature:equipment-procurement',
)
export class PaymentController {
  constructor(private readonly svc: PaymentService) { }

  // ====================== LIST ======================

  @Get()
  async getAll(@Request() req: any, @Query('projectId') projectId?: string) {
    return this.svc.getAllPayments(req.user.sub, projectId);
  }

  @Get('search')
  async search(@Request() req: any, @Query('q') query: string, @Query('projectId') projectId?: string) {
    return this.svc.searchByContractNumber(req.user.sub, query || '', projectId);
  }

  @Get('contracts/search')
  async searchCompletedContracts(
    @Request() req: any,
    @Query('q') query?: string,
    @Query('projectId') projectId?: string,
  ) {
    return this.svc.getCompletedContractsForPayment(req.user.sub, projectId, query);
  }

  @Get('contracts')
  async getContracts(
    @Request() req: any,
    @Query('projectId') projectId?: string,
    @Query('q') query?: string,
  ) {
    return this.svc.getCompletedContractsForPayment(req.user.sub, projectId, query);
  }

  @Get('step/:stepId')
  async getStep(@Param('stepId') stepId: string, @Request() req: any) {
    return this.svc.getPaymentStep(stepId, req.user.sub);
  }

  @Get(':id')
  async getPayment(@Param('id') id: string, @Request() req: any) {
    return this.svc.getPayment(id, req.user.sub);
  }

  // ====================== CREATE ======================

  @Post()
  async create(@Body() dto: CreatePaymentDto, @Request() req: any) {
    return this.svc.createPayment(req.user.sub, dto.contractorSelectionId, dto.projectId);
  }

  // ====================== STEP DATA ======================

  @Get('step/:stepId/auto-fill')
  async getAutoFill(@Param('stepId') stepId: string, @Request() req: any) {
    await this.svc.getPaymentStep(stepId, req.user.sub);
    return this.svc.getAutoFillForStep(stepId);
  }

  @Get('step/:stepId/template-fields')
  async getTemplateFields(@Param('stepId') stepId: string, @Request() req: any) {
    await this.svc.getPaymentStep(stepId, req.user.sub);
    return this.svc.getTemplateFieldsForStep(stepId);
  }

  @Post('step/:stepId/update')
  async updateStep(@Param('stepId') stepId: string, @Body() dto: UpdateStepDto, @Request() req: any) {
    return this.svc.updateStepData(stepId, dto.data, req.user.sub);
  }

  // ====================== STEP COMPLETION ======================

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
    const step = await this.svc.getPaymentStep(stepId, req.user.sub);
    const tenGoiThau = step.payment?.contractorSelection?.tenGoiThau || 'document';
    const filename = `${step.title} - ${tenGoiThau}.docx`;
    const buffer = await this.svc.generateStepDocx(stepId);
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
    const step = await this.svc.getPaymentStep(stepId, req.user.sub);
    const tenGoiThau = step.payment?.contractorSelection?.tenGoiThau || 'document';
    const filename = `${step.title} - ${tenGoiThau}.pdf`;
    const docxBuffer = await this.svc.generateStepDocx(stepId);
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
    await this.svc.getPaymentStep(stepId, req.user.sub);
    res.set('Cache-Control', 'no-store, max-age=0');
    return toLivePreview(await withFieldMarks(() => this.svc.generateStepDocx(stepId, dto.data)), placeholderSources);
  }

  @Post('step/:stepId/preview-pdf')
  async previewStepPdf(
    @Param('stepId') stepId: string,
    @Body() dto: UpdateStepDto,
    @Request() req: any,
    @Res() res: Response,
  ) {
    await this.svc.getPaymentStep(stepId, req.user.sub);
    const docxBuffer = await this.svc.generateStepDocx(stepId, dto.data);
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

  @Get(':id/zip-preview')
  async zipPreview(@Param('id') id: string, @Request() req: any) {
    await this.svc.getPayment(id, req.user.sub);
    return this.svc.getZipFileList(id);
  }

  @Get(':id/download-zip')
  async downloadZip(@Param('id') id: string, @Request() req: any, @Res() res: Response) {
    await this.svc.getPayment(id, req.user.sub);
    const { files, zipName } = await this.svc.getZipFileList(id);
    const zip = new JSZip();
    for (const f of files) {
      try {
        if (f.source === 'generate') {
          const buffer = await this.svc.generateStepDocx(f.stepId);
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
    @Request() req: any,
  ) {
    if (!file) throw new Error('No file uploaded');
    const originalname = Buffer.from(file.originalname, 'latin1').toString('utf8');
    const objectName = await this.svc.uploadAttachment(stepId, {
      buffer: file.buffer,
      originalname,
      mimetype: file.mimetype,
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
  async getOnlyofficeConfigForFile(@Query('path') objectPath: string, @Request() req: any) {
    await this.svc.assertAttachmentAccess(objectPath, req.user.sub);
    return this.svc.getOnlyofficeConfigForFile(objectPath);
  }

  @Public()
  @Get('file/download-public')
  async downloadPublicFile(@Query('token') token: string, @Res() res: Response) {
    const objectPath = this.svc.verifyFileDownloadToken(token);
    const buffer = await this.svc.downloadFile(objectPath);
    const filename = objectPath.split('/').pop() || 'document.docx';
    const ext = filename.split('.').pop()?.toLowerCase() || '';
    const contentTypeMap: Record<string, string> = {
      docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      doc: 'application/msword',
      xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      xls: 'application/vnd.ms-excel',
      pdf: 'application/pdf',
    };
    const encoded = encodeURIComponent(filename);
    res.set({
      'Content-Type': contentTypeMap[ext] || 'application/octet-stream',
      'Content-Disposition': `inline; filename="${encoded}"; filename*=UTF-8''${encoded}`,
      'Content-Length': buffer.length,
    });
    res.end(buffer);
  }
}
