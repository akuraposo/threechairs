import Link from 'next/link'

// Same shell as the desk screen. The one heading on this page is the message itself, so a screen
// reader (and the browser test) always finds exactly one h1.
export default function NotFound() {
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
            404 · no such desk
          </span>
        </nav>
      </header>
      <div className="notice">
        <h1>That desk link does not exist</h1>A desk is three trader ids joined by two dashes, and
        each id has to be a trader Centaur tracks. For example <code>/d/1491--213--898</code>.
        <div style={{ marginTop: 14 }}>
          <Link className="btn" href="/">
            Open the house desk
          </Link>
        </div>
      </div>
    </main>
  )
}
