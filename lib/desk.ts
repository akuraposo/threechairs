import 'server-only'
import { TTL } from './cache'
import {
  cached,
  CentaurApiError,
  createCentaurClient,
  serverClock,
  type Asset,
  type AssetClass,
  type CentaurClient,
  type FeedItem,
  type OpenPosition,
  type PerformanceWindow,
  type TraderRanking,
  type TraderStats,
  type TradeView,
} from './centaur'
import { primeConfigFromFile, readConfig } from './server/config'
import { actionRate, mean, type ActionRate } from './metrics'
import { sourceText } from './source-text'

export type ChairCode = 'crypto' | 'equities' | 'macro'

export type Chair = {
  code: ChairCode
  index: string
  label: string
  short: string
  classes: AssetClass[]
  blurb: string
}

export const CHAIRS: Chair[] = [
  {
    code: 'crypto',
    index: '01',
    label: 'Crypto',
    short: 'CRYPTO',
    classes: ['crypto'],
    blurb: 'Digital assets. The loudest chair, so every seat is filtered hardest here.',
  },
  {
    code: 'equities',
    index: '02',
    label: 'Equities & Indices',
    short: 'EQUITY/IDX',
    classes: ['stocks', 'indices'],
    blurb: 'Single names and index products, where macro traders actually get graded.',
  },
  {
    code: 'macro',
    index: '03',
    label: 'Commodities & FX',
    short: 'CMDTS/FX',
    classes: ['commodities', 'fx'],
    blurb: 'Gold, crude and currency pairs. Practically nobody drafts a seat here.',
  },
]

// Cache windows live in lib/cache.ts, so the UI can quote the numbers this module obeys.

export type WindowSet = Partial<Record<PerformanceWindow, number | null>>

export type Candidate = {
  traderId: number
  name: string
  handle: string | null
  avatarUrl: string | null
  profileUrl: string | null
  platform: 'X' | 'TELEGRAM'
  audienceCount: number | null
  tags: string[]
  winRate: WindowSet
  medianReturn: WindowSet
  avgReturn: WindowSet
  sharpe: WindowSet
  positions: number
  coverage: number | null
  specialization: number
  rankInClass: number
  /** True when win/median/positions were measured inside this chair's asset classes (the same
   *  sample as `n`), false when they are the trader's all-asset record. The card says which. */
  scoped: boolean
  /** False when Centaur has no scored record for this trader id at all. Unrated seats are
   *  shown as unrated and kept out of the desk composite instead of polluting it with zeros. */
  rated: boolean
  sampleAssets: { symbol: string; share: number }[]
}

export type ChairView = {
  chair: Chair
  seat: Candidate
  candidates: Candidate[]
}

export type BookRow = {
  position: OpenPosition
  symbol: string
  assetName: string
  chairCode: ChairCode
  traderName: string
  traderId: number
  avatarUrl: string | null
}

export type RadarRow = {
  id: number
  traderId: number
  traderName: string
  handle: string | null
  direction: 'long' | 'short'
  symbol: string
  assetName: string
  writtenAt: string
  text: string
  sourceUrl: string | null
  platform: 'X' | 'TELEGRAM'
  inPosition: boolean
  chairCode: ChairCode | null
}

export type DeskView = {
  path: string
  ids: number[]
  chairs: ChairView[]
  composite: {
    winRate: WindowSet
    medianReturn: WindowSet
    avgReturn: WindowSet
    sharpe: WindowSet
    positions: number
    coverage: number | null
  }
  actionRate: { desk: ActionRate; byTrader: Record<number, ActionRate> }
  book: BookRow[]
  radar: RadarRow[]
  reach: number
  serverTime: string
  mode: 'live' | 'sample'
  /** True when /v2/views answered 403 (beta scope) and the view window came from /v2/feed. */
  viewsDegraded?: boolean
}

export class DeskError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

function client(): CentaurClient {
  primeConfigFromFile()
  const { mode, apiKey } = readConfig()
  if (mode !== 'live' || !apiKey)
    throw new DeskError(
      503,
      'NO_KEY',
      'Centaur API key missing. Set CENTAUR_API_KEY (or centaur_api_key.txt) to load live data.',
    )
  return createCentaurClient({ apiKey })
}

function isLive() {
  primeConfigFromFile()
  return readConfig().mode === 'live'
}

