// Sound effects made from scratch in the browser (no audio files needed).
export type SfxName = 'click' | 'open' | 'close' | 'on' | 'off' | 'success' | 'ping' | 'cinema' | 'cinemaOut' | 'error'

type Cfg = { enabled: boolean; volume: number; ui: boolean; tracker: boolean }
let cfg: Cfg = { enabled: true, volume: 0.6, ui: true, tracker: true }
let ctx: AudioContext | null = null
let noise: AudioBuffer | null = null

export function setSfxConfig(c: Cfg) {
  cfg = c
}

function audio() {
  if (typeof window === 'undefined') return null
  if (!ctx) {
    const A = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!A) return null
    ctx = new A()
  }
  if (ctx.state === 'suspended') void ctx.resume()
  return ctx
}

function tone(c: AudioContext, out: AudioNode, f: number, at: number, dur: number, gain: number, type: OscillatorType = 'sine', fEnd?: number) {
  const o = c.createOscillator()
  const g = c.createGain()
  o.type = type
  o.frequency.setValueAtTime(f, at)
  if (fEnd) o.frequency.exponentialRampToValueAtTime(fEnd, at + dur)
  g.gain.setValueAtTime(0.0001, at)
  g.gain.exponentialRampToValueAtTime(gain, at + 0.008)
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur)
  o.connect(g).connect(out)
  o.start(at)
  o.stop(at + dur + 0.05)
}

function sweep(c: AudioContext, out: AudioNode, from: number, to: number, at: number, dur: number, gain: number) {
  if (!noise) {
    noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate)
    const d = noise.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  }
  const s = c.createBufferSource()
  s.buffer = noise
  const f = c.createBiquadFilter()
  f.type = 'bandpass'
  f.Q.value = 3
  f.frequency.setValueAtTime(from, at)
  f.frequency.exponentialRampToValueAtTime(to, at + dur)
  const g = c.createGain()
  g.gain.setValueAtTime(0.0001, at)
  g.gain.exponentialRampToValueAtTime(gain, at + dur * 0.35)
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur)
  s.connect(f).connect(g).connect(out)
  s.start(at)
  s.stop(at + dur + 0.05)
}

// force = true is used by the preview buttons in Settings (ignores the category switches).
export function playSfx(name: SfxName, force = false) {
  if (!cfg.enabled) return
  if (!force) {
    if (name === 'ping' && !cfg.tracker) return
    if (name !== 'ping' && !cfg.ui) return
  }
  const c = audio()
  if (!c || c.state !== 'running') return
  const master = c.createGain()
  master.gain.value = Math.max(0, Math.min(1, cfg.volume)) * 0.5
  master.connect(c.destination)
  const t = c.currentTime

  switch (name) {
    case 'click':
      tone(c, master, 900, t, 0.05, 0.35, 'triangle', 420)
      break
    case 'open':
      sweep(c, master, 300, 2200, t, 0.28, 0.5)
      tone(c, master, 480, t + 0.18, 0.12, 0.18)
      break
    case 'close':
      sweep(c, master, 2000, 260, t, 0.24, 0.45)
      break
    case 'on':
      tone(c, master, 520, t, 0.09, 0.3)
      tone(c, master, 780, t + 0.07, 0.12, 0.3)
      break
    case 'off':
      tone(c, master, 700, t, 0.09, 0.28)
      tone(c, master, 440, t + 0.07, 0.12, 0.28)
      break
    case 'success':
      ;[523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
        tone(c, master, f, t + i * 0.085, 0.5, 0.3)
        tone(c, master, f * 2, t + i * 0.085, 0.3, 0.08)
      })
      break
    case 'ping':
      tone(c, master, 1318, t, 0.55, 0.18)
      tone(c, master, 1976, t, 0.35, 0.06)
      break
    case 'cinema':
      tone(c, master, 75, t, 1.6, 0.9, 'sine', 38)
      sweep(c, master, 200, 3000, t, 1.4, 0.35)
      tone(c, master, 330, t + 1.0, 1.2, 0.12)
      break
    case 'cinemaOut':
      sweep(c, master, 2600, 200, t, 0.7, 0.35)
      tone(c, master, 120, t, 0.7, 0.4, 'sine', 50)
      break
    case 'error':
      tone(c, master, 160, t, 0.22, 0.4, 'sawtooth', 110)
      break
  }
}
