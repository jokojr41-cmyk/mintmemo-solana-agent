# Problem Identification — Superteam Long Tail, AI Agents track

Written 2026-12-11 (WIB), before building, from the official listing facts
supplied in the audit. Submit deadline: 2026-12-16 06:59 WIB.
CoinGecko Analyst API claim deadline: 2026-12-13 06:59 WIB.

## Exact core problem (one sentence)

A Solana token buyer cannot quickly tell which risk claims about a mint are
actually supported by current market/holder data and on-chain state, so the
agent must autonomously gather CoinGecko + Solana RPC evidence for one mint
and produce a due-diligence memo where every number is sourced, timestamped,
and separated into facts, inferences, and unknowns — with no buy/sell advice
and no transaction signing.

## What is judged (official criteria, in stated order) → design response

1. **Usefulness** — one mint in, one decision-ready risk memo out in seconds;
   answers the real pre-trade question "what could hurt me here, and how do
   we know?" instead of showing a generic dashboard.
2. **Quality of CoinGecko data use** — CoinGecko Onchain is the core:
   token data + top pools (liquidity, volume, tx counts, pool age),
   token info (GT Score, holders distribution, mint/freeze authority,
   honeypot flag, developer holding), top holders (Analyst+), pool trades.
   Each field feeds a named deterministic check; nothing decorative.
3. **End-to-end execution** — the agent runs a visible multi-step workflow
   (validate → fetch market → fetch security/holders → fetch trades →
   verify on-chain → cross-check → memo) with a trace showing step status,
   duration, source, and failures. Partial failures degrade to "unknown",
   never to fabricated values.
4. **Solana integration** — direct read-only JSON-RPC verification:
   `getAccountInfo` (mint authority/freeze authority/decimals/supply from
   the mint account itself), `getTokenSupply`, `getTokenLargestAccounts`
   (largest token-account concentration). CoinGecko claims are cross-checked
   against chain state; disagreements are surfaced, not hidden.
5. **Design / demo** — single-screen memo: posture summary, check table with
   severity, evidence ledger (facts / inferences / unknowns), workflow
   trace. Fixture mode is conspicuously labelled so a judge can run it
   without a key and never mistake synthetic data for live data.

Track-specific bar: the agent must do real work reliably and ground its
answers in data. Hence: deterministic checks (no LLM hallucination surface),
evidence IDs cited by every check, timestamps on every fact.

## Hard gates / traps

- Project built during hackathon window; one project, one track (AI Agents).
- CoinGecko API must be core; Solana use must be meaningful — both are.
- Deliverables: live demo or repo, public GitHub repo, ≤3 min video
  (YouTube/Loom/X), README with setup + `.env.example` (no real keys) +
  "How CoinGecko API is used" + "How Solana is used" + 2–4 screenshots/GIF,
  CoinGecko data attribution.
- Disqualifiers: leaked API key, fabricated results, mockup without a
  working product, meaningless API use, reskinned Builder Kit recipe.
  → Fixture data is synthetic, labelled in UI/API/README, and never
  presented as live; live mode is env-gated server-side.
- "Build in public" on X appears in how-to-start, not eligibility/
  deliverables; video via YouTube/Loom. If the submit form forces X,
  stop (user boundary).
- Only top 3 per track pay cash (3,000/2,000/1,250 USDC); 4th–5th get API
  plans. Entry must be excellent, not merely functional.

## What a winning entry does that a generic one does not

- Cross-verifies CoinGecko security fields against raw Solana mint-account
  state and reports agreement/disagreement explicitly.
- Separates facts, inferences, and unknowns; every check cites evidence IDs.
- Degrades honestly: missing Analyst-only data becomes "unknown", with the
  reason, instead of a silent zero or an invented score.
- No composite "safety score" pretending precision; a posture summary counts
  flags/watches/unknowns in the checked set only.
- Read-only by construction: no wallet, no signing, no recommendations.

## Verified endpoints (official docs, checked 2026-12-11)

CoinGecko (pro base `https://pro-api.coingecko.com/api/v3`, header
`x-cg-pro-api-key`; demo base `https://api.coingecko.com/api/v3`, header
`x-cg-demo-api-key`):

- `GET /onchain/networks/solana/tokens/{address}?include=top_pools`
  — price, FDV, market cap, total reserve, 24h volume, top pools with
  reserve, pool_created_at, transactions (buys/sells/buyers/sellers),
  price_change_percentage, volume_usd. (docs.coingecko.com/reference/token-data-contract-address)
- `GET /onchain/networks/solana/tokens/{address}/info`
  — gt_score + details, gt_verified, holders{count, distribution_percentage
  {top_10,11_20,21_40,rest}, last_updated}, mint_authority,
  freeze_authority, is_honeypot, developer_holding_percentage,
  launchpad_details. Holders data is Beta. (…/token-info-contract-address)
- `GET /onchain/networks/solana/tokens/{address}/top_holders?holders=10`
  — Analyst+ only; max 40 for Solana; holders[]{rank,address,label,amount,
  percentage,value}. Beta. (…/top-token-holders-token-address)
- `GET /onchain/networks/solana/pools/{pool_address}/trades`
  — recent pool trades (endpoint overview; response shape to confirm with
  Analyst key). Token-level trades `/tokens/{address}/trades` is Analyst+.

Solana JSON-RPC (solana.com/developers/docs/rpc/http), POST JSON-RPC 2.0:

- `getAccountInfo` params `[mint, {encoding:"jsonParsed", commitment:"confirmed"}]`
- `getTokenSupply` params `[mint, {commitment:"confirmed"}]`
- `getTokenLargestAccounts` params `[mint, {commitment:"confirmed"}]`
  (20 largest token accounts; note: token accounts, not necessarily
  distinct owners — pool vaults included, so concentration is an upper bound)

## Requires Analyst key verification (not yet proven live)

- Exact `top_holders` and pool `trades` response fields on the granted key.
- Whether token-info holders/security fields populate for long-tail mints.
- Rate-limit behaviour at 500 RPM Analyst; caching strategy for demo.
