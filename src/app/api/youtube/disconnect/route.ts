import { NextRequest, NextResponse } from 'next/server'
import { requireWorkspaceOwner } from '@/lib/team/server'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  const forbidden = await requireWorkspaceOwner(req)
  if (forbidden) return forbidden
  const token = req.cookies.get('yt_refresh')?.value
  if (token) {
    // Tell Google to cancel the permission too (best effort).
    await fetch('https://oauth2.googleapis.com/revoke?token=' + encodeURIComponent(token), { method: 'POST' }).catch(() => null)
  }
  const res = NextResponse.json({ ok: true })
  res.cookies.delete('yt_refresh')
  return res
}
