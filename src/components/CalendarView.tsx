'use client'
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import Link from 'next/link'
import { useStore } from '@/lib/store'
import { playSfx } from '@/lib/sfx'
import { normalizeHttpUrl, PLATFORMS, type CalEvent, type Platform } from '@/lib/data'
import ScriptEditor from './ScriptEditor'
import Whiteboard from './Whiteboard'

const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const pad = (n: number) => String(n).padStart(2, '0')
const ymd = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`
const DAILY_POST_LIMIT = 100

function fileToDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) return Promise.reject(new Error('Choose an image file.'))

  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result)
      else reject(new Error('Could not read that image.'))
    }
    reader.onerror = () => reject(reader.error ?? new Error('Could not read that image.'))
    reader.readAsDataURL(file)
  })
}

function thumbnailExtension(thumbnail: string) {
  const subtype = thumbnail.match(/^data:image\/([^;]+)/)?.[1]
  if (!subtype) return 'jpg'
  return subtype === 'jpeg' ? 'jpg' : subtype === 'svg+xml' ? 'svg' : subtype
}

type ModalState = { date: string; event?: CalEvent; dx: number; dy: number; postMode: boolean }

export default function CalendarView() {
  const { ready, events, saveEvent, deleteEvent, connections, yt, avatar, eventsError, teamAccess } = useStore()
  const canEditCalendar = teamAccess.role === 'owner'
  const canEditFinishedLink = teamAccess.role === 'owner' || (
    teamAccess.permissions.sections.includes('calendar') && teamAccess.permissions.calendarAccess === 'finished_links'
  )
  const canViewScripts = teamAccess.role === 'owner' || teamAccess.permissions.scriptAccess !== 'hidden'
  const canEditScripts = teamAccess.role === 'owner' || (
    teamAccess.permissions.sections.includes('calendar') && teamAccess.permissions.scriptAccess === 'edit'
  )
  const now = new Date()
  const [cursor, setCursor] = useState({ y: now.getFullYear(), m: now.getMonth() })
  const [modal, setModal] = useState<ModalState | null>(null)
  const [open, setOpen] = useState(false)
  const [formDraft, setFormDraft] = useState<CalEvent | null>(null)
  const [formDirty, setFormDirty] = useState(false)
  const [confirmClose, setConfirmClose] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [burst, setBurst] = useState<{ x: number; y: number; k: number } | null>(null)
  const [toast, setToast] = useState<{ text: string; k: number } | null>(null)
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const openedEditId = useRef<string | null>(null)

  useEffect(() => () => { if (closeTimer.current) clearTimeout(closeTimer.current) }, [])
  const updateFormDraft = useCallback((draft: CalEvent, dirty: boolean) => {
    setFormDraft(draft)
    setFormDirty(dirty)
  }, [])
  useEffect(() => {
    if (!modal) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') requestClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [modal, formDirty])
  useEffect(() => {
    if (!ready || openedEditId.current) return
    const editId = new URLSearchParams(window.location.search).get('edit')
    if (!editId) return
    const event = events.find((item) => item.id === editId)
    if (!event) return
    openedEditId.current = editId
    const [year, month] = event.date.split('-').map(Number)
    setCursor({ y: year, m: month - 1 })
    show({
      date: event.date,
      event,
      postMode: event.kind === 'post',
      dx: 0,
      dy: 0,
    })
    const url = new URL(window.location.href)
    url.searchParams.delete('edit')
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`)
  }, [ready, events])

  if (!ready) return <div className="skeleton" style={{ height: 480 }} />

  const first = new Date(cursor.y, cursor.m, 1)
  const offset = (first.getDay() + 6) % 7
  const days = new Date(cursor.y, cursor.m + 1, 0).getDate()
  const cells = Math.ceil((offset + days) / 7) * 7
  const todayStr = ymd(now.getFullYear(), now.getMonth(), now.getDate())
  const monthName = first.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })
  const anyConnected = Object.values(connections).some(Boolean)

  function show(m: ModalState) {
    if (closeTimer.current) clearTimeout(closeTimer.current)
    setFormDraft(null)
    setFormDirty(false)
    setConfirmClose(false)
    setSaveError('')
    setModal(m)
    requestAnimationFrame(() => requestAnimationFrame(() => setOpen(true)))
  }
  function hide() {
    setOpen(false)
    setConfirmClose(false)
    closeTimer.current = setTimeout(() => setModal(null), 420)
  }
  function requestClose() {
    if (formDirty) setConfirmClose(true)
    else hide()
  }
  async function saveAndClose(ev: CalEvent) {
    const normalizedLink = ev.editorLink ? normalizeHttpUrl(ev.editorLink) : undefined
    if (ev.editorLink && !normalizedLink) {
      setSaveError('Enter a valid http or https link for the finished edit.')
      return
    }
    try {
      await saveEvent({ ...ev, editorLink: normalizedLink })
    } catch (error) {
      setSaveError(error instanceof Error ? `Could not save this calendar item: ${error.message}` : 'Could not save this calendar item.')
      return
    }
    setSaveError('')
    setFormDirty(false)
    setFormDraft(null)
    hide()
    if (ev.kind === 'post') celebrate(`Post scheduled for ${ev.platforms.length} platform${ev.platforms.length === 1 ? '' : 's'}`)
  }
  function requestSave(ev: CalEvent, hasChanges: boolean) {
    setFormDraft(ev)
    if (hasChanges) setConfirmClose(true)
    else void saveAndClose(ev)
  }
  function discardAndClose() {
    setFormDirty(false)
    setFormDraft(null)
    setSaveError('')
    hide()
  }
  async function deleteAndClose(id: string) {
    try {
      await deleteEvent(id)
      discardAndClose()
    } catch (error) {
      setSaveError(error instanceof Error ? `Could not delete this calendar item: ${error.message}` : 'Could not delete this calendar item.')
    }
  }
  // Origin awareness: the dialog starts at the spot you clicked and grows from there.
  function openFrom(el: HTMLElement, date: string, event?: CalEvent) {
    const r = el.getBoundingClientRect()
    show({
      date,
      event,
      postMode: event?.kind === 'post',
      dx: r.left + r.width / 2 - window.innerWidth / 2,
      dy: r.top + r.height / 2 - window.innerHeight / 2,
    })
  }
  function celebrate(text: string) {
    playSfx('success')
    setBurst({ x: window.innerWidth / 2, y: window.innerHeight / 2, k: Date.now() })
    setToast({ text, k: Date.now() })
    setTimeout(() => setBurst(null), 1000)
    setTimeout(() => setToast(null), 3300)
  }

  return (
    <>
      <div className="page-head">
        <button className="icon-btn" aria-label="Previous month" onClick={() => setCursor(cursor.m === 0 ? { y: cursor.y - 1, m: 11 } : { ...cursor, m: cursor.m - 1 })}>‹</button>
        <h2 style={{ minWidth: 170, textAlign: 'center' }}>{monthName}</h2>
        <button className="icon-btn" aria-label="Next month" onClick={() => setCursor(cursor.m === 11 ? { y: cursor.y + 1, m: 0 } : { ...cursor, m: cursor.m + 1 })}>›</button>
        <div className="grow" />
        <button className="btn" onClick={() => setCursor({ y: now.getFullYear(), m: now.getMonth() })}>Today</button>
      </div>
      {teamAccess.role === 'editor' && <p className="note">Shared workspace calendar. You can view scheduled items{canEditFinishedLink ? ' and add finished-edit links' : ''}.</p>}
      {teamAccess.role === 'owner' && !anyConnected && (
        <p className="note">
          You can add personal items now. To schedule posts, connect an account in <Link href="/settings" style={{ color: 'var(--accent)' }}>Settings</Link>.
        </p>
      )}
      {eventsError && <p className="thumbnail-error" role="alert">Could not load calendar data: {eventsError}</p>}

      <div className="cal-grid">
        {DOW.map((d) => <div key={d} className="cal-dow">{d}</div>)}
        {Array.from({ length: cells }, (_, i) => {
          const d = i - offset + 1
          if (d < 1 || d > days) return <div key={i} className="cal-day empty" />
          const date = ymd(cursor.y, cursor.m, d)
          const list = events.filter((e) => e.date === date).sort((a, b) => a.time.localeCompare(b.time))
          return (
            <button
              key={i}
              className={`cal-day ${date === todayStr ? 'today' : ''}`}
              style={{ '--i': i } as CSSProperties}
              onClick={(e) => { if (canEditCalendar) openFrom(e.currentTarget, date) }}
            >
              <span className="num-d">{d}</span>
              <span className="cal-events">
                {list.map((ev) => (
                  <span
                    key={ev.id}
                    className={`ev ${ev.kind}`}
                    role="button"
                    tabIndex={0}
                    onClick={(e) => { e.stopPropagation(); openFrom(e.currentTarget, date, ev) }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        e.stopPropagation()
                        openFrom(e.currentTarget, date, ev)
                      }
                    }}
                  >
                    {ev.kind === 'post' && ev.thumbnail && <img className="ev-thumb" src={ev.thumbnail} alt="" />}
                    <span className="ev-copy">
                      <span className="ev-time">{ev.time}</span> {ev.title}
                    </span>
                  </span>
                ))}
              </span>
            </button>
          )
        })}
      </div>

      <div className={`overlay ${open ? 'open' : ''}`} onClick={requestClose}>
        {modal && (
          <div className={`editor-stage ${modal.postMode ? 'with-preview' : ''}`} onClick={(e) => e.stopPropagation()}>
            <EventForm
              key={modal.event?.id ?? modal.date}
              date={modal.date}
              event={modal.event}
              events={events}
              connections={connections}
              cloudStorage={teamAccess.mode === 'cloud'}
              canEditCalendar={canEditCalendar}
              canEditFinishedLink={canEditFinishedLink}
              canViewScripts={canViewScripts}
              canEditScripts={canEditScripts}
              dx={modal.dx}
              dy={modal.dy}
              onKindChange={(kind) => setModal((current) => current ? { ...current, postMode: kind === 'post' } : current)}
              onDraftChange={updateFormDraft}
              onCancel={requestClose}
              onDelete={(id) => { void deleteAndClose(id) }}
              onSave={requestSave}
            />
            {saveError && <p className="thumbnail-error editor-save-error" role="alert">{saveError}</p>}
            {modal.postMode && (
              <YouTubePreview
                title={formDraft ? formDraft.title : modal.event?.title ?? ''}
                thumbnail={formDraft ? formDraft.thumbnail ?? '' : modal.event?.thumbnail ?? ''}
                channelTitle={yt.title ?? 'Your channel'}
                channelAvatar={avatar ?? yt.thumb ?? undefined}
              />
            )}
          </div>
        )}
        {confirmClose && (
          <div className="save-confirm-backdrop" onClick={(e) => e.stopPropagation()}>
            <section className="panel save-confirm" role="dialog" aria-modal="true" aria-labelledby="save-confirm-title">
              <h2 id="save-confirm-title">Save your changes?</h2>
              <p className="muted">You have unsaved edits. Save them before leaving?</p>
              {saveError && <p className="thumbnail-error" role="alert">{saveError}</p>}
              <div className="row">
                <button className="btn primary" disabled={!formDraft} onClick={() => formDraft && void saveAndClose(formDraft)}>Save changes</button>
                <button className="btn danger" onClick={discardAndClose}>Discard</button>
                <button className="btn" onClick={() => setConfirmClose(false)}>Keep editing</button>
              </div>
            </section>
          </div>
        )}
      </div>

      {burst && (
        <div className="burst" key={burst.k} style={{ left: burst.x, top: burst.y }}>
          {Array.from({ length: 18 }, (_, i) => {
            const a = (i / 18) * Math.PI * 2
            const r = 120 + (i % 3) * 40
            return <span key={i} style={{ '--dx': `${Math.cos(a) * r}px`, '--dy': `${Math.sin(a) * r}px` } as CSSProperties} />
          })}
        </div>
      )}
      {toast && <div className="toast" key={toast.k}>{toast.text}</div>}
    </>
  )
}

