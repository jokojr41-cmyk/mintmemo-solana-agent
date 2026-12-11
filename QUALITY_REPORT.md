# MintMemo — Quality Report (deep pass, 2026-12-11 WIB)

Bounty: Superteam Long Tail, **AI Agents** track (CoinGecko × Superteam).
Submit deadline 2026-12-16 06:59 WIB. API-claim deadline 2026-12-13 06:59 WIB.
User directive: exactly one bounty, careful, high score mandatory, no rushing,
maximum result. This report is the adversarial-judge pass + local improvements.
No account/form/submit/social post/payment/secret/transaction was touched.

## What a top-3 entry must prove (judge criteria, stated order)

1. **Usefulness** — real work product a user would act on, not a demo toy.
2. **Quality of CoinGecko data use** — CoinGecko must be the core, used
   meaningfully and correctly (market/pool/security/holder data driving
   named decisions), with attribution.
3. **End-to-end execution** — the agent visibly plans, gathers, verifies,
   handles failure, and delivers; reliability over screenshots.
4. **Solana integration** — meaningful on-chain use, not a logo.
5. **Design / demo** — a judge understands the value in under 3 minutes.
Track bar: agent does real work reliably and grounds answers in data.
Only top 3 pay cash (3,000/2,000/1,250 USDC); 4th–5th get API plans only.

## Adversarial judge review — why MintMemo could score low / be disqualified

Ranked by impact. Status after this pass in brackets.

1. **Live mode never proven** — without the Analyst key, every CoinGecko
   field shape is docs-based; a judge running live mode could hit empty/
   renamed fields and see a memo of unknowns. This is the single biggest
   score risk. [OPEN — needs API key; cannot be fixed locally]
2. **Agent-ness was a fixed pipeline** — validate→fetch→check→memo reads as
   a script, not an agent: no ranking, no adaptive follow-up, no decision
   log. AI Agents track judges will penalize "dashboard with steps".
   [FIXED locally: ranked top findings, adaptive next-investigation queue
   generated from actual results, agent-decisions log including graceful
   degradation and source-conflict handling]
3. **Top-holders endpoint fetched but unused** — paying Analyst quota for
   data that never reached the memo undermines "CoinGecko centrality" and
   wastes the most differentiated dataset. [FIXED: top-holder check sums
   shares, counts labelled wallets, cross-checks vs distribution top_10,
   surfaces conflicts; UI table + memo field]
4. **Fixture data could be attached to a user mint** — pasting any mint in
   fixture mode displayed synthetic data under that mint: exactly the
   "fabricated results" disqualifier pattern, even with a banner.
   [FIXED: fixture only ever describes the fixture mint; mismatch produces
   an explicit "requested mint was NOT analyzed" warning in API + UI]
5. **Generic token-checker resemblance** — RugCheck-style checkers exist;
   without provenance/differentiation the entry reads as a clone.
   [MITIGATED: facts/inferences/unknowns separation, evidence IDs,
   chain-wins cross-verification, documented threshold basis per check,
   coverage-not-safety-score, no composite score. Originality still must
   be sold in the video narrative]
6. **Arbitrary thresholds, undocumented** — judges cannot tell whether
   flag/watch cutoffs are principled. [FIXED: every check carries a
   `basis` string shown in UI; still needs calibration on real mints]
7. **Implausible values could pass** — negative reserves, percentages
   >100, future pool dates, string "false" read as GT Verified, weird
   honeypot strings read as safe. One such pass in a demo destroys trust.
   [FIXED: strict pct/nonNeg/boolish parsing; implausible → unknown;
   regression tests added]
8. **Public-demo abuse / quota burn** — uncached, unlimited live endpoint
   lets anyone exhaust the Analyst quota before judges arrive; no CSP.
   [FIXED: 10 live/min/IP, 60s per-mint cache, max 4 concurrent, CSP +
   frame/nosniff/referrer headers, GET-only]
9. **Slow serial fetching** — six sequential upstream calls; one slow
   endpoint stalls the demo; no retry on 429/5xx. [FIXED: concurrent
   reads, one bounded retry honouring Retry-After (capped), per-step
   completion timestamps in trace]
10. **Demo clarity** — posture + 13-row table first; the "so what" was
    buried; empty mint silently defaulted to the system program.
    [FIXED: top-findings + next-investigations above the table, coverage
    meter, explicit fixture-sample button, live mode requires a mint,
    default mode follows server configuration, JSON/Markdown export]
