# MintMemo — Superteam Submission Package (user submits personally)

Bounty: **Superteam Long Tail Hackathon — AI Agents track** (CoinGecko × Superteam)
Deadline: **2026-12-16 06:59 WIB** (2026-12-15 23:59 UTC)
Decision: BOB builds everything; **Joko Jr submits the final entry personally**.
Do not submit until every placeholder below is replaced with a working public
URL and the pre-submit checklist passes.

## Identity (known)

- Name: **Joko Jr**
- Superteam Earn profile: https://superteam.fun/earn/t/frequent-coral-55
- GitHub profile: https://github.com/jokojr41-cmyk
- Country: Indonesia
- X handle: leave blank if optional. **Do not post to X for this entry.**

## Copy-paste fields

### Project title

```text
MintMemo — Solana Token Due-Diligence Agent
```

### One-liner

```text
Paste a Solana mint and MintMemo autonomously builds an evidence memo from CoinGecko market, pool, holder and security data, cross-verifies critical claims against Solana RPC, ranks the risks, and plans the next investigations — read-only, with facts, inferences and unknowns separated.
```

### Track

```text
AI Agents
```

### Description (long form)

```text
MintMemo is a read-only due-diligence agent for Solana tokens, built for the Long Tail AI Agents track.

The problem: before interacting with a long-tail token, its risk claims are scattered across market data, pool data, holder data, security flags and raw mint-account state. Dashboards show numbers without provenance, and a single composite "safety score" hides what is unknown.

What the agent does: paste a mint address and MintMemo validates it, concurrently gathers CoinGecko Onchain token data with top pools, token security/holder info, and Analyst+ top holders, then verifies mint authority, freeze authority, decimals and supply directly against Solana JSON-RPC. It runs 17 deterministic risk checks, each citing evidence IDs and documenting its threshold basis. Findings are ranked, evidence coverage is reported separately from risk (coverage is not a safety score), and the agent generates a prioritized next-investigation queue from the actual results.

Live-data honesty is built in. Quote-side pools are excluded from pool checks so a quote-heavy token such as USDC is not judged by other tokens' pools. When CoinGecko reports honeypot status as unknown but sells are observed in base pools, MintMemo reports exit evidence as a watch item, never as proof of safety. When a new launchpad token has null total reserve, returned base-pool reserve is used as a labelled lower bound. Missing or implausible data becomes unknown, source disagreements are surfaced with chain state winning, and synthetic fixture mode is conspicuously labelled and can never attach synthetic data to a user-supplied mint.

MintMemo is read-only by construction: no wallet connection, no transaction signing, no trading, and no buy/sell recommendations. The CoinGecko API key stays server-side, public-demo traffic is rate-limited and cached, and memos can be exported as JSON or Markdown.
```

### How CoinGecko API is used

```text
CoinGecko Onchain data is the core of every memo on network solana. GET /onchain/networks/solana/tokens/{address}?include=top_pools supplies price, FDV, market cap, total reserve, 24h volume and top pools with reserve, pool_created_at and 24h buys/sells. GET /onchain/networks/solana/tokens/{address}/info supplies GT Score, GT Verified, holder count and distribution, mint/freeze authority claims, honeypot status and developer holding. GET /onchain/networks/solana/tokens/{address}/top_holders?holders=10 supplies Analyst+ holder rows that are summed, split into labelled vs unlabelled share, and cross-checked against the distribution top_10 figure. These datasets drive 17 named risk checks; data is attributed in the UI and README.
```

### How Solana is used

```text
MintMemo verifies critical claims directly against Solana mainnet JSON-RPC: getAccountInfo (jsonParsed) reads mint authority, freeze authority and decimals from the mint account; getTokenSupply reads supply; getTokenLargestAccounts attempts largest-account concentration and degrades honestly to unknown when the public RPC rate-limits that call. CoinGecko authority claims are cross-checked against chain state, disagreements are surfaced, and chain state wins. No other RPC methods are called and nothing is signed or sent.
```

### URLs (replace placeholders before submitting)

```text
Live demo: https://mintmemo-solana-agent.vercel.app
GitHub repo: https://github.com/jokojr41-cmyk/mintmemo-solana-agent
Demo video (YouTube/Loom, max 3 minutes): <VIDEO_URL_PLACEHOLDER>
```

Public repo already created: https://github.com/jokojr41-cmyk/mintmemo-solana-agent

