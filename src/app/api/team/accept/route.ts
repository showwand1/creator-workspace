import { createHash } from 'node:crypto'
import { NextRequest } from 'next/server'
import { NextResponse } from 'next/server'
import { getAuthenticatedAdmin, teamErrorResponse } from '@/lib/team/server'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  try {
    const authenticated = await getAuthenticatedAdmin(request)
    if (!authenticated) return Response.json({ error: 'Sign in using the invitation email first.' }, { status: 401 })
    const body = await request.json().catch(() => ({})) as { token?: unknown }
    if (typeof body.token === 'string') {
      if (body.token.length < 32 || body.token.length > 128) {
        return Response.json({ error: 'This invitation link is invalid.' }, { status: 400 })
      }
      const tokenHash = createHash('sha256').update(body.token).digest('hex')
      const { data: workspaceId, error } = await authenticated.admin.rpc('accept_workspace_invite_link', {
        p_token_hash: tokenHash,
        p_user_id: authenticated.user.id,
      })
      if (error) return Response.json({ error: error.message }, { status: 410 })
      if (typeof workspaceId !== 'string') {
        return Response.json({ error: 'Could not activate this invitation.' }, { status: 500 })
      }
      const response = NextResponse.json({ ok: true })
      response.cookies.set('active_workspace', workspaceId, {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        path: '/',
        maxAge: 60 * 60 * 24 * 30,
      })
      return response
    }

    const workspaceId = request.cookies.get('active_workspace')?.value
    const email = authenticated.user.email?.toLowerCase()
    if (!workspaceId || !email) return Response.json({ error: 'The invitation could not be matched to this account.' }, { status: 400 })

    const { data: invitation, error: inviteError } = await authenticated.admin
      .from('workspace_invitations')
      .select('id, permissions, expires_at')
      .eq('workspace_id', workspaceId)
      .eq('email', email)
      .eq('status', 'pending')
      .maybeSingle()
    if (inviteError) throw new Error(`Could not find invitation: ${inviteError.message}`)
    if (!invitation || new Date(invitation.expires_at).getTime() < Date.now()) {
      return Response.json({ error: 'This invitation is missing or has expired.' }, { status: 404 })
    }

    const { error: memberError } = await authenticated.admin.from('workspace_members').upsert({
      workspace_id: workspaceId,
      user_id: authenticated.user.id,
      role: 'editor',
      permissions: invitation.permissions,
    }, { onConflict: 'workspace_id,user_id' })
    if (memberError) throw new Error(`Could not accept invitation: ${memberError.message}`)
    const { error: updateError } = await authenticated.admin.from('workspace_invitations')
      .update({ status: 'accepted' }).eq('id', invitation.id)
    if (updateError) throw new Error(`Could not finish accepting invitation: ${updateError.message}`)
    return Response.json({ ok: true })
  } catch (error) {
    return teamErrorResponse(error)
  }
}
