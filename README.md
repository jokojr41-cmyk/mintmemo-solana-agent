# MintMemo — Solana Token Due-Diligence Agent

Built for the **Superteam Long Tail Hackathon (CoinGecko × Superteam), AI Agents track**.

Paste a Solana mint address. The agent autonomously gathers market, pool,
holder and security data from the CoinGecko API, verifies the critical claims
against raw Solana on-chain state, runs deterministic risk checks, and
returns an evidence memo that separates **facts**, **inferences**, and
**unknowns** — every number sourced and timestamped. It is read-only by
construction: no wallet, no transaction signing, no buy/sell recommendations,
and no composite "safety score" pretending to precision.

## Run it

Requires Node.js ≥ 20. No dependencies.

```bash
npm test     # unit tests
npm start    # http://localhost:4173
```

Without an API key the app runs in **fixture mode**: synthetic demo data,
conspicuously labelled in the UI, API response, and fixture file — never
presented as live data. This lets anyone evaluate the full workflow offline.

### Live mode

```bash
cp .env.example .env   # then fill in COINGECKO_API_KEY; keep .env mode 600
npm start              # server loads local .env; host env vars take precedence
```

Then choose **Live** in the UI, or call
`GET /api/analyze?mode=live&mint=<MINT>`. The key stays server-side and is
never sent to the browser. Partial upstream failures degrade individual
checks to `unknown` with the failure shown in the workflow trace — values
are never fabricated. Public-demo guards are built in: live analyses are
rate-limited per IP (10/min), cached for 60s per mint, and capped at 4
concurrent, so demo traffic cannot burn the API quota. Fixture data only
ever describes the synthetic fixture mint — it is never attached to a
user-supplied mint.

## How CoinGecko API is used

CoinGecko Onchain data is the core of every memo (network `solana`):

| Endpoint | What the agent does with it |
|---|---|
| `GET /onchain/networks/solana/tokens/{address}?include=top_pools` | Price, FDV, market cap, total reserve, 24h volume; top pools with reserve, `pool_created_at`, 24h buys/sells — feeds liquidity, pool-age, volume/liquidity and buy/sell-balance checks |
| `GET /onchain/networks/solana/tokens/{address}/info` | GT Score, GT Verified, holder count + distribution (`top_10` etc.), mint/freeze authority, honeypot flag, developer holding — feeds security and concentration checks |
| `GET /onchain/networks/solana/tokens/{address}/top_holders?holders=10` | Analyst+ top-holder list (rank, label, % of supply) — summed and cross-checked against the distribution `top_10` figure; conflicts are surfaced |

Auth: `x-cg-pro-api-key` against `pro-api.coingecko.com` (Analyst/Lite/Pro),
or `x-cg-demo-api-key` against `api.coingecko.com` for Demo keys, selected by
`COINGECKO_PLAN`. Data attribution is shown in the UI footer.

## How Solana is used

Direct read-only JSON-RPC verification against the mint itself
(`SOLANA_RPC_URL`, default mainnet-beta public endpoint):

| Method | Purpose |
|---|---|
| `getAccountInfo` (`jsonParsed`) | Mint authority, freeze authority, decimals from the mint account — cross-checked against CoinGecko's claims; disagreements are surfaced and chain state wins |
| `getTokenSupply` | Total supply for concentration math |
| `getTokenLargestAccounts` | Largest token-account share of supply (upper bound on single-wallet control; pool vaults included, and the memo says so) |

No other RPC methods are called. Nothing is signed or sent.

## Agent workflow

1. Validate mint (base58 → exactly 32 bytes).
2. Fetch CoinGecko token data + top pools.
3. Fetch CoinGecko security/holder info.
4. Fetch CoinGecko top holders (Analyst+; failure degrades gracefully).
5. Read Solana mint account, supply, largest accounts.
6. Cross-check sources; run 17 deterministic risk checks, each citing
   evidence IDs and documenting its threshold basis. Implausible values
   (negative reserves, percentages >100, future pool dates, string
   booleans) degrade to `unknown`, never to a pass.
