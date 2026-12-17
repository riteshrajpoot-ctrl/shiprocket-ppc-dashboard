// Competitors › "Competitor-name searches you pay for": one row per search that contains a rival's name, with the
// campaign › ad group and keyword it matched, and what to do there. Rules agreed with the team (17 Dec 2026):
// LM bids on rival names on purpose, so a RELEVANT rival search is never blocked just for having no FTR yet.
//   wrong intent (login, tracking, franchise, jobs, care…)  → Block, in the campaign › ad group where it matched
//   leak (rival search in a non-competitor campaign)          → Block there (the Competitors campaign covers the rival)
//   relevant, keyword brings FTR at a fair rate               → Keep
//   relevant, no FTR yet and under ₹20k spent                 → Improve: price/switch ad + rate-calculator page
//   relevant, no FTR after ₹20k+                              → Lower bid: add the search as its own exact keyword at a
//                                                               20% lower bid (Google bids per keyword, not per search)
// FTR is tracked per keyword (utm_term), not per search, so the FTR shown is the matched keyword's.
import type { LmAnalysis } from './lm';

type Tabs = Record<string, any[]>;
const s = (v: any) => (v === null || v === undefined ? '' : String(v));
const n = (v: any) => { const x = Number(v); return isFinite(x) ? x : 0; };
const low = (v: any) => s(v).trim().toLowerCase();

export type CompAction = 'Block' | 'Move' | 'Improve' | 'Lower bid' | 'Keep';
export type CompSearchRow = {
  term: string; rival: string; campaign: string; adGroup: string; keyword: string; matchType: string; leak: boolean;
  cost: number; clicks: number; signups: number; kwSignups: number; kwFtr: number; action: CompAction; where: string; why: string;
};
export type CompSearches = { rows: CompSearchRow[]; blockCost: number; fixCost: number; leaks: number; days: number; rivals: string[] };

// LM's rivals: shipping aggregators and the couriers sellers compare. Hyperlocal apps (Porter, Borzo, Dunzo) are
// Quick's rivals; for LM those searches are consumers and Wasted spend handles them.
const KNOWN = ['delhivery', 'nimbuspost', 'nimbus post', 'shadowfax', 'ekart', 'e kart', 'amazon shipping', 'shipway', 'ithink', 'i think logistics', 'dtdc', 'blue dart', 'bluedart',
  'xpressbees', 'xpress bees', 'ecom express', 'pickrr', 'clickpost', 'shipyaari', 'vamaship', 'eshipz', 'shipmozo'];
const WRONG = /(login|log in|sign in|signin|track|status|awb|franchise|\bjob|career|salary|vacanc|hiring|customer care|care number|contact|helpline|phone|number|app download|apk|complaint|refund|office|address|near me|kaise|stock|share price)/;
const COMPARE = /(\bvs\b|versus|alternative|compare|comparison|better than|review)/;

