import type { MetadataRoute } from 'next'
import { siteOrigin } from '../lib/site'

export const revalidate = 0

export default async function robots(): Promise<MetadataRoute.Robots> {
  const base = await siteOrigin()
  return {
    rules: [{ userAgent: '*', allow: '/' }],
    sitemap: base + '/sitemap.xml',
    host: base,
  }
}
