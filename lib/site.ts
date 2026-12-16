import 'server-only'
import { headers } from 'next/headers'

const HOST_RE = /^[a-z0-9.-]+(:\d+)?$/i

/**
 * One origin for canonical links, OG card URLs, robots and the sitemap.
 *
 * Prefers an explicit NEXT_PUBLIC_SITE_URL. Otherwise it reads the request, but only accepts a
 * value that actually looks like a host: `x-forwarded-host` is client-controlled, and robots.ts /
 * sitemap.ts get cached, so echoing it verbatim lets one spoofed request poison the canonical URL
 * for everyone else.
 */
export async function siteOrigin(): Promise<string> {
  const fixed = process.env.NEXT_PUBLIC_SITE_URL?.trim()
  if (fixed) return fixed.replace(/\/+$/, '')

  const list = await headers()
  const rawHost = (list.get('x-forwarded-host') ?? list.get('host') ?? '').split(',')[0].trim()
  const host = HOST_RE.test(rawHost) ? rawHost : 'localhost:3000'
  const rawProto = (list.get('x-forwarded-proto') ?? '').split(',')[0].trim().toLowerCase()
  const proto =
    rawProto === 'http' || rawProto === 'https'
      ? rawProto
      : host.startsWith('localhost') || host.startsWith('127.0.0.1')
        ? 'http'
        : 'https'
  return proto + '://' + host
}
