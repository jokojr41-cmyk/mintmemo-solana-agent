import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateMint, base58Decode, runChecks, buildMemo } from '../src/agent.js';
import { normalizeCoinGecko, normalizeSolana, fixtureSnapshot } from '../src/adapters.js';

test('mint validation: accepts 32-byte base58, rejects junk', () => {
  assert.equal(validateMint('11111111111111111111111111111111').ok, true);
  assert.equal(validateMint('So11111111111111111111111111111111111111112').ok, true);
  assert.equal(validateMint('not a mint!!').ok, false);
  assert.equal(validateMint('1111').ok, false);
  assert.equal(validateMint('').ok, false);
  assert.equal(validateMint(null).ok, false);
  assert.equal(base58Decode('0OIl'), null); // chars outside base58 alphabet
});

test('fixture snapshot produces flagged memo, labelled fixture', async () => {
  const trace = [];
  const snap = await fixtureSnapshot('11111111111111111111111111111111', trace);
  const memo = buildMemo(snap, trace, new Date('2026-12-11T04:00:00Z'));
  assert.equal(memo.fixture, true);
  assert.equal(memo.mode, 'fixture');
  assert.equal(memo.posture, 'elevated-flags'); // mint authority active + thin liquidity
  const byId = Object.fromEntries(memo.checks.map(c => [c.id, c]));
  assert.equal(byId['mint-authority'].severity, 'flag');
  assert.equal(byId['freeze-authority'].severity, 'pass');
  assert.equal(byId['honeypot'].severity, 'watch'); // unknown + observed sells = exit evidence, never a safety pass
  assert.equal(byId['liquidity'].severity, 'flag');
  assert.equal(byId['decimals-xcheck'].severity, 'pass');
  // every check cites evidence that exists
  const ids = new Set(memo.evidence.map(e => e.id));
  for (const c of memo.checks) {
    assert.ok(c.evidenceIds.length > 0, `${c.id} cites evidence`);
    for (const id of c.evidenceIds) assert.ok(ids.has(id));
  }
  assert.ok(!/buy|sell recommendation: (buy|sell)/i.test(memo.postureText));
});

test('empty snapshot degrades to insufficient-evidence, no fabricated passes', () => {
  const { checks, counts, posture } = runChecks({ coingecko: {}, solana: {} });
  assert.equal(posture, 'insufficient-evidence');
  assert.equal(counts.pass, 0);
  assert.ok(checks.every(c => c.severity === 'unknown'));
});

test('CoinGecko/RPC disagreement on mint authority is surfaced, chain wins', () => {
  const snap = {
    coingecko: { endpoints: {}, token: { decimals: 6, totalReserveUsd: '500000', volume24hUsd: '1000' },
      info: { mintAuthority: 'no', freezeAuthority: 'no', isHoneypot: false, gtScore: 80, gtVerified: true,
        developerHoldingPct: '1', holders: { count: 5000, distribution: { top_10: '10' } } },
      pools: [{ reserveUsd: '500000', createdAt: '2025-01-01T00:00:00Z', tx24h: { buys: 100, sells: 90 } }] },
    solana: { mintAuthority: 'SomeAuthority1111111111111111111111111111', freezeAuthority: null, decimals: 6, largestAccountPct: 5 },
  };
  const { checks, evidence } = runChecks(snap, new Date('2026-12-11T04:00:00Z'));
  const mint = checks.find(c => c.id === 'mint-authority');
  assert.equal(mint.severity, 'flag');
  assert.ok(evidence.some(e => e.kind === 'inference' && /disagree/.test(e.label)));
});

test('normalizeCoinGecko maps documented response shapes', () => {
  const tokenPayload = { data: { attributes: { name: 'X', symbol: 'X', decimals: 6, price_usd: '1.5',
      total_reserve_in_usd: '123456', volume_usd: { h24: '789' } } },
    included: [{ type: 'pool', attributes: { address: 'Pool1', name: 'X/SOL', reserve_in_usd: '100000',
      pool_created_at: '2026-01-01T00:00:00Z', volume_usd: { h24: '500' },
      transactions: { h24: { buys: 10, sells: 4 } } },
      relationships: { dex: { data: { id: 'raydium' } } } }] };
  const infoPayload = { data: { attributes: { gt_score: 55, gt_verified: true, mint_authority: 'no',
    freeze_authority: 'yes', is_honeypot: 'unknown', developer_holding_percentage: '3.2',
    holders: { count: 123, distribution_percentage: { top_10: '22.5' } } } } };
  const cg = normalizeCoinGecko(tokenPayload, infoPayload, null, 'MintX');
  assert.equal(cg.token.totalReserveUsd, '123456');
  assert.equal(cg.pools[0].dex, 'raydium');
  assert.equal(cg.pools[0].tx24h.buys, 10);
  assert.equal(cg.info.holders.distribution.top_10, '22.5');
  assert.deepEqual(cg.topHolders, []);
});

test('normalizeSolana parses mint account + concentration', () => {
  const rpc = normalizeSolana(
    { context: { slot: 123 }, value: { owner: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
      data: { parsed: { info: { mintAuthority: null, freezeAuthority: 'Auth1', decimals: 6 } } } } },
    { value: { amount: '1000000', decimals: 6, uiAmountString: '1' } },
    { value: [{ amount: '250000' }] });
  assert.equal(rpc.mintAuthority, null);
  assert.equal(rpc.freezeAuthority, 'Auth1');
  assert.equal(rpc.largestAccountPct, 25);
  // unavailable account -> authorities undefined (unknown), not revoked
  const missing = normalizeSolana(null, null, null);
  assert.equal(missing.mintAuthority, undefined);
  assert.equal(missing.largestAccountPct, null);
});
