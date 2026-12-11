const LOCK_MS = 180_000;
const IP_WINDOW_MS = 60_000;
const MAX_FAILURES = 5;
const MAX_IP_ATTEMPTS = 60;
const MAX_RECORDS = 20_000;

type Counter = { count: number; expiresAt: number };

export class LoginRateLimit {
  private readonly accounts = new Map<string, Counter>();
  private readonly addresses = new Map<string, Counter>();
  private nextCleanup = 0;

  start(email: string, ip: string, now = Date.now()): number {
    if (now >= this.nextCleanup) {
      for (const records of [this.accounts, this.addresses]) {
        for (const [key, record] of records) {
          if (record.expiresAt <= now) records.delete(key);
        }
      }
      this.nextCleanup = now + IP_WINDOW_MS;
    }
    const accountWait = this.accountWait(email, now);
    if (accountWait) return accountWait;

    const address = this.active(this.addresses, ip, now);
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
    const existing = this.active(this.accounts, email, now);
    if (existing && existing.count >= MAX_FAILURES) return existing.expiresAt - now;
    if (!existing && this.accounts.size >= MAX_RECORDS) return IP_WINDOW_MS;
    const count = (existing?.count ?? 0) + 1;
    this.accounts.set(email, { count, expiresAt: now + LOCK_MS });
    return count >= MAX_FAILURES ? LOCK_MS : 0;
  }

  success(email: string, now = Date.now()): number {
    const wait = this.accountWait(email, now);
    if (!wait) this.accounts.delete(email);
    return wait;
  }

  private accountWait(email: string, now: number) {
    const record = this.active(this.accounts, email, now);
    return record && record.count >= MAX_FAILURES ? record.expiresAt - now : 0;
  }

  private active(records: Map<string, Counter>, key: string, now: number) {
    const record = records.get(key);
    if (record && record.expiresAt > now) return record;
    records.delete(key);
    return undefined;
  }
}