function EventForm({
  date, event, events, connections, canEditCalendar, canEditFinishedLink, canViewScripts, canEditScripts, cloudStorage, dx, dy, onKindChange, onDraftChange, onSave, onDelete, onCancel,
}: {
  date: string
  event?: CalEvent
  events: CalEvent[]
  connections: Record<Platform, boolean>
  canEditCalendar: boolean
  canEditFinishedLink: boolean
  canViewScripts: boolean
  canEditScripts: boolean
  cloudStorage: boolean
  dx: number
  dy: number
  onKindChange: (kind: 'personal' | 'post') => void
  onDraftChange: (draft: CalEvent, dirty: boolean) => void
  onSave: (e: CalEvent, dirty: boolean) => void
  onDelete: (id: string) => void
  onCancel: () => void
}) {
  const [title, setTitle] = useState(event?.title ?? '')
  const [when, setWhen] = useState(event?.date ?? date)
  const [time, setTime] = useState(event?.time ?? '18:00')
  const [kind, setKind] = useState<'personal' | 'post'>(event?.kind ?? 'personal')
  const [plats, setPlats] = useState<Platform[]>(event?.platforms ?? [])
  const [description, setDescription] = useState(event?.description ?? '')
  const [tags, setTags] = useState(event?.tags?.join(', ') ?? '')
  const [thumbnail, setThumbnail] = useState(event?.thumbnail ?? '')
  const [thumbnailFileName, setThumbnailFileName] = useState(event?.thumbnailFileName ?? '')
  const [thumbnailError, setThumbnailError] = useState('')
  const [uploading, setUploading] = useState(false)
  const [editorLink, setEditorLink] = useState(event?.editorLink ?? '')
  const [editorLinkShared, setEditorLinkShared] = useState(event?.editorLinkShared ?? false)
  const [scriptHtml, setScriptHtml] = useState(event?.scriptHtml ?? '')
  const [scriptVideoRefs, setScriptVideoRefs] = useState(event?.scriptVideoRefs ?? [])
  const [activeTab, setActiveTab] = useState<'details' | 'script' | 'whiteboard'>('details')

  const scheduledPosts = events.filter((item) => item.date === when && item.kind === 'post' && item.id !== event?.id).length
  const atPostLimit = kind === 'post' && scheduledPosts >= DAILY_POST_LIMIT
  const canSave = title.trim().length > 0 && !uploading && !atPostLimit && (kind === 'personal' || (plats.length > 0 && (!editorLink.trim() || Boolean(normalizeHttpUrl(editorLink)))))
  const downloadName = thumbnailFileName || `video-thumbnail.${thumbnailExtension(thumbnail)}`
  const downloadHref = cloudStorage && event && !thumbnail.startsWith('data:') && !thumbnail.startsWith('blob:')
    ? `/api/team/calendar/thumbnail?eventId=${encodeURIComponent(event.id)}`
    : thumbnail

  const draft: CalEvent = {
    id: event?.id ?? 'e' + Date.now(),
    title: title.trim(),
    date: when,
    time,
    kind,
    platforms: kind === 'post' ? plats : [],
    ...(kind === 'post' ? {
      description,
      tags: tags.split(',').map((tag) => tag.trim()).filter(Boolean),
      thumbnail: thumbnail || undefined,
      thumbnailFileName: thumbnailFileName || undefined,
      thumbnailPath: thumbnail ? event?.thumbnailPath : undefined,
      workflowStatus: event?.workflowStatus ?? 'idea',
      editorLink: editorLink.trim() || undefined,
      editorLinkShared,
      scriptHtml,
      scriptVideoRefs,
    } : {}),
  }
  const initialDraft: CalEvent = {
    id: event?.id ?? 'new',
    title: event?.title ?? '',
    date: event?.date ?? date,
    time: event?.time ?? '18:00',
    kind: event?.kind ?? 'personal',
    platforms: event?.platforms ?? [],
    ...(event?.kind === 'post' ? {
      description: event.description ?? '',
      tags: event.tags ?? [],
      thumbnail: event.thumbnail,
      thumbnailFileName: event.thumbnailFileName,
      thumbnailPath: event.thumbnailPath,
      workflowStatus: event.workflowStatus ?? 'idea',
      editorLink: event.editorLink,
      editorLinkShared: event.editorLinkShared ?? false,
      scriptHtml: event.scriptHtml ?? '',
      scriptVideoRefs: event.scriptVideoRefs ?? [],
    } : {}),
  }
  const dirty = JSON.stringify({ ...draft, id: initialDraft.id }) !== JSON.stringify(initialDraft)

  useEffect(() => {
    onDraftChange(draft, dirty)
  }, [title, when, time, kind, plats, description, tags, thumbnail, thumbnailFileName, editorLink, editorLinkShared, scriptHtml, scriptVideoRefs, dirty, onDraftChange])

  function changeKind(nextKind: 'personal' | 'post') {
    setKind(nextKind)
    setActiveTab('details')
    onKindChange(nextKind)
  }

  async function uploadThumbnail(file?: File) {
    if (!file) return
    setThumbnailError('')
    setUploading(true)
    try {
      setThumbnail(await fileToDataUrl(file))
      setThumbnailFileName(file.name)
    } catch (error) {
      setThumbnailError(error instanceof Error ? error.message : 'Could not process that image.')
    } finally {
      setUploading(false)
    }
  }

  return (
    <div className={`panel modal ${kind === 'post' ? 'modal-wide' : ''}`} style={{ '--dx': `${dx}px`, '--dy': `${dy}px` } as CSSProperties}>
    <div className="event-form">
      <h2 className="event-form-heading">{event ? (canEditCalendar ? (event.kind === 'post' ? 'Edit scheduled post' : 'Edit item') : 'Scheduled item details') : kind === 'post' ? 'Schedule a video' : 'Add to your calendar'}</h2>
      <div className="event-form-fields">
      {kind === 'post' && canViewScripts && (
        <div className="event-form-tabs" role="tablist" aria-label="Video editor sections">
          <button type="button" role="tab" aria-selected={activeTab === 'details'} className={`tab ${activeTab === 'details' ? 'on' : ''}`} onClick={() => setActiveTab('details')}>Details</button>
          <button type="button" role="tab" aria-selected={activeTab === 'script'} className={`tab ${activeTab === 'script' ? 'on' : ''}`} onClick={() => setActiveTab('script')}>Script</button>
          <button type="button" role="tab" aria-selected={activeTab === 'whiteboard'} className={`tab ${activeTab === 'whiteboard' ? 'on' : ''}`} onClick={() => setActiveTab('whiteboard')}>Whiteboard</button>
        </div>
      )}
      {kind === 'post' && canViewScripts && (
        <div hidden={activeTab !== 'script'}>
          <ScriptEditor
            value={scriptHtml}
            onChange={setScriptHtml}
            references={scriptVideoRefs}
            onReferencesChange={setScriptVideoRefs}
            videos={events}
            currentVideoId={event?.id}
            disabled={!canEditScripts}
          />
        </div>
      )}
      {kind === 'post' && canViewScripts && (
        <div hidden={activeTab !== 'whiteboard'}>
          <Whiteboard active={activeTab === 'whiteboard'} />
        </div>
      )}
      {activeTab === 'details' && (
        <>
          <div className="field">
            <label htmlFor="t">Title</label>
            <input id="t" type="text" value={title} onChange={(e) => setTitle(e.target.value)} disabled={!canEditCalendar} placeholder={kind === 'post' ? 'What are you posting?' : 'Dentist, birthday, edit day…'} autoFocus={canEditCalendar} />
          </div>
          {kind === 'post' && (
            <>
          <div className="field">
            <label htmlFor="description">Description</label>
            <textarea id="description" rows={9} value={description} onChange={(e) => setDescription(e.target.value)} disabled={!canEditCalendar} placeholder="Write the video description…" />
          </div>
          <div className="field">
            <label>Thumbnail</label>
            {thumbnail && <img className="thumbnail-preview" src={thumbnail} alt="Video thumbnail preview" />}
            <div className="row">
              <label className="btn sm">
                {uploading ? 'Processing…' : thumbnail ? 'Change thumbnail' : 'Upload thumbnail'}
                <input
                  type="file"
                  accept="image/*"
                  hidden
                  disabled={uploading || !canEditCalendar}
                  onChange={(e) => {
                    void uploadThumbnail(e.target.files?.[0])
                    e.currentTarget.value = ''
                  }}
                />
              </label>
              {thumbnail && canEditCalendar && <button className="btn sm" type="button" onClick={() => { setThumbnail(''); setThumbnailFileName('') }}>Remove</button>}
              {thumbnail && (
                <a className="btn sm" href={downloadHref} download={downloadName}>
                  Download original
                </a>
              )}
            </div>
            {thumbnailError && <p className="thumbnail-error" role="alert">{thumbnailError}</p>}
            <span className="muted" style={{ fontSize: 12 }}>The original image file is kept without resizing or compression.</span>
          </div>
          <div className="field">
            <label htmlFor="tags">Tags</label>
            <input id="tags" type="text" value={tags} onChange={(e) => setTags(e.target.value)} disabled={!canEditCalendar} placeholder="Separate tags with commas" />
          </div>
          <div className="field">
            <label htmlFor="editor-link">Finished edit link <span className="muted">(optional)</span></label>
            <input id="editor-link" type="url" value={editorLink} onChange={(e) => setEditorLink(e.target.value)} disabled={!canEditFinishedLink} placeholder="https://drive.google.com/…" />
            {editorLink.trim() && !normalizeHttpUrl(editorLink) && <span className="thumbnail-error" role="alert">Enter a valid http or https link.</span>}
          </div>
          <label className="check editor-handoff-check">
            <input
              type="checkbox"
              checked={editorLinkShared}
              disabled={!canEditFinishedLink}
              onChange={(e) => setEditorLinkShared(e.target.checked)}
            />
            I gave the finished-edit link directly to the director to publish
          </label>
          </>
          )}
        </>
      )}
      <div className="row" style={{ marginBottom: 12 }}>
        <div className="field" style={{ flex: 1, marginBottom: 0 }}>
          <label htmlFor="d">Date</label>
          <input id="d" type="date" value={when} onChange={(e) => setWhen(e.target.value)} disabled={!canEditCalendar} />
        </div>
        <div className="field" style={{ flex: 1, marginBottom: 0 }}>
          <label htmlFor="tm">Time</label>
          <input id="tm" type="time" value={time} onChange={(e) => setTime(e.target.value)} disabled={!canEditCalendar} />
        </div>
      </div>
      <div className="row" style={{ marginBottom: 10 }}>
        <label className="check"><input type="radio" checked={kind === 'personal'} disabled={!canEditCalendar} onChange={() => changeKind('personal')} /> Personal</label>
        <label className="check"><input type="radio" checked={kind === 'post'} disabled={!canEditCalendar} onChange={() => changeKind('post')} /> Scheduled post</label>
      </div>
      {kind === 'post' && (
        <div style={{ marginBottom: 12 }}>
          <p className="muted" style={{ fontSize: 12, margin: '0 0 6px' }}>
            {scheduledPosts + (event?.kind === 'post' && event.date === when ? 1 : 0)} of {DAILY_POST_LIMIT} posts scheduled for {when}
          </p>
          {atPostLimit && <p className="thumbnail-error" role="alert">This day already has {DAILY_POST_LIMIT} scheduled posts. Choose another date.</p>}
          {PLATFORMS.map((p) => {
            const on = connections[p.id]
            return (
              <label key={p.id} className={`check ${on ? '' : 'off'}`}>
                <input
                  type="checkbox"
                  disabled={!on || !canEditCalendar}
                  checked={plats.includes(p.id)}
                  onChange={(e) => setPlats(e.target.checked ? [...plats, p.id] : plats.filter((x) => x !== p.id))}
                />
                {p.name} {!on && <span className="muted">(not connected)</span>}
              </label>
            )
          })}
        </div>
      )}
      <div className="row">
        {canEditCalendar || ((canEditFinishedLink || canEditScripts) && event?.kind === 'post') ? <button
          className="btn primary"
          data-sfx={kind === 'post' ? 'none' : undefined}
          disabled={canEditCalendar ? !canSave : Boolean(editorLink.trim() && !normalizeHttpUrl(editorLink))}
          style={canSave ? undefined : { opacity: 0.5 }}
          onClick={() => canEditCalendar
            ? onSave(draft, dirty)
            : onSave(
              { ...event!, editorLink: editorLink.trim() || undefined, editorLinkShared, scriptHtml, scriptVideoRefs },
              (canEditFinishedLink && (
                editorLink !== (event?.editorLink ?? '') ||
                editorLinkShared !== (event?.editorLinkShared ?? false)
              )) ||
                (canEditScripts && (
                  scriptHtml !== (event?.scriptHtml ?? '') ||
                  JSON.stringify(scriptVideoRefs) !== JSON.stringify(event?.scriptVideoRefs ?? [])
                )),
            )}
        >
          {canEditCalendar ? (kind === 'post' ? 'Schedule post' : 'Save') : 'Save changes'}
        </button> : null}
        <button className="btn" onClick={onCancel}>Cancel</button>
        {event && canEditCalendar && <button className="btn danger" style={{ marginLeft: 'auto' }} onClick={() => onDelete(event.id)}>Delete</button>}
      </div>
      </div>
    </div>
    </div>
  )
}

