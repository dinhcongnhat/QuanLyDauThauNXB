import { Public } from '../auth/public.decorator';
import {
  Controller, Get, Post, Body, Param, Req, Res, UseGuards,
  UploadedFile, UseInterceptors, Query,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { Role } from '@prisma/client';
import { BidParticipationService } from './bid-participation.service';
import { Response } from 'express';
import * as JSZip from 'jszip';

@Controller('bid-participation')
@UseGuards(JwtAuthGuard, RolesGuard)
export class BidParticipationController {
  constructor(private readonly service: BidParticipationService) { }

  @Post()
  create(@Req() req: any, @Body() body: { maThongBaoMoiThau: string; tenChuDauTu: string; tenGoiThau?: string }) {
    return this.service.create(req.user.sub, body);
  }

  @Get()
  getAll(@Req() req: any) {
    return this.service.getAll(req.user.sub);
  }

  @Get('my-contracts')
  getMyContracts(@Req() req: any) {
    return this.service.getMyContracts(req.user.sub);
  }

  // Static routes MUST be before parameterized routes
  @Get('file/onlyoffice-config')
  getOnlyOfficeConfig(@Query('path') path: string, @Req() req: any) {
    return this.service.getOnlyOfficeConfig(path, req.user.sub);
  }

  @Public()
  @Get('file/preview-content')
  async getPreviewContent(@Query('token') token: string, @Res() response: Response) {
    const content = await this.service.getPreviewContent(token);
    response.setHeader('Cache-Control', 'private, no-store');
    response.type('application/octet-stream').send(content);
  }

  @Get('file/url')
  getFileUrl(@Req() req: any, @Query('path') objectPath: string) {
    return this.service.getFileUrl(objectPath, req.user.sub);
  }

  @Get('step/:stepId')
  getStep(@Req() req: any, @Param('stepId') stepId: string) {
    return this.service.getStep(stepId, req.user.sub);
  }

  @Get('step/:stepId/download')
  async downloadDocx(@Req() req: any, @Param('stepId') stepId: string, @Res() res: Response) {
    const { buffer, filename } = await this.service.downloadDocx(stepId, req.user.sub);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`);
    res.send(buffer);
  }

  @Get(':id')
  getOne(@Req() req: any, @Param('id') id: string) {
    return this.service.getOne(id, req.user.sub);
  }

  @Get(':id/zip-preview')
  async zipPreview(@Req() req: any, @Param('id') id: string) {
    return this.service.getZipFileList(id, req.user.sub);
  }

  @Get(':id/download-zip')
  async downloadZip(@Req() req: any, @Param('id') id: string, @Res() res: Response) {
    const { files, zipName } = await this.service.getZipFileList(id, req.user.sub);
    const zip = new JSZip();
    for (const f of files) {
      try {
        if (f.source === 'generate') {
          const { buffer } = await this.service.downloadDocx(f.stepId, req.user.sub);
          zip.file(f.filename, buffer);
        } else if (f.source === 'minio' && f.objectPath) {
          const buffer = await this.service.downloadFile(f.objectPath);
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

  @Post('step/:stepId/update')
  updateStep(@Req() req: any, @Param('stepId') stepId: string, @Body() body: { data: any }) {
    return this.service.updateStep(stepId, body.data, req.user.sub);
  }

  @Post('step/:stepId/complete')
  completeStep(@Req() req: any, @Param('stepId') stepId: string) {
    return this.service.completeStep(stepId, req.user.sub);
  }

  @Post('step/:stepId/reopen')
  reopenStep(@Req() req: any, @Param('stepId') stepId: string) {
    return this.service.reopenStep(stepId, req.user.sub);
  }

  @Post(':id/set-result')
  setBidResult(@Req() req: any, @Param('id') id: string, @Body() body: { result: 'WON' | 'LOST' }) {
    return this.service.setBidResult(id, body.result, req.user.sub);
  }

  @Post('step/:stepId/upload')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 50 * 1024 * 1024 } }))
  uploadAttachment(@Req() req: any, @Param('stepId') stepId: string, @UploadedFile() file: Express.Multer.File) {
    return this.service.uploadAttachment(stepId, file, req.user.sub);
  }

  @Post('step/:stepId/delete-attachment')
  deleteAttachment(@Req() req: any, @Param('stepId') stepId: string, @Body() body: { path: string }) {
    return this.service.deleteAttachment(stepId, body.path, req.user.sub);
  }

  @Post('step/:stepId/generate-docx')
  generateDocx(@Req() req: any, @Param('stepId') stepId: string) {
    return this.service.generateDocx(stepId, req.user.sub);
  }
}
