// Top 3 USPs per competitor: STARK picks each rival's strongest ads (most-viewed, longest-running, most-copied,
// plus new ones), Claude names the 3 selling points they push hardest, and every USP must point to one of those ads.
import { neon } from '@neondatabase/serverless';
import type { RawAd, RawReport } from './analyze';
import { scopeReport } from './scope';
import { BUSINESSES, type BusinessKey } from '../stark/businesses';
import { askClaude, parseJson } from '../stark/claude';
import type { Offer } from '../stark/offers';

export const USP_THEMES = ['Price', 'Offer', 'Speed', 'Vehicle range', 'Business features', 'Reach', 'Trust', 'Ease of use', 'Other'];

export type Evidence = {
  id: string; competitor: string; text: string; source: string; versions: number; since: string;
  rank: number | null; isNew: boolean; adUrl: string | null;
};
export type Usp = { theme: string; summary: string; isNew: boolean; quote: string; proof: string; adUrl: string | null };
export type CompetitorUsps = { name: string; ads: number; messages: number; usps: Usp[]; compare: string };
export type UspResult = {
  business: BusinessKey; trackerRun: string; createdAt: string; basis: string;
  competitors: CompetitorUsps[]; takeaways: string[]; notTracked: string[];
};

const DAY = 86400000;
// Rider / driver hiring that the tracker didn't flag as recruitment.
const HIRING = /\b(drivers?|riders?|partner ?app|delivery partner|delhivery partner|porter partner|join (us|the family|today|now)|earn(ing|ings)?|salary|per month|\/month|joining fee|bike owners?|kamai|kamaye|commission)\b|कमा|कमाई|वेतन|जुड़ें|जुड़िए|வருமான|pagar/i;
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9₹%]+/g, ' ').trim().slice(0, 160);
const textOf = (a: RawAd) => [a.title, a.body].filter(Boolean).join(' | ').replace(/\s+/g, ' ').trim();
const dayLabel = (ms: number) => new Date(ms).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const SOURCE: Record<string, string> = { meta: 'Meta', google: 'Google', youtube: 'YouTube' };

