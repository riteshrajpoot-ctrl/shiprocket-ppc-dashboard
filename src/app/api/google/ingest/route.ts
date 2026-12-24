import { NextResponse } from 'next/server';
import { revalidateTag } from 'next/cache';
import { neon } from '@neondatabase/serverless';
import { gunzipSync } from 'zlib';
import { toObjects } from '../../../../lib/google';
import { saveLmHistory } from '../../../../lib/stark/lm-history';
import { listNegatives } from '../../../../lib/stark/negatives';
import { businessByKey } from '../../../../lib/stark/businesses';
import { analyzeLm, LM_SIGNUP_ACTION } from '../../../../lib/google/lm';
import { analyzeLanding } from '../../../../lib/google/lm-landing';
import { lmAlerts } from '../../../../lib/google/lm-alerts';
import { markAlerts } from '../../../../lib/stark/alerts';
import { listUtmLinks } from '../../../../lib/stark/utm-links';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// Snapshots kept per business. LM sends far more rows (search terms, keywords, ads), so it keeps fewer.
const KEEP: Record<string, number> = { quick: 30, lm: 10, checkout: 10 };

function authorised(req: Request, url: URL) {
  const expected = process.env.STARK_INGEST_KEY;
  const given = req.headers.get('x-stark-key') || url.searchParams.get('key');
  return !!expected && expected.length >= 16 && given === expected;
}

async function ensureTable(sql: any) {
  await sql`CREATE TABLE IF NOT EXISTS stark_google_snapshots (
    id bigserial PRIMARY KEY,
    business text NOT NULL,
    received_at timestamptz NOT NULL DEFAULT now(),
    generated_at text,
    payload jsonb NOT NULL
  )`;
}

// POST /api/google/ingest?b=quick   (from the Google Ads script, with header x-stark-key)
export async function POST(req: Request) {
  const url = new URL(req.url);
  if (!authorised(req, url)) return NextResponse.json({ error: 'Wrong or missing key' }, { status: 401 });
  if (!process.env.DATABASE_URL) return NextResponse.json({ error: 'DATABASE_URL is missing in Vercel' }, { status: 500 });
  const b = businessByKey(url.searchParams.get('b')).key;

  // The LM script sends gzipped JSON (Content-Type application/gzip); Quick sends plain JSON.
  let body: any;
  try {
    const type = req.headers.get('content-type') || '';
    if (type.indexOf('gzip') >= 0) {
      const raw = Buffer.from(await req.arrayBuffer());
      body = JSON.parse(gunzipSync(raw).toString('utf8'));
    } else {
      body = await req.json();
    }
  } catch { return NextResponse.json({ error: 'Body is not JSON (or not valid gzip)' }, { status: 400 }); }
  if (!body || typeof body.tabs !== 'object') return NextResponse.json({ error: 'Missing tabs' }, { status: 400 });

  const sql = neon(process.env.DATABASE_URL);
  await ensureTable(sql);
  await sql`INSERT INTO stark_google_snapshots (business, generated_at, payload) VALUES (${b}, ${String(body.generated_at || '')}, ${JSON.stringify(body)}::jsonb)`;
  await sql`DELETE FROM stark_google_snapshots WHERE business = ${b} AND id NOT IN (
    SELECT id FROM stark_google_snapshots WHERE business = ${b} ORDER BY id DESC LIMIT ${KEEP[b] || 10})`;
  // LM: keep daily history and weekly negative checks beyond the script's 35-day window (savings report).
  let history: any = null, alerts: any = null;
  // LM and Checkout share the search view: daily history, negative checks and alerts.
  if (b === 'lm' || b === 'checkout') {
    const tabs: Record<string, any[]> = {};
    Object.keys(body.tabs).forEach((k) => { tabs[k] = Array.isArray(body.tabs[k]) ? toObjects(body.tabs[k]) : []; });
    try {
      history = await saveLmHistory(b, tabs, await listNegatives(b, 2000), body.signup_action ? String(body.signup_action) : undefined);
    } catch (e) { history = { error: (e as Error).message }; }
    // Alerts (broken pages, lost UTMs, missing sign-up event): new ones go back to the script, which emails them.
    try {
      const action = body.signup_action ? String(body.signup_action) : LM_SIGNUP_ACTION;
      const a = analyzeLm(tabs, action);
      let links: { campaign: string; createdAt: string }[] = [];
      try { links = await listUtmLinks(b); } catch {}
      const list = lmAlerts(tabs, a, analyzeLanding(tabs, a), action, links);
      // Only funnel-wide issues are emailed (and tracked for "fixed" emails); the rest show on STARK's Tracking page.
      alerts = await markAlerts(b, list.filter((x) => x.big), 'daily');
    } catch (e) { alerts = { error: (e as Error).message, new: [] }; }
  }
  revalidateTag('google-gap');

  const rows: Record<string, number> = {};
  Object.keys(body.tabs).forEach((t) => { rows[t] = Array.isArray(body.tabs[t]) ? Math.max(0, body.tabs[t].length - 1) : 0; });
  return NextResponse.json({ ok: true, business: b, alerts, history, rows });
}

// GET /api/google/ingest?b=quick&key=YOUR_KEY  -> check what STARK last received (counts only, no data)
export async function GET(req: Request) {
  const url = new URL(req.url);
  if (!authorised(req, url)) return NextResponse.json({ error: 'Wrong or missing key' }, { status: 401 });
  if (!process.env.DATABASE_URL) return NextResponse.json({ error: 'DATABASE_URL is missing in Vercel' }, { status: 500 });
  const b = businessByKey(url.searchParams.get('b')).key;
  const sql = neon(process.env.DATABASE_URL);
  await ensureTable(sql);
  const last = (await sql`SELECT received_at, generated_at, payload FROM stark_google_snapshots WHERE business = ${b} ORDER BY id DESC LIMIT 1`) as any[];
  if (!last.length) return NextResponse.json({ business: b, received: false, note: 'Nothing received yet. Run the Google Ads script once.' });
  const p = last[0].payload || {};
  const rows: Record<string, number> = {};
  Object.keys(p.tabs || {}).forEach((t) => { rows[t] = Array.isArray(p.tabs[t]) ? Math.max(0, p.tabs[t].length - 1) : 0; });
  return NextResponse.json({ business: b, received: true, receivedAt: last[0].received_at, generatedAt: last[0].generated_at, account: p.account, rows, scriptLog: p.log });
}
