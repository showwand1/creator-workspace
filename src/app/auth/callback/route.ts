import { createServerClient, type CookieOptions } from '@supabase/ssr'
import { NextRequest, NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  const code = request.nextUrl.searchParams.get('code')
  const tokenHash = request.nextUrl.searchParams.get('token_hash')
  const requestedOtpType = request.nextUrl.searchParams.get('type')
  const nextPath = request.nextUrl.searchParams.get('next')
  const destination = nextPath?.startsWith('/') && !nextPath.startsWith('//') ? nextPath : '/'
  const response = NextResponse.redirect(new URL(destination, request.nextUrl.origin))
  if (!url || !key || (!code && !tokenHash)) return NextResponse.redirect(new URL('/login?auth=error', request.nextUrl.origin))

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (cookies: { name: string; value: string; options: CookieOptions }[]) => {
        cookies.forEach(({ name, value, options }) => response.cookies.set(name, value, options))
      },
    },
  })
  let error: Error | null = null
  if (code) {
    const result = await supabase.auth.exchangeCodeForSession(code)
    error = result.error
  } else {
    const otpTypes = ['signup', 'invite', 'magiclink', 'recovery', 'email_change', 'email'] as const
    const otpType = otpTypes.find((type) => type === requestedOtpType)
    if (!otpType) return NextResponse.redirect(new URL('/login?auth=error', request.nextUrl.origin))
    const result = await supabase.auth.verifyOtp({ token_hash: tokenHash as string, type: otpType })
    error = result.error
  }
  if (error) return NextResponse.redirect(new URL('/login?auth=error', request.nextUrl.origin))
  const workspaceId = request.nextUrl.searchParams.get('workspace')
  if (workspaceId) {
    response.cookies.set('active_workspace', workspaceId, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: 60 * 60 * 24 * 30,
    })
  }
  return response
}