type ChairAssets = { ids: number[]; symbols: Map<number, string> }

/** The universe is what traders actually hold right now, not the A-Z of the asset catalogue:
 *  a class list that starts at the top of the alphabet misses BTC and ETH completely. */
async function universe(api: CentaurClient): Promise<Asset[]> {
  return cached('universe:v2', TTL.classes, async () => {
    const [open, recent] = await Promise.all([
      api.openPositions([], 200),
      api.positionsAny(200, isoDaysAgo(30), isoNow()),
    ])
    const ids = [
      ...new Set([
        ...open.results.map((row) => row.assetId),
        ...recent.results.map((row) => row.assetId),
      ]),
    ].slice(0, 400)
    const pages = await Promise.all([
      api.assetsByIds(ids.slice(0, 200)),
      ids.length > 200 ? api.assetsByIds(ids.slice(200, 400)) : Promise.resolve({ results: [] }),
    ])
    return pages.flatMap((page) => page.results)
  })
}

/** Assets of a chair with their symbols. Thin classes (FX, commodities) are topped up from the
 *  catalogue so a chair never ends up empty just because nobody is holding crude this week. */
async function classAssets(api: CentaurClient, chair: Chair): Promise<ChairAssets> {
  return cached('chairassets:' + chair.code, TTL.classes, async () => {
    const symbols = new Map<number, string>()
    const uni = await universe(api)
    for (const asset of uni)
      if (chair.classes.includes(asset.resolvedAssetClass as AssetClass))
        symbols.set(asset.id, asset.symbol)

    if (symbols.size < 12) {
      const lists = await Promise.all(
        chair.classes.map((assetClass) =>
          cached('assets:' + assetClass, TTL.classes, () => api.assetsByClass(assetClass, 100)),
        ),
      )
      for (const page of lists)
        for (const asset of page.results)
          if (!symbols.has(asset.id)) symbols.set(asset.id, asset.symbol)
    }
    return { ids: [...symbols.keys()].slice(0, 200), symbols }
  })
}

function windowSet(
  stats: TraderStats | undefined,
  field: 'winRatePercentage' | 'medianReturnPercentage' | 'averageReturnPercentage' | 'sharpeRatio',
): WindowSet {
  const out: WindowSet = { '1D': null, '7D': null, '30D': null }
  const windows = stats?.summary.timeBasedPerformances
  if (!windows) return out
  for (const window of ['1D', '7D', '30D'] as PerformanceWindow[]) {
    const row = windows[window]
    out[window] = row ? (row[field] ?? null) : null
  }
  return out
}

/** Share of a trader's reported positions that sit inside a chair's asset classes, 0..1. */
function specialization(stats: TraderStats | undefined, chairAssetIds: Set<number>): number {
  const focus = stats?.summary.assetFocus ?? []
  const share = focus
    .filter((row) => chairAssetIds.has(row.assetId))
    .reduce((sum, row) => sum + row.sharePercentage, 0)
  return Math.min(1, share / 100)
}

function toCandidate(
  ranking: TraderRanking,
  stats: TraderStats | undefined,
  chairAssetIds: Set<number>,
  symbolById: Map<number, string>,
): Candidate {
  const focus = (stats?.summary.assetFocus ?? []).slice(0, 3)
  return {
    traderId: ranking.traderId,
    name: stats?.source?.displayName ?? 'Unrated #' + ranking.traderId,
    handle: stats?.source?.handle ?? null,
    avatarUrl: stats?.source?.avatarUrl ?? null,
    profileUrl: stats?.source?.profileUrl ?? null,
    platform: stats?.source?.platform ?? 'X',
    audienceCount: stats?.source?.audienceCount ?? null,
    tags: stats?.tags ?? [],
    winRate: windowSet(stats, 'winRatePercentage'),
    medianReturn: windowSet(stats, 'medianReturnPercentage'),
    avgReturn: windowSet(stats, 'averageReturnPercentage'),
    sharpe: windowSet(stats, 'sharpeRatio'),
    positions: ranking.timeBasedPerformance?.positionsCount ?? ranking.positionCount,
    coverage: ranking.timeBasedPerformance?.coverage?.ratio ?? null,
    specialization: specialization(stats, chairAssetIds),
    rankInClass: ranking.rank,
    // The stats call for a chair is filtered to that chair's asset ids, so these numbers and the
    // ranking's positionsCount come from one sample instead of two different ones.
    scoped: true,
    rated: Boolean(stats),
    sampleAssets: focus
      .map((row) => ({
        symbol: symbolById.get(row.assetId) ?? '#' + row.assetId,
        share: row.sharePercentage,
      }))
      .filter((row) => Boolean(row.symbol)),
  }
}

