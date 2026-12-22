import { NextRequest } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { normalizeHttpUrl, type CalEvent } from '@/lib/data'
import { sendWorkspacePush } from '@/lib/notifications/push'
import { canViewSharedSchedule, getTeamContext, teamErrorResponse } from '@/lib/team/server'

const BUCKET = 'workspace-thumbnails'
export const dynamic = 'force-dynamic'

function workflowStatusLabel(status: unknown) {
  const value = String(status)
  return value.charAt(0).toUpperCase() + value.slice(1)
}

async function withThumbnail(event: Record<string, unknown>, path: string | null, admin: SupabaseClient) {
  if (!path) return { ...event, thumbnail: undefined, thumbnailPath: undefined }
  const { data, error } = await admin.storage.from(BUCKET).createSignedUrl(path, 60 * 60 * 24)
  if (error) throw new Error(`Could not create thumbnail link: ${error.message}`)
  return { ...event, thumbnail: data.signedUrl, thumbnailPath: path }
}

export async function GET(request: NextRequest) {
  try {
    const team = await getTeamContext(request)
    if (!team) return Response.json({ error: 'Workspace membership is required.' }, { status: 403 })
    if (!canViewSharedSchedule(team)) {
      return Response.json({ error: 'Calendar access is disabled for this account.' }, { status: 403 })
    }
    const { data, error } = await team.admin.from('workspace_calendar_events')
      .select('event_id, payload, thumbnail_path')
      .eq('workspace_id', team.workspaceId)
    if (error) throw new Error(`Could not load calendar events: ${error.message}`)
    const events = await Promise.all((data ?? []).map((row) => {
      const payload = { ...(row.payload as Record<string, unknown>) }
      if (team.role === 'editor') {
        if (team.permissions.productionAccess === 'hidden') delete payload.workflowStatus
        if (team.permissions.scriptAccess === 'hidden') {
          delete payload.scriptHtml
          delete payload.scriptVideoRefs
        }
      }
      return withThumbnail(payload, row.thumbnail_path, team.admin)
    }))
    return Response.json({ events })
  } catch (error) {
    return teamErrorResponse(error)
  }
}

