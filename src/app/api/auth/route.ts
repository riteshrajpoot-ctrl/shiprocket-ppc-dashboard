import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { COOKIE, cookieOpts, readToken, signToken } from '../../../lib/auth-token'
import { cleanEmail, cleanName } from '../../../lib/stark/usage-log'

export const dynamic = 'force-dynamic'

// Step 1: name + work email (no password), remembered 30 days on this browser.
// Step 2: the daily check-in under that email: logged every day, and let in only once the admin has said Yes
// for this email on this computer in the usage sheet (each Yes lasts 30 days).
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}))
  let email: string, name: string
  try { email = cleanEmail(body.email); name = cleanName(body.name) } catch (e: any) { return NextResponse.json({ error: e.message }, { status: 400 }) }
  const res = NextResponse.json({ success: true, email, name })
  const days = 30
  res.cookies.set(COOKIE.pw, await signToken({ k: 'pw', n: email, nm: name, exp: Date.now() + days * 86400e3 }), cookieOpts(days * 86400))
  res.cookies.set(COOKIE.dev, '', cookieOpts(0))   // a new login always checks in again
  return res
}

// Who is logged in on this browser (for the check-in pop-up).
export async function GET(req: NextRequest) {
  const t = await readToken(req.cookies.get(COOKIE.pw)?.value, 'pw')
  return NextResponse.json(t && t.n ? { email: t.n, name: t.nm || '' } : { email: null })
}

// Sign out: clears both cookies.
export async function DELETE() {
  const res = NextResponse.json({ ok: true })
  res.cookies.set(COOKIE.pw, '', cookieOpts(0))
  res.cookies.set(COOKIE.dev, '', cookieOpts(0))
  return res
}
