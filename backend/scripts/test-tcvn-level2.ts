import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import {
  idleTimeoutSecondsForRole,
  isPasswordExpired,
  isSessionIdleExpired,
  validatePasswordStrength,
} from '../src/auth/password-policy';
import { MfaService } from '../src/auth/mfa.service';
import { LoginRateLimit } from '../src/auth/login-rate-limit';
import { SecurityAuditService } from '../src/auth/security-audit.service';
import { JwtStrategy } from '../src/auth/jwt.strategy';

process.env.JWT_SECRET ||= 'test-jwt-secret-for-tcvn-level2-32bytes';

test('4.6.2.2 enforces 14-char without MFA, 12-char with MFA, 4 character classes, and rejects email local part', () => {
  assert.match(validatePasswordStrength('Abcdef12345!@', { email: 'ops@nxb.vn', mfaEnabled: false }) || '', /14/);
  assert.equal(validatePasswordStrength('Abcdef12345!@', { email: 'ops@nxb.vn', mfaEnabled: true }), null);
  assert.equal(validatePasswordStrength('Abcdef123456!@', { email: 'ops@nxb.vn', mfaEnabled: false }), null);
  assert.match(validatePasswordStrength('lowercaseonly1234!', { email: 'ops@nxb.vn' }) || '', /chữ hoa/);
  assert.match(validatePasswordStrength('AdminUser#2026!!', { email: 'adminuser@nxb.vn' }) || '', /tên tài khoản/);
});

test('4.6.2.2b detects 60-day password expiration for ADMIN accounts', () => {
  const now = Date.parse('2026-12-17T00:00:00Z');
  assert.equal(isPasswordExpired('ADMIN', '2026-10-01T00:00:00Z', now), true);
  assert.equal(isPasswordExpired('ADMIN', '2026-12-01T00:00:00Z', now), false);
  assert.equal(isPasswordExpired('USER', '2025-01-01T00:00:00Z', now), false);
});

test('4.5.2.2a & 4.12.2.4d enforce 5m ADMIN and 15m USER idle session timeouts', async () => {
  assert.equal(idleTimeoutSecondsForRole('ADMIN', {}), 300);
  assert.equal(idleTimeoutSecondsForRole('USER', {}), 900);
  const now = Date.parse('2026-12-17T10:00:00Z');
  assert.equal(isSessionIdleExpired('ADMIN', new Date(now - 301_000), now), true);
  assert.equal(isSessionIdleExpired('ADMIN', new Date(now - 120_000), now), false);
  assert.equal(isSessionIdleExpired('USER', new Date(now - 901_000), now), true);

  let bumped = false;
  const strategy = new JwtStrategy(
    {
      resolve: async () => ({
        user: {
          id: 'u1',
          email: 'admin@nxb.vn',
          role: 'ADMIN',
          disabled: false,
          lastActiveAt: new Date(Date.now() - 400_000),
          sessionVersion: 1,
        },
        effectivePermissions: [],
      }),
    } as any,
    { user: { update: async () => { bumped = true; } } } as any,
    { log: async () => {} } as any,
  );
  await assert.rejects(strategy.validate({ sub: 'u1', sessionVersion: 1 }), { status: 401 });
  assert.equal(bumped, true);
});

test('4.5.2.2b progressive lockout and targeted emergency unlock', () => {
  const limiter = new LoginRateLimit();
  const now = 1_000_000;
  for (let i = 0; i < 4; i++) assert.equal(limiter.failure('alice@nxb.vn', now), 0);
  assert.equal(limiter.failure('alice@nxb.vn', now), 180_000);
  for (let i = 0; i < 5; i++) limiter.failure('bob@nxb.vn', now);
  assert.equal(limiter.isLocked('alice@nxb.vn', now), true);
  assert.equal(limiter.isLocked('bob@nxb.vn', now), true);
  assert.equal(limiter.unlockAccount('alice@nxb.vn'), true);
  assert.equal(limiter.isLocked('alice@nxb.vn', now), false);
  assert.equal(limiter.isLocked('bob@nxb.vn', now), true);
});

test('4.6.2.4 RFC 6238 TOTP MFA encrypt/decrypt, verification, replay guard, and recovery codes', () => {
  const mfa = new MfaService();
  const secret = mfa.generateSecret();
  const encrypted = mfa.encryptSecret(secret, 'user-42');
  assert.equal(mfa.decryptSecret(encrypted, 'user-42'), secret);
  assert.throws(() => mfa.decryptSecret(encrypted, 'wrong-user'));

  const nowMs = Date.parse('2026-12-17T10:00:00Z');
  const step = Math.floor(nowMs / 1000 / 30);
  const code = mfa.generateTotpAt(secret, step);
  const first = mfa.verifyTotp(secret, code, null, nowMs);
  assert.equal(first.ok, true);
  assert.equal(first.step, step);
  // Replay in same time step must be rejected
  assert.equal(mfa.verifyTotp(secret, code, first.step, nowMs).ok, false);

  const { plain, hashes } = mfa.generateRecoveryCodes();
  assert.equal(plain.length, 8);
  const c1 = mfa.consumeRecoveryCode(plain[0], hashes);
  assert.equal(c1.ok, true);
  assert.equal(c1.remaining.length, 7);
  assert.equal(mfa.consumeRecoveryCode(plain[0], c1.remaining).ok, false);
});

test('4.6.2.3 45-day inactive auto-disable preserves last active ADMIN and seeds legacy baseline', async () => {
  const now = new Date('2026-12-17T10:00:00Z');
  const updates: any[] = [];
  const logs: any[] = [];
  const fakePrisma: any = {
    user: {
      findMany: async () => [
        { id: 'a1', email: 'admin@nxb.vn', role: 'ADMIN', lastLoginAt: new Date('2026-09-01T00:00:00Z'), trackingStartedAt: new Date('2026-08-01T00:00:00Z'), createdAt: new Date('2026-08-01T00:00:00Z') },
        { id: 'u1', email: 'stale@nxb.vn', role: 'USER', lastLoginAt: new Date('2026-09-01T00:00:00Z'), trackingStartedAt: new Date('2026-08-01T00:00:00Z'), createdAt: new Date('2026-08-01T00:00:00Z') },
        { id: 'u2', email: 'legacy@nxb.vn', role: 'USER', lastLoginAt: null, trackingStartedAt: null, createdAt: new Date('2026-05-01T00:00:00Z') },
      ],
      update: async (args: any) => { updates.push(args); },
    },
    securityAuditLog: {
      create: async (args: any) => { logs.push(args.data); },
    },
  };
  const svc = new SecurityAuditService(fakePrisma);
  const disabled = await svc.disableInactiveAccounts(now);
  assert.deepEqual(disabled, ['stale@nxb.vn']);
  assert.equal(updates.some((u) => u.where.id === 'u2' && u.data.trackingStartedAt), true);
  assert.equal(updates.some((u) => u.where.id === 'a1' && u.data.disabled === true), false);
  assert.equal(logs[0]?.action, 'account.auto_disable_inactive');
});
