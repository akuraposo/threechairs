import { connection } from 'next/server'
import { buildDesk, houseDeskIds, type DeskView } from '../lib/desk'
import { siteOrigin } from '../lib/site'
import { DeskScreen } from './ui/desk-screen'
import { ErrorScreen } from './ui/error-screen'

export const revalidate = 0

type Meta = { title: string; description: string; image?: string }

export async function generateMetadata(): Promise<import('next').Metadata> {
  const base = await siteOrigin()
  let card: Meta = {
    title: 'ThreeChairs: draft a 3-chair cross-asset prop desk',
    description:
      'ThreeChairs drafts one verified specialist per chair from live Centaur track records, then lets you swap a seat and challenge the result.',
  }
  try {
    const ids = await houseDeskIds()
    if (ids.every((id) => id > 0)) card = { ...card, image: base + '/api/og?d=' + ids.join('--') }
  } catch {
    /* keep the text-only card if the desk cannot be drafted */
  }
  const images = card.image ? [{ url: card.image, width: 1200, height: 630, alt: card.title }] : []
  return {
    title: card.title,
    description: card.description,
    alternates: { canonical: base + '/' },
    openGraph: {
      title: card.title,
      description: card.description,
      type: 'website',
      url: base + '/',
      images,
    },
    twitter: {
      card: 'summary_large_image',
      title: card.title,
      description: card.description,
      images: images.map((row) => row.url),
    },
  }
}

async function shareOrigin() {
  return siteOrigin()
}

export default async function Page() {
  await connection()

  // Read first, render after: no JSX is built inside the try block, so a failed read cannot leave
  // half a tree behind and the error screen stays a plain return.
  let desk: DeskView | null = null
  let shareUrl = ''
  let failure: string | null = null
  try {
    const ids = await houseDeskIds()
    desk = await buildDesk(ids)
    shareUrl = (await shareOrigin()) + '/d/' + desk.ids.join('--')
  } catch (error) {
    console.error('[desk]', error)
    failure = error instanceof Error ? error.message : 'Unknown error'
  }

  if (!desk) return <ErrorScreen message={failure ?? 'Unknown error'} />
  return <DeskScreen desk={desk} shareUrl={shareUrl} />
}
