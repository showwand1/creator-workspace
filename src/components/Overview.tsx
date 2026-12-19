'use client'
import Link from 'next/link'
import { normalizeHttpUrl, type CalEvent } from '@/lib/data'
import { useStore } from '@/lib/store'
import UpcomingSchedule from './UpcomingSchedule'

function isUpcoming(event: CalEvent, now: Date) {
  return new Date(`${event.date}T${event.time}`) >= now
}

export default function Overview() {
  const { events } = useStore()
  const now = new Date()
  const upcoming = events.filter((event) => isUpcoming(event, now))
  const posts = upcoming.filter((event) => event.kind === 'post').length
  const personal = upcoming.filter((event) => event.kind === 'personal').length
  const linkedEdits = events
    .filter((event) => event.kind === 'post' && event.editorLink && normalizeHttpUrl(event.editorLink))
    .sort((a, b) => `${b.date}T${b.time}`.localeCompare(`${a.date}T${a.time}`))
  const handoffs = linkedEdits.slice(0, 4)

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
              <div><strong>{linkedEdits.length}</strong><span>Editor links</span></div>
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
                  <a key={event.id} href={normalizeHttpUrl(event.editorLink ?? '')} target="_blank" rel="noreferrer" className="handoff-item">
                    {event.thumbnail
                      ? <img src={event.thumbnail} alt="" />
                      : <span className="handoff-placeholder">▶</span>}
                    <span><strong>{event.title}</strong><small>{event.date} · Open finished edit ↗</small></span>
                  </a>
                ))}
              </div>
            ) : (
              <p className="muted">Add a finished-edit link to a scheduled post and it will appear here.</p>
            )}
          </section>
        </aside>
      </div>
    </div>
  )
}
