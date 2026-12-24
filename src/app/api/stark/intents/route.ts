import { NextResponse } from 'next/server';
import { revalidateTag } from 'next/cache';
import { businessByKey, type BusinessKey } from '../../../../lib/stark/businesses';
import { getGoogleSnapshot } from '../../../../lib/google';
import { getIntents, labelTerms, ruleIntent } from '../../../../lib/stark/intents';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const TOP = 1500; // the biggest searches by spend get labelled; the long tail costs little

// The searches worth labelling: biggest 90-day (or 30-day) spend first, one entry per search text.
async function topTerms(b: BusinessKey): Promise<string[]> {
  const snap = await getGoogleSnapshot(b);
  if (!snap) return [];
  const tab = (snap.tabs.search_terms_90d || []).length ? snap.tabs.search_terms_90d : snap.tabs.search_terms_30d || [];
  const cost: Record<string, number> = {};
  tab.forEach((r) => { const t = String(r.search_term || '').trim().toLowerCase(); if (t) cost[t] = (cost[t] || 0) + (Number(r.cost) || 0); });
  return Object.keys(cost).sort((a, c) => cost[c] - cost[a]).slice(0, TOP);
}

async function status(b: BusinessKey) {
  const [terms, known] = await Promise.all([topTerms(b), getIntents(b)]);
  const done = terms.filter((t) => known[t] || ruleIntent(t)).length;
  return { total: terms.length, labelled: done, remaining: terms.length - done, terms, known };
}

// GET  /api/stark/intents?b=lm   -> how many of the top searches have an intent label
// POST /api/stark/intents { b }  -> label the next batch (rules + one Claude call), then refresh the LM page
export async function GET(req: Request) {
  const b = businessByKey(new URL(req.url).searchParams.get('b')).key;
  try { const s = await status(b); return NextResponse.json({ total: s.total, labelled: s.labelled, remaining: s.remaining }); }
  catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 500 }); }
}

export async function POST(req: Request) {
  let body: any = {};
  try { body = await req.json(); } catch {}
  const b = businessByKey(body?.b).key;
  try {
    const s = await status(b);
    const r = s.remaining ? await labelTerms(b, s.terms, s.known, 120) : { rules: 0, claude: 0 };
    revalidateTag('google-gap');
    const after = await status(b);
    return NextResponse.json({ ...r, total: after.total, labelled: after.labelled, remaining: after.remaining });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