export function competitorSearches(tabs: Tabs, a: LmAnalysis, competitors: string[], days: number): CompSearches {
  const t = (k: string) => (Array.isArray(tabs[k]) ? tabs[k] : []);
  const names = Array.from(new Set(KNOWN.concat(competitors.map((c) => low(c))))).filter(Boolean).sort((p, q) => q.length - p.length);
  const pretty: Record<string, string> = {};
  competitors.forEach((c) => { pretty[low(c)] = c; });
  const rivalOf = (term: string) => { const x = names.find((nm) => term.includes(nm)); if (!x) return ''; return pretty[x] || x.replace(/\b\w/g, (m) => m.toUpperCase()); };

  // Sign-ups per search term (only the sign-up action is in this tab).
  const su: Record<string, number> = {};
  t('search_term_conversions_90d').forEach((r) => { const k = `${s(r.campaign)}|${s(r.ad_group)}|${low(r.search_term)}`; su[k] = (su[k] || 0) + n(r.conversions); });
  // FTR per keyword (utm_term) per campaign, BigQuery, 90 days.
  const kw: Record<string, { su: number; ftr: number }> = {};
  t('ftr_terms_90d').forEach((r) => { const k = `${s(r.utm_campaign)}|${low(r.utm_term)}`; const x = kw[k] || (kw[k] = { su: 0, ftr: 0 }); x.su += n(r.signups); x.ftr += n(r.ftr_any); });
  // Fair pay rate = the Non-brand average (FTR ÷ sign-ups).
  const nb = a.campaigns.filter((c) => c.group === 'Non-brand' && c.ftr && c.ftrSignups);
  const nbRate = nb.reduce((z, c) => z + (c.ftrSignups || 0), 0) ? nb.reduce((z, c) => z + (c.ftr || 0), 0) / nb.reduce((z, c) => z + (c.ftrSignups || 0), 0) : 0.02;

  const covered = new Set<string>();
  t('keywords_30d').forEach((r) => { if (!/competitor/i.test(s(r.campaign))) return; const r2 = rivalOf(low(r.keyword).replace(/[\[\]"+]/g, '')); if (r2) covered.add(r2); });
  const acc: Record<string, CompSearchRow> = {};
  t('search_terms_90d').forEach((r) => {
    const term = low(r.search_term); if (!term || /shiprocket|ship rocket/.test(term)) return;
    const rival = rivalOf(term); if (!rival) return;
    const camp = s(r.campaign), ag = s(r.ad_group), kwText = low(r.matched_keyword).replace(/[\[\]"+]/g, '');
    if (rival.toLowerCase().split(' ').some((w) => w.length > 3 && camp.toLowerCase().includes(w))) return;   // the campaign's own theme (SR_Amazon › amazon shipping)
    const k = `${camp}|${ag}|${term}`;
    const x = acc[k] || (acc[k] = { term, rival, campaign: camp, adGroup: ag, keyword: kwText, matchType: s(r.keyword_match_type), leak: !/competitor/i.test(camp), cost: 0, clicks: 0, signups: 0, kwSignups: 0, kwFtr: 0, action: 'Keep', where: '', why: '' });
    x.cost += n(r.cost); x.clicks += n(r.clicks);
  });
  const rows = Object.values(acc).filter((x) => x.cost >= 300).map((x) => {
    x.signups = su[`${x.campaign}|${x.adGroup}|${x.term}`] || 0;
    const kf = kw[`${x.campaign}|${x.keyword}`] || { su: 0, ftr: 0 };
    x.kwSignups = kf.su; x.kwFtr = kf.ftr;
    const at = `${x.campaign} › ${x.adGroup}`;
    const wrong = x.term.match(WRONG);
    if (wrong) { x.action = 'Block'; x.where = `Add “${x.term}” as negative exact in ${at}`; x.why = `Wrong intent: “${wrong[1]}” = someone using ${x.rival} already or looking for a job/office, not a seller switching.`; }
    else if (x.leak && covered.has(x.rival)) { x.action = 'Block'; x.where = `Add “${x.term}” as negative exact in ${at}`; x.why = `Leak: a ${x.rival} search inside ${x.campaign}. Block it here; your Competitors campaign already bids on ${x.rival} with the right ads.`; }
    else if (x.leak) { x.action = 'Move'; x.where = `Add [${x.term}] to the Competitors campaign with a ${x.rival} ad, then block it in ${at}`; x.why = `${x.rival} isn’t in your Competitors campaign yet, so this search lands on ${x.campaign}’s ads. ${Math.round(x.signups)} sign-ups in ${days} days.`; }
    else if (COMPARE.test(x.term) || (kf.su >= 10 && kf.ftr / kf.su >= nbRate * 0.8)) { x.action = 'Keep'; x.where = `No change in ${at}`; x.why = COMPARE.test(x.term) ? 'Comparing before choosing: the searches that switch.' : `Its keyword brings FTR (${Math.round(kf.ftr)} of ${Math.round(kf.su)} sign-ups) at about the Non-brand rate.`; }
    else if (x.cost < 20000) { x.action = 'Improve'; x.where = `Keep it in ${at}: add a price/switch ad and send it to the rate-calculator page; review in 4 weeks`; x.why = `Relevant: ${x.rival} users comparing can switch. ${Math.round(x.signups)} sign-ups, ${kf.ftr ? Math.round(kf.ftr) + ' FTR on its keyword' : 'no FTR yet'}: the ad and page aren’t convincing them yet.`; }
    else { x.action = 'Lower bid'; x.where = `Add [${x.term}] as its own exact keyword in ${at} with a 20% lower bid (other ${x.rival} searches keep today’s bid)`; x.why = `Relevant, but ₹${Math.round(x.cost).toLocaleString('en-IN')} in ${days} days with ${kf.ftr ? 'little' : 'no'} FTR: pay less for it.`; }
    return x;
  }).sort((p, q) => q.cost - p.cost).slice(0, 40);
  return {
    rows,
    blockCost: rows.filter((x) => x.action === 'Block').reduce((z, x) => z + x.cost, 0),
    fixCost: rows.filter((x) => x.action === 'Improve' || x.action === 'Lower bid').reduce((z, x) => z + x.cost, 0),
    leaks: rows.filter((x) => x.action === 'Block' && x.leak).length,
    days,
    rivals: Array.from(new Set(rows.map((x) => x.rival))).slice(0, 6),
  };
}
