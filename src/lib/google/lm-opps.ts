// Opportunities for Shiprocket LM (Google): who signs up AND pays (device, state, brand/non-brand × new/remarketing),
// which search themes are rising or falling (our own search terms, weekly), what the market does (Keyword Planner:
// 12 months of volume and the bid range advertisers pay), and at most 5 launch ideas built from all of it.
import type { LmAnalysis } from './lm';
import type { KwTrend } from '../stark/keyword-trends';

type Tabs = Record<string, any[]>;
const s = (v: any) => (v === null || v === undefined ? '' : String(v));
const n = (v: any) => { const x = Number(v); return isFinite(x) ? x : 0; };
const low = (v: any) => s(v).trim().toLowerCase();
const dateOf = (v: any) => s(v).slice(0, 10);
const addDays = (d: string, k: number) => { const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + k); return t.toISOString().slice(0, 10); };
const inr = (v: number) => '₹' + Math.round(v).toLocaleString('en-IN');
const r0 = (v: number) => Math.round(v).toLocaleString('en-IN');

export type AudienceRow = {
  label: string; cost: number | null; clicks: number | null; signups: number; cps: number | null;
  bqSignups: number; ftr: number; newFtr: number; payRate: number | null; costPerFtr: number | null; verdict: 'Best' | 'Good' | 'Weak' | 'Too small' | 'No data'; note: string;
};
export type ThemeTrend = { theme: string; recent: number; base: number; growth: number | null; clicks: number; cost: number; terms: { term: string; recent: number; base: number }[] };
export type MarketKw = { keyword: string; avg: number; growth: number | null; last: number; competition: string; lowBid: number | null; highBid: number | null; ours: boolean; months: [string, number][] };
export type LaunchIdea = { key: string; title: string; why: string; keywords: string[]; landing: string; budget: string; expect: string; utm: { type: string; theme: string; format: string } | null };
export type LmOpps = {
  device: AudienceRow[]; states: AudienceRow[]; segments: AudienceRow[];
  themes: ThemeTrend[]; risingTerms: { term: string; recent: number; base: number; theme: string }[]; weeks: { recent: string[]; base: string[] };
  market: { fetchedAt: string | null; rising: MarketKw[]; falling: MarketKw[]; untapped: MarketKw[]; competitors: MarketKw[] };
  ideas: LaunchIdea[];
  has: { device: boolean; states: boolean; weekly: boolean; market: boolean };
};

const STATE_FIX: Record<string, string> = { 'nct of delhi': 'delhi', 'new delhi': 'delhi', 'jammu & kashmir': 'jammu and kashmir', 'orissa': 'odisha', 'pondicherry': 'puducherry', 'telengana': 'telangana' };
const stateKey = (v: string) => { const k = low(v).replace(/\s+/g, ' '); return STATE_FIX[k] || k; };
const DEVICE: Record<string, { label: string; bq: string[] }> = {
  DESKTOP: { label: 'Desktop', bq: ['WEB', 'DEVICE_DESKTOP_QUICK'] },
  MOBILE: { label: 'Mobile', bq: ['MWEB', 'DEVICE_PHONE_QUICK'] },
  TABLET: { label: 'Tablet', bq: [] },
};

