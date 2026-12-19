import { NextRequest, NextResponse } from 'next/server'
import { errorText, getAccessToken, googleConfigured, googleGet } from '@/lib/google'
import { requireWorkspaceOwner } from '@/lib/team/server'

export const dynamic = 'force-dynamic'

const day = (date: Date) => date.toISOString().slice(0, 10)
const daysAgo = (days: number) => {
  const date = new Date()
  date.setUTCDate(date.getUTCDate() - days)
  return date
}

type Report = { rows?: (string | number)[][] }
const CTR_UNAVAILABLE = 'YouTube’s official Analytics API does not expose video thumbnail impressions or thumbnail click-through rate.'
type VideoSnippet = {
  title?: string
  description?: string
  publishedAt?: string
  categoryId?: string
  channelId?: string
  tags?: string[]
  defaultLanguage?: string
  defaultAudioLanguage?: string
  localized?: Record<string, { title?: string; description?: string }>
  liveBroadcastContent?: string
  thumbnails?: Record<string, { url?: string }>
}
type Video = {
  id: string
  snippet?: VideoSnippet
  contentDetails?: { duration?: string }
  statistics?: { viewCount?: string }
  liveStreamingDetails?: Record<string, unknown>
}

function parseDuration(value = '') {
  const match = value.match(/^P(?:(\d+)D)?T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/)
  if (!match) return 0
  return Number(match[1] ?? 0) * 86400
    + Number(match[2] ?? 0) * 3600
    + Number(match[3] ?? 0) * 60
    + Number(match[4] ?? 0)
}

function analyticsUrl(startDate: string, endDate: string, dimensions: string, metrics: string, filters?: string) {
  const params = new URLSearchParams({
    ids: 'channel==MINE',
    startDate,
    endDate,
    dimensions,
    metrics,
    maxResults: '200',
  })
  if (filters) params.set('filters', filters)
  return `https://youtubeanalytics.googleapis.com/v2/reports?${params.toString()}`
}

function contentMetrics(coreRows: (string | number)[][], coreOk: boolean) {
  const core = new Map(coreRows.map((row) => [String(row[0]), row.slice(1)]))
  return (id: string) => {
    const values = core.get(id)
    const views = values ? Number(values[0]) || 0 : coreOk ? 0 : null
    return {
      views30: views,
      watchHours30: values ? Math.round(((Number(values[1]) || 0) / 60) * 10) / 10 : coreOk ? 0 : null,
      averageViewDuration: values ? Number(values[2]) || null : null,
      averageViewPercentage: values ? Number(values[3]) || null : null,
      likes30: values ? Number(values[4]) || 0 : coreOk ? 0 : null,
      comments30: values ? Number(values[5]) || 0 : coreOk ? 0 : null,
      shares30: values ? Number(values[6]) || 0 : coreOk ? 0 : null,
      subscribersGained30: values ? Number(values[7]) || 0 : coreOk ? 0 : null,
      impressions30: null,
      ctr: null,
    }
  }
}

async function getAccess(req: NextRequest): Promise<{ token: string; response?: never } | { token: null; response: NextResponse }> {
  const refresh = req.cookies.get('yt_refresh')?.value
  if (!refresh || !googleConfigured()) return { token: null, response: NextResponse.json({ connected: false }) }
  const token = await getAccessToken(refresh)
  if (token) return { token }
  const response = NextResponse.json({ connected: false, expired: true })
  response.cookies.delete('yt_refresh')
  return { token: null, response }
}

