import { beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  Asset,
  FeedItem,
  OpenPosition,
  Page,
  TraderRanking,
  TraderStats,
  TradeView,
} from '../lib/centaur'

// The desk is the product: every number on the page and on the share card comes out of
// `buildDesk`. These tests drive it against a fake Centaur client so the composition rules
// (which seat is rated, how the composite is averaged, what happens to an id Centaur never
// scored) are pinned without a network or a credential.

type State = {
  mode: 'live' | 'sample'
  assets: Asset[]
  stats: TraderStats[]
  rankings: (TraderRanking & { chair: string })[]
  open: OpenPosition[]
  views: TradeView[]
  closed: OpenPosition[]
  feed: FeedItem[]
  clientCalls: number
  /** Every `metric` the desk asked /traders/rankings for, in order. */
  metricCalls: string[]
  /** Every `assetIds` filter the desk sent to /traders/stats. */
  statsScopes: string[]
  /** Throw a 403 from /v2/views, like a key without the beta scope. */
  viewsForbidden: boolean
  /** Every `limit` sent to /v2/feed, so we pin the API's <= 100 hard cap. */
  feedLimits: number[]
  /** Force /v2/feed to fail (e.g. 422/500) to verify the degraded path never crashes the desk. */
  feedFails: boolean
}

const h = vi.hoisted<State>(() => ({
  mode: 'live',
  assets: [],
  stats: [],
  rankings: [],
  open: [],
  views: [],
  closed: [],
  feed: [],
  clientCalls: 0,
  metricCalls: [],
  statsScopes: [],
  viewsForbidden: false,
  feedLimits: [],
  feedFails: false,
}))

vi.mock('server-only', () => ({}))

vi.mock('../lib/server/config', () => ({
  primeConfigFromFile: () => {},
  readConfig: () =>
    h.mode === 'live'
      ? { mode: 'live', apiKey: 'test-key', source: 'env' }
      : { mode: 'sample', source: 'none' },
}))

vi.mock('../lib/centaur', () => {
  const meta = { hasMore: false, nextCursor: null, serverTime: '2026-12-16T12:00:00.000Z' }
  const page = <T>(results: T[]): Page<T> => ({ results, meta })
  const byTrader = <T extends { traderId: number }>(rows: T[], ids: number[]) =>
    ids.length ? rows.filter((row) => ids.includes(row.traderId)) : rows

  class CentaurApiError extends Error {
    name = 'CentaurApiError'
    status: number
    code: string
    constructor(status: number, code: string, message: string) {
      super(message)
      this.status = status
      this.code = code
    }
  }

  const client = {
    openPositions: (ids: number[] = []) => Promise.resolve(page(byTrader(h.open, ids))),
    positionsAny: () => Promise.resolve(page(h.closed)),
    positions: (ids: number[]) => Promise.resolve(page(byTrader(h.closed, ids))),
    assetsByIds: (ids: number[]) =>
      Promise.resolve(page(h.assets.filter((asset) => ids.includes(asset.id)))),
    assetsByClass: (assetClass: string) =>
      Promise.resolve(page(h.assets.filter((asset) => asset.resolvedAssetClass === assetClass))),
    rankings: ({ assetIds, metric }: { assetIds: number[]; metric?: string }) => {
      if (metric) h.metricCalls.push(metric)
      const classes = h.assets
        .filter((asset) => assetIds.includes(asset.id))
        .map((asset) => asset.resolvedAssetClass)
      return Promise.resolve(
        page(h.rankings.filter((row) => classes.includes(row.chair as (typeof classes)[number]))),
      )
    },
    traderStats: (ids: number[], assetIds?: number[]) => {
      if (assetIds) h.statsScopes.push(assetIds.join(','))
      return Promise.resolve(byTrader(h.stats, ids))
    },
    views: (ids: number[]) => {
      if (h.viewsForbidden)
        return Promise.reject(new CentaurApiError(403, 'FORBIDDEN', 'views scope missing'))
      return Promise.resolve(page(byTrader(h.views, ids)))
    },
    feed: (params?: { limit?: number }) => {
      if (typeof params?.limit === 'number') h.feedLimits.push(params.limit)
      if (h.feedFails)
        return Promise.reject(new CentaurApiError(422, 'VALIDATION_ERROR', 'feed failed'))
      return Promise.resolve(page(h.feed))
    },
  }

  return {
    cached: <T>(_id: string, _ttl: number, run: () => Promise<T>) => run(),
    resetCache: () => {},
    serverClock: () => '2026-12-16T12:00:00.000Z',
    CentaurApiError,
    createCentaurClient: () => {
      h.clientCalls += 1
      return client
    },
  }
})

