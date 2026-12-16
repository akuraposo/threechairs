import Link from 'next/link'
import type { Candidate, ChairView, DeskView } from '../../lib/desk'
import {
  clampText,
  compact,
  compareDesks,
  describeAction,
  formatPct,
  formatPrice,
  relativeAge,
} from '../../lib/metrics'
import { Avatar } from './avatar'
import { CopyButton } from './copy-button'

function pctClass(value: number | null | undefined) {
  if (typeof value !== 'number') return ''
  return value > 0 ? 'pos' : value < 0 ? 'neg' : ''
}

/**
 * A swap is the viral unit: picking a different trader for one chair must produce a URL that still
 * carries the desk it is trying to beat (`?vs=`), otherwise the head-to-head card and the X unfurl
 * never exist. Swapping back to the baseline collapses to the plain permalink.
 */
function swapHref(ids: number[], chairIndex: number, nextTraderId: number, vsPath: string | null) {
  const next = [...ids]
  next[chairIndex] = nextTraderId
  const key = next.join('--')
  return vsPath && vsPath !== key ? `/d/${key}?vs=${vsPath}` : `/d/${key}`
}

function SeatCard({
  view,
  ids,
  vsPath,
}: {
  view: ChairView
  ids: number[]
  vsPath: string | null
}) {
  const { chair, seat, candidates } = view
  const chairIndex = ids.indexOf(seat.traderId)
  return (
    <article className={'seat ' + chair.code}>
      <div className="seat-head">
        <div className="chair">
          <b>{chair.index}</b>
          {chair.short}
        </div>
        <div className="chair" style={{ color: 'var(--ink-faint)' }}>
          n={seat.positions}
        </div>
      </div>

      <div className="seat-trader">
        <Avatar url={seat.avatarUrl} name={seat.name} />
        <div style={{ minWidth: 0 }}>
          <h3 className="name">{seat.name}</h3>
          <div className="handle">
            {seat.handle ? '@' + seat.handle : seat.platform === 'TELEGRAM' ? 'telegram' : 'x'}
            {seat.audienceCount ? ' · ' + compact(seat.audienceCount) + ' reach' : ''}
          </div>
          {!seat.rated && (
            <div className="handle" style={{ color: 'var(--ink-faint)' }}>
              unrated · Centaur has no scored record for this id
            </div>
          )}
        </div>
      </div>

      <div className="seat-metrics">
        <div>
          <div className="v">{formatPct(seat.winRate['30D'], 0)}</div>
          <div className="k">{seat.scoped ? '30D win · class' : '30D win · all'}</div>
        </div>
        <div>
          <div className="v">{formatPct(seat.medianReturn['30D'], 1, true)}</div>
          <div className="k">med ret</div>
        </div>
        <div>
          <div className="v">
            {seat.rankInClass > 0 ? Math.round(seat.specialization * 100) + '%' : '—'}
          </div>
          <div className="k">in class</div>
        </div>
      </div>

      <div className="specialty">
        {seat.sampleAssets.slice(0, 3).map((asset) => (
          <span className="chip" key={asset.symbol}>
            {asset.symbol} {Math.round(asset.share)}%
          </span>
        ))}
        {seat.coverage !== null && (
          <span className="chip" title="Centaur scored this share of the sampled positions">
            {Math.round(seat.coverage * 100)}% scored
          </span>
        )}
      </div>

      {chairIndex >= 0 && (
        <div className="seat-foot">
          <details className="swap">
            <summary>
              Swap chair <span>{candidates.length - 1} on the board</span>
            </summary>
            <div className="drawer">
              {candidates.map((candidate: Candidate) => (
                <Link
                  key={candidate.traderId}
                  href={swapHref(ids, chairIndex, candidate.traderId, vsPath)}
                  // Every drawer link used to prefetch a full desk build: opening one drawer fired
                  // a dozen upstream reads against a 1,000/hour key.
                  prefetch={false}
                  className={candidate.traderId === seat.traderId ? 'current' : ''}
                >
                  <span>
                    {candidate.name}
                    {'  '}
                    <span style={{ color: 'var(--ink-faint)' }}>
                      {candidate.handle ? '@' + candidate.handle : ''}
                    </span>
                  </span>
                  <span className="meta">
                    {formatPct(candidate.winRate['30D'], 0)} ·{' '}
                    {Math.round(candidate.specialization * 100)}%
                    {candidate.traderId === seat.traderId ? ' · seat' : ''}
                  </span>
                </Link>
              ))}
            </div>
          </details>
        </div>
      )}
    </article>
  )
}

