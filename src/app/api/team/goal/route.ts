import { NextRequest } from 'next/server'
import type { WorkspaceGoal } from '@/lib/data'
import { getTeamContext, teamErrorResponse } from '@/lib/team/server'

export const dynamic = 'force-dynamic'

function isValidDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
}

function toWorkspaceGoal(row: { title: string; start_date: string; end_date: string; notes: string }): WorkspaceGoal {
  return {
    title: row.title,
    startDate: row.start_date,
    endDate: row.end_date,
    notes: row.notes,
  }
}

export async function GET(request: NextRequest) {
  try {
    const team = await getTeamContext(request)
    if (!team) return Response.json({ error: 'Workspace membership is required.' }, { status: 403 })
    const { data, error } = await team.admin.from('workspace_goals')
      .select('title, start_date, end_date, notes')
      .eq('workspace_id', team.workspaceId)
      .maybeSingle()
    if (error) throw new Error(`Could not load the shared workspace goal: ${error.message}`)
    return Response.json({ goal: data ? toWorkspaceGoal(data) : null }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    return teamErrorResponse(error)
  }
}

export async function PUT(request: NextRequest) {
  try {
    const team = await getTeamContext(request)
    if (!team) return Response.json({ error: 'Workspace membership is required.' }, { status: 403 })
    if (team.role !== 'owner') return Response.json({ error: 'Only the workspace owner can update the shared goal.' }, { status: 403 })

    const body = await request.json() as { title?: unknown; startDate?: unknown; endDate?: unknown; notes?: unknown }
    if (typeof body.title !== 'string' || !body.title.trim() || body.title.trim().length > 200 ||
      typeof body.startDate !== 'string' || !isValidDate(body.startDate) ||
      typeof body.endDate !== 'string' || !isValidDate(body.endDate) || body.endDate < body.startDate ||
      typeof body.notes !== 'string' || !body.notes.trim() || body.notes.length > 5000) {
      return Response.json({ error: 'Add a goal, valid start and end dates, and notes under 5,000 characters.' }, { status: 400 })
    }

    const { data, error } = await team.admin.from('workspace_goals')
      .upsert({
        workspace_id: team.workspaceId,
        title: body.title.trim(),
        start_date: body.startDate,
        end_date: body.endDate,
        notes: body.notes.trim(),
        updated_at: new Date().toISOString(),
      }, { onConflict: 'workspace_id' })
      .select('title, start_date, end_date, notes')
      .single()
    if (error) throw new Error(`Could not save the shared workspace goal: ${error.message}`)
    return Response.json({ goal: toWorkspaceGoal(data) })
  } catch (error) {
    return teamErrorResponse(error)
  }
}
