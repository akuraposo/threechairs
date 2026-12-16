import { describe, expect, it } from 'vitest'
import {
  actionRate,
  clampText,
  compact,
  compareDesks,
  describeAction,
  deskKey,
  formatPct,
  formatPrice,
  initials,
  isViewBacked,
  mean,
  parseDeskKey,
  relativeAge,
} from '../lib/metrics'

describe('parseDeskKey', () => {
  it('reads three positive, distinct trader ids', () => {
    expect(parseDeskKey('1491--213--898')).toEqual([1491, 213, 898])
    expect(parseDeskKey('1--2--3')).toEqual([1, 2, 3])
  })

  it('rejects anything that is not exactly three ids', () => {
    expect(parseDeskKey(undefined)).toBeNull()
    expect(parseDeskKey('')).toBeNull()
    expect(parseDeskKey('1491')).toBeNull()
    expect(parseDeskKey('1491--213')).toBeNull()
    expect(parseDeskKey('1--2--3--4')).toBeNull()
    expect(parseDeskKey('--')).toBeNull()
  })

  it('rejects non-integers, hex, scientific notation, zero, negatives and duplicates', () => {
    expect(parseDeskKey('abc')).toBeNull()
    expect(parseDeskKey('1.5--2--3')).toBeNull()
    expect(parseDeskKey('0x10--11--12')).toBeNull()
    expect(parseDeskKey('1e2--11--12')).toBeNull()
    expect(parseDeskKey('01--2--3')).toBeNull()
    expect(parseDeskKey('0--1--2')).toBeNull()
    expect(parseDeskKey('-1--2--3')).toBeNull()
    expect(parseDeskKey('NaN--2--3')).toBeNull()
    expect(parseDeskKey('7--7--8')).toBeNull()
  })

  it('round-trips through deskKey', () => {
    const ids = parseDeskKey('1491--213--898')
    expect(ids).not.toBeNull()
    expect(deskKey(ids!)).toBe('1491--213--898')
  })
})

describe('mean', () => {
  it('ignores nulls and non-finite numbers', () => {
    expect(mean([1, 2, null, undefined, Number.NaN, 3])).toBe(2)
  })

  it('returns null when nothing is scorable', () => {
    expect(mean([])).toBeNull()
    expect(mean([null, undefined])).toBeNull()
  })
})

describe('isViewBacked', () => {
  const view = {
    traderId: 7,
    assetId: 42,
    direction: 'long' as const,
    writtenAt: '2026-12-16T12:00:00.000Z',
  }

  const position = (over: Partial<Parameters<typeof isViewBacked>[1][number]> = {}) => ({
    traderId: 7,
    assetId: 42,
    direction: 'long' as const,
    openAt: '2026-12-16T13:00:00.000Z',
    ...over,
  })

  it('counts a matching entry inside the 72h window', () => {
    expect(isViewBacked(view, [position()])).toBe(true)
    expect(isViewBacked(view, [position({ openAt: '2026-12-19T11:59:00.000Z' })])).toBe(true)
  })

  it('allows an entry opened up to an hour before the post', () => {
    expect(isViewBacked(view, [position({ openAt: '2026-12-16T11:30:00.000Z' })])).toBe(true)
    expect(isViewBacked(view, [position({ openAt: '2026-12-16T10:00:00.000Z' })])).toBe(false)
  })

  it('ignores entries outside the window', () => {
    expect(isViewBacked(view, [position({ openAt: '2026-12-20T00:00:00.000Z' })])).toBe(false)
  })

  it('never matches a different trader, asset or direction', () => {
    expect(isViewBacked(view, [position({ traderId: 8 })])).toBe(false)
    expect(isViewBacked(view, [position({ assetId: 43 })])).toBe(false)
    expect(isViewBacked(view, [position({ direction: 'short' })])).toBe(false)
  })

  it('treats an unparseable timestamp as unbacked rather than throwing', () => {
    expect(isViewBacked({ ...view, writtenAt: 'yesterday' }, [position()])).toBe(false)
    expect(isViewBacked(view, [position({ openAt: 'not a date' })])).toBe(false)
  })
})

describe('actionRate', () => {
  const view = (traderId: number) => ({
    traderId,
    assetId: 1,
    direction: 'long' as const,
    writtenAt: '2026-12-16T12:00:00.000Z',
  })
  const entry = (traderId: number) => ({
    traderId,
    assetId: 1,
    direction: 'long' as const,
    openAt: '2026-12-16T13:00:00.000Z',
  })

  it('is (positions + held) / (positions + held + unbacked views)', () => {
    // Three views nobody acted on, plus two entries with no post behind them.
    expect(actionRate([view(1), view(2), view(3)], [entry(9), entry(10)])).toEqual({
      rate: 40,
      backed: 0,
      unbacked: 3,
      positions: 2,
      held: 0,
    })
  })

  it('treats a post as backed when the trader already holds that side', () => {
    // The entry was opened a day before the post: no fresh entry, but the radar shows ARMED ·
    // IN POSITION, so the same post cannot be scored talk-only.
    const earlier = { ...entry(1), openAt: '2026-12-15T12:00:00.000Z' }
    const rate = actionRate([view(1)], [], [earlier])
    expect(rate).toEqual({ rate: 100, backed: 0, unbacked: 0, positions: 0, held: 1 })
  })

  it('does not let a position in another asset or side back a post', () => {
    const otherAsset = { ...entry(1), assetId: 2 }
    const otherSide = { ...entry(1), direction: 'short' as const }
    expect(actionRate([view(1)], [], [otherAsset, otherSide]).held).toBe(0)
    expect(actionRate([view(1)], [], [otherAsset]).rate).toBe(0)
  })

  it('does not let a position opened long after the post back it', () => {
    const later = { ...entry(1), openAt: '2026-12-25T12:00:00.000Z' }
    expect(actionRate([view(1)], [], [later]).held).toBe(0)
  })

  it('counts a backed view without inflating the rate past 100', () => {
    const rate = actionRate([view(1), view(2), view(3)], [entry(1), entry(2)])
    expect(rate.backed).toBe(2)
    expect(rate.unbacked).toBe(1)
    expect(rate.rate).toBeCloseTo(200 / 3, 6)
  })

  it('is 100% when every view has an entry behind it', () => {
    const rate = actionRate([view(1), view(2)], [entry(1), entry(2)])
    expect(rate.rate).toBe(100)
    expect(rate.backed).toBe(2)
    expect(rate.unbacked).toBe(0)
  })

  it('is null when the trader neither spoke nor traded', () => {
    expect(actionRate([], []).rate).toBeNull()
  })

  it('is 0% when a trader only talked', () => {
    expect(actionRate([view(1)], []).rate).toBe(0)
  })
})

