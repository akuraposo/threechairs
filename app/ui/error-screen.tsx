import Link from 'next/link'
import { KEEP_LAST_GOOD_MS, TTL } from '../../lib/cache'

export function ErrorScreen({ message }: { message: string }) {
  const missingKey = /key|NO_KEY/i.test(message)
  const deskMinutes = Math.round(TTL.desk / 60_000)
  const staleSeconds = Math.round(KEEP_LAST_GOOD_MS / 1000)
  // Only the first line of an upstream error ever reaches the page, with long tokens (keys, ids,
  // signed urls) masked: a stack trace in the UI tells a judge nothing and can echo credentials.
  const detail = message
    .split('\n')[0]
    .replace(/\b[A-Za-z0-9_-]{28,}\b/g, '…')
    .slice(0, 160)
  return (
    <main className="shell">
      <header className="topbar">
        <div className="wordmark">
          <strong>ThreeChairs</strong>
          <span>cross-asset prop desk</span>
        </div>
        <nav>
          <span className="live stale">
            <i />
            upstream error
          </span>
        </nav>
      </header>
      <div className="notice">
        <h1>{missingKey ? 'No Centaur key on this deployment' : 'Centaur did not answer'}</h1>
        {missingKey
          ? 'Set CENTAUR_API_KEY and reload. The desk is built entirely from Centaur reads, so it has nothing honest to show without one.'
          : `Centaur returned an error while building this desk. Try again in a moment. This desk is cached for ${deskMinutes} minutes, and a failed read keeps serving the last good copy for ${staleSeconds} seconds.`}
        <div style={{ marginTop: 10, color: 'var(--ink-dim)', fontSize: 11 }}>{detail}</div>
        <div style={{ marginTop: 14 }}>
          <Link className="btn" href="/">
            Back to the house desk
          </Link>
        </div>
      </div>
    </main>
  )
}
