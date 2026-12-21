import { createServerClient, type CookieOptions } from '@supabase/ssr'
import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js'
import type { NextRequest } from 'next/server'

export type MemberPermissions = {
  sections: string[]
  calendarAccess: 'read_only' | 'finished_links' | 'full_edit'
  productionAccess: 'hidden' | 'view' | 'edit'
  scriptAccess: 'hidden' | 'view' | 'edit'
}

export type TeamContext = {
  admin: SupabaseClient
  user: User
  workspaceId: string
  role: 'owner' | 'editor'
  permissions: MemberPermissions
}

export function canViewSharedSchedule(team: TeamContext) {
  return team.role === 'owner' || team.permissions.sections.some((section) => ['overview', 'tracker', 'calendar'].includes(section))
}

const OWNER_PERMISSIONS: MemberPermissions = {
  sections: ['overview', 'analytics', 'content', 'tracker', 'calendar', 'veo', 'settings', 'team'],
  calendarAccess: 'full_edit',
  productionAccess: 'edit',
  scriptAccess: 'edit',
}

export function createAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !serviceKey) throw new Error('Team features require NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.')
  return createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } })
}

export async function getAuthenticatedAdmin(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !anonKey) throw new Error('Supabase authentication is not configured.')

  const authClient = createServerClient(url, anonKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (_cookies: { name: string; value: string; options: CookieOptions }[]) => {},
    },
  })
  const { data: { user }, error } = await authClient.auth.getUser()
  if (error || !user) return null
  return { admin: createAdminClient(), user }
}

export async function getTeamContext(request: NextRequest): Promise<TeamContext | null> {
  const authenticated = await getAuthenticatedAdmin(request)
  if (!authenticated) return null
  const { admin, user } = authenticated
  const activeWorkspace = request.cookies.get('active_workspace')?.value

  let query = admin
    .from('workspace_members')
    .select('workspace_id, role, permissions')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false })
  if (activeWorkspace) query = query.eq('workspace_id', activeWorkspace)
  const { data: memberships, error } = await query
  if (error) throw new Error(`Could not load workspace membership: ${error.message}`)

  let membership = activeWorkspace
    ? memberships?.[0]
    : memberships?.find((item) => item.role === 'editor') ?? memberships?.find((item) => item.role === 'owner')

  if (!membership) {
    if (activeWorkspace) {
      throw new Error('You are not a member of the selected workspace. Accept the invitation or choose a workspace you belong to.')
    }

    if (user.email) {
      const { data: invitation, error: invitationError } = await admin
        .from('workspace_invitations')
        .select('workspace_id')
        .eq('email', user.email.toLowerCase())
        .eq('status', 'pending')
        .gt('expires_at', new Date().toISOString())
        .limit(1)
        .maybeSingle()
      if (invitationError) throw new Error(`Could not check workspace invitations: ${invitationError.message}`)
      if (invitation) {
        throw new Error('You have a pending workspace invitation. Open the invitation link to join before continuing.')
      }
    }

    const { data: workspace, error: workspaceError } = await admin
      .from('workspaces')
      .select('id')
      .eq('owner_id', user.id)
      .maybeSingle()
    if (workspaceError) throw new Error(`Could not load workspace: ${workspaceError.message}`)
    let workspaceId = workspace?.id as string | undefined
    if (!workspaceId) {
      const { data: created, error: createError } = await admin
        .from('workspaces')
        .upsert({ owner_id: user.id }, { onConflict: 'owner_id' })
        .select('id')
        .single()
      if (createError) throw new Error(`Could not create workspace: ${createError.message}`)
      workspaceId = created.id
    }
    const { error: memberError } = await admin.from('workspace_members').upsert({
      workspace_id: workspaceId,
      user_id: user.id,
      role: 'owner',
      permissions: OWNER_PERMISSIONS,
    }, { onConflict: 'workspace_id,user_id' })
    if (memberError) throw new Error(`Could not create workspace membership: ${memberError.message}`)
    membership = { workspace_id: workspaceId, role: 'owner', permissions: OWNER_PERMISSIONS }
  }

  const permissions = (membership.permissions ?? {}) as Partial<MemberPermissions>
  const calendarAccess: MemberPermissions['calendarAccess'] = membership.role === 'owner'
    ? 'full_edit'
    : permissions.calendarAccess === 'finished_links' ? 'finished_links' : 'read_only'
  const sections = Array.isArray(permissions.sections) ? permissions.sections : ['overview', 'tracker', 'calendar']
  const featureAccess = (value: unknown, fallback: MemberPermissions['productionAccess']) =>
    value === 'hidden' || value === 'view' || value === 'edit' ? value : fallback
  return {
    admin,
    user,
    workspaceId: membership.workspace_id,
    role: membership.role,
    permissions: {
      sections: membership.role === 'owner'
        ? sections
        : sections.filter((section) => ['overview', 'tracker', 'calendar'].includes(section)),
      calendarAccess,
      productionAccess: featureAccess(permissions.productionAccess, 'edit'),
      scriptAccess: featureAccess(
        permissions.scriptAccess,
        calendarAccess === 'finished_links' ? 'edit' : 'view',
      ),
    },
  }
}

export function teamErrorResponse(error: unknown) {
  const message = error instanceof Error ? error.message : 'Unexpected team service error.'
  return Response.json({ error: message }, { status: 503 })
}

export async function requireWorkspaceOwner(request: NextRequest): Promise<Response | null> {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) return null
  try {
    const team = await getTeamContext(request)
    if (!team) return Response.json({ error: 'Workspace membership is required.' }, { status: 403 })
    if (team.role !== 'owner') return Response.json({ error: 'This data is available to workspace owners only.' }, { status: 403 })
    return null
  } catch (error) {
    return teamErrorResponse(error)
  }
}

export function validPermissions(value: unknown): MemberPermissions | null {
  if (!value || typeof value !== 'object') return null
  const input = value as Record<string, unknown>
  const sections = input.sections
  const calendarAccess = input.calendarAccess
  const productionAccess = input.productionAccess
  const scriptAccess = input.scriptAccess
  const allowedSections = new Set(['overview', 'tracker', 'calendar'])
  if (!Array.isArray(sections) || sections.some((section) => typeof section !== 'string' || !allowedSections.has(section))) return null
  if (!['read_only', 'finished_links'].includes(String(calendarAccess))) return null
  if (productionAccess !== undefined && !['hidden', 'view', 'edit'].includes(String(productionAccess))) return null
  if (scriptAccess !== undefined && !['hidden', 'view', 'edit'].includes(String(scriptAccess))) return null
  const normalizedCalendarAccess = calendarAccess as MemberPermissions['calendarAccess']
  return {
    sections: [...new Set(sections as string[])],
    calendarAccess: normalizedCalendarAccess,
    productionAccess: (productionAccess ?? 'edit') as MemberPermissions['productionAccess'],
    scriptAccess: (scriptAccess ?? (normalizedCalendarAccess === 'finished_links' ? 'edit' : 'view')) as MemberPermissions['scriptAccess'],
  }
}
