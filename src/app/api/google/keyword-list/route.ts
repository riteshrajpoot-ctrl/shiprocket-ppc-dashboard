import { NextResponse } from 'next/server';
import { businessByKey } from '../../../../lib/stark/businesses';
import { getGoogleSnapshot } from '../../../../lib/google';
import { analyzeLm, LM_SIGNUP_ACTION } from '../../../../lib/google/lm';

export const dynamic = 'force-dynamic';

// For the weekly n8n Keyword Planner job (same secret key as the data script): which keywords to look up.
// GET /api/google/keyword-list?b=lm -> { customerId, apiVersion, geo, language, keywords[], seeds[] }
// Seller phrases (Keyword Planner takes at most 20 seeds): ideas come back around how sellers search, not shoppers.
const SEEDS = ['courier for ecommerce', 'shipping for online business', 'cod shipping', 'courier aggregator', 'd2c shipping',
  'shopify shipping', 'amazon easy ship', 'shipping rate calculator', 'courier charges per kg', 'bulk courier service',
  'shipping solution for sellers', 'courier partner for small business', 'cheapest courier for business', 'b2b courier service',
  'reverse pickup courier', 'ndr management', 'ecommerce logistics', 'same day delivery for business', 'shipping company', 'courier service']

export async function GET(req: Request) {
  const key = process.env.STARK_INGEST_KEY;
  if (!key || key.length < 16 || req.headers.get('x-stark-key') !== key) return NextResponse.json({ error: 'Wrong or missing key' }, { status: 401 });
  const b = businessByKey(new URL(req.url).searchParams.get('b')).key;
  const snap = await getGoogleSnapshot(b);
  if (!snap) return NextResponse.json({ error: 'No Google data yet' }, { status: 404 });
  const words: Record<string, number> = {};
  const add = (t: string, w: number) => { const k = String(t || '').trim().toLowerCase().replace(/[\[\]"+]/g, ''); if (k && k.length <= 80 && k.split(' ').length <= 10 && /^[a-z0-9 '&.-]+$/.test(k)) words[k] = Math.max(words[k] || 0, w); };
  // Our own keywords, biggest spend first.
  (snap.tabs.keywords_30d || []).forEach((r: any) => add(r.keyword, Number(r.cost) || 0));
  // Gap searches and competitor names from the latest analysis.
  try {
    const a = analyzeLm(snap.tabs, snap.signupAction || LM_SIGNUP_ACTION);
    a.terms.potential.forEach((t) => add(t.term, t.cost + 1));
    a.competitors.searches.forEach((c) => { add(c.name, c.cost + 1); add(c.name + ' courier', 1); });
  } catch {}
  const keywords = Object.keys(words).sort((x, y) => words[y] - words[x]).slice(0, 1500);
  return NextResponse.json({
    customerId: '9467287563', apiVersion: 'v26', geo: 'geoTargetConstants/2356', language: 'languageConstants/1000',
    keywords, seeds: SEEDS.slice(0, 20), count: keywords.length,
  });
}
