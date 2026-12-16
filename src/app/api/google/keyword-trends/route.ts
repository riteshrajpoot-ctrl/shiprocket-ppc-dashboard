import { NextResponse } from 'next/server';
import { revalidateTag } from 'next/cache';
import { businessByKey } from '../../../../lib/stark/businesses';
import { saveKeywordTrends } from '../../../../lib/stark/keyword-trends';

export const dynamic = 'force-dynamic';

// For the weekly n8n Keyword Planner job: POST { historical: results[], ideas: results[] } exactly as the Google Ads
// API returns them (generateKeywordHistoricalMetrics and generateKeywordIdeas). Replaces the previous week's data.
export async function POST(req: Request) {
  const key = process.env.STARK_INGEST_KEY;
  if (!key || key.length < 16 || req.headers.get('x-stark-key') !== key) return NextResponse.json({ error: 'Wrong or missing key' }, { status: 401 });
  const b = businessByKey(new URL(req.url).searchParams.get('b')).key;
  let body: any;
  try { body = await req.json(); } catch { return NextResponse.json({ error: 'Body is not JSON' }, { status: 400 }); }
  try {
    const r = await saveKeywordTrends(b, Array.isArray(body?.historical) ? body.historical : [], Array.isArray(body?.ideas) ? body.ideas : []);
    revalidateTag('google-gap');
    return NextResponse.json({ ok: true, ...r });
  } catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 500 }); }
}
