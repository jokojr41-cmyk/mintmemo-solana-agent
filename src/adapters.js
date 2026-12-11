// Data adapters: fixture (offline, synthetic, labelled) and live
// (CoinGecko Onchain + Solana JSON-RPC, read-only, env-gated).
import { readFile } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { num } from './agent.js';

const CG_BASES = {
  pro: 'https://pro-api.coingecko.com/api/v3',
  demo: 'https://api.coingecko.com/api/v3',
};

let localEnvLoaded = false;
function loadLocalEnv(env) {
  if (env !== process.env || localEnvLoaded) return;
  localEnvLoaded = true;
  // Local development convenience only. Hosted deployments should inject
  // secrets as environment variables; existing env vars always win and
  // values are never logged.
  const path = new URL('../.env', import.meta.url);
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && env[m[1]] === undefined) env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
}

export function configFromEnv(env = process.env) {
  loadLocalEnv(env);
  const plan = (env.COINGECKO_PLAN || 'pro').toLowerCase();
  return {
    cgKey: env.COINGECKO_API_KEY || null,
    cgPlan: plan === 'demo' ? 'demo' : 'pro',
    cgBase: CG_BASES[plan === 'demo' ? 'demo' : 'pro'],
    rpcUrl: env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com',
    port: Number(env.PORT || 4173),
  };
}

async function fetchJson(url, opts = {}, timeoutMs = 12000, retries = 1) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, { ...opts, signal: ctrl.signal });
      const text = await res.text();
      let body = null;
      try { body = JSON.parse(text); } catch { /* non-JSON */ }
      if (!res.ok) {
        const err = new Error(`HTTP ${res.status} from ${new URL(url).host}`);
        err.status = res.status;
        const retryAfter = Number(res.headers.get('retry-after'));
        err.retryAfterMs = Number.isFinite(retryAfter) ? Math.min(retryAfter * 1000, 5000) : null;
        throw err;
      }
      return body;
    } catch (err) {
      lastErr = err;
      const retryable = err.name === 'AbortError' || err.status === 429 || (err.status >= 500 && err.status < 600) || err.status === undefined;
      if (attempt >= retries || !retryable) break;
      await new Promise(r => setTimeout(r, err.retryAfterMs ?? 600 * (attempt + 1)));
    } finally { clearTimeout(t); }
  }
  throw lastErr;
}

/** Normalize CoinGecko token-data + token-info payloads into snapshot shape. */
export function normalizeCoinGecko(tokenPayload, infoPayload, topHoldersPayload, mint) {
  const a = tokenPayload?.data?.attributes ?? {};
  const included = Array.isArray(tokenPayload?.included) ? tokenPayload.included : [];
  const pools = included.filter(x => x.type === 'pool').map(p => {
    const pa = p.attributes ?? {};
    const baseId = p.relationships?.base_token?.data?.id ?? null;
    const quoteId = p.relationships?.quote_token?.data?.id ?? null;
    return {
      address: pa.address ?? null,
      name: pa.name ?? null,
      dex: p.relationships?.dex?.data?.id ?? null,
      // Live-data lesson: top pools for quote-heavy tokens (e.g. USDC) can
      // be pools where the mint is only the quote asset. Those pools must
      // not drive pool-age / buy-sell / concentration checks for the mint.
      role: baseId === `solana_${mint}` ? 'base' : quoteId === `solana_${mint}` ? 'quote' : 'unknown',
      reserveUsd: pa.reserve_in_usd ?? null,
      createdAt: pa.pool_created_at ?? null,
      volume24hUsd: pa.volume_usd?.h24 ?? null,
      tx24h: pa.transactions?.h24
        ? { buys: pa.transactions.h24.buys, sells: pa.transactions.h24.sells }
        : null,
    };
  });
  const ia = infoPayload?.data?.attributes ?? {};
  const holders = topHoldersPayload?.data?.attributes?.holders ?? [];
  return {
    endpoints: {
      token: `/onchain/networks/solana/tokens/${mint}?include=top_pools`,
      info: `/onchain/networks/solana/tokens/${mint}/info`,
      topHolders: `/onchain/networks/solana/tokens/${mint}/top_holders?holders=10`,
    },
    token: {
      name: a.name ?? null, symbol: a.symbol ?? null,
      coingeckoCoinId: a.coingecko_coin_id ?? ia.coingecko_coin_id ?? null,
      decimals: a.decimals ?? null, priceUsd: a.price_usd ?? null,
      fdvUsd: a.fdv_usd ?? null, marketCapUsd: a.market_cap_usd ?? null,
      totalReserveUsd: a.total_reserve_in_usd ?? null,
      volume24hUsd: a.volume_usd?.h24 ?? null,
    },
    info: {
      gtScore: ia.gt_score ?? null,
      gtVerified: ia.gt_verified ?? null,
      mintAuthority: ia.mint_authority ?? null,
      freezeAuthority: ia.freeze_authority ?? null,
      isHoneypot: ia.is_honeypot ?? null,
      developerHoldingPct: ia.developer_holding_percentage ?? null,
      holders: ia.holders
        ? { count: ia.holders.count ?? null, distribution: ia.holders.distribution_percentage ?? {} }
        : null,
    },
    pools,
    topHolders: Array.isArray(holders) ? holders.map(h => ({
      rank: h.rank, address: h.address, label: h.label ?? null,
      percentage: h.percentage, valueUsd: h.value ?? null,
    })) : [],
  };
}

