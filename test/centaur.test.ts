import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  BASE_URL,
  CentaurApiError,
  cached,
  createCentaurClient,
  resetCache,
  serverClock,
} from '../lib/centaur'

// The client is where every number on the page comes from, so its contract with Centaur v2 is
// pinned here against a fake `fetch`: the URL and params it builds, how it unwraps the envelope,
// which failures it retries, and what it throws.

type Call = { url: URL; init: RequestInit }

/** Answers a queue of responses in order and records every request. */
function fakeFetcher(...responses: (Response | (() => Response))[]) {
  const calls: Call[] = []
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: new URL(String(input)), init: init ?? {} })
    const next = responses.shift()
    if (!next) throw new Error('fakeFetcher: no response queued')
    return typeof next === 'function' ? next() : next
  }) as unknown as typeof fetch
  return { fetcher, calls }
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

const ok = <T>(data: T, serverTime = '2026-12-17T05:00:00.000Z') =>
  json({ success: true, data: { ...data, meta: { hasMore: false, nextCursor: null, serverTime } } })

const client = (fetcher: typeof fetch, extra: Record<string, unknown> = {}) =>
  createCentaurClient({ apiKey: 'test-api-credential', fetcher, ...extra })

beforeEach(() => resetCache())

describe('createCentaurClient', () => {
  it('refuses to build without a credential', () => {
    expect(() => createCentaurClient({ apiKey: '' })).toThrow(/key/i)
  })

  it('sends the key in the header, never in the url', async () => {
    const { fetcher, calls } = fakeFetcher(ok({ results: [] }))
    await client(fetcher).assetsByClass('crypto')
    expect(calls).toHaveLength(1)
    expect(calls[0].url.origin + calls[0].url.pathname).toBe(BASE_URL + '/assets')
    expect((calls[0].init.headers as Record<string, string>)['x-api-key']).toBe(
      'test-api-credential',
    )
    expect(calls[0].url.search).not.toContain('test-api-credential')
  })

  it('builds the ranking query with the enum metric and the 30D window', async () => {
    const { fetcher, calls } = fakeFetcher(ok({ results: [] }))
    await client(fetcher).rankings({
      assetIds: [1, 2, 3],
      metric: 'avg_return',
      window: '30D',
      minPositions: 3,
      limit: 40,
    })
    const params = calls[0].url.searchParams
    expect(params.get('assetIds')).toBe('1,2,3')
    expect(params.get('metric')).toBe('avg_return')
    expect(params.get('timeBasedPerformanceWindow')).toBe('30D')
    expect(params.get('minPositions')).toBe('3')
    expect(params.get('limit')).toBe('40')
  })

  it('drops filters it was not given instead of sending "undefined"', async () => {
    const { fetcher, calls } = fakeFetcher(ok({ results: [] }))
    await client(fetcher).openPositions([])
    expect(calls[0].url.searchParams.has('traderIds')).toBe(false)
    expect(calls[0].url.searchParams.get('limit')).toBe('200')
  })

  it('scopes /traders/stats to asset ids and unwraps the wrapped results', async () => {
    const { fetcher, calls } = fakeFetcher(
      json({ success: true, data: { results: [{ traderId: 7 }] } }),
    )
    const rows = await client(fetcher).traderStats([7, 8], [1, 2])
    expect(calls[0].url.searchParams.get('traderIds')).toBe('7,8')
    expect(calls[0].url.searchParams.get('assetIds')).toBe('1,2')
    expect(rows).toEqual([{ traderId: 7 }])
  })

  it('skips the network entirely for an empty id list', async () => {
    const { fetcher, calls } = fakeFetcher()
    expect((await client(fetcher).traderStats([])).length).toBe(0)
    expect((await client(fetcher).assetsByIds([])).results).toEqual([])
    expect((await client(fetcher).views([], 'a', 'b')).results).toEqual([])
    expect(calls).toHaveLength(0)
  })

  it('anchors the server clock on the last response it read', async () => {
    const { fetcher } = fakeFetcher(ok({ results: [] }, '2026-12-17T04:59:58.000Z'))
    await client(fetcher).assetsByIds([1])
    expect(serverClock()).toBe('2026-12-17T04:59:58.000Z')
  })

  it('surfaces a 4xx as CentaurApiError with the upstream code, without retrying', async () => {
    const { fetcher, calls } = fakeFetcher(
      json({ success: false, error: { code: 'FORBIDDEN', message: 'views.read required' } }, 403),
    )
    const error = await client(fetcher)
      .views([1], '2026-11-17T00:00:00.000Z', '2026-12-17T00:00:00.000Z')
      .catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(CentaurApiError)
    expect(error).toMatchObject({ status: 403, code: 'FORBIDDEN' })
    expect(calls).toHaveLength(1)
  })

  it('retries a 503 and returns the second answer', async () => {
    const { fetcher, calls } = fakeFetcher(
      json({ success: false, error: { code: 'UNAVAILABLE' } }, 503),
      ok({ results: [] }),
    )
    const page = await client(fetcher).assetsByClass('crypto')
    expect(page.results).toEqual([])
    expect(calls).toHaveLength(2)
  })

  it('does not follow a redirect, and says so', async () => {
    const { fetcher, calls } = fakeFetcher(new Response(null, { status: 302 }))
    await expect(client(fetcher).assetsByClass('crypto')).rejects.toThrow(/redirect/i)
    expect(calls).toHaveLength(1)
  })

  it('rejects a 200 that is not the documented envelope', async () => {
    const { fetcher } = fakeFetcher(json({ results: [] }))
    await expect(client(fetcher).assetsByClass('crypto')).rejects.toBeInstanceOf(CentaurApiError)
  })

  it('aborts a read that hangs past the timeout', async () => {
    const hang = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      await new Promise((resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
        setTimeout(resolve, 5_000)
      })
      return ok({ results: [] })
    }) as unknown as typeof fetch
    await expect(client(hang, { timeoutMs: 20 }).assetsByClass('crypto')).rejects.toThrow()
  })
})

describe('cached', () => {
  it('runs one loader for concurrent readers', async () => {
    const load = vi.fn(async () => 'value')
    const [a, b, c] = await Promise.all([
      cached('k', 60_000, load),
      cached('k', 60_000, load),
      cached('k', 60_000, load),
    ])
    expect([a, b, c]).toEqual(['value', 'value', 'value'])
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('serves the cached value until the ttl passes, then reloads', async () => {
    vi.useFakeTimers()
    try {
      const load = vi.fn(async () => 'first')
      await cached('ttl', 60_000, load)
      await cached('ttl', 60_000, load)
      expect(load).toHaveBeenCalledTimes(1)
      vi.advanceTimersByTime(60_001)
      await cached('ttl', 60_000, load)
      expect(load).toHaveBeenCalledTimes(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps serving the last good copy when a reload fails', async () => {
    const good = await cached('k', 0, async () => 'good')
    expect(good).toBe('good')
    const failing = async () => {
      throw new Error('upstream down')
    }
    await expect(cached('k', 0, failing)).rejects.toThrow('upstream down')
    // The stale value is still there, rather than the page blanking on a single bad read.
    expect(await cached('k', 60_000, failing)).toBe('good')
  })
})
