'use client'
import Link from 'next/link'
import { useState, type CSSProperties } from 'react'
import { normalizeHttpUrl, type CalEvent } from '@/lib/data'
import { useStore } from '@/lib/store'
import UpcomingSchedule from './UpcomingSchedule'

const WORKFLOW_STAGES = [
  { id: 'idea', label: 'Idea', color: '#e5484d' },
  { id: 'recorded', label: 'Recorded', color: '#e89b25' },
  { id: 'edited', label: 'Edited', color: '#4388db' },
  { id: 'published', label: 'Published', color: '#3a9b62' },
] as const

function isUpcoming(event: CalEvent, now: Date) {
  return new Date(`${event.date}T${event.time}`) >= now
}

export default function Overview() {
  const { events, saveEvent, teamAccess } = useStore()
  const [updatingIds, setUpdatingIds] = useState<string[]>([])
  const [workflowError, setWorkflowError] = useState('')
  const canChangeStatus = teamAccess.role === 'owner' ||
    teamAccess.permissions.sections.some((section) => ['overview', 'calendar'].includes(section))
  const videos = events.filter((event) => event.kind === 'post')
  const now = new Date()
  const upcoming = events.filter((event) => isUpcoming(event, now))
  const posts = upcoming.filter((event) => event.kind === 'post').length
  const personal = upcoming.filter((event) => event.kind === 'personal').length
  const linkedEdits = events
    .filter((event) => event.kind === 'post' && ((event.editorLink && normalizeHttpUrl(event.editorLink)) || event.editorLinkShared))
    .sort((a, b) => `${b.date}T${b.time}`.localeCompare(`${a.date}T${a.time}`))
  const handoffs = linkedEdits.slice(0, 4)

  async function changeWorkflowStatus(event: CalEvent, status: CalEvent['workflowStatus']) {
    if (!status || (event.workflowStatus ?? 'idea') === status || updatingIds.includes(event.id)) return
    setUpdatingIds((current) => [...current, event.id])
    setWorkflowError('')
    try {
      await saveEvent({ ...event, workflowStatus: status })
    } catch (error) {
      setWorkflowError(error instanceof Error ? `Could not update video status: ${error.message}` : 'Could not update video status.')
    } finally {
      setUpdatingIds((current) => current.filter((id) => id !== event.id))
    }
  }

  return (
    <div className="overview-page">
      <header className="overview-welcome">
        <div>
          <span className="overview-eyebrow">YOUR CREATOR WORKSPACE</span>
          <h2>Make room for what&apos;s next.</h2>
          <p>Keep upcoming videos, personal plans, and editor handoffs together.</p>
        </div>
        <Link className="btn primary" href="/calendar">Schedule a video</Link>
      </header>

      <section className="panel workflow-board" aria-labelledby="workflow-title">
        <div className="workflow-heading">
          <div className="overview-panel-heading">
            <span className="overview-eyebrow">VIDEO PIPELINE</span>
            <h3 id="workflow-title">Production board</h3>
          </div>
          <p className="muted">Drag a video between stages, or use its status menu.</p>
        </div>
        {workflowError && <p className="thumbnail-error" role="alert">{workflowError}</p>}
        <div className="workflow-columns">
          {WORKFLOW_STAGES.map((stage) => {
            const stageVideos = videos.filter((event) => (event.workflowStatus ?? 'idea') === stage.id)
            return (
              <section
                key={stage.id}
                className="workflow-column"
                style={{ '--stage-color': stage.color } as CSSProperties}
                aria-label={`${stage.label}, ${stageVideos.length} videos`}
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => {
                  event.preventDefault()
                  const id = event.dataTransfer.getData('text/plain')
                  const video = videos.find((item) => item.id === id)
                  if (video) void changeWorkflowStatus(video, stage.id)
                }}
              >
                <header className="workflow-column-heading">
                  <h4>{stage.label}</h4>
                  <span>{stageVideos.length}</span>
                </header>
                <div className="workflow-cards">
                  {stageVideos.map((video) => {
                    const isUpdating = updatingIds.includes(video.id)
                    return (
                      <article
                        key={video.id}
                        className={`workflow-card ${canChangeStatus ? 'draggable' : ''}`}
                        draggable={canChangeStatus && !isUpdating}
                        onDragStart={(event) => {
                          event.dataTransfer.setData('text/plain', video.id)
                          event.dataTransfer.effectAllowed = 'move'
                        }}
                        style={{ '--stage-color': stage.color } as CSSProperties}
                      >
                        {video.thumbnail && <img src={video.thumbnail} alt="" />}
                        <Link className="workflow-card-title" href={`/calendar?edit=${encodeURIComponent(video.id)}`}>{video.title}</Link>
                        <small>{video.date}</small>
                        {canChangeStatus && (
                          <select
                            aria-label={`Move ${video.title} to stage`}
                            value={video.workflowStatus ?? 'idea'}
                            disabled={isUpdating}
                            onChange={(event) => {
                              const nextStage = WORKFLOW_STAGES.find((item) => item.id === event.target.value)
                              if (nextStage) void changeWorkflowStatus(video, nextStage.id)
                            }}
                          >
                            {WORKFLOW_STAGES.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
                          </select>
                        )}
                      </article>
                    )
                  })}
                  {!stageVideos.length && <p className="workflow-empty">Drop videos here</p>}
                </div>
              </section>
            )
          })}
        </div>
      </section>

      <div className="overview-layout">
        <UpcomingSchedule />
        <aside className="overview-aside">
          <section className="panel overview-summary">
            <div className="overview-panel-heading">
              <span className="overview-eyebrow">YOUR NEXT STEPS</span>
              <h3>At a glance</h3>
            </div>
            <div className="overview-stats">
              <div><strong>{posts}</strong><span>Upcoming posts</span></div>
              <div><strong>{personal}</strong><span>Personal plans</span></div>
              <div><strong>{linkedEdits.length}</strong><span>Editor handoffs</span></div>
            </div>
            <Link href="/analytics" className="overview-text-link">View channel analytics <span aria-hidden="true">→</span></Link>
          </section>

          <section className="panel overview-handoffs">
            <div className="overview-panel-heading">
              <span className="overview-eyebrow">EDITOR HANDOFFS</span>
              <h3>Finished edits</h3>
            </div>
            {handoffs.length ? (
              <div className="handoff-list">
                {handoffs.map((event) => (
                  <div key={event.id} className="handoff-item">
                    {event.thumbnail
                      ? <img src={event.thumbnail} alt="" />
                      : <span className="handoff-placeholder">▶</span>}
                    <span>
                      <strong>{event.title}</strong>
                      <small>{event.date} · {event.editorLink && normalizeHttpUrl(event.editorLink)
                        ? <a href={normalizeHttpUrl(event.editorLink)} target="_blank" rel="noreferrer">Open finished edit ↗</a>
                        : 'Shared directly with director'}</small>
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="muted">Add a finished-edit link or mark it as shared directly with the director.</p>
            )}
          </section>
        </aside>
      </div>
    </div>
  )
}
