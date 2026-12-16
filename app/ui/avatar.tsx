'use client'

import { useState } from 'react'

/**
 * Trader avatar. Centaur serves avatars from X, Telegram and S3; any of them can 403 or
 * vanish, and a <img> that fails to decode paints as an empty circle.
 *
 * The monogram is painted underneath and the real image is layered on top: when the image loads the
 * face covers the initials, and if it 403s the <img> is dropped so the initials are what is left.
 * The previous version drew the monogram as a child on top of a CSS background, so every seat showed
 * two letters over its own face.
 */
export function Avatar({
  url,
  name,
  size = 40,
}: {
  url: string | null
  name: string
  size?: number
}) {
  const monogram = name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('')

  // Only http(s) urls, with characters that could break out of the CSS url() stripped.
  const safe = url && /^https?:\/\//i.test(url) ? url.replace(/["'()\\\s]/g, '') : null
  const [failed, setFailed] = useState(false)
  const showImage = Boolean(safe) && !failed

  return (
    <span
      className="avatar-wrap"
      style={{ width: size, height: size, fontSize: Math.round(size / 3) }}
      title={name}
    >
      <span aria-hidden className="avatar-mono">
        {monogram}
      </span>
      {showImage && (
        <img
          className="avatar-img"
          src={safe as string}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
        />
      )}
      <span className="sr-only">{name}</span>
    </span>
  )
}
