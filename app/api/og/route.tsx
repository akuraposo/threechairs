import { ImageResponse } from 'next/og'
import { buildDesk, type DeskView } from '../../../lib/desk'
import { compareDesks, parseDeskKey, describeAction } from '../../../lib/metrics'

export const runtime = 'nodejs'
export const revalidate = 60

const W = 1200
const H = 630

/**
 * The card says who is ahead in one line, sharing the exact same rounded comparison as the page so
 * the two can never disagree.
 */
function verdict(mine: DeskView, baseline: DeskView) {
  const cmp = compareDesks(
    mine.composite.winRate['30D'],
    baseline.composite.winRate['30D'],
    mine.composite.medianReturn['30D'],
    baseline.composite.medianReturn['30D'],
  )
  if (cmp.deltaWin === null || cmp.mineShown === null) return 'HEAD TO HEAD · 30D'
  if (cmp.outcome === 'draw') return 'DEAD HEAT AT ' + cmp.mineShown + '%'
  const pts = Math.abs(cmp.deltaWin)
  return cmp.outcome === 'win'
    ? 'YOUR DESK TAKES IT BY ' + pts + (pts === 1 ? ' PT' : ' PTS')
    : 'BASELINE STILL LEADS BY ' + pts + (pts === 1 ? ' PT' : ' PTS')
}

function pct(value: number | null | undefined, digits = 0, signed = false) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—'
  return (signed && value > 0 ? '+' : '') + value.toFixed(digits) + '%'
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('')
}

function seatColumn(desk: DeskView, accent: string[], index: number) {
  const view = desk.chairs[index]
  if (!view) return null
  const seat = view.seat
  return (
    <div
      key={view.chair.code}
      style={{
        display: 'flex',
        flexDirection: 'column',
        flex: 1,
        border: '1px solid #22262d',
        backgroundColor: '#0e1116',
        padding: '18px 18px 16px',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ display: 'flex', fontSize: 13, letterSpacing: 3, color: accent[index] }}>
          {view.chair.index} {view.chair.short}
        </div>
        <div style={{ display: 'flex', fontSize: 13, color: '#7c8695' }}>{seat.positions} pos</div>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', marginTop: 16 }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: 44,
            height: 44,
            borderRadius: 22,
            backgroundColor: '#1b2028',
            color: '#c8d0db',
            fontSize: 16,
            marginRight: 12,
          }}
        >
          {initials(seat.name)}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', maxWidth: 210 }}>
          <div style={{ display: 'flex', fontSize: 24, color: '#eef1f5' }}>
            {seat.name.length > 20 ? seat.name.slice(0, 19) + '…' : seat.name}
          </div>
          <div style={{ display: 'flex', fontSize: 14, color: '#6d7683', marginTop: 4 }}>
            {seat.handle ? '@' + seat.handle : seat.platform.toLowerCase()}
          </div>
        </div>
      </div>
      <div style={{ display: 'flex', marginTop: 18, alignItems: 'flex-end' }}>
        <div style={{ display: 'flex', fontSize: 40, fontFamily: 'monospace', color: '#eef1f5' }}>
          {pct(seat.winRate['30D'])}
        </div>
        <div
          style={{
            display: 'flex',
            fontSize: 14,
            color: '#6d7683',
            marginLeft: 8,
            marginBottom: 7,
          }}
        >
          30D win
        </div>
      </div>
      <div style={{ display: 'flex', fontSize: 14, color: '#8b95a3', marginTop: 6 }}>
        med {pct(seat.medianReturn['30D'], 1, true)} ·{' '}
        {seat.rankInClass > 0 ? Math.round(seat.specialization * 100) + '% in class' : 'all-asset'}
      </div>
    </div>
  )
}

