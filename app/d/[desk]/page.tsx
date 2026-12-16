import type { Metadata } from 'next'
import Link from 'next/link'
import { headers } from 'next/headers'
import { buildDesk, type DeskView } from '../../../lib/desk'
import { parseDeskKey } from '../../../lib/metrics'
import { DeskScreen } from '../../ui/desk-screen'
import { ErrorScreen } from '../../ui/error-screen'

export const revalidate = 0

type Params = { desk: string }

async function origin() {
  const list = await headers()
  const host = list.get('x-forwarded-host') ?? list.get('host') ?? 'localhost:3000'
  const proto = list.get('x-forwarded-proto') ?? (host.startsWith('localhost') ? 'http' : 'https')
  return proto + '://' + host
}

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { desk: raw } = await params
  const ids = parseDeskKey(raw)
  if (!ids) return { title: 'ThreeChairs — invalid desk' }
  try {
    const desk = await buildDesk(ids)
    const names = desk.chairs.map((row) => row.seat.name).join(' · ')
    const winRate = desk.composite.winRate['30D']
    const title =
      'ThreeChairs · ' +
      names +
      (typeof winRate === 'number' ? ' · ' + Math.round(winRate) + '% 30D win' : '')
    const image = '/api/og?d=' + ids.join('--')
    return {
      title,
      description:
        'A cross-asset prop desk drafted from live Centaur data. Swap a chair and beat it.',
      openGraph: { title, images: [{ url: image, width: 1200, height: 630 }], type: 'article' },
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

  if (!ids)
    return (
      <main className="shell">
        <div className="notice">
          That desk link is malformed. A desk is three trader IDs joined by two dashes, for example{' '}
          <Link href="/">open the house desk</Link> and swap a chair from there.
        </div>
      </main>
    )

  try {
    const desk = await buildDesk(ids)
    const base = await origin()
    let challenger: DeskView | undefined
    const vsIds = parseDeskKey(vs)
    if (vsIds) {
      try {
        challenger = await buildDesk(vsIds)
      } catch {
        challenger = undefined
      }
    }
    const share = base + '/d/' + desk.ids.join('--') + (challenger ? '?vs=' + challenger.ids.join('--') : '')
    return <DeskScreen desk={desk} challenger={challenger} shareUrl={share} />
  } catch (error) {
    console.error('[desk]', error)
    return <ErrorScreen message={error instanceof Error ? error.message : 'Unknown error'} />
  }
}
