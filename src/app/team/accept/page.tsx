'use client'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'

export default function AcceptTeamInvitationPage() {
  const router = useRouter()
  const [message, setMessage] = useState('Accepting your workspace invitation…')
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get('token')
    fetch('/api/team/accept', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      ...(token ? { body: JSON.stringify({ token }) } : {}),
    })
      .then(async (response) => {
        const body = await response.json() as { error?: string }
        if (!response.ok) throw new Error(body.error ?? 'Could not accept this invitation.')
        router.replace('/')
        router.refresh()
      })
      .catch((error: unknown) => {
        setFailed(true)
        setMessage(error instanceof Error ? error.message : 'Could not accept this invitation.')
      })
  }, [router])

  return (
    <main className="login">
      <section className="panel">
        <h1>{failed ? 'Invitation not accepted' : 'Joining Veode'}</h1>
        <p className="muted" style={{ marginTop: 10 }}>{message}</p>
        {failed && <a className="btn" href="/">Return to Veode</a>}
      </section>
    </main>
  )
}
