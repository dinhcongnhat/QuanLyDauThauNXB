import { Injectable } from '@nestjs/common';

const BASE_LOCK_MS = 180_000; // 3 minutes on first lockout, doubles progressively up to 60 minutes
const MAX_LOCK_MS = 60 * 60 * 1000;
const IP_WINDOW_MS = 60_000;
const MAX_FAILURES = 5;
const MAX_IP_ATTEMPTS = 60;
const MAX_RECORDS = 20_000;

type AccountCounter = { count: number; strikes: number; expiresAt: number };
type IpCounter = { count: number; expiresAt: number };

@Injectable()
export class LoginRateLimit {
  private readonly accounts = new Map<string, AccountCounter>();
  private readonly addresses = new Map<string, IpCounter>();
  private nextCleanup = 0;

  start(email: string, ip: string, now = Date.now()): number {
    const key = email.trim().toLowerCase();
    if (now >= this.nextCleanup) {
      for (const [k, record] of this.accounts) {
        if (record.expiresAt <= now) this.accounts.delete(k);
      }
      for (const [k, record] of this.addresses) {
        if (record.expiresAt <= now) this.addresses.delete(k);
      }
      this.nextCleanup = now + IP_WINDOW_MS;
    }
    const accountWait = this.accountWait(key, now);
    if (accountWait) return accountWait;

    const address = this.activeIp(ip, now);
    if (address) {
      if (address.count >= MAX_IP_ATTEMPTS) return address.expiresAt - now;
      address.count++;
    } else if (this.addresses.size >= MAX_RECORDS) {
      return IP_WINDOW_MS;
    } else {
      this.addresses.set(ip, { count: 1, expiresAt: now + IP_WINDOW_MS });
    }
    return 0;
  }

  failure(email: string, now = Date.now()): number {
    const key = email.trim().toLowerCase();
    const existing = this.activeAccount(key, now);
    if (existing && existing.count >= MAX_FAILURES) return existing.expiresAt - now;
    if (!existing && this.accounts.size >= MAX_RECORDS) return IP_WINDOW_MS;
    const count = (existing?.count ?? 0) + 1;
    const strikes = existing?.strikes ?? 0;
    if (count >= MAX_FAILURES) {
      const nextStrikes = strikes + 1;
      const lockMs = Math.min(BASE_LOCK_MS * Math.pow(2, nextStrikes - 1), MAX_LOCK_MS);
      this.accounts.set(key, { count, strikes: nextStrikes, expiresAt: now + lockMs });
      return lockMs;
    }
    this.accounts.set(key, { count, strikes, expiresAt: now + BASE_LOCK_MS });
    return 0;
  }

  success(email: string, now = Date.now()): number {
    const key = email.trim().toLowerCase();
    const wait = this.accountWait(key, now);
    if (!wait) this.accounts.delete(key);
    return wait;
  }

  /** TCVN 14423:2026 4.5.2.2b: Targeted emergency unlock strictly for one account. */
  unlockAccount(email: string): boolean {
    const key = email.trim().toLowerCase();
    return this.accounts.delete(key);
  }

  isLocked(email: string, now = Date.now()): boolean {
    return this.accountWait(email.trim().toLowerCase(), now) > 0;
  }

  private accountWait(key: string, now: number) {
    const record = this.activeAccount(key, now);
    return record && record.count >= MAX_FAILURES ? record.expiresAt - now : 0;
  }

  private activeAccount(key: string, now: number) {
    const record = this.accounts.get(key);
    if (record && record.expiresAt > now) return record;
    this.accounts.delete(key);
    return undefined;
  }

  private activeIp(key: string, now: number) {
    const record = this.addresses.get(key);
    if (record && record.expiresAt > now) return record;
    this.addresses.delete(key);
    return undefined;
  }
}
