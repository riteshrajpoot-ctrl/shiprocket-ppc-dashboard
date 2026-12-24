import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { COOKIE, readToken, parsePanels } from './lib/auth-token';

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

  // Panels (23 Dec): the Checkout team sees only Checkout; LM / Quick only for people approved for them.
  // Passes from before panels existed carry no list = LM + Quick (what they could open then).
  const panels = dev.p === undefined ? ['lm', 'quick'] : parsePanels(dev.p);
  const core = panels.includes('lm') || panels.includes('quick');
  const home = panels.includes('lm') ? '/google-gap?b=lm' : panels.includes('checkout') ? '/google-gap?b=checkout' : '/dashboard';
  const noAccess = (b: string) => isApi
    ? NextResponse.json({ error: `No access to ${b === 'checkout' ? 'Shiprocket Checkout' : b === 'lm' ? 'Shiprocket LM' : b === 'quick' ? 'Shiprocket Quick' : 'this page'} for this login` }, { status: 403 })
    : NextResponse.redirect(new URL(home, req.url));
  const fromQuery = req.nextUrl.searchParams.get('b');
  const cookieB = req.cookies.get('stark_business')?.value;
  const known = (v: any) => v === 'lm' || v === 'quick' || v === 'checkout';
  if (pathname.startsWith('/api/stark/') || pathname.startsWith('/google-gap') || pathname === '/competitors') {
    // Which business this request is about: ?b= first, then (APIs) the JSON body's b, then the business switch's cookie.
    let b: string | null = known(fromQuery) ? fromQuery : null;
    if (!b && isApi && req.method !== 'GET' && req.method !== 'HEAD') {
      try { const body = await req.clone().json(); if (known(body && body.b)) b = body.b; else if (Array.isArray(body && body.items) && known(body.items[0] && body.items[0].b)) b = body.items[0].b; } catch { /* not JSON */ }
    }
    if (!b && pathname.startsWith('/api/stark/') && ['/api/stark/refresh', '/api/stark/status', '/api/stark/utm-test'].includes(pathname)) b = core ? 'lm' : null;
    if (!b) b = known(cookieB) ? cookieB! : 'quick';
    if (!panels.includes(b)) {
      // Pages: a Checkout-only person opening /google-gap without ?b= goes to Checkout instead of an error.
      if (!isApi && !known(fromQuery) && panels.length === 1) return NextResponse.redirect(new URL(home, req.url));
      return noAccess(b);
    }
    return NextResponse.next();
  }
  // Everything else (Meta dashboards, creative tools, Branch, AI chat…) is LM / Quick only.
  if (!core) return noAccess('');
  return NextResponse.next();
}

export const config = {
  // Everything except Next's static files and images in /public.
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|gif|svg|webp|ico|txt|xml)$).*)'],
};