export async function POST(request: NextRequest) {
  try {
    const team = await getTeamContext(request)
    if (!team) return Response.json({ error: 'Workspace membership is required.' }, { status: 403 })
    if (team.role !== 'owner') return Response.json({ error: 'Editors cannot create or fully edit calendar items.' }, { status: 403 })
    const event = await request.json() as CalEvent
    const parsedDate = new Date(`${event?.date}T00:00:00Z`)
    if (!event || typeof event.id !== 'string' || !event.id || typeof event.title !== 'string' ||
      !/^[\w-]{1,128}$/.test(event.id) || !event.title.trim() ||
      !/^\d{4}-\d{2}-\d{2}$/.test(event.date) || Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== event.date ||
      !/^([01]\d|2[0-3]):[0-5]\d$/.test(event.time) ||
      !['personal', 'post'].includes(event.kind) ||
      !Array.isArray(event.platforms) || event.platforms.some((platform) => !['youtube', 'instagram', 'tiktok', 'x'].includes(platform)) ||
      (event.tags !== undefined && (!Array.isArray(event.tags) || event.tags.some((tag) => typeof tag !== 'string'))) ||
      (event.editorLink !== undefined && typeof event.editorLink !== 'string') ||
      (event.editorLinkShared !== undefined && typeof event.editorLinkShared !== 'boolean') ||
      (event.scriptHtml !== undefined && (typeof event.scriptHtml !== 'string' || event.scriptHtml.length > 200000)) ||
      (event.scriptVideoRefs !== undefined && (
        !Array.isArray(event.scriptVideoRefs) ||
        event.scriptVideoRefs.length > 100 ||
        event.scriptVideoRefs.some((id) => typeof id !== 'string' || !/^[\w-]{1,128}$/.test(id))
      ))) {
      return Response.json({ error: 'Calendar item is missing required fields.' }, { status: 400 })
    }
    const editorLink = event.editorLink?.trim() ? normalizeHttpUrl(event.editorLink) : undefined
    if (event.editorLink?.trim() && !editorLink) return Response.json({ error: 'Use a valid http or https finished-edit link.' }, { status: 400 })

    if (event.kind === 'post') {
      const { data: sameDay, error: dayError } = await team.admin.from('workspace_calendar_events')
        .select('event_id, payload')
        .eq('workspace_id', team.workspaceId)
        .eq('payload->>date', event.date)
      if (dayError) throw new Error(`Could not check the daily post limit: ${dayError.message}`)
      const postCount = (sameDay ?? []).filter((row) =>
        row.event_id !== event.id &&
        (row.payload as Record<string, unknown>).date === event.date &&
        (row.payload as Record<string, unknown>).kind === 'post',
      ).length
      if (postCount >= 100) return Response.json({ error: 'This day already has 100 scheduled posts.' }, { status: 409 })
    }

    const { data: previous, error: previousError } = await team.admin.from('workspace_calendar_events')
      .select('thumbnail_path, payload')
      .eq('workspace_id', team.workspaceId)
      .eq('event_id', event.id)
      .maybeSingle()
    if (previousError) throw new Error(`Could not check the existing calendar item: ${previousError.message}`)

    let thumbnailPath: string | null = previous?.thumbnail_path ?? null
    if (event.thumbnail?.startsWith('data:image/')) {
      const response = await fetch(event.thumbnail)
      if (!response.ok) return Response.json({ error: 'Could not read the uploaded thumbnail.' }, { status: 400 })
      const blob = await response.blob()
      if (!blob.type.startsWith('image/')) return Response.json({ error: 'Thumbnail must be an image.' }, { status: 400 })
      const extension = event.thumbnailFileName?.split('.').pop()?.replace(/[^a-zA-Z0-9]/g, '').slice(0, 8) || 'img'
      const newPath = `${team.workspaceId}/${event.id}/${crypto.randomUUID()}.${extension}`
      const { error } = await team.admin.storage.from(BUCKET).upload(newPath, blob, { contentType: blob.type, upsert: false })
      if (error) throw new Error(`Could not store thumbnail: ${error.message}`)
      thumbnailPath = newPath
    } else if (event.thumbnailPath && event.thumbnailPath === thumbnailPath) {
      // Keep the existing original file when an item is edited without replacing its thumbnail.
    } else if (event.thumbnailPath?.startsWith(`${team.workspaceId}/${event.id}/`)) {
      const { error } = await team.admin.storage.from(BUCKET).createSignedUrl(event.thumbnailPath, 60)
      if (error) return Response.json({ error: 'Uploaded thumbnail could not be found in this workspace.' }, { status: 400 })
      thumbnailPath = event.thumbnailPath
    } else if (!event.thumbnail) {
      thumbnailPath = null
    } else {
      return Response.json({ error: 'Thumbnail reference is not valid for this workspace.' }, { status: 400 })
    }

    const { thumbnail: _thumbnail, thumbnailPath: _path, thumbnailKey: _key, ...payload } = { ...event, editorLink }
    const { error: saveError } = await team.admin.from('workspace_calendar_events').upsert({
      workspace_id: team.workspaceId,
      event_id: event.id,
      payload,
      thumbnail_path: thumbnailPath,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'workspace_id,event_id' })
    if (saveError?.code === '23514') return Response.json({ error: saveError.message }, { status: 409 })
    if (saveError) throw new Error(`Could not save calendar item: ${saveError.message}`)
    const previousStatus = (previous?.payload as Record<string, unknown> | undefined)?.workflowStatus ?? 'idea'
    const nextStatus = payload.workflowStatus ?? 'idea'
    if (previous && payload.kind === 'post' && previousStatus !== nextStatus) {
      try {
        await sendWorkspacePush(team.admin, team.workspaceId, {
          title: `Video moved to ${workflowStatusLabel(nextStatus)}`,
          body: `${payload.title} was moved to ${workflowStatusLabel(nextStatus)} by ${team.user.email ?? 'your editor'}.`,
          url: '/production',
        })
      } catch (error) {
        console.error('Video status notification could not be sent:', error)
      }
    }
    if (previous?.thumbnail_path && previous.thumbnail_path !== thumbnailPath) {
      const { error } = await team.admin.storage.from(BUCKET).remove([previous.thumbnail_path])
      if (error) throw new Error(`Calendar item was saved, but its previous thumbnail could not be removed: ${error.message}`)
    }
    return Response.json({ event: await withThumbnail(payload, thumbnailPath, team.admin) })
  } catch (error) {
    return teamErrorResponse(error)
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const team = await getTeamContext(request)
    if (!team) return Response.json({ error: 'Workspace membership is required.' }, { status: 403 })
    const body = await request.json() as {
      id?: unknown
      editorLink?: unknown
      editorLinkShared?: unknown
      workflowStatus?: unknown
      scriptHtml?: unknown
      scriptVideoRefs?: unknown
    }
    const hasEditorLink = body.editorLink !== undefined
    const hasSharedFlag = body.editorLinkShared !== undefined
    const hasWorkflowStatus = body.workflowStatus !== undefined
    const hasScriptHtml = body.scriptHtml !== undefined
    const hasScriptVideoRefs = body.scriptVideoRefs !== undefined
    if (typeof body.id !== 'string' || !body.id ||
      (!hasEditorLink && !hasSharedFlag && !hasWorkflowStatus && !hasScriptHtml && !hasScriptVideoRefs) ||
      (hasEditorLink && typeof body.editorLink !== 'string') ||
      (hasSharedFlag && typeof body.editorLinkShared !== 'boolean') ||
      (hasWorkflowStatus && !['idea', 'recorded', 'edited', 'published'].includes(String(body.workflowStatus))) ||
      (hasScriptHtml && (typeof body.scriptHtml !== 'string' || body.scriptHtml.length > 200000)) ||
      (hasScriptVideoRefs && (
        !Array.isArray(body.scriptVideoRefs) ||
        body.scriptVideoRefs.length > 100 ||
        body.scriptVideoRefs.some((id) => typeof id !== 'string' || !/^[\w-]{1,128}$/.test(id))
      ))) {
      return Response.json({ error: 'A calendar item and valid update fields are required.' }, { status: 400 })
    }
    if (team.role === 'editor') {
      const canUpdateWorkflow = team.permissions.productionAccess === 'edit' &&
        team.permissions.sections.some((section) => ['overview', 'calendar'].includes(section))
      const canUpdateHandoff = team.permissions.sections.includes('calendar') && team.permissions.calendarAccess === 'finished_links'
      const canUpdateScripts = team.permissions.sections.includes('calendar') && team.permissions.scriptAccess === 'edit'
      if (hasWorkflowStatus && !canUpdateWorkflow) {
        return Response.json({ error: 'You do not have permission to update video status.' }, { status: 403 })
      }
      if ((hasEditorLink || hasSharedFlag) && !canUpdateHandoff) {
        return Response.json({ error: 'You do not have permission to update editor handoff details.' }, { status: 403 })
      }
      if ((hasScriptHtml || hasScriptVideoRefs) && !canUpdateScripts) {
        return Response.json({ error: 'You do not have permission to update video scripts.' }, { status: 403 })
      }
    }
    const rawLink = typeof body.editorLink === 'string' ? body.editorLink : undefined
    const link = rawLink?.trim() ? normalizeHttpUrl(rawLink) : undefined
    if (hasEditorLink && rawLink?.trim() && !link) {
      return Response.json({ error: 'Use a valid http or https link.' }, { status: 400 })
    }
    const { data: row, error: loadError } = await team.admin.from('workspace_calendar_events')
      .select('payload, thumbnail_path')
      .eq('workspace_id', team.workspaceId)
      .eq('event_id', body.id)
      .maybeSingle()
    if (loadError) throw new Error(`Could not load calendar item: ${loadError.message}`)
    if (!row) return Response.json({ error: 'Calendar item was not found.' }, { status: 404 })
    if ((row.payload as Record<string, unknown>).kind !== 'post') {
      return Response.json({ error: 'Script and handoff updates are only available for scheduled posts.' }, { status: 400 })
    }
    const payload = {
      ...(row.payload as Record<string, unknown>),
      ...(hasEditorLink ? { editorLink: link } : {}),
      ...(hasSharedFlag ? { editorLinkShared: body.editorLinkShared } : {}),
      ...(hasWorkflowStatus ? { workflowStatus: body.workflowStatus } : {}),
      ...(hasScriptHtml ? { scriptHtml: body.scriptHtml } : {}),
      ...(hasScriptVideoRefs ? { scriptVideoRefs: body.scriptVideoRefs } : {}),
    }
    const { error } = await team.admin.from('workspace_calendar_events')
      .update({ payload, updated_at: new Date().toISOString() })
      .eq('workspace_id', team.workspaceId)
      .eq('event_id', body.id)
    if (error) throw new Error(`Could not save calendar item update: ${error.message}`)
    const previousStatus = (row.payload as Record<string, unknown>).workflowStatus ?? 'idea'
    if (hasWorkflowStatus && previousStatus !== body.workflowStatus) {
      try {
        await sendWorkspacePush(team.admin, team.workspaceId, {
          title: `Video moved to ${workflowStatusLabel(body.workflowStatus)}`,
          body: `${String((row.payload as Record<string, unknown>).title)} was moved to ${workflowStatusLabel(body.workflowStatus)} by ${team.user.email ?? 'your editor'}.`,
          url: '/production',
        })
      } catch (pushError) {
        console.error('Video status notification could not be sent:', pushError)
      }
    }
    return Response.json({ event: await withThumbnail(payload, row.thumbnail_path, team.admin) })
  } catch (error) {
    return teamErrorResponse(error)
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const team = await getTeamContext(request)
    if (!team) return Response.json({ error: 'Workspace membership is required.' }, { status: 403 })
    if (team.role !== 'owner') return Response.json({ error: 'Editors cannot delete calendar items.' }, { status: 403 })
    const id = request.nextUrl.searchParams.get('id')
    if (!id) return Response.json({ error: 'A calendar item ID is required.' }, { status: 400 })
    const { data: row, error: loadError } = await team.admin.from('workspace_calendar_events')
      .select('thumbnail_path')
      .eq('workspace_id', team.workspaceId)
      .eq('event_id', id)
      .maybeSingle()
    if (loadError) throw new Error(`Could not load calendar item: ${loadError.message}`)
    const { error } = await team.admin.from('workspace_calendar_events').delete()
      .eq('workspace_id', team.workspaceId).eq('event_id', id)
    if (error) throw new Error(`Could not delete calendar item: ${error.message}`)
    if (row?.thumbnail_path) {
      const { error: storageError } = await team.admin.storage.from(BUCKET).remove([row.thumbnail_path])
      if (storageError) throw new Error(`Calendar item was deleted, but its thumbnail could not be removed: ${storageError.message}`)
    }
    return Response.json({ ok: true })
  } catch (error) {
    return teamErrorResponse(error)
  }
}
