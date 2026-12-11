// MintMemo core: deterministic, evidence-grounded due-diligence agent.
// No LLM, no wallet, no signing, no buy/sell recommendations.

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

/** Decode base58 to bytes; returns null on invalid input. */
export function base58Decode(str) {
  if (typeof str !== 'string' || str.length === 0) return null;
  let zeros = 0;
  while (zeros < str.length && str[zeros] === '1') zeros++;
  const bytes = [0];
  for (const ch of str) {
    const val = B58.indexOf(ch);
    if (val === -1) return null;
    let carry = val;
    for (let i = 0; i < bytes.length; i++) {
      carry += bytes[i] * 58;
      bytes[i] = carry & 0xff;
      carry >>= 8;
    }
    while (carry) { bytes.push(carry & 0xff); carry >>= 8; }
  }
  const out = new Uint8Array(zeros + (str === '1'.repeat(str.length) ? 0 : bytes.length));
  for (let i = 0; i < bytes.length && zeros + i < out.length; i++) {
    out[out.length - 1 - i] = bytes[i];
  }
  return out;
}

/** A Solana mint must be base58 decoding to exactly 32 bytes. */
export function validateMint(mint) {
  if (typeof mint !== 'string') return { ok: false, error: 'mint must be a string' };
  const trimmed = mint.trim();
  if (trimmed.length < 32 || trimmed.length > 44) {
    return { ok: false, error: 'mint length must be 32–44 base58 characters' };
  }
  const decoded = base58Decode(trimmed);
  if (!decoded || decoded.length !== 32) {
    return { ok: false, error: 'mint does not decode to a 32-byte Solana public key' };
  }
  return { ok: true, mint: trimmed };
}

export const num = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

export function evidence(kind, label, value, source, endpoint, observedAt, id = null) {
  return { id, kind, label, value, source, endpoint, observedAt };
}

/** Strict percentage: returns null for missing/out-of-range/implausible values. */
export const pct = (v) => {
  const n = num(v);
  return n === null || n < 0 || n > 100 ? null : n;
};
/** Strict non-negative number. */
export const nonNeg = (v) => {
  const n = num(v);
  return n === null || n < 0 ? null : n;
};
/** Strict boolean-ish parser: true/false/'yes'/'no' only, else null. */
export const boolish = (v) => {
  if (v === true || v === 'yes') return true;
  if (v === false || v === 'no') return false;
  return null;
};

function check(id, title, severity, detail, evidenceIds, basis) {
  return { id, title, severity, detail, evidenceIds, basis };
}

/**
 * Run deterministic risk checks over a normalized snapshot.
 * Snapshot shape is produced by adapters (fixture or live); see adapters.js.
 * Every check cites evidence; missing data yields severity "unknown".
 */
