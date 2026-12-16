// Pure helpers: no network, no React. Unit tested in test/metrics.test.ts.
import type { OpenPosition, PerformanceWindow, TradeView } from './centaur'

export const WINDOWS: PerformanceWindow[] = ['1D', '7D', '30D']

const POSITIVE_INT = /^[1-9]\d{0,9}$/

export function parseDeskKey(raw: string | undefined): number[] | null {
  if (!raw) return null
  const parts = raw.split('--')
  if (parts.length !== 3) return null
  if (parts.some((part) => !POSITIVE_INT.test(part))) return null
  const ids = parts.map((part) => Number(part))
  if (ids.some((id) => !Number.isSafeInteger(id) || id <= 0)) return null
  if (new Set(ids).size !== 3) return null
  return ids
}

export function deskKey(ids: number[]): string {
  return ids.join('--')
}

export function mean(values: (number | null | undefined)[]): number | null {
  const clean = values.filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
  if (!clean.length) return null
  return clean.reduce((sum, v) => sum + v, 0) / clean.length
}

/** A view counts as backed when the same trader opened the same direction on the same asset
 *  inside the 72 hours after the post. Anything else is talk without skin in the game. */
export function isViewBacked(
  view: Pick<TradeView, 'traderId' | 'assetId' | 'direction' | 'writtenAt'>,
  positions: Pick<OpenPosition, 'traderId' | 'assetId' | 'direction' | 'openAt'>[],
  windowHours = 72,
): boolean {
  const written = Date.parse(view.writtenAt)
  if (!Number.isFinite(written)) return false
  const until = written + windowHours * 3_600_000
  return positions.some((position) => {
    if (
      position.traderId !== view.traderId ||
      position.assetId !== view.assetId ||
      position.direction !== view.direction
    )
      return false
    const opened = Date.parse(position.openAt)
    return Number.isFinite(opened) && opened >= written - 3_600_000 && opened <= until
  })
}

/**
 * A view is also backed when the trader is already holding that exact side: the radar says
 * ARMED · IN POSITION, so the scorecard cannot call the same post talk-only. The holding has to
 * have been opened by the end of the 72h window, which keeps "I hold gold" honest.
 */
export function isViewHeld(
  view: Pick<TradeView, 'traderId' | 'assetId' | 'direction' | 'writtenAt'>,
  holding: Pick<OpenPosition, 'traderId' | 'assetId' | 'direction' | 'openAt'>[],
  windowHours = 72,
): boolean {
  const written = Date.parse(view.writtenAt)
  if (!Number.isFinite(written)) return false
  const until = written + windowHours * 3_600_000
  return holding.some((position) => {
    if (
      position.traderId !== view.traderId ||
      position.assetId !== view.assetId ||
      position.direction !== view.direction
    )
      return false
    const opened = Date.parse(position.openAt)
    return Number.isFinite(opened) && opened <= until
  })
}

export type ActionRate = {
  /** 0..100, or null when the trader said and did nothing in the window. */
  rate: number | null
  /** Posts with a fresh entry behind them (opened within the 72h after the post). */
  backed: number
  /** Posts with nothing behind them: no fresh entry and no matching open position. */
  unbacked: number
  /** Entries inside the window. */
  positions: number
  /** Posts backed only by a position that was already open. */
  held: number
}

export function actionRate(
  views: Pick<TradeView, 'traderId' | 'assetId' | 'direction' | 'writtenAt'>[],
  positions: Pick<OpenPosition, 'traderId' | 'assetId' | 'direction' | 'openAt'>[],
  /** Positions the trader still holds. They back a post without counting as fresh entries. */
  holding: Pick<OpenPosition, 'traderId' | 'assetId' | 'direction' | 'openAt'>[] = [],
): ActionRate {
  let backed = 0
  let held = 0
  let unbacked = 0
  for (const view of views) {
    if (isViewBacked(view, positions)) backed += 1
    else if (isViewHeld(view, holding)) held += 1
    else unbacked += 1
  }
  const action = positions.length + held
  const total = action + unbacked
  return {
    rate: total === 0 ? null : (action / total) * 100,
    backed,
    unbacked,
    positions: positions.length,
    held,
  }
}

