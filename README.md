# ThreeChairs

**A cross-asset prop desk, drafted from verified Centaur track records.**
Three seats, three asset classes, one permalink. Swap any seat and the URL becomes a head-to-head.

Everyone follows fifty loud accounts. Almost none of them post their positions. ThreeChairs drafts
one verified specialist per chair (**crypto**, **equities & indices**, **commodities & FX**) from
what Centaur tracked them actually doing, and shows the gap between what a trader _says_ and what
they _hold_.

- **Live:** https://threechairs.agoenkcoeg4.workers.dev
- **Permalink:** `/d/1491--213--898`, any three trader ids joined by `--`
- **Share card:** `/api/og?d=<desk>` and `/api/og?d=<desk>&vs=<other desk>` (1200×630 PNG, rendered
  from the same reads as the page)

---

## What it shows, and where each number comes from

| Panel           | Meaning                                                                                          | Source                                                                   |
| --------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------ |
| Desk composite  | Equal-weight 1D / 7D / 30D win rate of the three seats                                           | `/traders/stats` → `timeBasedPerformances.{1D,7D,30D}.winRatePercentage` |
| Seats           | Best in-class trader: 30D win, median return, `% in class`, top assets with share, `% scored`    | `/traders/rankings` (scoped to the chair's assets) → `/traders/stats`    |
| Swap drawer     | The rest of that chair's board, one click each                                                   | the same ranking + stats read, cached                                    |
| Live book       | Open positions with entry price and live return, in the row's own quote unit                     | `/positions/open`                                                        |
| Pre-trade radar | Recent views, flagged **armed** when a matching entry exists and **talk only** when it does not  | `/feed?kinds=trade,view` + `/positions`                                  |
| Talk vs action  | `entries / (entries + posts no entry followed within 72h)`, shown as a count when nobody entered | derived from those two reads                                             |

Nothing on the page is mocked. If the deployment has no credential it says so instead of inventing
numbers, and every read runs `cache: 'no-store'` behind an in-process cache: 5 minutes per desk, 10
for board candidate lists, 30 for the asset map. A reload re-reads Centaur at most once per window
per isolate instead of once per visitor.

### Three reads, in this order

1. **Universe.** `GET /positions/open?limit=200` plus `GET /positions?limit=200&startTime=…&endTime=…`
   gives the assets traders actually hold; `/assets?assetIds=…` resolves their `resolvedAssetClass`
   and symbol. (The A-to-Z catalogue is a bad universe: its first 100 rows miss BTC entirely. A class
   with fewer than 12 held assets is topped up from `/assets?assetClass=…`.)
2. **Chair boards.** `GET /traders/rankings?metric=win_rate&timeBasedPerformanceWindow=30D&assetIds=<class>&minPositions=3`,
   widened once when a chair is thin, then `GET /traders/stats?traderIds=…` for focus, coverage and
   direction bias. `% in class` = the share of that trader's recent positions inside the chair's asset
   classes, computed against the resolved asset map (never assumed).
3. **Desk.** The three chosen ids feed `/traders/stats`, `/positions/open`, `/positions` (30D),
   `/feed?kinds=trade,view` and `/assets`. The desk is one derived object, and the OG image renders the
   same object, so a share card can never disagree with the page it links to.

## Run it in 10 minutes

```bash
npm ci
export CENTAUR_API_KEY=<your key>        # PowerShell: $env:CENTAUR_API_KEY="<your key>"
npm run dev                              # http://localhost:3000
```

No key? The app falls back to sample mode and labels it on screen. The key stays server-side
(`lib/server/config.ts`); nothing is exposed through `NEXT_PUBLIC_*`, and both the pages and `/api/og`
render on the server.

Checks:

```bash
npm run check-types   # next typegen + tsc --noEmit
npm run build         # next build (Turbopack)
npm test              # vitest: desk-key parsing, action-rate maths, composite rules, source-text sanitising
npm run lint          # eslint + prettier --check (build output is ignored)
npm run test:browser  # playwright against the OpenNext worker in wrangler dev, 4 smoke tests
```

`test:browser` builds the worker and serves it on :3042 with an empty `CENTAUR_API_KEY`, so it needs
no credential and no network, and it exercises the runtime that ships rather than `next start`. Run
`npx playwright install chromium` once if the browser binary is missing.

## Deploy (Cloudflare Workers via OpenNext)

```bash
npm run cf:build                            # opennextjs-cloudflare build
npx wrangler secret put CENTAUR_API_KEY     # paste the key on stdin, never in a file that ships
npm run cf:deploy                           # opennextjs-cloudflare deploy
```

`wrangler.jsonc` holds the worker name, `nodejs_compat` and the static-asset binding. The local
`centaur_api_key.txt` convenience file is git-ignored and never deployed; production reads the secret.
`netlify.toml` is kept for hosts that prefer Netlify.

## API contract notes this app depends on

- **Never assume USD.** Every position row carries `quoteSymbol`; the live book prints it verbatim
  (`44,798.44 USDT`) and omits the unit when the field is `null`.
- **Times are anchored on `meta.serverTime`**, shown as `live · HH:MM UTC`, so a stale row can't
  masquerade as fresh. Windows are explicit ISO-8601 strings, never "the last 30 days" on the client
  clock.
- **`source.text` is sanitised** (`lib/source-text.ts`): Centaur returns a Telegram HTML subset and
  X-escaped entities, so the radar renders plain text, never raw HTML, and a link inside a post is
  rendered as text only.
- **`/traders/stats` is not a bare array.** It returns `{filtersApplied, results, meta}`, unlike
  `/assets` which returns `{results, meta}`. The client unwraps once, centrally.
- **Conservative limits**: `/feed` 100, everything else 200 per page. The desk asks for the smallest
  window it can defend and prints sample counts (`n=13`) rather than hiding them.
- **Reads are idempotent.** Each one retries twice with backoff on network errors, 429 and 5xx, and a
  failed read serves the last good copy for 60 seconds instead of blanking the page.

## Honest limits

- `assetFocus` is a top-N summary, so `% in class` is a floor, not an exact share of the book.
- A trader with fewer than 3 scored positions in a window is skipped rather than ranked on noise.
- Rankings reflect Centaur's own scoring of verified entries; this app never re-scores positions.
- The house desk is drafted at request time (cached 10 minutes), so `/` can take a few seconds on a
  cold isolate while a permalink `/d/...` is a single fast read.
- A bad desk link answers `404`, but the not-found body arrives in the RSC stream rather than the
  first HTML byte: crawlers that run no JavaScript get the status and the meta tags, not the copy.

## Stack

Next.js 16.5.2 (App Router, Turbopack) · React 19 · TypeScript strict · vitest · `next/og` for the
share card · Cloudflare Workers via `@opennextjs/cloudflare`. All server components: no client-side
data fetching, no analytics, no mock layer.
