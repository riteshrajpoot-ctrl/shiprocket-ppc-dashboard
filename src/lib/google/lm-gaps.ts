// Opportunities · 1 · Missing keywords in your ad groups.
// Keyword Planner keywords we don't bid on (not even as a close variant), seller intent only, placed in the ad group
// whose keywords they are closest to, and kept only when their estimated cost per first recharge (FTR) is at or
// below the Non-brand average. Estimate = that campaign's own cost per FTR (spend ÷ BigQuery FTR AM) scaled by
// the keyword's expected click price vs what the campaign pays per click today.
import type { LmAnalysis, LmCampaign } from './lm';
import type { KwTrend } from '../stark/keyword-trends';

type Tabs = Record<string, any[]>;
export type GapKw = { keyword: string; variants: number; avg: number; growth: number | null; growthBasis: 'year' | '3m' | null; lowBid: number | null; highBid: number | null; estCpc: number; estCpf: number };
export type GapRow = { campaign: string; adGroup: string; keywords: GapKw[]; payRate: number | null; campCpf: number; closeTo: string; evidence: string };
export type LmGaps = { rows: GapRow[]; notWorth: GapKw[]; nbAvg: number | null; fetchedAt: string | null; considered: number; note: string };

const s = (v: any) => (v === null || v === undefined ? '' : String(v));
const n = (v: any) => { const x = Number(v); return isFinite(x) ? x : 0; };
const low = (v: any) => s(v).trim().toLowerCase();
const inr = (v: number) => '₹' + Math.round(v).toLocaleString('en-IN');

