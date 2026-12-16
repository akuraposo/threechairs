import { connection } from 'next/server'
import { headers } from 'next/headers'
import { buildDesk, houseDeskIds } from '../lib/desk'
import { DeskScreen } from './ui/desk-screen'
import { ErrorScreen } from './ui/error-screen'

export const revalidate = 0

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