const { buildDesk, houseDeskIds, DeskError } = await import('../lib/desk')

// ---------------------------------------------------------------- fixtures

const window = (over: Partial<Record<string, number>> = {}) => ({
  window: '30D' as const,
  winRatePercentage: over.win ?? 50,
  medianReturnPercentage: over.median ?? 1,
  averageReturnPercentage: over.avg ?? 2,
  sharpeRatio: over.sharpe ?? 1,
  positionsCount: over.positions ?? 5,
  coverage: { sampledPositionsCount: 10, scoredPositionsCount: 8, ratio: 0.8 },
})

const stats = (traderId: number, name: string, over: Partial<Record<string, number>> = {}) =>
  ({
    traderId,
    source: {
      platform: 'X',
      displayName: name,
      handle: name.toLowerCase(),
      avatarUrl: null,
      profileUrl: null,
      audienceCount: 1000,
    },
    tags: [],
    summary: {
      timeBasedPerformances: {
        '1D': window(over),
        '7D': window(over),
        '30D': window(over),
      },
      assetFocus: [{ assetId: over.assetId ?? 1, positionsCount: 5, sharePercentage: 60 }],
      directionBias: null,
    },
  }) satisfies TraderStats

const ranking = (traderId: number, chair: string, over: Partial<Record<string, number>> = {}) => ({
  traderId,
  rank: over.rank ?? 1,
  metricValue: 0.5,
  eventCount: 10,
  positionCount: over.positions ?? 5,
  chair,
  timeBasedPerformance: window(over),
})

const asset = (id: number, symbol: string, resolvedAssetClass: Asset['resolvedAssetClass']) => ({
  id,
  name: symbol + ' token',
  symbol,
  slug: symbol.toLowerCase(),
  logoUrl: null,
  assetClass: resolvedAssetClass,
  resolvedAssetClass,
})

const position = (
  traderId: number,
  assetId: number,
  openAt = '2026-12-15T10:00:00.000Z',
): OpenPosition => ({
  id: traderId * 100 + assetId,
  traderId,
  assetId,
  direction: 'long',
  openAt,
  openPrice: 100,
  openPriceStatus: 'final',
  quoteSymbol: 'USDT',
  currentPrice: 110,
  currentReturnPercentage: 10,
})

const view = (id: number, traderId: number, assetId: number, writtenAt: string): TradeView => ({
  id,
  traderId,
  assetId,
  direction: 'long',
  writtenAt,
})

const feedItem = (id: string, traderId: number, assetId: number, text: string): FeedItem => ({
  id,
  writtenAt: '2026-12-15T09:00:00.000Z',
  source: { platform: 'X', url: 'https://x.com/i/status/' + id, text, attachments: [] },
  trader: { id: traderId, name: 'trader ' + traderId, slug: null },
  events: [],
  views: [
    {
      id: Number(id),
      traderId,
      assetId,
      direction: 'long',
      asset: { id: assetId, name: 'BTC', symbol: 'BTC' },
    },
  ],
})

beforeEach(() => {
  h.mode = 'live'
  h.clientCalls = 0
  h.metricCalls = []
  h.statsScopes = []
  h.viewsForbidden = false
  h.feedLimits = []
  h.feedFails = false
  h.assets = [asset(1, 'BTC', 'crypto'), asset(2, 'QQQ', 'stocks'), asset(3, 'GOLD', 'commodities')]
  h.open = [position(11, 1), position(21, 2)]
  h.closed = [position(31, 3, '2026-12-10T10:00:00.000Z')]
  h.views = [view(901, 11, 1, '2026-12-16T10:00:00.000Z')]
  h.feed = [feedItem('501', 11, 1, '<b>BTC</b> looks heavy &amp; I am long')]
  h.rankings = [
    ranking(11, 'crypto', { win: 70, positions: 4 }),
    ranking(21, 'stocks', { win: 60, positions: 6 }),
    ranking(31, 'commodities', { win: 50, positions: 2 }),
  ]
  h.stats = [
    stats(11, 'Raoul', { win: 70, positions: 4 }),
    stats(21, 'Martin', { win: 60, positions: 6 }),
    stats(31, 'Garrett', { win: 50, positions: 2 }),
  ]
})

// ---------------------------------------------------------------- tests

