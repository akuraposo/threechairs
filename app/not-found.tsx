import Link from 'next/link'

export default function NotFound() {
  return (
    <main className="shell">
      <header className="top">
        <div>
          <div className="brand">ThreeChairs</div>
          <div className="sub">cross-asset prop desk</div>
        </div>
        <nav>
          <span className="pill">not found</span>
        </nav>
      </header>
      <div className="notice">
        That desk link is malformed. A desk is three trader ids joined by two dashes — for example{' '}
        <code>/d/1491--213--898</code>.
        <div style={{ marginTop: 14 }}>
          <Link className="btn" href="/">
            Open the house desk
          </Link>
        </div>
      </div>
    </main>
  )
}
