'use client'
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  DEFAULT_SETTINGS,
  DEFAULT_WIDGETS,
  JARVIS,
  isLight,
  type CalEvent,
  type Platform,
  type Preset,
  type Settings,
  type WorkspaceGoal,
  type WidgetCfg,
} from './data'
import { setSfxConfig } from './sfx'
import { getSupabase } from './supabase/client'

// Saves a value in the browser (localStorage) so it survives a refresh.
function useLocal<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(initial)
  const [ready, setReady] = useState(false)
  useEffect(() => {
    try {
      const raw = localStorage.getItem(key)
      if (raw) setValue(JSON.parse(raw) as T)
    } catch {}
    setReady(true)
  }, [key])
  useEffect(() => {
    if (!ready) return
    try {
      localStorage.setItem(key, JSON.stringify(value))
    } catch {}
  }, [key, value, ready])
  return [value, setValue, ready] as const
}

const THUMBNAIL_DB = 'creator-workspace-thumbnails'

function openThumbnailDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(THUMBNAIL_DB, 1)
    request.onupgradeneeded = () => request.result.createObjectStore('thumbnails')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('Could not open thumbnail storage.'))
  })
}

async function thumbnailRequest<T>(
  mode: IDBTransactionMode,
  createRequest: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const database = await openThumbnailDatabase()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction('thumbnails', mode)
    const request = createRequest(transaction.objectStore('thumbnails'))
    let result: T
    request.onsuccess = () => { result = request.result }
    request.onerror = () => reject(request.error ?? new Error('Could not access thumbnail storage.'))
    transaction.oncomplete = () => {
      database.close()
      resolve(result)
    }
    transaction.onerror = () => {
      database.close()
      reject(transaction.error ?? new Error('Could not access thumbnail storage.'))
    }
    transaction.onabort = () => {
      database.close()
      reject(transaction.error ?? new Error('Thumbnail storage was interrupted.'))
    }
  })
}

export type TeamAccess = {
  ready: boolean
  mode: 'demo' | 'cloud' | 'error'
  role: 'owner' | 'editor'
  workspaceId?: string
  permissions: {
    sections: string[]
    calendarAccess: 'read_only' | 'finished_links' | 'full_edit'
    productionAccess: 'hidden' | 'view' | 'edit'
    scriptAccess: 'hidden' | 'view' | 'edit'
  }
  error?: string
}

const OWNER_ACCESS = {
  sections: ['overview', 'analytics', 'content', 'tracker', 'calendar', 'veo', 'settings', 'team'],
  calendarAccess: 'full_edit' as const,
  productionAccess: 'edit' as const,
  scriptAccess: 'edit' as const,
}

function useTeamAccess() {
  const [access, setAccess] = useState<TeamAccess>({
    ready: false,
    mode: 'demo',
    role: 'owner',
    permissions: OWNER_ACCESS,
  })

  useEffect(() => {
    let active = true
    if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
      setAccess({ ready: true, mode: 'demo', role: 'owner', permissions: OWNER_ACCESS })
      return () => { active = false }
    }
    fetch('/api/team/me', { cache: 'no-store' })
      .then(async (response) => {
        const body = await response.json() as { role?: 'owner' | 'editor'; workspaceId?: string; permissions?: TeamAccess['permissions']; error?: string }
        if (!response.ok) throw new Error(body.error ?? 'Could not load workspace access.')
        if (active) setAccess({
          ready: true,
          mode: 'cloud',
          role: body.role ?? 'editor',
          workspaceId: body.workspaceId,
          permissions: body.permissions ?? {
            sections: ['overview', 'tracker', 'calendar'],
            calendarAccess: 'read_only',
            productionAccess: 'view',
            scriptAccess: 'view',
          },
        })
      })
      .catch((error: unknown) => {
        if (active) setAccess({
          ready: true,
          mode: 'error',
          role: 'editor',
          permissions: { sections: [], calendarAccess: 'read_only', productionAccess: 'hidden', scriptAccess: 'hidden' },
          error: error instanceof Error ? error.message : 'Could not load workspace access.',
        })
      })
    return () => { active = false }
  }, [])
  return access
}

