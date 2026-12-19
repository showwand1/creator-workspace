'use client'
import Link from 'next/link'
import { useState } from 'react'
import { normalizeHttpUrl, PLATFORMS, type CalEvent } from '@/lib/data'
import { useStore } from '@/lib/store'

type ScheduleFilter = 'all' | 'posts' | 'personal'

function eventDateTime(event: CalEvent) {
  return new Date(`${event.date}T${event.time}`)
}

function formatEventDate(event: CalEvent) {
  return eventDateTime(event).toLocaleString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    hour: 'numeric',
    minute: '2-digit',
  })
}

export default function UpcomingSchedule({ postsOnly = false }: { postsOnly?: boolean }) {
  const { events, teamAccess } = useStore()
  const [filter, setFilter] = useState<ScheduleFilter>('all')
  const [selected, setSelected] = useState<CalEvent | null>(null)
  const today = new Date()
  const upcoming = events
    .filter((event) => eventDateTime(event) >= today && (!postsOnly || event.kind === 'post'))
    .filter((event) => filter === 'all' || (filter === 'posts' ? event.kind === 'post' : event.kind === 'personal'))
    .sort((a, b) => eventDateTime(a).getTime() - eventDateTime(b).getTime())
  const editorUrl = selected?.editorLink ? normalizeHttpUrl(selected.editorLink) : undefined
  const platforms = selected?.platforms.map((id) => PLATFORMS.find((platform) => platform.id === id)?.name).filter(Boolean) ?? []
  const canEditSelected = teamAccess.role === 'owner'
  const canAddFinishedLink = teamAccess.role === 'owner' || (
    teamAccess.permissions.sections.includes('calendar') && teamAccess.permissions.calendarAccess === 'finished_links'
  )

  return (
    <>
      <section className={`panel upcoming-widget ${postsOnly ? 'posts-only' : ''}`}>
        <div className="upcoming-header">
          <div>
            <span className="overview-eyebrow">{postsOnly ? 'PUBLISHING QUEUE' : 'YOUR CALENDAR'}</span>
            <h2>{postsOnly ? 'Scheduled posts' : 'Coming up'}</h2>
            <p className="muted">{postsOnly ? 'Upcoming videos, ready for the next step.' : 'Select an item to see its details and thumbnail.'}</p>
          </div>
          <Link className="btn sm" href="/calendar">Open calendar <span aria-hidden="true">↗</span></Link>
        </div>

        {!postsOnly && (
          <div className="upcoming-tabs" role="tablist" aria-label="Filter upcoming calendar items">
            {([
              ['all', 'All'],
              ['posts', 'Posts'],
              ['personal', 'Personal'],
            ] as const).map(([id, label]) => (
              <button
                key={id}
                role="tab"
                aria-selected={filter === id}
                className={`tab ${filter === id ? 'on' : ''}`}
                onClick={() => setFilter(id)}
              >
                {label}
              </button>
            ))}
          </div>
        )}

        {upcoming.length ? (
          <div className="upcoming-list">
            {upcoming.map((event) => {
              const date = eventDateTime(event)
              return (
                <button className="upcoming-item" key={event.id} onClick={() => setSelected(event)}>
                  <span className="upcoming-date">
                    <strong>{date.toLocaleDateString('en-GB', { day: 'numeric' })}</strong>
                    <span>{date.toLocaleDateString('en-GB', { month: 'short' })}</span>
                  </span>
                  {event.kind === 'post' && event.thumbnail
                    ? <img className="upcoming-thumb" src={event.thumbnail} alt="" />
                    : <span className={`upcoming-placeholder ${event.kind}`} aria-hidden="true">{event.kind === 'post' ? '▶' : '✦'}</span>}
                  <span className="upcoming-copy">
                    <span className={`upcoming-kind ${event.kind}`}>{event.kind === 'post' ? 'Scheduled post' : 'Personal'}</span>
                    <strong>{event.title || 'Untitled item'}</strong>
                    <span>{date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}{event.kind === 'post' && event.platforms.length ? ` · ${event.platforms.length} platform${event.platforms.length === 1 ? '' : 's'}` : ''}</span>
                  </span>
                  <span className="upcoming-arrow" aria-hidden="true">›</span>
                </button>
              )
            })}
          </div>
        ) : (
          <div className="upcoming-empty">
            <span aria-hidden="true">⌁</span>
            <strong>{postsOnly ? 'No scheduled posts coming up' : 'Nothing scheduled yet'}</strong>
            <p>{postsOnly ? 'Your upcoming posts will appear here.' : 'Add a video or personal reminder to your calendar.'}</p>
            <Link href="/calendar" className="btn sm">Add to calendar</Link>
          </div>
        )}
      </section>

      {selected && (
        <div className="upcoming-detail-overlay" onClick={() => setSelected(null)}>
          <section
            className="panel upcoming-detail"
            role="dialog"
            aria-modal="true"
            aria-labelledby="upcoming-detail-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="upcoming-detail-top">
              <span className={`upcoming-kind ${selected.kind}`}>{selected.kind === 'post' ? 'Scheduled post' : 'Personal item'}</span>
              <button className="icon-btn" aria-label="Close details" onClick={() => setSelected(null)}>×</button>
            </div>
            <h2 id="upcoming-detail-title">{selected.title || 'Untitled item'}</h2>
            <p className="upcoming-detail-date">{formatEventDate(selected)}</p>
            {selected.kind === 'post' && selected.thumbnail && (
              <img className="upcoming-detail-thumb" src={selected.thumbnail} alt={`Thumbnail for ${selected.title}`} />
            )}
            {selected.kind === 'post' && selected.description && (
              <div className="upcoming-detail-section">
                <h3>Description</h3>
                <p className="upcoming-description">{selected.description}</p>
              </div>
            )}
            {selected.kind === 'post' && selected.tags && selected.tags.length > 0 && (
              <div className="upcoming-detail-section">
                <h3>Tags</h3>
                <div className="upcoming-tags">{selected.tags.map((tag) => <span key={tag}>{tag}</span>)}</div>
              </div>
            )}
            {selected.kind === 'post' && (
              <>
                <div className="upcoming-detail-section">
                  <h3>Platforms</h3>
                  <p>{platforms.length ? platforms.join(', ') : 'No platforms selected'}</p>
                </div>
                <div className="upcoming-detail-section">
                  <h3>Finished edit</h3>
                  {editorUrl
                    ? <a href={editorUrl} target="_blank" rel="noreferrer">{selected.editorLink} ↗</a>
                    : <p className="muted">No editor link added yet.</p>}
                </div>
              </>
            )}
            <div className="row upcoming-detail-actions">
              {(canEditSelected || (canAddFinishedLink && selected.kind === 'post')) && (
                <Link className="btn primary" href={`/calendar?edit=${encodeURIComponent(selected.id)}`}>
                  {canEditSelected ? 'Edit in calendar' : 'Add finished-edit link'}
                </Link>
              )}
              <button className="btn" onClick={() => setSelected(null)}>Close</button>
            </div>
          </section>
        </div>
      )}
    </>
  )
}
