import { NextRequest } from 'next/server'
import { canViewSharedSchedule, getTeamContext, teamErrorResponse } from '@/lib/team/server'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  try {
    const team = await getTeamContext(request)
    if (!team) return Response.json({ error: 'Workspace membership is required.' }, { status: 403 })
    if (!canViewSharedSchedule(team)) {
      return Response.json({ error: 'Calendar access is disabled for this account.' }, { status: 403 })
    }
    const eventId = request.nextUrl.searchParams.get('eventId')
    if (!eventId) return Response.json({ error: 'A calendar item ID is required.' }, { status: 400 })
    const { data: row, error: loadError } = await team.admin.from('workspace_calendar_events')
      .select('payload, thumbnail_path')
      .eq('workspace_id', team.workspaceId)
      .eq('event_id', eventId)
      .maybeSingle()
    if (loadError) throw new Error(`Could not load thumbnail: ${loadError.message}`)
    if (!row?.thumbnail_path) return Response.json({ error: 'This calendar item has no saved thumbnail.' }, { status: 404 })
    const { data, error } = await team.admin.storage.from('workspace-thumbnails').download(row.thumbnail_path)
    if (error) throw new Error(`Could not download original thumbnail: ${error.message}`)
    const name = typeof (row.payload as Record<string, unknown>).thumbnailFileName === 'string'
      ? (row.payload as Record<string, string>).thumbnailFileName
      : 'video-thumbnail'
    const safeAscii = name.replace(/[^\x20-\x7E]|["\\;]/g, '_') || 'video-thumbnail'
    const encodedName = encodeURIComponent(name).replace(/[!'()*]/g, (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`)
    return new Response(data, {
      headers: {
        'Content-Type': data.type || 'application/octet-stream',
        'Content-Disposition': `attachment; filename="${safeAscii}"; filename*=UTF-8''${encodedName}`,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  } catch (error) {
    return teamErrorResponse(error)
  }
}

export async function POST(request: NextRequest) {
  try {
    const team = await getTeamContext(request)
    if (!team) return Response.json({ error: 'Workspace membership is required.' }, { status: 403 })
    if (team.role !== 'owner') {
      return Response.json({ error: 'You cannot upload calendar thumbnails.' }, { status: 403 })
    }
    const body = await request.json() as { eventId?: unknown; fileName?: unknown; contentType?: unknown }
    if (typeof body.eventId !== 'string' || !/^[\w-]{1,128}$/.test(body.eventId) ||
      typeof body.contentType !== 'string' || !body.contentType.startsWith('image/')) {
      return Response.json({ error: 'Thumbnail upload details are invalid.' }, { status: 400 })
    }
    const extension = typeof body.fileName === 'string'
      ? body.fileName.split('.').pop()?.replace(/[^a-zA-Z0-9]/g, '').slice(0, 8)
      : undefined
    const path = `${team.workspaceId}/${body.eventId}/${crypto.randomUUID()}${extension ? `.${extension}` : ''}`
    const { data, error } = await team.admin.storage.from('workspace-thumbnails')
      .createSignedUploadUrl(path, { upsert: false })
    if (error) throw new Error(`Could not prepare thumbnail upload: ${error.message}`)
    return Response.json({ path, token: data.token })
  } catch (error) {
    return teamErrorResponse(error)
  }
}
