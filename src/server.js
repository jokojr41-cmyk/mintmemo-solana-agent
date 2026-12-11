// MintMemo local/public-demo server. Node stdlib only. Read-only; keys stay
// server-side. Public-demo guards: per-IP rate limit, live-result cache,
// concurrency cap — a judge-facing demo must not burn the API quota.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { validateMint, buildMemo } from './agent.js';
import { configFromEnv, liveSnapshot, fixtureSnapshot } from './adapters.js';

const cfg = configFromEnv();
const indexHtml = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');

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

const liveLimiter = new RateLimiter(10, 60_000);   // 10 live analyses / min / IP
const fixtureLimiter = new RateLimiter(60, 60_000);
const liveCache = new TtlCache(60_000);
let inFlightLive = 0;
const MAX_IN_FLIGHT_LIVE = 4;

const send = (res, status, type, body, extra = {}) => {
  res.writeHead(status, {
    'content-type': type,
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    'cache-control': 'no-store',
    'content-security-policy': "default-src 'self' blob:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'",
    'x-frame-options': 'DENY',
    ...extra,
  });
  res.end(body);
};
const json = (res, status, obj, extra) => send(res, status, 'application/json', JSON.stringify(obj), extra);

export async function analyze(mintInput, mode, ip = 'local') {
  const trace = [];
  const v = validateMint(mintInput ?? '');
  trace.push({ step: 'Validate mint address (base58, 32 bytes)', source: 'agent', status: v.ok ? 'ok' : 'failed', ms: 0, completedAt: new Date().toISOString(), ...(v.ok ? {} : { error: v.error }) });
  if (!v.ok) return { status: 400, body: { error: v.error, trace } };
  const useLive = mode === 'live';
  const gate = (useLive ? liveLimiter : fixtureLimiter).allow(ip);
  if (!gate.ok) {
    return { status: 429, body: { error: `Rate limit: try again in ${gate.retryAfterSec}s. This protects the shared demo API quota.`, trace }, headers: { 'retry-after': String(gate.retryAfterSec) } };
  }
  if (useLive) {
    const cached = liveCache.get(v.mint);
    if (cached) return { status: 200, body: { ...cached, cache: 'hit (<=60s old)' } };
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

const server = createServer(async (req, res) => {
  try {
    if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'method not allowed' });
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/') return send(res, 200, 'text/html; charset=utf-8', indexHtml);
    if (url.pathname === '/api/health') {
      return json(res, 200, {
        ok: true, product: 'MintMemo',
        liveModeConfigured: Boolean(cfg.cgKey),
        coingeckoPlan: cfg.cgPlan,
        fixtureMode: 'always available, synthetic and labelled',
        guards: 'live: 10/min/IP, 60s cache, max 4 concurrent',
      });
    }
    if (url.pathname === '/api/analyze') {
      const mode = url.searchParams.get('mode') === 'live' ? 'live' : 'fixture';
      const ip = req.socket.remoteAddress || 'unknown';
      const { status, body, headers } = await analyze(url.searchParams.get('mint'), mode, ip);
      return json(res, status, body, headers);
    }
    return json(res, 404, { error: 'not found' });
  } catch (err) {
    return json(res, 502, { error: String(err.message || err) });
  }
});

if (import.meta.url === `file://${process.argv[1]}`) {
  server.listen(cfg.port, () => {
    console.log(`MintMemo listening on http://localhost:${cfg.port}`);
    console.log(cfg.cgKey
      ? `Live mode configured (CoinGecko plan: ${cfg.cgPlan}). Fixture mode remains available and labelled.`
      : 'No COINGECKO_API_KEY set: fixture mode only (synthetic, labelled).');
  });
}
export default server;
