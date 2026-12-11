import { requiredEnv } from '../utils/required-env';
import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { JwtStrategy } from './jwt.strategy';
import { EffectivePermissionsService } from './effective-permissions.service';
import { PermissionsGuard } from './permissions.guard';

@Module({
  imports: [
    PassportModule,
    JwtModule.registerAsync({
      useFactory: () => ({
        secret: requiredEnv('JWT_SECRET'),
        signOptions: { expiresIn: '24h', algorithm: 'HS256' },
        verifyOptions: { algorithms: ['HS256'] },
      }),
    }),
  ],
  providers: [
    AuthService,
    JwtStrategy,
    EffectivePermissionsService,
    PermissionsGuard,
  ],
  controllers: [AuthController],
  exports: [
    AuthService,
    JwtModule,
    EffectivePermissionsService,
    PermissionsGuard,
  ],
})
export class AuthModule {}
