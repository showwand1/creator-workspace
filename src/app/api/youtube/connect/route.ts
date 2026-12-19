import { NextRequest, NextResponse } from 'next/server'
import { YT_SCOPES, googleConfigured, redirectUri, siteOrigin } from '@/lib/google'
import { requireWorkspaceOwner } from '@/lib/team/server'

export const dynamic = 'force-dynamic'

// Step 1: send the person to Google's own sign-in and permission screen.
export async function GET(req: NextRequest) {
  const forbidden = await requireWorkspaceOwner(req)
  if (forbidden) return forbidden
  if (!googleConfigured()) {
    return NextResponse.redirect(`${siteOrigin(req)}/settings?yt=notconfigured`)
  }
  const state = crypto.randomUUID()
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID as string,
    redirect_uri: redirectUri(req),
    response_type: 'code',
    scope: YT_SCOPES.join(' '),
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    state,
  })
  const res = NextResponse.redirect('https://accounts.google.com/o/oauth2/v2/auth?' + params.toString())
  res.cookies.set('yt_state', state, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 600,
    path: '/',
  })
  return res
}