export async function GET(req: NextRequest) {
  const forbidden = await requireWorkspaceOwner(req)
  if (forbidden) return forbidden
  const auth = await getAccess(req)
  if (!auth.token) return auth.response

  const params = req.nextUrl.searchParams
  const videoId = params.get('videoId')
  if (videoId) {
    if (!/^[\w-]{11}$/.test(videoId)) return NextResponse.json({ connected: true, error: 'Invalid YouTube video ID.' }, { status: 400 })
    return getVideoAnalysis(auth.token, videoId)
  }

  const channel = await googleGet(
    auth.token,
    'https://www.googleapis.com/youtube/v3/channels?part=contentDetails&mine=true',
  )
  if (!channel.ok) return NextResponse.json({ connected: true, error: errorText(channel.json) })
  const uploadPlaylist = ((channel.json.items as { contentDetails?: { relatedPlaylists?: { uploads?: string } } }[] | undefined)?.[0]
    ?.contentDetails?.relatedPlaylists?.uploads)
  if (!uploadPlaylist) return NextResponse.json({ connected: true, error: 'Could not find this channel’s uploads playlist.' })

  const playlistParams = new URLSearchParams({
    part: 'snippet,contentDetails',
    playlistId: uploadPlaylist,
    maxResults: '50',
  })
  const pageToken = params.get('pageToken')
  if (pageToken) playlistParams.set('pageToken', pageToken)
  const playlist = await googleGet(
    auth.token,
    'https://www.googleapis.com/youtube/v3/playlistItems?' + playlistParams.toString(),
  )
  if (!playlist.ok) return NextResponse.json({ connected: true, error: errorText(playlist.json) })

  const playlistItems = (playlist.json.items as {
    snippet?: VideoSnippet & { resourceId?: { videoId?: string } }
    contentDetails?: { videoId?: string; videoPublishedAt?: string }
  }[] | undefined) ?? []
  const ids = playlistItems
    .map((item) => item.contentDetails?.videoId ?? item.snippet?.resourceId?.videoId)
    .filter((id): id is string => Boolean(id))
  if (!ids.length) {
    return NextResponse.json({ connected: true, items: [], nextPageToken: playlist.json.nextPageToken ?? null })
  }

  const videos = await googleGet(
    auth.token,
    'https://www.googleapis.com/youtube/v3/videos?part=snippet,contentDetails,statistics,liveStreamingDetails&id=' + encodeURIComponent(ids.join(',')),
  )
  if (!videos.ok) return NextResponse.json({ connected: true, error: errorText(videos.json) })
  const videoItems = (videos.json.items as Video[] | undefined) ?? []
  const byId = new Map(videoItems.map((video) => [video.id, video]))
  const start = day(daysAgo(30))
  const end = day(daysAgo(1))
  const filters = `video==${ids.join(',')}`
  const [coreReport, typeReport] = await Promise.all([
    googleGet(auth.token, analyticsUrl(start, end, 'video', 'views,estimatedMinutesWatched,averageViewDuration,averageViewPercentage,likes,comments,shares,subscribersGained', filters)),
    googleGet(auth.token, analyticsUrl('2019-01-01', end, 'video,creatorContentType', 'views', filters)),
  ])
  const coreRows = (coreReport.json as Report).rows ?? []
  const typeRows = (typeReport.json as Report).rows ?? []
  const getMetrics = contentMetrics(coreRows, coreReport.ok)
  const types = new Map(typeRows.map((row) => [String(row[0]), String(row[1])]))

  const items = ids.map((id) => {
    const video = byId.get(id)
    const playlistItem = playlistItems.find((item) => (item.contentDetails?.videoId ?? item.snippet?.resourceId?.videoId) === id)
    const snippet = video?.snippet ?? playlistItem?.snippet
    const reportedType = types.get(id)
    const durationSeconds = parseDuration(video?.contentDetails?.duration)
    const isLive = reportedType === 'LIVE_STREAM'
      || Boolean(video?.liveStreamingDetails)
      || ['live', 'upcoming'].includes(snippet?.liveBroadcastContent ?? '')
    const kind = isLive
      ? 'lives'
      : (durationSeconds > 0 && durationSeconds < 60) || reportedType === 'SHORTS'
        ? 'shorts'
        : reportedType === 'UNSPECIFIED' || durationSeconds === 0
          ? 'unknown'
          : reportedType === 'VIDEO_ON_DEMAND' || !reportedType
          ? 'videos'
          : 'unknown'
    return {
      id,
      title: snippet?.title ?? 'Untitled video',
      description: snippet?.description ?? '',
      thumbnail: snippet?.thumbnails?.medium?.url ?? snippet?.thumbnails?.default?.url ?? null,
      publishedAt: video?.snippet?.publishedAt ?? playlistItem?.contentDetails?.videoPublishedAt ?? playlistItem?.snippet?.publishedAt ?? '',
      tags: snippet?.tags ?? [],
      durationSeconds,
      kind,
      lifetimeViews: Number(video?.statistics?.viewCount ?? 0),
      ...getMetrics(id),
    }
  })

  return NextResponse.json({
    connected: true,
    items,
    nextPageToken: playlist.json.nextPageToken ?? null,
    analyticsError: coreReport.ok ? null : errorText(coreReport.json),
    ctrError: CTR_UNAVAILABLE,
    typeError: typeReport.ok ? null : errorText(typeReport.json),
  })
}