export function analyzeOpps(tabs: Tabs, a: LmAnalysis, market: { list: KwTrend[]; fetchedAt: string | null }): LmOpps {
  const t = (k: string) => (Array.isArray(tabs[k]) ? tabs[k] : []);
  const seg = (dim: string) => t('ftr_segments_28d').filter((r) => s(r.dimension) === dim);

  // Pay rate = FTR AM ÷ sign-ups in the same 28 days (FTR AM includes older sign-ups, so it's a rate, not a cohort).
  const verdictOf = (rows: AudienceRow[]) => {
    const tot = rows.reduce((z, r) => ({ su: z.su + r.bqSignups, f: z.f + r.ftr }), { su: 0, f: 0 });
    const avg = tot.su ? tot.f / tot.su : 0;
    rows.forEach((r) => {
      if (r.payRate === null || !avg) { r.verdict = 'No data'; return; }
      if (r.ftr < 10 && r.bqSignups < 300) { r.verdict = 'Too small'; return; }
      const pr = r.payRate || 0;
      r.verdict = pr >= avg * 1.3 ? 'Best' : pr <= avg * 0.7 ? 'Weak' : 'Good';
    });
    return avg;
  };

  // ----- device: Google Ads spend & sign-ups + BigQuery FTR by sign-up platform -----
  const devAds: Record<string, { cost: number; clicks: number; signups: number }> = {};
  t('device_28d').forEach((r) => { devAds[s(r.device)] = { cost: n(r.cost), clicks: n(r.clicks), signups: n(r.signups) }; });
  const plat: Record<string, { su: number; f: number; f7: number }> = {};
  seg('platform').forEach((r) => { plat[s(r.value)] = { su: n(r.signups), f: n(r.ftr_am), f7: n(r.ftr_7d) }; });
  const device: AudienceRow[] = Object.keys(DEVICE).map((k) => {
    const ad = devAds[k], d = DEVICE[k];
    const bq = d.bq.reduce((z, p) => ({ su: z.su + (plat[p] ? plat[p].su : 0), f: z.f + (plat[p] ? plat[p].f : 0), f7: z.f7 + (plat[p] ? plat[p].f7 : 0) }), { su: 0, f: 0, f7: 0 });
    return {
      label: d.label, cost: ad ? ad.cost : null, clicks: ad ? ad.clicks : null, signups: ad ? ad.signups : 0, cps: ad && ad.signups ? ad.cost / ad.signups : null,
      bqSignups: bq.su, ftr: bq.f, newFtr: bq.f7, payRate: bq.su ? bq.f / bq.su : null, costPerFtr: ad && bq.f ? ad.cost / bq.f : null, verdict: 'Good' as const, note: '',
    };
  }).filter((r) => (r.cost || 0) > 0 || r.bqSignups > 0);
  verdictOf(device);
  const desk = device.find((r) => r.label === 'Desktop'), mob = device.find((r) => r.label === 'Mobile');
  if (desk && mob && desk.payRate && mob.payRate) {
    desk.note = `${(desk.payRate / mob.payRate).toFixed(0)}× the mobile pay rate`;
  }

  // ----- states: Google Ads by location + BigQuery FTR by billing state -----
  const geoAds: Record<string, { name: string; cost: number; clicks: number; signups: number }> = {};
  t('geo_28d').forEach((r) => { const k = stateKey(s(r.state)); const x = geoAds[k] || (geoAds[k] = { name: s(r.state), cost: 0, clicks: 0, signups: 0 }); x.cost += n(r.cost); x.clicks += n(r.clicks); x.signups += n(r.signups); });
  const geoBq: Record<string, { name: string; su: number; f: number }> = {};
  seg('state').forEach((r) => { const k = stateKey(s(r.value)); if (!k) return; const x = geoBq[k] || (geoBq[k] = { name: s(r.value), su: 0, f: 0 }); x.su += n(r.signups); x.f += n(r.ftr_am); });
  const stateKeys = Array.from(new Set(Object.keys(geoAds).concat(Object.keys(geoBq))));
  // Billing state is filled in at recharge, so most sign-ups have none: use Google's sign-ups for the rate's base.
  const states: AudienceRow[] = stateKeys.map((k) => {
    const ad = geoAds[k], bq = geoBq[k];
    const su = ad ? ad.signups : 0, f = bq ? bq.f : 0;
    return {
      label: (ad && ad.name) || (bq && bq.name) || k, cost: ad ? ad.cost : null, clicks: ad ? ad.clicks : null, signups: su, cps: ad && su ? ad.cost / su : null,
      bqSignups: su, ftr: f, newFtr: 0, payRate: su ? f / su : null, costPerFtr: ad && f ? ad.cost / f : null, verdict: 'Good' as const, note: '',
    };
  }).filter((r) => (r.cost || 0) >= 1000 || r.ftr >= 5).sort((x, y) => (y.cost || 0) - (x.cost || 0)).slice(0, 15);
  verdictOf(states);

  // ----- segments: the team's channel labels for Google (brand / non-brand × new / remarketing) -----
  const segments: AudienceRow[] = seg('channel').filter((r) => /^google/i.test(s(r.value))).map((r) => ({
    label: s(r.value).replace(/^Google_/, '').replace('New(', 'New · ').replace('Remarketing(', 'Remarketing · ').replace(')', ''),
    cost: null, clicks: null, signups: 0, cps: null, bqSignups: n(r.signups), ftr: n(r.ftr_am), newFtr: n(r.ftr_7d),
    payRate: n(r.signups) ? n(r.ftr_am) / n(r.signups) : null, costPerFtr: null, verdict: 'Good' as const, note: '',
  })).sort((x, y) => y.ftr - x.ftr);
  verdictOf(segments);

  // ----- our own search terms: themes, last 4 weeks vs the 8 before -----
  const compNames = a.competitors.searches.map((c) => low(c.name)).filter((x) => x.length >= 3);
  const compRe = compNames.length ? new RegExp('\\b(' + compNames.map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')\\b') : null;
  const themeOf = (term: string): string => {
    const x = low(term);
    if (/ship ?rocket/.test(x)) return 'Shiprocket brand';
    if (compRe && compRe.test(x)) return 'Competitors';
    if (/\b(track|tracking|status)\b/.test(x)) return 'Tracking';
    if (/\b(job|jobs|vacancy|franchise|salary)\b/.test(x)) return 'Jobs & franchise';
    if (/\b(cargo|freight|ltl|ftl|truck|b2b|bulk|transport)\b/.test(x)) return 'Cargo & B2B';
    if (/\b(international|abroad|overseas|usa|uk|canada|dubai|export|worldwide|foreign)\b/.test(x)) return 'International';
    if (/\b(cod|cash on delivery)\b/.test(x)) return 'COD';
    if (/\b(same day|next day|express|urgent|fast|quick)\b/.test(x)) return 'Same / next day';
    if (/\b(ecommerce|e-commerce|online|shopify|amazon|flipkart|meesho|seller|store)\b/.test(x)) return 'Ecommerce shipping';
    if (/\b(charges?|rates?|price|prices|cost|cheap|cheapest|calculator|tariff)\b/.test(x)) return 'Courier prices';
    if (/\b(courier|parcel|shipping|delivery|logistics)\b/.test(x)) return 'Courier & parcel (general)';
    return 'Other';
  };
  const wk = t('search_terms_weekly');
  const lastFull = addDays(a.range.end, -6);
  const allWeeks = Array.from(new Set(wk.map((r) => dateOf(r.week)))).filter((w) => w && w <= lastFull).sort().slice(-12);
  const recentW = allWeeks.slice(-4), baseW = allWeeks.slice(0, -4);
  const th: Record<string, ThemeTrend & { termAcc: Record<string, { r: number; b: number }> }> = {};
  const termAcc: Record<string, { r: number; b: number; theme: string }> = {};
  wk.forEach((r) => {
    const w = dateOf(r.week), isR = recentW.indexOf(w) >= 0, isB = baseW.indexOf(w) >= 0;
    if (!isR && !isB) return;
    const term = low(r.term), theme = themeOf(term), imp = n(r.impressions);
    const x = th[theme] || (th[theme] = { theme, recent: 0, base: 0, growth: null, clicks: 0, cost: 0, terms: [], termAcc: {} });
    const ta = x.termAcc[term] || (x.termAcc[term] = { r: 0, b: 0 });
    const tt = termAcc[term] || (termAcc[term] = { r: 0, b: 0, theme });
    if (isR) { x.recent += imp; ta.r += imp; tt.r += imp; x.clicks += n(r.clicks); x.cost += n(r.cost); } else { x.base += imp; ta.b += imp; tt.b += imp; }
  });
  const perWeek = (v: number, k: number) => (k ? v / k : 0);
  const themes: ThemeTrend[] = Object.keys(th).map((k) => {
    const x = th[k];
    const rw = perWeek(x.recent, recentW.length), bw = perWeek(x.base, baseW.length);
    const terms = Object.keys(x.termAcc).map((tm) => ({ term: tm, recent: perWeek(x.termAcc[tm].r, recentW.length), base: perWeek(x.termAcc[tm].b, baseW.length) }))
      .sort((p, q) => (q.recent - q.base) - (p.recent - p.base)).slice(0, 5);
    return { theme: x.theme, recent: rw, base: bw, growth: bw > 0 ? rw / bw - 1 : null, clicks: x.clicks, cost: x.cost, terms };
  }).filter((x) => x.recent + x.base >= 200).sort((p, q) => (q.growth || 0) - (p.growth || 0));
  const risingTerms = Object.keys(termAcc).map((tm) => ({ term: tm, recent: perWeek(termAcc[tm].r, recentW.length), base: perWeek(termAcc[tm].b, baseW.length), theme: termAcc[tm].theme }))
    .filter((x) => x.recent >= 50 && (x.base === 0 ? x.recent >= 100 : x.recent >= x.base * 1.5) && x.theme !== 'Tracking' && x.theme !== 'Jobs & franchise')
    .sort((p, q) => (q.recent - q.base) - (p.recent - p.base)).slice(0, 15);

  // ----- market (Keyword Planner) -----
  const ourKw: Record<string, boolean> = {};
  t('keywords_30d').forEach((r) => { ourKw[low(r.keyword).replace(/[\[\]"+]/g, '')] = true; });
  const mk: MarketKw[] = market.list.map((k) => {
    const m = k.months.slice(-6);
    const last3 = m.slice(-3).reduce((z, x) => z + x[1], 0), prev3 = m.slice(0, 3).reduce((z, x) => z + x[1], 0);
    return { keyword: k.keyword, avg: k.avg, growth: m.length === 6 && prev3 > 0 ? last3 / prev3 - 1 : null, last: m.length ? m[m.length - 1][1] : 0, competition: k.competition, lowBid: k.lowBid, highBid: k.highBid, ours: !!ourKw[k.keyword], months: k.months };
  });
  const big = mk.filter((x) => x.avg >= 500 && x.growth !== null);
  const rising = big.filter((x) => (x.growth || 0) >= 0.15).sort((p, q) => (q.growth || 0) * Math.sqrt(q.avg) - (p.growth || 0) * Math.sqrt(p.avg)).slice(0, 12);
  const falling = big.filter((x) => (x.growth || 0) <= -0.15).sort((p, q) => (p.growth || 0) * Math.sqrt(p.avg) - (q.growth || 0) * Math.sqrt(q.avg)).slice(0, 12);
  const isComp = (k: string) => !!(compRe && compRe.test(k));
  const untapped = mk.filter((x) => !x.ours && x.avg >= 1000 && !isComp(x.keyword) && !/ship ?rocket|track|job|franchise/.test(x.keyword) && (x.growth === null || x.growth > -0.1)).sort((p, q) => q.avg - p.avg).slice(0, 15);
  const competitors = compRe ? mk.filter((x) => compRe.test(x.keyword)).sort((p, q) => q.avg - p.avg).slice(0, 12) : [];

  // ----- launch ideas (max 5), each with evidence on sign-ups AND first recharges where we have it -----
  const ideas: LaunchIdea[] = [];
  const ftrRate = a.totals.ftrRate || 0;
  // 1) Gap theme from searches that already convert but aren't keywords.
  const gap: Record<string, { cost: number; clicks: number; signups: number; terms: string[] }> = {};
  a.terms.potential.forEach((p) => { const th2 = themeOf(p.term); if (th2 === 'Tracking' || th2 === 'Jobs & franchise' || th2 === 'Shiprocket brand') return; const x = gap[th2] || (gap[th2] = { cost: 0, clicks: 0, signups: 0, terms: [] }); x.cost += p.cost; x.clicks += p.clicks; x.signups += p.signups; if (x.terms.length < 10) x.terms.push(p.term); });
  Object.keys(gap).sort((x, y) => gap[y].signups - gap[x].signups).slice(0, 2).forEach((k) => {
    const g = gap[k];
    const month = g.cost / 3, su = g.signups / 3;
    if (su < 20 || (ftrRate && su * ftrRate < 3)) return; // too small to be worth its own ad group
    ideas.push({ key: 'gap|' + k, title: `New ad group: ${k}`, why: `${g.terms.length}+ searches in this theme brought ${r0(g.signups)} sign-ups in 90 days (${inr(g.cost)}) through other keywords' broad matches, without their own ads. As exact keywords with matching ads they usually get cheaper and convert better.`,
      keywords: g.terms, landing: 'https://app.shiprocket.in/newlogin', budget: `${inr(month)} a month (what they cost now)`, expect: `≈ ${r0(su)} sign-ups${ftrRate ? `, ≈ ${r0(su * ftrRate)} FTR` : ''} a month at today's rates`,
      utm: { type: 'SR_NB', theme: k.split(' ')[0].replace(/[^A-Za-z]/g, ''), format: 'Exact' } });
  });
  // 2) Rising market keywords we don't bid on.
  const risingNew = mk.filter((x) => !x.ours && x.avg >= 1000 && (x.growth || 0) >= 0.2 && !isComp(x.keyword) && !/ship ?rocket|track|job|franchise/.test(x.keyword)).sort((p, q) => q.avg * (q.growth || 0) - p.avg * (p.growth || 0)).slice(0, 10);
  if (risingNew.length >= 3) {
    const vol = risingNew.reduce((z, x) => z + x.last, 0), bid = risingNew.filter((x) => x.highBid).reduce((z, x, _i, arr) => z + (x.highBid || 0) / arr.length, 0);
    ideas.push({ key: 'rising', title: 'Test the keywords the market is moving to', why: `Google Keyword Planner: ${risingNew.length} keywords we don't bid on grew 20%+ in the last 3 months (≈ ${r0(vol)} searches last month together). Top: ${risingNew.slice(0, 3).map((x) => `“${x.keyword}” +${Math.round((x.growth || 0) * 100)}%`).join(', ')}.`,
      keywords: risingNew.map((x) => x.keyword), landing: 'https://app.shiprocket.in/newlogin', budget: bid ? `start ${inr(Math.min(60000, vol * 0.03 * bid))} a month (3% click share at ≈ ${inr(bid)} top-of-page bid)` : 'start small, ₹30,000 a month',
      expect: 'judge after 4 weeks on cost per FTR vs Non-brand', utm: { type: 'SR_NB', theme: 'Trending', format: 'Phrase' } });
  }
  // 3) Desktop sellers pay far more often.
  if (desk && mob && desk.payRate && mob.payRate && desk.payRate >= mob.payRate * 3 && desk.ftr >= 30) {
    ideas.push({ key: 'desktop', title: 'Desktop-only Non-brand campaign (test)', why: `Desktop sign-ups pay ${(desk.payRate / mob.payRate).toFixed(0)}× as often as mobile (${(desk.payRate * 100).toFixed(1)}% vs ${(mob.payRate * 100).toFixed(1)}% in 28 days)${desk.costPerFtr && mob.costPerFtr ? `; cost per FTR ${inr(desk.costPerFtr)} vs ${inr(mob.costPerFtr)}` : ''}. Sign-up bidding can’t see this, so it keeps buying cheap mobile sign-ups.`,
      keywords: a.campaigns.filter((c) => c.group === 'Non-brand').slice(0, 1).map((c) => `copy the keywords of ${c.name}`), landing: 'https://app.shiprocket.in/newlogin', budget: '10–15% of Non-brand budget, desktop only (mobile −100%)',
      expect: 'judge on cost per FTR after 4 weeks; if it wins, also send FTR as a conversion value to Google', utm: { type: 'SR_NB', theme: 'Desktop', format: 'Exact' } });
  }
  // 4) States that pay cheaply but get little spend.
  const goodStates = states.filter((r) => r.verdict === 'Best' && r.costPerFtr && (r.cost || 0) > 0).sort((p, q) => (p.costPerFtr || 0) - (q.costPerFtr || 0)).slice(0, 3);
  if (goodStates.length) {
    ideas.push({ key: 'geo', title: `Push the states that pay: ${goodStates.map((r) => r.label).join(', ')}`, why: goodStates.map((r) => `${r.label}: ${r0(r.ftr)} FTR, ${inr(r.costPerFtr || 0)} per FTR, ${r.payRate ? (r.payRate * 100).toFixed(1) + '% pay rate' : ''}`).join(' · ') + '.',
      keywords: [], landing: 'https://app.shiprocket.in/newlogin', budget: '+20% location bid adjustment, or a state-targeted copy of the best Non-brand campaign', expect: 'more FTR at below-average cost per FTR', utm: { type: 'SR_NB', theme: 'Geo', format: 'Exact' } });
  }

  return {
    device, states, segments, themes, risingTerms, weeks: { recent: recentW, base: baseW },
    market: { fetchedAt: market.fetchedAt, rising, falling, untapped, competitors }, ideas: ideas.slice(0, 5),
    has: { device: device.length > 0, states: states.length > 0, weekly: allWeeks.length >= 6, market: market.list.length > 0 },
  };
}
