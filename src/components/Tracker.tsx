'use client'
import Link from 'next/link'
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import Globe from './Globe'
import { useStore } from '@/lib/store'
import { playSfx } from '@/lib/sfx'
import UpcomingSchedule from './UpcomingSchedule'

type Week = { views: number; watchHours: number; engagement: number }
type Revenue = { amount: number; currency: string } | { unavailable: true } | null
type Live = {
  title: string
  thumb: string | null
  subs: number | null
  subsHidden: boolean
  week: Week | null
  revenue: Revenue
  error: string | null
  refreshKey: number // changes every time subscribers refresh (restarts the countdown bar)
}

const DEMO: Live = {
  title: 'Your channel',
  thumb: null,
  subs: 12480,
  subsHidden: false,
  week: { views: 84200, watchHours: 3120.5, engagement: 7.4 },
  revenue: { amount: 1240.5, currency: 'USD' },
  error: null,
  refreshKey: 0,
}

const SUBS_EVERY = 20_000 // subscriber count refreshes every 20 seconds
const WEEK_EVERY = 5 * 60_000 // 7-day stats change slowly, so every 5 minutes

function useTrackerData(connected: boolean, wantRevenue: boolean) {
  const [live, setLive] = useState<Live | null>(null)
  const wantRev = useRef(wantRevenue)
  wantRev.current = wantRevenue

  const loadSubs = useCallback(async () => {
    try {
      const j = (await (await fetch('/api/youtube/stats?scope=subs', { cache: 'no-store' })).json()) as {
        connected?: boolean; title?: string; thumb?: string | null; subs?: number | null; subsHidden?: boolean; error?: string
      }
      if (!j.connected) return
      setLive((p) => ({
        title: j.title ?? p?.title ?? 'Your channel',
        thumb: j.thumb ?? p?.thumb ?? null,
        subs: j.subs ?? p?.subs ?? null,
        subsHidden: Boolean(j.subsHidden),
        week: p?.week ?? null,
        revenue: p?.revenue ?? null,
        error: j.error ?? null,
        refreshKey: (p?.refreshKey ?? 0) + 1,
      }))
    } catch {}
  }, [])

  const loadWeek = useCallback(async () => {
    try {
      const j = (await (await fetch(`/api/youtube/stats?scope=week${wantRev.current ? '&revenue=1' : ''}`, { cache: 'no-store' })).json()) as {
        connected?: boolean; title?: string; thumb?: string | null; subs?: number | null; subsHidden?: boolean; week?: Week; revenue?: Revenue; error?: string; weekError?: string
      }
      if (!j.connected) return
      setLive((p) => ({
        title: j.title ?? p?.title ?? 'Your channel',
        thumb: j.thumb ?? p?.thumb ?? null,
        subs: j.subs ?? p?.subs ?? null,
        subsHidden: Boolean(j.subsHidden),
        week: j.week ?? p?.week ?? null,
        revenue: j.revenue ?? (wantRev.current ? p?.revenue ?? null : null),
        error: j.error ?? j.weekError ?? null,
        refreshKey: (p?.refreshKey ?? 0) + 1,
      }))
    } catch {
      setLive((p) => p ?? { ...DEMO, subs: null, week: null, revenue: null, error: 'Could not reach YouTube. Will try again.' })
    }
  }, [])

  useEffect(() => {
    if (!connected) {
      setLive(null)
      return
    }
    void loadWeek()
    const a = setInterval(loadSubs, SUBS_EVERY)
    const b = setInterval(loadWeek, WEEK_EVERY)
    return () => {
      clearInterval(a)
      clearInterval(b)
    }
  }, [connected, loadSubs, loadWeek])

  // Load the earnings as soon as the tick box is switched on.
  useEffect(() => {
    if (connected && wantRevenue) void loadWeek()
  }, [wantRevenue, connected, loadWeek])

  return connected ? live : DEMO
}

