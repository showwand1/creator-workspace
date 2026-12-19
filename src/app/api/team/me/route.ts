import { NextRequest } from 'next/server'
import { getTeamContext, teamErrorResponse } from '@/lib/team/server'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  try {
    const team = await getTeamContext(request)
    if (!team) return Response.json({ error: 'Workspace membership is required.' }, { status: 403 })
    return Response.json({
      mode: 'cloud',
      workspaceId: team.workspaceId,
      role: team.role,
      permissions: team.permissions,
    })
  } catch (error) {
    return teamErrorResponse(error)
  }
}