/** Normalize Solana RPC results into snapshot shape. */
export function normalizeSolana(accountInfo, tokenSupply, largestAccounts) {
  const parsed = accountInfo?.value?.data?.parsed?.info ?? null;
  const supplyRaw = num(tokenSupply?.value?.amount);
  const largestRaw = num(largestAccounts?.value?.[0]?.amount);
  return {
    ownerProgram: accountInfo?.value?.owner ?? null,
    // undefined = unavailable; null = revoked; string = active authority
    mintAuthority: parsed ? (parsed.mintAuthority ?? null) : undefined,
    freezeAuthority: parsed ? (parsed.freezeAuthority ?? null) : undefined,
    decimals: parsed?.decimals ?? tokenSupply?.value?.decimals ?? null,
    supplyUi: tokenSupply?.value?.uiAmountString ?? null,
    largestAccountPct: supplyRaw && largestRaw !== null && supplyRaw > 0
      ? (largestRaw / supplyRaw) * 100 : null,
    slot: accountInfo?.context?.slot ?? null,
  };
}

async function rpc(cfg, method, params, timeoutMs = 12000, retries = 1) {
  const body = await fetchJson(cfg.rpcUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: method, method, params }),
  }, timeoutMs, retries);
  if (body?.error) throw new Error(`Solana RPC ${method} error ${body.error.code}: ${body.error.message}`);
  return body?.result ?? null;
}

const step = async (trace, name, source, fn) => {
  const started = Date.now();
  try {
    const value = await fn();
    trace.push({ step: name, source, status: 'ok', ms: Date.now() - started, completedAt: new Date().toISOString() });
    return value;
  } catch (err) {
    trace.push({ step: name, source, status: 'failed', ms: Date.now() - started, completedAt: new Date().toISOString(), error: String(err.message || err) });
    return null;
  }
};

/** Live snapshot. Partial failures degrade fields to unknown, never fabricate. */
export async function liveSnapshot(mint, cfg, trace) {
  if (!cfg.cgKey) throw new Error('COINGECKO_API_KEY is not set; live mode unavailable (fixture mode still works)');
  const headers = cfg.cgPlan === 'demo'
    ? { 'x-cg-demo-api-key': cfg.cgKey }
    : { 'x-cg-pro-api-key': cfg.cgKey };
  const cg = (path) => fetchJson(`${cfg.cgBase}${path}`, { headers });

  // Independent reads run concurrently; each failure degrades only its fields.
  const [tokenPayload, infoPayload, topHoldersPayload, accountInfo, tokenSupply, largest] =
    await Promise.all([
      step(trace, 'Fetch token market data + top pools', 'CoinGecko',
        () => cg(`/onchain/networks/solana/tokens/${mint}?include=top_pools`)),
      step(trace, 'Fetch token security/holder info', 'CoinGecko',
        () => cg(`/onchain/networks/solana/tokens/${mint}/info`)),
      step(trace, 'Fetch top holders (Analyst+)', 'CoinGecko',
        () => cg(`/onchain/networks/solana/tokens/${mint}/top_holders?holders=10`)),
      step(trace, 'Read mint account', 'Solana RPC',
        () => rpc(cfg, 'getAccountInfo', [mint, { encoding: 'jsonParsed', commitment: 'confirmed' }])),
      step(trace, 'Read token supply', 'Solana RPC',
        () => rpc(cfg, 'getTokenSupply', [mint, { commitment: 'confirmed' }])),
      step(trace, 'Read largest token accounts', 'Solana RPC',
        // Public mainnet RPC rate-limits this specific call (live-verified
        // HTTP 429). Do not retry it: one bounded attempt, then degrade to
        // unknown instead of adding ~5s to every memo.
        () => rpc(cfg, 'getTokenLargestAccounts', [mint, { commitment: 'confirmed' }], 7000, 0)),
    ]);
  trace.sort((a, b) => String(a.completedAt).localeCompare(String(b.completedAt)));

  return {
    mode: 'live', mint,
    coingecko: normalizeCoinGecko(tokenPayload, infoPayload, topHoldersPayload, mint),
    solana: normalizeSolana(accountInfo, tokenSupply, largest),
  };
}

/** Fixture snapshot: synthetic, conspicuously labelled everywhere. */
export async function fixtureSnapshot(requestedMint, trace) {
  const raw = await readFile(new URL('../fixtures/demo.json', import.meta.url), 'utf8');
  const fx = JSON.parse(raw);
  trace.push({ step: 'Load SYNTHETIC fixture data (not live)', source: 'fixture', status: 'ok', ms: 0, completedAt: new Date().toISOString() });
  return {
    mode: 'fixture',
    // Fixture data describes only the fixture mint; never attach it to a
    // user-supplied mint, which would mislabel synthetic data as that token.
    mint: fx.mint,
    ...(requestedMint && requestedMint !== fx.mint
      ? { fixtureWarning: `${fx._warning} Requested mint ${requestedMint} was NOT analyzed; showing the synthetic fixture token instead.` }
      : {}),
    ...(requestedMint && requestedMint !== fx.mint ? {} : { fixtureWarning: fx._warning }),
    coingecko: fx.coingecko,
    solana: fx.solana,
  };
}
