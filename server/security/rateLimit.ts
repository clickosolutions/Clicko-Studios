import { createHmac } from 'node:crypto';
import { Pool } from 'pg';
import { postgresTransport, monitorPostgresPool } from './postgres';
import type { RequestHandler } from 'express';

export type RatePolicy = { name: string; limit: number; seconds: number };
export type RateResult = { count: number; retryAfter: number };
export interface RateStore { consume(key: string, policy: RatePolicy): Promise<RateResult>; close?(): Promise<void> }
export function requestPolicy(method: string, path: string): RatePolicy | null {
  if (['/health', '/ready', '/capabilities'].includes(path) || method === 'OPTIONS') return null;
  if (path === '/governance/billing/webhook') return { name: 'signed-webhook', limit: 120, seconds: 60 };
  if (path.startsWith('/governance/auth/') && method !== 'GET') return { name: 'auth', limit: 30, seconds: 900 };
  if (method !== 'GET' && (path.startsWith('/ai/') || path.startsWith('/klic/'))) return { name: 'ai', limit: 30, seconds: 60 };
  if (method !== 'GET' && path.startsWith('/v1/')) return { name: 'media-write', limit: 30, seconds: 60 };
  return { name: 'api', limit: 600, seconds: 60 };
}

/** Real local adapter for controlled tests only, not a distributed production limiter. */
export class LocalRateStore implements RateStore {
  private windows = new Map<string, { count: number; until: number }>();
  constructor(private clock = Date.now) {}
  async consume(key: string, policy: RatePolicy) {
    const now = this.clock();
    for (const [id, row] of this.windows) if (row.until <= now) this.windows.delete(id);
    if (this.windows.size >= 10000 && !this.windows.has(key)) throw new Error('RATE_STORE_CAPACITY');
    const row = this.windows.get(key) || { count: 0, until: now + policy.seconds * 1000 };
    row.count++;
    this.windows.set(key, row);
    return { count: row.count, retryAfter: Math.max(1, Math.ceil((row.until - now) / 1000)) };
  }
}

export class PostgresRateStore implements RateStore {
  private pool: Pool;
  private ready: Promise<unknown>;
  private nextCleanup = 0;
  constructor(connectionString: string) {
    this.pool = new Pool({ ...postgresTransport(connectionString,true), max: 2, connectionTimeoutMillis: 3000, statement_timeout: 3000 });
    monitorPostgresPool(this.pool,'rate-limit');
    this.ready = this.pool.query(`CREATE TABLE IF NOT EXISTS clicko_rate_limits (
      key_hash text PRIMARY KEY, hits integer NOT NULL CHECK(hits>0), expires_at timestamptz NOT NULL
    ); CREATE INDEX IF NOT EXISTS clicko_rate_limits_expiry_idx ON clicko_rate_limits(expires_at)`);
    void this.ready.catch(()=>undefined); // startup/readiness reports failure; no detached rejection.
  }
  async check() { await this.ready; await this.pool.query('SELECT 1'); }
  async consume(key: string, policy: RatePolicy) {
    await this.ready;
    // Bounded, indexed cleanup, at most once/minute per process; no background timer.
    if (Date.now() >= this.nextCleanup) {
      this.nextCleanup = Date.now() + 60_000;
      await this.pool.query(`DELETE FROM clicko_rate_limits WHERE key_hash IN
        (SELECT key_hash FROM clicko_rate_limits WHERE expires_at < now()-interval '1 day' ORDER BY expires_at LIMIT 1000)`);
    }
    const { rows } = await this.pool.query(`INSERT INTO clicko_rate_limits(key_hash,hits,expires_at)
      VALUES($1,1,now()+($2 * interval '1 second')) ON CONFLICT(key_hash) DO UPDATE SET
      hits=CASE WHEN clicko_rate_limits.expires_at<=now() THEN 1 ELSE clicko_rate_limits.hits+1 END,
      expires_at=CASE WHEN clicko_rate_limits.expires_at<=now() THEN EXCLUDED.expires_at ELSE clicko_rate_limits.expires_at END
      RETURNING hits, GREATEST(1,CEIL(EXTRACT(EPOCH FROM expires_at-now()))) AS retry_after`, [key, policy.seconds]);
    return { count: Number(rows[0].hits), retryAfter: Number(rows[0].retry_after) };
  }
  async close() { await this.pool.end(); }
}

export function requestRateLimiter(store: RateStore, secret: string): RequestHandler {
  if (secret.length < 32) throw new Error('RATE_LIMIT_SECRET_REQUIRED');
  return async (req, res, next) => {
    const policy = requestPolicy(req.method, req.path);
    if (!policy) return next();
    const key = createHmac('sha256', secret).update(policy.name + ':' + (req.ip || req.socket.remoteAddress || 'unknown')).digest('hex');
    try {
      const result = await store.consume(key, policy);
      res.setHeader('X-RateLimit-Limit', policy.limit);
      res.setHeader('X-RateLimit-Remaining', Math.max(0, policy.limit - result.count));
      if (result.count > policy.limit) {
        res.setHeader('Retry-After', result.retryAfter);
        return void res.status(429).json({ code: 'RATE_LIMITED', error: 'Muitas solicitações. Aguarde antes de tentar novamente.' });
      }
      next();
    } catch {
      res.setHeader('Retry-After', 5);
      res.status(503).json({ code: 'SAFETY_SERVICE_UNAVAILABLE', error: 'O controle de segurança está temporariamente indisponível.' });
    }
  };
}