async function loadLocalEvents(urls: string[]) {
  const raw = localStorage.getItem('cw:events')
  const stored = raw ? JSON.parse(raw) as CalEvent[] : []
  let migrated = false
  const loaded = await Promise.all(stored.map(async (event) => {
    let thumbnail: string | undefined
    let thumbnailKey = event.thumbnailKey
    if (event.thumbnail?.startsWith('data:')) {
      const blob = await (await fetch(event.thumbnail)).blob()
      thumbnailKey = event.id
      await thumbnailRequest('readwrite', (store) => store.put(blob, thumbnailKey as string))
      thumbnail = URL.createObjectURL(blob)
      urls.push(thumbnail)
      migrated = true
    } else if (event.thumbnailKey) {
      const blob = await thumbnailRequest<Blob | undefined>('readonly', (store) => store.get(event.thumbnailKey as string))
      if (blob) {
        thumbnail = URL.createObjectURL(blob)
        urls.push(thumbnail)
      }
    }
    return { ...event, thumbnail, thumbnailKey }
  }))
  if (migrated) localStorage.setItem('cw:events', JSON.stringify(loaded.map(({ thumbnail, ...event }) => event)))
  return loaded
}

async function uploadCloudEvent(event: CalEvent) {
  let savedEvent = { ...event }
  if (event.thumbnail?.startsWith('data:') || event.thumbnail?.startsWith('blob:')) {
    const blob = await (await fetch(event.thumbnail)).blob()
    if (!blob.type.startsWith('image/')) throw new Error('Thumbnail must be an image.')
    const allocationResponse = await fetch('/api/team/calendar/thumbnail', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ eventId: event.id, fileName: event.thumbnailFileName, contentType: blob.type }),
    })
    const allocation = await allocationResponse.json() as { path?: string; token?: string; error?: string }
    if (!allocationResponse.ok || !allocation.path || !allocation.token) {
      throw new Error(allocation.error ?? 'Could not prepare thumbnail upload.')
    }
    const supabase = getSupabase()
    if (!supabase) throw new Error('Supabase browser client is not available.')
    const { error } = await supabase.storage.from('workspace-thumbnails')
      .uploadToSignedUrl(allocation.path, allocation.token, blob, { contentType: blob.type })
    if (error) throw new Error(`Could not upload original thumbnail: ${error.message}`)
    savedEvent = { ...event, thumbnail: undefined, thumbnailKey: undefined, thumbnailPath: allocation.path }
  }
  const response = await fetch('/api/team/calendar', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(savedEvent),
  })
  const body = await response.json() as { event?: CalEvent; error?: string }
  if (!response.ok) throw new Error(body.error ?? 'Could not save calendar item.')
  if (!body.event) throw new Error('Calendar service did not return the saved item.')
  return body.event
}

