'use client'
import { useEffect, useState } from 'react'

export type DailyMetric = {
  date: string
  views: number
  watchHours: number
  likes: number
  comments: number
  shares: number
  subscribersGained: number
  engagement: number
}

export type YouTubeAnalytics = {
  channel: {
    totalViews: number
    subscribers: number | null
    videos: number
  }
  daily: DailyMetric[]
  analyticsError?: string
}

type State = {
  status: 'loading' | 'connected' | 'disconnected' | 'error'
  data: YouTubeAnalytics | null
  error: string | null
}

export function useYouTubeAnalytics(connected: boolean): State {
  const [state, setState] = useState<State>({
    status: connected ? 'loading' : 'disconnected',
    data: null,
    error: null,
  })

  useEffect(() => {
    if (!connected) {
      setState({ status: 'disconnected', data: null, error: null })
      return
    }

    const controller = new AbortController()
    setState({ status: 'loading', data: null, error: null })

    void (async () => {
      try {
        const response = await fetch('/api/youtube/stats?scope=analytics', {
          cache: 'no-store',
          signal: controller.signal,
        })
        const result = (await response.json()) as YouTubeAnalytics & { connected?: boolean; error?: string }
        if (!response.ok) throw new Error(result.error ?? 'Could not load YouTube analytics.')
        if (!result.connected) {
          setState({ status: 'disconnected', data: null, error: null })
          return
        }
        if (result.error) throw new Error(result.error)
        if (!result.channel) throw new Error('YouTube channel data is unavailable.')
        setState({ status: 'connected', data: result, error: null })
      } catch (error) {
        if (controller.signal.aborted) return
        setState({
          status: 'error',
          data: null,
          error: error instanceof Error ? error.message : 'Could not load YouTube analytics.',
        })
      }
    })()

    return () => controller.abort()
  }, [connected])

  return state
}
