export type Platform = 'youtube' | 'instagram' | 'tiktok' | 'x'
export type WorkspaceGoal = {
  title: string
  startDate: string
  endDate: string
  notes: string
}

export const PLATFORMS: { id: Platform; name: string; short: string; color: string; weight: number }[] = [
  { id: 'youtube', name: 'YouTube', short: 'YT', color: '#ff5d73', weight: 1 },
  { id: 'instagram', name: 'Instagram', short: 'IG', color: '#e879f9', weight: 0.6 },
  { id: 'tiktok', name: 'TikTok', short: 'TT', color: '#2dd4bf', weight: 1.4 },
  { id: 'x', name: 'X', short: 'X', color: '#a5b4fc', weight: 0.3 },
]

export type Preset = {
  id: string
  name: string
  accent: string
  accent2: string
  graphLineColor: string
  bg: string
  hud: boolean
}

// The starter preset uses a warm, editorial palette and keeps the HUD optional.
export const JARVIS: Preset = {
  id: 'jarvis',
  name: 'Studio',
  accent: '#496b55',
  accent2: '#b66b4b',
  graphLineColor: '#496b55',
  bg: '#f4f2ec',
  hud: false,
}

export type WidgetCfg = { id: string; size: number; hidden: boolean }

export const DEFAULT_WIDGETS: WidgetCfg[] = [
  { id: 'stats', size: 12, hidden: false },
  { id: 'growth', size: 8, hidden: false },
  { id: 'platforms', size: 4, hidden: false },
  { id: 'activity', size: 6, hidden: false },
  { id: 'top', size: 6, hidden: false },
  { id: 'insight', size: 12, hidden: false },
]

export type CalEvent = {
  id: string
  title: string
  date: string // YYYY-MM-DD
  time: string // HH:MM
  kind: 'personal' | 'post'
  workflowStatus?: 'idea' | 'recorded' | 'edited' | 'published'
  scriptHtml?: string
  scriptVideoRefs?: string[]
  platforms: Platform[]
  description?: string
  tags?: string[]
  thumbnail?: string
  thumbnailFileName?: string
  thumbnailKey?: string
  thumbnailPath?: string
  editorLink?: string
  editorLinkShared?: boolean
}

export function normalizeHttpUrl(value: string) {
  if (!value.trim()) return undefined
  try {
    const url = new URL(value.trim())
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : undefined
  } catch {
    return undefined
  }
}

// ---------- demo data (replaced by real numbers once APIs are connected) ----------
export function makeSeries(n: number, base: number, seed: number) {
  return Array.from({ length: n }, (_, i) => {
    const wave = Math.sin(i / 2.7 + seed) * 0.18 + Math.sin(i / 1.3 + seed * 2) * 0.07
    const trend = (i / n) * 0.35
    return Math.round(base * (1 + wave + trend))
  })
}

export function dayLabels(n: number) {
  const out: string[] = []
  const now = new Date()
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(now)
    d.setDate(now.getDate() - i)
    out.push(d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }))
  }
  return out
}

export const fmt = (n: number) =>
  n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'K' : String(n)

export function isLight(hex: string) {
  const n = parseInt(hex.slice(1), 16)
  const r = n >> 16
  const g = (n >> 8) & 255
  const b = n & 255
  return 0.299 * r + 0.587 * g + 0.114 * b > 150
}

export type Settings = {
  sfx: boolean
  sfxVolume: number // 0 to 1
  uiSounds: boolean
  trackerSounds: boolean
  reduceMotion: boolean
  cinemaFullscreen: boolean
  showRevenue: boolean
}

export const DEFAULT_SETTINGS: Settings = {
  sfx: true,
  sfxVolume: 0.6,
  uiSounds: true,
  trackerSounds: true,
  reduceMotion: false,
  cinemaFullscreen: true,
  showRevenue: false,
}
