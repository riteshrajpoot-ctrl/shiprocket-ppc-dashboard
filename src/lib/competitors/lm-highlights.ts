// Competitor highlights for an Opportunities page: the 3 rivals launching the most new ads right now, their newest
// ads (message, offer, channel, since), their top USPs (saved by the USP panel), and Claude's ideas for us, built from
// those ads plus our own Google data (auctions, competitor searches, Keyword Planner, approved offers).
import { neon } from '@neondatabase/serverless';
import type { CachedIntelligence } from './index';
import type { UspResult } from './usp';
import type { BusinessKey } from '../stark/businesses';
import { askClaude, parseJson } from '../stark/claude';

export type HighlightAd = { id: string; title: string; text: string; firstSeen: string; sources: string[]; offers: string[]; versions: number; isNew: boolean; adUrl: string | null; cta: string | null };
export type Highlight = { name: string; newAds: number; activeAds: number; ads: HighlightAd[]; newOffers: string[]; channels: { meta: number; google: number; youtube: number }; googleReadable: number };

export function recentHighlights(intel: CachedIntelligence, max = 3): Highlight[] {
  const stats = intel.competitors.filter((c) => !c.isSelf && c.creatives > 0)
    .sort((a, b) => (b.newCreatives - a.newCreatives) || (b.total - a.total)).slice(0, max);
  let k = 0;
  return stats.map((st) => {
    const order = (a: any, b: any) => (Number(b.isNew) - Number(a.isNew)) || (Date.parse(b.firstSeen) - Date.parse(a.firstSeen)) || (b.versions - a.versions);
    const all = intel.creatives.filter((c) => c.competitor === st.name && c.type === 'Customer' && c.text && c.text.length >= 15).sort(order);
    const isG = (c: any) => c.sources.some((x: string) => /google|youtube/i.test(x));
    // One Google/YouTube ad (Ads Transparency Center) when there is one, so Meta doesn't crowd Google out.
    const g = all.filter(isG)[0], m = all.filter((c) => !isG(c))[0];
    const mine = [g, m].filter(Boolean).concat(all.filter((c) => c !== g && c !== m)).slice(0, 2).sort(order);
    const newOffers = intel.offers.filter((o) => o.competitor === st.name && o.kind === 'Customer offer' && o.isNew).map((o) => o.label).slice(0, 3);
    return {
      name: st.name, newAds: st.newCreatives, activeAds: st.total, newOffers,
      channels: { meta: st.meta, google: st.google, youtube: st.youtube }, googleReadable: all.filter(isG).length,
      ads: mine.map((c) => ({ id: 'H' + (++k), title: c.title, text: c.text.slice(0, 300), firstSeen: c.firstSeen, sources: c.sources, offers: c.offers, versions: c.versions, isNew: c.isNew, adUrl: c.adUrl, cta: c.cta })),
    };
  });
}

// ---------- ideas (Claude) ----------
export const IDEA_TYPES = ['Ad copy', 'Keywords', 'Offer', 'Landing page', 'Budget & bids'];
export type CompIdea = { type: string; title: string; why: string; action: string; evidence: string[]; headlines: string[] };
export type CompIdeasResult = { business: BusinessKey; createdAt: string; trackerRun: string; ideas: CompIdea[] };
export type OurContext = {
  offers: { claim: string; conditions: string }[];
  auctions: { domain: string; impressionShare: string; overlap: string; aboveUs: string; weOutrank: string }[];
  competitorSearches: { name: string; cost: number; signups: number; cps: number | null; starkSays?: string[] }[];
  competitorKeywords: { keyword: string; avgMonthly: number; growth: number | null; bidRange: string }[];
  ftr: { costPerFtr: number | null; ftrRate: number | null };
};

const SYSTEM = `You advise Shiprocket's performance-marketing team (Shiprocket LM: shipping/courier platform for online sellers; goal = sellers who sign up AND make a first recharge).
You get: the 3 competitors launching the most new ads right now with their newest ads (ids H1…), their top USPs (ids U1…), and our own Google Ads context (approved offers, auction overlap, what we spend on their brand searches, search volumes and bid ranges for their names).
Give 3 to 5 practical ideas for us, each a response to something specific a competitor is doing.
Rules:
- type: one of ${IDEA_TYPES.join(', ')}.
- title: under 12 words. why: one or two sentences citing the competitor and what they launched. action: one concrete step our team can take in Google Ads this week.
- evidence: the ids (H… or U…) the idea is based on; at least one. Never mention anything not in the input.
- headlines: only for "Ad copy" ideas, 2 to 4 Google Ads headlines, max 30 characters each. Use ONLY claims and numbers from OUR approved offers; if there are none, write headlines without numbers or prices. Never use a competitor's name in a headline.
- Do not suggest copying a competitor's offer unless it is in our approved offers; you may suggest the team review it.
- Never suggest bidding on, scaling or adding keywords for tracking, login, customer care, contact numbers, franchise, jobs, app downloads or "near me": those searchers are a rival's existing customers or job seekers, and we block them in our own campaigns.
- Judge our competitor searches on first recharges (cost per FTR), never on sign-ups alone. Suggest more budget or higher bids only where the input shows FTR at a fair cost; otherwise suggest fixing the ad or page, or a lower bid.
- A "Keywords" or "Budget & bids" idea must rest on our own data in the input (competitor searches, auctions, search volumes), not only on a competitor ad; brand-building or event ads are not a reason to change bids.
Reply with JSON only: {"ideas":[{"type":"...","title":"...","why":"...","action":"...","evidence":["H1"],"headlines":["..."]}]}`;