describe('buildDesk', () => {
  it('refuses a desk that is not three distinct ids', async () => {
    await expect(buildDesk([11, 11, 21])).rejects.toBeInstanceOf(DeskError)
    await expect(buildDesk([11, 21])).rejects.toMatchObject({ status: 400, code: 'INVALID_DESK' })
  })

  it('reports a desk Centaur has never scored as a 404, not an empty page', async () => {
    h.stats = []
    h.rankings = []
    await expect(buildDesk([11, 21, 31])).rejects.toMatchObject({
      status: 404,
      code: 'UNKNOWN_DESK',
    })
  })

  it('seats one trader per chair, in the order the url asked for', async () => {
    const desk = await buildDesk([11, 21, 31])
    expect(desk.path).toBe('11--21--31')
    expect(desk.chairs.map((row) => row.chair.code)).toEqual(['crypto', 'equities', 'macro'])
    expect(desk.chairs.map((row) => row.seat.name)).toEqual(['Raoul', 'Martin', 'Garrett'])
    expect(desk.mode).toBe('live')
  })

  it('averages the composite over rated seats only', async () => {
    const desk = await buildDesk([11, 21, 31])
    expect(desk.composite.winRate['30D']).toBeCloseTo((70 + 60 + 50) / 3, 6)
    expect(desk.composite.positions).toBe(12)

    // A trader Centaur has no scored record for must not drag the composite towards zero.
    const partial = await buildDesk([11, 21, 999])
    const ghost = partial.chairs[2].seat
    expect(ghost.rated).toBe(false)
    expect(ghost.name).toBe('Unrated #999')
    expect(partial.composite.winRate['30D']).toBeCloseTo((70 + 60) / 2, 6)
    expect(partial.composite.positions).toBe(10)
  })

  it('counts talk that was not followed by a position as an unbacked view', async () => {
    const desk = await buildDesk([11, 21, 31])
    // Trader 11 posted about BTC and is still long BTC: the radar shows ARMED · IN POSITION, so the
    // scorecard must not call the same post unbacked. Trader 21 has an entry with no post behind it.
    expect(desk.actionRate.desk).toEqual({
      rate: 100,
      backed: 0,
      unbacked: 0,
      positions: 1,
      held: 1,
    })
    expect(desk.actionRate.byTrader[11]).toEqual({
      rate: 100,
      backed: 0,
      unbacked: 0,
      positions: 0,
      held: 1,
    })
    // No post and no entry in the window is 'nothing to measure', not 0%.
    expect(desk.actionRate.byTrader[21].rate).toBeNull()
    expect(desk.actionRate.byTrader[31]).toEqual({
      rate: 100,
      backed: 0,
      unbacked: 0,
      positions: 1,
      held: 0,
    })
  })

  it('calls a post with no entry behind it talk-only', async () => {
    // Trader 11 posts about an asset it holds nothing in and never entered.
    h.views = [view(902, 11, 3, '2026-12-16T10:00:00.000Z')]
    const desk = await buildDesk([11, 21, 31])
    expect(desk.actionRate.byTrader[11]).toMatchObject({ unbacked: 1, held: 0, positions: 0 })
    expect(desk.actionRate.byTrader[11].rate).toBe(0)
  })

  it('builds the live book with each row in its own quote unit', async () => {
    const desk = await buildDesk([11, 21, 31])
    expect(desk.book.map((row) => row.symbol)).toEqual(['BTC', 'QQQ'])
    expect(desk.book[0].position.quoteSymbol).toBe('USDT')
    expect(desk.book[0].chairCode).toBe('crypto')
    expect(desk.book[0].traderName).toBe('Raoul')
  })

  it('renders post text as plain text, never as markup', async () => {
    const desk = await buildDesk([11, 21, 31])
    expect(desk.radar[0].text).toBe('BTC looks heavy & I am long')
    expect(desk.radar[0].sourceUrl).toBe('https://x.com/i/status/501')
  })

  it('caps the radar at four rows per trader so one loud seat cannot own the panel', async () => {
    h.feed = Array.from({ length: 7 }, (_, index) =>
      feedItem(String(600 + index), 11, 1, 'post ' + index),
    )
    const desk = await buildDesk([11, 21, 31])
    expect(desk.radar).toHaveLength(4)
  })

  it('sums audience reach from the seats, not from the whole ranking board', async () => {
    const desk = await buildDesk([11, 21, 31])
    expect(desk.reach).toBe(3000)
  })
})

