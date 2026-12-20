'use client'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { getSupabase } from '@/lib/supabase/client'

export default function LoginPage() {
  const router = useRouter()
  const [mode, setMode] = useState<'in' | 'up'>('in')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const [canResendConfirmation, setCanResendConfirmation] = useState(false)
  const supabase = getSupabase()

  function getPostLoginPath() {
    const requested = new URLSearchParams(window.location.search).get('next')
    return requested?.startsWith('/') && !requested.startsWith('//') ? requested : '/'
  }

  function authCallbackUrl() {
    const callback = new URL('/auth/callback', window.location.origin)
    callback.searchParams.set('next', getPostLoginPath())
    return callback.toString()
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!supabase) return
    setBusy(true)
    setMsg('')
    if (mode === 'in') {
      const { error } = await supabase.auth.signInWithPassword({ email, password })
      if (error) setMsg(error.message)
      else {
        router.replace(getPostLoginPath())
        router.refresh()
      }
    } else {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: { emailRedirectTo: authCallbackUrl() },
      })
      if (error) setMsg(error.message)
      else if (data.session) {
        router.replace(getPostLoginPath())
        router.refresh()
      } else {
        setCanResendConfirmation(true)
        setMsg('Account created. Check your email for a confirmation link before signing in.')
      }
    }
    setBusy(false)
  }

  async function resendConfirmation() {
    if (!supabase || !email.trim()) {
      setMsg('Enter the email address you used to create your account first.')
      return
    }
    setBusy(true)
    setMsg('')
    const { error } = await supabase.auth.resend({
      type: 'signup',
      email: email.trim(),
      options: { emailRedirectTo: authCallbackUrl() },
    })
    setMsg(error ? `Could not resend confirmation: ${error.message}` : 'Confirmation email sent. Check your inbox and spam folder.')
    setBusy(false)
  }

  return (
    <div className="login">
      <div className="panel">
        <div className="brand" style={{ padding: 0, marginBottom: 18 }}>
          <span className="brand-mark" /> Veode
        </div>
        <h2 style={{ marginBottom: 14 }}>{mode === 'in' ? 'Sign in' : 'Create your account'}</h2>

        {!supabase ? (
          <>
            <p className="note">
              Supabase isn&apos;t connected yet, so the site is running in demo mode. Add your keys to
              <b> .env.local</b> to turn on real accounts.
            </p>
            <Link href="/" className="btn primary">Continue to the demo</Link>
          </>
        ) : (
          <form onSubmit={submit}>
            <div className="field">
              <label htmlFor="email">Email</label>
              <input id="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="pw">Password</label>
              <input id="pw" type="password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} />
            </div>
            {msg && <p className="note">{msg}</p>}
            <div className="row">
              <button className="btn primary" disabled={busy}>
                {busy ? 'Working…' : mode === 'in' ? 'Sign in' : 'Create account'}
              </button>
              <button type="button" className="btn" onClick={() => { setMode(mode === 'in' ? 'up' : 'in'); setMsg('') }}>
                {mode === 'in' ? 'I need an account' : 'I have an account'}
              </button>
            </div>
            {(canResendConfirmation || mode === 'in') && (
              <button className="btn" type="button" disabled={busy} onClick={() => void resendConfirmation()} style={{ marginTop: 12 }}>
                Resend confirmation email
              </button>
            )}
          </form>
        )}
      </div>
    </div>
  )
}