function Scorecard({ desk }: { desk: DeskView }) {
  return (
    <aside className="scorecard" aria-label="Desk composite scorecard">
      <h2>
        Desk composite · equal weight
        {desk.chairs.some((row) => !row.seat.rated) && (
          <span style={{ color: 'var(--ink-faint)', fontWeight: 400 }}>
            {' '}
            · {desk.chairs.filter((row) => row.seat.rated).length}/3 rated
          </span>
        )}
      </h2>
      <div className="score-grid">
        {(['1D', '7D', '30D'] as const).map((window) => (
          <div className="score-cell" key={window}>
            <div className="win">{formatPct(desk.composite.winRate[window], 0)}</div>
            <div className="lbl">{window} win rate</div>
          </div>
        ))}
      </div>
      <div className="score-foot">
        <span>med 30D {formatPct(desk.composite.medianReturn['30D'], 1, true)}</span>
        <span>n={desk.composite.positions}</span>
        <span>talk vs action {describeAction(desk.actionRate.desk).value}</span>
      </div>
      <div className="score-foot" style={{ marginTop: 8 }}>
        <span>{describeAction(desk.actionRate.desk).detail}</span>
      </div>
    </aside>
  )
}

function Book({ desk }: { desk: DeskView }) {
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Live book · in position now</h2>
        <span className="count">{desk.book.length}</span>
      </div>
      <div className="rows">
        {desk.book.length === 0 && (
          <div className="empty">
            None of these three has anything open right now. What they have been saying is in the
            radar below.
          </div>
        )}
        {desk.book.map((row) => (
          <div className="row book" key={row.position.id}>
            <span className={'dir ' + row.position.direction}>{row.position.direction}</span>
            <div style={{ minWidth: 0 }}>
              <div className="sym">
                {row.symbol}
                {row.position.openPriceStatus === 'provisional' && (
                  <span className="tag watch">provisional price</span>
                )}
              </div>
              <div className="sub">
                {row.traderName} · {formatPrice(row.position.openPrice, row.position.quoteSymbol)} ·{' '}
                {relativeAge(row.position.openAt, desk.serverTime)} ago
              </div>
            </div>
            <span className={'ret ' + pctClass(row.position.currentReturnPercentage)}>
              {formatPct(row.position.currentReturnPercentage, 2, true)}
            </span>
          </div>
        ))}
      </div>
    </section>
  )
}