describe('the Centaur v2 contract', () => {
  const METRICS = new Set([
    'event_count',
    'position_count',
    'win_rate',
    'avg_return',
    'median_return',
    'sharpe_ratio',
  ])

  it('only asks for metrics the enum actually defines', async () => {
    await buildDesk([11, 21, 31])
    expect(h.metricCalls.length).toBeGreaterThan(0)
    for (const metric of h.metricCalls) expect(METRICS.has(metric)).toBe(true)
  })

  it('scopes /traders/stats to the chair asset ids the ranking was built from', async () => {
    await buildDesk([11, 21, 31])
    // One board per chair, each sampled inside that chair's own asset ids — the seat numbers and
    // ranking.positionsCount have to describe the same sample.
    expect([...h.statsScopes].sort()).toEqual(['1', '2', '3'])
  })

  it('never offers a seat that is already sitting at another chair', async () => {
    // 21 ranks top of the crypto board as well, and 31 is a cross-class trader:
    // linking /d/x--x--y or /d/x--y--x would 404 on the reader.
    h.rankings = [
      ranking(21, 'crypto', { win: 90 }),
      ranking(11, 'crypto', { win: 70 }),
      ranking(21, 'stocks', { win: 60 }),
      ranking(31, 'commodities', { win: 50 }),
      ranking(31, 'crypto', { win: 40 }),
    ]
    const desk = await buildDesk([11, 21, 31])
    for (const chair of desk.chairs) {
      const ids = chair.candidates.map((candidate) => candidate.traderId)
      expect(ids).toContain(chair.seat.traderId)
      for (const other of desk.ids.filter((id) => id !== chair.seat.traderId))
        expect(ids).not.toContain(other)
      expect(new Set(ids).size).toBe(ids.length)
    }
  })

  it('de-duplicates the house desk instead of emitting /d/x--x--y', async () => {
    h.rankings = [
      ranking(11, 'crypto', { win: 70 }),
      ranking(11, 'stocks', { win: 70 }),
      ranking(22, 'stocks', { win: 60 }),
      ranking(31, 'commodities', { win: 50 }),
    ]
    h.stats = [...h.stats, stats(22, 'House')]
    expect(await houseDeskIds()).toEqual([11, 22, 31])
  })

  it('gives up on the house desk rather than link a duplicated id', async () => {
    h.rankings = [ranking(11, 'crypto', { win: 70 }), ranking(11, 'stocks', { win: 70 })]
    expect(await houseDeskIds()).toEqual([])
  })

  it('falls back to /feed views with limit <= 100 when /views answers 403', async () => {
    h.viewsForbidden = true
    const desk = await buildDesk([11, 21, 31])
    expect(desk.viewsDegraded).toBe(true)
    expect(desk.chairs).toHaveLength(3)
    expect(h.feedLimits.length).toBeGreaterThan(0)
    for (const limit of h.feedLimits) expect(limit).toBeLessThanOrEqual(100)
    // The feed carried the same post, so the window is not empty — just rebuilt.
    expect(desk.actionRate.byTrader[11].held).toBe(1)
  })

  it('degrades gracefully without throwing if both /views (403) and /feed fallback fail', async () => {
    h.viewsForbidden = true
    h.feedFails = true
    const desk = await buildDesk([11, 21, 31])
    expect(desk.viewsDegraded).toBe(true)
    expect(desk.chairs).toHaveLength(3)
  })

  it('keeps in-class sampleAssets for ranked seats instead of overwriting with off-class focus', async () => {
    // Trader 11 is ranked on crypto (BTC), but their global stats have QQQ (stocks) as top focus.
    h.stats = h.stats.map((row) =>
      row.traderId === 11
        ? {
            ...row,
            summary: {
              ...row.summary,
              assetFocus: [
                { assetId: 2, sharePercentage: 80, positionsCount: 8 },
                { assetId: 1, sharePercentage: 20, positionsCount: 2 },
              ],
            },
          }
        : row,
    )
    const desk = await buildDesk([11, 21, 31])
    const cryptoSymbols = desk.chairs[0].seat.sampleAssets.map((a) => a.symbol)
    expect(cryptoSymbols).toContain('BTC')
    expect(cryptoSymbols).not.toContain('QQQ')
  })
})

describe('buildDesk in sample mode', () => {
  it('never calls the API when there is no credential', async () => {
    h.mode = 'sample'
    const desk = await buildDesk([900001, 900011, 900021])
    expect(desk.mode).toBe('sample')
    expect(h.clientCalls).toBe(0)
    expect(desk.chairs).toHaveLength(3)
  })
})
