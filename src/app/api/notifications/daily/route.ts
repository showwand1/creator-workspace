import { NextRequest } from 'next/server'
import { sendWorkspacePush } from '@/lib/notifications/push'
import { createAdminClient } from '@/lib/team/server'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

function localDateAndHour(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date)
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]))
  return {
    date: `${values.year}-${values.month}-${values.day}`,
    hour: values.hour,
  }
}

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (!secret) return Response.json({ error: 'CRON_SECRET is not configured.' }, { status: 503 })
  if (request.headers.get('authorization') !== `Bearer ${secret}`) {
    return Response.json({ error: 'Unauthorized.' }, { status: 401 })
  }

  try {
    const admin = createAdminClient()
    const { data: preferences, error: preferencesError } = await admin
      .from('workspace_notification_settings')
      .select('workspace_id, reminder_time, timezone')
      .eq('reminder_enabled', true)
    if (preferencesError) throw new Error(`Could not load reminder schedules: ${preferencesError.message}`)

    let sent = 0
    const failures: string[] = []
    for (const preference of preferences ?? []) {
      const local = localDateAndHour(new Date(), preference.timezone)
      if (local.hour !== preference.reminder_time.slice(0, 2)) continue

      const { data: rows, error: eventsError } = await admin.from('workspace_calendar_events')
        .select('payload')
        .eq('workspace_id', preference.workspace_id)
        .eq('payload->>date', local.date)
      if (eventsError) {
        failures.push(`Could not load today's calendar for ${preference.workspace_id}: ${eventsError.message}`)
        continue
      }
      const uploads = (rows ?? [])
        .map((row) => row.payload as Record<string, unknown>)
        .filter((event) => event.kind === 'post' && event.workflowStatus !== 'published')
      if (!uploads.length) continue

      const { error: claimError } = await admin.from('workspace_notification_deliveries').insert({
        workspace_id: preference.workspace_id,
        notification_type: 'daily_uploads',
        local_date: local.date,
      })
      if (claimError?.code === '23505') continue
      if (claimError) {
        failures.push(`Could not reserve today's reminder for ${preference.workspace_id}: ${claimError.message}`)
        continue
      }

      const lines = uploads.slice(0, 5).map((event) => {
        const title = typeof event.title === 'string' ? event.title : 'Untitled video'
        const platforms = Array.isArray(event.platforms) ? ` (${event.platforms.join(', ')})` : ''
        return `• ${title}${platforms}`
      })
      if (uploads.length > lines.length) lines.push(`and ${uploads.length - lines.length} more`)
      let delivered: number
      try {
        delivered = await sendWorkspacePush(admin, preference.workspace_id, {
          title: `Today's uploads (${uploads.length})`,
          body: lines.join('\n'),
          url: '/calendar',
        })
      } catch (error) {
        const { error: releaseError } = await admin.from('workspace_notification_deliveries').delete()
          .eq('workspace_id', preference.workspace_id)
          .eq('notification_type', 'daily_uploads')
          .eq('local_date', local.date)
        const deliveryMessage = error instanceof Error ? error.message : 'Unknown daily reminder error.'
        failures.push(releaseError
          ? `${deliveryMessage}; could not release reminder claim: ${releaseError.message}`
          : deliveryMessage)
        continue
      }
      if (!delivered) {
        const { error: releaseError } = await admin.from('workspace_notification_deliveries').delete()
          .eq('workspace_id', preference.workspace_id)
          .eq('notification_type', 'daily_uploads')
          .eq('local_date', local.date)
        if (releaseError) failures.push(`Could not release reminder claim for ${preference.workspace_id}: ${releaseError.message}`)
        continue
      }
      const { error: sentError } = await admin.from('workspace_notification_deliveries')
        .update({ sent_at: new Date().toISOString() })
        .eq('workspace_id', preference.workspace_id)
        .eq('notification_type', 'daily_uploads')
        .eq('local_date', local.date)
      if (sentError) {
        failures.push(`Reminder was delivered but its status could not be saved: ${sentError.message}`)
      } else {
        sent += 1
      }
    }

    if (failures.length) {
      console.error('Daily push reminders had errors:', failures)
      return Response.json({ error: 'Some daily reminders could not be sent.', sent }, { status: 503 })
    }
    return Response.json({ sent })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unexpected daily reminder error.'
    console.error(message)
    return Response.json({ error: message }, { status: 503 })
  }
}
