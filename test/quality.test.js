import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runChecks, buildMemo, pct, boolish, summarize } from '../src/agent.js';
import { fixtureSnapshot, normalizeCoinGecko } from '../src/adapters.js';
import { RateLimiter, TtlCache, analyze } from '../src/server.js';

const healthy = () => ({
  coingecko: {
    endpoints: { token: '/t', info: '/i', topHolders: '/h' },
    token: { name: 'H', symbol: 'H', decimals: 6, priceUsd: '1', marketCapUsd: '900000', fdvUsd: '1000000', totalReserveUsd: '500000', volume24hUsd: '20000' },
    info: { gtScore: 85, gtVerified: true, mintAuthority: 'no', freezeAuthority: 'no', isHoneypot: false,
      developerHoldingPct: '1', holders: { count: 9000, distribution: { top_10: '12', '11_20': '8', '21_40': '10', rest: '70' } } },
    pools: [
      { address: 'P1', reserveUsd: '300000', createdAt: '2025-01-01T00:00:00Z', tx24h: { buys: 500, sells: 450 } },
      { address: 'P2', reserveUsd: '200000', createdAt: '2025-06-01T00:00:00Z', tx24h: { buys: 10, sells: 9 } },
    ],
    topHolders: Array.from({ length: 10 }, (_, i) => ({ rank: i + 1, address: `H${i}`, label: i === 0 ? 'pool' : null, percentage: '1.2' })),
  },
  solana: { mintAuthority: null, freezeAuthority: null, decimals: 6, largestAccountPct: 8, slot: 999 },
});

test('healthy snapshot: 17 checks, full coverage, no flags', () => {
  const memo = buildMemo({ mode: 'live', mint: 'M', ...healthy() }, [], new Date('2026-12-11T04:00:00Z'));
  assert.equal(memo.checks.length, 17);
  assert.equal(memo.counts.flag, 0);
  assert.equal(memo.coverage.percent, 100);
  assert.equal(memo.solanaSlot, 999);
  assert.equal(memo.topHolders.length, 10);
  assert.ok(memo.checks.every(c => c.basis), 'every check documents its basis/threshold');
  assert.ok(memo.nextInvestigations.length >= 1);
});

test('strict parsing: implausible values become unknown, never pass', () => {
  assert.equal(pct('150'), null);
  assert.equal(pct('-3'), null);
  assert.equal(boolish('false'), null); // string 'false' must not read as verified
  assert.equal(boolish(false), false);
  const s = healthy();
  s.coingecko.info.gtVerified = 'false';
  s.coingecko.info.isHoneypot = 'maybe';
  s.coingecko.info.developerHoldingPct = '250';
  s.coingecko.token.totalReserveUsd = '-100';
  const { checks } = runChecks(s, new Date('2026-12-11T04:00:00Z'));
  const byId = Object.fromEntries(checks.map(c => [c.id, c.severity]));
  assert.equal(byId['metadata'], 'unknown');
  assert.equal(byId['honeypot'], 'watch'); // implausible flag + observed sells: watch, never pass
  assert.equal(byId['dev-holding'], 'unknown');
  assert.equal(byId['liquidity'], 'unknown');
});

test('future pool date and distribution mismatch are surfaced', () => {
  const s = healthy();
  s.coingecko.pools = [{ reserveUsd: '500000', createdAt: '2999-01-01T00:00:00Z', tx24h: { buys: 1, sells: 1 } }];
  s.coingecko.info.holders.distribution = { top_10: '12', '11_20': '8', '21_40': '10', rest: '20' };
  const { checks } = runChecks(s, new Date('2026-12-11T04:00:00Z'));
  const byId = Object.fromEntries(checks.map(c => [c.id, c.severity]));
  assert.equal(byId['pool-age'], 'unknown');
  assert.equal(byId['distribution-integrity'], 'watch');
  assert.equal(byId['liquidity-concentration'], 'watch');
});

test('fixture never attaches synthetic data to a user mint', async () => {
  const trace = [];
  const snap = await fixtureSnapshot('So11111111111111111111111111111111111111112', trace);
  assert.equal(snap.mint, '11111111111111111111111111111111');
  assert.match(snap.fixtureWarning, /NOT analyzed/);
  const memo = buildMemo(snap, trace);
  assert.equal(memo.fixture, true);
  assert.ok(memo.topHolders.length >= 3);
  assert.ok(memo.topFindings.length >= 1);
  assert.equal(memo.topFindings[0].severity, 'flag');
});