// Same keyword in another form: "courier services" = "service courier".
const words = (k: string) => low(k).replace(/[\[\]"+]/g, '').replace(/\be[\s-]+commerce\b/g, 'ecommerce').split(/[^a-z0-9]+/).filter(Boolean);
const stem = (w: string) => (w.length > 4 && w.endsWith('ies') ? w.slice(0, -3) + 'y' : w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);
const variantKey = (k: string) => words(k).map(stem).sort().join(' ');

// Who searches: sellers shipping orders, not shoppers or people sending one parcel.
const SELLER = /(shipping|ecommerce|\becom\b|seller|business|\bb2b\b|bulk|\bcod\b|cash on delivery|\bd2c\b|shopify|woocommerce|amazon|meesho|flipkart|aggregator|logistic|courier (service|company|partner|charge|rate|price)|warehous|fulfil|reverse pickup|return|\bndr\b|\brto\b|calculator|parcel service|delivery partner|courier partner)/;
const CONSUMER = /(near ?me|nearest|near ?by|\bhome\b|bike|bicycle|\bcar\b|furniture|household|shifting|packers|movers|food|grocery|medicine|cake|flower|gift|rakhi|letter|document|passport|visa|personal|pickup and drop|send parcel to|how to send|drone|usps|postal|postage|\bmail\b|delayed)/;
// Amazon searches are mostly shoppers; keep only the seller ones (easy ship, self ship, seller shipping cost…).
const AMAZON_SHOPPER = (k: string) => /amazon/.test(k) && !/(seller|easy ship|self ship|partner|\bfba\b|fulfil|charges|cost)/.test(k);
const JUNK = /(track|\bjob|salary|login|customer care|number|status|vacanc|franchise|career|office|contact|\bapk\b|download|hiring|recruit|address|timing|holiday|complaint|helpline|toll free|meaning|full form|dser)/;
// Run in other Google Ads accounts (Cargo, International), so never suggested for LM.
const OTHER_ACCOUNT = /(cargo|freight|international|abroad|overseas|foreign|global|worldwide|export|import|\busa?\b|\buk\b|canada|dubai|australia|truck|\bftl\b|\bptl\b|\bsea\b|\bair\b)/;
const CITY = /(bangalore|bengaluru|chennai|pune|jaipur|noida|delhi|mumbai|hyderabad|kolkata|ahmedabad|surat|gurgaon|gurugram|lucknow|punjab|indore|kerala|gujarat)/;
const RIVALS = /(dtdc|blue ?dart|delhivery|e ?kart|india ?post|indiapost|\bdhl\b|fedex|xpress ?bees|ecom ?ex|ecom express|porter|shadowfax|trackon|professional|speed ?post|safexpress|\bgati\b|\btci\b|\bvrl\b|wefast|we fast|borzo|dunzo|rapido|\bola\b|uber|ship ?rocket|shprkt|nimbus|shipway|pickrr|ithink|clickpost|aramex|\bups\b|\bdpd\b|bombino|overnite|first flight|ondot|shipyaari|vamaship|eshipz|shipmozo|zepto|blinkit|swiggy|zomato|rathimeena|\babt\b|shippo)/;
const STOP = new Set(['for', 'in', 'of', 'the', 'a', 'to', 'and', 'on', 'with', 'best', 'top', 'india', 'indian', 'online', 'service', 'services', 'company', 'companies']);

export function analyzeGaps(tabs: Tabs, a: LmAnalysis, market: { list: KwTrend[]; fetchedAt: string | null }, competitors: string[] = []): LmGaps {
  const t = (k: string) => (Array.isArray(tabs[k]) ? tabs[k] : []);
  const empty = (note: string): LmGaps => ({ rows: [], notWorth: [], nbAvg: null, fetchedAt: market.fetchedAt, considered: 0, note });
  if (!market.list.length) return empty('Waiting for the weekly Keyword Planner run.');
  if (!a.range.hasFtr) return empty('Needs first recharges (FTR) from BigQuery to judge keywords.');
  const rivalExtra = competitors.length ? new RegExp(competitors.map((c) => c.toLowerCase().replace(/[^a-z0-9 ]/g, '').trim()).filter(Boolean).join('|')) : null;

  // Keywords we already have (any campaign, any match type), as variant keys.
  const ours = new Set<string>();
  t('keywords_30d').forEach((r) => ours.add(variantKey(s(r.keyword))));

  // Campaigns we can trust: Non-brand keyword campaigns (not AI Max, Performance Max or remarketing lists, where
  // keywords barely steer the traffic) with enough first recharges and UTM still captured.
  const camp: Record<string, LmCampaign> = {};
  a.campaigns.forEach((c) => {
    if (c.group !== 'Non-brand' || /rlsa|competitor|ai_?max|pmax|performance_?max/i.test(c.name)) return;
    if (!c.costPerFtr || (c.ftr || 0) < 5 || c.utm.status === 'low' || c.utm.status === 'none') return;
    camp[c.name] = c;
  });
  const nbList = a.campaigns.filter((c) => c.group === 'Non-brand' && (c.ftr || 0) > 0);
  const nbFtr = nbList.reduce((z, c) => z + (c.ftr || 0), 0), nbSpend = nbList.reduce((z, c) => z + c.ftrSpend, 0);
  const nbAvg = nbFtr ? nbSpend / nbFtr : null;

  // Ad groups of those campaigns: their words (for placement) and the campaign's average click price.
  const groups: Record<string, { campaign: string; adGroup: string; bag: Record<string, number>; sample: string }> = {};
  const cpc: Record<string, { cost: number; clicks: number }> = {};
  const df: Record<string, number> = {};
  t('keywords_30d').forEach((r) => {
    const c = s(r.campaign); if (!camp[c]) return;
    const x = cpc[c] || (cpc[c] = { cost: 0, clicks: 0 }); x.cost += n(r.cost); x.clicks += n(r.clicks);
    const key = c + '›' + s(r.ad_group);
    const g = groups[key] || (groups[key] = { campaign: c, adGroup: s(r.ad_group), bag: {}, sample: '' });
    if (!g.sample || n(r.clicks) > 0) g.sample = g.sample || low(r.keyword).replace(/[\[\]"+]/g, '');
    words(s(r.keyword)).map(stem).forEach((w) => { if (!STOP.has(w)) g.bag[w] = (g.bag[w] || 0) + 1; });
  });
  const gKeys = Object.keys(groups);
  gKeys.forEach((k) => Object.keys(groups[k].bag).forEach((w) => { df[w] = (df[w] || 0) + 1; }));
  const idf = (w: string) => Math.log((gKeys.length + 1) / ((df[w] || 0) + 1)) + 0.1;

  // Candidates: one per Keyword Planner cluster (same volume and bids = Google treats them as one keyword).
  const clusters: Record<string, GapKw & { _k: string }> = {};
  let considered = 0;
  market.list.forEach((k) => {
    const kw = low(k.keyword);
    if (k.avg < 100 || ours.has(variantKey(kw))) return;
    if (!SELLER.test(kw) || CONSUMER.test(kw) || AMAZON_SHOPPER(kw) || JUNK.test(kw) || OTHER_ACCOUNT.test(kw) || CITY.test(kw) || RIVALS.test(kw) || (rivalExtra && rivalExtra.test(kw))) return;
    const estCpc = k.lowBid && k.highBid ? Math.sqrt(k.lowBid * k.highBid) : k.avgCpc || null;
    if (!estCpc) return;
    considered++;
    const m = k.months;
    let growth: number | null = null, basis: 'year' | '3m' | null = null;
    if (m.length >= 15) { const l3 = m.slice(-3).reduce((z, x) => z + x[1], 0), y3 = m.slice(-15, -12).reduce((z, x) => z + x[1], 0); if (y3 > 0) { growth = l3 / y3 - 1; basis = 'year'; } }
    else if (m.length >= 6) { const l3 = m.slice(-3).reduce((z, x) => z + x[1], 0), p3 = m.slice(-6, -3).reduce((z, x) => z + x[1], 0); if (p3 > 0) { growth = l3 / p3 - 1; basis = '3m'; } }
    const ck = `${k.avg}|${k.lowBid}|${k.highBid}`;
    const prev = clusters[ck];
    // Name the cluster by its plainest wording: no abbreviations or question phrasing, then the shortest.
    const odd = (x: string) => (/\b(calc|figur\w*|determine|find|estimate|quote|cost calc)\b/.test(x) ? 1 : 0);
    if (prev) { prev.variants++; if (odd(kw) < odd(prev.keyword) || (odd(kw) === odd(prev.keyword) && kw.length < prev.keyword.length)) prev.keyword = kw; return; }
    clusters[ck] = { _k: ck, keyword: kw, variants: 0, avg: k.avg, growth, growthBasis: basis, lowBid: k.lowBid, highBid: k.highBid, estCpc, estCpf: 0 };
  });

  // Place each one in its closest ad group and estimate its cost per FTR there.
  const placed: { kw: GapKw; g: string; value: number }[] = [];
  const notWorth: GapKw[] = [];
  Object.values(clusters).forEach((c) => {
    const ws = words(c.keyword).map(stem).filter((w) => !STOP.has(w));
    let best = '', score = 0;
    gKeys.forEach((gk) => { const g = groups[gk]; let sc = 0; ws.forEach((w) => { if (g.bag[w]) sc += idf(w); }); if (sc > score || (sc === score && sc > 0 && camp[g.campaign].costPerFtr! < camp[groups[best].campaign].costPerFtr!)) { score = sc; best = gk; } });
    if (!best || score < 0.5) return;
    const cm = camp[groups[best].campaign], cc = cpc[cm.name];
    if (!cc || cc.clicks < 50) return;
    const kw: GapKw = { keyword: c.keyword, variants: c.variants, avg: c.avg, growth: c.growth, growthBasis: c.growthBasis, lowBid: c.lowBid, highBid: c.highBid, estCpc: c.estCpc, estCpf: cm.costPerFtr! * (c.estCpc / (cc.cost / cc.clicks)) };
    if (nbAvg && kw.estCpf > nbAvg) { notWorth.push(kw); return; }
    placed.push({ kw, g: best, value: kw.avg / kw.estCpf * (kw.growth !== null && kw.growth > 0.2 ? 1.3 : kw.growth !== null && kw.growth < -0.3 ? 0.7 : 1) });
  });

  // At most 10 keywords, at most 3 per ad group, biggest expected FTR per rupee first.
  placed.sort((p, q) => q.value - p.value);
  const byGroup: Record<string, GapKw[]> = {}; let total = 0;
  placed.forEach((p) => { if (total >= 10) return; const l = byGroup[p.g] || (byGroup[p.g] = []); if (l.length >= 3) return; l.push(p.kw); total++; });
  const pot = a.terms.potential || [];
  const rows: GapRow[] = Object.keys(byGroup).map((gk) => {
    const g = groups[gk], cm = camp[g.campaign], kws = byGroup[gk];
    const hits = pot.filter((p) => kws.some((k) => low(p.term).includes(k.keyword) || k.keyword.includes(low(p.term))));
    const su = hits.reduce((z, p) => z + p.signups, 0);
    const parts = [`${cm.ftrRate !== null ? (cm.ftrRate * 100).toFixed(1) + '% of this campaign’s sign-ups pay' : 'Pays'} (${inr(cm.costPerFtr!)} per FTR${nbAvg ? `, Non-brand avg ${inr(nbAvg)}` : ''})`];
    if (su >= 3) parts.push(`${Math.round(su)} sign-ups already came from these searches through broad match`);
    return { campaign: g.campaign, adGroup: g.adGroup, keywords: kws, payRate: cm.ftrRate, campCpf: cm.costPerFtr!, closeTo: g.sample, evidence: parts.join(' · ') };
  }).sort((p, q) => Math.min(...p.keywords.map((k) => k.estCpf)) - Math.min(...q.keywords.map((k) => k.estCpf)));

  return { rows, notWorth: notWorth.sort((p, q) => q.avg - p.avg).slice(0, 6), nbAvg, fetchedAt: market.fetchedAt, considered, note: rows.length ? '' : 'No missing keyword beats the Non-brand cost per FTR this week.' };
}