export async function PATCH(req: NextRequest) {
  const forbidden = await requireWorkspaceOwner(req)
  if (forbidden) return forbidden
  const auth = await getAccess(req)
  if (!auth.token) return auth.response

  let body: { videoId?: unknown; title?: unknown; description?: unknown; tags?: unknown }
  try {
    body = (await req.json()) as typeof body
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 })
  }
  const videoId = typeof body.videoId === 'string' ? body.videoId : ''
  const title = typeof body.title === 'string' ? body.title.trim() : ''
  const description = typeof body.description === 'string' ? body.description : ''
  let tags: string[] | undefined
  if (body.tags !== undefined) {
    if (!Array.isArray(body.tags) || body.tags.some((tag) => typeof tag !== 'string')) {
      return NextResponse.json({ error: 'Tags must be a list of text values.' }, { status: 400 })
    }
    tags = body.tags.map((tag: string) => tag.trim()).filter(Boolean)
    if (tags.join(',').length > 500) return NextResponse.json({ error: 'Video tags must total 500 characters or fewer.' }, { status: 400 })
  }
  if (!/^[\w-]{11}$/.test(videoId)) return NextResponse.json({ error: 'Invalid YouTube video ID.' }, { status: 400 })
  if (!title || title.length > 100) return NextResponse.json({ error: 'Video titles must contain 1–100 characters.' }, { status: 400 })
  if (description.length > 5000) return NextResponse.json({ error: 'Video descriptions must be 5,000 characters or fewer.' }, { status: 400 })

  const channelResponse = await googleGet(auth.token, 'https://www.googleapis.com/youtube/v3/channels?part=id&mine=true')
  if (!channelResponse.ok) return NextResponse.json({ error: errorText(channelResponse.json) }, { status: channelResponse.status })
  const channelId = ((channelResponse.json.items as { id?: string }[] | undefined) ?? [])[0]?.id
  if (!channelId) return NextResponse.json({ error: 'Could not identify your YouTube channel.' }, { status: 404 })

  const videoResponse = await googleGet(
    auth.token,
    `https://www.googleapis.com/youtube/v3/videos?part=snippet&id=${encodeURIComponent(videoId)}`,
  )
  if (!videoResponse.ok) return NextResponse.json({ error: errorText(videoResponse.json) }, { status: videoResponse.status })
  const video = ((videoResponse.json.items as { id: string; snippet?: VideoSnippet }[] | undefined) ?? [])[0]
  if (!video?.snippet) return NextResponse.json({ error: 'This video could not be found or is no longer available.' }, { status: 404 })
  if (video.snippet.channelId !== channelId) return NextResponse.json({ error: 'You can only edit videos owned by your connected channel.' }, { status: 403 })
  if (!video.snippet.categoryId) return NextResponse.json({ error: 'YouTube did not return this video’s category, so it cannot be safely updated.' }, { status: 422 })

  const snippet = {
    title,
    description,
    categoryId: video.snippet.categoryId,
    tags: tags ?? video.snippet.tags ?? [],
    ...(video.snippet.defaultLanguage ? { defaultLanguage: video.snippet.defaultLanguage } : {}),
    ...(video.snippet.defaultAudioLanguage ? { defaultAudioLanguage: video.snippet.defaultAudioLanguage } : {}),
    ...(video.snippet.localized ? { localized: video.snippet.localized } : {}),
  }
  const response = await fetch('https://www.googleapis.com/youtube/v3/videos?part=snippet', {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${auth.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ id: videoId, snippet }),
    cache: 'no-store',
  })
  const result = (await response.json().catch(() => ({}))) as Record<string, unknown>
  if (!response.ok) return NextResponse.json({ error: errorText(result) }, { status: response.status })
  return NextResponse.json({
    success: true,
    item: {
      id: videoId,
      title,
      description,
      tags: tags ?? video.snippet.tags ?? [],
    },
  })
}

