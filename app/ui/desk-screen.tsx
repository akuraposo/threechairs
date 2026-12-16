import Link from 'next/link'
import type { Candidate, ChairView, DeskView } from '../../lib/desk'
import { clampText, compact, formatPct, formatPrice, relativeAge } from '../../lib/metrics'
import { CopyButton } from './copy-button'

function pctClass(value: number | null | undefined) {
  if (typeof value !== 'number') return ''
  return value > 0 ? 'pos' : value < 0 ? 'neg' : ''
}

function Avatar({ url, name, size = 40 }: { url: string | null; name: string; size?: number }) {
  const style = { width: size, height: size, fontSize: Math.round(size / 3) }
  if (!url)
    return (
      <div className="avatar" style={style} aria-hidden>
        {name
          .split(/\s+/)
          .slice(0, 2)
          .map((part) => part[0]?.toUpperCase() ?? '')
          .join('')}
      </div>
    )
  // eslint-disable-next-line @next/next/no-img-element
  return <img className="avatar" style={style} src={url} alt="" loading="lazy" />
}

function swapHref(ids: number[], chairIndex: number, nextTraderId: number, current: string) {
  const next = [...ids]
  next[chairIndex] = nextTraderId
  return `/d/${next.join('--')}${current}`
}

function SeatCard({
  view,
  ids,
  search,
}: {
  view: ChairView
  ids: number[]
  search: string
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
          <div className="name">{seat.name}</div>
          <div className="handle">
            {seat.handle ? '@' + seat.handle : seat.platform === 'TELEGRAM' ? 'telegram' : 'x'}
            {seat.audienceCount ? ' · ' + compact(seat.audienceCount) + ' reach' : ''}
          </div>
        </div>
      </div>

      <div className="seat-metrics">
        <div>
          <div className="v">{formatPct(seat.winRate['30D'], 0)}</div>
          <div className="k">30D win</div>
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
                  href={swapHref(ids, chairIndex, candidate.traderId, search)}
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
                    {formatPct(candidate.winRate['30D'], 0)} · {Math.round(candidate.specialization * 100)}%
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
      <h2>Desk composite · equal weight</h2>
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
        <span>
          action rate{' '}
          {desk.actionRate.desk.rate === null ? '—' : Math.round(desk.actionRate.desk.rate) + '%'}
        </span>
      </div>
      <div className="score-foot" style={{ marginTop: 8 }}>
        <span>
          {desk.actionRate.desk.positions} positions · {desk.actionRate.desk.unbacked} unbacked views
          (30D)
        </span>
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
            These three have nothing open right now. That is a signal too: no exposure, no story.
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
            No directional views from these seats in the last 7 days. Conviction without words: only
            positions, which you can see in the live book.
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
                {row.handle ? ' @' + row.handle : ''} · {relativeAge(row.writtenAt, desk.serverTime)}{' '}
                ago · {row.platform}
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
  const seatNames = desk.chairs.map((row) => '#' + row.chair.index + ' ' + row.seat.name).join('  ·  ')
  const challengerNames = challenger
    ? challenger.chairs.map((row) => row.seat.name).join(' vs ')
    : ''
  const deltaWin =
    challenger && desk.composite.winRate['30D'] !== null && challenger.composite.winRate['30D'] !== null
      ? (challenger.composite.winRate['30D'] as number) - (desk.composite.winRate['30D'] as number)
      : null
  const deltaMedian =
    challenger &&
    desk.composite.medianReturn['30D'] !== null &&
    challenger.composite.medianReturn['30D'] !== null
      ? (challenger.composite.medianReturn['30D'] as number) -
        (desk.composite.medianReturn['30D'] as number)
      : null

  const postText = challenger
    ? `My 3-chair desk beat ${challengerNames} on verified 30D Centaur data.${deltaWin !== null ? ' Win rate ' + (deltaWin > 0 ? '+' : '') + deltaWin.toFixed(1) + 'pts.' : ''} Swap a chair to beat it: ${shareUrl} @centaur_io`
    : `My All-Weather desk: ${seatNames}. Verified 30D record on live Centaur data — swap a chair and beat it: ${shareUrl} @centaur_io`

  return (
    <main className="shell">
      <header className="topbar">
        <div className="wordmark">
          <strong>ThreeChairs</strong>
          <span>cross-asset prop desk</span>
        </div>
        <nav>
          <a href="https://docs.centaur.io/guides/rest/signal-intelligence" target="_blank" rel="noreferrer">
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
          <div className={'side ' + ((deltaWin ?? 0) < 0 ? 'win' : '')}>
            <h3>Challenger</h3>
            <div className="names">{challengerNames}</div>
            <div className="big">{formatPct(challenger.composite.winRate['30D'], 0)}</div>
          </div>
          <div className="delta">
            <div>
              <div className="num" style={{ color: (deltaWin ?? 0) >= 0 ? 'var(--crypto)' : 'var(--up)' }}>
                {deltaWin === null ? '—' : (deltaWin > 0 ? '+' : '') + deltaWin.toFixed(1) + ' pts'}
              </div>
              <div className="lbl">30D win-rate edge</div>
              <div className="lbl" style={{ marginTop: 10 }}>
                med ret {deltaMedian === null ? '—' : (deltaMedian > 0 ? '+' : '') + deltaMedian.toFixed(2) + '%'}
              </div>
            </div>
          </div>
          <div className={'side ' + ((deltaWin ?? 0) > 0 ? 'win' : '')}>
            <h3>Defender · this desk</h3>
            <div className="names">{seatNames}</div>
            <div className="big">{formatPct(desk.composite.winRate['30D'], 0)}</div>
          </div>
        </section>
      )}

      <section className="hero">
        <div>
          <div className="kicker">
            {challenger ? 'Head to head · same window, same server clock' : 'Draft · verify · challenge'}
          </div>
          <h1>
            Three seats. Three asset classes. <em>Zero</em> vibes.
          </h1>
          <p>
            Everyone follows fifty loud accounts. Almost none of them post their positions. ThreeChairs
            drafts one verified specialist per chair — crypto, equities &amp; indices, commodities &amp;
            FX — straight from Centaur&apos;s tracked record, so the desk you argue about is made of
            trades, not timelines.
          </p>
        </div>
        <Scorecard desk={desk} />
      </section>

      <section className="chairs" aria-label="Desk chairs">
        {desk.chairs.map((view) => (
          <SeatCard key={view.chair.code} view={view} ids={desk.ids} search="" />
        ))}
      </section>

      <div className="panels">
        <Book desk={desk} />
        <Radar desk={desk} />
      </div>

      <section className="challenge">
        <div className="pitch">
          <b>Swap one chair. Beat this desk.</b>
          <p>
            Everything on this page is a permalink. Change any seat and the URL becomes a head-to-head
            — same 30-day window, same Centaur server clock, verified numbers on both sides.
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
          <a className="btn primary" href={'/api/og?d=' + desk.ids.join('--')} target="_blank" rel="noreferrer">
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

      <footer className="foot">
        <span>
          Data · Centaur API v2 ({desk.mode === 'live' ? 'live reads' : 'sample'}) · server clock{' '}
          {desk.serverTime.slice(11, 19)} UTC
        </span>
        <span>
          Action rate = positions / (positions + views with no entry inside 72h) ·{' '}
          <a href="https://github.com/centaur-io/centaur-api-examples" target="_blank" rel="noreferrer">
            contract notes
          </a>
        </span>
      </footer>
    </main>
  )
}
