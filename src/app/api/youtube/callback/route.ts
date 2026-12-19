import { NextRequest, NextResponse } from 'next/server'
import { googleConfigured, redirectUri, siteOrigin } from '@/lib/google'
import { requireWorkspaceOwner } from '@/lib/team/server'

export const dynamic = 'force-dynamic'

// Step 2: Google sends the person back here with a one-time code.
export async function GET(req: NextRequest) {
  const forbidden = await requireWorkspaceOwner(req)
  if (forbidden) return forbidden
  const origin = siteOrigin(req)
  const back = (q: string) => {
    const r = NextResponse.redirect(`${origin}/settings?yt=${q}`)
    r.cookies.delete('yt_state')
    return r
  }
  const url = new URL(req.url)
  const code = url.searchParams.get('code')
  const state = url.searchParams.get('state')
  if (url.searchParams.get('error')) return back('denied')
  if (!googleConfigured()) return back('notconfigured')
  if (!code || !state || state !== req.cookies.get('yt_state')?.value) return back('error')

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: process.env.GOOGLE_CLIENT_ID as string,
      client_secret: process.env.GOOGLE_CLIENT_SECRET as string,
      redirect_uri: redirectUri(req),
      grant_type: 'authorization_code',
    }),
    cache: 'no-store',
  })
  const json = (await res.json().catch(() => ({}))) as { refresh_token?: string }
  if (!res.ok || !json.refresh_token) return back('error')

  const out = back('connected')
  // The refresh token stays in a private cookie (JavaScript on the page cannot read it).
  out.cookies.set('yt_refresh', json.refresh_token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 60 * 60 * 24 * 365,
    path: '/',
  })
  return out
}