7. Rank findings, compute evidence coverage (explicitly not a safety
   score), and plan the next investigations adaptively from what failed
   or is missing.
8. Compose memo: posture (insufficient-evidence / elevated-flags / caution /
   no-major-flags-in-checked-set), top findings, next investigations,
   check table, top holders, evidence ledger, workflow trace. Exportable
   as JSON or Markdown.

## Live verification (2026-12-11)

Verified with the hackathon Analyst key (server-side only; key never printed
or committed) against four real Solana mints. CoinGecko ping/auth returned
200. Results after the live-shape fixes below:

| Profile | Token | Posture | Coverage | Counts (flag/watch/pass/unknown) | Latency |
|---|---|---|---:|---|---:|
| Established liquid | Jupiter (JUP) | elevated-flags | 16/17 (94%) | 1/1/14/1 | ~1.5s |
| Stablecoin | USD Coin (USDC) | elevated-flags | 10/17 (59%) | 2/1/7/7 | ~1.4s |
| Memecoin | Bonk (BONK) | caution | 16/17 (94%) | 0/3/13/1 | ~0.8s |
| New/thin, selected from live `new_pools` | Froggie (pump-fun) | elevated-flags | 12/17 (71%) | 3/3/6/5 | ~1.2s |

Live payloads forced five corrections: quote-side pools are excluded from
pool checks (USDC top pools were other tokens' pools); null token reserve/
volume falls back to returned base-pool sums as a labelled lower bound;
`is_honeypot:"unknown"` plus observed base-pool sells is a watch item (exit
evidence), never a safety pass; market-cap/FDV above 102% is an unknown
scope mismatch (global mcap vs Solana-supply FDV); and a known hard flag is
never hidden behind many unknowns. The public Solana RPC rate-limited
`getTokenLargestAccounts` (HTTP 429) on every live run, so that check
degrades to unknown after one bounded attempt instead of retrying.

## Deployment (public demo)

The API key must stay server-side: the browser only calls this app's
`/api/analyze`, and the Node server calls CoinGecko with the secret header.
Never use a `NEXT_PUBLIC_`/`VITE_`-style public variable and never ship the
key in static hosting.

Recommended free route with no code adaptation: **Render free Node web
service** using the included `render.yaml` (`COINGECKO_API_KEY` declared
`sync:false`, entered only in Render's dashboard). Free services can
cold-start after idle, so wake the demo before judging/recording; fixture
mode remains available and labelled. Cloudflare Workers secrets are also
sound but would require porting the Node server and in-memory guards.

## Screenshots

Screenshot capture is pending: the build environment has no Chromium/Chrome/
Firefox/Playwright/Selenium binary. Capture these live-mode shots into
`docs/screenshots/` before submission (see `SUBMISSION_PACKAGE.md` for the
full shot list): memo top + coverage, risk-check table, evidence ledger,
agent trace + next investigations. Verify no API key, `.env`, email or chat
is visible in any image.

## Demo script (≤3 minutes)

1. Problem (20s): a mint's risk claims are scattered; dashboards show
   numbers without provenance.
2. Live run on a real mint (60s): agent fetches CoinGecko market/security/
   holder data, verifies authorities against the Solana mint account,
   runs 17 checks; point at top findings + evidence IDs.
3. Honesty features (40s): unknowns stay unknown, source disagreements
   surface with chain winning, coverage is not a safety score, fixture
   mode is labelled synthetic.
4. Agent decision layer (30s): ranked findings and the adaptive
   next-investigation queue; export the memo as Markdown.
5. Close (10s): read-only by construction — no wallet, no signing, no
   buy/sell advice.

## Honest limitations

- Holder distribution and top-holders data are Beta per CoinGecko docs.
- Largest-account concentration includes pool vaults; it is an upper bound.
- A clean memo means "no major flags in the checked set", never "safe".
- Metadata (name/logo/socials) is unvetted unless GT Verified.

## License

MIT — see [LICENSE](LICENSE).