11. **Accessibility/responsiveness** — no labels, no aria-live, table
    overflow on mobile, no focus style. [FIXED: labels, role=alert,
    aria-live results, scrollable tables, focus-visible, mobile stacking,
    print styles]
12. **Missing submission assets** — no LICENSE, screenshot TODO, no demo
    script. [PARTIAL: LICENSE added, 3-minute demo script in README;
    screenshots/video/repo/hosting still blocked on key + approvals]
13. **Evidence timestamps were memo-time only** — provenance weaker than
    claimed. [PARTIAL: trace steps now carry completedAt and Solana slot
    is surfaced; per-fact fetch timestamps still share memo time — accept
    or refine after live verification]
14. **X requirement unknown** — if the Earn submit form forces X posting,
    user boundary stops the entry. [OPEN — check form after login]

## Before / after this pass

| Area | Before | After |
|---|---|---|
| Checks | 13 | 17 (+liquidity concentration, distribution integrity, top-holders, mcap/FDV) |
| Agent layer | fixed pipeline | ranked findings, adaptive next investigations, decision log |
| Top holders | fetched, discarded | checked, cross-validated, displayed |
| Fixture safety | synthetic data under any mint | fixture mint only + explicit mismatch warning |
| Parsing | loose Number()/truthiness | strict range/boolean parsing, implausible → unknown |
| Fetching | serial, no retry | concurrent, bounded retry, step timestamps |
| Demo guards | none | rate limit, cache, concurrency cap, CSP/security headers |
| UI | table-first | findings-first, coverage meter, export, a11y, responsive |
| Tests | 6 | 13 (healthy/partial/empty/disagreeing/implausible/guards) |
| Assets | no LICENSE/script | LICENSE + demo script in README |

Files changed: `src/agent.js`, `src/adapters.js`, `src/server.js`,
`public/index.html`, `fixtures/demo.json`, `test/quality.test.js` (new),
`README.md`, `LICENSE` (new), `QUALITY_REPORT.md` (this file).

## Verification (local, 2026-12-11)

- `npm test`: **13/13 pass** — mint validation, fixture labelling/posture,
  empty→insufficient-evidence with zero fabricated passes, CG/RPC
  disagreement (chain wins), normalizers, healthy 17-check full coverage,
  strict-parsing unknowns, future-pool/distribution-mismatch surfacing,
  fixture-mint isolation, partial-data coverage/next-step adaptation,
  rate-limiter/cache guards, analyze 400/200 paths.
- Smoke: server on :4179 — health 200 with CSP/security headers, fixture
  analyze 200 (posture elevated-flags, 3 flag/8 watch/5 pass/1 unknown,
  coverage 16/17, mismatch warning present), invalid mint 400, UI 200,
  POST 405.
- UI script syntax checked programmatically. **No screenshot captured**:
  no Chromium/Chrome binary in this environment; layout verified by code
  inspection only. Screenshot readiness: findings-first single screen,
  fixture banner, coverage meter — capture once live mode exists.

## Judge-simulation scores (honest, not guaranteed)

Scored as the entry stands today (fixture-proven, live-unproven), /10:

| Criterion | Now | If live-verified + assets complete | Rationale |
|---|---:|---:|---|
| Usefulness | 7 | 8 | Decision-ready memo + next steps; still single-mint, no monitoring/alerts |
| CoinGecko centrality | 6 | 8–9 | Three endpoints drive 17 checks; unproven field coverage caps it today |
| End-to-end execution | 6 | 8 | Trace/decisions/degradation strong; live reliability unknown |
| Solana integration | 7 | 8 | Real mint-account verification + slot; could add holder-owner resolution |
| Design/demo | 6 | 8 | Findings-first UI + export; no video/screenshots yet |
| **Overall** | **~6.4** | **~8.2** | Top-3 needs the right column; left column likely mid-field |

Biggest remaining score levers, in order: (1) live verification on real
mints + threshold calibration, (2) video narrative selling provenance/
honesty differentiation, (3) one more agent capability with real autonomy
(e.g. watchlist re-check diff: "what changed since last memo") if time
allows after live proof — not before.

## Remaining blockers (require user/login/key/hosting)

1. Superteam Earn Google login (user) → profile verification.
2. CoinGecko Analyst API key claim (deadline 2026-12-13 06:59 WIB).
3. Live-mode verification on ≥3 real mints (established, new, problematic)
   + normalizer/threshold calibration from real payloads.