function DeskCard({ desk, accent }: { desk: DeskView; accent: string[] }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', fontSize: 30, letterSpacing: 6, color: '#eef1f5' }}>
          THREE CHAIRS
        </div>
        <div
          style={{
            display: 'flex',
            fontSize: 15,
            color: desk.mode === 'live' ? '#34d399' : '#8b95a3',
          }}
        >
          {desk.mode === 'live'
            ? '● LIVE · ' + desk.serverTime.slice(11, 16) + ' UTC'
            : '● SAMPLE DATA'}
        </div>
      </div>
      <div style={{ display: 'flex', marginTop: 10, fontSize: 17, color: '#8b95a3' }}>
        {desk.mode === 'live'
          ? 'A cross-asset prop desk drafted from verified Centaur track records'
          : 'Sample data. Set CENTAUR_API_KEY for live reads.'}
      </div>
      <div style={{ display: 'flex', marginTop: 22, gap: 14 }}>
        {accent.map((_, index) => seatColumn(desk, accent, index))}
      </div>
      <div
        style={{
          display: 'flex',
          marginTop: 20,
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <div style={{ display: 'flex', fontSize: 15, color: '#6d7683', letterSpacing: 2 }}>
            DESK COMPOSITE · EQUAL WEIGHT
          </div>
          <div
            style={{
              display: 'flex',
              marginTop: 8,
              fontSize: 26,
              color: '#eef1f5',
              fontFamily: 'monospace',
            }}
          >
            {pct(desk.composite.winRate['1D'])} / {pct(desk.composite.winRate['7D'])} /{' '}
            {pct(desk.composite.winRate['30D'])} win
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end' }}>
          <div style={{ display: 'flex', fontSize: 15, color: '#6d7683', letterSpacing: 2 }}>
            TALK VS ACTION
          </div>
          <div
            style={{
              display: 'flex',
              marginTop: 8,
              fontSize: 26,
              color: '#8b7cff',
              fontFamily: 'monospace',
            }}
          >
            {describeAction(desk.actionRate.desk).value}
          </div>
          <div style={{ display: 'flex', marginTop: 6, fontSize: 12, color: '#6d7683' }}>
            {describeAction(desk.actionRate.desk).detail}
          </div>
        </div>
      </div>
    </div>
  )
}

export async function GET(request: Request) {
  const url = new URL(request.url)
  const ids = parseDeskKey(url.searchParams.get('d') ?? undefined)
  const vsIds = parseDeskKey(url.searchParams.get('vs') ?? undefined)

  try {
    if (!ids) throw new Error('missing desk')
    const desk = await buildDesk(ids)
    const challenger = vsIds ? await buildDesk(vsIds).catch(() => null) : null

    return new ImageResponse(
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          width: '100%',
          height: '100%',
          backgroundColor: '#08090b',
          padding: '40px 44px',
          border: '1px solid #22262d',
        }}
      >
        {challenger ? (
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', fontSize: 22, letterSpacing: 5, color: '#8b7cff' }}>
              HEAD TO HEAD · 30D VERIFIED
            </div>
            <div style={{ display: 'flex', marginTop: 18, gap: 18 }}>
              <div style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
                <div style={{ display: 'flex', fontSize: 16, color: '#6d7683', letterSpacing: 2 }}>
                  BASELINE · BEFORE THE SWAP
                </div>
                <div
                  style={{
                    display: 'flex',
                    fontSize: 44,
                    color: '#eef1f5',
                    fontFamily: 'monospace',
                    marginTop: 8,
                  }}
                >
                  {pct(challenger.composite.winRate['30D'])}
                </div>
                <div style={{ display: 'flex', fontSize: 16, color: '#8b95a3', marginTop: 8 }}>
                  {challenger.chairs
                    .map((row) => row.seat.name)
                    .join(' · ')
                    .slice(0, 70)}
                </div>
              </div>
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  flex: 1,
                  borderLeft: '1px solid #22262d',
                  paddingLeft: 18,
                }}
              >
                <div style={{ display: 'flex', fontSize: 16, color: '#6d7683', letterSpacing: 2 }}>
                  YOUR DESK · AFTER THE SWAP
                </div>
                <div
                  style={{
                    display: 'flex',
                    fontSize: 44,
                    color: '#eef1f5',
                    fontFamily: 'monospace',
                    marginTop: 8,
                  }}
                >
                  {pct(desk.composite.winRate['30D'])}
                </div>
                <div style={{ display: 'flex', fontSize: 16, color: '#8b95a3', marginTop: 8 }}>
                  {desk.chairs
                    .map((row) => row.seat.name)
                    .join(' · ')
                    .slice(0, 70)}
                </div>
              </div>
            </div>
            <div
              style={{
                display: 'flex',
                marginTop: 18,
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <div style={{ display: 'flex', fontSize: 20, color: '#8b7cff', letterSpacing: 2 }}>
                {verdict(desk, challenger)}
              </div>
              <div style={{ display: 'flex', fontSize: 14, color: '#6d7683', letterSpacing: 2 }}>
                YOUR SEATS · 30D WIN · MEDIAN RETURN · CLASS FOCUS
              </div>
            </div>
            <div style={{ display: 'flex', marginTop: 14, gap: 14 }}>
              {['#8b7cff', '#35d0a5', '#f5a524'].map((_, index) =>
                seatColumn(desk, ['#8b7cff', '#35d0a5', '#f5a524'], index),
              )}
            </div>
          </div>
        ) : (
          <DeskCard desk={desk} accent={['#8b7cff', '#35d0a5', '#f5a524']} />
        )}
        <div
          style={{
            display: 'flex',
            marginTop: 'auto',
            justifyContent: 'space-between',
            alignItems: 'center',
            fontSize: 14,
            color: '#5d6673',
          }}
        >
          <div style={{ display: 'flex' }}>
            Verified via Centaur API v2 · swap a chair and beat it
          </div>
          <div style={{ display: 'flex' }}>threechairs · @centaur_io</div>
        </div>
      </div>,
      {
        width: W,
        height: H,
        headers: {
          // The page and this card render the same desk object (5-minute in-process cache), so the
          // 60s here only decides how often the PNG is re-encoded, never what it says.
          'cache-control': 'public, max-age=60, s-maxage=60, stale-while-revalidate=86400',
        },
      },
    )
  } catch {
    return new ImageResponse(
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          width: '100%',
          height: '100%',
          backgroundColor: '#08090b',
          color: '#eef1f5',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: 40,
        }}
      >
        <div style={{ display: 'flex', letterSpacing: 8 }}>THREE CHAIRS</div>
        <div style={{ display: 'flex', fontSize: 20, color: '#6d7683', marginTop: 14 }}>
          Desk data unavailable. Open the live page.
        </div>
      </div>,
      { width: W, height: H, headers: { 'cache-control': 'public, max-age=60' } },
    )
  }
}