/** Candidates for one chair: rank by Centaur's 30D win rate inside that chair's asset classes,
 *  then keep the traders whose own book is actually concentrated in those classes.
 *  Cascade (documented in the README): minPositions 3 -> 1, win_rate -> avg_return. */
export async function chairCandidates(chair: Chair): Promise<Candidate[]> {
  if (!isLive()) return sampleCandidates(chair)
  const api = client()
  const { ids, symbols } = await classAssets(api, chair)
  if (!ids.length) return []

  const cacheId = 'cand:' + chair.code + ':' + ids.length
  return cached(cacheId, TTL.candidates, async () => {
    let rankings: TraderRanking[] = []
    for (const attempt of [
      { metric: 'win_rate' as const, minPositions: 3 },
      { metric: 'win_rate' as const, minPositions: 1 },
      { metric: 'avg_return' as const, minPositions: 1 },
    ]) {
      const page = await api.rankings({
        assetIds: ids,
        metric: attempt.metric,
        window: '30D',
        minPositions: attempt.minPositions,
        limit: 40,
      })
      rankings = page.results
      if (rankings.length >= 6) break
    }
    if (!rankings.length) return []

    const rankedIds = rankings.slice(0, 40).map((row) => row.traderId)
    const stats = await api.traderStats(rankedIds, ids)
    const statsById = new Map(stats.map((row) => [row.traderId, row]))

    const chairSet = new Set(ids)
    const candidates = rankings
      .slice(0, 40)
      .map((ranking) => toCandidate(ranking, statsById.get(ranking.traderId), chairSet, symbols))

    // A chair seat should be a specialist, not a generalist who traded one gold post.
    const specialists = candidates.filter((candidate) => candidate.specialization >= 0.2)
    const pool = specialists.length >= 4 ? specialists : candidates
    return pool
      .sort((a, b) => {
        const aWin = a.winRate['30D'] ?? -1
        const bWin = b.winRate['30D'] ?? -1
        if (bWin !== aWin) return bWin - aWin
        if (b.specialization !== a.specialization) return b.specialization - a.specialization
        return b.positions - a.positions
      })
      .slice(0, 24)
  })
}

export function chairForAssetClass(assetClass: string): ChairCode | null {
  if (assetClass === 'crypto') return 'crypto'
  if (assetClass === 'stocks' || assetClass === 'indices' || assetClass === 'equities')
    return 'equities'
  if (assetClass === 'commodities' || assetClass === 'fx') return 'macro'
  return null
}

function compositeOf(seats: Candidate[]) {
  const rated = seats.filter((seat) => seat.rated)
  const perWindow = (pick: (seat: Candidate) => WindowSet) => {
    const out: WindowSet = { '1D': null, '7D': null, '30D': null }
    for (const window of ['1D', '7D', '30D'] as PerformanceWindow[])
      out[window] = mean(rated.map((seat) => pick(seat)[window]))
    return out
  }
  return {
    winRate: perWindow((seat) => seat.winRate),
    medianReturn: perWindow((seat) => seat.medianReturn),
    avgReturn: perWindow((seat) => seat.avgReturn),
    sharpe: perWindow((seat) => seat.sharpe),
    positions: rated.reduce((sum, seat) => sum + seat.positions, 0),
    coverage: mean(rated.map((seat) => seat.coverage)),
  }
}

/** The default desk: the strongest specialist Centaur ranks first in each chair, with the ids
 *  de-duplicated across chairs — two chairs can be headed by the same cross-asset trader, and
 *  `/d/x--x--y` is an invalid desk (400) rather than a page. */
export async function houseDeskIds(): Promise<number[]> {
  const lists = await Promise.all(
    CHAIRS.map((chair) =>
      chairCandidates(chair).catch((error: unknown) => {
        console.error('[houseDesk] chair ' + chair.code + ' failed', error)
        return [] as Candidate[]
      }),
    ),
  )
  const used = new Set<number>()
  for (const list of lists) {
    const pick = list.find((candidate) => candidate.rated && !used.has(candidate.traderId))
    if (!pick) return []
    used.add(pick.traderId)
  }
  return [...used]
}

