import Link from 'next/link'

export function ErrorScreen({ message }: { message: string }) {
  const missingKey = /key|NO_KEY/i.test(message)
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
        {missingKey
          ? 'No Centaur API key on this deployment. Set CENTAUR_API_KEY and reload — the desk is built entirely from Centaur reads, so it has nothing honest to show without one.'
          : 'Centaur returned an error while building this desk. Try again in a moment; every read is cached for 60 seconds.'}
        <div style={{ marginTop: 10, color: 'var(--ink-dim)', fontSize: 11 }}>{message}</div>
        <div style={{ marginTop: 14 }}>
          <Link className="btn" href="/">
            Back to the house desk
          </Link>
        </div>
      </div>
    </main>
  )
}