4. Public GitHub repo + public demo hosting (user approval).
5. 2–4 live screenshots/GIF in README; ≤3-min YouTube/Loom video.
6. Earn submit-form X-requirement check.

## Strict pre-submit gate — do NOT submit unless ALL hold

- [ ] Live mode verified end-to-end on multiple real mints; no fabricated
      or mislabelled data anywhere; fixture clearly synthetic.
- [ ] Thresholds calibrated against real payloads; unknowns honest.
- [ ] Public repo (no secrets, `.env` ignored), live demo URL working
      under rate-limit/cache guards, README complete with screenshots.
- [ ] Video ≤3 min following the demo script; CoinGecko attribution shown.
- [ ] Submit form checked: no forced X posting/social requirement.
- [ ] Pre-submit report delivered to user and explicit approval received.
- [ ] Submission before 2026-12-16 06:59 WIB, AI Agents track only.

## Next quality pass (after API key arrives)

1. Capture real payloads for 3–5 mints; diff against normalizer assumptions;
   fix field gaps; record coverage per mint type.
2. Calibrate thresholds; document changes with before/after examples.
3. Add per-fact fetch timestamps if payload timing allows; consider
   holder-owner resolution via RPC for labelled concentration.
4. Screenshot set + video rehearsal against the 3-minute script.
5. Re-run adversarial review; update scores; pre-submit report to user.

---

# Quality pass 2 — live verification (2026-12-11 WIB)

User decision: **"Buat aja nanti saya yang submit"** — BOB builds everything,
Joko Jr personally submits the final entry. API key arrived by email and is
stored only in local `.env` (mode 600, gitignored). Key was never printed,
logged, committed, copied into reports, or exposed in API/UI/errors; leak
scans over repo files, live/fixture API responses and server log found zero
occurrences. CoinGecko ping/auth: HTTP 200, plan `pro`.

## Live results (before → after fixes)

Four real mints: JUP (established liquid), USDC (stablecoin), BONK
(memecoin), and Froggie selected from live CoinGecko `new_pools`
(pump-fun, reserve about $286–$640, minutes old at selection).

| Profile | Before | After | Key live lesson |
|---|---|---|---|
| JUP | elevated, 15/17, 1F/0W/14P/2U, 7.0s | elevated, **16/17**, 1F/1W/14P/1U, **1.5s** | Top-10 holders 64.7% flag; honeypot unknown + 6,352 sells = watch |
| USDC | elevated, 14/17, 2F/4W/8P/3U, 6.6s | elevated, **10/17**, 2F/1W/7P/7U, **1.4s** | Coverage drop is honesty: top pools were quote-side MONERO/Aerodrome pools; pool-age/buy-sell/concentration/mcap-FDV were misleading before |
| BONK | caution, 15/17, 0F/2W/13P/2U, 6.5s | caution, **16/17**, 0F/3W/13P/1U, **0.8s** | GT Score 58.9 watch; holder concentration 40.4% watch |
| Froggie | insufficient, 7/17, 1F/1W/5P/10U, 7.2s | **elevated**, **12/17**, 3F/3W/6P/5U, **1.2s** | Null token reserve/volume now derives labelled pool lower bound ($286 flag); GT Score appeared at 19.7 flag |

No CoinGecko-vs-RPC authority conflicts occurred in these four runs.
Missing fields were labelled unknown: largest-account (all four, public RPC
HTTP 429), USDC developer holding + quote-pool checks + mcap/FDV scope,
Froggie holder distribution/top-holders/market cap. No rate-limit response
was received from CoinGecko; no `x-ratelimit-*` headers were present.

## Fixes implemented

