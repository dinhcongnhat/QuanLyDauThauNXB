import {
  Controller, Get, Post, Put, Delete, Param, Body, Query, UseGuards, Request,
} from '@nestjs/common';
import { IsString, IsEnum, IsOptional, IsInt, Min, IsArray } from 'class-validator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PermissionsGuard } from '../auth/permissions.guard';
import { RequirePermissions } from '../auth/permissions.decorator';
import { ProjectRecordsService } from './project-records.service';
import { ProjectService } from './project.service';
import { ProjectStatus, ProcurementType } from '@prisma/client';

class CreateProjectDto {
  @IsString() tenDuAn: string;
  @IsEnum(ProcurementType) procurementType: ProcurementType;
  @IsOptional() @IsArray() @IsString({ each: true }) memberIds?: string[];
}

class AddMemberDto {
  @IsString() userId: string;
}

class UpdateProjectDto {
  @IsOptional() @IsEnum(ProjectStatus) status?: ProjectStatus;
  @IsOptional() @IsString() tenDuAn?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) memberIds?: string[];
}

class PaginationDto {
  @IsOptional() @IsInt() @Min(1) page?: number = 1;
  @IsOptional() @IsInt() @Min(1) limit?: number = 20;
}

@Controller('projects')
@UseGuards(JwtAuthGuard, PermissionsGuard)
@RequirePermissions(
  'feature:projects',
  'feature:book-procurement',
  'feature:equipment-procurement',
)
export class ProjectController {
  constructor(private readonly svc: ProjectService, private readonly records: ProjectRecordsService) {}

  @Get('stats')
  async getStats(@Request() req: any) {
    return this.svc.getStats(req.user.sub, req.user.role);
  }

  @Get()
  async findAll(
    @Request() req: any,
    @Query() pagination: PaginationDto,
  ) {
    const { page = 1, limit = 20 } = pagination;
    return this.svc.findAll(req.user.sub, req.user.role, page, limit);
  }

  @Get(':id')
  async findOne(@Param('id') id: string, @Request() req: any) {
    return this.svc.findOne(id, req.user.sub, req.user.role);
  }

  @Get(':id/summary')
  async getSummary(@Param('id') id: string, @Request() req: any) {
    return this.svc.getProjectSummary(id, req.user.sub, req.user.role);
  }

  @Get(':id/logs')
  async getLogs(@Param('id') id: string, @Request() req: any, @Query('stepKey') stepKey?: string) {
    return this.svc.getLogs(id, req.user.sub, req.user.role, stepKey);
  }

  /** Mọi hồ sơ của dự án theo giai đoạn. */
  @Get(':id/records/hidden')
  async hiddenRecords(@Param('id') id: string, @Request() req: any) {
    return this.records.hidden(id, req.user.sub, req.user.role);
  }

  @Get(':id/records')
  async listRecords(@Param('id') id: string, @Request() req: any) {
    return this.records.list(id, req.user.sub, req.user.role);
  }

  @Delete(':id/records/:kind/:recordId')
  async removeRecord(@Param('id') id: string, @Param('kind') kind: string, @Param('recordId') recordId: string, @Request() req: any) {
    return this.records.remove(id, kind, recordId, req.user.sub, req.user.role);
  }

  @Post()
  async create(@Body() dto: CreateProjectDto, @Request() req: any) {
    return this.svc.create(dto.tenDuAn, dto.procurementType, req.user.sub, dto.memberIds);
  }

  // ── Project Members ──
  @Get(':id/members')
  async getMembers(@Param('id') id: string, @Request() req: any) {
    return this.svc.getMembers(id, req.user.sub, req.user.role);
  }

  @Post(':id/members')
  async addMember(@Param('id') id: string, @Body() dto: AddMemberDto, @Request() req: any) {
    return this.svc.addMember(id, dto.userId, req.user.sub);
  }

  @Delete(':id/members/:userId')
  async removeMember(@Param('id') id: string, @Param('userId') userId: string, @Request() req: any) {
    return this.svc.removeMember(id, userId, req.user.sub);
  }

  @Put(':id')
  async update(@Param('id') id: string, @Body() dto: UpdateProjectDto, @Request() req: any) {
    return this.svc.update(id, dto, req.user.sub, req.user.role);
  }

  @Delete(':id')
  async delete(@Param('id') id: string, @Request() req: any) {
    return this.svc.delete(id, req.user.sub, req.user.role);
  }
}