/**
 * /v2/views sits behind a beta scope: a key without `views.read` gets 403, and one 403 inside
 * Promise.all used to blank the whole page. Fall back to the same views as they arrive in
 * /v2/feed (standard `feed.read`) and let the UI say the window is degraded.
 */
async function viewsWindow(
  api: CentaurClient,
  ids: number[],
  startTime: string,
  endTime: string,
): Promise<{ views: TradeView[]; degraded: boolean }> {
  try {
    const page = await api.views(ids, startTime, endTime)
    return { views: page.results, degraded: false }
  } catch (error) {
    if (!(error instanceof CentaurApiError) || (error.status !== 403 && error.status !== 401))
      throw error
    try {
      // /v2/feed caps limit at 100 (limit=200 returns 422 VALIDATION_ERROR).
      const feed = await api.feed({
        traderIds: ids,
        kinds: 'trade,view',
        startTime,
        endTime,
        limit: 100,
      })
      const views: TradeView[] = []
      for (const item of feed.results)
        for (const view of item.views ?? [])
          views.push({
            id: view.id,
            traderId: view.traderId,
            assetId: view.assetId,
            direction: view.direction,
            writtenAt: item.writtenAt,
          })
      return { views, degraded: true }
    } catch {
      return { views: [], degraded: true }
    }
  }
}

/**
 * One build per desk key per minute. /d/[desk] used to build twice (metadata then page) and every
 * `Link` in the swap drawer prefetched a whole new build, so one drawer open could cost dozens of
 * upstream reads against a 1,000/hour key.
 */
export function buildDesk(ids: number[]): Promise<DeskView> {
  if (!isLive()) return Promise.resolve(sampleDesk(ids))
  if (ids.length !== 3 || new Set(ids).size !== 3)
    return Promise.reject(
      new DeskError(400, 'INVALID_DESK', 'A desk needs three distinct traders.'),
    )
  return cached('desk:' + ids.join('--'), TTL.desk, () => buildDeskLive(ids))
}

