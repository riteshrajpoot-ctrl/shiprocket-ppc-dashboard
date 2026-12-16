// Opportunities (design v2): market demand by theme, what changed in who pays, top 15 locations, and the 3 best moves.
// Built from the data script tabs, Keyword Planner and the missing-keywords analysis (lm-gaps.ts).
import type { LmAnalysis } from './lm';
import type { KwTrend } from '../stark/keyword-trends';
import type { LmGaps } from './lm-gaps';

type Tabs = Record<string, any[]>;
const s = (v: any) => (v === null || v === undefined ? '' : String(v));
const n = (v: any) => { const x = Number(v); return isFinite(x) ? x : 0; };
const low = (v: any) => s(v).trim().toLowerCase();
const inr = (v: number) => '₹' + Math.round(v).toLocaleString('en-IN');
const r0 = (v: number) => Math.round(v).toLocaleString('en-IN');
const pct = (v: number) => `${v >= 0 ? '+' : '−'}${Math.abs(Math.round(v * 100))}%`;

// ---------- 2 · market demand by theme ----------
export type DemandTheme = { theme: string; searches: number; months: number[]; m3: number | null; yoy: number | null; share: number | null; shareBefore: number | null; flag: 'up-share-down' | 'up' | 'down' | 'steady' };
const JUNK = /(track|\bjob|salary|login|customer care|number|status|vacanc|franchise|career|apk|download|near ?me|nearest)/;
const RIVAL = /(dtdc|blue ?dart|delhivery|e ?kart|india ?post|indiapost|\bdhl\b|fedex|xpress ?bees|ecom ?ex|porter|shadowfax|trackon|professional|speed ?post|safexpress|\bgati\b|wefast|we fast|borzo|dunzo|rapido|ship ?rocket|shprkt|nimbus|shipway|aramex|\ba ?1\b)/;
export function demandTheme(term: string): string | null {
  const x = low(term);
  if (JUNK.test(x) || RIVAL.test(x)) return null;
  if (/(cargo|freight|international|abroad|overseas|export|truck|\bftl\b|\bptl\b)/.test(x)) return null;   // other accounts
  if (/\b(cod|cash on delivery)\b/.test(x)) return 'COD shipping';
  if (/(amazon|flipkart|meesho|shopify|seller|ecommerce|e commerce|\becom\b|d2c|online (store|business))/.test(x)) return 'Ecommerce / D2C shipping';
  if (/(\bb2b\b|bulk|business|wholesale)/.test(x)) return 'B2B & bulk';
  if (/(same day|next day|one day|1 day|24 hour|overnight|express|urgent|fast)/.test(x)) return 'Same / next day';
  if (/(charges?|rates?|price|prices|cost|cheap|cheapest|calculator|per kg|tariff)/.test(x)) return 'Courier rates';
  if (/(courier|parcel|shipping|delivery|logistic)/.test(x)) return 'Courier & parcel (general)';
  return null;
}