function Radar({ desk }: { desk: DeskView }) {
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Pre-trade radar · views, not entries</h2>
        <span className="count">{desk.radar.length}</span>
      </div>
      <div className="rows">
        {desk.radar.length === 0 && (
          <div className="empty">
            No directional views from these seats in the last 7 days. What they hold is in the live
            book.
          </div>
        )}
        {desk.radar.map((row) => (
          <div className="row radar" key={row.id}>
            <span className={'dir ' + row.direction}>{row.direction}</span>
            <div style={{ minWidth: 0 }}>
              <div className="sym">
                {row.symbol}
                {row.inPosition ? (
                  <span className="tag armed">armed · in position</span>
                ) : (
                  <span className="tag watch">view only</span>
                )}
              </div>
              <div className="sub">
                {row.traderName}
                {row.handle ? ' @' + row.handle : ''} ·{' '}
                {relativeAge(row.writtenAt, desk.serverTime)} ago · {row.platform}
              </div>
              {row.text && <div className="text">{clampText(row.text, 200)}</div>}
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}

export function DeskScreen({
  desk,
  challenger,
  shareUrl,
}: {
  desk: DeskView
  challenger?: DeskView
  shareUrl: string
}) {
  const seatNames = desk.chairs
    .map((row) => '#' + row.chair.index + ' ' + row.seat.name)
    .join('  ·  ')
  const baselineNames = challenger ? challenger.chairs.map((row) => row.seat.name).join(' · ') : ''
  const comparison = challenger
    ? compareDesks(
        desk.composite.winRate['30D'],
        challenger.composite.winRate['30D'],
        desk.composite.medianReturn['30D'],
        challenger.composite.medianReturn['30D'],
      )
    : null
  const deltaWin = comparison?.deltaWin ?? null
  const deltaMedian = comparison?.deltaMedian ?? null
  const deskWins = comparison?.outcome === 'win'
  const draw = comparison?.outcome === 'draw'
  // Keep comparing against the original baseline when the reader swaps a second chair.
  const vsPath = challenger ? challenger.path : desk.path
  const ogHref = '/api/og?d=' + desk.path + (challenger ? '&vs=' + challenger.path : '')

  const postText = !challenger
    ? `My All-Weather desk: ${seatNames}. 30D record verified on live Centaur data. Swap a chair and beat it: ${shareUrl} @centaur_io`
    : draw
      ? `I swapped one chair and my desk is dead level with ${baselineNames} on verified 30D Centaur data. Break the tie: ${shareUrl} @centaur_io`
      : deskWins
        ? `I swapped one chair: my desk now beats ${baselineNames} by ${Math.abs(deltaWin ?? 0)} pts of 30D win rate on verified Centaur data. Beat it: ${shareUrl} @centaur_io`
        : `I swapped a chair against ${baselineNames} and still trail by ${Math.abs(deltaWin ?? 0)} pts on verified 30D Centaur data. Take the other side: ${shareUrl} @centaur_io`

  return (
    <main className="shell">
      <header className="topbar">
        <div className="wordmark">
          <strong>ThreeChairs</strong>
          <span>cross-asset prop desk</span>
        </div>
        <nav>
          <a
            href="https://docs.centaur.io/guides/rest/signal-intelligence"
            target="_blank"
            rel="noreferrer"
          >
            Centaur API
          </a>
          <a href="https://centaur.io" target="_blank" rel="noreferrer">
            centaur.io
          </a>
          <span className={'live' + (desk.mode === 'live' ? '' : ' stale')}>
            <i />
            {desk.mode === 'live'
              ? 'live · ' + new Date(desk.serverTime).toISOString().slice(11, 16) + ' UTC'
              : 'sample data'}
          </span>
        </nav>
      </header>

      {challenger && (
        <section className="matchup" aria-label="Head to head">
          <div className={'side ' + (!draw && !deskWins ? 'win' : '')}>
            <h3>Baseline · before the swap</h3>
            <div className="names">{baselineNames}</div>
            <div className="big">{formatPct(challenger.composite.winRate['30D'], 0)}</div>
          </div>
          <div className="delta">
            <div>
              <div
                className="num"
                style={{ color: deskWins ? 'var(--up)' : draw ? 'var(--ink-dim)' : 'var(--down)' }}
              >
                {deltaWin === null
                  ? '—'
                  : (deltaWin > 0 ? '+' : '') +
                    deltaWin +
                    (Math.abs(deltaWin) === 1 ? ' pt' : ' pts')}
              </div>
              <div className="lbl">
                {draw ? 'dead level on 30D win rate' : deskWins ? 'your desk leads' : 'you trail'}
              </div>
              <div className="lbl" style={{ marginTop: 10 }}>
                med ret{' '}
                {deltaMedian === null
                  ? '—'
                  : (deltaMedian > 0 ? '+' : '') + deltaMedian.toFixed(2) + '%'}
              </div>
            </div>
          </div>
          <div className={'side ' + (!draw && deskWins ? 'win' : '')}>
            <h3>Your desk · after the swap</h3>
            <div className="names">{seatNames}</div>
            <div className="big">{formatPct(desk.composite.winRate['30D'], 0)}</div>
          </div>
        </section>
      )}

      <section className="hero">
        <div>
          <div className="kicker">
            {challenger
              ? 'Head to head · same window, same server clock'
              : 'Draft · verify · challenge'}
          </div>
          <h1>
            Three seats, three asset classes, and a <em>tracked</em> record behind each.
          </h1>
          <p>
            Everyone follows fifty loud accounts. Almost none of them post their positions.
            ThreeChairs drafts one verified specialist per chair (crypto, equities &amp; indices,
            commodities &amp; FX) straight from Centaur&apos;s tracked record, so the desk you argue
            about is built out of trades Centaur logged.
          </p>
        </div>
        <Scorecard desk={desk} />
      </section>

      <section className="chairs" aria-label="Desk chairs">
        {desk.chairs.map((view) => (
          <SeatCard key={view.chair.code} view={view} ids={desk.ids} vsPath={vsPath} />
        ))}
      </section>

      <div className="panels">
        <Book desk={desk} />
        <Radar desk={desk} />
      </div>

      <section className="challenge">
        <div className="pitch">
          <b>Swap one chair and beat this desk.</b>
          <p>
            Everything on this page is a permalink. Change any seat and the URL becomes a
            head-to-head, measured over the same 30-day window and the same Centaur server clock,
            with verified numbers on both sides.
          </p>
        </div>
        <div className="actions">
          <CopyButton value={shareUrl} label="Copy this desk link" />
          <a
            className="btn"
            href={'https://x.com/intent/tweet?text=' + encodeURIComponent(postText)}
            target="_blank"
            rel="noreferrer"
          >
            Post this desk on X
          </a>
          <a className="btn primary" href={ogHref} target="_blank" rel="noreferrer">
            Open 1200×630 card
          </a>
        </div>
      </section>

      {desk.mode === 'sample' && (
        <p className="notice">
          SAMPLE MODE · no Centaur API key configured, so every number on this page is fictional
          placeholder data. Set CENTAUR_API_KEY to load live trader records.
        </p>
      )}

      {desk.viewsDegraded && (
        <p className="notice">
          VIEW WINDOW DEGRADED · this key has no beta <code>views.read</code> scope, so the 30D view
          window is rebuilt from the standard feed. Entry backing is still measured per post.
        </p>
      )}

      <footer className="foot">
        <span>
          Data · Centaur API v2 ({desk.mode === 'live' ? 'live reads' : 'sample'}) · server clock{' '}
          {desk.serverTime.slice(11, 19)} UTC
        </span>
        <span>
          Seat metrics are measured inside the chair&apos;s asset classes · talk vs action = entries
          / (entries + posts no entry followed within 72h) ·{' '}
          <a
            href="https://github.com/centaur-io/centaur-api-examples"
            target="_blank"
            rel="noreferrer"
          >
            contract notes
          </a>
        </span>
      </footer>
    </main>
  )
}
