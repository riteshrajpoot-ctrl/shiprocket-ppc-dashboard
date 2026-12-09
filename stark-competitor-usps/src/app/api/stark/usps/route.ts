import { NextResponse } from 'next/server';
import { businessByKey } from '../../../../lib/stark/businesses';
import { fetchReport } from '../../../../lib/competitors';
import { generateUsps, getUsps, saveUsps } from '../../../../lib/competitors/usp';
import { listOffers, type Offer } from '../../../../lib/stark/offers';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const istToday = () => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

// GET  /api/stark/usps?b=quick  -> the saved Top 3 USPs
// POST /api/stark/usps { b }    -> re-read the tracker, ask Claude, save (about 20–40 seconds)
export async function GET(req: Request) {
  const b = businessByKey(new URL(req.url).searchParams.get('b')).key;
  try { return NextResponse.json(await getUsps(b)); } catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 500 }); }
}

export async function POST(req: Request) {
  let body: any = {};
  try { body = await req.json(); } catch {}
  const b = businessByKey(body?.b).key;
  try {
    let offers: Offer[] = [];
    try {
      const today = istToday();
      offers = (await listOffers(b)).filter((o) => o.active && (!o.validFrom || o.validFrom <= today) && (!o.validUntil || o.validUntil >= today));
    } catch { /* no offers list yet: "How we compare" says what to add */ }
    const result = await generateUsps(await fetchReport(), b, offers);
    await saveUsps(result);
    return NextResponse.json(result);
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