export function marketDemand(tabs: Tabs, a: LmAnalysis, market: { list: KwTrend[] }): DemandTheme[] {
  if (!market.list.length) return [];
  // One entry per Keyword Planner cluster (same volume and bids = one keyword to Google), months aligned by key.
  const seen = new Set<string>(); const acc: Record<string, Record<string, number>> = {};
  market.list.forEach((k) => {
    const th = demandTheme(k.keyword); if (!th || !k.months.length) return;
    const ck = `${k.avg}|${k.lowBid}|${k.highBid}|${th}`; if (seen.has(ck)) return; seen.add(ck);
    const m = acc[th] || (acc[th] = {}); k.months.forEach(([mo, v]) => { m[mo] = (m[mo] || 0) + v; });
  });
  // Our impressions per theme from our own search terms: last 4 weeks and the 8 before (per 4 weeks).
  const wk = Array.isArray(tabs.search_terms_weekly) ? tabs.search_terms_weekly : [];
  const weeks = Array.from(new Set(wk.map((r) => s(r.week).slice(0, 10)))).filter(Boolean).sort().slice(-12);
  const recent = new Set(weeks.slice(-4)), base = new Set(weeks.slice(0, -4));
  const imp: Record<string, { r: number; b: number }> = {};
  wk.forEach((r) => { const w = s(r.week).slice(0, 10); const th = demandTheme(s(r.term)); if (!th) return; const x = imp[th] || (imp[th] = { r: 0, b: 0 }); if (recent.has(w)) x.r += n(r.impressions); else if (base.has(w)) x.b += n(r.impressions); });
  const baseWeeks = Math.max(1, weeks.length - 4);
  return Object.keys(acc).map((th) => {
    const keys = Object.keys(acc[th]).sort(); const v = keys.map((k) => acc[th][k]);
    const last = v[v.length - 1] || 0;
    const l3 = v.slice(-3).reduce((z, x) => z + x, 0), p3 = v.slice(-6, -3).reduce((z, x) => z + x, 0), y3 = v.length >= 15 ? v.slice(-15, -12).reduce((z, x) => z + x, 0) : 0;
    const m3 = p3 ? l3 / p3 - 1 : null, yoy = y3 ? l3 / y3 - 1 : null;
    const i = imp[th];
    const share = i && last && weeks.length >= 6 ? Math.min(1, (i.r * 30 / 28) / last) : null;
    const before = v.length >= 4 ? (v[v.length - 2] + v[v.length - 3]) / 2 : 0;
    const shareBefore = i && before && weeks.length >= 6 ? Math.min(1, (i.b / baseWeeks * 4 * 30 / 28) / before) : null;
    const up = (yoy !== null ? yoy : m3 || 0) >= 0.1, down = (yoy !== null ? yoy : m3 || 0) <= -0.1;
    const flag: DemandTheme['flag'] = up && share !== null && shareBefore !== null && share < shareBefore * 0.85 ? 'up-share-down' : up ? 'up' : down ? 'down' : 'steady';
    return { theme: th, searches: last, months: v.slice(-12), m3, yoy, share, shareBefore, flag };
  }).filter((x) => x.searches >= 1000).sort((p, q) => q.searches - p.searches).slice(0, 6);
}

// ---------- 5 · what changed in who pays ----------
export type PayChange = { key: string; title: string; rows: { label: string; su: number; ftr: number; rate: number }[]; so: string; src: string; score: number };
const LABEL: Record<string, string> = { WEB: 'Desktop web', MWEB: 'Mobile web' };
const chLabel = (v: string) => v.replace(/^Google_/, '').replace(/^New\((.+)\)$/, '$1 (new)').replace(/^Remarketing\((.+)\)$/, '$1 remarketing').replace('NB', 'Non-brand');
export function payChanges(tabs: Tabs): { list: PayChange[]; has: boolean } {
  const rows = Array.isArray(tabs.ftr_segments_change) ? tabs.ftr_segments_change : [];
  if (!rows.length) return { list: [], has: false };
  const out: PayChange[] = [];
  rows.forEach((r) => {
    const dim = s(r.dimension), val = s(r.value);
    const suN = n(r.signups_now), fN = n(r.ftr_now), suB = n(r.signups_before), fB = n(r.ftr_before);
    if (dim === 'state' || !val || fB < 20 || suB < 200 || suN < 200) return;
    if (dim === 'platform' && !LABEL[val]) return;
    if (dim === 'channel' && !/^google/i.test(val)) return;
    const rateN = fN / suN, rateB = fB / suB, rc = rateN / rateB - 1;
    if (Math.abs(rc) < 0.15) return;
    const name = dim === 'platform' ? LABEL[val] : chLabel(val);
    const suC = suN / suB - 1, fC = fN / fB - 1;
    let title: string, so: string;
    if (suC > 0.15 && fC < suC / 2) { title = `${name}: sign-ups ${pct(suC)}, payers ${pct(fC)}`; so = `About ${r0(suN - suB)} extra sign-ups brought ${fN - fB > 0 ? 'only ' + r0(fN - fB) : 'no'} extra payers. Find where they come from (new keyword, form change, junk) before reading a lower cost per sign-up as good news.`; }
    else if (rc > 0) { title = `${name} is paying better`; so = `Payers ${pct(fC)} on ${pct(suC)} sign-ups. Good time to test more budget here, judged on cost per FTR.`; }
    else { title = `${name}: fewer sign-ups pay`; so = `Pay rate fell from ${(rateB * 100).toFixed(1)}% to ${(rateN * 100).toFixed(1)}%. Check its landing page, offer and tracking before adding budget.`; }
    out.push({ key: `change|${dim}|${val}`, title, so, src: `${dim === 'platform' ? 'Sign-up platform' : 'Team channel label'} · last 28 days vs its own previous 84 days (per 28 days)`,
      rows: [{ label: 'Usual 28 days', su: suB, ftr: fB, rate: rateB }, { label: 'Last 28 days', su: suN, ftr: fN, rate: rateN }], score: Math.abs(rc) * Math.sqrt(fB) });
  });
  return { list: out.sort((p, q) => q.score - p.score), has: true };
}

