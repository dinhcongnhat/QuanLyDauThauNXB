import * as bcrypt from 'bcrypt';

export const PASSWORD_MIN_LENGTH_NO_MFA = 14;
export const PASSWORD_MIN_LENGTH_MFA = 12;
export const PASSWORD_MAX_LENGTH = 128;
export const PASSWORD_HISTORY_LIMIT = 5;

const COMMON_WEAK_PASSWORDS = new Set([
  'admin123',
  'admin1234',
  'admin123456',
  'administrator',
  'password123',
  'password1234',
  'qwerty123456',
  '123456789012',
  'changeme1234',
  'nxb12345',
  'dauthaunxb',
]);

export function passwordMaxAgeDays(env: Record<string, string | undefined> = process.env): number {
  const n = Number(env.ADMIN_PASSWORD_MAX_AGE_DAYS);
  return Number.isFinite(n) && n >= 1 && n <= 365 ? Math.floor(n) : 60;
}

export function inactiveDisableDays(env: Record<string, string | undefined> = process.env): number {
  const n = Number(env.ACCOUNT_INACTIVE_DAYS);
  return Number.isFinite(n) && n >= 1 && n <= 365 ? Math.floor(n) : 45;
}

export function idleTimeoutSecondsForRole(
  role: string,
  env: Record<string, string | undefined> = process.env,
): number {
  const isAdmin = role === 'ADMIN';
  const raw = Number(isAdmin ? env.SESSION_IDLE_ADMIN_SEC : env.SESSION_IDLE_USER_SEC);
  if (Number.isFinite(raw) && raw >= 60 && raw <= 86400) return Math.floor(raw);
  // TCVN 14423:2026 4.5.2.2a: <= 5 min (300s) for admin, <= 15 min (900s) for business software users.
  return isAdmin ? 300 : 900;
}

/**
 * TCVN 14423:2026 4.6.2.2:
 * - Without MFA: min 14 chars, lower + upper + digit + special.
 * - With MFA: min 12 chars (>= 8 TCVN min), lower + upper + digit + special.
 */
export function validatePasswordStrength(
  password: unknown,
  options: { email?: string; mfaEnabled?: boolean } = {},
): string | null {
  if (typeof password !== 'string' || !password) {
    return 'Mật khẩu không được để trống.';
  }
  const minLen = options.mfaEnabled ? PASSWORD_MIN_LENGTH_MFA : PASSWORD_MIN_LENGTH_NO_MFA;
  if (password.length < minLen || password.length > PASSWORD_MAX_LENGTH) {
    return options.mfaEnabled
      ? `Mật khẩu cần từ ${minLen} đến ${PASSWORD_MAX_LENGTH} ký tự.`
      : `Mật khẩu cần từ ${minLen} đến ${PASSWORD_MAX_LENGTH} ký tự (tối thiểu 14 ký tự khi chưa bật MFA).`;
  }
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/\d/.test(password) || !/[^a-zA-Z0-9\s]/.test(password)) {
    return 'Mật khẩu phải bao gồm chữ thường, chữ hoa, chữ số và ký tự đặc biệt.';
  }
  const lower = password.toLowerCase();
  if (COMMON_WEAK_PASSWORDS.has(lower)) {
    return 'Mật khẩu quá phổ biến, vui lòng chọn mật khẩu mạnh hơn.';
  }
  const localPart = (options.email || '').split('@')[0]?.trim().toLowerCase() || '';
  if (localPart.length >= 4 && lower.includes(localPart)) {
    return 'Mật khẩu không được chứa tên tài khoản/email.';
  }
  return null;
}

export function isPasswordExpired(
  role: string,
  passwordChangedAt: Date | string | null | undefined,
  now = Date.now(),
  env: Record<string, string | undefined> = process.env,
): boolean {
  if (env.ADMIN_PASSWORD_EXPIRY_ENFORCE === 'false') return false;
  if (role !== 'ADMIN') return false;
  if (!passwordChangedAt) return false;
  const ts = typeof passwordChangedAt === 'string' ? Date.parse(passwordChangedAt) : passwordChangedAt.getTime();
  if (!Number.isFinite(ts)) return false;
  return now - ts >= passwordMaxAgeDays(env) * 86_400_000;
}

export function parseStringArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((v): v is string => typeof v === 'string');
}

export async function passwordInHistory(
  plainPassword: string,
  currentHash: string,
  historyRaw: unknown,
): Promise<boolean> {
  const history = parseStringArray(historyRaw);
  const hashes = [currentHash, ...history.filter((h) => h !== currentHash)].slice(0, PASSWORD_HISTORY_LIMIT);
  for (const h of hashes) {
    if (await bcrypt.compare(plainPassword, h)) return true;
  }
  return false;
}

export function isSessionIdleExpired(
  role: string,
  lastActiveAt: Date | string | null | undefined,
  now = Date.now(),
  env: Record<string, string | undefined> = process.env,
): boolean {
  if (env.SESSION_IDLE_ENFORCE === 'false') return false;
  if (!lastActiveAt) return false;
  const ts = typeof lastActiveAt === 'string' ? Date.parse(lastActiveAt) : lastActiveAt.getTime();
  if (!Number.isFinite(ts)) return false;
  return now - ts > idleTimeoutSecondsForRole(role, env) * 1000;
}