test('partial data: coverage drops, unknowns ranked, next steps adapt', () => {
  const s = healthy();
  s.coingecko.info = {};
  s.coingecko.topHolders = [];
  const { checks, counts, posture } = runChecks(s, new Date('2026-12-11T04:00:00Z'));
  const sum = summarize(checks, counts);
  assert.ok(sum.coverage.percent < 100);
  assert.ok(counts.unknown >= 5);
  assert.ok(sum.nextInvestigations.some(n => /missing data/.test(n.action)));
  assert.notEqual(posture, 'no-major-flags-in-checked-set');
});

test('rate limiter and TTL cache guards', () => {
  const rl = new RateLimiter(2, 1000);
  assert.equal(rl.allow('a', 0).ok, true);
  assert.equal(rl.allow('a', 10).ok, true);
  assert.equal(rl.allow('a', 20).ok, false);
  assert.equal(rl.allow('a', 2000).ok, true);
  const cache = new TtlCache(1000);
  cache.set('k', 'v', 0);
  assert.equal(cache.get('k', 500), 'v');
  assert.equal(cache.get('k', 1500), null);
});

test('analyze: invalid mint 400 with trace; fixture 200 labelled', async () => {
  const bad = await analyze('junk!!', 'fixture', 'test-ip-1');
  assert.equal(bad.status, 400);
  assert.ok(bad.body.trace.length >= 1);
  const good = await analyze('11111111111111111111111111111111', 'fixture', 'test-ip-2');
  assert.equal(good.status, 200);
  assert.equal(good.body.fixture, true);
  assert.equal(good.body.checks.length, 17);
});

test('live-shape regressions: quote pools, derived reserve, exit evidence, posture', () => {
  const s = healthy();
  // USDC-like: returned top pools use the mint only as quote asset.
  s.coingecko.pools = [{ address: 'Q1', role: 'quote', reserveUsd: '900000000', createdAt: '2026-12-10T00:00:00Z', volume24hUsd: '1000', tx24h: { buys: 1, sells: 99 } }];
  s.coingecko.token.marketCapUsd = '69000000000';
  s.coingecko.token.fdvUsd = '8400000000';
  let byId = Object.fromEntries(runChecks(s, new Date('2026-12-11T04:00:00Z')).checks.map(c => [c.id, c.severity]));
  assert.equal(byId['pool-age'], 'unknown');
  assert.equal(byId['buy-sell-balance'], 'unknown');
  assert.equal(byId['liquidity-concentration'], 'unknown');
  assert.equal(byId['mcap-fdv'], 'unknown');

  // New launchpad token: token totals null, pool reserve/volume present.
  const n = healthy();
  n.coingecko.token.totalReserveUsd = null;
  n.coingecko.token.volume24hUsd = null;
  n.coingecko.token.marketCapUsd = null;
  n.coingecko.info = { gtVerified: false, mintAuthority: 'no', freezeAuthority: 'no', isHoneypot: 'unknown', developerHoldingPct: '0.17', holders: { count: null, distribution: null } };
  n.coingecko.pools = [{ address: 'P', role: 'base', reserveUsd: '286', createdAt: '2026-12-11T04:17:38Z', volume24hUsd: '571', tx24h: { buys: 45, sells: 38 } }];
  n.coingecko.topHolders = [];
  const out = runChecks(n, new Date('2026-12-11T04:20:00Z'));
  byId = Object.fromEntries(out.checks.map(c => [c.id, c.severity]));
  assert.equal(byId['liquidity'], 'flag');
  assert.equal(byId['pool-age'], 'flag');
  assert.equal(byId['honeypot'], 'watch');
  assert.equal(byId['liquidity-concentration'], 'watch');
  assert.equal(out.posture, 'elevated-flags');
  assert.ok(out.evidence.some(e => /lower bound/.test(e.label)));
});

test('normalizeCoinGecko marks base vs quote pool role from relationships', () => {
  const mint = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
  const payload = { data: { attributes: { name: 'USD Coin', symbol: 'USDC', coingecko_coin_id: 'usd-coin' } },
    included: [{ type: 'pool', attributes: { address: 'P', reserve_in_usd: '10' },
      relationships: { base_token: { data: { id: 'solana_OTHER' } }, quote_token: { data: { id: `solana_${mint}` } }, dex: { data: { id: 'raydium' } } } }] };
  const snap = normalizeCoinGecko(payload, null, null, mint);
  assert.equal(snap.pools[0].role, 'quote');
  assert.equal(snap.token.coingeckoCoinId, 'usd-coin');
});