// ---------- 6 · top 15 locations ----------
export type LocRow = { state: string; ftr: number; ftrBefore: number | null; avgFirst: number | null; spend: number | null; signups: number | null; costPerFtr: number | null; move: 'raise' | 'lower' | 'keep' };
const STATE_FIX: Record<string, string> = { 'nct of delhi': 'delhi', 'new delhi': 'delhi', 'jammu & kashmir': 'jammu and kashmir', 'orissa': 'odisha', 'pondicherry': 'puducherry', 'telengana': 'telangana' };
const stateKey = (v: string) => { const k = low(v).replace(/\s+/g, ' '); return STATE_FIX[k] || k; };
export function locations(tabs: Tabs): { rows: LocRow[]; avgCpf: number | null; appFree: boolean } {
  const t = (k: string) => (Array.isArray(tabs[k]) ? tabs[k] : []);
  const ads: Record<string, { cost: number; su: number }> = {};
  t('geo_28d').forEach((r) => { const k = stateKey(s(r.state)); const x = ads[k] || (ads[k] = { cost: 0, su: 0 }); x.cost += n(r.cost); x.su += n(r.signups); });
  const chg: Record<string, { name: string; f: number; fb: number; amt: number }> = {};
  t('ftr_segments_change').filter((r) => s(r.dimension) === 'state').forEach((r) => { const k = stateKey(s(r.value)); if (!k) return; chg[k] = { name: s(r.value), f: n(r.ftr_now), fb: n(r.ftr_before), amt: n(r.ftr_amount_now) }; });
  const f28: Record<string, { name: string; f: number }> = {};
  t('ftr_segments_28d').filter((r) => s(r.dimension) === 'state').forEach((r) => { const k = stateKey(s(r.value)); if (!k) return; const x = f28[k] || (f28[k] = { name: s(r.value), f: 0 }); x.f += n(r.ftr_am); });
  const src = Object.keys(chg).length ? chg : f28;
  const rows: LocRow[] = Object.keys(src).map((k) => {
    const c = chg[k], a = ads[k], f = c ? c.f : f28[k].f;
    return { state: (c || f28[k]).name, ftr: f, ftrBefore: c ? c.fb : null, avgFirst: c && c.f ? c.amt / c.f : null, spend: a ? a.cost : null, signups: a ? a.su : null, costPerFtr: a && f ? a.cost / f : null, move: 'keep' as const };
  }).filter((r) => r.ftr > 0).sort((p, q) => q.ftr - p.ftr).slice(0, 15);
  const withCost = rows.filter((r) => r.costPerFtr !== null && r.spend);
  const avgCpf = withCost.length ? withCost.reduce((z, r) => z + (r.spend || 0), 0) / withCost.reduce((z, r) => z + r.ftr, 0) : null;
  rows.forEach((r) => { if (!avgCpf || r.costPerFtr === null || r.ftr < 10) return; r.move = r.costPerFtr < avgCpf * 0.75 ? 'raise' : r.costPerFtr > avgCpf * 1.25 ? 'lower' : 'keep'; });
  return { rows, avgCpf, appFree: t('ftr_segments_change').length > 0 };
}

