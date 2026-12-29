import { Controller, Get, Post, Patch, Delete, Body, Param, Query, UseGuards, Request, Ip } from '@nestjs/common';
import { UsersService } from './users.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { Role } from '@prisma/client';
import { IsEmail, IsString, MinLength, IsEnum, IsOptional, IsArray, IsBoolean } from 'class-validator';

class CreateUserDto {
  @IsString({ message: 'Họ tên không hợp lệ' }) name: string;
  @IsEmail({}, { message: 'Email không đúng định dạng' }) email: string;
  @IsString({ message: 'Mật khẩu không hợp lệ' }) @MinLength(12, { message: 'Mật khẩu phải đủ độ mạnh theo quy định (tối thiểu 14 ký tự khi chưa bật MFA)' }) password: string;
  @IsEnum(Role, { message: 'Vai trò không hợp lệ' }) role: Role;
  @IsOptional() @IsString({ message: 'Phòng ban không hợp lệ' }) department?: string;
  @IsOptional() @IsString({ message: 'Chức vụ không hợp lệ' }) position?: string;
  @IsOptional() @IsString({ message: 'Người quản lý không hợp lệ' }) ownerManager?: string;
  @IsOptional() @IsBoolean() isInvestor?: boolean;
  @IsOptional() @IsBoolean() isContractor?: boolean;
  @IsOptional() @IsBoolean() canApprove?: boolean;
}

class UpdateRoleDto {
  @IsEnum(Role, { message: 'Vai trò không hợp lệ' }) role: Role;
}

class UpdateUserDto {
  @IsOptional() @IsString({ message: 'Họ tên không hợp lệ' }) name?: string;
  @IsOptional() @IsEmail({}, { message: 'Email không đúng định dạng' }) email?: string;
  @IsOptional() @IsString({ message: 'Phòng ban không hợp lệ' }) department?: string;
  @IsOptional() @IsString({ message: 'Chức vụ không hợp lệ' }) position?: string;
  @IsOptional() @IsString({ message: 'Người quản lý không hợp lệ' }) ownerManager?: string;
  @IsOptional() @IsBoolean() isInvestor?: boolean;
  @IsOptional() @IsBoolean() isContractor?: boolean;
  @IsOptional() @IsBoolean() canApprove?: boolean;
}

class SetStatusDto {
  @IsBoolean() disabled: boolean;
}

class UnlockUserDto {
  @IsOptional() @IsBoolean() reactivate?: boolean;
}

class ChangePasswordDto {
  @IsString({ message: 'Mật khẩu cũ không hợp lệ' }) @MinLength(1, { message: 'Vui lòng nhập mật khẩu cũ' }) oldPassword: string;
  @IsString({ message: 'Mật khẩu mới không hợp lệ' }) @MinLength(12, { message: 'Mật khẩu mới không đủ độ dài tối thiểu' }) newPassword: string;
}

class AdminChangePasswordDto {
  @IsString({ message: 'Mật khẩu mới không hợp lệ' }) @MinLength(12, { message: 'Mật khẩu mới không đủ độ dài tối thiểu' }) newPassword: string;
}

class SetPermissionsDto {
  @IsEnum(Role) role: Role;
  @IsArray() @IsString({ each: true }) permissionKeys: string[];
}

@Controller('users')
@UseGuards(JwtAuthGuard, RolesGuard)
export class UsersController {
  constructor(private usersService: UsersService) {}

  private ctx(req: any, ip?: string) {
    return {
      actorId: req?.user?.sub,
      sourceIp: ip || req?.ip || 'unknown',
      targetHost: req?.headers?.host || 'dauthau.nxbctqg.net',
    };
  }

  @Get()
  findAll(@Query('page') page: string, @Query('limit') limit: string, @Query('q') q?: string) {
    const pageNum = page ? parseInt(page, 10) : 1;
    const limitNum = limit ? parseInt(limit, 10) : 50;
    return this.usersService.findAll(Math.max(1, pageNum || 1), Math.min(100, Math.max(1, limitNum || 50)), q);
  }

  @Get('by-role/:role')
  findByRole(@Param('role') role: Role) {
    return this.usersService.findByRole(role);
  }

  @Post()
  @Roles(Role.ADMIN)
  create(@Body() dto: CreateUserDto, @Request() req: any, @Ip() ip: string) {
    return this.usersService.create(dto, this.ctx(req, ip));
  }

  @Get('permissions/:role')
  @Roles(Role.ADMIN)
  getPermissions(@Param('role') role: Role) {
    return this.usersService.getPermissions(role);
  }

  @Post('change-password')
  changePassword(@Request() req: any, @Body() dto: ChangePasswordDto, @Ip() ip: string) {
    return this.usersService.changePassword(req.user.sub, dto.oldPassword, dto.newPassword, this.ctx(req, ip));
  }

  @Post('permissions')
  @Roles(Role.ADMIN)
  setPermissions(@Body() dto: SetPermissionsDto) {
    return this.usersService.setPermissions(dto.role, dto.permissionKeys);
  }

  @Patch(':id/role')
  @Roles(Role.ADMIN)
  updateRole(@Param('id') id: string, @Body() dto: UpdateRoleDto, @Request() req: any, @Ip() ip: string) {
    return this.usersService.updateRole(id, dto.role, this.ctx(req, ip));
  }

  @Patch(':id/status')
  @Roles(Role.ADMIN)
  setStatus(@Param('id') id: string, @Body() dto: SetStatusDto, @Request() req: any, @Ip() ip: string) {
    return this.usersService.setUserDisabled(id, dto.disabled, req.user.sub, this.ctx(req, ip));
  }

  @Post(':id/unlock')
  @Roles(Role.ADMIN)
  unlockUser(@Param('id') id: string, @Body() dto: UnlockUserDto, @Request() req: any, @Ip() ip: string) {
    return this.usersService.emergencyUnlock(id, Boolean(dto?.reactivate), this.ctx(req, ip));
  }

  @Post(':id/mfa/reset')
  @Roles(Role.ADMIN)
  resetMfa(@Param('id') id: string, @Request() req: any, @Ip() ip: string) {
    return this.usersService.adminResetMfa(id, this.ctx(req, ip));
  }

  @Post(':id/reset-password')
  @Roles(Role.ADMIN)
  adminResetPassword(@Param('id') id: string, @Body() dto: AdminChangePasswordDto, @Request() req: any, @Ip() ip: string) {
    return this.usersService.adminResetPassword(id, dto.newPassword, this.ctx(req, ip));
  }

  @Patch(':id')
  @Roles(Role.ADMIN)
  updateUser(@Param('id') id: string, @Body() dto: UpdateUserDto, @Request() req: any, @Ip() ip: string) {
    return this.usersService.updateUser(id, dto, this.ctx(req, ip));
  }

  @Delete(':id')
  @Roles(Role.ADMIN)
  deleteUser(@Param('id') id: string, @Request() req: any, @Ip() ip: string) {
    return this.usersService.deleteUser(id, req.user.sub, this.ctx(req, ip));
  }
}