function useEvents(access: TeamAccess) {
  const [events, setEvents] = useState<CalEvent[]>([])
  const [ready, setReady] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const eventsRef = useRef<CalEvent[]>([])

  useEffect(() => {
    if (!access.ready) return
    let active = true
    const urls: string[] = []
    const setCurrentEvents = (next: CalEvent[]) => {
      eventsRef.current = next
      setEvents(next)
    }
    const requestJson = async (url: string, init?: RequestInit) => {
      const response = await fetch(url, init)
      const body = await response.json() as { events?: CalEvent[]; event?: CalEvent; error?: string }
      if (!response.ok) throw new Error(body.error ?? 'Calendar request failed.')
      return body
    }
    async function loadEvents() {
      try {
        if (access.mode === 'error') throw new Error(access.error ?? 'Could not load workspace access.')
        if (access.mode === 'demo') {
          setCurrentEvents(await loadLocalEvents(urls))
        } else {
          const remote = (await requestJson('/api/team/calendar', { cache: 'no-store' })).events ?? []
          if (remote.length === 0 && access.role === 'owner' && localStorage.getItem('cw:team-calendar-migrated') !== 'yes') {
            const localEvents = await loadLocalEvents(urls)
            const imported: string[] = []
            try {
              for (const localEvent of localEvents) {
                const { thumbnailKey: _key, thumbnailPath: _path, ...plainEvent } = localEvent
                const event = await uploadCloudEvent(plainEvent)
                if (event) {
                  imported.push(localEvent.id)
                  remote.push(event)
                }
              }
              localStorage.setItem('cw:team-calendar-migrated', 'yes')
            } catch (migrationError) {
              await Promise.all(imported.map((id) => fetch(`/api/team/calendar?id=${encodeURIComponent(id)}`, { method: 'DELETE' })))
              throw migrationError
            }
          }
          if (active) setCurrentEvents(remote)
        }
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Could not load calendar events.')
      } finally {
        if (active) setReady(true)
      }
    }
    void loadEvents()
    return () => {
      active = false
      urls.forEach((url) => URL.revokeObjectURL(url))
    }
  }, [access.ready, access.mode, access.role, access.error])

  const saveEvent = useCallback(async (event: CalEvent) => {
    if (access.mode === 'error') throw new Error(access.error ?? 'Workspace access is unavailable.')
    if (access.mode === 'cloud') {
      let body: { event?: CalEvent; error?: string }
      if (access.role === 'editor') {
        const canEditWorkflow = access.permissions.productionAccess === 'edit' &&
          access.permissions.sections.some((section) => ['overview', 'calendar'].includes(section))
        const canEditHandoff = access.permissions.sections.includes('calendar') && access.permissions.calendarAccess === 'finished_links'
        const canEditScripts = access.permissions.sections.includes('calendar') && access.permissions.scriptAccess === 'edit'
        const response = await fetch('/api/team/calendar', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: event.id,
            ...(canEditHandoff ? {
              editorLink: event.editorLink ?? '',
              editorLinkShared: event.editorLinkShared ?? false,
            } : {}),
            ...(canEditScripts ? {
              scriptHtml: event.scriptHtml ?? '',
              scriptVideoRefs: event.scriptVideoRefs ?? [],
            } : {}),
            ...(canEditWorkflow && event.workflowStatus ? { workflowStatus: event.workflowStatus } : {}),
          }),
        })
        body = await response.json()
        if (!response.ok) throw new Error(body.error ?? 'Could not save calendar item update.')
      } else {
        const savedEvent = await uploadCloudEvent(event)
        body = { event: savedEvent }
      }
      if (!body.event) throw new Error('Calendar service did not return the saved item.')
      const next = eventsRef.current.some((item) => item.id === event.id)
        ? eventsRef.current.map((item) => item.id === event.id ? body.event as CalEvent : item)
        : [...eventsRef.current, body.event]
      eventsRef.current = next
      setEvents(next)
      setError(null)
      return
    }

    const previous = eventsRef.current.find((item) => item.id === event.id)
    let thumbnail: string | undefined
    let thumbnailKey: string | undefined
    if (event.thumbnail?.startsWith('data:')) {
      const blob = await (await fetch(event.thumbnail)).blob()
      thumbnailKey = event.id
      await thumbnailRequest('readwrite', (store) => store.put(blob, thumbnailKey as string))
      thumbnail = URL.createObjectURL(blob)
    } else if (event.thumbnail?.startsWith('blob:')) {
      thumbnail = event.thumbnail
      thumbnailKey = event.thumbnailKey ?? event.id
    }
    if (!thumbnailKey && previous?.thumbnailKey) {
      await thumbnailRequest('readwrite', (store) => store.delete(event.id))
    }

    const saved = { ...event, thumbnail, thumbnailKey }
    const next = eventsRef.current.some((item) => item.id === event.id)
      ? eventsRef.current.map((item) => item.id === event.id ? saved : item)
      : [...eventsRef.current, saved]
    try {
      localStorage.setItem('cw:events', JSON.stringify(next.map(({ thumbnail: _thumbnail, ...item }) => item)))
    } catch (saveError) {
      if (thumbnail && thumbnail !== event.thumbnail) URL.revokeObjectURL(thumbnail)
      throw saveError
    }
    eventsRef.current = next
    setEvents(next)
    setError(null)
  }, [access])

  const deleteEvent = useCallback(async (id: string) => {
    if (access.mode === 'error') throw new Error(access.error ?? 'Workspace access is unavailable.')
    if (access.mode === 'cloud') {
      const response = await fetch(`/api/team/calendar?id=${encodeURIComponent(id)}`, { method: 'DELETE' })
      const body = await response.json() as { error?: string }
      if (!response.ok) throw new Error(body.error ?? 'Could not delete calendar item.')
      const next = eventsRef.current.filter((item) => item.id !== id)
      eventsRef.current = next
      setEvents(next)
      setError(null)
      return
    }
    const previous = eventsRef.current.find((item) => item.id === id)
    if (previous?.thumbnailKey) await thumbnailRequest('readwrite', (store) => store.delete(id))
    const next = eventsRef.current.filter((item) => item.id !== id)
    localStorage.setItem('cw:events', JSON.stringify(next.map(({ thumbnail: _thumbnail, ...item }) => item)))
    eventsRef.current = next
    setEvents(next)
    setError(null)
  }, [access])

  return { events, saveEvent, deleteEvent, ready, error }
}

