import type { Metadata } from 'next'
import './globals.css'

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000'),
  applicationName: 'ThreeChairs',
  authors: [{ name: 'ThreeChairs' }],
  title: 'ThreeChairs: draft a 3-chair cross-asset prop desk',
  description:
    'Draft three verified specialists, one each for crypto, equities and commodities/FX, from live Centaur data. Separate what a trader says from what they hold, then challenge any desk on X.',
  openGraph: {
    title: 'ThreeChairs',
    description: 'Draft a 3-chair cross-asset prop desk from live Centaur trader data.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    site: '@centaur_io',
  },
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  )
}