// Searches nobody should bid on or scale (a rival's existing customers, job seekers). Ideas mentioning them are dropped,
// also from ideas saved before this rule existed.
export const NO_BID = /(track|tracking|login|log in|sign in|customer care|care number|contact|helpline|phone number|toll free|franchise|\bjobs?\b|vacanc|career|salary|apk|app download|near ?me)/i;
const okIdea = (x: { title: string; action: string; why: string; type: string }) => !(x.type === 'Keywords' || x.type === 'Budget & bids') || !NO_BID.test(`${x.title} ${x.action}`);

export async function generateCompIdeas(business: BusinessKey, highlights: Highlight[], usps: UspResult | null, ctx: OurContext, trackerRun: string): Promise<CompIdeasResult> {
  if (!highlights.length) throw new Error('No competitor ads in the tracker for this business yet');
  const names = highlights.map((h) => h.name.toLowerCase());
  let u = 0;
  const uspList: { id: string; competitor: string; theme: string; summary: string; isNew: boolean }[] = [];
  (usps ? usps.competitors : []).filter((c) => names.indexOf(c.name.toLowerCase()) >= 0)
    .forEach((c) => c.usps.forEach((x) => uspList.push({ id: 'U' + (++u), competitor: c.name, theme: x.theme, summary: x.summary, isNew: x.isNew })));
  const input = {
    competitors: highlights.map((h) => ({
      name: h.name, new_ads_this_week: h.newAds, active_ads: h.activeAds, new_offers: h.newOffers,
      newest_ads: h.ads.map((a) => ({ id: a.id, text: a.text, channel: a.sources.join(' + '), since: a.firstSeen.slice(0, 10), offers: a.offers, versions: a.versions, new: a.isNew })),
      top_usps: uspList.filter((x) => x.competitor === h.name).map((x) => ({ id: x.id, theme: x.theme, summary: x.summary, new: x.isNew })),
    })),
    our_context: ctx,
  };
  const ids: Record<string, boolean> = {};
  highlights.forEach((h) => h.ads.forEach((a) => { ids[a.id] = true; }));
  uspList.forEach((x) => { ids[x.id] = true; });
  // Numbers allowed in headlines = numbers in our approved offers.
  const okNums: Record<string, boolean> = {};
  ctx.offers.forEach((o) => (`${o.claim} ${o.conditions}`.match(/\d+(?:[.,]\d+)?/g) || []).forEach((m) => { okNums[m.replace(',', '')] = true; }));
  const rivalRe = new RegExp(highlights.map((h) => h.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'i');

  const out = parseJson<{ ideas?: any[] }>(await askClaude(SYSTEM, JSON.stringify(input), 2500));
  const ideas: CompIdea[] = (out.ideas || []).map((x) => {
    const evidence = (Array.isArray(x.evidence) ? x.evidence : []).map((e: any) => String(e).trim()).filter((e: string) => ids[e]);
    const headlines = (Array.isArray(x.headlines) ? x.headlines : []).map((h: any) => String(h).trim())
      .filter((h: string) => h && h.length <= 30 && !rivalRe.test(h) && (h.match(/\d+(?:[.,]\d+)?/g) || []).every((m: string) => okNums[m.replace(',', '')]))
      .slice(0, 4);
    return {
      type: IDEA_TYPES.indexOf(String(x.type)) >= 0 ? String(x.type) : 'Ad copy', title: String(x.title || '').slice(0, 120),
      why: String(x.why || '').slice(0, 400), action: String(x.action || '').slice(0, 300), evidence, headlines: String(x.type) === 'Ad copy' ? headlines : [],
    };
  }).filter((x) => x.title && x.evidence.length && okIdea(x)).slice(0, 5); // every idea must point to a real competitor ad or USP
  return { business, createdAt: new Date().toISOString(), trackerRun, ideas };
}

let ready = false;
function db() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is missing in Vercel');
  return neon(process.env.DATABASE_URL);
}
async function ensure(sql: any) {
  if (ready) return;
  await sql`CREATE TABLE IF NOT EXISTS stark_comp_ideas (business text PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT now(), result jsonb NOT NULL)`;
  ready = true;
}
export async function saveCompIdeas(r: CompIdeasResult): Promise<void> {
  const sql = db();
  await ensure(sql);
  await sql`INSERT INTO stark_comp_ideas (business, result) VALUES (${r.business}, ${JSON.stringify(r)}::jsonb)
    ON CONFLICT (business) DO UPDATE SET result = EXCLUDED.result, created_at = now()`;
}
export async function getCompIdeas(business: BusinessKey): Promise<CompIdeasResult | null> {
  const sql = db();
  await ensure(sql);
  const rows = (await sql`SELECT result FROM stark_comp_ideas WHERE business = ${business}`) as any[];
  if (!rows.length) return null;
  const r = rows[0].result as CompIdeasResult;
  return { ...r, ideas: (r.ideas || []).filter(okIdea) };
}
