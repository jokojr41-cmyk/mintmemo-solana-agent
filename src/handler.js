// Shared MintMemo HTTP handling for the local Node server and Vercel
// Functions. Read-only; the CoinGecko key is read only from server-side
// environment variables and is never included in responses or logs.
//
// Rate-limit, cache and concurrency state are deliberately in-memory. On
// Vercel they therefore apply per warm function instance, not globally
// across every instance/region. They still blunt repeat-view quota burn,
// but they are not a distributed quota guarantee.
import { validateMint, buildMemo } from './agent.js';
import { configFromEnv, liveSnapshot, fixtureSnapshot } from './adapters.js';

export const SECURITY_HEADERS = Object.freeze({
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'cache-control': 'no-store',
  'content-security-policy': "default-src 'self' blob:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'",
  'x-frame-options': 'DENY',
});

/** Fixed-window per-key rate limiter. */
export class RateLimiter {
  constructor(limit, windowMs) { this.limit = limit; this.windowMs = windowMs; this.hits = new Map(); }
  allow(key, now = Date.now()) {
    const rec = this.hits.get(key);
    if (!rec || now - rec.start >= this.windowMs) {
      this.hits.set(key, { start: now, count: 1 });
      if (this.hits.size > 10000) this.hits.clear();
      return { ok: true, remaining: this.limit - 1 };
    }
    if (rec.count >= this.limit) {
      return { ok: false, retryAfterSec: Math.ceil((rec.start + this.windowMs - now) / 1000) };
    }
    rec.count++;
    return { ok: true, remaining: this.limit - rec.count };
  }
}

/** TTL cache for live memos (protects CoinGecko quota on repeat views). */
export class TtlCache {
  constructor(ttlMs, maxEntries = 200) { this.ttlMs = ttlMs; this.max = maxEntries; this.map = new Map(); }
  get(key, now = Date.now()) {
    const rec = this.map.get(key);
    if (!rec) return null;
    if (now - rec.at >= this.ttlMs) { this.map.delete(key); return null; }
    return rec.value;
  }
  set(key, value, now = Date.now()) {
    if (this.map.size >= this.max) this.map.delete(this.map.keys().next().value);
    this.map.set(key, { at: now, value });
  }
}

const liveLimiter = new RateLimiter(10, 60_000);   // 10 live analyses / min / IP / instance
const fixtureLimiter = new RateLimiter(60, 60_000);
const liveCache = new TtlCache(60_000);
let inFlightLive = 0;
const MAX_IN_FLIGHT_LIVE = 4;

export function sendResponse(req, res, status, type, body, extra = {}) {
  res.writeHead(status, {
    'content-type': type,
    ...SECURITY_HEADERS,
    ...extra,
  });
  // HEAD must return the same headers as GET with no response body.
  res.end(req?.method === 'HEAD' ? undefined : body);
}

export function sendJson(req, res, status, obj, extra = {}) {
  return sendResponse(req, res, status, 'application/json', JSON.stringify(obj), extra);
}

export function clientIp(req) {
  const forwarded = req?.headers?.['x-forwarded-for'];
  const firstForwarded = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  if (typeof firstForwarded === 'string' && firstForwarded.trim()) {
    return firstForwarded.split(',')[0].trim();
  }
  const realIp = req?.headers?.['x-real-ip'];
  if (typeof realIp === 'string' && realIp.trim()) return realIp.trim();
  return req?.socket?.remoteAddress || 'unknown';
}

export function healthBody(cfg = configFromEnv()) {
  return {
    ok: true,
    product: 'MintMemo',
    liveModeConfigured: Boolean(cfg.cgKey),
    coingeckoPlan: cfg.cgPlan,
    fixtureMode: 'always available, synthetic and labelled',
    guards: 'live: 10/min/IP, 60s cache, max 4 concurrent (per warm server/function instance)',
  };
}

export async function analyze(mintInput, mode, ip = 'local', cfg = configFromEnv()) {
  const trace = [];
  const v = validateMint(mintInput ?? '');
  trace.push({ step: 'Validate mint address (base58, 32 bytes)', source: 'agent', status: v.ok ? 'ok' : 'failed', ms: 0, completedAt: new Date().toISOString(), ...(v.ok ? {} : { error: v.error }) });
  if (!v.ok) return { status: 400, body: { error: v.error, trace } };

  const useLive = mode === 'live';
  if (useLive && !cfg.cgKey) {
    return {
      status: 503,
      body: { error: 'Live mode is not configured on this deployment; fixture mode remains available and labelled.', trace },
    };
  }

  const gate = (useLive ? liveLimiter : fixtureLimiter).allow(ip);
  if (!gate.ok) {
    return { status: 429, body: { error: `Rate limit: try again in ${gate.retryAfterSec}s. This protects the shared demo API quota.`, trace }, headers: { 'retry-after': String(gate.retryAfterSec) } };
  }

  if (useLive) {
    const cached = liveCache.get(v.mint);
    if (cached) return { status: 200, body: { ...cached, cache: 'hit (<=60s old, same warm instance)' } };
    if (inFlightLive >= MAX_IN_FLIGHT_LIVE) {
      return { status: 503, body: { error: 'Demo is busy with other live analyses; retry in a few seconds.', trace }, headers: { 'retry-after': '5' } };
    }
    inFlightLive++;
    try {
      const snapshot = await liveSnapshot(v.mint, cfg, trace);
      trace.push({ step: 'Cross-check sources + run deterministic risk checks', source: 'agent', status: 'ok', ms: 0, completedAt: new Date().toISOString() });
      trace.push({ step: 'Rank findings + plan next investigations', source: 'agent', status: 'ok', ms: 0, completedAt: new Date().toISOString() });
      const memo = buildMemo(snapshot, trace);
      liveCache.set(v.mint, memo);
      return { status: 200, body: { ...memo, cache: 'miss' } };
    } finally { inFlightLive--; }
  }

  const snapshot = await fixtureSnapshot(v.mint, trace);
  trace.push({ step: 'Cross-check sources + run deterministic risk checks', source: 'agent', status: 'ok', ms: 0, completedAt: new Date().toISOString() });
  trace.push({ step: 'Rank findings + plan next investigations', source: 'agent', status: 'ok', ms: 0, completedAt: new Date().toISOString() });
  return { status: 200, body: buildMemo(snapshot, trace) };
}

function methodAllowed(req, res) {
  if (req.method === 'GET' || req.method === 'HEAD') return true;
  sendJson(req, res, 405, { error: 'method not allowed' }, { allow: 'GET, HEAD' });
  return false;
}

export async function handleHealth(req, res) {
  if (!methodAllowed(req, res)) return;
  return sendJson(req, res, 200, healthBody());
}

export async function handleAnalyze(req, res) {
  if (!methodAllowed(req, res)) return;
  try {
    const url = new URL(req.url || '/api/analyze', 'http://localhost');
    const mode = url.searchParams.get('mode') === 'live' ? 'live' : 'fixture';
    const { status, body, headers } = await analyze(
      url.searchParams.get('mint'),
      mode,
      clientIp(req),
    );
    return sendJson(req, res, status, body, headers);
  } catch {
    // Deliberately generic: upstream errors must never echo credentials,
    // request headers, environment values, or provider response bodies.
    return sendJson(req, res, 502, { error: 'analysis failed; retry shortly or use labelled fixture mode' });
  }
}
