import {
  Body, Controller, Get, HttpException, HttpStatus, Ip, Post, Query, Req, Res,
  UnauthorizedException, UseGuards,
} from '@nestjs/common';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import { RolesGuard } from './roles.guard';
import { Roles } from './roles.decorator';
import { Role } from '@prisma/client';
import { IsEmail, IsOptional, IsString } from 'class-validator';
import type { Request, Response } from 'express';
import { LoginRateLimit } from './login-rate-limit';
import { SecurityAuditService } from './security-audit.service';

export class LoginDto {
  @IsEmail({}, { message: 'Email không đúng định dạng' })
  email: string;

  @IsString({ message: 'Mật khẩu không hợp lệ' })
  password: string;

  @IsOptional()
  @IsString()
  totpCode?: string;

  @IsOptional()
  @IsString()
  recoveryCode?: string;
}

class EnableMfaDto {
  @IsString({ message: 'Mã OTP không hợp lệ' })
  totpCode: string;
}

class DisableMfaDto {
  @IsString({ message: 'Mật khẩu không hợp lệ' })
  currentPassword: string;

  @IsOptional()
  @IsString()
  totpCode?: string;

  @IsOptional()
  @IsString()
  recoveryCode?: string;
}

@Controller('auth')
export class AuthController {
  constructor(
    private authService: AuthService,
    private loginRateLimit: LoginRateLimit,
    private audit: SecurityAuditService,
  ) {}

  private extractMeta(req: Request, ip?: string) {
    return {
      sourceIp: ip || req.ip || 'unknown',
      targetHost: (req.headers.host as string) || 'dauthau.nxbctqg.net',
      edgeZone: (req.headers['x-edge-zone'] as string) || 'lan',
    };
  }

  @Post('login')
  async login(
    @Body() dto: LoginDto,
    @Ip() ip: string,
    @Req() req: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const accountKey = dto.email.toLowerCase();
    const meta = this.extractMeta(req, ip);
    const preWait = this.loginRateLimit.start(accountKey, ip);
    if (preWait) {
      await this.audit.log({
        eventType: 'ALERT',
        action: 'auth.login.rate_limited',
        severity: 'warning',
        sourceIp: meta.sourceIp,
        targetHost: meta.targetHost,
        targetAccount: accountKey,
        alertType: 'brute-force',
        details: { retryAfterSeconds: Math.ceil(preWait / 1000) },
      });
      this.checkLimit(response, preWait);
    }

    let session: Awaited<ReturnType<AuthService['login']>>;
    try {
      session = await this.authService.login(
        dto.email,
        dto.password,
        { totpCode: dto.totpCode, recoveryCode: dto.recoveryCode },
        meta,
      );
    } catch (error) {
      if (error instanceof UnauthorizedException) {
        const resp = error.getResponse() as any;
        // Prompting for MFA after valid password should not count as a failed password strike
        if (resp?.code !== 'MFA_REQUIRED') {
          const lockWait = this.loginRateLimit.failure(accountKey);
          if (lockWait) {
            await this.audit.log({
              eventType: 'ALERT',
              action: 'auth.login.locked',
              severity: 'crit',
              sourceIp: meta.sourceIp,
              targetHost: meta.targetHost,
              targetAccount: accountKey,
              alertType: 'account-lockout',
              details: { lockSeconds: Math.ceil(lockWait / 1000) },
            });
            this.checkLimit(response, lockWait);
          }
        }
      }
      throw error;
    }
    this.checkLimit(response, this.loginRateLimit.success(accountKey));
    return session;
  }

  private checkLimit(response: Response, waitMs: number) {
    if (!waitMs) return;
    const retryAfter = Math.ceil(waitMs / 1000);
    const delay = retryAfter >= 120 ? `${Math.ceil(retryAfter / 60)} phút` : `${retryAfter} giây`;
    response.setHeader('Retry-After', retryAfter);
    throw new HttpException({
      message: `Bạn đã thử đăng nhập quá nhiều lần. Vui lòng thử lại sau ${delay}.`,
      retryAfter,
    }, HttpStatus.TOO_MANY_REQUESTS);
  }

  @UseGuards(JwtAuthGuard)
  @Post('logout')
  async logout(@Req() req: any, @Ip() ip: string) {
    return this.authService.logout(req.user.sub, this.extractMeta(req, ip));
  }

  @UseGuards(JwtAuthGuard)
  @Get('profile')
  async getProfile(@Req() req: any) {
    return this.authService.getProfile(req.user.sub);
  }

  @UseGuards(JwtAuthGuard)
  @Get('mfa/status')
  async getMfaStatus(@Req() req: any) {
    return this.authService.getMfaStatus(req.user.sub);
  }

  @UseGuards(JwtAuthGuard)
  @Post('mfa/setup')
  async setupMfa(@Req() req: any) {
    return this.authService.setupMfa(req.user.sub);
  }

  @UseGuards(JwtAuthGuard)
  @Post('mfa/enable')
  async enableMfa(@Req() req: any, @Body() dto: EnableMfaDto, @Ip() ip: string) {
    return this.authService.enableMfa(req.user.sub, dto.totpCode, this.extractMeta(req, ip));
  }

  @UseGuards(JwtAuthGuard)
  @Post('mfa/disable')
  async disableMfa(@Req() req: any, @Body() dto: DisableMfaDto, @Ip() ip: string) {
    return this.authService.disableMfa(
      req.user.sub,
      dto.currentPassword,
      dto.totpCode,
      dto.recoveryCode,
      this.extractMeta(req, ip),
    );
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @Get('audit-logs')
  async listAuditLogs(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('action') action?: string,
    @Query('targetAccount') targetAccount?: string,
    @Query('eventType') eventType?: string,
  ) {
    return this.audit.listLogs({
      page: page ? parseInt(page, 10) : 1,
      limit: limit ? parseInt(limit, 10) : 50,
      action,
      targetAccount,
      eventType,
    });
  }
}
