'use client'
import { useEffect, useRef } from 'react'
import { LAND_ROWS } from '@/lib/landdata'

// ---------- land dots (turned into 3D points once) ----------
const RAD = Math.PI / 180
const LAND = (() => {
  const pts: number[] = []
  LAND_ROWS.split('|').forEach((row) => {
    const [lat, lons] = row.split(':')
    const phi = Number(lat) * RAD
    lons.split(',').forEach((l) => {
      const lam = Number(l) * RAD
      pts.push(Math.cos(phi) * Math.cos(lam), Math.cos(phi) * Math.sin(lam), Math.sin(phi))
    })
  })
  return new Float32Array(pts)
})()

type V3 = [number, number, number]
const vec = (lat: number, lon: number): V3 => [Math.cos(lat * RAD) * Math.cos(lon * RAD), Math.cos(lat * RAD) * Math.sin(lon * RAD), Math.sin(lat * RAD)]
const LONDON = { lat: 51.5, lon: -0.13 }
const LONDON_V = vec(LONDON.lat, LONDON.lon)

// Places the light streaks start from.
const CITIES: [number, number][] = [
  [40.7, -74], [34, -118.2], [19.4, -99.1], [-23.5, -46.6], [6.5, 3.4], [-33.9, 18.4],
  [25.2, 55.3], [19.1, 72.9], [1.35, 103.8], [35.7, 139.7], [-33.9, 151.2], [55.8, 37.6],
  [43.7, -79.4], [30, 31.2], [-34.6, -58.4], [37.6, 127],
]

const TILT = 0.5 // how far the north pole leans toward us (radians)
const SPIN = 4.5 // degrees per second (slow)
const STREAK_SPEED = SPIN * 4 // streaks travel 4x faster than the globe spins
const TRAIL_DEG = 20 // how long each streak's tail is

