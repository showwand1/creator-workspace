import { NextRequest } from 'next/server'
import { getTeamContext, teamErrorResponse } from '@/lib/team/server'

export const dynamic = 'force-dynamic'

async function getOwner(request: NextRequest) {
  const team = await getTeamContext(request)
  if (!team) return { response: Response.json({ error: 'Workspace membership is required.' }, { status: 401 }) }
  if (team.role !== 'owner') return { response: Response.json({ error: 'Only workspace owners can manage notifications.' }, { status: 403 }) }
  return { team }
}

export async function POST(request: NextRequest) {
  try {
    const result = await getOwner(request)
    if ('response' in result) return result.response
    const { team } = result
    const body = await request.json() as {
      endpoint?: unknown
      keys?: { p256dh?: unknown; auth?: unknown }
    }
    let endpoint: URL
    try {
      endpoint = new URL(typeof body.endpoint === 'string' ? body.endpoint : '')
    } catch {
      return Response.json({ error: 'A valid push endpoint is required.' }, { status: 400 })
    }
    const hostname = endpoint.hostname.toLowerCase()
    const trustedPushHost = hostname === 'fcm.googleapis.com' ||
      hostname === 'android.googleapis.com' ||
      hostname === 'updates.push.services.mozilla.com' ||
      hostname.endsWith('.push.services.mozilla.com') ||
      hostname === 'web.push.apple.com' ||
      hostname.endsWith('.notify.windows.com')
    if (endpoint.protocol !== 'https:' || !trustedPushHost || endpoint.username || endpoint.password ||
      (endpoint.port && endpoint.port !== '443') ||
      typeof body.keys?.p256dh !== 'string' || !body.keys.p256dh ||
      typeof body.keys.auth !== 'string' || !body.keys.auth) {
      return Response.json({ error: 'A valid push subscription is required.' }, { status: 400 })
    }
    const { error } = await team.admin.from('workspace_push_subscriptions').upsert({
      endpoint: endpoint.toString(),
      workspace_id: team.workspaceId,
      user_id: team.user.id,
      p256dh: body.keys.p256dh,
      auth: body.keys.auth,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'endpoint' })
    if (error) throw new Error(`Could not save this device's push subscription: ${error.message}`)
    return Response.json({ ok: true })
  } catch (error) {
    return teamErrorResponse(error)
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const result = await getOwner(request)
    if ('response' in result) return result.response
    const { team } = result
    const body = await request.json() as { endpoint?: unknown }
    if (typeof body.endpoint !== 'string' || !body.endpoint) {
      return Response.json({ error: 'A push endpoint is required.' }, { status: 400 })
    }
    const { error } = await team.admin.from('workspace_push_subscriptions').delete()
      .eq('workspace_id', team.workspaceId)
      .eq('user_id', team.user.id)
      .eq('endpoint', body.endpoint)
    if (error) throw new Error(`Could not remove this device's push subscription: ${error.message}`)
    return Response.json({ ok: true })
  } catch (error) {
    return teamErrorResponse(error)
  }
}