/**
 * How the talk-vs-action line reads on the page and on the share card, from one place, so the two
 * can never disagree. A bare `0%` looks like a broken metric; when nobody entered, the count is the
 * finding ("0 of 10"), and with nothing tracked at all there is nothing to report.
 */
export function describeAction(rate: ActionRate): { value: string; detail: string } {
  const held = rate.held ?? 0
  const action = rate.positions + held
  const total = action + rate.unbacked
  if (total === 0) return { value: '—', detail: 'no posts or entries in the last 30 days' }
  if (action === 0)
    return { value: `0 of ${total}`, detail: `${total} posts · no entry behind any of them (30D)` }
  return {
    value: Math.round((action / total) * 100) + '%',
    detail: `${action} ${action === 1 ? 'entry' : 'entries'} · ${rate.unbacked} talk-only (30D)`,
  }
}

export type DeskComparison = {
  /** Rounded whole-point difference: Math.round(mine) - Math.round(baseline). */
  deltaWin: number | null
  /** Unrounded median-return difference (percentage points). */
  deltaMedian: number | null
  mineShown: number | null
  baselineShown: number | null
  outcome: 'win' | 'loss' | 'draw'
}

/**
 * Single rounding source of truth for head-to-head verdicts on both the page and the 1200x630
 * share card so the two can never disagree ("your desk leads" vs "DEAD HEAT").
 */
export function compareDesks(
  mineWin: number | null | undefined,
  baselineWin: number | null | undefined,
  mineMedian?: number | null,
  baselineMedian?: number | null,
): DeskComparison {
  const mineShown =
    typeof mineWin === 'number' && Number.isFinite(mineWin) ? Math.round(mineWin) : null
  const baselineShown =
    typeof baselineWin === 'number' && Number.isFinite(baselineWin) ? Math.round(baselineWin) : null
  const deltaWin = mineShown !== null && baselineShown !== null ? mineShown - baselineShown : null
  const deltaMedian =
    typeof mineMedian === 'number' &&
    Number.isFinite(mineMedian) &&
    typeof baselineMedian === 'number' &&
    Number.isFinite(baselineMedian)
      ? mineMedian - baselineMedian
      : null

  let outcome: 'win' | 'loss' | 'draw' = 'draw'
  if (deltaWin !== null && deltaWin !== 0) outcome = deltaWin > 0 ? 'win' : 'loss'
  else if (deltaWin === null && deltaMedian !== null && Math.abs(deltaMedian) >= 0.05)
    outcome = deltaMedian > 0 ? 'win' : 'loss'

  return { deltaWin, deltaMedian, mineShown, baselineShown, outcome }
}

export function formatPct(value: number | null | undefined, digits = 1, signed = false): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—'
  const sign = signed && value > 0 ? '+' : ''
  return `${sign}${value.toFixed(digits)}%`
}

/** Prices keep their own quote currency. Never assume USD: print the quoteSymbol or nothing. */
export function formatPrice(price: number | null | undefined, quoteSymbol?: string | null): string {
  if (typeof price !== 'number' || !Number.isFinite(price)) return 'unquoted'
  const abs = Math.abs(price)
  const digits = abs >= 1 ? 2 : abs >= 0.01 ? 4 : 6
  const text = price.toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })
  return quoteSymbol ? `${text} ${quoteSymbol}` : text
}

export function compact(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—'
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`
  if (value >= 1_000) return `${(value / 1_000).toFixed(1).replace(/\.0$/, '')}K`
  return String(Math.round(value))
}

export function relativeAge(iso: string | null | undefined, serverTime: string): string {
  if (!iso) return '—'
  const then = Date.parse(iso)
  const now = Date.parse(serverTime)
  if (!Number.isFinite(then) || !Number.isFinite(now)) return '—'
  const minutes = Math.max(0, Math.round((now - then) / 60_000))
  if (minutes < 60) return `${minutes}m`
  const hours = Math.round(minutes / 60)
  if (hours < 48) return `${hours}h`
  return `${Math.round(hours / 24)}d`
}

export function clampText(text: string | null | undefined, max = 220): string {
  if (!text) return ''
  const clean = text.replace(/\s+/g, ' ').trim()
  return clean.length <= max ? clean : `${clean.slice(0, max - 1).trimEnd()}…`
}

export function initials(name: string | null | undefined): string {
  if (!name) return '·'
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('')
}
