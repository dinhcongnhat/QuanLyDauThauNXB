import { Role } from '@prisma/client';
import { IsString, IsOptional, IsBoolean, IsNumber, IsArray, IsEnum, MaxLength } from 'class-validator';

export class CreateRoleDto {
  @IsString() name: string;
  @IsString() displayName: string;
  @IsOptional() @IsString() description?: string;
  /** Các vai trò ngang hàng nhau. Vẫn nhận để máy khách cũ không lỗi, nhưng không dùng. */
  @IsOptional() @IsNumber() priority?: number;
}

export class UpdateRoleDto {
  @IsOptional() @IsString() displayName?: string;
  @IsOptional() @IsString() description?: string;
  /** Các vai trò ngang hàng nhau. Vẫn nhận để máy khách cũ không lỗi, nhưng không dùng. */
  @IsOptional() @IsNumber() priority?: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class CreatePermissionDto {
  @IsString() key: string;
  @IsString() displayName: string;
  @IsOptional() @IsString() description?: string;
  @IsString() category: string;
}

export class UpdatePermissionDto {
  @IsOptional() @IsString() displayName?: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class SetPermissionsDto {
  @IsArray() @IsString({ each: true }) permissionIds: string[];
}

export class SetUserRolesDto {
  @IsArray() @IsString({ each: true }) roleIds: string[];
}

export class UpdateUserAccessDto extends SetPermissionsDto {
  @IsOptional() @IsEnum(Role) role?: Role;
  @IsOptional() @IsBoolean() canApprove?: boolean;
  @IsOptional() @IsBoolean() isInvestor?: boolean;
  @IsOptional() @IsBoolean() isContractor?: boolean;
  @IsOptional() @IsString() @MaxLength(200) position?: string | null;
}