// Keep the spin angle between the normal view and the cinematic view so it never jumps.
let sharedLon = 10

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '')
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h
  const n = parseInt(full, 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

type Streak = { a: V3; b: V3; omega: number; t: number; speed: number }
type Ripple = { age: number }

export default function Globe({ onLand, still = false }: { onLand?: () => void; still?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const landCb = useRef(onLand)
  landCb.current = onLand

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const parent = canvas.parentElement as HTMLElement

    let w = 0
    let h = 0
    let dpr = 1
    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2)
      w = parent.clientWidth
      h = parent.clientHeight
      canvas.width = Math.round(w * dpr)
      canvas.height = Math.round(h * dpr)
      canvas.style.width = w + 'px'
      canvas.style.height = h + 'px'
    }
    resize()
    const ro = new ResizeObserver(resize)
    ro.observe(parent)

    let accent = hexToRgb('#38bdf8')
    let accent2 = hexToRgb('#7c5cff')
    const readColors = () => {
      const cs = getComputedStyle(document.documentElement)
      const a = cs.getPropertyValue('--accent').trim()
      const b = cs.getPropertyValue('--accent2').trim()
      if (a.startsWith('#')) accent = hexToRgb(a)
      if (b.startsWith('#')) accent2 = hexToRgb(b)
    }
    readColors()

    const streaks: Streak[] = []
    const ripples: Ripple[] = []
    let nextSpawn = 0.8
    let lon0 = sharedLon
    let last = performance.now()
    let clock = 0
    let frame = 0
    let raf = 0

    // world -> view: spin around the pole, then lean the pole toward the viewer
    const project = (p: V3, c0: number, s0: number, ct: number, st: number): V3 => {
      const x1 = p[0] * c0 + p[1] * s0
      const y1 = -p[0] * s0 + p[1] * c0
      const z1 = p[2]
      return [x1 * ct + z1 * st, y1, -x1 * st + z1 * ct] // [depth toward viewer, right, up]
    }

    const loop = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.05)
      last = now
      clock += dt
      frame++
      if (frame % 90 === 0) readColors()
      if (!still) lon0 += SPIN * dt
      if (lon0 > 180) lon0 -= 360
      sharedLon = lon0

      const c0 = Math.cos(lon0 * RAD)
      const s0 = Math.sin(lon0 * RAD)
      const ct = Math.cos(TILT)
      const st = Math.sin(TILT)
      const R = Math.min(w, h) * 0.4
      const cx = w / 2
      const cy = h / 2
      const [ar, ag, ab] = accent
      const [br, bg, bb] = accent2

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, w, h)

      // atmosphere glow
      const glow = ctx.createRadialGradient(cx, cy, R * 0.9, cx, cy, R * 1.45)
      glow.addColorStop(0, `rgba(${ar},${ag},${ab},0.28)`)
      glow.addColorStop(0.45, `rgba(${br},${bg},${bb},0.08)`)
      glow.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.fillStyle = glow
      ctx.fillRect(0, 0, w, h)

      // sphere body
      const body = ctx.createRadialGradient(cx - R * 0.35, cy - R * 0.4, R * 0.1, cx, cy, R)
      body.addColorStop(0, `rgba(${br},${bg},${bb},0.22)`)
      body.addColorStop(1, 'rgba(2,5,12,0.85)')
      ctx.beginPath()
      ctx.arc(cx, cy, R, 0, Math.PI * 2)
      ctx.fillStyle = body
      ctx.fill()
      ctx.lineWidth = 1.4
      ctx.strokeStyle = `rgba(${ar},${ag},${ab},0.7)`
      ctx.stroke()

      // faint grid lines (latitude and longitude)
      ctx.lineWidth = 0.7
      ctx.strokeStyle = `rgba(${ar},${ag},${ab},0.16)`
      const line = (fn: (k: number) => V3, steps: number) => {
        ctx.beginPath()
        let pen = false
        for (let k = 0; k <= steps; k++) {
          const v = project(fn(k / steps), c0, s0, ct, st)
          if (v[0] > 0) {
            const x = cx + R * v[1]
            const y = cy - R * v[2]
            if (pen) ctx.lineTo(x, y)
            else ctx.moveTo(x, y)
            pen = true
          } else pen = false
        }
        ctx.stroke()
      }
      for (let lat = -60; lat <= 60; lat += 30) line((k) => vec(lat, -180 + k * 360), 72)
      for (let lon = -180; lon < 180; lon += 30) line((k) => vec(-90 + k * 180, lon), 36)

      // land dots
      for (let i = 0; i < LAND.length; i += 3) {
        const v = project([LAND[i], LAND[i + 1], LAND[i + 2]], c0, s0, ct, st)
        if (v[0] <= 0) continue
        ctx.fillStyle = `rgba(${ar},${ag},${ab},${0.25 + v[0] * 0.6})`
        const s = 1.1 + v[0] * 0.9
        ctx.fillRect(cx + R * v[1] - s / 2, cy - R * v[2] - s / 2, s, s)
      }

      // London marker
      const lp = project(LONDON_V, c0, s0, ct, st)
      const lx = cx + R * lp[1]
      const ly = cy - R * lp[2]
      const londonVisible = lp[0] > 0.02
      if (londonVisible) {
        const pulse = (Math.sin(clock * 3) + 1) / 2
        ctx.beginPath()
        ctx.arc(lx, ly, 3.2, 0, Math.PI * 2)
        ctx.fillStyle = '#fff'
        ctx.fill()
        ctx.beginPath()
        ctx.arc(lx, ly, 6 + pulse * 3, 0, Math.PI * 2)
        ctx.strokeStyle = `rgba(255,255,255,${0.7 - pulse * 0.4})`
        ctx.lineWidth = 1.2
        ctx.stroke()
        ctx.font = '600 11px ui-sans-serif, system-ui, sans-serif'
        ctx.fillStyle = 'rgba(255,255,255,0.85)'
        ctx.fillText('London', lx + 12, ly - 8)
      }

      // landing ripples
      for (let i = ripples.length - 1; i >= 0; i--) {
        const r = ripples[i]
        r.age += dt
        const k = r.age / 1.3
        if (k >= 1) {
          ripples.splice(i, 1)
          continue
        }
        if (londonVisible) {
          ctx.beginPath()
          ctx.ellipse(lx, ly, R * 0.16 * k, R * 0.16 * k * Math.max(0.25, lp[0]), 0, 0, Math.PI * 2)
          ctx.strokeStyle = `rgba(255,255,255,${0.9 * (1 - k)})`
          ctx.lineWidth = 2 * (1 - k) + 0.5
          ctx.stroke()
        }
      }

      // streaks: shooting stars that arc toward London
      if (!still) {
        nextSpawn -= dt
        const facing = LONDON_V[0] * c0 + LONDON_V[1] * s0 // is London roughly facing us?
        if (nextSpawn <= 0 && streaks.length < 3 && facing > -0.25) {
          const far = CITIES.map((c) => ({ c, d: Math.acos(Math.max(-1, Math.min(1, vec(c[0], c[1]).reduce((s, v, i) => s + v * LONDON_V[i], 0)))) / RAD }))
            .filter((x) => x.d > 35 && x.d < 150)
          const pick = far[Math.floor(Math.random() * far.length)]
          if (pick) {
            const a = vec(pick.c[0], pick.c[1])
            streaks.push({ a, b: LONDON_V, omega: pick.d * RAD, t: 0, speed: STREAK_SPEED / pick.d })
          }
          nextSpawn = 2.4 + Math.random() * 2.2
        }
      }

      const pointAt = (s: Streak, t: number): V3 => {
        const so = Math.sin(s.omega)
        const k1 = Math.sin((1 - t) * s.omega) / so
        const k2 = Math.sin(t * s.omega) / so
        const alt = 1.03 + 0.2 * Math.sin(Math.PI * t) * (s.omega / Math.PI)
        return [(s.a[0] * k1 + s.b[0] * k2) * alt, (s.a[1] * k1 + s.b[1] * k2) * alt, (s.a[2] * k1 + s.b[2] * k2) * alt]
      }
      const seen = (v: V3) => v[0] >= 0 || v[1] * v[1] + v[2] * v[2] > 1

      ctx.globalCompositeOperation = 'lighter'
      for (let i = streaks.length - 1; i >= 0; i--) {
        const s = streaks[i]
        s.t += s.speed * dt
        if (s.t >= 1) {
          streaks.splice(i, 1)
          ripples.push({ age: 0 })
          landCb.current?.()
          continue
        }
        const tail = (TRAIL_DEG * RAD) / s.omega
        const N = 16
        let prev: V3 | null = null
        for (let k = 0; k <= N; k++) {
          const tt = Math.max(0, s.t - tail * (1 - k / N))
          const v = project(pointAt(s, tt), c0, s0, ct, st)
          if (prev && seen(v) && seen(prev)) {
            const f = k / N
            ctx.beginPath()
            ctx.moveTo(cx + R * prev[1], cy - R * prev[2])
            ctx.lineTo(cx + R * v[1], cy - R * v[2])
            ctx.strokeStyle = `rgba(255,255,255,${f * f * 0.95})`
            ctx.lineWidth = 0.6 + f * 2.4
            ctx.lineCap = 'round'
            ctx.stroke()
          }
          prev = v
        }
        const head = project(pointAt(s, s.t), c0, s0, ct, st)
        if (seen(head)) {
          const hx = cx + R * head[1]
          const hy = cy - R * head[2]
          const g = ctx.createRadialGradient(hx, hy, 0, hx, hy, 12)
          g.addColorStop(0, 'rgba(255,255,255,1)')
          g.addColorStop(0.3, `rgba(${ar},${ag},${ab},0.55)`)
          g.addColorStop(1, 'rgba(0,0,0,0)')
          ctx.fillStyle = g
          ctx.fillRect(hx - 12, hy - 12, 24, 24)
        }
      }
      ctx.globalCompositeOperation = 'source-over'

      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
    }
  }, [still])

  return <canvas ref={ref} aria-label="Globe with light streaks landing on London" role="img" />
}
