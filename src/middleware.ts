import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { COOKIE, readToken } from './lib/auth-token';

// Every page and API needs: a sign-in with work email (cookie ppc_auth) AND today's logged, approved visit (cookie stark_dev).
// Machines keep working with their own keys: Google Ads / Sheets scripts send x-stark-key, Vercel cron sends CRON_SECRET.
const OPEN_PAGES = ['/login'];
const OPEN_API = ['/api/auth'];
const OWN_AUTH_API = ['/api/google/', '/api/stark/cron'];   // these routes check their own key on every call

export async function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const isApi = pathname.startsWith('/api/');
  if (OPEN_PAGES.includes(pathname) || OPEN_API.includes(pathname)) return NextResponse.next();
  if (OWN_AUTH_API.some((p) => pathname.startsWith(p))) return NextResponse.next();
  const key = process.env.STARK_INGEST_KEY;
  if (key && key.length >= 16 && req.headers.get('x-stark-key') === key) return NextResponse.next();

  const deny = (status: number, error: string, to: string) => isApi
    ? NextResponse.json({ error }, { status })
    : NextResponse.redirect(new URL(`${to}${to.includes('?') ? '&' : '?'}${to.startsWith('/login') ? 'from' : 'next'}=${encodeURIComponent(pathname + search)}`, req.url));

  const pw = await readToken(req.cookies.get(COOKIE.pw)?.value, 'pw');
  if (!pw || !pw.n) return deny(401, 'Login needed', '/login');   // logins from before email ids must log in again
  // Signed in: the check-in page and its API are allowed, so the visit is logged and approval checked.
  if (pathname === '/checkin' || pathname === '/api/stark/checkin') return NextResponse.next();
  const dev = await readToken(req.cookies.get(COOKIE.dev)?.value, 'dev');
  if (!dev || dev.n !== pw.n) return deny(403, 'Daily check-in needed', '/checkin');   // today's pass must be for the same email
  return NextResponse.next();
}

export const config = {
  // Everything except Next's static files and images in /public.
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|gif|svg|webp|ico|txt|xml)$).*)'],
};
