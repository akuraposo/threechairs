import type { MetadataRoute } from 'next'
import { houseDeskIds } from '../lib/desk'
import { siteOrigin } from '../lib/site'

// A sitemap gets cached: keep it short-lived so a stale host can never stick for an hour.
export const revalidate = 60

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = await siteOrigin()
  const now = new Date()
  const entries: MetadataRoute.Sitemap = [
    { url: base + '/', lastModified: now, changeFrequency: 'hourly', priority: 1 },
  ]
  try {
    const ids = await houseDeskIds()
    // Zeros mean a chair could not be drafted (no key, or Centaur is down): do not publish a desk
    // link that would 404 for a crawler.
    if (ids.length === 3 && ids.every((id) => id > 0))
      entries.push({
        url: base + '/d/' + ids.join('--'),
        lastModified: now,
        changeFrequency: 'hourly',
        priority: 0.8,
      })
  } catch {
    /* a sitemap with the home page is still a sitemap */
  }
  return entries
}
