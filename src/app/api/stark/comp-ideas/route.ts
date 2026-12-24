import { NextResponse } from 'next/server';
import { businessByKey } from '../../../../lib/stark/businesses';
import { getIntelligence } from '../../../../lib/competitors';
import { getUsps } from '../../../../lib/competitors/usp';
import { NO_BID, generateCompIdeas, getCompIdeas, recentHighlights, saveCompIdeas, type OurContext } from '../../../../lib/competitors/lm-highlights';
import { listOffers } from '../../../../lib/stark/offers';
import { getGoogleSnapshot } from '../../../../lib/google';
import { analyzeLm, LM_SIGNUP_ACTION } from '../../../../lib/google/lm';
import { analyzeOpps } from '../../../../lib/google/lm-opps';
import { competitorSearches } from '../../../../lib/google/lm-comp';
import { BUSINESSES } from '../../../../lib/stark/businesses';
import { getKeywordTrends } from '../../../../lib/stark/keyword-trends';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const istToday = () => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
const str = (v: any) => (v === null || v === undefined ? '' : String(v));

// GET  /api/stark/comp-ideas?b=lm   -> saved ideas
// POST /api/stark/comp-ideas { b }  -> read the competitor tracker + our Google data, ask Claude, save (about 20–30 s)
export async function GET(req: Request) {
  const b = businessByKey(new URL(req.url).searchParams.get('b')).key;
  try { return NextResponse.json(await getCompIdeas(b)); } catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 500 }); }
}

export async function POST(req: Request) {
  let body: any = {};
  try { body = await req.json(); } catch {}
  const b = businessByKey(body?.b).key;
  try {
    const intel = await getIntelligence(b);
    const highlights = recentHighlights(intel);
    let usps = null;
    try { usps = await getUsps(b); } catch {}
    const ctx: OurContext = { offers: [], auctions: [], competitorSearches: [], competitorKeywords: [], ftr: { costPerFtr: null, ftrRate: null } };
    try {
      const today = istToday();
      ctx.offers = (await listOffers(b)).filter((o) => o.active && (!o.validFrom || o.validFrom <= today) && (!o.validUntil || o.validUntil >= today))
        .map((o) => ({ claim: o.claim, conditions: o.conditions || '' }));
    } catch {}
    const snap = await getGoogleSnapshot(b);
    if (snap) {
      const a = analyzeLm(snap.tabs, snap.signupAction || LM_SIGNUP_ACTION);
      ctx.auctions = a.competitors.auctions.slice(0, 10).map((r: any) => ({ domain: str(r.display_url_domain), impressionShare: str(r.impression_share), overlap: str(r.overlap_rate), aboveUs: str(r.position_above_rate), weOutrank: str(r.outranking_share) }));
      // What STARK already says about each rival's searches (judged on FTR), so ideas don't contradict it.
      const says: Record<string, string[]> = {};
      try {
        competitorSearches(snap.tabs, a, BUSINESSES.lm.competitors, a.range.termDays).rows.forEach((r) => {
          const l = says[r.rival.toLowerCase()] || (says[r.rival.toLowerCase()] = []);
          if (l.length < 4) l.push(`${r.term}: ${r.action} (₹${Math.round(r.cost)} in ${a.range.termDays} days, ${Math.round(r.signups)} sign-ups)`);
        });
      } catch {}
      ctx.competitorSearches = a.competitors.searches.slice(0, 8).map((c) => ({ name: c.name, cost: Math.round(c.cost), signups: Math.round(c.signups), cps: c.cps === null ? null : Math.round(c.cps), starkSays: says[c.name.toLowerCase()] || [] }));
      ctx.ftr = { costPerFtr: a.totals.costPerFtr === null ? null : Math.round(a.totals.costPerFtr), ftrRate: a.totals.ftrRate };
      try {
        const o = analyzeOpps(snap.tabs, a, await getKeywordTrends(b));
        ctx.competitorKeywords = o.market.competitors.filter((k) => !NO_BID.test(k.keyword)).slice(0, 10).map((k) => ({ keyword: k.keyword, avgMonthly: k.avg, growth: k.growth === null ? null : Math.round(k.growth * 100) / 100, bidRange: k.lowBid || k.highBid ? `₹${k.lowBid || '?'}–₹${k.highBid || '?'}` : '' }));
      } catch {}
    }
    const result = await generateCompIdeas(b, highlights, usps, ctx, intel.generatedAt);
    await saveCompIdeas(result);
    return NextResponse.json(result);
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