1. Pool role (`base`/`quote`) from CoinGecko relationships; quote-side pools
   excluded from pool-age, buy/sell, liquidity-concentration and exit
   evidence. Liquidity concentration denominator is returned base-pool
   reserve (fixes USDC's meaningless 2060% share).
2. Null token reserve/volume falls back to returned base-pool sums as a
   labelled lower bound; implausible reported values still stay unknown.
3. Honeypot unknown + observed base-pool sells = watch exit evidence.
4. Market-cap/FDV >102% = unknown scope mismatch, not data-inconsistency
   watch and never a pass.
5. Posture: known hard flag outranks insufficient-evidence; unknown count is
   appended to posture text.
6. Top-holder check reports unlabelled share separately (JUP top holders are
   almost entirely unlabelled, which is the actionable finding).
7. `getTokenLargestAccounts`: one bounded attempt, no 429 retry; memo
   latency fell from ~6.5–7.2s to ~0.8–1.5s. Alternative free RPCs tested
   were blocked or paid-plan gated, so no questionable endpoint was adopted.
8. Server loads local `.env` (host env vars win, values never logged) and
   accepts HEAD for hosting health checks. `render.yaml` was added as an
   optional route, then superseded as the primary deployment path below.

Thresholds were not loosened to flatter established tokens. Calibration was
semantic, with before/after examples above; numeric cutoffs remain documented
per check.

## Verification

- `npm test`: **15/15 pass** (added live-shape regressions: quote pools,
  derived reserve, exit evidence, posture precedence, pool-role normalizer).
- HTTP smoke: health 200 live-configured with CSP/security headers; live
  BONK memo 200 caution 16/17; fixture mismatch warning explicit; invalid
  mint 400 with trace; server log contains no secret.
- Fixture isolation re-verified over HTTP: synthetic data never attaches to
  a user mint.
- Screenshots: **not captured** — no Chromium/Chrome/Firefox/Playwright/
  Selenium/wkhtmltoimage/cutycapt in this environment. Shot list is in
  `SUBMISSION_PACKAGE.md`; images must be captured from live mode and checked
  for secret visibility before README submission.

## Vercel Hobby adaptation (2026-12-11)

Render asked the user for a credit card, so it was rejected under the
free-only rule. MintMemo was adapted for Vercel Hobby without changing the
agent logic:

- Shared `src/handler.js` now owns analyze/health behavior, security
  headers, client-IP extraction, method guards, rate limiting, caching and
  concurrency caps for both the local Node server and Vercel Functions.
- `api/health.js` and `api/analyze.js` expose the same endpoints as
  serverless functions; `public/index.html` remains the static `/` output.
- `vercel.json` selects no framework, `public` output, `npm test` build
  gate, CSP/security headers, 30s analyze duration, and explicit inclusion
  of `fixtures/demo.json` so labelled fixture mode works serverlessly.
- `.vercelignore` excludes `.env`, `.git`, `node_modules`, and `.vercel`.
  The CoinGecko key remains a server-side Vercel environment variable only.
- Honest serverless limit: rate-limit/cache/concurrency maps are in-memory
  per warm function instance, not global across instances/regions.
- Verification after adaptation: `npm test` **20/20 pass**, including five
  serverless-handler tests (health/no-secret, invalid mint, labelled
  fixture, 405 method guard, HEAD with no body). Local Node and direct
  handler smoke checks are recorded in the handoff for this change.

## Judge-simulation scores after live proof (honest, not guaranteed)

| Criterion | Pass 1 | Now | With repo/demo/video/screenshots |
|---|---:|---:|---:|
| Usefulness | 7 | 8 | 8–9 |
| CoinGecko centrality | 6 | 8 | 8–9 |
| End-to-end execution | 6 | 8 | 8 |
| Solana integration | 7 | 7–8 | 8 |
| Design/demo | 6 | 6–7 | 8 |
| **Overall** | **~6.4** | **~7.6** | **~8.3** |

Remaining score risk is now presentation and field strength (425 submissions
were visible on the listing), not unproven live data. Largest-account RPC
429 and USDC-style quote-pool unknowns are honest limitations; a paid/private
Solana RPC could raise coverage but is not required and must not be bought
without user approval.

## Remaining blockers / next actions

1. Push the Vercel-ready commit to the already-public GitHub repo
   `jokojr41-cmyk/mintmemo-solana-agent` (not pushed in the adaptation step).
2. User dashboard action: import the repo into Vercel Hobby, keep Framework
   Preset **Other**, add `COINGECKO_API_KEY` + `COINGECKO_PLAN=pro`
   environment variables, deploy without a credit card, then run a fresh
   public smoke test. Do not use Render unless its card requirement is gone
   and the user explicitly approves it.
3. Capture 4 live screenshots into `docs/screenshots/`, reference in README,
   visually verify no secret visible.
4. Record/upload ≤3-minute YouTube/Loom video from the script in
   `SUBMISSION_PACKAGE.md`.
5. Replace Vercel demo/video placeholders (repo URL is final), final pre-submit report, then Joko
   Jr submits personally before **2026-12-16 06:59 WIB**. X stays blank if
   optional; stop if X posting becomes mandatory.
