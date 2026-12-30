import { Controller, Get, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RequirePermissions } from '../auth/permissions.decorator';
import { PermissionsGuard } from '../auth/permissions.guard';
import { LogQuery, OperationLogsService } from './operation-logs.service';

const KEYS = ['source', 'userId', 'projectId', 'level', 'from', 'to', 'q', 'page', 'limit'] as const;
const read = (raw: Record<string, unknown>): LogQuery => Object.fromEntries(KEYS.filter((key) => typeof raw[key] === 'string' && raw[key]).map((key) => [key, raw[key]]));

@Controller('operation-logs')
@UseGuards(JwtAuthGuard, PermissionsGuard)
@RequirePermissions('log:read')
export class OperationLogsController {
  constructor(private readonly logs: OperationLogsService) {}

  @Get() list(@Query() query: Record<string, unknown>) { const input = read(query); return this.logs.list({ ...input, limit: Math.min(100, Number(input.limit) || 50) }); }
  @Get('options') options() { return this.logs.options(); }
  @Get('export') async export(@Query() query: Record<string, unknown>, @Res() res: Response) {
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Cache-Control': 'private, no-store', 'Content-Disposition': `attachment; filename="nhat-ky.csv"; filename*=UTF-8''nhat-ky-van-hanh.csv` });
    res.end(await this.logs.csv(read(query)));
  }
}
