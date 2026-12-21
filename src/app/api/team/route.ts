import { createClient } from '@supabase/supabase-js'
import { NextRequest } from 'next/server'
import { getTeamContext, teamErrorResponse, validPermissions } from '@/lib/team/server'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  try {
    const team = await getTeamContext(request)
    if (!team) return Response.json({ error: 'Sign in to manage your team.' }, { status: 401 })
    if (team.role !== 'owner') return Response.json({ error: 'Only workspace owners can manage the team.' }, { status: 403 })

    const [membersResult, invitationsResult] = await Promise.all([
      team.admin.from('workspace_members').select('user_id, role, permissions, created_at').eq('workspace_id', team.workspaceId),
      team.admin.from('workspace_invitations').select('id, email, invite_type, permissions, status, expires_at, created_at').eq('workspace_id', team.workspaceId).eq('status', 'pending'),
    ])
    if (membersResult.error) throw new Error(`Could not load team members: ${membersResult.error.message}`)
    if (invitationsResult.error) throw new Error(`Could not load invitations: ${invitationsResult.error.message}`)
    const members = await Promise.all((membersResult.data ?? []).map(async (member) => {
      const { data, error } = await team.admin.auth.admin.getUserById(member.user_id)
      if (error) throw new Error(`Could not load a team member: ${error.message}`)
      const permissions = validPermissions(member.permissions) ?? {
        sections: [],
        calendarAccess: 'read_only' as const,
        productionAccess: 'hidden' as const,
        scriptAccess: 'hidden' as const,
      }
      return { ...member, permissions, email: data.user.email ?? '' }
    }))
    return Response.json({ members, invitations: invitationsResult.data ?? [] })
  } catch (error) {
    return teamErrorResponse(error)
  }
}

export async function POST(request: NextRequest) {
  try {
    const team = await getTeamContext(request)
    if (!team) return Response.json({ error: 'Sign in to invite editors.' }, { status: 401 })
    if (team.role !== 'owner') return Response.json({ error: 'Only workspace owners can invite editors.' }, { status: 403 })
    const body = await request.json() as { email?: unknown; permissions?: unknown }
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
    const permissions = validPermissions(body.permissions)
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !permissions) {
      return Response.json({ error: 'Provide a valid email address and editor permissions.' }, { status: 400 })
    }
    if (email === team.user.email?.toLowerCase()) {
      return Response.json({ error: 'You cannot invite your own account.' }, { status: 400 })
    }

    const { error: saveError } = await team.admin.from('workspace_invitations').upsert({
      workspace_id: team.workspaceId,
      email,
      invited_by: team.user.id,
      permissions,
      status: 'pending',
      expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    }, { onConflict: 'workspace_id,email' })
    if (saveError) throw new Error(`Could not save invitation: ${saveError.message}`)

    const callback = new URL('/auth/callback', request.nextUrl.origin)
    callback.searchParams.set('next', '/team/accept')
    callback.searchParams.set('workspace', team.workspaceId)
    const { error: inviteError } = await team.admin.auth.admin.inviteUserByEmail(email, { redirectTo: callback.toString() })
    if (inviteError) {
      const url = process.env.NEXT_PUBLIC_SUPABASE_URL
      const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
      if (!url || !anonKey) throw new Error('Supabase public authentication keys are not configured.')
      const auth = createClient(url, anonKey, { auth: { autoRefreshToken: false, persistSession: false } })
      const { error: otpError } = await auth.auth.signInWithOtp({
        email,
        options: { shouldCreateUser: false, emailRedirectTo: callback.toString() },
      })
      if (otpError) {
        await team.admin.from('workspace_invitations').delete().eq('workspace_id', team.workspaceId).eq('email', email)
        throw new Error(`Invitation email could not be sent: ${otpError.message}`)
      }
    }
    return Response.json({ ok: true })
  } catch (error) {
    return teamErrorResponse(error)
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const team = await getTeamContext(request)
    if (!team) return Response.json({ error: 'Sign in to update team access.' }, { status: 401 })
    if (team.role !== 'owner') return Response.json({ error: 'Only workspace owners can update access.' }, { status: 403 })
    const body = await request.json() as { userId?: unknown; permissions?: unknown }
    const permissions = validPermissions(body.permissions)
    if (typeof body.userId !== 'string' || !permissions) return Response.json({ error: 'Invalid member permissions.' }, { status: 400 })
    const { data, error } = await team.admin.from('workspace_members')
      .update({ permissions })
      .eq('workspace_id', team.workspaceId)
      .eq('user_id', body.userId)
      .eq('role', 'editor')
      .select('user_id')
      .maybeSingle()
    if (error) throw new Error(`Could not update member access: ${error.message}`)
    if (!data) return Response.json({ error: 'Editor was not found.' }, { status: 404 })
    return Response.json({ ok: true })
  } catch (error) {
    return teamErrorResponse(error)
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const team = await getTeamContext(request)
    if (!team) return Response.json({ error: 'Sign in to manage your team.' }, { status: 401 })
    if (team.role !== 'owner') return Response.json({ error: 'Only workspace owners can remove access.' }, { status: 403 })
    const memberId = request.nextUrl.searchParams.get('member')
    const invitationId = request.nextUrl.searchParams.get('invitation')
    if (memberId) {
      const { error } = await team.admin.from('workspace_members').delete()
        .eq('workspace_id', team.workspaceId).eq('user_id', memberId).eq('role', 'editor')
      if (error) throw new Error(`Could not remove editor: ${error.message}`)
    } else if (invitationId) {
      const { error } = await team.admin.from('workspace_invitations').delete()
        .eq('workspace_id', team.workspaceId).eq('id', invitationId).eq('status', 'pending')
      if (error) throw new Error(`Could not cancel invitation: ${error.message}`)
    } else {
      return Response.json({ error: 'Provide a member or invitation to remove.' }, { status: 400 })
    }
    return Response.json({ ok: true })
  } catch (error) {
    return teamErrorResponse(error)
  }
}
