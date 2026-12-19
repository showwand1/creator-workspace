'use client'
import { useCallback, useEffect, useState } from 'react'

export type ContentKind = 'shorts' | 'videos' | 'lives' | 'unknown'
export type YouTubeContentItem = {
  id: string
  title: string
  description: string
  thumbnail: string | null
  publishedAt: string
  tags: string[]
  durationSeconds: number
  kind: ContentKind
  lifetimeViews: number
  views30: number | null
  watchHours30: number | null
  averageViewDuration: number | null
  averageViewPercentage: number | null
  likes30: number | null
  comments30: number | null
  shares30: number | null
  subscribersGained30: number | null
  impressions30: number | null
  ctr: number | null
}

export type ContentDailyMetric = {
  date: string
  views: number
  watchHours: number
  averageViewDuration: number | null
  averageViewPercentage: number | null
  likes: number
  comments: number
  shares: number
  subscribersGained: number
  impressions: number | null
  ctr: number | null
}

type ListResult = {
  connected?: boolean
  items?: YouTubeContentItem[]
  nextPageToken?: string | null
  analyticsError?: string | null
  ctrError?: string | null
  typeError?: string | null
  error?: string
}

type ListState = {
  status: 'loading' | 'connected' | 'disconnected' | 'error'
  items: YouTubeContentItem[]
  nextPageToken: string | null
  loadingMore: boolean
  analyticsError: string | null
  ctrError: string | null
  typeError: string | null
  error: string | null
}

export function useYouTubeContent(connected: boolean) {
  const [state, setState] = useState<ListState>({
    status: connected ? 'loading' : 'disconnected',
    items: [],
    nextPageToken: null,
    loadingMore: false,
    analyticsError: null,
    ctrError: null,
    typeError: null,
    error: null,
  })

  useEffect(() => {
    if (!connected) {
      setState({
        status: 'disconnected',
        items: [],
        nextPageToken: null,
        loadingMore: false,
        analyticsError: null,
        ctrError: null,
        typeError: null,
        error: null,
      })
      return
    }
    const controller = new AbortController()
    setState((previous) => ({ ...previous, status: 'loading', items: [], error: null }))
    void fetch('/api/youtube/content', { cache: 'no-store', signal: controller.signal })
      .then(async (response) => {
        const result = (await response.json()) as ListResult
        if (!response.ok || result.error) throw new Error(result.error ?? 'Could not load YouTube content.')
        if (!result.connected) {
          setState((previous) => ({ ...previous, status: 'disconnected', items: [] }))
          return
        }
        setState({
          status: 'connected',
          items: result.items ?? [],
          nextPageToken: result.nextPageToken ?? null,
          loadingMore: false,
          analyticsError: result.analyticsError ?? null,
          ctrError: result.ctrError ?? null,
          typeError: result.typeError ?? null,
          error: null,
        })
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        setState((previous) => ({
          ...previous,
          status: 'error',
          error: error instanceof Error ? error.message : 'Could not load YouTube content.',
        }))
      })
    return () => controller.abort()
  }, [connected])

  const loadMore = useCallback(async () => {
    if (!state.nextPageToken || state.loadingMore) return
    const token = state.nextPageToken
    setState((previous) => ({ ...previous, loadingMore: true, error: null }))
    try {
      const response = await fetch(`/api/youtube/content?pageToken=${encodeURIComponent(token)}`, { cache: 'no-store' })
      const result = (await response.json()) as ListResult
      if (!response.ok || result.error) throw new Error(result.error ?? 'Could not load more YouTube content.')
      if (!result.connected) {
        setState((previous) => ({ ...previous, status: 'disconnected', loadingMore: false }))
        return
      }
      setState((previous) => ({
        ...previous,
        items: [...previous.items, ...(result.items ?? [])],
        nextPageToken: result.nextPageToken ?? null,
        loadingMore: false,
        analyticsError: result.analyticsError ?? previous.analyticsError,
        ctrError: result.ctrError ?? previous.ctrError,
        typeError: result.typeError ?? previous.typeError,
      }))
    } catch (error) {
      setState((previous) => ({
        ...previous,
        loadingMore: false,
        error: error instanceof Error ? error.message : 'Could not load more YouTube content.',
      }))
    }
  }, [state.loadingMore, state.nextPageToken])

  return { ...state, loadMore }
}

type DetailResult = {
  connected?: boolean
  item?: YouTubeContentItem
  daily?: ContentDailyMetric[]
  analyticsError?: string | null
  ctrError?: string | null
  typeError?: string | null
  error?: string
}

type DetailState = {
  status: 'loading' | 'connected' | 'disconnected' | 'error'
  item: YouTubeContentItem | null
  daily: ContentDailyMetric[]
  analyticsError: string | null
  ctrError: string | null
  typeError: string | null
  error: string | null
}

export function useYouTubeVideoAnalysis(connected: boolean, videoId: string) {
  const [state, setState] = useState<DetailState>({
    status: 'loading',
    item: null,
    daily: [],
    analyticsError: null,
    ctrError: null,
    typeError: null,
    error: null,
  })

  useEffect(() => {
    if (!connected) {
      setState({ status: 'disconnected', item: null, daily: [], analyticsError: null, ctrError: null, typeError: null, error: null })
      return
    }
    const controller = new AbortController()
    setState({ status: 'loading', item: null, daily: [], analyticsError: null, ctrError: null, typeError: null, error: null })
    void fetch(`/api/youtube/content?videoId=${encodeURIComponent(videoId)}`, {
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(async (response) => {
        const result = (await response.json()) as DetailResult
        if (!response.ok || result.error) throw new Error(result.error ?? 'Could not load this video’s analysis.')
        if (!result.connected) {
          setState({ status: 'disconnected', item: null, daily: [], analyticsError: null, ctrError: null, typeError: null, error: null })
          return
        }
        setState({
          status: 'connected',
          item: result.item ?? null,
          daily: result.daily ?? [],
          analyticsError: result.analyticsError ?? null,
          ctrError: result.ctrError ?? null,
          typeError: result.typeError ?? null,
          error: null,
        })
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        setState({
          status: 'error',
          item: null,
          daily: [],
          analyticsError: null,
          ctrError: null,
          typeError: null,
          error: error instanceof Error ? error.message : 'Could not load this video’s analysis.',
        })
      })
    return () => controller.abort()
  }, [connected, videoId])

  return state
}