function useWorkspaceGoal(access: TeamAccess) {
  const [demoGoal, setDemoGoal, demoReady] = useLocal<WorkspaceGoal | null>('cw:workspace-goal', null)
  const [cloudGoal, setCloudGoal] = useState<WorkspaceGoal | null>(null)
  const [cloudReady, setCloudReady] = useState(false)
  const [cloudError, setCloudError] = useState<string | null>(null)

  useEffect(() => {
    if (!access.ready) return
    if (access.mode !== 'cloud') {
      setCloudGoal(null)
      setCloudReady(true)
      setCloudError(access.mode === 'error' ? access.error ?? 'Could not load the shared workspace goal.' : null)
      return
    }

    let active = true
    setCloudGoal(null)
    setCloudReady(false)
    setCloudError(null)
    fetch('/api/team/goal', { cache: 'no-store' })
      .then(async (response) => {
        const body = await response.json() as { goal?: WorkspaceGoal | null; error?: string }
        if (!response.ok) throw new Error(body.error ?? 'Could not load the shared workspace goal.')
        if (active) setCloudGoal(body.goal ?? null)
      })
      .catch((error: unknown) => {
        if (active) setCloudError(error instanceof Error ? error.message : 'Could not load the shared workspace goal.')
      })
      .finally(() => {
        if (active) setCloudReady(true)
      })
    return () => { active = false }
  }, [access.ready, access.mode, access.workspaceId, access.error])

  const saveGoal = useCallback(async (goal: WorkspaceGoal) => {
    if (access.mode === 'error') throw new Error(access.error ?? 'Workspace access is unavailable.')
    if (access.mode === 'demo') {
      setDemoGoal(goal)
      return
    }
    if (access.role !== 'owner') throw new Error('Only the workspace owner can update the shared goal.')
    const response = await fetch('/api/team/goal', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(goal),
    })
    const body = await response.json() as { goal?: WorkspaceGoal; error?: string }
    if (!response.ok || !body.goal) throw new Error(body.error ?? 'Could not save the shared workspace goal.')
    setCloudGoal(body.goal)
    setCloudError(null)
  }, [access, setDemoGoal])

  return {
    goal: access.mode === 'cloud' ? cloudGoal : demoGoal,
    ready: access.mode === 'cloud' ? cloudReady : demoReady,
    error: access.mode === 'cloud' ? cloudError : access.mode === 'error' ? access.error ?? null : null,
    saveGoal,
  }
}

export type YtStatus = {
  state: 'loading' | 'connected' | 'disconnected'
  title?: string
  thumb?: string | null
  error?: string
}

type Store = {
  ready: boolean
  teamAccess: TeamAccess
  connections: Record<Platform, boolean>
  toggleConnection: (p: Platform) => void
  yt: YtStatus
  refreshYt: () => Promise<void>
  disconnectYt: () => Promise<void>
  events: CalEvent[]
  saveEvent: (e: CalEvent) => Promise<void>
  deleteEvent: (id: string) => Promise<void>
  eventsError: string | null
  workspaceGoal: WorkspaceGoal | null
  workspaceGoalReady: boolean
  workspaceGoalError: string | null
  saveWorkspaceGoal: (goal: WorkspaceGoal) => Promise<void>
  presets: Preset[]
  activeId: string
  setActiveId: (id: string) => void
  addPreset: (p: Preset) => void
  deletePreset: (id: string) => void
  widgets: WidgetCfg[]
  setWidgets: (w: WidgetCfg[]) => void
  settings: Settings
  setSettings: (patch: Partial<Settings>) => void
  avatar: string | null
  setAvatar: (url: string | null) => void
}

const Ctx = createContext<Store | null>(null)