### README highlights to keep visible

- Run instructions: Node.js ≥20, no dependencies, `npm test`, `npm start`.
- Fixture mode is synthetic and labelled; live mode requires a server-side
  CoinGecko API key in `.env` locally or host environment variables.
- “How CoinGecko API is used” and “How Solana is used” sections.
- Live-verification summary dated 2026-12-11 with JUP/USDC/BONK/new-token
  coverage and honest unknowns.
- 2–4 live screenshots/GIFs in `docs/screenshots/` once captured.
- Honest limitations: beta holder data, largest-account RPC rate limit,
  quote-side pool exclusion, clean memo ≠ safe.

## Screenshot shot list (capture live mode, no key visible)

Save under `docs/screenshots/` and reference from README:

1. `01-live-memo-top.png` — BONK or JUP live memo top: token, posture,
   counts, coverage meter, top findings.
2. `02-risk-checks.png` — risk-check table with severity, basis text and
   evidence IDs.
3. `03-evidence-ledger.png` — facts / inferences / unknowns ledger.
4. `04-agent-trace.png` — workflow trace + next investigations; include the
   honest largest-account RPC 429 degradation if visible.

Before using any screenshot: confirm mode says **live**, no browser address
bar/API key/.env is visible, token/mint are public, and numbers match a fresh
run closely enough that the image is not misleading.

## Video script (≤3 minutes, YouTube or Loom; X not required)

1. 0:00–0:20 Problem: scattered claims, dashboards without provenance,
   composite scores hiding unknowns.
2. 0:20–1:20 Live run: paste BONK mint, show agent gathering CoinGecko +
   Solana RPC, ranked findings, coverage, evidence IDs.
3. 1:20–2:00 Honesty: honeypot unknown + observed sells = watch, largest
   account unknown from RPC 429, quote-side pools excluded, fixture labelled.
4. 2:00–2:40 Agent layer: next-investigation queue, export Markdown/JSON,
   new thin token example if time allows.
5. 2:40–3:00 Close: read-only, no wallet/signing/advice; CoinGecko
   attribution; repo/demo links.

Record at 1080p if possible, zoom browser to 110–125%, hide bookmarks and
notifications, never open `.env`, host dashboard secrets, email, or chat.

## Step-by-step submit checklist for Joko Jr

1. Confirm public GitHub repo opens in a private/incognito window, README
   renders, screenshots display, and `.env` is absent.
2. Confirm the Vercel Hobby demo opens in incognito, `/api/health` shows
   `liveModeConfigured: true`, and a live BONK/JUP analysis completes.
   Open the demo once before recording/submitting so the function is warm.
3. Confirm video is public/unlisted-with-link, ≤3 minutes, audible, and shows
   live mode (not fixture) for the main demo.
4. Open the Long Tail **AI Agents** listing on Superteam Earn while logged in
   as Joko Jr / @frequent-coral-55.
5. Choose only **AI Agents**. Paste title, one-liner and description above.
6. Paste demo URL, GitHub repo URL and video URL. Replace every placeholder.
7. If X handle/post is optional, leave it blank. If the form suddenly makes
   X posting mandatory, stop and report before submitting.
8. **Never paste the CoinGecko API key** into the form, repo, video, README,
   screenshots, or chat. The key belongs only in local `.env` (mode 600) or
   the hosting provider's secret environment variable.
9. Re-read the full form once: correct track, correct profile, working URLs,
   no placeholder text, no buy/sell promise, no safety guarantee.
10. Submit once before **2026-12-16 06:59 WIB**. Screenshot/save the
    confirmation and submission ID/link for the record.

## Remaining approvals/actions before this package is submittable

- Public GitHub repo is published; push the Vercel-ready commit before
  importing/deploying it.
- Deploy on Vercel Hobby (free, no credit card): import the GitHub repo,
  keep Framework Preset **Other**, add `COINGECKO_API_KEY` and
  `COINGECKO_PLAN=pro` in Vercel Environment Variables, then deploy.
  `SOLANA_RPC_URL` is optional. Never enter the key through chat.
- Do not use Render for this entry: it asked for a credit card, which
  conflicts with the free-only rule. `render.yaml` is optional legacy only.
- Capture screenshots and record/upload the ≤3-minute video.
- Final pre-submit report to user with working URLs and fresh live smoke test.
