import { requiredEnv } from '../utils/required-env';
import { Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { EffectivePermissionsService } from './effective-permissions.service';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    private readonly effectivePermissions: EffectivePermissionsService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: requiredEnv('JWT_SECRET'),
      algorithms: ['HS256'],
    });
  }

  async validate(payload: any) {
    if (typeof payload?.sub !== 'string' || !Number.isInteger(payload.sessionVersion)) {
      throw new UnauthorizedException('Phiên đăng nhập không còn hợp lệ. Vui lòng đăng nhập lại.');
    }
    const resolved = await this.effectivePermissions.resolve(payload.sub).catch((error) => {
      if (!(error instanceof NotFoundException)) throw error;
      throw new UnauthorizedException(
        'Phiên đăng nhập không còn hợp lệ. Vui lòng đăng nhập lại.',
      );
    });

    const { user } = resolved;
    if (user.sessionVersion !== payload.sessionVersion) {
      throw new UnauthorizedException('Phiên đăng nhập không còn hợp lệ. Vui lòng đăng nhập lại.');
    }
    const canFinalApprove =
      resolved.effectivePermissions.includes('approval:final');

    return {
      sub: user.id,
      userId: user.id,
      email: user.email,
      role: user.role,
      permissions: resolved.effectivePermissions,
      canApprove:
        canFinalApprove ||
        resolved.effectivePermissions.includes('approval:review') ||
        user.canApprove,
      canFinalApprove,
    };
  }
}
