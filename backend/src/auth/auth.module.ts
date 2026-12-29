import { requiredEnv } from '../utils/required-env';
import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { JwtStrategy } from './jwt.strategy';
import { EffectivePermissionsService } from './effective-permissions.service';
import { PermissionsGuard } from './permissions.guard';
import { MfaService } from './mfa.service';
import { SecurityAuditService } from './security-audit.service';
import { LoginRateLimit } from './login-rate-limit';

@Module({
  imports: [
    PassportModule,
    JwtModule.registerAsync({
      useFactory: () => ({
        secret: requiredEnv('JWT_SECRET'),
        signOptions: { expiresIn: '8h', algorithm: 'HS256' },
        verifyOptions: { algorithms: ['HS256'] },
      }),
    }),
  ],
  providers: [
    AuthService,
    JwtStrategy,
    EffectivePermissionsService,
    PermissionsGuard,
    MfaService,
    SecurityAuditService,
    LoginRateLimit,
  ],
  controllers: [AuthController],
  exports: [
    AuthService,
    JwtModule,
    EffectivePermissionsService,
    PermissionsGuard,
    MfaService,
    SecurityAuditService,
    LoginRateLimit,
  ],
})
export class AuthModule {}