function YouTubePreview({
  title, thumbnail, channelTitle, channelAvatar,
}: {
  title: string
  thumbnail: string
  channelTitle: string
  channelAvatar?: string
}) {
  const [darkMode, setDarkMode] = useState(false)
  const videoTitle = title.trim() || 'Your video title'
  const initials = channelTitle.trim().charAt(0).toUpperCase() || 'Y'

  function Thumbnail() {
    return thumbnail
      ? <img className="yt-thumb-image" src={thumbnail} alt="" />
      : <div className="yt-thumb-empty">Your thumbnail</div>
  }

  function ChannelAvatar() {
    return channelAvatar
      ? <img className="yt-channel-avatar" src={channelAvatar} alt="" />
      : <span className="yt-channel-avatar yt-channel-initial">{initials}</span>
  }

  return (
    <aside className="panel youtube-preview" aria-label="YouTube recommendation preview">
      <div className="youtube-preview-heading">
        <div>
          <span>LIVE PREVIEW</span>
          <span className="youtube-preview-subtitle">Updates as you edit</span>
        </div>
        <button className={`btn sm yt-theme-toggle ${darkMode ? 'on' : ''}`} onClick={() => setDarkMode(!darkMode)} aria-pressed={darkMode}>
          {darkMode ? 'Switch to light' : 'Switch to dark'}
        </button>
      </div>
      <div className={`yt-preview-canvas ${darkMode ? 'dark' : ''}`}>
      <section className="yt-preview-section">
        <h3>Desktop recommendations</h3>
        <div className="yt-desktop-frame">
          <div className="yt-mock-topbar">
            <span className="yt-mock-logo"><i>▶</i> YouTube</span>
            <span className="yt-mock-search">Search</span>
            <span className="yt-mock-menu">•••</span>
          </div>
          <div className="yt-mock-feed">
            <div className="yt-desktop-card">
              <div className="yt-thumbnail"><Thumbnail /></div>
              <div className="yt-video-info">
                <ChannelAvatar />
                <div className="yt-video-copy">
                  <strong>{videoTitle}</strong>
                  <span>{channelTitle}</span>
                  <span>Scheduled video</span>
                </div>
                <span className="yt-card-menu">⋮</span>
              </div>
            </div>
          </div>
        </div>
      </section>
      <section className="yt-preview-section">
        <h3>Mobile recommendations</h3>
        <div className="yt-mobile-frame">
          <div className="yt-mobile-topbar">
            <span>☰</span>
            <span className="yt-mock-logo"><i>▶</i> YouTube</span>
            <span>⌕</span>
          </div>
          <div className="yt-mobile-card">
            <div className="yt-thumbnail"><Thumbnail /></div>
            <div className="yt-video-info">
              <ChannelAvatar />
              <div className="yt-video-copy">
                <strong>{videoTitle}</strong>
                <span>{channelTitle} · Scheduled video</span>
              </div>
              <span className="yt-card-menu">⋮</span>
            </div>
          </div>
        </div>
      </section>
      </div>
      <p className="yt-preview-note">Preview only — YouTube may display your video differently.</p>
    </aside>
  )
}
