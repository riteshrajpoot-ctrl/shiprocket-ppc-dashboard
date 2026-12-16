import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

// POST /api/stark/utm-test { url } -> opens the page like a visitor would (Shiprocket sites only), follows redirects
// one by one, and says whether it loads and whether the UTMs survive to the last page.
const ALLOWED = /^https:\/\/([a-z0-9-]+\.)*shiprocket\.(in|co|com)(\/|$|\?)/i;

export async function POST(req: Request) {
  let body: any;
  try { body = await req.json(); } catch { return NextResponse.json({ error: 'Body is not JSON' }, { status: 400 }); }
  let url = String(body?.url || '').trim().replace(/\{keyword\}/gi, 'stark-test').replace(/\{[^}]*\}/g, 'stark');
  if (!ALLOWED.test(url)) return NextResponse.json({ error: 'Only https:// Shiprocket pages can be tested' }, { status: 400 });
  const want = (url.match(/[?&](utm_[a-z]+)=/gi) || []).map((x) => x.slice(1, -1).toLowerCase());
  const hops: { url: string; status: number }[] = [];
  const t0 = Date.now();
  try {
    for (let i = 0; i < 7; i++) {
      const res = await fetch(url, { redirect: 'manual', headers: { 'User-Agent': 'Mozilla/5.0 (STARK link test)' }, cache: 'no-store' });
      hops.push({ url, status: res.status });
      const loc = res.headers.get('location');
      if (res.status >= 300 && res.status < 400 && loc) {
        const next = new URL(loc, url).toString();
        if (!ALLOWED.test(next)) { hops.push({ url: next, status: 0 }); break; } // left Shiprocket: stop, report it
        url = next; continue;
      }
      break;
    }
  } catch (e) {
    return NextResponse.json({ ok: false, error: (e as Error).message, hops, ms: Date.now() - t0 });
  }
  const last = hops[hops.length - 1];
  const kept = want.filter((k) => new RegExp('[?&]' + k + '=', 'i').test(last.url));
  const lost = want.filter((k) => kept.indexOf(k) < 0);
  const status = last.status;
  return NextResponse.json({
    ok: status >= 200 && status < 400 && !lost.length, status, hops, ms: Date.now() - t0, kept, lost,
    blocked: status === 403 || status === 429,
  });
}