async function getVideoAnalysis(token: string, videoId: string) {
  const videoResponse = await googleGet(
    token,
    `https://www.googleapis.com/youtube/v3/videos?part=snippet,contentDetails,statistics,liveStreamingDetails&id=${encodeURIComponent(videoId)}`,
  )
  if (!videoResponse.ok) return NextResponse.json({ connected: true, error: errorText(videoResponse.json) })
  const video = ((videoResponse.json.items as Video[] | undefined) ?? [])[0]
  if (!video) return NextResponse.json({ connected: true, error: 'This video could not be found or is no longer available.' }, { status: 404 })

  const start = day(daysAgo(30))
  const end = day(daysAgo(1))
  const filters = `video==${videoId}`
  const [dailyReport, typeReport] = await Promise.all([
    googleGet(token, analyticsUrl(start, end, 'day', 'views,estimatedMinutesWatched,averageViewDuration,averageViewPercentage,likes,comments,shares,subscribersGained', filters)),
    googleGet(token, analyticsUrl('2019-01-01', end, 'video,creatorContentType', 'views', filters)),
  ])
  const dailyRows = (dailyReport.json as Report).rows ?? []
  const typeRow = ((typeReport.json as Report).rows ?? [])[0]
  const dailyByDate = new Map(dailyRows.map((row) => [String(row[0]), row.slice(1)]))
  const daily = dailyReport.ok
    ? Array.from({ length: 30 }, (_, i) => {
        const date = day(daysAgo(30 - i))
        const values = dailyByDate.get(date) ?? []
        return {
          date,
          views: Number(values[0]) || 0,
          watchHours: Math.round(((Number(values[1]) || 0) / 60) * 10) / 10,
          averageViewDuration: Number(values[2]) || null,
          averageViewPercentage: Number(values[3]) || null,
          likes: Number(values[4]) || 0,
          comments: Number(values[5]) || 0,
          shares: Number(values[6]) || 0,
          subscribersGained: Number(values[7]) || 0,
          impressions: null,
          ctr: null,
        }
      })
    : []

  const snippet = video.snippet
  const creatorType = typeof typeRow?.[1] === 'string' ? typeRow[1] : ''
  const durationSeconds = parseDuration(video.contentDetails?.duration)
  const isLive = creatorType === 'LIVE_STREAM'
    || Boolean(video.liveStreamingDetails)
    || ['live', 'upcoming'].includes(snippet?.liveBroadcastContent ?? '')
  const reportedType = isLive
    ? 'lives'
    : (durationSeconds > 0 && durationSeconds < 60) || creatorType === 'SHORTS'
      ? 'shorts'
      : creatorType === 'UNSPECIFIED' || durationSeconds === 0
        ? 'unknown'
        : creatorType === 'VIDEO_ON_DEMAND' || !creatorType
        ? 'videos'
        : 'unknown'
  return NextResponse.json({
    connected: true,
    item: {
      id: video.id,
      title: snippet?.title ?? 'Untitled video',
      description: snippet?.description ?? '',
      thumbnail: snippet?.thumbnails?.high?.url ?? snippet?.thumbnails?.medium?.url ?? null,
      publishedAt: snippet?.publishedAt ?? '',
      tags: snippet?.tags ?? [],
      durationSeconds,
      kind: reportedType,
      lifetimeViews: Number(video.statistics?.viewCount ?? 0),
    },
    daily,
    analyticsError: dailyReport.ok ? null : errorText(dailyReport.json),
    ctrError: CTR_UNAVAILABLE,
    typeError: typeReport.ok ? null : errorText(typeReport.json),
  })
}
