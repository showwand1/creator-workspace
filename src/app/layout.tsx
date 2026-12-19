import type { Metadata } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title: 'Veode',
  description: 'Stats, calendar and scheduling for your YouTube, Instagram, TikTok and X accounts.',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-hud="off">
      <body>{children}</body>
    </html>
  )
}