// The strongest customer-facing ads of one competitor, as numbered evidence for Claude.
export function strongestAds(report: RawReport, competitor: string, prefix: string, max = 15): { evidence: Evidence[]; ads: number; messages: number } {
  const genMs = Date.parse(report.generated_at);
  const groups: Record<string, RawAd[]> = {};
  let ads = 0;
  report.ads.forEach((a) => {
    if (a.competitor !== competitor || a.recruitment || (a.status && a.status !== 'Active')) return;
    const t = textOf(a);
    // Skip hiring, error pages, and ads with no message beyond the brand name.
    if (HIRING.test(t) || /that's an error/i.test(t) || !a.body || String(a.body).trim().length < 15) return;
    ads++;
    (groups[norm(t)] = groups[norm(t)] || []).push(a);
  });
  const items = Object.keys(groups).map((k) => {
    const g = groups[k];
    const first = Math.min.apply(null, g.map((a) => Date.parse(a.first_shown || report.generated_at)));
    const ranks = g.map((a) => (a.ranks && typeof a.ranks.meta_most_viewed === 'number' ? a.ranks.meta_most_viewed : null)).filter((r): r is number => r !== null);
    const rank = ranks.length ? Math.min.apply(null, ranks) : null;
    const days = Math.max(0, (genMs - first) / DAY);
    const isNew = days <= (report.period_days || 7);
    const sources: string[] = [];
    g.forEach((a) => { const s = SOURCE[a.source] || a.source; if (sources.indexOf(s) < 0) sources.push(s); });
    // Score: how much they invest in it. Most-viewed rank, number of versions, and staying power.
    const score = (rank !== null ? Math.max(0, 40 - rank * 2) : 0) + Math.min(g.length, 60) + Math.min(days / 30, 24);
    return { g, first, rank, isNew, sources, score, text: textOf(g[0]) };
  });
  // Merge near-identical messages (e.g. the same ad with a different city name) so one push isn't counted 5 times.
  const words = (t: string) => { const o: Record<string, boolean> = {}; norm(t).split(' ').forEach((w) => { if (w.length > 2) o[w] = true; }); return o; };
  const similar = (a: Record<string, boolean>, b: Record<string, boolean>) => {
    const ka = Object.keys(a), kb = Object.keys(b);
    const both = ka.filter((w) => b[w]).length;
    return both / Math.max(1, Math.min(ka.length, kb.length)) >= 0.75;
  };
  items.sort((a, b) => b.score - a.score);
  const merged: typeof items = [];
  const mergedWords: Record<string, boolean>[] = [];
  items.forEach((x) => {
    const wx = words(x.text);
    let hi = -1;
    for (let i = 0; i < merged.length; i++) if (similar(mergedWords[i], wx)) { hi = i; break; }
    const host = hi >= 0 ? merged[hi] : null;
    if (!host) mergedWords.push(wx);
    if (!host) { merged.push(x); return; }
    host.g = host.g.concat(x.g);
    host.first = Math.min(host.first, x.first);
    if (x.rank !== null && (host.rank === null || x.rank < host.rank)) host.rank = x.rank;
    x.sources.forEach((s) => { if (host.sources.indexOf(s) < 0) host.sources.push(s); });
    host.isNew = host.isNew && x.isNew;
    host.score = Math.max(host.score, x.score) + Math.min(x.g.length, 20) / 2;
  });
  items.length = 0;
  merged.forEach((m) => items.push(m));
  const byScore = items.slice().sort((a, b) => b.score - a.score);
  const pick = byScore.slice(0, max - 4);
  items.filter((x) => x.isNew && pick.indexOf(x) < 0).sort((a, b) => b.g.length - a.g.length).slice(0, 4).forEach((x) => pick.push(x));
  return {
    ads, messages: items.length,
    evidence: pick.slice(0, max).map((x, i) => ({
      id: `${prefix}${i + 1}`, competitor, text: x.text.slice(0, 280), source: x.sources.join(' + '), versions: x.g.length,
      since: dayLabel(x.first), rank: x.rank, isNew: x.isNew, adUrl: x.g[0].ad_url || null,
    })),
  };
}

const SYSTEM = `You analyse competitor advertising for Shiprocket's performance-marketing team.
For each competitor, name the 3 selling points (USPs) it pushes hardest, judged from the evidence ads given (each has versions = how many copies they run, since = first seen, rank = Meta most-viewed position, new = started this week).
Rules:
- Each USP must be backed by one evidence id from THAT competitor's list. Quote nothing that isn't in the evidence.
- summary: one plain sentence, under 25 words, specific (keep their numbers, codes and times exactly as written).
- theme: one of ${USP_THEMES.join(', ')}.
- Prefer what they invest in most (many versions, long-running, top-ranked); include a new push only if it is clearly significant.
- compare: one or two sentences comparing their USPs with OUR_OFFERS (our approved claims). If OUR_OFFERS is empty, say which of our offers would be worth adding to compare. Never invent our offers.
- takeaways: 3 short, practical points for our team across all competitors.
Reply with JSON only: {"competitors":[{"name":"...","usps":[{"theme":"...","summary":"...","evidence":"P3"}],"compare":"..."}],"takeaways":["..."]}`;

export async function generateUsps(raw: RawReport, business: BusinessKey, ourOffers: Offer[]): Promise<UspResult> {
  const scoped = scopeReport(raw, business);
  const rivals = scoped.tracked.filter((n) => n !== 'Shiprocket');
  if (!rivals.length) throw new Error('No tracked competitors for this business yet');
  const prefixes = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const pools = rivals.map((name, i) => ({ name, ...strongestAds(scoped.report, name, prefixes[i % prefixes.length]) })).filter((p) => p.evidence.length);
  const byId: Record<string, Evidence> = {};
  pools.forEach((p) => p.evidence.forEach((e) => { byId[e.id] = e; }));

  const input = {
    business: BUSINESSES[business].name,
    our_offers: ourOffers.map((o) => ({ claim: o.claim, conditions: o.conditions })),
    competitors: pools.map((p) => ({
      name: p.name, active_ads: p.ads,
      evidence: p.evidence.map((e) => ({ id: e.id, text: e.text, channel: e.source, versions: e.versions, since: e.since, rank: e.rank, new: e.isNew })),
    })),
  };
  const out = parseJson<{ competitors?: { name: string; usps?: { theme: string; summary: string; evidence: string }[]; compare?: string }[]; takeaways?: string[] }>(
    await askClaude(SYSTEM, JSON.stringify(input), 3000),
  );

  const competitors: CompetitorUsps[] = pools.map((p) => {
    const c = (out.competitors || []).filter((x) => String(x.name).toLowerCase() === p.name.toLowerCase())[0];
    const seen: Record<string, boolean> = {};
    const usps: Usp[] = [];
    ((c && c.usps) || []).forEach((u) => {
      const e = byId[String(u.evidence || '').trim()];
      if (!e || e.competitor !== p.name || seen[e.id] || !u.summary) return; // every USP needs a real ad from this competitor
      seen[e.id] = true;
      const proof = [e.source, e.versions > 1 ? `${e.versions} versions` : '1 version', `since ${e.since}`, e.rank ? `#${e.rank} most-viewed on Meta` : ''].filter(Boolean).join(' · ');
      usps.push({
        theme: USP_THEMES.indexOf(u.theme) >= 0 ? u.theme : 'Other', summary: String(u.summary).slice(0, 220), isNew: e.isNew,
        quote: e.text.length > 160 ? e.text.slice(0, 157) + '…' : e.text, proof, adUrl: e.adUrl,
      });
    });
    return { name: p.name, ads: p.ads, messages: p.messages, usps: usps.slice(0, 3), compare: String((c && c.compare) || '').slice(0, 400) };
  });

  return {
    business, trackerRun: raw.generated_at, createdAt: new Date().toISOString(),
    basis: pools.map((p) => `${p.ads.toLocaleString('en-IN')} ${p.name}`).join(', ') + ` ads; up to 15 strongest messages each`,
    competitors, takeaways: (out.takeaways || []).map((t) => String(t).slice(0, 300)).slice(0, 3),
    notTracked: scoped.notTracked,
  };
}

// ---------- Saved, so the page loads instantly and Claude runs only on Refresh ----------
function db() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is missing in Vercel');
  return neon(process.env.DATABASE_URL);
}
let ready = false;
async function ensure(sql: any) {
  if (ready) return;
  await sql`CREATE TABLE IF NOT EXISTS stark_usps (business text PRIMARY KEY, tracker_run text, created_at timestamptz NOT NULL DEFAULT now(), result jsonb NOT NULL)`;
  ready = true;
}
export async function saveUsps(r: UspResult): Promise<void> {
  const sql = db();
  await ensure(sql);
  await sql`INSERT INTO stark_usps (business, tracker_run, result) VALUES (${r.business}, ${r.trackerRun}, ${JSON.stringify(r)}::jsonb)
    ON CONFLICT (business) DO UPDATE SET tracker_run = EXCLUDED.tracker_run, result = EXCLUDED.result, created_at = now()`;
}
export async function getUsps(business: BusinessKey): Promise<UspResult | null> {
  const sql = db();
  await ensure(sql);
  const rows = (await sql`SELECT result FROM stark_usps WHERE business = ${business}`) as any[];
  return rows.length ? (rows[0].result as UspResult) : null;
}
