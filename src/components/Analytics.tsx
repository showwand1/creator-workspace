'use client'
import { useMemo, useState } from 'react'
import { Bar, BarChart, CartesianGrid, Line, LineChart, Tooltip, XAxis, YAxis, Legend } from 'recharts'
import ChartBox, { tooltipStyle } from './ChartBox'
import { useStore } from '@/lib/store'
import { PLATFORMS, fmt, type Platform } from '@/lib/data'
import { useYouTubeAnalytics } from '@/lib/useYouTubeAnalytics'

export default function Analytics() {
  const [pick, setPick] = useState<'all' | Platform>('all')
  const { yt } = useStore()
  const { status, data, error } = useYouTubeAnalytics(yt.state === 'connected')
  const supportedPick = pick === 'all' || pick === 'youtube'

  const growth = useMemo(
    () =>
      (data?.daily ?? []).map((day) => ({
        l: new Date(`${day.date}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }),
        Followers: day.subscribersGained,
        Views: day.views,
      })),
    [data],
  )

  const totalViews = (data?.daily ?? []).reduce((sum, day) => sum + day.views, 0)
  const totalInteractions = (data?.daily ?? []).reduce((sum, day) => sum + day.likes + day.comments + day.shares, 0)
  const engagementRate = totalViews > 0 ? (totalInteractions / totalViews) * 100 : null
  const engagement = engagementRate === null ? [] : [{ name: 'YouTube', rate: +engagementRate.toFixed(1), color: '#ff5d73' }]

  return (
    <>
      <div className="page-head">
        <div className="tabs">
          <button className={`tab ${pick === 'all' ? 'on' : ''}`} onClick={() => setPick('all')}>All</button>
          {PLATFORMS.map((p) => (
            <button key={p.id} className={`tab ${pick === p.id ? 'on' : ''}`} onClick={() => setPick(p.id)}>{p.name}</button>
          ))}
        </div>
      </div>
      {status === 'loading' && <p className="note">Loading live YouTube analytics…</p>}
      {status === 'disconnected' && <p className="note">Connect YouTube in Settings to see live analytics. Other platform APIs are not connected yet.</p>}
      {status === 'error' && <p className="note">Could not load live analytics: {error}</p>}
      {status === 'connected' && (
        <>
          {!supportedPick && <p className="note">{PLATFORMS.find((p) => p.id === pick)?.name} does not have a live API connection yet.</p>}
          {supportedPick && data?.analyticsError && <p className="note">YouTube Analytics said: {data.analyticsError}</p>}
          {supportedPick && !data?.analyticsError && <p className="note">Live YouTube data for the last 30 complete days. Other platforms are not included until their official APIs are connected.</p>}
        </>
      )}
      {supportedPick && status === 'connected' && !data?.analyticsError && (
        <div className="grid">
          <section className="panel widget" style={{ '--span': 12, '--i': 0 } as React.CSSProperties}>
            <div className="wtitle">Subscribers gained and views, last 30 days</div>
            <ChartBox height={300}>
              <LineChart data={growth} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid stroke="var(--line)" vertical={false} />
                <XAxis dataKey="l" tick={{ fill: 'var(--muted)', fontSize: 11 }} tickLine={false} axisLine={false} interval={4} />
                <YAxis tick={{ fill: 'var(--muted)', fontSize: 11 }} tickLine={false} axisLine={false} tickFormatter={fmt} width={40} />
                <Tooltip contentStyle={tooltipStyle} formatter={(v: number) => fmt(v)} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Line type="monotone" dataKey="Views" stroke="var(--graph-line)" strokeWidth={2.5} dot={false} isAnimationActive={false} />
                <Line type="monotone" dataKey="Followers" name="Subscribers gained" stroke="var(--accent2)" strokeWidth={2.5} dot={false} isAnimationActive={false} />
              </LineChart>
            </ChartBox>
          </section>
          <section className="panel widget" style={{ '--span': 12, '--i': 1 } as React.CSSProperties}>
            <div className="wtitle">YouTube engagement rate, last 30 days</div>
            {engagement.length ? (
              <ChartBox height={240}>
                <BarChart data={engagement} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke="var(--line)" vertical={false} />
                  <XAxis dataKey="name" tick={{ fill: 'var(--muted)', fontSize: 11 }} tickLine={false} axisLine={false} />
                  <YAxis tick={{ fill: 'var(--muted)', fontSize: 11 }} tickLine={false} axisLine={false} width={28} />
                  <Tooltip contentStyle={tooltipStyle} cursor={{ fill: 'var(--soft)' }} />
                  <Bar dataKey="rate" name="Engagement %" fill="var(--accent)" radius={[6, 6, 0, 0]} isAnimationActive={false} />
                </BarChart>
              </ChartBox>
            ) : <p className="muted">No YouTube views were reported for this period.</p>}
          </section>
        </div>
      )}
    </>
  )
}
