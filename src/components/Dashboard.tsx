'use client'
import Link from 'next/link'
import { useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, Tooltip, XAxis, YAxis } from 'recharts'
import ChartBox, { tooltipStyle } from './ChartBox'
import { useStore } from '@/lib/store'
import { DEFAULT_WIDGETS, PLATFORMS, fmt } from '@/lib/data'
import { useYouTubeAnalytics, type DailyMetric, type YouTubeAnalytics } from '@/lib/useYouTubeAnalytics'
import { useYouTubeContent, type YouTubeContentItem } from '@/lib/useYouTubeContent'

const SIZES = [4, 6, 8, 12]
type ContentFilter = 'all' | 'shorts' | 'videos' | 'lives'

function Stats({ data }: { data: YouTubeAnalytics }) {
  const days = data.daily
  const views7 = days.slice(-7).reduce((sum, day) => sum + day.views, 0)
  const views30 = days.reduce((sum, day) => sum + day.views, 0)
  const interactions30 = days.reduce((sum, day) => sum + day.likes + day.comments + day.shares, 0)
  const engagement = data.analyticsError ? '—' : views30 > 0 ? `${((interactions30 / views30) * 100).toFixed(1)}%` : '—'
  const items = [
    { label: 'Total channel views', value: fmt(data.channel.totalViews), data: days.map((day) => day.views) },
    { label: 'Subscribers', value: data.channel.subscribers === null ? 'Hidden' : fmt(data.channel.subscribers), data: days.map((day) => day.subscribersGained) },
    { label: 'Views, last 7 days', value: data.analyticsError ? '—' : fmt(views7), data: days.map((day) => day.views) },
    { label: 'Engagement, last 30 days', value: engagement, data: days.map((day) => day.engagement) },
  ]

  return (
    <div className="stats">
      {items.map((stat, i) => (
        <div className="stat" key={stat.label}>
          <div className="label">{stat.label}</div>
          <div className="value">{stat.value}</div>
          <div className="muted">YouTube</div>
          <ChartBox height={42}>
            <AreaChart data={stat.data.map((v) => ({ v }))} margin={{ top: 4, right: 0, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id={`sp${i}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" style={{ stopColor: 'var(--graph-line)', stopOpacity: 0.5 }} />
                  <stop offset="100%" style={{ stopColor: 'var(--graph-line)', stopOpacity: 0 }} />
                </linearGradient>
              </defs>
              <Area type="monotone" dataKey="v" stroke="var(--graph-line)" strokeWidth={2} fill={`url(#sp${i})`} isAnimationActive={false} />
            </AreaChart>
          </ChartBox>
        </div>
      ))}
    </div>
  )
}

function Growth({ daily }: { daily: DailyMetric[] }) {
  const data = useMemo(
    () =>
      daily.map((day) => ({
        l: new Date(`${day.date}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }),
        views: day.views,
      })),
    [daily],
  )
  return (
    <ChartBox height={260}>
      <AreaChart data={data} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
        <defs>
          <linearGradient id="gNow" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" style={{ stopColor: 'var(--graph-line)', stopOpacity: 0.45 }} />
            <stop offset="100%" style={{ stopColor: 'var(--graph-line)', stopOpacity: 0 }} />
          </linearGradient>
        </defs>
        <CartesianGrid stroke="var(--line)" vertical={false} />
        <XAxis dataKey="l" tick={{ fill: 'var(--muted)', fontSize: 11 }} tickLine={false} axisLine={false} interval={5} />
        <YAxis tick={{ fill: 'var(--muted)', fontSize: 11 }} tickLine={false} axisLine={false} tickFormatter={fmt} width={40} />
        <Tooltip contentStyle={tooltipStyle} formatter={(v: number) => fmt(v)} />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        <Area type="monotone" dataKey="views" name="YouTube views" stroke="var(--graph-line)" strokeWidth={2.5} fill="url(#gNow)" isAnimationActive={false} />
      </AreaChart>
    </ChartBox>
  )
}

function Platforms({ data }: { data: YouTubeAnalytics }) {
  const data30 = data.daily.reduce((sum, day) => sum + day.views, 0)
  const youtube = PLATFORMS.find((platform) => platform.id === 'youtube')!
  const chartData = data30 > 0 ? [{ name: 'YouTube', value: data30, color: youtube.color }] : []
  return chartData.length ? (
    <ChartBox height={260}>
      <PieChart>
        <Tooltip contentStyle={tooltipStyle} formatter={(value: number) => fmt(value)} />
        <Pie data={chartData} dataKey="value" nameKey="name" innerRadius="58%" outerRadius="85%" paddingAngle={3} stroke="none" isAnimationActive={false}>
          {chartData.map((item) => <Cell key={item.name} fill={item.color} />)}
        </Pie>
        <Legend wrapperStyle={{ fontSize: 12 }} />
      </PieChart>
    </ChartBox>
  ) : <p className="muted">No platform views were reported for the last 30 days.</p>
}

function Activity({ daily }: { daily: DailyMetric[] }) {
  const data = Array.from({ length: 4 }, (_, week) => {
    const days = daily.slice(week * 7, (week + 1) * 7)
    return {
      week: `Week ${week + 1}`,
      Views: days.reduce((sum, day) => sum + day.views, 0),
      'Subscribers gained': days.reduce((sum, day) => sum + day.subscribersGained, 0),
    }
  })
  return (
    <ChartBox height={240}>
      <BarChart data={data} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid stroke="var(--line)" vertical={false} />
        <XAxis dataKey="week" tick={{ fill: 'var(--muted)', fontSize: 11 }} tickLine={false} axisLine={false} />
        <YAxis tick={{ fill: 'var(--muted)', fontSize: 11 }} tickLine={false} axisLine={false} tickFormatter={fmt} width={40} />
        <Tooltip contentStyle={tooltipStyle} cursor={{ fill: 'var(--soft)' }} />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        <Bar dataKey="Views" fill="var(--accent)" isAnimationActive={false} />
        <Bar dataKey="Subscribers gained" fill="var(--accent2)" isAnimationActive={false} />
      </BarChart>
    </ChartBox>
  )
}

function TopPosts({ items, status, error, ctrError, filter }: { items: YouTubeContentItem[]; status: string; error: string | null; ctrError: string | null; filter: ContentFilter }) {
  const rows = items
    .filter((item) => filter === 'all' || item.kind === filter)
    .sort((a, b) => (b.views30 ?? 0) - (a.views30 ?? 0))
    .slice(0, 5)
  if (status === 'loading') return <p className="muted">Loading your uploads…</p>
  if (status === 'error') return <p className="muted">Could not load content: {error}</p>
  if (status === 'disconnected') return <p className="muted">Reconnect YouTube to see your content.</p>
  return rows.length ? (
    <>
      <table>
        <thead>
          <tr><th>Video</th><th>Platform</th><th className="num">Views</th><th className="num">CTR</th></tr>
        </thead>
        <tbody>
          {rows.map((video) => (
            <tr key={video.id}>
              <td><Link href={`/content/${video.id}`}>{video.title}</Link></td>
              <td className="muted">YouTube</td>
              <td className="num">{video.views30 === null ? '—' : fmt(video.views30)}</td>
              <td className="num">{video.ctr === null ? '—' : `${video.ctr.toFixed(1)}%`}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {ctrError && <p className="muted" style={{ fontSize: 11, marginTop: 8 }}>{ctrError}</p>}
    </>
  ) : <p className="muted">No {filter === 'all' ? 'content' : filter} found in the loaded uploads.</p>
}

function Insight({ daily }: { daily: DailyMetric[] }) {
  const recent = daily.slice(-7).reduce((sum, day) => sum + day.views, 0)
  const previous = daily.slice(-14, -7).reduce((sum, day) => sum + day.views, 0)
  if (previous === 0) {
    return <p className="muted">YouTube received {fmt(recent)} views in the last 7 complete days. A comparison will appear when the previous period has data.</p>
  }
  const change = ((recent - previous) / previous) * 100
  return <p className="muted">YouTube views {change >= 0 ? 'increased' : 'decreased'} {Math.abs(change).toFixed(1)}% compared with the previous 7 complete days.</p>
}

const REG: Record<string, { title: string; render: (data: YouTubeAnalytics, content: { items: YouTubeContentItem[]; status: string; error: string | null; ctrError: string | null; filter: ContentFilter }) => ReactNode }> = {
  stats: { title: 'At a glance', render: (data) => <Stats data={data} /> },
  growth: { title: 'Views over time', render: (data) => <Growth daily={data.daily} /> },
  platforms: { title: 'Views by connected platform', render: (data) => <Platforms data={data} /> },
  activity: { title: 'Weekly channel activity', render: (data) => <Activity daily={data.daily} /> },
  top: { title: 'Top content, last 30 days', render: (_, content) => <TopPosts {...content} /> },
  insight: { title: 'Insight', render: (data) => <Insight daily={data.daily} /> },
}

export default function Dashboard() {
  const { widgets, setWidgets, ready, yt } = useStore()
  const [edit, setEdit] = useState(false)
  const [contentFilter, setContentFilter] = useState<ContentFilter>('all')
  const { status, data, error } = useYouTubeAnalytics(yt.state === 'connected')
  const content = useYouTubeContent(yt.state === 'connected')

  function update(id: string, patch: Partial<{ size: number; hidden: boolean }>) {
    setWidgets(widgets.map((widget) => (widget.id === id ? { ...widget, ...patch } : widget)))
  }
  function move(id: string, dir: -1 | 1) {
    const visible = widgets.filter((widget) => !widget.hidden)
    const at = visible.findIndex((widget) => widget.id === id)
    const other = visible[at + dir]
    if (!other) return
    const next = [...widgets]
    const a = next.findIndex((widget) => widget.id === id)
    const b = next.findIndex((widget) => widget.id === other.id)
    ;[next[a], next[b]] = [next[b], next[a]]
    setWidgets(next)
  }

  if (!ready) return <div className="skeleton" style={{ height: 300 }} />

  const visible = widgets.filter((widget) => !widget.hidden && REG[widget.id])
  const hidden = widgets.filter((widget) => widget.hidden && REG[widget.id])

  return (
    <>
      <div className="page-head">
        <p className="muted grow">Your live YouTube channel numbers and activity.</p>
        <button className={`btn ${edit ? 'primary' : ''}`} onClick={() => setEdit(!edit)}>
          {edit ? 'Done' : 'Edit layout'}
        </button>
      </div>
      {status === 'loading' && <p className="note">Loading live YouTube analytics…</p>}
      {status === 'disconnected' && <p className="note">Connect YouTube in Settings to see real overview data. Other platform APIs are not connected yet.</p>}
      {status === 'error' && <p className="note">Could not load live analytics: {error}</p>}
      {status === 'connected' && data?.analyticsError && <p className="note">YouTube Analytics said: {data.analyticsError}</p>}
      {status === 'connected' && data && (
        <div className="grid">
          {visible.filter((widget) => !data.analyticsError || widget.id === 'stats').map((widget, i) => (
            <section key={widget.id} className={`panel widget ${widget.id === 'insight' ? 'insight' : ''} ${edit ? 'editing' : ''}`} style={{ '--span': widget.size, '--i': i } as CSSProperties}>
              {edit && (
                <div className="wtools">
                  <button aria-label="Move earlier" onClick={() => move(widget.id, -1)}>‹</button>
                  <button aria-label="Move later" onClick={() => move(widget.id, 1)}>›</button>
                  <button aria-label="Change size" onClick={() => update(widget.id, { size: SIZES[(SIZES.indexOf(widget.size) + 1) % SIZES.length] })}>⤢</button>
                  <button aria-label="Hide" onClick={() => update(widget.id, { hidden: true })}>✕</button>
                </div>
              )}
              <div className={`wtitle ${widget.id === 'top' ? 'top-video-title' : ''}`}>
                {REG[widget.id].title}
                {widget.id === 'top' && (
                  <div className="top-video-filters" aria-label="Filter overview content">
                    {(['shorts', 'videos', 'lives', 'all'] as ContentFilter[]).map((filter) => (
                      <button
                        key={filter}
                        className={`tab ${contentFilter === filter ? 'on' : ''}`}
                        aria-pressed={contentFilter === filter}
                        onClick={() => setContentFilter(filter)}
                      >
                        {filter === 'lives' ? 'Lives' : filter[0].toUpperCase() + filter.slice(1)}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              {REG[widget.id].render(data, { items: content.items, status: content.status, error: content.error, ctrError: content.ctrError, filter: contentFilter })}
            </section>
          ))}
        </div>
      )}

      {edit && (
        <div className="panel" style={{ marginTop: 14 }}>
          <div className="wtitle">Hidden widgets</div>
          <div className="row">
            {hidden.length === 0 && <span className="muted">Nothing hidden.</span>}
            {hidden.map((widget) => (
              <button key={widget.id} className="btn sm" onClick={() => update(widget.id, { hidden: false })}>+ {REG[widget.id].title}</button>
            ))}
            <button className="btn sm danger" style={{ marginLeft: 'auto' }} onClick={() => setWidgets(DEFAULT_WIDGETS)}>Reset layout</button>
          </div>
        </div>
      )}
    </>
  )
}
