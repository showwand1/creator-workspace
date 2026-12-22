'use client'
import { useRouter } from 'next/navigation'
import { useEffect, useState, type CSSProperties } from 'react'
import { getSupabase } from '@/lib/supabase/client'
import { useStore } from '@/lib/store'
import { PLATFORMS } from '@/lib/data'
import { playSfx, type SfxName } from '@/lib/sfx'
import NotificationSettings from '@/components/NotificationSettings'

const YT_MESSAGES: Record<string, string> = {
  connected: 'YouTube is connected.',
  denied: 'You cancelled the YouTube permission screen, so nothing was connected.',
  error: 'Something went wrong while connecting YouTube. Please try again.',
  notconfigured: 'YouTube sign-in is not configured for this deployment. On Vercel, add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET under Project Settings → Environment Variables, then redeploy. For local development, add them to .env.local and restart the dev server.',
}

const PREVIEWS: { name: SfxName; label: string }[] = [
  { name: 'click', label: 'Click' },
  { name: 'open', label: 'Open' },
  { name: 'close', label: 'Close' },
  { name: 'on', label: 'Switch on' },
  { name: 'off', label: 'Switch off' },
  { name: 'success', label: 'Success' },
  { name: 'ping', label: 'Streak lands' },
  { name: 'cinema', label: 'Cinematic in' },
  { name: 'error', label: 'Error' },
]

function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return <button className={`switch ${on ? 'on' : ''}`} role="switch" aria-checked={on} aria-label={label} data-sfx={on ? 'off' : 'on'} onClick={() => onChange(!on)} />
}

export default function SettingsView() {
  const { connections, toggleConnection, ready, yt, refreshYt, disconnectYt, settings, setSettings } = useStore()
  const router = useRouter()
  const [email, setEmail] = useState<string | null>(null)
  const [ytMsg, setYtMsg] = useState('')
  const supabase = getSupabase()

  useEffect(() => {
    supabase?.auth.getUser().then(({ data }) => setEmail(data.user?.email ?? null))
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Show the result when Google sends the person back to this page.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get('yt')
    if (q) {
      setYtMsg(YT_MESSAGES[q] ?? '')
      if (q === 'connected') void refreshYt()
      window.history.replaceState(null, '', '/settings')
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  async function signOut() {
    await supabase?.auth.signOut()
    router.push('/login')
    router.refresh()
  }

  if (!ready) return <div className="skeleton" style={{ height: 240 }} />

  return (
    <>
      <h2 style={{ marginBottom: 10 }}>Connected accounts</h2>
      {ytMsg && <p className="note">{ytMsg}</p>}
      <p className="note">YouTube uses Google&apos;s real sign-in. Instagram, TikTok and X are still demo switches until their connections are built.</p>
      {yt.state === 'connected' && <p className="note">Reconnect YouTube after adding permissions in Google Cloud so Veode can read analytics and save video title or description edits.</p>}
      <div className="acct-grid">
        {PLATFORMS.map((p, i) => {
          const isYt = p.id === 'youtube'
          const on = connections[p.id]
          return (
            <div key={p.id} className="panel acct widget" style={{ '--i': i, '--span': 12 } as CSSProperties}>
              <div className="acct-logo" style={isYt && yt.thumb ? { padding: 0, overflow: 'hidden' } : undefined}>
                {isYt && yt.thumb ? <img src={yt.thumb} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : p.short}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <b>{p.name}</b>
                <div className="muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  <span className={`dot ${on ? 'on' : ''}`} />
                  {isYt && yt.state === 'loading' ? 'Checking…' : on ? (isYt && yt.title ? yt.title : 'Connected') : 'Not connected'}
                </div>
                {isYt && yt.error && <div className="muted" style={{ fontSize: 12 }}>{yt.error}</div>}
              </div>
              {isYt ? (
                on ? (
                  <div className="row">
                    <a className="btn" href="/api/youtube/connect" data-sfx="none">Reconnect</a>
                    <button className="btn" onClick={() => void disconnectYt()}>Disconnect</button>
                  </div>
                ) : (
                  <a className="btn primary" href="/api/youtube/connect" data-sfx="none" onClick={() => playSfx('click')}>Connect</a>
                )
              ) : (
                <button className={`btn ${on ? '' : 'primary'}`} onClick={() => toggleConnection(p.id)}>{on ? 'Disconnect' : 'Connect'}</button>
              )}
            </div>
          )
        })}
      </div>

      <h2 style={{ margin: '26px 0 10px' }}>Sound</h2>
      <div className="panel">
        <div className="set-row">
          <div className="grow"><b>Sound effects</b><div className="muted">Master switch for every sound.</div></div>
          <Switch on={settings.sfx} onChange={(v) => setSettings({ sfx: v })} label="Sound effects" />
        </div>
        <div className="set-row">
          <div className="grow"><b>Volume</b></div>
          <input type="range" min={0} max={1} step={0.05} value={settings.sfxVolume} disabled={!settings.sfx} aria-label="Volume" onChange={(e) => setSettings({ sfxVolume: Number(e.target.value) })} onPointerUp={() => playSfx('click', true)} />
        </div>
        <div className="set-row">
          <div className="grow"><b>Interface sounds</b><div className="muted">Clicks, menus, switches and the success chime.</div></div>
          <Switch on={settings.uiSounds} onChange={(v) => setSettings({ uiSounds: v })} label="Interface sounds" />
        </div>
        <div className="set-row">
          <div className="grow"><b>Tracker sounds</b><div className="muted">A soft ping when a light streak lands on London.</div></div>
          <Switch on={settings.trackerSounds} onChange={(v) => setSettings({ trackerSounds: v })} label="Tracker sounds" />
        </div>
        <div className="set-row" style={{ flexWrap: 'wrap' }}>
          <div className="grow"><b>Try them</b></div>
          <div className="row">
            {PREVIEWS.map((s) => (
              <button key={s.name} className="btn sm" data-sfx="none" disabled={!settings.sfx} onClick={() => playSfx(s.name, true)}>{s.label}</button>
            ))}
          </div>
        </div>
      </div>

      <h2 style={{ margin: '26px 0 10px' }}>Phone notifications</h2>
      <NotificationSettings />

      <h2 style={{ margin: '26px 0 10px' }}>Motion and display</h2>
      <div className="panel">
        <div className="set-row">
          <div className="grow"><b>Reduce motion</b><div className="muted">Calms animations and stops the globe spinning.</div></div>
          <Switch on={settings.reduceMotion} onChange={(v) => setSettings({ reduceMotion: v })} label="Reduce motion" />
        </div>
        <div className="set-row">
          <div className="grow"><b>Full screen in cinematic mode</b><div className="muted">Also fills your whole screen, not just the page.</div></div>
          <Switch on={settings.cinemaFullscreen} onChange={(v) => setSettings({ cinemaFullscreen: v })} label="Full screen in cinematic mode" />
        </div>
      </div>

      <h2 style={{ margin: '26px 0 10px' }}>Account</h2>
      <div className="panel row">
        <div style={{ flex: 1 }}>
          <b>{supabase ? email ?? 'Signed in' : 'Demo mode'}</b>
          <div className="muted">{supabase ? 'Your login is handled by Supabase.' : 'Add your Supabase keys to turn on real accounts.'}</div>
        </div>
        {supabase && <button className="btn" onClick={signOut}>Sign out</button>}
      </div>
    </>
  )
}
