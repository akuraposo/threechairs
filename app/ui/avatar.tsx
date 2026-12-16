'use client'

/**
 * Trader avatar. Centaur serves avatars from X, Telegram and S3; any of them can 403 or
 * vanish, and a <img> that fails to decode paints as an empty circle.
 *
 * So the image is a CSS background layered over the trader's initials: a failed background
 * image paints nothing at all, the monogram underneath stays readable, and it works before
 * hydration — no error event, no broken-image glyph, no layout shift.
 */
export function Avatar({ url, name, size = 40 }: { url: string | null; name: string; size?: number }) {
  const monogram = name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('')

  // Only http(s) urls, with characters that could break out of the CSS url() stripped.
  const safe = url && /^https?:\/\//i.test(url) ? url.replace(/["'()\\\s]/g, '') : null

  return (
    <span
      className="avatar-wrap"
      style={{
        width: size,
        height: size,
        fontSize: Math.round(size / 3),
        backgroundImage: safe ? `url("${safe}")` : undefined,
      }}
      title={name}
      aria-label={name}
    >
      <span aria-hidden>{monogram}</span>
    </span>
  )
}