// Numbers glide to their new value instead of jumping.
function Rolling({ value }: { value: number }) {
  const [shown, setShown] = useState(value)
  const from = useRef(value)
  useEffect(() => {
    const start = performance.now()
    const a = from.current
    let raf = 0
    const step = (t: number) => {
      const k = Math.min((t - start) / 1200, 1)
      const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2
      const v = Math.round(a + (value - a) * e)
      setShown(v)
      from.current = v
      if (k < 1) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [value])
  return <>{shown.toLocaleString('en-GB')}</>
}

function Stage({ data, demo, avatar, showRevenue }: { data: Live; demo: boolean; avatar: string | null; showRevenue: boolean }) {
  const { settings } = useStore()
  const logo = avatar ?? data.thumb
  const onLand = useCallback(() => playSfx('ping'), [])
  const rev = data.revenue

  return (
    <div className="stage">
      <Globe onLand={onLand} still={settings.reduceMotion} />

      <div className="stage-center">
        <div className="avatar">
          {logo ? <img src={logo} alt={`${data.title} logo`} /> : <span>{data.title.slice(0, 1).toUpperCase()}</span>}
        </div>
        <div className="subs">
          {data.subs === null ? '—' : <Rolling value={data.subs} />}
        </div>
        <div className="subs-label">{data.subsHidden ? 'subscribers (hidden on your channel)' : 'subscribers'}</div>
        {!demo && <div className="meter" key={data.refreshKey}><i /></div>}
        {demo && <div className="subs-label" style={{ marginTop: 4 }}>Demo numbers</div>}
      </div>

      {showRevenue && (
        <div className="rev-pill">
          <span className="muted">Earned, last 30 days</span>
          <b>
            {rev && 'amount' in rev
              ? new Intl.NumberFormat('en-GB', { style: 'currency', currency: rev.currency }).format(rev.amount)
              : rev && 'unavailable' in rev
                ? 'Not available'
                : '…'}
          </b>
        </div>
      )}

      <div className="stage-stats">
        <div className="mini">
          <span>Views, 7 days</span>
          <b>{data.week ? data.week.views.toLocaleString('en-GB') : '…'}</b>
        </div>
        <div className="mini mid">
          <span>Engagement, 7 days</span>
          <b>{data.week ? data.week.engagement + '%' : '…'}</b>
        </div>
        <div className="mini">
          <span>Watch hours, 7 days</span>
          <b>{data.week ? data.week.watchHours.toLocaleString('en-GB') : '…'}</b>
        </div>
      </div>
    </div>
  )
}

function useStars() {
  return useMemo(() => {
    let s = 7
    const rnd = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646
    const make = (n: number, big: number) =>
      Array.from({ length: n }, () => `${(rnd() * 100).toFixed(1)}vw ${(rnd() * 100).toFixed(1)}vh 0 ${(rnd() * big).toFixed(1)}px rgba(255,255,255,${(0.35 + rnd() * 0.6).toFixed(2)})`).join(',')
    return { near: make(60, 1.2), far: make(110, 0.6) }
  }, [])
}

export default function Tracker() {
  const { ready, yt, settings, avatar, teamAccess } = useStore()
  const connected = teamAccess.role === 'owner' && yt.state === 'connected'
  const data = useTrackerData(connected, settings.showRevenue)
  const [cine, setCine] = useState(false)
  const [on, setOn] = useState(false)
  const viaFullscreen = useRef(false)
  const stars = useStars()

  const enter = useCallback(() => {
    playSfx('cinema')
    setCine(true)
    requestAnimationFrame(() => requestAnimationFrame(() => setOn(true)))
    if (settings.cinemaFullscreen && document.documentElement.requestFullscreen) {
      viaFullscreen.current = true
      document.documentElement.requestFullscreen().catch(() => { viaFullscreen.current = false })
    }
  }, [settings.cinemaFullscreen])

  const exit = useCallback(() => {
    playSfx('cinemaOut')
    setOn(false)
    viaFullscreen.current = false
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => null)
    setTimeout(() => setCine(false), 900)
  }, [])

  useEffect(() => {
    if (!cine) return
    const key = (e: KeyboardEvent) => e.key === 'Escape' && exit()
    const fs = () => {
      if (viaFullscreen.current && !document.fullscreenElement) exit()
    }
    window.addEventListener('keydown', key)
    document.addEventListener('fullscreenchange', fs)
    return () => {
      window.removeEventListener('keydown', key)
      document.removeEventListener('fullscreenchange', fs)
    }
  }, [cine, exit])

  if (!ready) return <div className="skeleton" style={{ height: 520 }} />

  if (teamAccess.role === 'editor') {
    return (
      <div className="tracker-page">
        <p className="note">Channel metrics are private to the workspace owner. Your access is limited to the shared publishing schedule.</p>
        <UpcomingSchedule postsOnly />
      </div>
    )
  }

  if (yt.state === 'loading' || !data) return <div className="skeleton" style={{ height: 520 }} />

  const demo = !connected

  return (
    <div className="tracker-page">
      {demo && (
        <p className="note">
          Showing demo numbers. <Link href="/settings" style={{ color: 'var(--accent)' }}>Connect YouTube in Settings</Link> to see your own channel here.
        </p>
      )}
      {connected && data.error && <p className="note">YouTube said: {data.error}</p>}

      <div className="panel" style={{ padding: 0, overflow: 'hidden' }}>
        {!cine && <Stage data={data} demo={demo} avatar={avatar} showRevenue={settings.showRevenue} />}
      </div>
      <div className="row" style={{ justifyContent: 'center', marginTop: 16 }}>
        <button className="btn primary" data-sfx="none" onClick={enter}>Go cinematic</button>
      </div>
      <div className="tracker-upcoming">
        <UpcomingSchedule postsOnly />
      </div>

      {cine &&
        createPortal(
          <div className={`cine ${on ? 'on' : ''}`}>
            <div className="cine-bg" />
            <div className="cine-stars far" style={{ boxShadow: stars.far }} />
            <div className="cine-stars near" style={{ boxShadow: stars.near }} />
            <Stage data={data} demo={demo} avatar={avatar} showRevenue={settings.showRevenue} />
            <div className="cine-vignette" />
            <div className="bar top" />
            <div className="bar bottom">
              <button className="btn" data-sfx="none" onClick={exit} style={{ '--i': 0 } as CSSProperties}>‹ Exit cinematic</button>
              <span className="muted" style={{ marginLeft: 'auto', fontSize: 12 }}>Press Esc to leave</span>
            </div>
          </div>,
          document.body,
        )}
    </div>
  )
}
