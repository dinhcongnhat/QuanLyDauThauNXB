import {
  Body, Controller, Get, HttpException, HttpStatus, Ip, Post, Req, Res,
  UnauthorizedException, UseGuards,
} from '@nestjs/common';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import { IsEmail, IsString } from 'class-validator';
import type { Response } from 'express';
import { LoginRateLimit } from './login-rate-limit';

export class LoginDto {
  @IsEmail()
  email: string;

  @IsString()
  password: string;
}

@Controller('auth')
export class AuthController {
  private readonly loginRateLimit = new LoginRateLimit();

  constructor(private authService: AuthService) {}

  @Post('login')
  async login(
    @Body() dto: LoginDto,
    @Ip() ip: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    const accountKey = dto.email.toLowerCase();
    this.checkLimit(response, this.loginRateLimit.start(accountKey, ip));
    let session: Awaited<ReturnType<AuthService['login']>>;
    try {
      session = await this.authService.login(dto.email, dto.password);
    } catch (error) {
      if (error instanceof UnauthorizedException) {
        this.checkLimit(response, this.loginRateLimit.failure(accountKey));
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
  @Get('profile')
  async getProfile(@Req() req: any) {
    return this.authService.getProfile(req.user.sub);
  }
}
