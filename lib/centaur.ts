// Server-side Centaur API v2 client for ThreeChairs.
// The key never leaves the server: lib/server/config.ts reads it, then passes it in here.

import { KEEP_LAST_GOOD_MS } from './cache'

export const BASE_URL = 'https://api.centaur.io/v2'

export type AssetClass = 'crypto' | 'stocks' | 'indices' | 'commodities' | 'fx'

export type Asset = {
  id: number
  name: string
  symbol: string
  slug: string | null
  logoUrl: string | null
  assetClass: string
  resolvedAssetClass: AssetClass | 'other'
}

export type TraderIdentity = {
  id: number
  name: string
  slug: string | null
  avatarUrl?: string | null
}

export type PerformanceWindow = '1D' | '7D' | '30D'

export type TimeBasedPerformance = {
  window: PerformanceWindow
  averageReturnPercentage: number | null
  medianReturnPercentage: number | null
  winRatePercentage: number | null
  sharpeRatio: number | null
  positionsCount: number
  coverage: { sampledPositionsCount: number; scoredPositionsCount: number; ratio: number | null }
}

export type TraderRanking = {
  traderId: number
  rank: number
  metricValue: number | null
  eventCount: number
  positionCount: number
  timeBasedPerformance: TimeBasedPerformance
}

export type SourceIdentity = {
  platform: 'X' | 'TELEGRAM'
  sourceIdentityId?: string
  displayName: string | null
  handle: string | null
  avatarUrl: string | null
  profileUrl: string | null
  audienceCount: number | null
}

export type TraderStats = {
  traderId: number
  source: SourceIdentity | null
  tags: string[]
  summary: {
    timeBasedPerformances: Partial<Record<PerformanceWindow, TimeBasedPerformance>>
    assetFocus: { assetId: number; positionsCount: number; sharePercentage: number }[]
    directionBias: {
      label: string
      longCount: number
      shortCount: number
      longPercentage: number | null
      shortPercentage: number | null
    } | null
  }
}

export type OpenPosition = {
  id: number
  traderId: number
  assetId: number
  direction: 'long' | 'short'
  openAt: string
  openPrice: number | null
  openPriceStatus: 'final' | 'provisional' | null
  quoteSymbol: string | null
  currentPrice: number | null
  currentReturnPercentage: number | null
}

export type TradeView = {
  id: number
  traderId: number
  assetId: number
  direction: 'long' | 'short'
  writtenAt: string
  messageId?: string | null
}

export type FeedView = {
  id: number
  traderId: number
  assetId: number
  direction: 'long' | 'short'
  asset: { id: number; name: string; symbol: string }
}

export type FeedItem = {
  id: string
  writtenAt: string
  source: {
    platform: 'X' | 'TELEGRAM'
    url: string | null
    text: string | null
    attachments: { type: string; url: string }[]
    identity?: SourceIdentity
  }
  trader: { id: number; name: string; slug: string | null; avatarUrl?: string | null }
  events: {
    id: number
    type: 'open' | 'close' | 'increase' | 'decrease'
    direction: 'long' | 'short'
    price: number | null
    quoteSymbol: string | null
    assetId: number
    asset: { id: number; name: string; symbol: string }
  }[]
  views?: FeedView[]
}

export type PageMeta = { hasMore: boolean; nextCursor: string | null; serverTime: string }
export type Page<T> = { results: T[]; meta: PageMeta }

export class CentaurApiError extends Error {
  name = 'CentaurApiError'
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

type CacheEntry = { at: number; value: unknown; ttl: number }
const cache = new Map<string, CacheEntry>()
// In-flight reads live in their own map: overwriting a resolved entry with a promise meant a
// rejected load could poison the key for every caller in the next few seconds.
const inflight = new Map<string, Promise<unknown>>()

/** Small in-process cache so one page render costs a handful of upstream calls. */
export function cached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < hit.ttl) return Promise.resolve(hit.value as T)
  const running = inflight.get(key)
  if (running) return running as Promise<T>
  const pending = load()
    .then(
      (value) => {
        cache.set(key, { at: Date.now(), value, ttl: ttlMs })
        if (cache.size > 400) {
          for (const [k, v] of cache) if (Date.now() - v.at > v.ttl * 3) cache.delete(k)
        }
        return value
      },
      (error) => {
        // Serve the stale copy rather than blanking the page when a read fails mid-flight, and
        // keep serving it for a minute instead of dropping it on the floor straight away.
        if (hit) cache.set(key, { at: Date.now(), value: hit.value, ttl: KEEP_LAST_GOOD_MS })
        throw error
      },
    )
    .finally(() => inflight.delete(key))
  inflight.set(key, pending)
  return pending
}

