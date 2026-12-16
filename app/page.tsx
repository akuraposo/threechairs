import { connection } from 'next/server'
import { headers } from 'next/headers'
import { buildDesk, houseDeskIds } from '../lib/desk'
import { DeskScreen } from './ui/desk-screen'
import { ErrorScreen } from './ui/error-screen'

export const revalidate = 0

type Meta = { title: string; description: string; image?: string }

export async function generateMetadata(): Promise<import('next').Metadata> {
  const base = await shareOrigin()
  let card: Meta = {
    title: 'ThreeChairs — draft a 3-chair cross-asset prop desk',
    description:
      'Draft three verified specialists — crypto, equities, commodities & FX — from live Centaur data.',
  }
  try {
    const ids = await houseDeskIds()
    if (ids.every((id) => id > 0))
      card = { ...card, image: base + '/api/og?d=' + ids.join('--') }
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
    twitter: { card: 'summary_large_image', title: card.title, description: card.description, images: images.map((row) => row.url) },
  }
}

async function shareOrigin() {
  const list = await headers()
  const host = list.get('x-forwarded-host') ?? list.get('host') ?? 'localhost:3000'
  const proto = list.get('x-forwarded-proto') ?? (host.startsWith('localhost') ? 'http' : 'https')
  return proto + '://' + host
}

export default async function Page() {
  await connection()
  try {
    const ids = await houseDeskIds()
    const desk = await buildDesk(ids)
    const origin = await shareOrigin()
    return <DeskScreen desk={desk} shareUrl={origin + '/d/' + desk.ids.join('--')} />
  } catch (error) {
    console.error('[desk]', error)
    return <ErrorScreen message={error instanceof Error ? error.message : 'Unknown error'} />
  }
}