async function buildDeskLive(ids: number[]): Promise<DeskView> {
  const api = client()

  // The three chair boards do not depend on the desk reads, so they start at the same time: the
  // cold path costs one round of upstream calls, not two.
  const chairsPending = Promise.all(
    CHAIRS.map((chair) =>
      chairCandidates(chair).catch((error: unknown) => {
        console.error('[desk] chair ' + chair.code + ' failed', error)
        return [] as Candidate[]
      }),
    ),
  )

  const [stats, open, viewsResult, positions30, feed] = await Promise.all([
    api.traderStats(ids),
    api.openPositions(ids),
    viewsWindow(api, ids, isoDaysAgo(30), isoNow()),
    api.positions(ids, isoDaysAgo(30), isoNow()),
    api
      .feed({
        traderIds: ids,
        kinds: 'trade,view',
        startTime: isoDaysAgo(7),
        endTime: isoNow(),
        limit: 60,
      })
      .catch(() => ({
        results: [],
        meta: { hasMore: false, nextCursor: null, serverTime: isoNow() },
      })),
  ])
  const views30 = viewsResult

  const assetIds = new Set<number>()
  for (const row of open.results) assetIds.add(row.assetId)
  for (const item of feed.results) for (const view of item.views ?? []) assetIds.add(view.assetId)
  for (const row of stats)
    for (const focus of row.summary.assetFocus ?? []) assetIds.add(focus.assetId)
  const assets = await api.assetsByIds([...assetIds].slice(0, 200))
  const assetById = new Map<number, Asset>(assets.results.map((asset) => [asset.id, asset]))
  const statsById = new Map(stats.map((row) => [row.traderId, row]))
  if (statsById.size === 0)
    throw new DeskError(
      404,
      'UNKNOWN_DESK',
      'None of those trader ids exist on Centaur. Open the house desk and swap a chair from there.',
    )

  const candidatesByChair = await chairsPending

  const seatFor = (traderId: number, index: number): ChairView => {
    const chair = CHAIRS[index]
    const list = candidatesByChair[index]
    const found = list.find((candidate) => candidate.traderId === traderId)
    const statsRow = statsById.get(traderId)
    const seat: Candidate =
      found ??
      ({
        traderId,
        name: statsRow?.source?.displayName ?? 'Unrated #' + traderId,
        handle: statsRow?.source?.handle ?? null,
        avatarUrl: statsRow?.source?.avatarUrl ?? null,
        profileUrl: statsRow?.source?.profileUrl ?? null,
        platform: statsRow?.source?.platform ?? 'X',
        audienceCount: statsRow?.source?.audienceCount ?? null,
        tags: statsRow?.tags ?? [],
        winRate: windowSet(statsRow, 'winRatePercentage'),
        medianReturn: windowSet(statsRow, 'medianReturnPercentage'),
        avgReturn: windowSet(statsRow, 'averageReturnPercentage'),
        sharpe: windowSet(statsRow, 'sharpeRatio'),
        positions: statsRow?.summary.timeBasedPerformances['30D']?.positionsCount ?? 0,
        coverage: statsRow?.summary.timeBasedPerformances['30D']?.coverage?.ratio ?? null,
        specialization: 0,
        rankInClass: 0,
        // No chair board has this trader, so these are the all-asset numbers: the card labels them
        // differently instead of pretending they were measured inside the chair.
        scoped: false,
        rated: Boolean(statsRow),
        sampleAssets: (statsRow?.summary.assetFocus ?? []).slice(0, 3).map((row) => ({
          symbol: assetById.get(row.assetId)?.symbol ?? '#' + row.assetId,
          share: row.sharePercentage,
        })),
      } satisfies Candidate)
    if (!found) {
      // Unlisted seat fallback: resolve top assets with the full desk asset map.
      const focusRows = (statsRow?.summary.assetFocus ?? [])
        .slice(0, 3)
        .map((row) => ({
          symbol: assetById.get(row.assetId)?.symbol ?? '',
          share: row.sharePercentage,
        }))
        .filter((row) => row.symbol)
      if (focusRows.length) seat.sampleAssets = focusRows
      seat.rankInClass = 0
    }

    return {
      chair,
      seat,
      // The drawer shows the current seat plus the strongest alternatives that are not already
      // sitting at another chair: a cross-asset trader appears on two boards, and linking
      // /d/x--x--y would 404 on the reader instead of showing a desk.
      candidates: [
        seat,
        ...list.filter(
          (candidate) => candidate.traderId !== traderId && !ids.includes(candidate.traderId),
        ),
      ].slice(0, 12),
    }
  }

  const chairs = ids.map((traderId, index) => seatFor(traderId, index))
  const seats = chairs.map((row) => row.seat)

  const byTrader: Record<number, ActionRate> = {}
  for (const traderId of ids)
    byTrader[traderId] = actionRate(
      views30.views.filter((view) => view.traderId === traderId),
      positions30.results.filter((position) => position.traderId === traderId),
      // A trader who is holding the same side right now is not "talk only": the entry exists, it
      // just predates the post. Without this the scorecard called positions that the radar showed
      // as ARMED · IN POSITION unbacked talk.
      open.results.filter((position) => position.traderId === traderId),
    )
  const deskAction = actionRate(views30.views, positions30.results, open.results)

  const openIds = new Set(
    open.results.map((row) => row.traderId + ':' + row.assetId + ':' + row.direction),
  )
  const chairOfTrader = new Map<number, ChairCode>(ids.map((id, index) => [id, CHAIRS[index].code]))

  const book: BookRow[] = open.results
    .map((position) => {
      const asset = assetById.get(position.assetId)
      const seat = seats.find((candidate) => candidate.traderId === position.traderId)
      return {
        position,
        symbol: asset?.symbol ?? '#' + position.assetId,
        assetName: asset?.name ?? 'Unknown asset',
        chairCode: chairOfTrader.get(position.traderId) ?? 'crypto',
        traderName: seat?.name ?? 'Trader #' + position.traderId,
        traderId: position.traderId,
        avatarUrl: seat?.avatarUrl ?? null,
      }
    })
    .sort((a, b) => Date.parse(b.position.openAt) - Date.parse(a.position.openAt))

  const radar: RadarRow[] = []
  for (const item of feed.results as FeedItem[]) {
    for (const view of item.views ?? []) {
      const seat = seats.find((candidate) => candidate.traderId === view.traderId)
      radar.push({
        id: view.id,
        traderId: view.traderId,
        traderName: seat?.name ?? item.trader?.name ?? 'Trader #' + view.traderId,
        handle: seat?.handle ?? null,
        direction: view.direction,
        symbol: view.asset?.symbol ?? '#' + view.assetId,
        assetName: view.asset?.name ?? '',
        writtenAt: item.writtenAt,
        text: cleanText(item.source?.text),
        sourceUrl: item.source?.url ?? null,
        platform: item.source?.platform ?? 'X',
        inPosition: openIds.has(view.traderId + ':' + view.assetId + ':' + view.direction),
        chairCode: chairOfTrader.get(view.traderId) ?? null,
      })
    }
  }
  radar.sort((a, b) => Date.parse(b.writtenAt) - Date.parse(a.writtenAt))

  // Round-robin the radar so one chatty seat cannot own the whole panel.
  const perTrader = new Map<number, number>()
  const balanced = radar.filter((row) => {
    const used = perTrader.get(row.traderId) ?? 0
    if (used >= 4) return false
    perTrader.set(row.traderId, used + 1)
    return true
  })

  return {
    path: ids.join('--'),
    ids,
    chairs,
    composite: compositeOf(seats),
    actionRate: { desk: deskAction, byTrader },
    book,
    radar: balanced.slice(0, 10),
    reach: seats.reduce((sum, seat) => sum + (seat.audienceCount ?? 0), 0),
    serverTime: open.meta.serverTime || views30.views[0]?.writtenAt || isoNow(),
    mode: 'live',
    viewsDegraded: viewsResult.degraded,
  }
}