/** Test hook: drop every cached read so a suite starts from a known state. */
export function resetCache(): void {
  cache.clear()
  inflight.clear()
}

/**
 * The Centaur server clock, as reported by the last successful read. Every window on the page is
 * anchored to this instead of the browser's clock, so "30D" means the same thing on both sides of a
 * head-to-head even when the reader's machine is a few minutes off.
 */
let lastServerTime = ''
export function serverClock(): string {
  return lastServerTime || new Date().toISOString()
}

const RETRYABLE = new Set([429, 500, 502, 503, 504])

async function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export function createCentaurClient({
  apiKey,
  baseUrl = BASE_URL,
  timeoutMs = 12_000,
  fetcher = fetch,
}: {
  apiKey: string
  baseUrl?: string
  timeoutMs?: number
  fetcher?: typeof fetch
}) {
  if (!apiKey) throw new Error('Missing Centaur API key.')

  async function get<T>(path: string, params: Record<string, string | number | undefined> = {}) {
    const url = new URL(baseUrl + path)
    for (const [name, value] of Object.entries(params)) {
      if (value === undefined || value === '') continue
      url.searchParams.set(name, String(value))
    }
    let response: Response | null = null
    let redirect: number | null = null
    let body: {
      success?: boolean
      data?: unknown
      error?: { code?: string; message?: string }
    } | null = null
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        response = await fetcher(url, {
          headers: { 'x-api-key': apiKey, accept: 'application/json' },
          // Workers rejects 'error'; manual + an explicit status check keeps the same guarantee
          // (a redirect is a configuration problem, not data we should follow).
          redirect: 'manual',
          cache: 'no-store',
          credentials: 'omit',
          signal: AbortSignal.timeout(timeoutMs),
        })
        // A redirect is a config problem: retrying it just triples the wait.
        if (response.status >= 300 && response.status < 400) {
          redirect = response.status
          break
        }
        body = await response.json().catch(() => null)
        if (response.ok && body?.success === true) {
          const stamp = (body.data as { meta?: { serverTime?: string } } | undefined)?.meta
            ?.serverTime
          if (stamp) lastServerTime = stamp
          return body.data as T
        }
        if (!RETRYABLE.has(response.status)) break
      } catch (error) {
        // Network-level failures (DNS, TLS handshake, reset) are worth one more try.
        if (attempt === 2) throw error
      }
      // Only sleep when another attempt will actually follow.
      if (attempt < 2) await sleep(250 * (attempt + 1) ** 2)
    }
    if (redirect !== null) throw new Error('Centaur redirected the request (' + redirect + ').')
    if (!response) throw new Error('Centaur request failed before a response was received.')
    if (!response.ok || body?.success !== true)
      throw new CentaurApiError(
        response.status,
        body?.error?.code ?? `HTTP_${response.status}`,
        body?.error?.message ?? `Centaur returned HTTP ${response.status}.`,
      )
    return body.data as T
  }

  /** Follows forward cursors for at most `pages` pages. */
  async function pageAll<T>(
    path: string,
    params: Record<string, string | number | undefined>,
    pages = 2,
  ): Promise<Page<T>> {
    const results: T[] = []
    let cursor: string | null = null
    let meta: PageMeta = { hasMore: false, nextCursor: null, serverTime: '' }
    for (let i = 0; i < pages; i++) {
      const page: Page<T> = await get<Page<T>>(path, { ...params, ...(cursor ? { cursor } : {}) })
      results.push(...page.results)
      meta = page.meta
      cursor = page.meta.nextCursor
      if (!page.meta.hasMore || !cursor) break
    }
    return { results, meta }
  }

  const empty = <T>(): Page<T> => ({
    results: [],
    meta: { hasMore: false, nextCursor: null, serverTime: '' },
  })

  return {
    get,
    pageAll,
    assetsByClass: (assetClass: string, limit = 200) =>
      get<Page<Asset>>('/assets', { assetClass, limit }),
    assetsByIds: (ids: number[]) =>
      ids.length
        ? get<Page<Asset>>('/assets', { assetIds: ids.join(','), limit: Math.min(ids.length, 200) })
        : Promise.resolve(empty<Asset>()),
    rankings: (params: {
      assetIds?: number[]
      /** Live enum from /v2/openapi.json — `average_return` is not one of them. */
      metric?: 'win_rate' | 'avg_return' | 'median_return' | 'sharpe_ratio' | 'position_count'
      window?: PerformanceWindow
      minPositions?: number
      limit?: number
    }) =>
      get<Page<TraderRanking>>('/traders/rankings', {
        assetIds: params.assetIds?.length ? params.assetIds.slice(0, 200).join(',') : undefined,
        metric: params.metric,
        timeBasedPerformanceWindow: params.window,
        minPositions: params.minPositions,
        limit: params.limit ?? 25,
      }),
    /**
     * /traders/stats wraps the rows: { filtersApplied, results, meta }. Unwrap to a plain list.
     * Pass `assetIds` to get numbers measured **inside those asset classes** — that is what makes a
     * seat card honest: the position count and the win rate then come from the same sample.
     */
    traderStats: async (ids: number[], assetIds?: number[]): Promise<TraderStats[]> => {
      if (!ids.length) return []
      const page = await get<{ results: TraderStats[] }>('/traders/stats', {
        traderIds: ids.join(','),
        assetIds: assetIds?.length ? assetIds.slice(0, 200).join(',') : undefined,
      })
      return page.results ?? []
    },
    traders: (ids: number[]) =>
      ids.length
        ? get<Page<TraderIdentity>>('/traders', {
            traderIds: ids.join(','),
            limit: Math.min(ids.length, 200),
          })
        : Promise.resolve(empty<TraderIdentity>()),
    tradersByRefs: (refs: string[]) =>
      refs.length
        ? get<Page<TraderIdentity>>('/traders', {
            traderRefs: refs.join(','),
            limit: Math.min(refs.length, 200),
          })
        : Promise.resolve(empty<TraderIdentity>()),
    /** Empty `ids` reads every trader's open book: the API treats a missing filter as "all". */
    openPositions: (ids: number[], limit = 200) =>
      get<Page<OpenPosition>>('/positions/open', {
        traderIds: ids.length ? ids.join(',') : undefined,
        limit,
      }),
    /** Empty `ids` reads the whole platform's positions inside the window. */
    positionsAny: (limit: number, startTime: string, endTime: string) =>
      pageAll<{
        id: number
        traderId: number
        assetId: number
        direction: 'long' | 'short'
        openAt: string
      }>('/positions', { limit, startTime, endTime }, 1),
    positions: (ids: number[], startTime: string, endTime: string, limit = 200) =>
      ids.length
        ? pageAll<{
            id: number
            traderId: number
            assetId: number
            direction: 'long' | 'short'
            openAt: string
          }>('/positions', { traderIds: ids.join(','), startTime, endTime, limit })
        : Promise.resolve(
            empty<{
              id: number
              traderId: number
              assetId: number
              direction: 'long' | 'short'
              openAt: string
            }>(),
          ),
    views: (ids: number[], startTime: string, endTime: string, limit = 200) =>
      ids.length
        ? pageAll<TradeView>('/views', {
            traderIds: ids.join(','),
            startTime,
            endTime,
            limit,
          })
        : Promise.resolve(empty<TradeView>()),
    feed: (params: {
      traderIds?: number[]
      kinds?: string
      startTime?: string
      endTime?: string
      limit?: number
    }) =>
      get<Page<FeedItem>>('/feed', {
        traderIds: params.traderIds?.length ? params.traderIds.join(',') : undefined,
        kinds: params.kinds,
        startTime: params.startTime,
        endTime: params.endTime,
        limit: params.limit ?? 40,
      }),
  }
}

export type CentaurClient = ReturnType<typeof createCentaurClient>
