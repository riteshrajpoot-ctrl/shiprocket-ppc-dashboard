import { NextResponse } from 'next/server';
import { businessByKey } from '../../../../lib/stark/businesses';
import { markAlerts } from '../../../../lib/stark/alerts';
import type { LmAlert } from '../../../../lib/google/lm-alerts';

export const dynamic = 'force-dynamic';

function authorised(req: Request) {
  const expected = process.env.STARK_INGEST_KEY;
  return !!expected && expected.length >= 16 && req.headers.get('x-stark-key') === expected;
}

// POST /api/google/health?b=lm  (header x-stark-key, from the data script every hour)
// { checks: [{ key, severity, title, detail }], evaluated: true|false, ok: "what healthy looks like now" }
// → { new, still, resolved } so the script emails new issues, daily reminders and "fixed" notes.
export async function POST(req: Request) {
  if (!authorised(req)) return NextResponse.json({ error: 'Wrong or missing key' }, { status: 401 });
  const b = businessByKey(new URL(req.url).searchParams.get('b')).key;
  let body: any;
  try { body = await req.json(); } catch { return NextResponse.json({ error: 'Body is not JSON' }, { status: 400 }); }
  const checks: LmAlert[] = (Array.isArray(body?.checks) ? body.checks : []).slice(0, 20).map((c: any) => ({
    key: 'live-' + String(c.key || 'check').replace(/[^a-z0-9|_-]/gi, '').slice(0, 60),
    severity: c.severity === 'warn' ? 'warn' : 'bad', section: 'tracking', big: true,
    title: String(c.title || '').slice(0, 200), detail: String(c.detail || '').slice(0, 800),
  }));
  try {
    const r = await markAlerts(b, checks, 'live', body?.evaluated !== false, String(body?.ok || '').slice(0, 500));
    return NextResponse.json({ ok: true, alerts: r });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
