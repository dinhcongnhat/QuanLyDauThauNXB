import { Body, Controller, Delete, Get, Param, Post, Query, Request, UseGuards } from '@nestjs/common';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RequirePermissions } from '../auth/permissions.decorator';
import { PermissionsGuard } from '../auth/permissions.guard';
import { OpenDlpService } from './opendlp.service';
import { WazuhService } from './wazuh.service';

class ReviewDto {
  @IsIn(['NEW', 'CONFIRMED', 'FALSE_POSITIVE']) status: string;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}
class RuleDto {
  @IsOptional() @IsString() @MaxLength(60) code?: string;
  @IsOptional() @IsString() @MaxLength(120) label?: string;
  @IsOptional() @IsInt() @Min(1) @Max(3) level?: number;
  @IsOptional() @IsString() @MaxLength(500) regex?: string;
  @IsOptional() @IsString() @MaxLength(200) phrase?: string;
  @IsOptional() @IsBoolean() enabled?: boolean;
}
/** Tham số lặp lại (?q=a&q=b) thành mảng; chỉ nhận chuỗi. */
const strings = (query: Record<string, unknown>): Record<string, string> => Object.fromEntries(Object.entries(query).filter((entry): entry is [string, string] => typeof entry[1] === 'string' && entry[1] !== ''));

@Controller('security-monitor')
@UseGuards(JwtAuthGuard, PermissionsGuard)
@RequirePermissions('security:monitor')
export class DataProtectionController {
  constructor(private readonly dlp: OpenDlpService, private readonly wazuh: WazuhService) {}

  @Get('overview') async overview() { const [wazuh, dlp] = await Promise.all([this.wazuh.overview(), this.dlp.overview()]); return { wazuh, dlp }; }
  @Get('alerts') alerts(@Query() query: Record<string, unknown>) { return this.wazuh.alerts(strings(query)); }
  @Get('items') items(@Query() query: Record<string, unknown>) { return this.dlp.items(strings(query)); }
  @Post('items/:id/review') review(@Param('id') id: string, @Body() body: ReviewDto, @Request() req: any) { return this.dlp.review(req.user.sub, id, body.status, body.note); }
  @Post('scans') start(@Request() req: any) { return this.dlp.start('MANUAL', req.user.sub); }
  @Get('rules') rules() { return this.dlp.rules(); }
  @Post('rules') saveRule(@Body() body: RuleDto, @Request() req: any) { return this.dlp.saveRule(req.user.sub, body); }
  @Delete('rules/:code') removeRule(@Param('code') code: string) { return this.dlp.removeRule(code); }
}
