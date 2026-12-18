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
const RIVAL = /(\ba ?1\b|dtdc|blue ?dart|delhivery|e ?kart|india ?post|indiapost|\bdhl\b|fedex|xpress ?bees|e ?com ?ex|porter|shadowfax|trackon|professional|speed ?post|safexpress|\bgati\b|\btci\b|\bvrl\b|wefast|we fast|v ?fast|borzo|dunzo|rapido|ship ?rocket|shprkt|nimbus|shipway|pickrr|ithink|aramex|overnite|first flight|ondot|shipyaari|zepto|blinkit|swiggy)/;
// Not a seller shipping their orders: shoppers waiting for a delivery, people starting a courier/dropshipping business,
// personal parcels, and city searches (same-day within a city = hyperlocal, Shiprocket Quick's market).
const NOT_SELLER = /(clothes|shopping|shop online|online order|grocery|food|medicine|cake|flower|gift|dropship|business plan|start(ing)? a|how to start|open a|courier business|couriers business|courier service business|delivery service business|parcel delivery business|personal|\bhome\b|packers|movers|bike|\bcar\b)/;
const CITY = /(bangalore|bengaluru|chennai|pune|jaipur|noida|delhi|\bncr\b|mumbai|hyderabad|kolkata|ahmedabad|surat|gurgaon|gurugram|lucknow|indore|chandigarh)/;
export function demandTheme(term: string): string | null {
  const x = low(term);
  if (JUNK.test(x) || RIVAL.test(x) || NOT_SELLER.test(x) || CITY.test(x)) return null;
  if (/(cargo|freight|international|abroad|overseas|export|truck|\bftl\b|\bptl\b)/.test(x)) return null;   // other accounts
  if (/\b(cod|cash on delivery)\b/.test(x)) return 'COD shipping';
  if (/(amazon|flipkart|meesho|shopify|seller|ecommerce|e commerce|\becom\b|d2c|online (store|business))/.test(x)) return 'Ecommerce / D2C shipping';
  if (/(\bb2b\b|bulk|business|wholesale)/.test(x)) return 'B2B & bulk';
  // Same / next day: only courier/shipping searches ("express courier service"), not shoppers ("express delivery",
  // "fastest delivery online", "prime same day delivery"). Ritesh, 18 Dec: no broad terms outside our industry.
  if (/(same day|next day|one day|1 day|24 hour|overnight|express|urgent|fast)/.test(x)) return /(courier|shipping|shipment|parcel|logistic)/.test(x) && !/(prime|curtain|online shopping|order online)/.test(x) ? 'Same / next day' : null;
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
// Each card names WHERE the change comes from (campaign › ad group › keyword › platform), WHEN it started, what was
// changed in Google Ads around then, which search terms in that ad group look like junk, and what to do.
export type Driver = { campaign: string; adGroup: string; keyword: string; platform: string; suBefore: number; suNow: number; ftrBefore: number; ftrNow: number;
  share: number; started: string | null; weekly: { week: string; su: number; f7: number }[]; changes: { when: string; what: string; by: string }[]; junk: { term: string; signups: number }[] };
export type PayChange = { key: string; title: string; rows: { label: string; su: number; ftr: number; rate: number }[]; so: string; src: string; score: number; drivers: Driver[]; actions: string[] };
const LABEL: Record<string, string> = { WEB: 'Desktop web', MWEB: 'Mobile web' };
const PF: Record<string, string> = { WEB: 'desktop', MWEB: 'mobile web' };
const chLabel = (v: string) => v.replace(/^Google_/, '').replace(/^New\((.+)\)$/, '$1 (new)').replace(/^Remarketing\((.+)\)$/, '$1 remarketing').replace('NB', 'Non-brand');
// Searches from people who already use Shiprocket or are tracking a parcel: they sign up again but never pay.
const JUNK_TERM = /(track|tracking|login|log in|sign in|customer care|care number|contact|helpline|phone|number|status|order|awb|refund|complaint|app download|apk|kaise|near me|job|salary|franchise)/;
const fmtDay = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const WHAT: Record<string, string> = { CAMPAIGN_BUDGET: 'budget', CAMPAIGN: 'campaign settings', AD_GROUP: 'ad group', CAMPAIGN_CRITERION: 'targeting/negatives', AD_GROUP_AD: 'ads', ASSET: 'assets', CAMPAIGN_ASSET: 'assets', AD_GROUP_ASSET: 'assets' };

function startWeek(weekly: { week: string; su: number }[]): string | null {
  // First week whose sign-ups are 1.6× the median of the weeks before it (needs 4 earlier weeks).
  for (let i = 4; i < weekly.length; i++) {
    const prev = weekly.slice(0, i).map((w) => w.su).sort((p, q) => p - q); const med = prev[Math.floor(prev.length / 2)];
    if (med > 0 && weekly[i].su >= med * 1.6 && (i + 1 >= weekly.length || weekly[i + 1].su >= med * 1.4)) return weekly[i].week;
  }
  return null;
}

export function payChanges(tabs: Tabs): { list: PayChange[]; has: boolean } {
  const t = (k: string) => (Array.isArray(tabs[k]) ? tabs[k] : []);
  const rows = t('ftr_segments_change');
  if (!rows.length) return { list: [], has: false };
  const drv = t('ftr_change_drivers'), wk = t('ftr_driver_weekly'), chg = t('changes_30d'), stc = t('search_term_conversions_90d');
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
    const junkGrowth = suC > 0.15 && fC < suC / 2;

    // Where it comes from: the campaign › ad group › keyword › platform lines that moved most, in the direction of the change.
    const extra = suN - suB;
    const mine = drv.filter((d) => (dim === 'channel' ? s(d.channel) === val : s(d.platform) === val))
      .map((d) => ({ campaign: s(d.campaign), adGroup: s(d.ad_group), keyword: s(d.keyword), platform: s(d.platform), suNow: n(d.signups_now), suBefore: n(d.signups_before), ftrNow: n(d.ftr_now), ftrBefore: n(d.ftr_before) }))
      .sort((p, q) => (junkGrowth || rc < 0 ? (q.suNow - q.suBefore) - (p.suNow - p.suBefore) : (q.ftrNow - q.ftrBefore) - (p.ftrNow - p.ftrBefore)));
    const drivers: Driver[] = []; let covered = 0;
    for (const d of mine) {
      const delta = junkGrowth || rc < 0 ? d.suNow - d.suBefore : d.ftrNow - d.ftrBefore;
      if (delta <= 0 || drivers.length >= 3) break;
      const weekly = wk.filter((w) => s(w.campaign) === d.campaign && s(w.ad_group) === d.adGroup && s(w.platform) === d.platform)
        .map((w) => ({ week: s(w.week).slice(0, 10), su: n(w.signups), f7: n(w.ftr_7d) })).sort((p, q) => (p.week < q.week ? -1 : 1));
      const started = startWeek(weekly);
      const near = started ? chg.filter((c) => s(c.campaign) === d.campaign && Math.abs(Date.parse(s(c.when).slice(0, 10)) - Date.parse(started)) <= 10 * 86400000) : [];
      const changes = near.slice(0, 4).map((c) => ({ when: fmtDay(s(c.when).slice(0, 10)), what: `${WHAT[s(c.what)] || low(s(c.what)).replace(/_/g, ' ')} ${low(s(c.operation))}${s(c.fields) ? ` (${s(c.fields).split(',').slice(0, 3).map((f) => f.split('.').pop()).join(', ')})` : ''}`, by: s(c.by) || s(c.via) }));
      const terms: Record<string, number> = {};
      stc.filter((x) => s(x.campaign) === d.campaign && s(x.ad_group) === d.adGroup).forEach((x) => { terms[low(x.search_term)] = (terms[low(x.search_term)] || 0) + n(x.conversions); });
      const junk = Object.keys(terms).filter((k) => JUNK_TERM.test(k) && terms[k] >= 3).sort((p, q) => terms[q] - terms[p]).slice(0, 5).map((k) => ({ term: k, signups: Math.round(terms[k]) }));
      drivers.push({ ...d, share: extra ? delta / Math.abs(extra) : 0, started, weekly: weekly.slice(-8), changes, junk });
      covered += delta;
      if (extra && covered >= Math.abs(extra) * 0.8) break;
    }

    // What to do: concrete, per driver.
    const actions: string[] = [];
    drivers.slice(0, 2).forEach((d) => {
      const where = `${d.campaign} › ${d.adGroup || '(no ad group in UTM)'}${d.platform ? ` on ${PF[d.platform] || d.platform}` : ''}`;
      if (junkGrowth || rc < 0) {
        const old = d.started ? Date.now() - Date.parse(d.started) > 30 * 86400000 : false;
        if (d.started && old) actions.push(`${where}: sign-ups jumped from the week of ${fmtDay(d.started)}, before the 30 days of change history Google keeps. Check your own change notes for that week.`);
        else if (d.started && !chg.length) actions.push(`${where}: sign-ups jumped from the week of ${fmtDay(d.started)}. Data script v16 adds the change history, so STARK can show what was changed that week.`);
        else if (d.started) actions.push(d.changes.length ? `${where}: sign-ups jumped from the week of ${fmtDay(d.started)}. Changes made then: ${d.changes.map((c) => `${c.when} ${c.what}${c.by ? ` by ${c.by}` : ''}`).join('; ')}. Undo or review them.` : `${where}: sign-ups jumped from the week of ${fmtDay(d.started)} and no change is recorded in Google Ads around then (history keeps 30 days). Check Google’s auto-applied recommendations and AI Max search-term matching for this campaign.`);
        if (d.junk.length) actions.push(`Add as negatives in ${where.split(' on ')[0]}: ${d.junk.map((j) => `“${j.term}” (${r0(j.signups)} sign-ups)`).join(', ')}. These are existing users or parcel trackers, not new sellers.`);
        const prB = d.suBefore ? d.ftrBefore / d.suBefore : 0, prN = d.suNow ? d.ftrNow / d.suNow : 0;
        if (d.platform === 'MWEB' && prN < 0.01) actions.push(`Only ${(prN * 100).toFixed(1)}% of its mobile sign-ups reach FTR${prB ? ` (was ${(prB * 100).toFixed(1)}%)` : ''}: lower the mobile bid adjustment in ${d.campaign}, or switch its goal from sign-ups to first recharge.`);
      } else {
        actions.push(`${where} now brings ${r0(d.ftrNow)} FTR in 28 days (was ${r0(d.ftrBefore)}): give it more budget, judged on cost per FTR.`);
      }
    });

    const top = drivers[0];
    let title: string, so: string;
    if (junkGrowth) {
      title = `${name}: sign-ups ${pct(suC)}, FTR ${pct(fC)}`;
      so = top ? `${top.share >= 0.95 ? 'Nearly all' : `${Math.round(top.share * 100)}%`} of the ${r0(extra)} extra sign-ups come from ${top.campaign} › ${top.adGroup || '—'}${top.keyword ? ` (keyword “${top.keyword}”)` : ''} on ${PF[top.platform] || top.platform}: ${r0(top.suBefore)} → ${r0(top.suNow)} sign-ups, FTR only ${r0(top.ftrBefore)} → ${r0(top.ftrNow)}${top.started ? `, since the week of ${fmtDay(top.started)}` : ''}.`
        : `About ${r0(extra)} extra sign-ups brought ${fN - fB > 0 ? 'only ' + r0(fN - fB) : 'no'} extra FTR.`;
    } else if (rc > 0) {
      title = `${name}: more sign-ups reach FTR`;
      so = top ? `FTR ${pct(fC)} on ${pct(suC)} sign-ups, mostly from ${top.campaign} › ${top.adGroup || '—'} (${r0(top.ftrBefore)} → ${r0(top.ftrNow)} FTR).` : `FTR ${pct(fC)} on ${pct(suC)} sign-ups.`;
    } else {
      title = `${name}: fewer sign-ups reach FTR`;
      so = top ? `Sign-up → FTR % fell from ${(rateB * 100).toFixed(1)}% to ${(rateN * 100).toFixed(1)}%, mostly in ${top.campaign} › ${top.adGroup || '—'}.` : `Sign-up → FTR % fell from ${(rateB * 100).toFixed(1)}% to ${(rateN * 100).toFixed(1)}%.`;
    }
    out.push({ key: `change|${dim}|${val}`, title, so, drivers, actions, src: `${dim === 'platform' ? 'Sign-up platform' : 'Team channel label'} · last 28 days vs its own previous 84 days (per 28 days) · ad group = utm_content, keyword = utm_term`,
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
  if (c0) out.push({ key: `move|${c0.key}`, kind: 'What changed', title: c0.title, why: c0.so, impact: c0.drivers[0] ? `Check ${c0.drivers[0].campaign} › ${c0.drivers[0].adGroup || '—'}${c0.drivers[0].platform === 'MWEB' ? ' (mobile)' : ''}${c0.drivers[0].started ? ` since ${fmtDay(c0.drivers[0].started)}` : ''}` : `Sign-up → FTR ${(c0.rows[0].rate * 100).toFixed(1)}% → ${(c0.rows[1].rate * 100).toFixed(1)}%`, cta: 'See where it comes from', href: '#changes' });
  // d) the cheapest state per first recharge
  const st = locs.rows.filter((r) => r.move === 'raise').sort((p, q) => (p.costPerFtr || 0) - (q.costPerFtr || 0))[0];
  if (st && locs.avgCpf) out.push({ key: `move|geo|${st.state}`, kind: 'Location', title: `Raise bids in ${st.state} by 10%`, why: `${r0(st.ftr)} first recharges at ${inr(st.costPerFtr!)} each, vs ${inr(locs.avgCpf)} across the top 15 states.`, impact: 'Location bid adjustment +10% · check after 2 weeks', cta: 'See locations', href: '#locations' });
  // e) a marketplace that needs its own campaign
  const nc = gaps && gaps.newCampaigns[0];
  if (nc) out.push({ key: `move|newcamp|${nc.name}`, kind: 'New campaign', title: `Test a ${nc.name} campaign`, why: `≈ ${r0(nc.searches)} seller searches a month (${nc.keywords.slice(0, 3).map((k) => `“${k.keyword}”`).join(', ')}) and no campaign for them, like SR_Amazon.`, impact: 'Start small · judge on cost per FTR after 4 weeks', cta: 'Make its tracking link', href: '/google-gap?b=lm&s=utm' });
  return out.filter((m) => shown(m.key)).slice(0, 3);
}