// ---------- 4 · this week's 3 best moves ----------
export type Move = { key: string; kind: string; title: string; why: string; impact: string; cta: string; href: string };
export function bestMoves(a: LmAnalysis, gaps: LmGaps | null, changes: PayChange[], locs: { rows: LocRow[]; avgCpf: number | null }, shown: (key: string) => boolean): Move[] {
  const out: Move[] = [];
  const nb = a.campaigns.filter((c) => c.group === 'Non-brand' && (c.ftr || 0) > 0);
  const nbAvg = nb.reduce((z, c) => z + (c.ftr || 0), 0) ? nb.reduce((z, c) => z + c.ftrSpend, 0) / nb.reduce((z, c) => z + (c.ftr || 0), 0) : null;
  // a) the costliest Non-brand campaign per first recharge (trusted UTM, real money at stake)
  const costly = a.campaigns.filter((c) => c.group !== 'Brand' && c.group !== 'App' && c.costPerFtr && nbAvg && c.costPerFtr > nbAvg * 2 && c.ftrSpend >= 20000 && c.utm.status !== 'low' && c.utm.status !== 'none')
    .sort((p, q) => q.ftrSpend - p.ftrSpend)[0];
  if (costly && nbAvg) out.push({ key: `move|costly|${costly.name}`, kind: 'Budget', title: `Limit ${costly.name}`, why: `${inr(costly.costPerFtr!)} per first recharge, ${(costly.costPerFtr! / nbAvg).toFixed(1)}× the Non-brand average (${inr(nbAvg)}), on ${inr(costly.ftrSpend)} spend.`, impact: `Moving half its budget to the best Non-brand campaign ≈ ${r0((costly.ftrSpend / 2) / nbAvg - (costly.ftrSpend / 2) / costly.costPerFtr!)} more FTR at the same spend`, cta: 'See the campaign', href: '/google-gap?b=lm&s=campaigns' });
  // b) the best missing-keyword row
  const g = gaps && gaps.rows[0];
  if (g) out.push({ key: `move|gap|${g.campaign}|${g.adGroup}`, kind: 'Missing keywords', title: `Add ${g.keywords.length} keyword${g.keywords.length > 1 ? 's' : ''} to ${g.adGroup}`, why: `${g.keywords.map((k) => `“${k.keyword}”`).join(', ')} in ${g.campaign}. ${g.evidence}.`, impact: `Est. ${inr(Math.min(...g.keywords.map((k) => k.estCpf)))} per FTR${gaps!.nbAvg ? ` vs Non-brand avg ${inr(gaps!.nbAvg)}` : ''}`, cta: 'See the keywords', href: '#gaps' });
  // c) the biggest change in who pays
  const c0 = changes[0];
  if (c0) out.push({ key: `move|${c0.key}`, kind: 'What changed', title: c0.title, why: c0.so, impact: `Pay rate ${(c0.rows[0].rate * 100).toFixed(1)}% → ${(c0.rows[1].rate * 100).toFixed(1)}%`, cta: 'See the numbers', href: '#changes' });
  // d) the cheapest state per first recharge
  const st = locs.rows.filter((r) => r.move === 'raise').sort((p, q) => (p.costPerFtr || 0) - (q.costPerFtr || 0))[0];
  if (st && locs.avgCpf) out.push({ key: `move|geo|${st.state}`, kind: 'Location', title: `Raise bids in ${st.state} by 10%`, why: `${r0(st.ftr)} first recharges at ${inr(st.costPerFtr!)} each, vs ${inr(locs.avgCpf)} across the top 15 states.`, impact: 'Location bid adjustment +10% · check after 2 weeks', cta: 'See locations', href: '#locations' });
  // e) a marketplace that needs its own campaign
  const nc = gaps && gaps.newCampaigns[0];
  if (nc) out.push({ key: `move|newcamp|${nc.name}`, kind: 'New campaign', title: `Test a ${nc.name} campaign`, why: `≈ ${r0(nc.searches)} seller searches a month (${nc.keywords.slice(0, 3).map((k) => `“${k.keyword}”`).join(', ')}) and no campaign for them, like SR_Amazon.`, impact: 'Start small · judge on cost per FTR after 4 weeks', cta: 'Make its tracking link', href: '/google-gap?b=lm&s=utm' });
  return out.filter((m) => shown(m.key)).slice(0, 3);
}
