'use client'
import Link from 'next/link'
import { useState, type FormEvent } from 'react'
import { Area, AreaChart, CartesianGrid, Tooltip, XAxis, YAxis } from 'recharts'
import ChartBox, { tooltipStyle } from './ChartBox'
import { useStore } from '@/lib/store'
import { fmt } from '@/lib/data'
import { useYouTubeVideoAnalysis } from '@/lib/useYouTubeContent'

function average(values: { value: number | null; weight: number }[]) {
  const available = values.filter((item) => item.value !== null && item.weight > 0)
  const weight = available.reduce((sum, item) => sum + item.weight, 0)
  return weight ? available.reduce((sum, item) => sum + (item.value ?? 0) * item.weight, 0) / weight : null
}

function duration(seconds: number | null) {
  if (seconds === null) return '—'
  const minutes = Math.floor(seconds / 60)
  const rest = Math.floor(seconds % 60).toString().padStart(2, '0')
  return `${minutes}:${rest}`
}

export default function ContentDetails({ videoId }: { videoId: string }) {
  const { yt } = useStore()
  const { status, item, daily, analyticsError, ctrError, typeError, error } = useYouTubeVideoAnalysis(yt.state === 'connected', videoId)
  const [editing, setEditing] = useState(false)
  const [draftTitle, setDraftTitle] = useState('')
  const [draftDescription, setDraftDescription] = useState('')
  const [draftTags, setDraftTags] = useState('')
  const [tagsDirty, setTagsDirty] = useState(false)
  const [savedContent, setSavedContent] = useState<{ title: string; description: string; tags: string[] } | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [saveMessage, setSaveMessage] = useState('')
  const totalViews = daily.reduce((sum, day) => sum + day.views, 0)
  const totalWatchHours = daily.reduce((sum, day) => sum + day.watchHours, 0)
  const totalLikes = daily.reduce((sum, day) => sum + day.likes, 0)
  const totalComments = daily.reduce((sum, day) => sum + day.comments, 0)
  const totalShares = daily.reduce((sum, day) => sum + day.shares, 0)
  const totalSubscribers = daily.reduce((sum, day) => sum + day.subscribersGained, 0)
  const totalInteractions = totalLikes + totalComments + totalShares
  const totalImpressions = daily.reduce((sum, day) => sum + (day.impressions ?? 0), 0)
  const ctrDays = daily.filter((day) => day.ctr !== null && day.impressions !== null)
  const ctrImpressions = ctrDays.reduce((sum, day) => sum + (day.impressions ?? 0), 0)
  const ctr = ctrImpressions
    ? ctrDays.reduce((sum, day) => sum + (day.ctr ?? 0) * (day.impressions ?? 0), 0) / ctrImpressions
    : null
  const avd = average(daily.map((day) => ({ value: day.averageViewDuration, weight: day.views })))
  const viewedPercentage = average(daily.map((day) => ({ value: day.averageViewPercentage, weight: day.views })))
  const chartData = daily.map((day) => ({
    date: new Date(`${day.date}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }),
    views: day.views,
  }))

  if (status === 'loading') return <div className="skeleton" style={{ height: 460 }} />
  if (status === 'disconnected') return <p className="note">Connect YouTube in Settings to see content analysis.</p>
  if (status === 'error') {
    return (
      <>
        <Link className="btn sm" href="/content">‹ All content</Link>
        <p className="note" style={{ marginTop: 14 }}>Could not load this video: {error}</p>
      </>
    )
  }
  if (!item) return <p className="note">Video details are unavailable.</p>

  const videoIdForSave = item.id
  const title = savedContent?.title ?? item.title
  const description = savedContent?.description ?? item.description
  const tags = savedContent?.tags ?? item.tags
  async function saveDetails(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSaving(true)
    setSaveError('')
    setSaveMessage('')
    try {
      const response = await fetch('/api/youtube/content', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          videoId: videoIdForSave,
          title: draftTitle,
          description: draftDescription,
          ...(tagsDirty ? { tags: draftTags.split(/\r?\n/).map((tag) => tag.trim()).filter(Boolean) } : {}),
        }),
      })
      const result = (await response.json()) as { error?: string; item?: { title: string; description: string; tags: string[] } }
      if (!response.ok || result.error || !result.item) {
        throw new Error(result.error ?? 'YouTube did not confirm the video update.')
      }
      setSavedContent(result.item)
      setEditing(false)
      setSaveMessage('Video details saved to YouTube.')
    } catch (saveFailure) {
      setSaveError(saveFailure instanceof Error ? saveFailure.message : 'Could not save video details.')
    } finally {
      setSaving(false)
    }
  }

  const stats = [
    { label: 'Lifetime views', value: fmt(item.lifetimeViews) },
    { label: 'Views · 30 days', value: analyticsError ? '—' : fmt(totalViews) },
    { label: 'CTR · 30 days', value: ctrError || ctr === null ? '—' : `${ctr.toFixed(2)}%` },
    { label: 'Impressions · 30 days', value: ctrError ? '—' : fmt(totalImpressions) },
    { label: 'Average view duration', value: analyticsError ? '—' : duration(avd) },
    { label: 'Average viewed', value: analyticsError ? '—' : viewedPercentage === null ? '—' : `${viewedPercentage.toFixed(1)}%` },
    { label: 'Watch hours · 30 days', value: analyticsError ? '—' : totalWatchHours.toFixed(1) },
    { label: 'Engagement · 30 days', value: analyticsError || !totalViews ? '—' : `${((totalInteractions / totalViews) * 100).toFixed(1)}%` },
    { label: 'Likes · 30 days', value: analyticsError ? '—' : fmt(totalLikes) },
    { label: 'Comments · 30 days', value: analyticsError ? '—' : fmt(totalComments) },
    { label: 'Shares · 30 days', value: analyticsError ? '—' : fmt(totalShares) },
    { label: 'Subscribers gained', value: analyticsError ? '—' : fmt(totalSubscribers) },
  ]

  return (
    <>
      <div className="page-head">
        <Link className="btn sm" href="/content">‹ All content</Link>
        <div className="row">
          <button
            className="btn sm"
            onClick={() => {
              setDraftTitle(title)
              setDraftDescription(description)
              setDraftTags(tags.join('\n'))
              setTagsDirty(false)
              setSaveError('')
              setSaveMessage('')
              setEditing(!editing)
            }}
          >
            {editing ? 'Cancel edit' : 'Edit details'}
          </button>
          <a className="btn sm" href={`https://www.youtube.com/watch?v=${encodeURIComponent(item.id)}`} target="_blank" rel="noreferrer">Open on YouTube ↗</a>
        </div>
      </div>
      {analyticsError && <p className="note">YouTube Analytics said: {analyticsError}</p>}
      {ctrError && <p className="note">CTR data is unavailable: {ctrError}</p>}
      {typeError && <p className="note">YouTube could not classify this upload’s format.</p>}
      {saveMessage && <p className="note" role="status">{saveMessage}</p>}
      {editing && (
        <form className="panel content-edit-form" onSubmit={(event) => void saveDetails(event)}>
          <div className="wtitle">Edit YouTube video details</div>
          <p className="muted">Changes save directly to your channel. If YouTube reports missing edit permission, reconnect YouTube in Settings and grant the requested access.</p>
          <div className="field">
            <label htmlFor="video-title">Title</label>
            <input id="video-title" value={draftTitle} maxLength={100} required onChange={(event) => setDraftTitle(event.target.value)} />
            <small className="muted">{draftTitle.trim().length}/100 characters</small>
          </div>
          <div className="field">
            <label htmlFor="video-description">Description</label>
            <textarea id="video-description" value={draftDescription} maxLength={5000} rows={7} onChange={(event) => setDraftDescription(event.target.value)} />
            <small className="muted">{draftDescription.length}/5,000 characters</small>
          </div>
          <div className="field">
            <label htmlFor="video-tags">Tags (one per line)</label>
            <textarea
              id="video-tags"
              value={draftTags}
              rows={4}
              onChange={(event) => {
                setDraftTags(event.target.value)
                setTagsDirty(true)
              }}
            />
            <small className="muted">{draftTags.length}/500 characters</small>
          </div>
          {saveError && <p className="note" role="alert">{saveError}</p>}
          <div className="row">
            <button className="btn primary" type="submit" disabled={saving || !draftTitle.trim()}>
              {saving ? 'Saving to YouTube…' : 'Save changes'}
            </button>
            <button className="btn" type="button" onClick={() => setEditing(false)} disabled={saving}>Cancel</button>
          </div>
        </form>
      )}
      <div className="content-detail-head panel">
        {item.thumbnail && <img src={item.thumbnail} alt="" />}
        <div>
          <h2>{title}</h2>
          <p className="muted">
            {item.publishedAt ? `Published ${new Date(item.publishedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}` : 'Publish date unavailable'}
            {item.durationSeconds > 0 ? ` · ${duration(item.durationSeconds)}` : ''}
          </p>
        </div>
      </div>
      <div className="stats content-detail-stats">
        {stats.map((stat) => (
          <div className="stat" key={stat.label}>
            <div className="label">{stat.label}</div>
            <div className="value">{stat.value}</div>
          </div>
        ))}
      </div>
      <section className="panel content-detail-chart">
        <div className="wtitle">Daily views · last 30 complete days</div>
        {analyticsError ? (
          <p className="muted">Daily view data is unavailable.</p>
        ) : totalViews ? (
          <ChartBox height={280}>
            <AreaChart data={chartData} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="videoViews" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" style={{ stopColor: 'var(--graph-line)', stopOpacity: 0.45 }} />
                  <stop offset="100%" style={{ stopColor: 'var(--graph-line)', stopOpacity: 0 }} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="var(--line)" vertical={false} />
              <XAxis dataKey="date" tick={{ fill: 'var(--muted)', fontSize: 11 }} tickLine={false} axisLine={false} interval={4} />
              <YAxis tick={{ fill: 'var(--muted)', fontSize: 11 }} tickLine={false} axisLine={false} tickFormatter={fmt} width={40} />
              <Tooltip contentStyle={tooltipStyle} formatter={(value: number) => fmt(value)} />
              <Area type="monotone" dataKey="views" name="Views" stroke="var(--graph-line)" strokeWidth={2.5} fill="url(#videoViews)" isAnimationActive={false} />
            </AreaChart>
          </ChartBox>
        ) : <p className="muted">No views were reported for this video in the last 30 complete days.</p>}
      </section>
      {description && (
        <section className="panel content-description">
          <div className="wtitle">Description</div>
          <p className="muted">{description}</p>
        </section>
      )}
    </>
  )
}
