'use client'
import { useEffect, useState } from 'react'
import { useStore } from '@/lib/store'

type Preferences = {
  configured: boolean
  publicKey: string | null
  subscribed: boolean
  reminderEnabled: boolean
  reminderTime: string
  timezone: string
}

function decodeVapidKey(value: string) {
  const padding = '='.repeat((4 - value.length % 4) % 4)
  const base64 = (value + padding).replace(/-/g, '+').replace(/_/g, '/')
  return Uint8Array.from(window.atob(base64), (character) => character.charCodeAt(0))
}

export default function NotificationSettings() {
  const { teamAccess } = useStore()
  const [preferences, setPreferences] = useState<Preferences | null>(null)
  const [timezone, setTimezone] = useState('UTC')
  const [supported, setSupported] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  useEffect(() => {
    if (!teamAccess.ready || teamAccess.mode !== 'cloud' || teamAccess.role !== 'owner') return
    let active = true
    async function load() {
      try {
        const browserSupported = 'Notification' in window && 'serviceWorker' in navigator && 'PushManager' in window
        if (active) setSupported(browserSupported)
        const localTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
        const registration = browserSupported ? await navigator.serviceWorker.getRegistration('/') : undefined
        const subscription = await registration?.pushManager.getSubscription()
        const query = new URLSearchParams({ timezone: localTimezone })
        if (subscription) query.set('endpoint', subscription.endpoint)
        const response = await fetch(`/api/notifications/preferences?${query.toString()}`, { cache: 'no-store' })
        const body = await response.json() as Preferences & { error?: string }
        if (!response.ok) throw new Error(body.error ?? 'Could not load notification settings.')
        if (active) {
          setPreferences(body)
          setTimezone(body.timezone || localTimezone)
        }
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Could not load notification settings.')
      }
    }
    void load()
    return () => { active = false }
  }, [teamAccess.ready, teamAccess.mode, teamAccess.role])

  async function savePreferences() {
    if (!preferences) return
    const response = await fetch('/api/notifications/preferences', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        reminderEnabled: preferences.reminderEnabled,
        reminderTime: preferences.reminderTime,
        timezone,
      }),
    })
    const body = await response.json() as { error?: string }
    if (!response.ok) throw new Error(body.error ?? 'Could not save reminder settings.')
  }

  async function enablePush() {
    if (!preferences?.configured || !preferences.publicKey) return
    setBusy(true)
    setError('')
    setMessage('')
    try {
      if (Notification.permission === 'denied') throw new Error('Notifications are blocked in your browser settings. Allow them for Veode, then try again.')
      const permission = await Notification.requestPermission()
      if (permission !== 'granted') throw new Error('Allow notifications in the browser prompt to receive phone alerts.')
      await savePreferences()
      const registration = await navigator.serviceWorker.register('/sw.js')
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: decodeVapidKey(preferences.publicKey),
      })
      const response = await fetch('/api/notifications/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(subscription.toJSON()),
      })
      const body = await response.json() as { error?: string }
      if (!response.ok) throw new Error(body.error ?? 'Could not enable notifications on this device.')
      setPreferences((current) => current ? { ...current, subscribed: true } : current)
      setMessage('This device is ready for video status alerts and upload reminders.')
    } catch (enableError) {
      setError(enableError instanceof Error ? enableError.message : 'Could not enable notifications.')
    } finally {
      setBusy(false)
    }
  }

  async function disablePush() {
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const registration = await navigator.serviceWorker.getRegistration('/')
      const subscription = await registration?.pushManager.getSubscription()
      if (subscription) {
        const response = await fetch('/api/notifications/subscribe', {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ endpoint: subscription.endpoint }),
        })
        const body = await response.json() as { error?: string }
        if (!response.ok) throw new Error(body.error ?? 'Could not remove this device.')
        await subscription.unsubscribe()
      }
      setPreferences((current) => current ? { ...current, subscribed: false } : current)
      setMessage('Push alerts are off for this device.')
    } catch (disableError) {
      setError(disableError instanceof Error ? disableError.message : 'Could not turn off push alerts.')
    } finally {
      setBusy(false)
    }
  }

  async function save() {
    setBusy(true)
    setError('')
    setMessage('')
    try {
      await savePreferences()
      setMessage('Daily reminder settings saved.')
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save reminder settings.')
    } finally {
      setBusy(false)
    }
  }

  if (!teamAccess.ready) return <div className="skeleton" style={{ height: 110 }} />
  if (teamAccess.mode !== 'cloud') {
    return <p className="note">Phone notifications need a signed-in Supabase workspace and push settings configured by the site owner.</p>
  }
  if (teamAccess.role !== 'owner') {
    return <p className="note">Only the workspace owner can connect a phone for notifications.</p>
  }
  if (error && !preferences) return <p className="thumbnail-error" role="alert">{error}</p>
  if (!preferences) return <div className="skeleton" style={{ height: 150 }} />

  return (
    <div className="panel notification-settings">
      {!preferences.configured && <p className="note">Push delivery is not configured on the server yet. Add the VAPID settings described in the README.</p>}
      {!supported && <p className="note">This browser does not support web push. Try a supported mobile browser; on iPhone, add Veode to the Home Screen first.</p>}
      {supported && (
        <div className="set-row">
          <div className="grow">
            <b>Phone alerts on this device</b>
            <div className="muted">Get a push when a video changes production stage.</div>
          </div>
          {preferences.subscribed
            ? <button className="btn" disabled={busy} onClick={() => void disablePush()}>Turn off</button>
            : <button className="btn primary" disabled={busy || !preferences.configured} onClick={() => void enablePush()}>Enable on this device</button>}
        </div>
      )}
      <div className="set-row">
        <div className="grow">
          <b>Daily upload reminder</b>
          <div className="muted">A list of today's scheduled videos, sent in your time zone.</div>
        </div>
        <button
          className={`switch ${preferences.reminderEnabled ? 'on' : ''}`}
          role="switch"
          aria-checked={preferences.reminderEnabled}
          aria-label="Daily upload reminder"
          onClick={() => setPreferences((current) => current ? { ...current, reminderEnabled: !current.reminderEnabled } : current)}
        />
      </div>
      <div className="set-row">
        <label className="grow" htmlFor="daily-reminder-time"><b>Reminder time</b></label>
        <input
          id="daily-reminder-time"
          type="time"
          step={3600}
          value={preferences.reminderTime}
          disabled={!preferences.reminderEnabled}
          onChange={(event) => setPreferences((current) => current ? { ...current, reminderTime: event.target.value } : current)}
        />
      </div>
      <div className="set-row notification-actions">
        <div className="grow muted">Time zone: {timezone}</div>
        <button className="btn" disabled={busy} onClick={() => void save()}>Save reminder</button>
      </div>
      {message && <p className="note" role="status">{message}</p>}
      {error && <p className="thumbnail-error" role="alert">{error}</p>}
    </div>
  )
}
