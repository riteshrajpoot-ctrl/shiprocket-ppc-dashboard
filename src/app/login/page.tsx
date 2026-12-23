'use client'

import { useState, Suspense } from 'react'
import { useSearchParams } from 'next/navigation'

// Sign in once with work email + name (no password). The admin approves each email on each computer in the
// usage sheet (each Yes lasts 30 days); every day's first visit is logged automatically.
function LoginForm() {
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const searchParams = useSearchParams()
  const from = searchParams.get('from') || '/dashboard'
  const safeFrom = from.startsWith('/') && !from.startsWith('//') ? from : '/dashboard'

  const handleLogin = async () => {
    if (!email || !name) return
    setLoading(true); setError('')
    try {
      const res = await fetch('/api/auth', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, name }) })
      const j = await res.json().catch(() => ({}))
      if (res.ok) { window.location.href = '/checkin?next=' + encodeURIComponent(safeFrom) }
      else { setError(j.error || 'Could not sign in') }
    } catch { setError('Something went wrong. Please try again.') }
    setLoading(false)
  }

  const box = { width: '100%', padding: '10px 14px', borderRadius: 8, border: '1.5px solid #E5E7EB', fontSize: 14, color: '#111827', outline: 'none', boxSizing: 'border-box' as const }
  const label = { fontSize: 12, fontWeight: 500, color: '#374151', display: 'block', marginBottom: 6 }
  const ready = !!email && name.trim().length >= 2 && !loading

  return (
    <div style={{ background: '#fff', borderRadius: 16, padding: '40px 36px', width: '100%', maxWidth: 380, boxShadow: '0 25px 50px rgba(0,0,0,0.3)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 28 }}>
        <div style={{ width: 36, height: 36, borderRadius: 8, background: '#F97316', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <span style={{ color: '#fff', fontSize: 13, fontWeight: 800 }}>S2</span>
        </div>
        <div>
          <div style={{ fontSize: 14, fontWeight: 700, color: '#111827' }}>STARK 2.0</div>
          <div style={{ fontSize: 11, color: '#9CA3AF' }}>Shiprocket · Internal tool</div>
        </div>
      </div>
      <h1 style={{ fontSize: 20, fontWeight: 700, color: '#111827', margin: '0 0 6px' }}>Sign in</h1>
      <p style={{ fontSize: 13, color: '#6B7280', margin: '0 0 24px' }}>Use your work email. A new computer opens once the admin approves it.</p>
      <div style={{ marginBottom: 14 }}>
        <label htmlFor="login-email" style={label}>Work email</label>
        <input id="login-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@shiprocket.com" autoFocus style={box} />
      </div>
      <div style={{ marginBottom: 16 }}>
        <label htmlFor="login-name" style={label}>Your name</label>
        <input id="login-name" type="text" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && ready && handleLogin()} placeholder="First and last name" style={box} />
        {error && <p role="alert" style={{ fontSize: 12, color: '#EF4444', margin: '6px 0 0' }}>{error}</p>}
      </div>
      <button onClick={handleLogin} disabled={!ready} style={{ width: '100%', padding: '11px 0', borderRadius: 8, border: 'none', background: ready ? '#F97316' : '#E5E7EB', color: ready ? '#fff' : '#9CA3AF', fontSize: 14, fontWeight: 700, cursor: ready ? 'pointer' : 'not-allowed' }}>
        {loading ? 'Signing in…' : 'Sign in →'}
      </button>
      <p style={{ fontSize: 11, color: '#9CA3AF', textAlign: 'center', marginTop: 20 }}>Every visit is logged for the team’s usage sheet.</p>
    </div>
  )
}

export default function LoginPage() {
  return (
    <div style={{ minHeight: '100vh', background: 'linear-gradient(135deg, #0F172A 0%, #1E293B 100%)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'Inter, -apple-system, sans-serif', padding: 16 }}>
      <Suspense fallback={<div style={{ color: '#fff', fontSize: 14 }}>Loading...</div>}>
        <LoginForm />
      </Suspense>
    </div>
  )
}
