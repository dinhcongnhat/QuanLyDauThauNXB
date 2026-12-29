import { Injectable } from '@nestjs/common';
import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto';
import { requiredEnv } from '../utils/required-env';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const TOTP_STEP_SECONDS = 30;
const TOTP_DIGITS = 6;
const RECOVERY_CODE_COUNT = 8;

@Injectable()
export class MfaService {
  private deriveKey(): Buffer {
    const master = requiredEnv('JWT_SECRET');
    return Buffer.from(
      hkdfSync('sha256', Buffer.from(master, 'utf8'), Buffer.from('dauthaunxb-mfa-v1', 'utf8'), Buffer.from('totp-secret-aes256gcm', 'utf8'), 32),
    );
  }

  encodeBase32(buf: Buffer): string {
    let bits = 0;
    let value = 0;
    let output = '';
    for (const byte of buf) {
      value = (value << 8) | byte;
      bits += 8;
      while (bits >= 5) {
        output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
        bits -= 5;
      }
    }
    if (bits > 0) {
      output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
    }
    return output;
  }

  decodeBase32(input: string): Buffer {
    const clean = input.toUpperCase().replace(/[^A-Z2-7]/g, '');
    let bits = 0;
    let value = 0;
    const out: number[] = [];
    for (const ch of clean) {
      const idx = BASE32_ALPHABET.indexOf(ch);
      if (idx === -1) continue;
      value = (value << 5) | idx;
      bits += 5;
      if (bits >= 8) {
        out.push((value >>> (bits - 8)) & 255);
        bits -= 8;
      }
    }
    return Buffer.from(out);
  }

  generateSecret(): string {
    return this.encodeBase32(randomBytes(20));
  }

  buildOtpAuthUri(email: string, secret: string, issuer = 'DauThauNXB'): string {
    const label = encodeURIComponent(`${issuer}:${email}`);
    const iss = encodeURIComponent(issuer);
    return `otpauth://totp/${label}?secret=${secret}&issuer=${iss}&algorithm=SHA1&digits=${TOTP_DIGITS}&period=${TOTP_STEP_SECONDS}`;
  }

  encryptSecret(secret: string, userId: string): string {
    const key = this.deriveKey();
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(Buffer.from(`mfa:${userId}`, 'utf8'));
    const encrypted = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `v1:${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
  }

  decryptSecret(blob: string, userId: string): string {
    const parts = blob.split(':');
    if (parts.length !== 4 || parts[0] !== 'v1') {
      throw new Error('Invalid MFA secret format');
    }
    const key = this.deriveKey();
    const iv = Buffer.from(parts[1], 'base64');
    const tag = Buffer.from(parts[2], 'base64');
    const ct = Buffer.from(parts[3], 'base64');
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAAD(Buffer.from(`mfa:${userId}`, 'utf8'));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
  }

  generateTotpAt(secret: string, counter: number): string {
    const key = this.decodeBase32(secret);
    const msg = Buffer.alloc(8);
    msg.writeBigUInt64BE(BigInt(counter), 0);
    const digest = createHmac('sha1', key).update(msg).digest();
    const offset = digest[digest.length - 1] & 0x0f;
    const code =
      (((digest[offset] & 0x7f) << 24) |
        ((digest[offset + 1] & 0xff) << 16) |
        ((digest[offset + 2] & 0xff) << 8) |
        (digest[offset + 3] & 0xff)) %
      10 ** TOTP_DIGITS;
    return String(code).padStart(TOTP_DIGITS, '0');
  }

  verifyTotp(secret: string, token: string, lastStep?: number | null, nowMs = Date.now()): { ok: boolean; step?: number } {
    const clean = token.replace(/\s+/g, '');
    if (!/^\d{6}$/.test(clean)) return { ok: false };
    const currentStep = Math.floor(nowMs / 1000 / TOTP_STEP_SECONDS);
    const tokenBuf = Buffer.from(clean, 'utf8');
    for (const drift of [-1, 0, 1]) {
      const step = currentStep + drift;
      if (typeof lastStep === 'number' && step <= lastStep) continue;
      const expected = Buffer.from(this.generateTotpAt(secret, step), 'utf8');
      if (expected.length === tokenBuf.length && timingSafeEqual(expected, tokenBuf)) {
        return { ok: true, step };
      }
    }
    return { ok: false };
  }

  generateRecoveryCodes(): { plain: string[]; hashes: string[] } {
    const plain: string[] = [];
    const hashes: string[] = [];
    for (let i = 0; i < RECOVERY_CODE_COUNT; i++) {
      const hex = randomBytes(4).toString('hex').toUpperCase();
      const code = `${hex.slice(0, 4)}-${hex.slice(4, 8)}`;
      plain.push(code);
      hashes.push(this.hashRecoveryCode(code));
    }
    return { plain, hashes };
  }

  hashRecoveryCode(code: string): string {
    const normalized = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    return createHash('sha256').update(`dauthaunxb-recovery:${normalized}`).digest('hex');
  }

  consumeRecoveryCode(code: string, existingHashes: string[]): { ok: boolean; remaining: string[] } {
    const candidate = Buffer.from(this.hashRecoveryCode(code), 'hex');
    let matchIdx = -1;
    for (let i = 0; i < existingHashes.length; i++) {
      const stored = Buffer.from(existingHashes[i], 'hex');
      if (stored.length === candidate.length && timingSafeEqual(stored, candidate)) {
        matchIdx = i;
        break;
      }
    }
    if (matchIdx === -1) return { ok: false, remaining: existingHashes };
    const remaining = existingHashes.filter((_, idx) => idx !== matchIdx);
    return { ok: true, remaining };
  }
}
