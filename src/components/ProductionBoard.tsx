'use client'
import Link from 'next/link'
import { useState, type CSSProperties } from 'react'
import type { CalEvent } from '@/lib/data'
import { useStore } from '@/lib/store'

const WORKFLOW_STAGES = [
  { id: 'idea', label: 'Idea', color: '#e5484d' },
  { id: 'recorded', label: 'Recorded', color: '#e89b25' },
  { id: 'edited', label: 'Edited', color: '#4388db' },
  { id: 'published', label: 'Published', color: '#3a9b62' },
] as const

const DATE_RANGES = [
  { id: 'week', label: 'Past week' },
  { id: 'month', label: 'Past month' },
  { id: 'quarter', label: 'Past 3 months' },
  { id: 'year', label: 'Past year' },
  { id: 'all', label: 'All time' },
] as const

type DateRange = (typeof DATE_RANGES)[number]['id']

const DATE_RANGE_DAYS: Record<DateRange, number | undefined> = {
  week: 7,
  month: 30,
  quarter: 90,
  year: 365,
  all: undefined,
}

function isWithinRange(event: CalEvent, range: DateRange, now: Date) {
  const days = DATE_RANGE_DAYS[range]
  if (!days) return true
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const start = new Date(today)
  start.setDate(start.getDate() - days + 1)
  const eventDate = new Date(`${event.date}T00:00:00`)
  return eventDate >= start && eventDate <= today
}

export default function ProductionBoard() {
  const { events, saveEvent, teamAccess } = useStore()
  const [dateRange, setDateRange] = useState<DateRange>('all')
  const [updatingIds, setUpdatingIds] = useState<string[]>([])
  const [workflowError, setWorkflowError] = useState('')
  const now = new Date()
  const videos = events
    .filter((event) => event.kind === 'post' && isWithinRange(event, dateRange, now))
    .sort((a, b) => `${b.date}T${b.time}`.localeCompare(`${a.date}T${a.time}`))
  const canChangeStatus = teamAccess.role === 'owner' || (
    teamAccess.permissions.productionAccess === 'edit' &&
    teamAccess.permissions.sections.some((section) => ['overview', 'calendar'].includes(section))
  )
  const canOpenCalendar = teamAccess.role === 'owner' || teamAccess.permissions.sections.includes('calendar')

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
    <section className="panel workflow-board" aria-labelledby="workflow-title">
      <div className="workflow-heading">
        <div className="overview-panel-heading">
          <span className="overview-eyebrow">VIDEO PIPELINE</span>
          <h2 id="workflow-title">Production board</h2>
        </div>
        <div className="workflow-range-tabs" role="group" aria-label="Filter videos by date">
          {DATE_RANGES.map((range) => (
            <button
              key={range.id}
              type="button"
              className={`workflow-range-button ${dateRange === range.id ? 'active' : ''}`}
              aria-pressed={dateRange === range.id}
              onClick={() => setDateRange(range.id)}
            >
              {range.label}
            </button>
          ))}
        </div>
      </div>
      <div className="workflow-board-subtitle">
        <p className="muted">{canChangeStatus ? 'Drag videos between stages or use the status menu.' : 'You have view-only access to the production board.'}</p>
        {canOpenCalendar && (
          <Link className="btn sm" href="/calendar">
            {teamAccess.role === 'owner' ? 'Schedule a video' : 'Open calendar'}
          </Link>
        )}
      </div>
      {workflowError && <p className="thumbnail-error" role="alert">{workflowError}</p>}
      {videos.length ? (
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
                  <h3>{stage.label}</h3>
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
                        {canOpenCalendar
                          ? <Link className="workflow-card-title" href={`/calendar?edit=${encodeURIComponent(video.id)}`}>{video.title}</Link>
                          : <strong className="workflow-card-title">{video.title}</strong>}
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
      ) : (
        <div className="workflow-board-empty">
          <strong>{events.some((event) => event.kind === 'post') ? 'No videos in this date range' : 'No videos on the board yet'}</strong>
          <p className="muted">Scheduled videos will appear here. You can move them through each production stage.</p>
        </div>
      )}
    </section>
  )
}
