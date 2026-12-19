import { NextRequest, NextResponse } from 'next/server'
import { errorText, getAccessToken, googleConfigured, googleGet } from '@/lib/google'
import { requireWorkspaceOwner } from '@/lib/team/server'

export const dynamic = 'force-dynamic'

const day = (d: Date) => d.toISOString().slice(0, 10)
const daysAgo = (n: number) => {
  const d = new Date()
  d.setUTCDate(d.getUTCDate() - n)
  return d
}

type Report = { rows?: (string | number)[][] }

// scope=status | subs : channel name, picture, subscriber count (cheap)
// scope=week          : also the last 7 days of views, watch hours and engagement
// scope=analytics     : channel totals and daily metrics for the last 30 days
// add &revenue=1      : also the last 30 days of estimated earnings
export async function GET(req: NextRequest) {
  const forbidden = await requireWorkspaceOwner(req)
  if (forbidden) return forbidden
  const refresh = req.cookies.get('yt_refresh')?.value
  if (!refresh || !googleConfigured()) return NextResponse.json({ connected: false })

  const token = await getAccessToken(refresh)
  if (!token) {
    const res = NextResponse.json({ connected: false, expired: true })
    res.cookies.delete('yt_refresh')
    return res
  }

  const params = req.nextUrl.searchParams
  const scope = params.get('scope') ?? 'subs'

  const ch = await googleGet(token, 'https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&mine=true')
  if (!ch.ok) return NextResponse.json({ connected: true, error: errorText(ch.json) })

  const item = (ch.json.items as { snippet?: { title?: string; thumbnails?: Record<string, { url?: string }> }; statistics?: { viewCount?: string; subscriberCount?: string; videoCount?: string; hiddenSubscriberCount?: boolean } }[] | undefined)?.[0]
  if (!item) return NextResponse.json({ connected: true, error: 'No YouTube channel was found on this Google account.' })

  const out: Record<string, unknown> = {
    connected: true,
    title: item.snippet?.title ?? 'Your channel',
    thumb: item.snippet?.thumbnails?.medium?.url ?? item.snippet?.thumbnails?.default?.url ?? null,
    subs: item.statistics?.hiddenSubscriberCount ? null : Number(item.statistics?.subscriberCount ?? 0),
    subsHidden: Boolean(item.statistics?.hiddenSubscriberCount),
    channel: {
      totalViews: Number(item.statistics?.viewCount ?? 0),
      subscribers: item.statistics?.hiddenSubscriberCount ? null : Number(item.statistics?.subscriberCount ?? 0),
      videos: Number(item.statistics?.videoCount ?? 0),
    },
    at: Date.now(),
  }

  if (scope === 'analytics') {
    const end = day(daysAgo(1))
    const start = day(daysAgo(30))
    const q = new URLSearchParams({
      ids: 'channel==MINE',
      startDate: start,
      endDate: end,
      dimensions: 'day',
      metrics: 'views,estimatedMinutesWatched,likes,comments,shares,subscribersGained',
      sort: 'day',
      maxResults: '30',
    })
    const report = await googleGet(token, 'https://youtubeanalytics.googleapis.com/v2/reports?' + q.toString())
    if (report.ok) {
      const byDate = new Map<string, number[]>()
      for (const row of ((report.json as Report).rows ?? [])) {
        if (typeof row[0] !== 'string') continue
        byDate.set(row[0], row.slice(1).map((value) => Number(value) || 0))
      }
      out.daily = Array.from({ length: 30 }, (_, i) => {
        const date = day(daysAgo(30 - i))
        const [views = 0, minutes = 0, likes = 0, comments = 0, shares = 0, subscribersGained = 0] = byDate.get(date) ?? []
        return {
          date,
          views,
          watchHours: Math.round((minutes / 60) * 10) / 10,
          likes,
          comments,
          shares,
          subscribersGained,
          engagement: views > 0 ? Math.round(((likes + comments + shares) / views) * 1000) / 10 : 0,
        }
      })
    } else {
      out.analyticsError = errorText(report.json)
      out.daily = []
    }

    return NextResponse.json(out)
  }

  if (scope === 'week') {
    const end = day(daysAgo(1)) // newest day Google usually has complete
    const start = day(daysAgo(7))
    const q = new URLSearchParams({
      ids: 'channel==MINE',
      startDate: start,
      endDate: end,
      metrics: 'views,estimatedMinutesWatched,likes,comments,shares,subscribersGained',
    })
    const a = await googleGet(token, 'https://youtubeanalytics.googleapis.com/v2/reports?' + q.toString())
    if (a.ok) {
      const r = ((a.json as Report).rows?.[0] ?? [0, 0, 0, 0, 0, 0]) as number[]
      const [views, minutes, likes, comments, shares, gained] = r
      out.week = {
        views,
        watchHours: Math.round((minutes / 60) * 10) / 10,
        engagement: views > 0 ? Math.round(((likes + comments + shares) / views) * 1000) / 10 : 0,
        subscribersGained: gained,
      }
    } else {
      out.weekError = errorText(a.json)
    }

    if (params.get('revenue') === '1') {
      const rq = new URLSearchParams({
        ids: 'channel==MINE',
        startDate: day(daysAgo(30)),
        endDate: end,
        metrics: 'estimatedRevenue',
      })
      const rv = await googleGet(token, 'https://youtubeanalytics.googleapis.com/v2/reports?' + rq.toString())
      if (rv.ok) {
        const amount = ((rv.json as Report).rows?.[0]?.[0] ?? 0) as number
        out.revenue = { amount: Math.round(amount * 100) / 100, currency: 'USD' }
      } else {
        out.revenue = { unavailable: true }
      }
    }
  }

  return NextResponse.json(out)
}
