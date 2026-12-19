'use client'
import { useRef, useState, type CSSProperties } from 'react'
import { useStore } from '@/lib/store'

// Pulling further gets harder: the movement slows down the more you drag (rubber banding).
const rubber = (d: number) => 120 * (1 - Math.exp(-d / 200))

// Crops the chosen photo to a square and shrinks it so it is small enough to save in the browser.
function fileToAvatar(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    const url = URL.createObjectURL(file)
    img.onload = () => {
      const size = 256
      const c = document.createElement('canvas')
      c.width = size
      c.height = size
      const m = Math.min(img.width, img.height)
      c.getContext('2d')?.drawImage(img, (img.width - m) / 2, (img.height - m) / 2, m, m, 0, 0, size, size)
      URL.revokeObjectURL(url)
      resolve(c.toDataURL('image/jpeg', 0.85))
    }
    img.onerror = () => reject(new Error('Could not read that image'))
    img.src = url
  })
}

export default function Customization({ open, onClose, left }: { open: boolean; onClose: () => void; left: number }) {
  const { presets, activeId, setActiveId, addPreset, deletePreset, avatar, setAvatar, settings, setSettings, yt } = useStore()
  const [photoMsg, setPhotoMsg] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)
  const [name, setName] = useState('My preset')
  const [accent, setAccent] = useState('#496b55')
  const [accent2, setAccent2] = useState('#b66b4b')
  const [graphLineColor, setGraphLineColor] = useState('#496b55')
  const [bg, setBg] = useState('#f4f2ec')
  const [hud, setHud] = useState(false)

  const [drag, setDrag] = useState(0)
  const [dragging, setDragging] = useState(false)
  const startY = useRef(0)

  function down(e: React.PointerEvent<HTMLDivElement>) {
    setDragging(true)
    startY.current = e.clientY
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  function move(e: React.PointerEvent<HTMLDivElement>) {
    if (!dragging) return
    setDrag(rubber(Math.max(0, e.clientY - startY.current)))
  }
  function up() {
    setDragging(false)
    if (drag > 70) onClose()
    setDrag(0) // springs back
  }

  async function pickPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]
    if (!f) return
    try {
      setAvatar(await fileToAvatar(f))
      setPhotoMsg('')
    } catch {
      setPhotoMsg('That file could not be used. Try a PNG or JPG.')
    }
    e.target.value = ''
  }

  function create() {
    addPreset({ id: 'p' + Date.now(), name: name.trim() || 'My preset', accent, accent2, graphLineColor, bg, hud })
  }

  return (
    <div className={`sheet-pos ${open ? 'open' : ''}`} style={{ left } as CSSProperties} aria-hidden={!open}>
      <div className="sheet-x">
        <div className="sheet-y">
          <div className={`panel sheet ${dragging ? 'dragging' : ''}`} style={{ transform: `translateY(${drag}px)` }}>
            <div className="sheet-head" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
              <b>Customization</b>
              <button className="icon-btn" style={{ width: 30, height: 30, fontSize: 14 }} onClick={onClose} aria-label="Close customization" onPointerDown={(e) => e.stopPropagation()}>
                ✕
              </button>
            </div>
            <div className="sheet-body">
              <h3 style={{ marginTop: 0 }}>Your channel photo</h3>
              <div className="avatar-pick">
                <div className="thumb">
                  {avatar ?? yt.thumb ? <img src={(avatar ?? yt.thumb) as string} alt="Channel photo" /> : <span className="muted">?</span>}
                </div>
                <div className="row">
                  <input ref={fileRef} type="file" accept="image/*" hidden onChange={pickPhoto} />
                  <button className="btn sm" onClick={() => fileRef.current?.click()} tabIndex={open ? 0 : -1}>Upload photo</button>
                  {avatar && <button className="btn sm" onClick={() => setAvatar(null)} tabIndex={open ? 0 : -1}>Remove</button>}
                </div>
              </div>
              <p className="muted" style={{ fontSize: 12 }}>Shown on the globe in Tracker. Without one, your YouTube picture is used.</p>
              {photoMsg && <p className="note">{photoMsg}</p>}

              <h3>Tracker</h3>
              <label className="check">
                <input type="checkbox" checked={settings.showRevenue} onChange={(e) => setSettings({ showRevenue: e.target.checked })} tabIndex={open ? 0 : -1} />
                Show total revenue in the Tracker tab
              </label>
              <p className="muted" style={{ fontSize: 12 }}>Shows what your channel earned over the last 30 days. Needs YouTube connected and a monetized channel.</p>

              <h3>Presets</h3>
              {presets.map((p) => (
                <div key={p.id} style={{ position: 'relative' }}>
                  <button className={`preset ${p.id === activeId ? 'on' : ''}`} onClick={() => setActiveId(p.id)} tabIndex={open ? 0 : -1}>
                    <span className="swatch" style={{ background: `linear-gradient(135deg, ${p.accent}, ${p.accent2}), ${p.bg}` }} />
                    <span>
                      <b>{p.name}</b>
                      <br />
                      <span className="muted" style={{ fontSize: 12 }}>{p.id === activeId ? 'In use' : p.hud ? 'HUD look' : 'Clean look'}</span>
                    </span>
                  </button>
                  {p.id !== 'jarvis' && (
                    <button className="btn danger sm" style={{ position: 'absolute', right: 10, top: 14 }} onClick={() => deletePreset(p.id)} tabIndex={open ? 0 : -1}>
                      Delete
                    </button>
                  )}
                </div>
              ))}

              <h3>Make your own</h3>
              <div className="field">
                <label htmlFor="pn">Name</label>
                <input id="pn" type="text" value={name} onChange={(e) => setName(e.target.value)} tabIndex={open ? 0 : -1} />
              </div>
              <div className="row" style={{ marginBottom: 12 }}>
                <label className="muted">Accent <input type="color" value={accent} onChange={(e) => setAccent(e.target.value)} tabIndex={open ? 0 : -1} /></label>
                <label className="muted">Second <input type="color" value={accent2} onChange={(e) => setAccent2(e.target.value)} tabIndex={open ? 0 : -1} /></label>
                <label className="muted">Graph line <input type="color" value={graphLineColor} onChange={(e) => setGraphLineColor(e.target.value)} tabIndex={open ? 0 : -1} /></label>
                <label className="muted">Background <input type="color" value={bg} onChange={(e) => setBg(e.target.value)} tabIndex={open ? 0 : -1} /></label>
              </div>
              <label className="check">
                <input type="checkbox" checked={hud} onChange={(e) => setHud(e.target.checked)} tabIndex={open ? 0 : -1} /> Jarvis HUD grid and corners
              </label>
              <button className="btn primary" style={{ marginTop: 10 }} onClick={create} tabIndex={open ? 0 : -1}>Save preset</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
