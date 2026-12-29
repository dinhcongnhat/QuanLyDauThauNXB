import { JwtService } from '@nestjs/jwt';
import { Namespace } from 'socket.io';
import { PrismaService } from '../prisma/prisma.service';
import { isSessionIdleExpired } from './password-policy';

export function requireSocketSession(server: Namespace, jwt: JwtService, prisma: PrismaService) {
  server.use(async (client, next) => {
    try {
      const header = client.handshake.headers.authorization;
      const token = client.handshake.auth?.token
        || (header?.startsWith('Bearer ') ? header.slice(7) : undefined);
      if (typeof token !== 'string') throw new Error();
      const payload = jwt.verify(token);
      if (typeof payload.sub !== 'string' || !Number.isInteger(payload.sessionVersion)
        || !Number.isInteger(payload.exp) || payload.exp * 1000 <= Date.now()) throw new Error();
      const user = await prisma.user.findUnique({
        where: { id: payload.sub },
        select: { id: true, name: true, role: true, disabled: true, lastActiveAt: true, sessionVersion: true },
      });
      if (!user || user.disabled || user.sessionVersion !== payload.sessionVersion) throw new Error();
      if (user.lastActiveAt && isSessionIdleExpired(user.role, user.lastActiveAt)) throw new Error();

      client.data.userId = user.id;
      client.data.userName = user.name;
      client.data.sessionVersion = user.sessionVersion;
      client.data.sessionExpiresAt = payload.exp * 1000;
      const remaining = Math.min(client.data.sessionExpiresAt - Date.now(), 2 ** 31 - 1);
      if (remaining <= 0) throw new Error();
      const expire = setTimeout(() => client.disconnect(), remaining).unref();
      client.once('disconnect', () => clearTimeout(expire));
      client.use(async (_packet, accept) => {
        try {
          const current = await prisma.user.findUnique({
            where: { id: user.id },
            select: { role: true, disabled: true, lastActiveAt: true, sessionVersion: true },
          });
          if (current && !current.disabled && current.sessionVersion === user.sessionVersion
            && client.data.sessionExpiresAt > Date.now()
            && !(current.lastActiveAt && isSessionIdleExpired(current.role, current.lastActiveAt))) {
            accept();
            return;
          }
        } catch {
          // If the session cannot be checked, the packet is not dispatched.
        }
        accept(new Error('Phiên đăng nhập không còn hợp lệ'));
        client.disconnect();
      });
      next();
    } catch {
      next(new Error('Phiên đăng nhập không còn hợp lệ'));
    }
  });
}