describe('describeAction', () => {
  it('reads as a count when nobody entered, not a bare 0%', () => {
    expect(describeAction({ rate: 0, backed: 0, unbacked: 10, positions: 0, held: 0 })).toEqual({
      value: '0 of 10',
      detail: '10 posts · no entry behind any of them (30D)',
    })
  })

  it('reads as a rate once there are entries', () => {
    expect(describeAction({ rate: 72.7, backed: 1, unbacked: 3, positions: 8, held: 0 })).toEqual({
      value: '73%',
      detail: '8 entries · 3 talk-only (30D)',
    })
  })

  it('uses singular entry for 1 and plural entries otherwise', () => {
    expect(describeAction({ rate: 10, backed: 1, unbacked: 9, positions: 1, held: 0 })).toEqual({
      value: '10%',
      detail: '1 entry · 9 talk-only (30D)',
    })
  })

  it('refuses to invent a number when nothing was tracked', () => {
    expect(describeAction({ rate: null, backed: 0, unbacked: 0, positions: 0, held: 0 })).toEqual({
      value: '—',
      detail: 'no posts or entries in the last 30 days',
    })
  })
})

describe('compareDesks', () => {
  it('uses the same rounded win-rate delta on page and share card', () => {
    // 80.4% and 80.1% both round to 80%: both page and card must report a draw.
    expect(compareDesks(80.4, 80.1, 2, -5)).toMatchObject({
      deltaWin: 0,
      mineShown: 80,
      baselineShown: 80,
      outcome: 'draw',
    })
    // 84.4% (84) vs 70.1% (70) -> +14 pts win.
    expect(compareDesks(84.4, 70.1)).toMatchObject({
      deltaWin: 14,
      outcome: 'win',
    })
    // 70.1% (70) vs 84.4% (84) -> -14 pts loss.
    expect(compareDesks(70.1, 84.4)).toMatchObject({
      deltaWin: -14,
      outcome: 'loss',
    })
  })
})

describe('formatting', () => {
  it('formats percentages and refuses to invent a number', () => {
    expect(formatPct(55.5)).toBe('55.5%')
    expect(formatPct(55.5, 0)).toBe('56%')
    expect(formatPct(1.6, 1, true)).toBe('+1.6%')
    expect(formatPct(-9.7, 1, true)).toBe('-9.7%')
    expect(formatPct(null)).toBe('—')
    expect(formatPct(Number.NaN)).toBe('—')
  })

  it('keeps the quote unit instead of assuming USD', () => {
    expect(formatPrice(44798.44, 'USDT')).toBe('44,798.44 USDT')
    expect(formatPrice(0.5, 'BTC')).toBe('0.5000 BTC')
    expect(formatPrice(0.001234, 'ETH')).toBe('0.001234 ETH')
    expect(formatPrice(12, null)).toBe('12.00')
    expect(formatPrice(null, 'USDT')).toBe('unquoted')
  })

  it('compacts audience counts', () => {
    expect(compact(1_500_000)).toBe('1.5M')
    expect(compact(16_400)).toBe('16.4K')
    expect(compact(1_000)).toBe('1K')
    expect(compact(999)).toBe('999')
    expect(compact(null)).toBe('—')
  })

  it('measures age against the server clock, never the client clock', () => {
    const serverTime = '2026-12-16T13:00:00.000Z'
    expect(relativeAge('2026-12-16T12:30:00.000Z', serverTime)).toBe('30m')
    expect(relativeAge('2026-12-16T10:00:00.000Z', serverTime)).toBe('3h')
    expect(relativeAge('2026-12-14T13:00:00.000Z', serverTime)).toBe('2d')
    expect(relativeAge(null, serverTime)).toBe('—')
    expect(relativeAge('2026-12-16T13:00:00.000Z', 'nope')).toBe('—')
  })

  it('clamps post text to one line', () => {
    expect(clampText('  a\n\n b   c ')).toBe('a b c')
    expect(clampText('')).toBe('')
    expect(clampText(null)).toBe('')
    const long = clampText('x'.repeat(300), 20)
    expect(long.length).toBeLessThanOrEqual(20)
    expect(long.endsWith('…')).toBe(true)
  })

  it('builds avatar monograms', () => {
    expect(initials('Raoul Pal')).toBe('RP')
    expect(initials('Garrett')).toBe('G')
    expect(initials('martin shkreli')).toBe('MS')
    expect(initials(null)).toBe('·')
  })
})