export function runChecks(s, now = new Date()) {
  const at = now.toISOString();
  const ev = [];
  let seq = 0;
  const add = (kind, label, value, source, endpoint) => {
    const e = evidence(kind, label, value, source, endpoint, at, `E${++seq}`);
    ev.push(e); return e.id;
  };
  const checks = [];
  const cg = s.coingecko ?? {};
  const rpc = s.solana ?? {};
  const info = cg.info ?? {};
  const token = cg.token ?? {};
  const pools = Array.isArray(cg.pools) ? cg.pools : [];
  // Only pools where the mint is the base asset describe this token's own
  // market. Quote-side pools (common for USDC) are excluded from pool
  // checks; fixture/legacy pools without a role are treated as base.
  const basePools = pools.filter(p => p.role !== 'quote');
  const sumBasePools = (field) => {
    const vals = basePools.map(p => nonNeg(p[field])).filter(v => v !== null);
    return vals.length ? vals.reduce((a, b) => a + b, 0) : null;
  };

  // --- Authorities: CoinGecko claim cross-checked against mint account ---
  const cgMintAuth = info.mintAuthority ?? null;   // 'yes' | 'no' | null
  const cgFreezeAuth = info.freezeAuthority ?? null;
  const rpcMintAuth = rpc.mintAuthority ?? undefined; // string | null | undefined(unavailable)
  const rpcFreezeAuth = rpc.freezeAuthority ?? undefined;

  const authCheck = (id, title, cgVal, rpcVal, riskText) => {
    const ids = [];
    if (cgVal !== null) ids.push(add('fact', `${title} (CoinGecko)`, cgVal, 'CoinGecko token info', cg.endpoints?.info ?? null));
    if (rpcVal !== undefined) ids.push(add('fact', `${title} (Solana mint account)`, rpcVal === null ? 'revoked (null)' : rpcVal, 'Solana RPC getAccountInfo', 'getAccountInfo'));
    if (cgVal === null && rpcVal === undefined) {
      ids.push(add('unknown', `${title} unavailable from both sources`, null, 'agent', null));
      return check(id, title, 'unknown', 'Neither CoinGecko nor Solana RPC returned this field.', ids);
    }
    const active = rpcVal !== undefined ? rpcVal !== null : cgVal === 'yes';
    const disagree = cgVal !== null && rpcVal !== undefined &&
      ((cgVal === 'yes') !== (rpcVal !== null));
    if (disagree) {
      ids.push(add('inference', `${title}: sources disagree; chain state treated as authoritative`, null, 'agent cross-check', null));
    }
    return check(id, title, active ? 'flag' : 'pass',
      active ? riskText : `${title} is revoked; this specific risk is closed.${disagree ? ' Note: CoinGecko disagreed with chain state.' : ''}`,
      ids);
  };
  checks.push(authCheck('mint-authority', 'Mint authority', cgMintAuth, rpcMintAuth,
    'Mint authority is still active: supply can be inflated by the authority holder.'));
  checks.push(authCheck('freeze-authority', 'Freeze authority', cgFreezeAuth, rpcFreezeAuth,
    'Freeze authority is still active: token accounts can be frozen by the authority holder.'));

  // --- Honeypot flag ---
  {
    const ids = [];
    const hp = boolish(info.isHoneypot ?? null);
    if (hp === null) {
      ids.push(add('unknown', 'Honeypot status unknown', info.isHoneypot ?? null, 'CoinGecko token info', cg.endpoints?.info ?? null));
      const sells = basePools.map(p => nonNeg(p.tx24h?.sells)).filter(v => v !== null);
      const totalSells = sells.length ? sells.reduce((a, b) => a + b, 0) : null;
      if (totalSells !== null && totalSells > 0) {
        // Live Solana payloads return is_honeypot:"unknown" even for JUP/
        // USDC/BONK. Observed sells are exit evidence, not proof of safety.
        ids.push(add('fact', 'Sells observed in returned base pools (24h)', totalSells, 'CoinGecko top pools', cg.endpoints?.token ?? null));
        checks.push(check('honeypot', 'Honeypot / exit evidence', 'watch',
          `CoinGecko honeypot status is unknown, but ${totalSells} sells were observed in returned base pools over 24h. Exits have occurred; this does not prove every holder can exit.`, ids));
      } else {
        checks.push(check('honeypot', 'Honeypot / exit evidence', 'unknown', 'CoinGecko reports honeypot status as unknown and no base-pool sells were observed; not treated as safe.', ids));
      }
    } else {
      ids.push(add('fact', 'Honeypot flag', String(hp), 'CoinGecko token info', cg.endpoints?.info ?? null));
      checks.push(check('honeypot', 'Honeypot flag', hp ? 'flag' : 'pass',
        hp ? 'CoinGecko flags this token as a honeypot.' : 'CoinGecko does not flag this token as a honeypot.', ids));
    }
  }

  // --- Liquidity ---
  {
    const ids = [];
    const reportedReserve = nonNeg(token.totalReserveUsd);
    const poolReserve = sumBasePools('reserveUsd');
    // Fallback only when CoinGecko reports null; an implausible reported
    // value must stay unknown rather than being masked by pool sums.
    const reserve = reportedReserve ?? (token.totalReserveUsd == null ? poolReserve : null);
    if (reserve === null) {
      ids.push(add('unknown', 'Total reserve (USD) unavailable', null, 'CoinGecko token data', cg.endpoints?.token ?? null));
      checks.push(check('liquidity', 'Total liquidity reserve', 'unknown', 'No reserve figure returned.', ids));
    } else {
      if (reportedReserve !== null) {
        ids.push(add('fact', 'Total reserve across pools (USD)', reserve, 'CoinGecko token data', cg.endpoints?.token ?? null));
      } else {
        // New launchpad tokens can have total_reserve_in_usd:null while
        // their pool reserve is present. Sum returned base pools as a
        // labelled lower bound instead of reporting liquidity unknown.
        ids.push(add('inference', 'Reserve lower bound from returned base pools (USD)', Number(reserve.toFixed(2)), 'agent calculation from CoinGecko top pools', cg.endpoints?.token ?? null));
      }
      const sev = reserve < 10_000 ? 'flag' : reserve < 100_000 ? 'watch' : 'pass';
      checks.push(check('liquidity', 'Total liquidity reserve', sev,
        `${reportedReserve !== null ? 'Total reserve' : 'Returned base-pool reserve (lower bound)'} is $${reserve.toLocaleString('en-US', { maximumFractionDigits: 0 })}. ` +
        (sev === 'flag' ? 'Very thin liquidity: small sells can move price drastically and exit may be impossible.'
          : sev === 'watch' ? 'Modest liquidity: slippage risk on anything but small trades.'
          : 'Liquidity is comparatively deep for a long-tail token.'), ids));
    }
  }

  // --- Oldest / largest pool age ---
  {
    const ids = [];
    const ages = basePools.map(p => p.createdAt ? (now - new Date(p.createdAt)) / 86400000 : null).filter(v => v !== null && Number.isFinite(v) && v >= 0);
    if (!ages.length) {
      ids.push(add('unknown', 'Base-pool creation time unavailable', null, 'CoinGecko top pools', cg.endpoints?.token ?? null));
      checks.push(check('pool-age', 'Pool age (returned base pools)', 'unknown',
        pools.length && !basePools.length
          ? 'Returned top pools use this mint only as the quote asset, so their age does not describe this token market.'
          : 'No pool_created_at returned for base pools.', ids));
    } else {
      const oldest = Math.max(...ages);
      ids.push(add('fact', 'Oldest returned base-pool age (days)', Number(oldest.toFixed(2)), 'CoinGecko top pools', cg.endpoints?.token ?? null));
      const sev = oldest < 1 ? 'flag' : oldest < 14 ? 'watch' : 'pass';
      checks.push(check('pool-age', 'Pool age (returned base pools)', sev,
        `Oldest returned base pool is ${oldest.toFixed(1)} days old (not necessarily the token's first pool).` +
        (sev === 'pass' ? '' : ' Young pools have little track record and higher rug/abandonment risk.'), ids));
    }
  }

  // --- Holder concentration (CoinGecko distribution) ---
  {
    const ids = [];
    const top10 = pct(info.holders?.distribution?.top_10);
    const count = nonNeg(info.holders?.count);
    if (count !== null) ids.push(add('fact', 'Holder count', count, 'CoinGecko token info (beta)', cg.endpoints?.info ?? null));
    if (top10 === null) {
      ids.push(add('unknown', 'Top-10 holder share unavailable', null, 'CoinGecko token info (beta)', cg.endpoints?.info ?? null));
      checks.push(check('holder-concentration', 'Top-10 holder concentration', 'unknown', 'Holder distribution not returned (beta coverage).', ids));
    } else {
      ids.push(add('fact', 'Top-10 holders share of supply (%)', top10, 'CoinGecko token info (beta)', cg.endpoints?.info ?? null));
      const sev = top10 > 50 ? 'flag' : top10 > 30 ? 'watch' : 'pass';
      checks.push(check('holder-concentration', 'Top-10 holder concentration', sev,
        `Top 10 holders control ${top10.toFixed(1)}% of supply (includes pool vaults/CEX/treasury wallets).` +
        (sev === 'pass' ? '' : ' Concentrated supply means few wallets can crash the price.'), ids));
    }
  }

  // --- Largest token account (Solana RPC, upper bound incl. pool vaults) ---
  {
    const ids = [];
    const pctVal = pct(rpc.largestAccountPct);
    if (pctVal === null) {
      ids.push(add('unknown', 'Largest token-account share unavailable', null, 'Solana RPC', 'getTokenLargestAccounts'));
      checks.push(check('largest-account', 'Largest token account (RPC)', 'unknown', 'RPC largest-accounts data unavailable.', ids));
    } else {
      ids.push(add('fact', 'Largest token account share of supply (%)', Number(pctVal.toFixed(2)), 'Solana RPC getTokenLargestAccounts + getTokenSupply', 'getTokenLargestAccounts'));
      ids.push(add('inference', 'Largest account may be a pool vault, so this is an upper bound on single-wallet control', null, 'agent', null));
      const sev = pctVal > 50 ? 'flag' : pctVal > 25 ? 'watch' : 'pass';
      checks.push(check('largest-account', 'Largest token account (RPC)', sev,
        `Largest single token account holds ${pctVal.toFixed(1)}% of supply (upper bound; often a pool vault).`, ids));
    }
  }

  // --- Developer holding ---
  {
    const ids = [];
    const dev = pct(info.developerHoldingPct);
    if (dev === null) {
      ids.push(add('unknown', 'Developer holding unavailable', null, 'CoinGecko token info', cg.endpoints?.info ?? null));
      checks.push(check('dev-holding', 'Developer holding', 'unknown', 'No developer holding figure returned.', ids));
    } else {
      ids.push(add('fact', 'Developer holding (% of supply)', dev, 'CoinGecko token info', cg.endpoints?.info ?? null));
      const sev = dev > 20 ? 'flag' : dev > 5 ? 'watch' : 'pass';
      checks.push(check('dev-holding', 'Developer holding', sev,
        `Developer wallet holds ${dev.toFixed(1)}% of supply.`, ids));
    }
  }

  // --- GT Score (reported, never treated as proof of safety) ---
  {
    const ids = [];
    const gtRaw = num(info.gtScore); const gt = gtRaw !== null && gtRaw >= 0 && gtRaw <= 100 ? gtRaw : null;
    if (gt === null) {
      ids.push(add('unknown', 'GT Score unavailable', null, 'CoinGecko token info', cg.endpoints?.info ?? null));
      checks.push(check('gt-score', 'GeckoTerminal GT Score', 'unknown', 'No GT Score returned.', ids));
    } else {
      ids.push(add('fact', 'GT Score (0–100)', Number(gt.toFixed(1)), 'CoinGecko token info', cg.endpoints?.info ?? null));
      const sev = gt < 30 ? 'flag' : gt < 60 ? 'watch' : 'pass';
      checks.push(check('gt-score', 'GeckoTerminal GT Score', sev,
        `GT Score is ${gt.toFixed(1)}/100. This is CoinGecko's aggregate signal, not a safety guarantee.`, ids));
    }
  }

  // --- Volume vs liquidity (wash-trading / churn signal) ---
  {
    const ids = [];
    const vol = nonNeg(token.volume24hUsd) ?? (token.volume24hUsd == null ? sumBasePools('volume24hUsd') : null);
    const reserve = nonNeg(token.totalReserveUsd) ?? (token.totalReserveUsd == null ? sumBasePools('reserveUsd') : null);
    if (vol === null || reserve === null || reserve === 0) {
      ids.push(add('unknown', '24h volume / liquidity ratio unavailable', null, 'CoinGecko token data', cg.endpoints?.token ?? null));
      checks.push(check('volume-liquidity', '24h volume vs liquidity', 'unknown', 'Volume or reserve missing.', ids));
    } else {
      const ratio = vol / reserve;
      ids.push(add('fact', '24h volume (USD)', vol, 'CoinGecko token data', cg.endpoints?.token ?? null));
      ids.push(add('inference', 'Volume/liquidity ratio', Number(ratio.toFixed(2)), 'agent calculation', null));
      const sev = ratio > 10 ? 'flag' : ratio > 3 ? 'watch' : 'pass';
      checks.push(check('volume-liquidity', '24h volume vs liquidity', sev,
        `24h volume is ${ratio.toFixed(1)}× total liquidity.` +
        (sev === 'pass' ? '' : ' Extreme churn relative to liquidity can indicate wash trading or a fragile, hype-driven market.'), ids));
    }
  }

  // --- Buy/sell balance on largest pool (24h) ---
  {
    const ids = [];
    const main = basePools.slice().sort((a, b) => (num(b.reserveUsd) ?? 0) - (num(a.reserveUsd) ?? 0))[0];
    const buys = nonNeg(main?.tx24h?.buys), sells = nonNeg(main?.tx24h?.sells);
    if (!main || buys === null || sells === null || buys + sells === 0) {
      ids.push(add('unknown', '24h buy/sell counts unavailable', null, 'CoinGecko top pools', cg.endpoints?.token ?? null));
      checks.push(check('buy-sell-balance', '24h buy/sell balance (main base pool)', 'unknown',
        pools.length && !basePools.length ? 'Returned top pools are quote-side only; their flow is not this token\'s buy/sell balance.' : 'Transaction counts not returned.', ids));
    } else {
      const sellShare = sells / (buys + sells);
      ids.push(add('fact', `Main pool 24h buys/sells`, `${buys}/${sells}`, 'CoinGecko top pools', cg.endpoints?.token ?? null));
      const sev = sellShare > 0.75 ? 'flag' : sellShare > 0.6 ? 'watch' : 'pass';
      checks.push(check('buy-sell-balance', '24h buy/sell balance (main base pool)', sev,
        `${(sellShare * 100).toFixed(0)}% of main base-pool transactions in 24h were sells.`, ids));
    }
  }

  // --- Metadata verification ---
  {
    const ids = [];
    const verified = boolish(info.gtVerified ?? null);
    if (verified === null) {
      ids.push(add('unknown', 'GT Verified status unavailable', null, 'CoinGecko token info', cg.endpoints?.info ?? null));
      checks.push(check('metadata', 'Metadata verification', 'unknown', 'Verification status not returned.', ids));
    } else {
      ids.push(add('fact', 'GT Verified', String(info.gtVerified), 'CoinGecko token info', cg.endpoints?.info ?? null));
      checks.push(check('metadata', 'Metadata verification', verified ? 'pass' : 'watch',
        verified ? 'Token metadata is GT Verified.' : 'Metadata is unvetted; name/logo/socials may impersonate another project.', ids));
    }
  }

  // --- Supply/decimals cross-check ---
  {
    const ids = [];
    const cgDecRaw = num(token.decimals), rpcDecRaw = num(rpc.decimals);
    const cgDec = Number.isInteger(cgDecRaw) && cgDecRaw >= 0 && cgDecRaw <= 18 ? cgDecRaw : null;
    const rpcDec = Number.isInteger(rpcDecRaw) && rpcDecRaw >= 0 && rpcDecRaw <= 18 ? rpcDecRaw : null;
    if (cgDec === null || rpcDec === null) {
      ids.push(add('unknown', 'Decimals cross-check unavailable', null, 'CoinGecko + Solana RPC', null));
      checks.push(check('decimals-xcheck', 'Decimals cross-check', 'unknown', 'Decimals missing from at least one source.', ids));
    } else {
      ids.push(add('fact', 'Decimals (CoinGecko / RPC)', `${cgDec} / ${rpcDec}`, 'CoinGecko token data + Solana RPC', cg.endpoints?.token ?? null));
      checks.push(check('decimals-xcheck', 'Decimals cross-check', cgDec === rpcDec ? 'pass' : 'flag',
        cgDec === rpcDec ? 'Decimals agree across sources.' : 'Decimals disagree across sources — data integrity problem; do not trust derived prices.', ids));
    }
  }

  // --- Liquidity concentration: dependence on a single pool ---
  {
    const ids = [];
    const returnedReserve = sumBasePools('reserveUsd');
    const main = basePools.slice().sort((a, b) => (nonNeg(b.reserveUsd) ?? 0) - (nonNeg(a.reserveUsd) ?? 0))[0];
    const mainReserve = nonNeg(main?.reserveUsd);
    if (returnedReserve === null || returnedReserve === 0 || mainReserve === null) {
      ids.push(add('unknown', 'Main base-pool share of returned liquidity unavailable', null, 'CoinGecko top pools', cg.endpoints?.token ?? null));
      checks.push(check('liquidity-concentration', 'Liquidity concentration (returned base pools)', 'unknown',
        pools.length && !basePools.length ? 'Returned top pools are quote-side only; concentration cannot be inferred from them.' : 'Pool-level reserve split not returned.', ids));
    } else {
      // Denominator is the sum of returned base pools, not token
      // total_reserve_in_usd: live USDC data mixes quote-side pool reserve
      // with token-side totals and produced a meaningless 2060% share.
      const share = (mainReserve / returnedReserve) * 100;
      ids.push(add('fact', 'Main base-pool reserve (USD)', mainReserve, 'CoinGecko top pools', cg.endpoints?.token ?? null));
      ids.push(add('inference', 'Main-pool share of returned base-pool reserve (%)', Number(share.toFixed(1)), 'agent calculation', null));
      const sev = share > 90 ? 'watch' : 'pass';
      checks.push(check('liquidity-concentration', 'Liquidity concentration (returned base pools)', sev,
        `Main base pool holds ${share.toFixed(0)}% of reserve across ${basePools.length} returned base pool${basePools.length === 1 ? '' : 's'}.` +
        (sev === 'watch' ? ' Exit depends on one pool; if it is drained or migrates, liquidity can vanish at once.' : ' Liquidity is not wholly dependent on one returned pool.'), ids));
    }
  }

  // --- Holder distribution integrity: buckets must sum to ~100% ---
  {
    const ids = [];
    const d = info.holders?.distribution ?? {};
    const buckets = ['top_10', '11_20', '21_40', 'rest'].map(k => pct(d[k]));
    if (buckets.some(b => b === null)) {
      ids.push(add('unknown', 'Holder distribution buckets incomplete', null, 'CoinGecko token info (beta)', cg.endpoints?.info ?? null));
      checks.push(check('distribution-integrity', 'Holder distribution integrity', 'unknown', 'Distribution buckets missing or out of range; concentration figures should be treated cautiously.', ids));
    } else {
      const sum = buckets.reduce((a, b) => a + b, 0);
      ids.push(add('inference', 'Holder distribution bucket sum (%)', Number(sum.toFixed(1)), 'agent calculation', null));
      const ok = Math.abs(sum - 100) <= 2;
      checks.push(check('distribution-integrity', 'Holder distribution integrity', ok ? 'pass' : 'watch',
        ok ? `Distribution buckets sum to ${sum.toFixed(1)}%, internally consistent.`
           : `Distribution buckets sum to ${sum.toFixed(1)}%, not ~100% — beta data may be stale or partial; do not over-trust concentration figures.`, ids));
    }
  }

  // --- Top holders list (Analyst+): labels + summed share vs distribution ---
  {
    const ids = [];
    const holders = Array.isArray(cg.topHolders) ? cg.topHolders : [];
    const shares = holders.map(h => pct(h.percentage)).filter(v => v !== null);
    if (!holders.length || !shares.length) {
      ids.push(add('unknown', 'Top-holder list unavailable (Analyst+ endpoint)', null, 'CoinGecko top holders', cg.endpoints?.topHolders ?? null));
      checks.push(check('top-holders', 'Top-holder list (Analyst+)', 'unknown', 'No top-holder rows returned; labelled-wallet review not possible.', ids));
    } else {
      const sum = shares.reduce((a, b) => a + b, 0);
      const labelled = holders.filter(h => h.label).length;
      const unlabelledShare = holders.reduce((acc, h) => acc + (h.label ? 0 : (pct(h.percentage) ?? 0)), 0);
      ids.push(add('fact', `Top-holder rows returned / labelled`, `${holders.length} / ${labelled}`, 'CoinGecko top holders', cg.endpoints?.topHolders ?? null));
      ids.push(add('inference', 'Summed top-holder share (%)', Number(sum.toFixed(1)), 'agent calculation', null));
      ids.push(add('inference', 'Unlabelled top-holder share (%)', Number(unlabelledShare.toFixed(1)), 'agent calculation', null));
      const top10 = pct(info.holders?.distribution?.top_10);
      const mismatch = top10 !== null && ((holders.length >= 10 && Math.abs(sum - top10) > 5) || sum > top10 + 5);
      if (mismatch) ids.push(add('inference', 'Top-holder sum disagrees with distribution top_10 by >5pp; beta data conflict', null, 'agent cross-check', null));
      checks.push(check('top-holders', 'Top-holder list (Analyst+)', mismatch ? 'watch' : 'pass',
        `${holders.length} holder rows (${labelled} labelled) sum to ${sum.toFixed(1)}% of supply; ${unlabelledShare.toFixed(1)}% is unlabelled.` +
        (mismatch ? ` This conflicts with distribution top_10 (${top10.toFixed(1)}%); treat both cautiously.` : ' Consistent with distribution data where comparable.'), ids));
    }
  }

  // --- Market-cap vs FDV sanity ---
  {
    const ids = [];
    const mcap = nonNeg(token.marketCapUsd), fdv = nonNeg(token.fdvUsd);
    if (mcap === null || fdv === null || fdv === 0) {
      ids.push(add('unknown', 'Market cap / FDV unavailable', null, 'CoinGecko token data', cg.endpoints?.token ?? null));
      checks.push(check('mcap-fdv', 'Market cap vs FDV', 'unknown', 'Market cap or FDV not returned.', ids));
    } else {
      const ratio = mcap / fdv;
      ids.push(add('fact', 'Market cap / FDV (USD)', `${Math.round(mcap)} / ${Math.round(fdv)}`, 'CoinGecko token data', cg.endpoints?.token ?? null));
      ids.push(add('inference', 'Circulating share implied by mcap/FDV', Number(ratio.toFixed(3)), 'agent calculation', null));
      // Live USDC: market_cap_usd is global while fdv_usd reflects Solana
      // supply, so ratio >1 is a scope mismatch, not proof of bad data.
      const sev = ratio > 1.02 ? 'unknown' : ratio < 0.2 ? 'watch' : 'pass';
      checks.push(check('mcap-fdv', 'Market cap vs FDV', sev,
        ratio > 1.02 ? 'Market cap exceeds on-chain FDV, indicating different scopes (for example global market cap vs Solana-supply FDV); ratio is not comparable and is left unknown.'
        : ratio < 0.2 ? `Only ${(ratio*100).toFixed(0)}% of FDV is in market cap; large non-circulating supply can dilute holders if released.`
        : `Market cap is ${(ratio*100).toFixed(0)}% of FDV; no extreme locked-supply overhang in this figure.`, ids));
    }
  }

  const BASIS = {
    'mint-authority': 'Active authority can inflate supply; revoked is the only pass.',
    'freeze-authority': 'Active authority can freeze holder accounts; revoked is the only pass.',
    'honeypot': 'CoinGecko honeypot flag; unknown plus observed base-pool sells is watch (exit evidence), never a safety pass.',
    'liquidity': 'Flag < $10k reserve, watch < $100k; if token total is null, returned base-pool reserve is a labelled lower bound.',
    'pool-age': 'Flag oldest returned base pool < 1 day, watch < 14 days; quote-side pools are excluded.',
    'holder-concentration': 'Flag top-10 > 50%, watch > 30% (includes vaults/CEX/treasury).',
    'largest-account': 'Flag > 50%, watch > 25% of supply in one token account (upper bound).',
    'dev-holding': 'Flag > 20%, watch > 5% developer-held supply.',
    'gt-score': 'Flag < 30, watch < 60; aggregate signal only, never proof of safety.',
    'volume-liquidity': 'Flag 24h volume > 10x reserve, watch > 3x; churn/wash signal.',
    'buy-sell-balance': 'Flag sells > 75% of main base-pool tx, watch > 60%; quote-side pools excluded.',
    'metadata': 'Unverified metadata can impersonate another project.',
    'decimals-xcheck': 'Cross-source disagreement means derived prices cannot be trusted.',
    'liquidity-concentration': 'Watch when one base pool holds > 90% of returned base-pool reserve.',
    'distribution-integrity': 'Beta distribution buckets should sum to ~100% (±2pp).',
    'top-holders': 'Analyst+ holder rows cross-checked against distribution top_10 (±5pp); unlabelled share shown separately.',
    'mcap-fdv': 'Watch mcap/FDV < 20% (dilution overhang); >102% is unknown scope mismatch, not a pass.',
  };
  for (const c of checks) c.basis = BASIS[c.id] ?? null;

  const counts = { flag: 0, watch: 0, pass: 0, unknown: 0 };
  for (const c of checks) counts[c.severity]++;
  // A known hard flag must not be hidden behind missing data: a brand-new
  // thin token can have many unknowns and still clearly merit elevated
  // flags. Insufficient-evidence is for no-flag cases dominated by gaps.
  const posture = counts.flag > 0 ? 'elevated-flags'
    : counts.unknown >= Math.ceil(checks.length / 2) ? 'insufficient-evidence'
    : counts.watch > 0 ? 'caution' : 'no-major-flags-in-checked-set';

  return { checks, evidence: ev, counts, posture };
}