function cleanText(text: string | null | undefined): string {
  return sourceText(typeof text === 'string' ? text : '')
    .replace(/\s+/g, ' ')
    .trim()
}

export function isoNow(): string {
  // Anchored on Centaur's clock (last successful read), never the reader's machine clock.
  return serverClock()
}

export function isoDaysAgo(days: number): string {
  return new Date(Date.parse(serverClock()) - days * 86_400_000).toISOString()
}

// ---------------------------------------------------------------- sample mode
// Used only when no API key is configured, so the UI can be reviewed offline.
// Shapes match live responses exactly; the content is obviously fictional.

function sampleCandidates(chair: Chair): Candidate[] {
  const base = {
    avatarUrl: null,
    profileUrl: null,
    platform: 'X' as const,
    audienceCount: 120000,
    tags: [] as string[],
    winRate: { '1D': 50, '7D': 55, '30D': 60 },
    medianReturn: { '1D': 0.4, '7D': 1.2, '30D': 3.4 },
    avgReturn: { '1D': 0.5, '7D': 1.4, '30D': 4.1 },
    sharpe: { '1D': 0.2, '7D': 0.6, '30D': 1.1 },
    positions: 12,
    coverage: 0.8,
    rated: true,
    scoped: true,
    sampleAssets: [] as { symbol: string; share: number }[],
  }
  const labels = ['specialist', 'generalist', 'commentator']
  return labels.map((label, index) => ({
    ...base,
    traderId: 900000 + CHAIRS.indexOf(chair) * 10 + index,
    name: chair.label + ' sample ' + label,
    handle: null,
    specialization: 0.9 - index * 0.3,
    rankInClass: index + 1,
  }))
}

export function sampleDesk(ids: number[]): DeskView {
  const chairs = ids.map((traderId, index) => {
    const chair = CHAIRS[index]
    const list = sampleCandidates(chair)
    const seat = { ...list[0], traderId }
    return { chair, seat, candidates: list }
  })
  const seats = chairs.map((row) => row.seat)
  return {
    path: ids.join('--'),
    ids,
    chairs,
    composite: compositeOf(seats),
    actionRate: {
      desk: { rate: 62.5, backed: 5, unbacked: 3, positions: 8, held: 0 },
      byTrader: Object.fromEntries(
        ids.map((id) => [id, { rate: 60, backed: 2, unbacked: 1, positions: 3, held: 0 }]),
      ),
    },
    book: [],
    radar: [],
    reach: seats.reduce((sum, seat) => sum + (seat.audienceCount ?? 0), 0),
    serverTime: isoNow(),
    mode: 'sample',
  }
}
