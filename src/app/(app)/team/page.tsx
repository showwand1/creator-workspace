'use client'
import { useCallback, useEffect, useState } from 'react'
import type { TeamAccess } from '@/lib/store'

type Member = {
  user_id: string
  email: string
  role: 'owner' | 'editor'
  permissions: TeamAccess['permissions']
  created_at: string
}
type Invitation = {
  id: string
  email: string | null
  invite_type: 'email' | 'link'
  permissions: TeamAccess['permissions']
  expires_at: string
}
type TeamData = { members: Member[]; invitations: Invitation[] }
const SECTIONS = [
  ['overview', 'Overview'],
  ['tracker', 'Tracker'],
  ['calendar', 'Calendar'],
] as const

const DEFAULT_EDITOR_PERMISSIONS: TeamAccess['permissions'] = {
  sections: ['overview', 'tracker', 'calendar'],
  calendarAccess: 'finished_links',
}

export default function TeamPage() {
  const [data, setData] = useState<TeamData>({ members: [], invitations: [] })
  const [permissions, setPermissions] = useState(DEFAULT_EDITOR_PERMISSIONS)
  const [inviteLink, setInviteLink] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    const response = await fetch('/api/team', { cache: 'no-store' })
    const body = await response.json() as TeamData & { error?: string }
    if (!response.ok) throw new Error(body.error ?? 'Could not load team details.')
    setData(body)
  }, [])

  useEffect(() => {
    load().catch((loadError: unknown) => setError(loadError instanceof Error ? loadError.message : 'Could not load team details.'))
  }, [load])

  async function sendRequest(url: string, method: string, body?: unknown) {
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const response = await fetch(url, {
        method,
        ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
      })
      const result = await response.json() as { error?: string }
      if (!response.ok) throw new Error(result.error ?? 'Team request failed.')
      await load()
      setMessage('Changes saved.')
      return true
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Team request failed.')
      return false
    } finally {
      setBusy(false)
    }
  }

  async function createInviteLink() {
    setBusy(true)
    setError('')
    setMessage('')
    setInviteLink('')
    try {
      const response = await fetch('/api/team/invite-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ permissions }),
      })
      const body = await response.json() as { inviteUrl?: string; error?: string }
      if (!response.ok || !body.inviteUrl) throw new Error(body.error ?? 'Could not create an invite link.')
      setInviteLink(body.inviteUrl)
      await load()
      setMessage('Invite link created. It expires in 7 days and can be used once.')
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not create an invite link.')
    } finally {
      setBusy(false)
    }
  }

  async function copyInviteLink() {
    try {
      await navigator.clipboard.writeText(inviteLink)
      setMessage('Invite link copied. Send it only to the editor you intend to invite.')
    } catch {
      setError('Could not copy automatically. Select the link and copy it manually.')
    }
  }

  function toggleSection(section: string, enabled: boolean) {
    setPermissions((current) => ({
      ...current,
      sections: enabled
        ? [...new Set([...current.sections, section])]
        : current.sections.filter((item) => item !== section),
    }))
  }

  async function updateMember(member: Member, patch: Partial<TeamAccess['permissions']>) {
    const updated = { ...member.permissions, ...patch }
    await sendRequest('/api/team', 'PATCH', { userId: member.user_id, permissions: updated })
  }

  return (
    <div className="team-page">
      <header className="page-head">
        <div>
          <span className="overview-eyebrow">WORKSPACE ACCESS</span>
          <h2>Your team</h2>
        </div>
      </header>
      <p className="note">
        Editors can see the schedule and, when allowed, add finished-edit links. Live channel analytics and video metrics remain private to you.
      </p>
      {error && <p className="thumbnail-error" role="alert">{error}</p>}
      {message && <p className="team-success" role="status">{message}</p>}

      <section className="panel team-invite">
        <div>
          <span className="overview-eyebrow">INVITE AN EDITOR</span>
          <h3>Create a shareable invite link</h3>
          <p className="muted">Anyone with the link can join once. It expires after 7 days.</p>
        </div>
        <div className="team-invite-fields">
          <fieldset className="team-options">
            <legend>Pages they can view</legend>
            {SECTIONS.map(([id, label]) => (
              <label className="check" key={id}>
                <input type="checkbox" checked={permissions.sections.includes(id)} onChange={(event) => toggleSection(id, event.target.checked)} />
                {label}
              </label>
            ))}
          </fieldset>
          <div className="field">
            <label htmlFor="new-calendar-access">Calendar access</label>
            <select id="new-calendar-access" value={permissions.calendarAccess} onChange={(event) => setPermissions((current) => ({ ...current, calendarAccess: event.target.value as TeamAccess['permissions']['calendarAccess'] }))}>
              <option value="read_only">View only</option>
              <option value="finished_links">Add finished-edit links</option>
            </select>
          </div>
        </div>
        <div className="row">
          <button className="btn primary" type="button" disabled={busy} onClick={() => void createInviteLink()}>
            {busy ? 'Creating…' : 'Create invite link'}
          </button>
          {inviteLink && (
            <div className="team-link-result">
              <label className="sr-only" htmlFor="team-invite-link">Invite link</label>
              <input id="team-invite-link" type="url" readOnly value={inviteLink} onFocus={(event) => event.currentTarget.select()} />
              <button className="btn" type="button" onClick={() => void copyInviteLink()}>Copy link</button>
            </div>
          )}
        </div>
      </section>

      <section className="panel team-list">
        <div className="team-list-heading">
          <div>
            <span className="overview-eyebrow">PEOPLE</span>
            <h3>Workspace members</h3>
          </div>
          <span className="chip">{data.members.length} member{data.members.length === 1 ? '' : 's'}</span>
        </div>
        {data.members.map((member) => (
          <article className="team-member" key={member.user_id}>
            <div className="team-member-identity">
              <strong>{member.email}</strong>
              <span className="muted">{member.role === 'owner' ? 'Workspace owner' : 'Editor'}</span>
            </div>
            {member.role === 'owner' ? (
              <span className="team-role">Owner</span>
            ) : (
              <>
                <div className="team-member-controls">
                  <div className="team-options">
                    {SECTIONS.map(([id, label]) => (
                      <label className="check" key={id}>
                        <input
                          type="checkbox"
                          checked={member.permissions.sections.includes(id)}
                          disabled={busy}
                          onChange={(event) => void updateMember(member, {
                            sections: event.target.checked
                              ? [...new Set([...member.permissions.sections, id])]
                              : member.permissions.sections.filter((item) => item !== id),
                          })}
                        />
                        {label}
                      </label>
                    ))}
                  </div>
                  <select
                    aria-label={`Calendar access for ${member.email}`}
                    value={member.permissions.calendarAccess}
                    disabled={busy}
                    onChange={(event) => void updateMember(member, { calendarAccess: event.target.value as TeamAccess['permissions']['calendarAccess'] })}
                  >
                    <option value="read_only">View only</option>
                    <option value="finished_links">Add finished-edit links</option>
                  </select>
                </div>
                <button className="btn sm danger" disabled={busy} onClick={() => void sendRequest(`/api/team?member=${encodeURIComponent(member.user_id)}`, 'DELETE')}>Remove</button>
              </>
            )}
          </article>
        ))}
      </section>

      {data.invitations.length > 0 && (
        <section className="panel team-list">
          <div className="team-list-heading">
            <div>
              <span className="overview-eyebrow">PENDING</span>
              <h3>Invitations</h3>
            </div>
          </div>
          {data.invitations.map((invitation) => (
            <article className="team-member" key={invitation.id}>
              <div className="team-member-identity">
                <strong>{invitation.invite_type === 'link' ? 'Editor invite link' : invitation.email}</strong>
                <span className="muted">Expires {new Date(invitation.expires_at).toLocaleDateString()}</span>
              </div>
              <span className="team-role">Pending</span>
              <button className="btn sm danger" disabled={busy} onClick={() => void sendRequest(`/api/team?invitation=${encodeURIComponent(invitation.id)}`, 'DELETE')}>Cancel</button>
            </article>
          ))}
        </section>
      )}
    </div>
  )
}