export function useStore() {
  const s = useContext(Ctx)
  if (!s) throw new Error('useStore must be used inside StoreProvider')
  return s
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [connections, setConnections, ready] = useLocal<Record<Platform, boolean>>('cw:connections', {
    youtube: false,
    instagram: false,
    tiktok: false,
    x: false,
  })
  const teamAccess = useTeamAccess()
  const eventStore = useEvents(teamAccess)
  const goalStore = useWorkspaceGoal(teamAccess)
  const [custom, setCustom] = useLocal<Preset[]>('cw:presets', [])
  const [activeId, setActiveId] = useLocal<string>('cw:active', JARVIS.id)
  const [widgets, setWidgets] = useLocal<WidgetCfg[]>('cw:widgets', DEFAULT_WIDGETS)
  const [settings, setSettingsRaw] = useLocal<Settings>('cw:settings', DEFAULT_SETTINGS)
  const [avatar, setAvatar] = useLocal<string | null>('cw:avatar', null)
  const [yt, setYt] = useState<YtStatus>({ state: 'loading' })

  const presets = [JARVIS, ...custom]
  const active = presets.find((p) => p.id === activeId) ?? JARVIS
  const mergedSettings = { ...DEFAULT_SETTINGS, ...settings }

  // YouTube: ask the server whether this browser is connected.
  const refreshYt = useCallback(async () => {
    if (teamAccess.role === 'editor') {
      setYt({ state: 'disconnected' })
      return
    }
    try {
      const res = await fetch('/api/youtube/stats?scope=status', { cache: 'no-store' })
      const j = (await res.json()) as { connected?: boolean; title?: string; thumb?: string | null; error?: string }
      setYt(j.connected ? { state: 'connected', title: j.title, thumb: j.thumb, error: j.error } : { state: 'disconnected' })
    } catch {
      setYt({ state: 'disconnected' })
    }
  }, [teamAccess.role])
  useEffect(() => {
    if (!teamAccess.ready) return
    void refreshYt()
  }, [refreshYt, teamAccess.ready])

  const disconnectYt = useCallback(async () => {
    await fetch('/api/youtube/disconnect', { method: 'POST' }).catch(() => null)
    setYt({ state: 'disconnected' })
  }, [])

  // Paint the active preset onto the page using CSS variables.
  useEffect(() => {
    const root = document.documentElement
    root.style.setProperty('--accent', active.accent)
    root.style.setProperty('--accent2', active.accent2)
    root.style.setProperty('--graph-line', active.graphLineColor ?? active.accent)
    root.style.setProperty('--bg', active.bg)
    root.style.setProperty('--text', isLight(active.bg) ? '#0b1020' : '#e6f1ff')
    root.dataset.hud = active.hud ? 'on' : 'off'
  }, [active])

  useEffect(() => {
    document.documentElement.dataset.motion = mergedSettings.reduceMotion ? 'reduced' : 'full'
    setSfxConfig({
      enabled: mergedSettings.sfx,
      volume: mergedSettings.sfxVolume,
      ui: mergedSettings.uiSounds,
      tracker: mergedSettings.trackerSounds,
    })
  }, [mergedSettings.reduceMotion, mergedSettings.sfx, mergedSettings.sfxVolume, mergedSettings.uiSounds, mergedSettings.trackerSounds])

  const store: Store = {
    ready: ready && teamAccess.ready && eventStore.ready,
    teamAccess,
    // YouTube is real (decided by the server); the other three are still demo switches.
    connections: { ...connections, youtube: yt.state === 'connected' },
    toggleConnection: (p) => setConnections({ ...connections, [p]: !connections[p] }),
    yt,
    refreshYt,
    disconnectYt,
    events: eventStore.events,
    saveEvent: eventStore.saveEvent,
    deleteEvent: eventStore.deleteEvent,
    eventsError: eventStore.error,
    workspaceGoal: goalStore.goal,
    workspaceGoalReady: goalStore.ready,
    workspaceGoalError: goalStore.error,
    saveWorkspaceGoal: goalStore.saveGoal,
    presets,
    activeId: active.id,
    setActiveId,
    addPreset: (p) => {
      setCustom([...custom, p])
      setActiveId(p.id)
    },
    deletePreset: (id) => {
      setCustom(custom.filter((p) => p.id !== id))
      if (activeId === id) setActiveId(JARVIS.id)
    },
    widgets,
    setWidgets,
    settings: mergedSettings,
    setSettings: (patch) => setSettingsRaw({ ...mergedSettings, ...patch }),
    avatar,
    setAvatar,
  }
  return <Ctx.Provider value={store}>{children}</Ctx.Provider>
}
