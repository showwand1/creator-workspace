import { NextRequest } from 'next/server'
import { getPushConfiguration } from '@/lib/notifications/push'
import { getTeamContext, teamErrorResponse } from '@/lib/team/server'

export const dynamic = 'force-dynamic'

function isValidTimeZone(value: string) {
  try {
    new Intl.DateTimeFormat('en', { timeZone: value })
    return true
  } catch {
    return false
  }
}

async function getOwner(request: NextRequest) {
  const team = await getTeamContext(request)
  if (!team) return { response: Response.json({ error: 'Workspace membership is required.' }, { status: 401 }) }
  if (team.role !== 'owner') return { response: Response.json({ error: 'Only workspace owners can manage notifications.' }, { status: 403 }) }
  return { team }
}

export async function GET(request: NextRequest) {
  try {
    const result = await getOwner(request)
    if ('response' in result) return result.response
    const { team } = result
    const endpoint = request.nextUrl.searchParams.get('endpoint')
    const fallbackTimezone = request.nextUrl.searchParams.get('timezone') ?? 'UTC'
    const { data: preferences, error: preferencesError } = await team.admin
      .from('workspace_notification_settings')
      .select('reminder_enabled, reminder_time, timezone')
      .eq('workspace_id', team.workspaceId)
      .maybeSingle()
    if (preferencesError) throw new Error(`Could not load notification preferences: ${preferencesError.message}`)

    let subscribed = false
    if (endpoint) {
      const { data, error } = await team.admin.from('workspace_push_subscriptions')
        .select('endpoint')
        .eq('workspace_id', team.workspaceId)
        .eq('user_id', team.user.id)
        .eq('endpoint', endpoint)
        .maybeSingle()
      if (error) throw new Error(`Could not check this device's subscription: ${error.message}`)
      subscribed = Boolean(data)
    }
    return Response.json({
      configured: Boolean(getPushConfiguration()),
      publicKey: getPushConfiguration()?.publicKey ?? null,
      subscribed,
      reminderEnabled: preferences?.reminder_enabled ?? true,
      reminderTime: preferences?.reminder_time ?? '09:00',
      timezone: preferences?.timezone ?? (isValidTimeZone(fallbackTimezone) ? fallbackTimezone : 'UTC'),
    })
  } catch (error) {
    return teamErrorResponse(error)
  }
}

export async function PUT(request: NextRequest) {
  try {
    const result = await getOwner(request)
    if ('response' in result) return result.response
    const { team } = result
    const body = await request.json() as { reminderEnabled?: unknown; reminderTime?: unknown; timezone?: unknown }
    if (typeof body.reminderEnabled !== 'boolean' ||
      typeof body.reminderTime !== 'string' || !/^([01]\d|2[0-3]):00$/.test(body.reminderTime) ||
      typeof body.timezone !== 'string' || !isValidTimeZone(body.timezone)) {
      return Response.json({ error: 'Choose a valid reminder setting, hourly time, and time zone.' }, { status: 400 })
    }
    const { error } = await team.admin.from('workspace_notification_settings').upsert({
      workspace_id: team.workspaceId,
      reminder_enabled: body.reminderEnabled,
      reminder_time: body.reminderTime,
      timezone: body.timezone,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'workspace_id' })
    if (error) throw new Error(`Could not save notification preferences: ${error.message}`)
    return Response.json({ ok: true })
  } catch (error) {
    return teamErrorResponse(error)
  }
}
