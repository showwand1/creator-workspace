'use client'
import Link from 'next/link'
import { useMemo, useState } from 'react'
import { useStore } from '@/lib/store'
import { useYouTubeContent, type ContentKind } from '@/lib/useYouTubeContent'

type Filter = 'all' | 'shorts' | 'videos' | 'lives'
const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'shorts', label: 'Shorts' },
  { id: 'videos', label: 'Videos' },
  { id: 'lives', label: 'Lives' },
]

const KIND_LABEL: Record<ContentKind, string> = {
  shorts: 'Short',
  videos: 'Video',
  lives: 'Live',
  unknown: 'Unclassified',
}

const number = (value: number) => new Intl.NumberFormat('en-GB').format(value)
const duration = (value: number | null) => {
  if (value === null) return '—'
  const minutes = Math.floor(value / 60)
  const seconds = Math.floor(value % 60).toString().padStart(2, '0')
  return `${minutes}:${seconds}`
}

export default function Content() {
  const { yt } = useStore()
  const { status, items, nextPageToken, loadingMore, loadMore, analyticsError, ctrError, typeError, error } =
    useYouTubeContent(yt.state === 'connected')
  const [filter, setFilter] = useState<Filter>('all')

  const filtered = useMemo(
    () => items.filter((item) => filter === 'all' || item.kind === filter),
    [filter, items],
  )

  return (
    <>
      <div className="page-head">
        <p className="muted grow">Your YouTube uploads, with channel analytics for the last 30 complete days.</p>
        <div className="tabs" aria-label="Filter content">
          {FILTERS.map((item) => (
            <button key={item.id} className={`tab ${filter === item.id ? 'on' : ''}`} onClick={() => setFilter(item.id)}>
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {status === 'loading' && <div className="skeleton" style={{ height: 300 }} />}
      {status === 'disconnected' && <p className="note">Connect YouTube in Settings to see your channel content and analytics.</p>}
      {status === 'error' && <p className="note">Could not load YouTube content: {error}</p>}
      {status === 'connected' && (
        <>
          {analyticsError && <p className="note">YouTube Analytics said: {analyticsError} Lifetime views are still available.</p>}
          {ctrError && <p className="note">CTR data is unavailable: {ctrError}</p>}
          {typeError && <p className="note">YouTube could not classify some uploads by format. Those uploads appear under All as unclassified.</p>}
          {!typeError && items.some((item) => item.kind === 'unknown') && <p className="note">Some uploads have no available format classification. They remain visible under All but are omitted from the Shorts, Videos, and Lives filters.</p>}
          {!analyticsError && <p className="note">Average view duration and engagement are for the last 30 complete days. Videos under 60 seconds are classified as Shorts. Views shown on each card are lifetime channel totals.</p>}
          {filtered.length ? (
            <div className="content-library">
              {filtered.map((item) => (
                <Link className="panel content-card" href={`/content/${item.id}`} key={item.id}>
                  <div className="content-thumb">
                    {item.thumbnail ? <img src={item.thumbnail} alt="" /> : <span>No thumbnail</span>}
                    <span className="content-kind">{KIND_LABEL[item.kind]}</span>
                  </div>
                  <div className="content-card-title">{item.title}</div>
                  <div className="content-published">
                    {item.publishedAt ? new Date(item.publishedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Publish date unavailable'}
                  </div>
                  <div className="content-metrics">
                    <span><b>{number(item.lifetimeViews)}</b><small>Views</small></span>
                    <span><b>{item.ctr === null ? '—' : `${item.ctr.toFixed(2)}%`}</b><small>CTR · 30d</small></span>
                    <span><b>{duration(item.averageViewDuration)}</b><small>AVD · 30d</small></span>
                  </div>
                </Link>
              ))}
            </div>
          ) : (
            <div className="panel muted">{items.length ? `No ${filter === 'lives' ? 'live streams' : filter} found in the loaded uploads.` : 'No uploads were found on this channel.'}</div>
          )}
          {error && <p className="note" style={{ marginTop: 14 }}>{error}</p>}
          {nextPageToken && (
            <div className="row" style={{ justifyContent: 'center', marginTop: 18 }}>
              <button className="btn" onClick={() => void loadMore()} disabled={loadingMore}>
                {loadingMore ? 'Loading…' : 'Load more content'}
              </button>
            </div>
          )}
        </>
      )}
    </>
  )
}
