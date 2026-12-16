import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { buildDesk, DeskError, type DeskView } from '../../../lib/desk'
import { parseDeskKey } from '../../../lib/metrics'
import { siteOrigin } from '../../../lib/site'
import { DeskScreen } from '../../ui/desk-screen'
import { ErrorScreen } from '../../ui/error-screen'

export const revalidate = 0

type Params = { desk: string }
type Search = { vs?: string }

async function origin() {
  return siteOrigin()
}

/** Build the other side of a head-to-head, if the query names a real desk. */
async function loadChallenger(vs: string | undefined): Promise<DeskView | undefined> {
  const ids = parseDeskKey(vs)
  if (!ids) return undefined
  try {
    return await buildDesk(ids)
  } catch {
    return undefined
  }
}

function matchupTitle(desk: DeskView, challenger: DeskView | undefined): string {
  const names = desk.chairs.map((row) => row.seat.name).join(' · ')
  const win = desk.composite.winRate['30D']
  if (!challenger)
    return (
      'ThreeChairs · ' +
      names +
      (typeof win === 'number' ? ' · ' + Math.round(win) + '% 30D win' : '')
    )
  const baseline = challenger.chairs.map((row) => row.seat.name).join(' · ')
  const theirs = challenger.composite.winRate['30D']
  if (typeof win !== 'number' || typeof theirs !== 'number') return 'ThreeChairs · ' + names
  const delta = win - theirs
  if (Math.abs(delta) < 0.05) return 'ThreeChairs · ' + names + ' level with ' + baseline
  return delta > 0
    ? 'ThreeChairs · ' + names + ' beats ' + baseline + ' by ' + delta.toFixed(1) + ' pts'
    : 'ThreeChairs · ' + baseline + ' leads ' + names + ' by ' + Math.abs(delta).toFixed(1) + ' pts'
}

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<Params>
  searchParams: Promise<Search>
}): Promise<Metadata> {
  const [{ desk: raw }, { vs }] = await Promise.all([params, searchParams])
  const ids = parseDeskKey(raw)
  if (!ids) return { title: 'ThreeChairs: invalid desk' }
  try {
    const [desk, base] = await Promise.all([buildDesk(ids), origin()])
    // The `?vs=` side belongs in the share card: without it X unfurled every head-to-head as if it
    // were a single desk, which is the exact moment the challenge is supposed to travel.
    const challenger = await loadChallenger(vs)
    const title = matchupTitle(desk, challenger)
    const permalink = base + '/d/' + ids.join('--')
    const image =
      base + '/api/og?d=' + ids.join('--') + (challenger ? '&vs=' + challenger.path : '')
    return {
      title,
      description: challenger
        ? 'Head to head: two three-chair desks, the same 30D window and the same Centaur server clock. Swap a chair and take the other side.'
        : 'A cross-asset prop desk drafted from live Centaur data. Swap a chair and beat it.',
      // Every variant points at the plain permalink so a head-to-head does not compete with the desk
      // it came from as a separate page — the OG tags still show the matchup.
      alternates: { canonical: permalink },
      openGraph: {
        title,
        images: [{ url: image, width: 1200, height: 630 }],
        type: 'article',
        url: permalink + (challenger ? '?vs=' + challenger.path : ''),
      },
      twitter: { card: 'summary_large_image', title, images: [image], site: '@centaur_io' },
    }
  } catch {
    return { title: 'ThreeChairs' }
  }
}

export default async function DeskPage({
  params,
  searchParams,
}: {
  params: Promise<Params>
  searchParams: Promise<{ vs?: string }>
}) {
  const { desk: raw } = await params
  const { vs } = await searchParams
  const ids = parseDeskKey(raw)
  if (!ids) notFound()

  // Every read happens before any element is constructed, so the happy path returns one screen.
  let desk: DeskView | null = null
  let challenger: DeskView | undefined
  let base = ''
  let failure: string | null = null
  try {
    desk = await buildDesk(ids)
    base = await origin()
    challenger = await loadChallenger(vs)
  } catch (error) {
    console.error('[desk]', error)
    if (error instanceof DeskError && (error.status === 404 || error.status === 400)) notFound()
    failure = error instanceof Error ? error.message : 'Unknown error'
  }

  if (!desk) return <ErrorScreen message={failure ?? 'Unknown error'} />

  const share =
    base + '/d/' + desk.ids.join('--') + (challenger ? '?vs=' + challenger.ids.join('--') : '')
  return <DeskScreen desk={desk} challenger={challenger} shareUrl={share} />
}
