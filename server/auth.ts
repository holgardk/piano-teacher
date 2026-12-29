import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

export function hashPin(pin: string): string {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${scryptSync(pin, salt, 32).toString('hex')}`;
}

export function checkPin(pin: string, stored: string): boolean {
  const [saltHex, hashHex] = stored.split(':');
  if (!saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = scryptSync(pin, Buffer.from(saltHex, 'hex'), expected.length);
  return timingSafeEqual(expected, actual);
}

export const validPin = (pin: unknown): pin is string => typeof pin === 'string' && /^\d{4}$/.test(pin);

/** Short-lived parent sessions, kept in memory; a server restart logs parents out. */
export class ParentSessions {
  private tokens = new Map<string, number>();
  constructor(private readonly ttlMs = 30 * 60 * 1000) {}

  create(): string {
    const token = randomBytes(24).toString('hex');
    this.tokens.set(token, Date.now() + this.ttlMs);
    return token;
  }

  valid(token: unknown): boolean {
    if (typeof token !== 'string') return false;
    const exp = this.tokens.get(token);
    if (!exp) return false;
    if (exp < Date.now()) {
      this.tokens.delete(token);
      return false;
    }
    this.tokens.set(token, Date.now() + this.ttlMs);
    return true;
  }
}

/** Simple per-key failure limiter so a kid cannot brute-force the 4-digit parent PIN. */
export class FailureLimiter {
  private fails = new Map<string, { n: number; until: number }>();
  constructor(private readonly max = 5, private readonly lockMs = 5 * 60 * 1000) {}

  blocked(key: string): boolean {
    const f = this.fails.get(key);
    return !!f && f.n >= this.max && f.until > Date.now();
  }

  fail(key: string): void {
    const f = this.fails.get(key);
    const n = f && f.until > Date.now() ? f.n + 1 : 1;
    this.fails.set(key, { n, until: Date.now() + this.lockMs });
  }

  ok(key: string): void {
    this.fails.delete(key);
  }
}