export const POSTURE_TEXT = {
  'insufficient-evidence': 'Insufficient evidence — too many checks could not be completed. Absence of data is not safety.',
  'elevated-flags': 'Elevated risk flags present in the checked set. Review each flag before any decision.',
  'caution': 'Caution — no hard flags, but watch items need review.',
  'no-major-flags-in-checked-set': 'No major flags in the checked set. This is not a safety guarantee and not a recommendation.',
};

/** Ranked findings + adaptive next-investigation queue (agent decision layer). */
export function summarize(checks, counts) {
  const rank = { flag: 0, watch: 1, unknown: 2, pass: 3 };
  const topFindings = checks
    .filter(c => c.severity !== 'pass')
    .sort((a, b) => rank[a.severity] - rank[b.severity])
    .slice(0, 5)
    .map(c => ({ id: c.id, title: c.title, severity: c.severity, detail: c.detail, evidenceIds: c.evidenceIds }));
  const byId = Object.fromEntries(checks.map(c => [c.id, c.severity]));
  const next = [];
  const ask = (priority, action, reason) => next.push({ priority, action, reason });
  if (byId['mint-authority'] === 'flag' || byId['freeze-authority'] === 'flag')
    ask(1, 'Identify the active authority wallet and whether it is a known team/multisig address', 'Active authority is the highest-impact single-wallet risk in this memo.');
  if (byId['liquidity'] === 'flag' || byId['liquidity-concentration'] === 'watch')
    ask(1, 'Check whether liquidity is locked/burned and simulate exit slippage at your intended size', 'Thin or single-pool liquidity determines whether exit is possible at all.');
  if (byId['holder-concentration'] !== 'pass' || byId['largest-account'] !== 'pass' || byId['top-holders'] !== 'pass')
    ask(2, 'Label the largest holders (pool vault, CEX, treasury, or unknown wallet) before trusting concentration figures', 'Concentration includes vaults; unlabelled control is the real risk.');
  if (counts.unknown > 0)
    ask(2, `Re-run when missing data is available (${counts.unknown} unknown check${counts.unknown > 1 ? 's' : ''})`, 'Unknowns are listed explicitly; absence of data is not safety.');
  if (byId['volume-liquidity'] !== 'pass' || byId['buy-sell-balance'] !== 'pass')
    ask(3, 'Inspect recent pool trades for wash patterns and one-sided sell pressure', 'Churn relative to liquidity can be manufactured.');
  if (!next.length)
    ask(3, 'Re-check before acting; authorities, liquidity and holders can change after this memo', 'A clean checked set is a point-in-time result, not a guarantee.');
  next.sort((a, b) => a.priority - b.priority);
  const known = checks.length - counts.unknown;
  return {
    topFindings,
    nextInvestigations: next.slice(0, 5),
    coverage: { known, total: checks.length, percent: Math.round((known / checks.length) * 100) },
  };
}

