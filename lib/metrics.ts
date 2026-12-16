// Pure helpers: no network, no React. Unit tested in test/metrics.test.ts.
import type { OpenPosition, PerformanceWindow, TradeView } from './centaur'

export const WINDOWS: PerformanceWindow[] = ['1D', '7D', '30D']

export function parseDeskKey(raw: string | undefined): number[] | null {
  if (!raw) return null
  const parts = raw.split('--')
  if (parts.length !== 3) return null
  const ids = parts.map((part) => Number(part))
  if (ids.some((id) => !Number.isInteger(id) || id <= 0)) return null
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

export type ActionRate = {
  /** 0..100, or null when the trader said and did nothing in the window. */
  rate: number | null
  backed: number
  unbacked: number
  positions: number
}

export function actionRate(
  views: Pick<TradeView, 'traderId' | 'assetId' | 'direction' | 'writtenAt'>[],
  positions: Pick<OpenPosition, 'traderId' | 'assetId' | 'direction' | 'openAt'>[],
): ActionRate {
  let backed = 0
  let unbacked = 0
  for (const view of views) {
    if (isViewBacked(view, positions)) backed += 1
    else unbacked += 1
  }
  const total = positions.length + unbacked
  return {
    rate: total === 0 ? null : (positions.length / total) * 100,
    backed,
    unbacked,
    positions: positions.length,
  }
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
  const digits = abs >= 1000 ? 2 : abs >= 1 ? 2 : abs >= 0.01 ? 4 : 6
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
