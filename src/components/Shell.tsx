'use client'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { getSupabase } from '@/lib/supabase/client'
import { StoreProvider, useStore } from '@/lib/store'
import { playSfx, type SfxName } from '@/lib/sfx'
import Customization from './Customization'

// Simple text icons keep navigation lightweight without an icon-font dependency.
const NAV = [
  { href: '/', label: 'Overview', icon: '⌂' },
  { href: '/analytics', label: 'Analytics', icon: '↗' },
  { href: '/content', label: 'Content', icon: '▧' },
  { href: '/tracker', label: 'Tracker', icon: '◎' },
  { href: '/calendar', label: 'Calendar', icon: '▦' },
  { href: '/veo', label: 'Veo', icon: '✦', badge: 'NEW' },
]
const TITLES: Record<string, string> = {
  '/': 'Overview',
  '/analytics': 'Analytics',
  '/content': 'Content',
  '/tracker': 'Tracker',
  '/calendar': 'Calendar',
  '/veo': 'Veo',
  '/settings': 'Settings',
  '/team': 'Team',
}

export default function Shell({ children }: { children: ReactNode }) {
  return (
    <StoreProvider>
      <Frame>{children}</Frame>
    </StoreProvider>
  )
}

function Frame({ children }: { children: ReactNode }) {
  const path = usePathname()
  const router = useRouter()
  const { teamAccess } = useStore()
  const [menuOpen, setMenuOpen] = useState(true)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [email, setEmail] = useState<string | null>(null)

  useEffect(() => {
    if (window.innerWidth < 860) setMenuOpen(false)
  }, [])
  // Sound effects for every button, link and tick box (turn off in Settings).
  useEffect(() => {
    const click = (e: MouseEvent) => {
      const t = e.target as HTMLElement | null
      if (!t || !t.closest) return
      const tagged = t.closest<HTMLElement>('[data-sfx]')
      if (tagged) {
        const n = tagged.dataset.sfx
        if (n && n !== 'none') playSfx(n as SfxName)
        return
      }
      if (t.closest('button, a, .tab, .cal-day, .preset')) playSfx('click')
    }
    const change = (e: Event) => {
      const t = e.target as HTMLInputElement | null
      if (t && t.type === 'checkbox') playSfx(t.checked ? 'on' : 'off')
    }
    document.addEventListener('click', click)
    document.addEventListener('change', change)
    return () => {
      document.removeEventListener('click', click)
      document.removeEventListener('change', change)
    }
  }, [])
  useEffect(() => {
    const sb = getSupabase()
    if (!sb) return
    sb.auth.getUser().then(({ data }) => setEmail(data.user?.email ?? null))
  }, [])

  const sectionForPath = (pathname: string) => {
    if (pathname === '/') return 'overview'
    if (pathname.startsWith('/content')) return 'content'
    return pathname.slice(1).split('/')[0]
  }
  const section = sectionForPath(path)
  const routeAllowed = teamAccess.mode === 'demo' || teamAccess.role === 'owner' || teamAccess.permissions.sections.includes(section)
  useEffect(() => {
    if (!teamAccess.ready || teamAccess.mode === 'error' || routeAllowed) return
    const firstAllowed = ['overview', 'tracker', 'calendar'].find((item) => teamAccess.permissions.sections.includes(item))
    if (firstAllowed) router.replace(firstAllowed === 'overview' ? '/' : `/${firstAllowed}`)
  }, [teamAccess, routeAllowed, router])

  if (!teamAccess.ready) return <div className="skeleton" style={{ height: '100vh' }} />
  if (teamAccess.mode === 'error') {
    return <main className="content"><p className="thumbnail-error" role="alert">Workspace access could not be loaded: {teamAccess.error}</p></main>
  }
  if (!routeAllowed) return <main className="content"><p className="note">This page is not available to your workspace account.</p></main>

  const visibleNav = NAV.filter((item) => {
    if (teamAccess.role === 'owner') return true
    return teamAccess.permissions.sections.includes(item.href === '/' ? 'overview' : item.href.slice(1))
  })

  return (
    <div className="shell">
      <aside className={`sidebar ${menuOpen ? '' : 'closed'}`} aria-hidden={!menuOpen}>
        <div className="sidebar-inner">
          <div className="brand">
            <span className="brand-mark" /> Veode
          </div>
          <nav className="nav">
            {visibleNav.map((n, i) => (
              <Link
                key={n.href}
                href={n.href}
                className={`nav-item ${path === n.href || (n.href === '/content' && path.startsWith('/content/')) ? 'active' : ''}`}
                style={{ '--i': i } as CSSProperties}
                tabIndex={menuOpen ? 0 : -1}
              >
                <span className="nav-icon">{n.icon}</span>
                {n.label}
                {n.badge && <span className="badge">{n.badge}</span>}
              </Link>
            ))}
          </nav>
          <div className="nav-spacer" />
          <nav className="nav">
            <button
              className={`nav-item ${sheetOpen ? 'active' : ''}`}
              style={{ '--i': visibleNav.length } as CSSProperties}
              data-sfx={sheetOpen ? 'close' : 'open'}
              onClick={() => setSheetOpen(!sheetOpen)}
              tabIndex={menuOpen ? 0 : -1}
            >
              <span className="nav-icon">◐</span>Customization
            </button>
            {teamAccess.role === 'owner' && (
              <>
                <Link
                  href="/settings"
                  className={`nav-item ${path === '/settings' ? 'active' : ''}`}
                  style={{ '--i': visibleNav.length + 1 } as CSSProperties}
                  tabIndex={menuOpen ? 0 : -1}
                >
                  <span className="nav-icon">{'⚙\uFE0E'}</span>Settings
                </Link>
                <Link
                  href="/team"
                  className={`nav-item ${path === '/team' ? 'active' : ''}`}
                  style={{ '--i': visibleNav.length + 2 } as CSSProperties}
                  tabIndex={menuOpen ? 0 : -1}
                >
                  <span className="nav-icon">♧</span>Team
                </Link>
              </>
            )}
          </nav>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <button className="icon-btn" data-sfx={menuOpen ? 'close' : 'open'} aria-label={menuOpen ? 'Close menu' : 'Open menu'} onClick={() => setMenuOpen(!menuOpen)}>
            ☰
          </button>
          <h1>{TITLES[path] ?? (path.startsWith('/content/') ? 'Content' : 'Workspace')}</h1>
          <div className="grow" />
          {email && <span className="chip">{email}</span>}
          {teamAccess.role === 'owner'
            ? <Link href="/calendar" className="btn primary pulse">Schedule a post</Link>
            : teamAccess.permissions.sections.includes('calendar') && <Link href="/calendar" className="btn">View calendar</Link>}
        </header>
        <div className="content" key={path}>
          {children}
        </div>
      </main>

      <Customization open={sheetOpen} onClose={() => setSheetOpen(false)} left={menuOpen ? 262 : 12} />
    </div>
  )
}
