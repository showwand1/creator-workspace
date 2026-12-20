import { createHash, randomBytes } from 'node:crypto'
import { NextRequest } from 'next/server'
import { getTeamContext, teamErrorResponse, validPermissions } from '@/lib/team/server'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  try {
    const team = await getTeamContext(request)
    if (!team) return Response.json({ error: 'Sign in to create an invite link.' }, { status: 401 })
    if (team.role !== 'owner') return Response.json({ error: 'Only workspace owners can create invite links.' }, { status: 403 })
    const body = await request.json() as { permissions?: unknown }
    const permissions = validPermissions(body.permissions)
    if (!permissions) return Response.json({ error: 'Choose valid editor permissions.' }, { status: 400 })

    const token = randomBytes(32).toString('base64url')
    const tokenHash = createHash('sha256').update(token).digest('hex')
    const { error } = await team.admin.from('workspace_invitations').insert({
      workspace_id: team.workspaceId,
      email: null,
      invite_type: 'link',
      token_hash: tokenHash,
      invited_by: team.user.id,
      permissions,
      status: 'pending',
      expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    })
    if (error) throw new Error(`Could not create invite link: ${error.message}`)

    const inviteUrl = new URL('/team/accept', request.nextUrl.origin)
    inviteUrl.searchParams.set('token', token)
    return Response.json({ inviteUrl: inviteUrl.toString() }, {
      headers: { 'Cache-Control': 'no-store' },
    })
  } catch (error) {
    return teamErrorResponse(error)
  }
}