/** Assemble the full memo from a snapshot + workflow trace. */
export function buildMemo(snapshot, trace, now = new Date()) {
  const { checks, evidence: ev, counts, posture } = runChecks(snapshot, now);
  const summary = summarize(checks, counts);
  return {
    product: 'MintMemo — Solana token due-diligence agent',
    mode: snapshot.mode, // 'fixture' | 'live'
    fixture: snapshot.mode === 'fixture',
    ...(snapshot.fixtureWarning ? { fixtureWarning: snapshot.fixtureWarning } : {}),
    mint: snapshot.mint,
    token: {
      name: snapshot.coingecko?.token?.name ?? null,
      symbol: snapshot.coingecko?.token?.symbol ?? null,
      priceUsd: nonNeg(snapshot.coingecko?.token?.priceUsd),
      marketCapUsd: nonNeg(snapshot.coingecko?.token?.marketCapUsd),
      fdvUsd: nonNeg(snapshot.coingecko?.token?.fdvUsd),
    },
    pools: (snapshot.coingecko?.pools ?? []).map(p => ({
      address: p.address, name: p.name, dex: p.dex, role: p.role ?? 'base',
      reserveUsd: nonNeg(p.reserveUsd), createdAt: p.createdAt ?? null,
      volume24hUsd: nonNeg(p.volume24hUsd),
    })),
    topHolders: (snapshot.coingecko?.topHolders ?? []).slice(0, 10).map(h => ({
      rank: h.rank ?? null, address: h.address ?? null, label: h.label ?? null,
      percentage: pct(h.percentage), valueUsd: nonNeg(h.valueUsd),
    })),
    solanaSlot: snapshot.solana?.slot ?? null,
    posture,
    postureText: POSTURE_TEXT[posture] + (counts.unknown ? ` ${counts.unknown} check${counts.unknown === 1 ? ' remains' : 's remain'} unknown.` : ''),
    counts,
    coverage: summary.coverage,
    agentDecisions: [
      ...trace.filter(t => t.status === 'failed').map(t => `Degraded gracefully after failed step "${t.step}" (${t.source}): affected checks became unknown, no values fabricated.`),
      ...ev.filter(e => e.kind === 'inference' && /disagree|conflict/i.test(e.label)).map(e => `Source conflict surfaced (${e.id}): ${e.label}.`),
      ...(counts.unknown ? [`Planned re-investigation for ${counts.unknown} unknown check(s) instead of treating missing data as safe.`] : []),
      'Ranked findings by severity and generated a prioritized next-investigation queue from the actual results.',
    ],
    topFindings: summary.topFindings,
    nextInvestigations: summary.nextInvestigations,
    checks, evidence: ev, trace,
    disclaimer: 'Read-only research memo. Not financial advice, not a buy/sell recommendation, and not a safety guarantee. Verify critical facts on-chain before acting.',
    generatedAt: now.toISOString(),
  };
}
