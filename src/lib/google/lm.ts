// STARK 2.0 · Shiprocket LM · Google Search intelligence.
// Reads the latest snapshot from the LM Google Ads script and turns it into the sections of the LM Google page.
// Everything here is read-only analysis: it proposes, people decide.

import { ruleIntent, INTENT_INFO, type Intent, type Relevance, type TermIntent } from './intent-rules';

type Row = Record<string, string | number>;
export type Tabs = Record<string, Row[]>;

export const LM_SIGNUP_ACTION = 'New Login Url - OTP Complete 25';

// ---------- rules (all thresholds in one place) ----------
export const LM_RULES = {
  cutMinSpend: 3000,        // a campaign spending this much in 7 days with ≤1 sign-up is a Cut
  costlyRatio: 2,           // cost per sign-up at 2× its group (Brand vs Brand, Non-brand vs Non-brand) is Costly
  costlyMinSpend: 5000,
  ftrMinSpend: 15000,       // judged on paying sellers (FTR) once a campaign spent ₹15,000+ in the FTR window
  utmLostVsOwn: 0.5,        // UTM lost = BigQuery now credits under half the sign-ups it used to, per Google Ads sign-up (same campaign)
  scaleRatio: 0.85,         // cheaper than 85% of its group's cost per sign-up …
  scaleLostBudget: 0.1,     // … and losing 10%+ of searches to budget: give it more
  termMinWaste: 500,        // a search term needs at least ₹500 (90 days) with no sign-ups to be called wasted …
  termMinClicks: 15,        // … at least 15 clicks (enough evidence that it doesn't convert), and still spending in the last 30 days
  termWasteRatio: 1.5,      // … and at least 1.5× its campaign's cost per sign-up
  winnerMinSignups: 5,      // a search term with 5+ sign-ups (90 days) that isn't a keyword yet is a missed winner
  wordMinCost: 3000,        // a word across many searches: flagged at ₹3,000+ (90 days) …
  wordMinTerms: 3,          // … in 3+ different searches …
  wordCostlyRatio: 2,       // … with no sign-ups or 2× the group's cost per sign-up
  keywordMinCost: 1000,     // keywords with a quality problem are listed from ₹1,000 (30 days)
  keywordWaste: 1500,       // keywords with no sign-ups from ₹1,500 (30 days)
  assetMinImpr: 500,        // an ad line needs 500 impressions before STARK rates it
  assetLow: 0.5,            // Low: under half its ad group's sign-up rate for that field
  assetBest: 1.5,           // Best: 1.5× or more
  agMinSpend: 1500,         // ad groups are judged from ₹1,500 (7 days)
  invalidRate: 0.1,         // more than 10% invalid clicks is worth a look
  lpMinCost: 5000,          // landing pages with ₹5,000+ and no conversions (30 days)
};

// Searches that are almost never a new seller: listed so they can be blocked as negatives.
export const INTENTS: { name: string; why: string; re: RegExp }[] = [
  { name: 'Jobs & franchise', why: 'People looking for a job or a delivery franchise, not a shipping tool.',
    re: /\b(jobs?|vacanc\w*|hiring|careers?|salary|naukri|recruit\w*|franchise|delivery boy|work from home|part time)\b/i },
  { name: 'Login (existing users)', why: 'People trying to log in to an existing account (often a competitor’s).',
    re: /\b(log ?in|sign ?in|signin)\b/i },
  { name: 'Tracking & customer care', why: 'People tracking a parcel or looking for a helpline.',
    re: /\b(tracking|track my|track order|status|customer care|care number|contact number|phone number|helpline|toll free|complaint|refund)\b/i },
  { name: 'Information only', why: 'People reading about a topic, not ready to sign up.',
    re: /\b(meaning|what is|wikipedia|definition|pdf|ppt|course)\b/i },
  { name: 'Rate calculator (mostly existing users)', why: 'Calculator searches are often existing sellers checking rates.',
    re: /\b(calculator)\b/i },
];

// Competitor names, used to spot competitor searches inside non-competitor campaigns.
export const COMPETITOR_NAMES = ['delhivery', 'dtdc', 'blue dart', 'bluedart', 'ekart', 'shadowfax', 'xpressbees', 'porter',
  'nimbuspost', 'nimbus post', 'shipway', 'ithink', 'shipdelight', 'pickrr', 'clickpost', 'india post', 'speed post',
  'professional courier', 'trackon', 'ecom express', 'dunzo', 'borzo', 'wefast', 'we fast', 'smartr', 'shypmax', 'easyship',
  'shiprazor', 'vamaship', 'eshipz', 'zipship', 'goswift', 'amazon shipping', 'gati', 'safexpress'];

// ---------- helpers ----------
const n = (v: any) => { const x = Number(v); return isFinite(x) ? x : 0; };

// "BigQuery credits 82 sign-ups for 342 in Google Ads over the last 4 weeks (0.24 each), down from 1.10 each before"
function utmLostText(u: LmUtm): string {
  const d = (w: string) => new Date(w + 'T00:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  if (u.status === 'fewer') return `BigQuery sign-ups fell to ${Math.round(u.utmSignups)} for ${Math.round(u.adsSignups)} in Google Ads over the last 4 weeks (${(u.capture || 0).toFixed(2)} each, was ${(u.baseCapture || 0).toFixed(2)})${u.since ? ` from the week of ${d(u.since)}` : ''}, but FTR held (${(u.ftrPerWeek || 0).toFixed(1)} a week vs ${(u.ftrPerWeekBefore || 0).toFixed(1)} before): non-paying sign-ups stopped, the UTM still works`;
  if (u.status === 'none') return `Google Ads counted ${Math.round(u.adsSignups)} sign-ups in the last 4 weeks but BigQuery credits none to this campaign${u.since ? ` (since ${d(u.since)})` : ''}`;
  return `BigQuery credits ${Math.round(u.utmSignups)} sign-ups for ${Math.round(u.adsSignups)} in Google Ads over the last 4 weeks (${(u.capture || 0).toFixed(2)} each), down from ${(u.baseCapture || 0).toFixed(2)} each in the 12 weeks before${u.since ? `, since the week of ${d(u.since)}` : ''}`;
}

// The team's CHANNEL labels from BigQuery → names used in STARK.
function teamChannel(c: string): string {
  const k = c.trim().toLowerCase();
  const map: Record<string, string> = {
    android: 'Android app (no UTM)', ios: 'iOS app (no UTM)', direct: 'Direct', seo: 'SEO', 'other organic': 'Other organic', organic: 'Other organic',
    shopify: 'Shopify app', affiliate: 'Affiliates', bing: 'Bing Ads', fb_new: 'Meta Ads', fb_remarketing: 'Meta Ads', gptads: 'ChatGPT Ads',
    postship: 'Tracking pages (Postship)', 'channel partner': 'Partners & referrals', 'refer-n-earn': 'Partners & referrals', '': 'Unknown',
  };
  return map[k] || 'Other';
}

// Sign-up (register) UTM source/medium → channel, as seen in the BigQuery data.
function ftrChannel(src: string, med: string): string {
  if (src === 'google') return 'Google Ads';
  if (src === 'facebook' || src === 'instagram' || src === 'meta' || src === 'fb' || src === 'ig') return 'Meta Ads';
  if (src === 'bing') return 'Bing Ads';
  if (src === 'chatgpt_ads') return 'ChatGPT Ads';
  if (med === 'affiliate' || src === 'optimisemedia') return 'Affiliates';
  if (src === 'chatgpt.com' || src === 'perplexity' || src === 'gemini') return 'AI chat (unpaid)';
  if (src === 'organic' || src === 'organicuser' || src === 'seo' || src === 'sr-blog') return 'Organic / no UTM (app, direct, SEO)';
  if (src === 'shopify') return 'Shopify app';
  if (src === 'channel_partner' || src === 'refer-n-earn') return 'Partners & referrals';
  if (src === 'postship') return 'Tracking pages (Postship)';
  if (src.indexOf('email') >= 0 || med === 'emails') return 'Email';
  if (!src) return 'Unknown';
  return 'Other';
}
const s = (v: any) => (v === null || v === undefined ? '' : String(v));
const low = (v: any) => s(v).trim().toLowerCase();
const key = (...p: any[]) => p.map(s).join('\u0001');
const safeDiv = (a: number, b: number) => (b > 0 ? a / b : null);
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (iso: string, k: number) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + k); return ymd(d); };
const dateOf = (v: any) => s(v).slice(0, 10);
const num0 = (v: number) => Math.round(v).toLocaleString('en-IN');
const inr0 = (v: number) => '₹' + num0(v);

export type Group = 'Brand' | 'Non-brand' | 'Competitor' | 'PMax' | 'App' | 'Display' | 'Other';
export const WEB_GROUPS: Group[] = ['Brand', 'Non-brand', 'Competitor', 'PMax'];

export const signupsCount = (intent: Intent | null) => !intent || INTENT_INFO[intent].signupsCount;

export function groupOf(name: string, channel: string): Group {
  const c = channel.toUpperCase();
  if (c === 'MULTI_CHANNEL') return 'App';
  if (c === 'DISPLAY') return 'Display';
  if (c === 'PERFORMANCE_MAX') return 'PMax';
  if (c === 'SEARCH') {
    if (/brand/i.test(name)) return 'Brand';
    if (/competitor/i.test(name)) return 'Competitor';
    return 'Non-brand';
  }
  return 'Other';
}

// ---------- output types ----------
export type CampaignVerdict = 'Scale' | 'Keep' | 'Watch' | 'Costly' | 'Cut' | 'Check tracking';
export type LmCampaign = {
  name: string; group: Group; channel: string;
  spend: number; signups: number; conversions: number; cps: number | null;
  prevSpend: number; prevSignups: number; prevCps: number | null;
  groupCps: number | null; ratio: number | null;
  budget: number | null; impressionShare: number | null; lostBudget: number | null; lostRank: number | null;
  bidding: string; searchPartners: boolean;
  // First recharge (from BigQuery), "FTR AM" like the Metabase report: first recharges that happened in the FTR window,
  // credited to the sign-up UTM campaign whatever the sign-up date. newFtr = sign-ups in the window who recharged within 7 days.
  ftrSignups: number; ftr: number | null; newFtr: number | null; ftrSpend: number; costPerFtr: number | null; ftrRate: number | null;
  verdict: CampaignVerdict; why: string; otherConversions: { action: string; conversions: number }[];
  judgedOn: 'ftr' | 'signups'; excessWeek: number; groupCostPerFtr: number | null;
  // UTM health: can this campaign's FTR (and keyword FTR) be trusted?
  utm: LmUtm;
};
export type LmUtm = {
  // Each campaign is compared with ITS OWN past, never with other campaigns: website and app landing pages naturally
  // give different BigQuery-to-Google ratios. UTM lost = sign-ups still counted by Google Ads, but BigQuery credits
  // far fewer of them to the campaign than it used to (so its first recharges are undercounted too).
  adsSignups: number;            // Google Ads sign-ups, last 4 complete weeks
  utmSignups: number;            // BigQuery sign-ups with this campaign's UTM, same weeks
  capture: number | null;        // utmSignups ÷ adsSignups (last 4 weeks)
  baseCapture: number | null;    // the same ratio in the 12 weeks before
  vsTypical: number | null;      // capture ÷ baseCapture (this campaign vs its own past)
  since: string | null;          // first week (Monday) of the drop
  status: 'ok' | 'low' | 'none' | 'high' | 'unknown' | 'fewer';   // fewer = BigQuery sign-ups fell but payers held: non-paying sign-ups stopped, UTM still works
  ftrPerWeek: number | null;     // first recharges credited to the campaign per week, last 4 weeks (bq_signups_weekly ftr_am)
  ftrPerWeekBefore: number | null; // the same in the 12 weeks before
  termPct: number | null;        // share of 90-day UTM sign-ups with a real keyword in utm_term
  termIssue: string | null;      // e.g. 'utm_term is fixed to "Keyword"'
  keywordFtrOk: boolean;         // keyword-level FTR can be used for this campaign
  currentUtm: string | null;     // UTMs now on the highest-spend ad URL (+ campaign URL suffix); null = ads not in the report
  fixUtm: string | null;         // the corrected UTMs STARK would set (null = can't be fixed by URL)
  fixNote: string | null;        // why it can't be fixed by URL
};
export type LmAdGroup = { campaign: string; name: string; spend: number; signups: number; cps: number | null; verdict: 'Best' | 'Keep' | 'Costly' | 'No sign-ups' | 'Too early'; why: string };
export type LmTerm = { campaign: string; adGroup: string; term: string; keyword: string; matchType: string; cost: number; clicks: number; signups: number; cps: number | null; campaignCps: number | null; recentCost: number; recentClicks: number; intent: Intent | null; relevance: Relevance | null };
// campaigns[].inKeywords: the word is part of an enabled keyword in that campaign, so a negative would block your own keyword.
// campaigns[].protected: a high/medium-intent search in that campaign contains the word, so blocking it would block good searches.
export type LmWord = { word: string; cost: number; signups: number; cps: number | null; expectedCps: number | null; terms: number; examples: string[]; campaigns: { name: string; cost: number; signups: number; inKeywords: boolean; protected: boolean }[] };
export type LmIntentGroup = { intent: Intent | 'unlabelled'; label: string; relevance: Relevance | null; about: string; terms: number; cost: number; signups: number; cps: number | null; top: LmTerm[] };
export type LmIntent = { name: string; why: string; cost: number; signups: number; cps: number | null; terms: LmTerm[] };
export type LmWinner = { term: string; campaign: string; adGroup: string; signups: number; cost: number; cps: number | null; campaignCps: number | null; matchedKeyword: string };
export type LmKeyword = {
  campaign: string; adGroup: string; keyword: string; matchType: string; qs: number | null;
  adRelevance: string; expectedCtr: string; landingPage: string;
  cost: number; clicks: number; signups: number; cps: number | null;
  impressionShare: number | null; lostRank: number | null; fix?: string;
};
export type LmDuplicate = { keyword: string; matchType: string; copies: { campaign: string; adGroup: string; cost: number; signups: number; cps: number | null }[]; excess: number };
export type LmCompetitorSearch = { name: string; cost: number; signups: number; cps: number | null; inCompetitorCampaigns: number; inOtherCampaigns: number; campaigns: string[] };
export type LmAsset = { id: string; campaign: string; adGroup: string; field: string; text: string; impressions: number; clicks: number; conversions: number; rate: number; ratio: number | null; rating: 'Best' | 'Good' | 'Low' | 'Too early' };
export type LmAdGroupCopy = { campaign: string; adGroup: string; low: LmAsset[]; best: LmAsset[]; cost: number };
export type LmAd = { campaign: string; adGroup: string; adId: string; strength: string; cost: number; conversions: number; headlines: number; descriptions: number; finalUrl: string };
export type LmShare = { group: Group; spend: number; impressionShare: number | null; lostBudget: number | null; lostRank: number | null };
export type LmMove = { from: string; to: string; amount: number; fromCps: number | null; toCps: number | null; extraSignups: number };
export type LmFix = { section: SectionKey; title: string; detail: string; perWeek: number; kind: 'save' | 'grow' | 'fix' };
export type LmFixProposal = { campaign: string; kind: 'utm'; oldValue: string; newValue: string; reason: string };
export type LmCheck = { title: string; status: 'ok' | 'warn' | 'bad'; detail: string; rows?: { label: string; value: string; fix?: LmFixProposal; note?: string }[] };
export type SectionKey = 'overview' | 'impact' | 'campaigns' | 'keywords' | 'copy' | 'competitors' | 'budget' | 'landing' | 'opportunities' | 'utm' | 'tracking';

export type LmAnalysis = {
  range: { start: string; end: string; prevStart: string; prevEnd: string; detailDays: number; termDays: number; hasRecent: boolean; hasFtr: boolean; ftrStart: string; ftrEnd: string };
  totals: { spend: number; signups: number; cps: number | null; prevSpend: number; prevSignups: number; prevCps: number | null; appSpend: number; ftr: number; newFtr: number; ftrSpend: number; ftrSignups: number; costPerFtr: number | null; ftrRate: number | null };
  utmSummary: { median: number | null; low: number; none: number; high: number; keywordOk: number; keywordBad: number; spendLow: number };
  ftrChannels: { channel: string; signups: number; ftr: number; newFtr: number; share: number }[];
  mix: { group: Group; spend: number; share: number; signups: number; cps: number | null; campaigns: number; ftr: number; costPerFtr: number | null; ftrRate: number | null }[];
  campaigns: LmCampaign[];
  adGroups: Record<string, LmAdGroup[]>;
  terms: { wasted: LmTerm[]; wastedCost: number; words: LmWord[]; intents: LmIntent[]; winners: LmWinner[]; potential: LmTerm[]; byIntent: LmIntentGroup[]; labelled: boolean; unlabelledCost: number; covered: number; termSpend: number };
  keywords: { lowQuality: LmKeyword[]; notRelevant: LmKeyword[]; noSignups: LmKeyword[]; duplicates: LmDuplicate[]; priority: LmKeyword[]; count: number; spend: number };
  copy: { adGroups: LmAdGroupCopy[]; weakAds: LmAd[]; counts: Record<string, number>; strength: Record<string, number> };
  competitors: { share: LmShare[]; searches: LmCompetitorSearch[]; auctions: Row[]; auctionWeek: string };
  budget: { takeFrom: { campaign: string; amount: number; why: string }[]; giveTo: { campaign: string; amount: number; cps: number | null; lostBudget: number | null; extraSignups: number }[]; moves: LmMove[]; freed: number; extraSignups: number; brandCapped: LmCampaign[] };
  tracking: LmCheck[];
  fixes: LmFix[];
  counts: Record<SectionKey, number>;
  atStake: number;
};

// ---------- ad lines ----------
// Google no longer rates single ad lines through the API, so STARK rates each line against the other lines
// of the same field in the same ad group: sign-ups (conversions) per 1,000 impressions.
const hashId = (txt: string) => { let h = 5381; for (let i = 0; i < txt.length; i++) h = ((h * 33) ^ txt.charCodeAt(i)) >>> 0; return h.toString(36); };
export function rateLmAssets(tabs: Tabs): LmAsset[] {
  const R = LM_RULES;
  const assets = (tabs['ad_assets_30d'] || []).filter((r) => s(r.enabled) !== 'no');
  const agField: Record<string, { impr: number; conv: number }> = {};
  assets.forEach((r) => { const k = key(r.campaign, r.ad_group, r.field); const x = agField[k] || (agField[k] = { impr: 0, conv: 0 }); x.impr += n(r.impressions); x.conv += n(r.conversions); });
  const assetMerge: Record<string, LmAsset> = {};
  assets.forEach((r) => {
    const k = key(r.campaign, r.ad_group, r.field, low(r.text));
    const x = assetMerge[k] || (assetMerge[k] = { id: hashId(s(r.field) + ' ' + low(r.text)), campaign: s(r.campaign), adGroup: s(r.ad_group), field: s(r.field), text: s(r.text), impressions: 0, clicks: 0, conversions: 0, rate: 0, ratio: null, rating: 'Too early' });
    x.impressions += n(r.impressions); x.clicks += n(r.clicks); x.conversions += n(r.conversions);
  });
  return Object.keys(assetMerge).map((k) => assetMerge[k]).map((a) => {
    const g = agField[key(a.campaign, a.adGroup, a.field)];
    const avg = g && g.impr ? g.conv / g.impr : 0;
    a.rate = a.impressions ? (a.conversions / a.impressions) * 1000 : 0;
    a.ratio = avg > 0 && a.impressions ? (a.conversions / a.impressions) / avg : null;
    const expected = avg * a.impressions; // sign-ups this line would have had at the ad group's average
    if (a.impressions < R.assetMinImpr || expected < 2 || a.ratio === null) a.rating = 'Too early';
    else if (a.ratio <= R.assetLow) a.rating = 'Low';
    else if (a.ratio >= R.assetBest && a.conversions >= 3) a.rating = 'Best';
    else a.rating = 'Good';
    return a;
  });
}

// ---------- main ----------
// intents: stored intent labels per search text (from Claude); fixed rules fill the rest.
export function analyzeLm(tabs: Tabs, signupAction: string = LM_SIGNUP_ACTION, labels: Record<string, TermIntent> = {}): LmAnalysis {
  const R = LM_RULES;
  const t = (name: string) => tabs[name] || [];
  const isSignup = (a: any) => low(a) === low(signupAction);

  // Date windows: last 7 complete days and the 7 before.
  const days = t('campaigns_daily').map((r) => dateOf(r.date)).filter(Boolean).sort();
  const end = days.length ? days[days.length - 1] : ymd(new Date());
  const start = addDays(end, -6);
  const prevEnd = addDays(end, -7);
  const prevStart = addDays(end, -13);
  const inCur = (d: string) => d >= start && d <= end;
  const inPrev = (d: string) => d >= prevStart && d <= prevEnd;

  // ----- campaigns -----
  const settings: Record<string, Row> = {};
  t('campaign_settings').forEach((r) => { settings[s(r.campaign)] = r; });

  type Acc = { name: string; channel: string; spend: number; conv: number; signups: number; signupsAll: number; pSpend: number; pSignups: number; other: Record<string, number> };
  const acc: Record<string, Acc> = {};
  const get = (name: string, channel?: string) => {
    if (!acc[name]) acc[name] = { name, channel: channel || s(settings[name] && settings[name].channel), spend: 0, conv: 0, signups: 0, signupsAll: 0, pSpend: 0, pSignups: 0, other: {} };
    if (channel && !acc[name].channel) acc[name].channel = channel;
    return acc[name];
  };
  t('campaigns_daily').forEach((r) => {
    const d = dateOf(r.date);
    const a = get(s(r.campaign), s(r.channel));
    if (inCur(d)) { a.spend += n(r.cost); a.conv += n(r.conversions); }
    else if (inPrev(d)) a.pSpend += n(r.cost);
  });
  t('conversions_daily').forEach((r) => {
    const d = dateOf(r.date);
    const name = s(r.campaign);
    if (!acc[name]) return;
    if (isSignup(r.conversion_action)) {
      if (inCur(d)) { acc[name].signups += n(r.conversions); acc[name].signupsAll += n(r.all_conversions); }
      else if (inPrev(d)) acc[name].pSignups += n(r.conversions);
    } else if (inCur(d) && n(r.conversions) > 0) {
      const o = acc[name].other;
      o[s(r.conversion_action)] = (o[s(r.conversion_action)] || 0) + n(r.conversions);
    }
  });

  // Impression share (7 days), weighted by each day's spend share is not available: plain average of days with data.
  const isAcc: Record<string, { is: number; lb: number; lr: number; k: number }> = {};
  t('impression_share_daily').forEach((r) => {
    if (!inCur(dateOf(r.date))) return;
    const c = s(r.campaign);
    const x = isAcc[c] || (isAcc[c] = { is: 0, lb: 0, lr: 0, k: 0 });
    x.is += n(r.impression_share); x.lb += n(r.lost_to_budget); x.lr += n(r.lost_to_rank); x.k += 1;
  });

  // ----- first recharge (FTR) from BigQuery -----
  // FTR AM (same as the Metabase report): first recharges that happened in the window, credited to the seller's
  // sign-up (register) UTM campaign, whenever they signed up. Window: the latest 28 days that BigQuery has.
  const ftrRows = t('ftr_daily');
  const hasFtr = ftrRows.length > 0;
  let ftrMax = '';
  ftrRows.forEach((r) => { const d = dateOf(r.day); if (n(r.ftr_am) > 0 && d > ftrMax) ftrMax = d; });
  const ftrEnd = ftrMax && ftrMax < end ? ftrMax : end, ftrStart = addDays(ftrEnd, -27);
  const inFtr = (d: string) => d >= ftrStart && d <= ftrEnd;
  const ftrAcc: Record<string, { signups: number; ftr: number; newFtr: number }> = {};
  const chAcc: Record<string, { signups: number; ftr: number; newFtr: number }> = {};
  const teamCh = t('ftr_channels_daily').length > 0;
  ftrRows.forEach((r) => {
    if (!inFtr(dateOf(r.day))) return;
    let ch = ftrChannel(low(r.utm_source), low(r.utm_medium));
    if (ch === 'Google Ads') ch = acc[s(r.utm_campaign)] ? 'Google Ads (this account)' : 'Google Ads (other accounts)';
    // With the team's CHANNEL labels (ftr_channels_daily), only Google rows come from here; the rest come from there.
    if (!teamCh || ch.indexOf('Google Ads') === 0) {
      const c = chAcc[ch] || (chAcc[ch] = { signups: 0, ftr: 0, newFtr: 0 });
      c.signups += n(r.signups); c.ftr += n(r.ftr_am); c.newFtr += n(r.ftr_7d);
    }
    if (ch !== 'Google Ads (this account)') return;
    const x = ftrAcc[s(r.utm_campaign)] || (ftrAcc[s(r.utm_campaign)] = { signups: 0, ftr: 0, newFtr: 0 });
    x.signups += n(r.signups); x.ftr += n(r.ftr_am); x.newFtr += n(r.ftr_7d);
  });
  // Google Ads sign-ups in the same window, to check how many reach BigQuery with the campaign's UTM.
  const adsFtrSu: Record<string, number> = {};
  t('conversions_daily').forEach((r) => { if (isSignup(r.conversion_action) && inFtr(dateOf(r.date))) adsFtrSu[s(r.campaign)] = (adsFtrSu[s(r.campaign)] || 0) + n(r.conversions); });
  // Keyword quality of utm_term per campaign (90 days, from BigQuery).
  const termQ: Record<string, { su: number; real: number; distinct: number; top: string; topShare: number }> = {};
  t('utm_quality_90d').forEach((r) => { const su = n(r.signups); termQ[s(r.utm_campaign)] = { su, real: n(r.real_term), distinct: n(r.distinct_terms), top: s(r.top_term), topShare: su ? n(r.top_term_signups) / su : 0 }; });
  const hasTermQ = t('utm_quality_90d').length > 0;
  // utm_term as written in the ads' final URLs (30 days, by spend).
  const urlTerm: Record<string, Record<string, number>> = {};
  t('ads_30d').forEach((r) => {
    const u = s(r.final_url); if (!u) return;
    const m = u.match(/[?&]utm_term=([^&#]*)/i);
    const v = m ? decodeURIComponent(m[1].replace(/\+/g, ' ')) : '(missing)';
    const x = urlTerm[s(r.campaign)] || (urlTerm[s(r.campaign)] = {});
    x[v] = (x[v] || 0) + n(r.cost) + 0.01;
  });
  const topUrlTerm = (c: string) => { const x = urlTerm[c]; if (!x) return null; return Object.keys(x).sort((a, b) => x[b] - x[a])[0]; };
  // Full UTM set now in use per campaign: the highest-spend ad URL's utm_* params, overridden by the campaign URL suffix.
  const UTM_ORDER = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'];
  const utmParams = (q: string) => { const o: Record<string, string> = {}; q.split('&').forEach((x) => { const i = x.indexOf('='); if (i > 0) { const k = x.slice(0, i).toLowerCase(); if (UTM_ORDER.indexOf(k) >= 0) { let v = x.slice(i + 1); try { v = decodeURIComponent(v.replace(/\+/g, ' ')); } catch {} o[k] = v; } } }); return o; };
  const topUrl: Record<string, { url: string; cost: number }> = {};
  t('ads_30d').forEach((r) => { const u = s(r.final_url), c = s(r.campaign); if (!u) return; const cost = n(r.cost); if (!topUrl[c] || cost > topUrl[c].cost) topUrl[c] = { url: u, cost }; });
  const suffixOf: Record<string, string> = {};
  t('campaign_urls').forEach((r) => { suffixOf[s(r.campaign)] = s(r.final_url_suffix); });
  const utmNow = (c: string): Record<string, string> | null => {
    if (!topUrl[c] && !suffixOf[c]) return null;
    const q = topUrl[c] ? (topUrl[c].url.split('#')[0].split('?')[1] || '') : '';
    return { ...utmParams(q), ...utmParams(suffixOf[c] || '') };
  };
  const utmString = (o: Record<string, string>) => UTM_ORDER.filter((k) => o[k]).map((k) => `${k}=${o[k]}`).join('&');
  const okVal = (v: string) => !!v && !/[\s"'<>]/.test(v) && v.length <= 120;
  // Non-Google sellers by the team's own CHANNEL label (same split as the Metabase reports): Android app, iOS app,
  // Direct, SEO, Other organic, Meta, Bing, Affiliates… Google stays split by account from the UTM above.
  if (teamCh) t('ftr_channels_daily').forEach((r) => {
    if (!inFtr(dateOf(r.day))) return;
    const raw = s(r.channel);
    if (/^google/i.test(raw) || low(r.utm_source) === 'google') return;
    const ch = teamChannel(raw);
    const c = chAcc[ch] || (chAcc[ch] = { signups: 0, ftr: 0, newFtr: 0 });
    c.signups += n(r.signups); c.ftr += n(r.ftr_am); c.newFtr += n(r.ftr_7d);
  });
  const chTotal = Object.keys(chAcc).reduce((z, k) => z + chAcc[k].ftr, 0);
  const ftrChannels = Object.keys(chAcc).map((k) => ({ channel: k, signups: chAcc[k].signups, ftr: chAcc[k].ftr, newFtr: chAcc[k].newFtr, share: chTotal ? chAcc[k].ftr / chTotal : 0 }))
    .filter((c) => c.ftr > 0 || c.signups > 0).sort((a, b) => b.ftr - a.ftr || b.signups - a.signups);
  const ftrSpend: Record<string, number> = {};
  t('campaigns_daily').forEach((r) => { if (inFtr(dateOf(r.date))) ftrSpend[s(r.campaign)] = (ftrSpend[s(r.campaign)] || 0) + n(r.cost); });

  const list = Object.keys(acc).map((k) => acc[k]).filter((a) => a.spend > 0);
  const groupTotals: Record<string, { spend: number; signups: number; campaigns: number }> = {};
  list.forEach((a) => {
    const g = groupOf(a.name, a.channel);
    const x = groupTotals[g] || (groupTotals[g] = { spend: 0, signups: 0, campaigns: 0 });
    x.spend += a.spend; x.signups += a.signups; x.campaigns += 1;
  });
  const groupCps = (g: Group) => { const x = groupTotals[g]; return x ? safeDiv(x.spend, x.signups) : null; };

  // Cost per FTR per group, for judging each campaign against its own group on paying sellers.
  const ftrDays = Math.round((Date.parse(ftrEnd + 'T00:00:00Z') - Date.parse(ftrStart + 'T00:00:00Z')) / 86400000) + 1;
  const gFtrAcc: Record<string, { spend: number; ftr: number }> = {};
  list.forEach((a) => {
    const g = groupOf(a.name, a.channel);
    const x = gFtrAcc[g] || (gFtrAcc[g] = { spend: 0, ftr: 0 });
    x.spend += ftrSpend[a.name] || 0; x.ftr += ftrAcc[a.name] ? ftrAcc[a.name].ftr : 0;
  });
  const groupFtrCost = (g: Group) => (gFtrAcc[g] && gFtrAcc[g].ftr > 0 ? gFtrAcc[g].spend / gFtrAcc[g].ftr : null);
  // Sign-up → FTR rate across web campaigns: how many paying sellers a campaign's sign-ups would normally bring.
  let webSu = 0, webF = 0;
  list.forEach((a) => { if (WEB_GROUPS.indexOf(groupOf(a.name, a.channel)) >= 0 && ftrAcc[a.name]) { webSu += ftrAcc[a.name].signups; webF += ftrAcc[a.name].ftr; } });
  const webFtrRate = webSu > 0 ? webF / webSu : 0;
  // UTM health per campaign, from weekly sign-ups: Google Ads (signups_weekly) vs BigQuery with the campaign's UTM
  // (bq_signups_weekly), 16 complete weeks. Compared with the campaign's own past only.
  const wAds: Record<string, Record<string, number>> = {}, wBq: Record<string, Record<string, number>> = {};
  const weekSet: Record<string, boolean> = {};
  t('signups_weekly').forEach((r) => { const w = dateOf(r.week), c = s(r.campaign); const m = wAds[c] || (wAds[c] = {}); m[w] = (m[w] || 0) + n(r.signups); weekSet[w] = true; });
  let bqLast = '';
  const wFtr: Record<string, Record<string, number>> = {};
  let hasWeeklyFtr = false;
  t('bq_signups_weekly').forEach((r) => {
    const w = dateOf(r.week), c = s(r.utm_campaign); const m = wBq[c] || (wBq[c] = {}); m[w] = (m[w] || 0) + n(r.signups); if (w > bqLast) bqLast = w;
    if (r.ftr_am !== undefined && r.ftr_am !== '') { hasWeeklyFtr = true; const f = wFtr[c] || (wFtr[c] = {}); f[w] = (f[w] || 0) + n(r.ftr_am); }
  });
  const hasWeekly = t('signups_weekly').length > 0 && t('bq_signups_weekly').length > 0;
  // A week counts once it is over in both sources (BigQuery may lag a day or two).
  const lastFull = ftrMax && ftrMax < end ? ftrMax : end;
  const utmWeeks = Object.keys(weekSet).filter((w) => addDays(w, 6) <= lastFull && w <= bqLast).sort().slice(-16);
  const recentW = utmWeeks.slice(-4), baseW = utmWeeks.slice(0, -4);
  const sumW = (m: Record<string, number> | undefined, ws: string[]) => ws.reduce((z, w) => z + ((m && m[w]) || 0), 0);
  const utmOf = (name: string, g: Group): LmUtm => {
    const A = wAds[name], B = wBq[name];
    const ad = sumW(A, recentW), us = sumW(B, recentW), adB = sumW(A, baseW), usB = sumW(B, baseW);
    const capture = ad > 0 ? us / ad : null, baseCapture = adB > 0 ? usB / adB : null;
    const vs = capture !== null && baseCapture ? capture / baseCapture : null;
    let status: LmUtm['status'] = 'unknown', since: string | null = null;
    if (hasWeekly && ad >= 30) {
      if (us === 0) status = 'none';
      else if (adB >= 40 && usB > 0 && vs !== null) status = vs < R.utmLostVsOwn ? 'low' : 'ok';
    }
    // Payer check: if the UTM were really lost, the campaign's first recharges would fall too. If they held while
    // BigQuery sign-ups fell, the sign-ups that disappeared were non-paying ones (junk, duplicates, a stricter sign-up
    // step), and the UTM still works.
    const F = wFtr[name];
    const fNow = hasWeeklyFtr && recentW.length ? sumW(F, recentW) / recentW.length : null, fBefore = hasWeeklyFtr && baseW.length ? sumW(F, baseW) / baseW.length : null;
    if (status === 'low' && fNow !== null && fBefore !== null && fBefore >= 2 && fNow >= fBefore * 0.7) status = 'fewer';
    if (status === 'low' || status === 'none' || status === 'fewer') {
      // Earliest week from which every week stays well under the campaign's old ratio.
      for (let k = utmWeeks.length - 1; k >= 0; k--) {
        const w = utmWeeks[k], a1 = (A && A[w]) || 0, b1 = (B && B[w]) || 0;
        if (a1 >= 5 && baseCapture && b1 / a1 < 0.6 * baseCapture) since = w; else if (a1 >= 5) break;
      }
    }
    const q = termQ[name];
    const termPct = q && q.su ? q.real / q.su : null;
    const ut = topUrlTerm(name);
    let termIssue: string | null = null;
    if (g === 'PMax') termIssue = 'Performance Max has no keywords';
    else if (ut && ut !== '(missing)' && ut.indexOf('{') < 0) termIssue = `utm_term is fixed to "${ut}" in the ad URLs, not {keyword}`;
    else if (ut === '(missing)') termIssue = 'utm_term is missing from the ad URLs';
    else if (q && q.su >= 30 && q.distinct <= 2 && q.topShare >= 0.5) termIssue = `every sign-up has the same utm_term "${q.top}"`;
    else if (termPct !== null && q && q.su >= 30 && termPct < 0.8) termIssue = `only ${Math.round(termPct * 100)}% of sign-ups carry a real keyword${q.top ? ` (most common: "${q.top}")` : ''}`;
    // The fix: keep what's right, set the standard values for what's missing or wrong, and utm_term={keyword}.
    const now = utmNow(name);
    let fixUtm: string | null = null, fixNote: string | null = null;
    if (termIssue && g !== 'PMax') {
      if (now && now.utm_term && now.utm_term.toLowerCase() === '{keyword}') fixNote = 'The ad URLs already use {keyword}. AI Max matches without a keyword leave it unfilled, so this can’t be fixed by URL.';
      else {
        // Only utm_term changes. utm_source, utm_medium, utm_campaign and utm_content keep their exact current values
        // (BigQuery and the Metabase reports group by them), even if they look non-standard.
        const want: Record<string, string> = { ...(now || {}) };
        Object.keys(want).forEach((k) => { want[k] = want[k].replace(/ /g, '%20'); });
        want.utm_term = '{keyword}';
        fixUtm = now ? utmString(want) : 'utm_term={keyword}';
        if (now && now.utm_campaign !== undefined && now.utm_campaign !== name) fixNote = `Note: utm_campaign is “${now.utm_campaign}”, not the campaign name. STARK leaves it as it is; change it by hand only if you mean to.`;
        else if (now && !now.utm_campaign) fixNote = 'Note: these ads carry no utm_campaign. STARK leaves that as it is; add it by hand only if you mean to.';
      }
    }
    return { adsSignups: ad, utmSignups: us, capture, baseCapture, vsTypical: vs, since, status, ftrPerWeek: fNow, ftrPerWeekBefore: fBefore, termPct, termIssue, keywordFtrOk: hasTermQ && !termIssue && termPct !== null && termPct >= 0.8 && status === 'ok',
      currentUtm: now ? utmString(now) || '(no UTMs)' : null, fixUtm, fixNote };
  };

  const campaigns: LmCampaign[] = list.map((a) => {
    const g = groupOf(a.name, a.channel);
    const st = settings[a.name] || {};
    const sh = isAcc[a.name];
    const cps = safeDiv(a.spend, a.signups);
    const gc = groupCps(g);
    const ratio = cps !== null && gc ? cps / gc : null;
    const lostBudget = sh ? sh.lb / sh.k : null;
    const other = Object.keys(a.other).map((k) => ({ action: k, conversions: a.other[k] })).sort((x, y) => y.conversions - x.conversions);
    const otherTotal = other.reduce((z, o) => z + o.conversions, 0);
    let verdict: CampaignVerdict = 'Keep';
    let why = 'In line with its group.';
    const web = WEB_GROUPS.indexOf(g) >= 0;
    if (!web) { verdict = 'Keep'; why = g === 'App' ? 'App campaign: judged on app sign-ups in the app view, not here.' : 'Not a web sign-up campaign.'; }
    else if (a.signups < 1 && a.signupsAll >= 5 && a.spend >= 1000) {
      // 23 Dec: e.g. SR_NB_Shipping_AI_Max — sign-ups happen (all conversions) but the campaign's own goals leave the action out.
      verdict = 'Check tracking';
      why = `Google sees ${Math.round(a.signupsAll).toLocaleString('en-IN')} sign-ups here but counts 0 as conversions: this campaign's goals leave out the sign-up action, so Smart Bidding doesn't aim for sign-ups${otherTotal > 0 ? ` (it counts ${Math.round(otherTotal).toLocaleString('en-IN')} "${other[0].action}" instead)` : ''}. Add the Sign-ups goal in the campaign's settings, unless this is on purpose.`;
    }
    else if (otherTotal > Math.max(5, a.signups * 0.5) && otherTotal > a.signups) {
      verdict = 'Check tracking';
      why = `Counts ${Math.round(otherTotal).toLocaleString('en-IN')} "${other[0].action}" conversions vs ${Math.round(a.signups)} sign-ups, so Google bids for that, not sign-ups. Fine only if that is the goal on purpose.`;
    } else if (a.spend >= R.cutMinSpend && a.signups <= 1) {
      verdict = 'Cut'; why = `₹${Math.round(a.spend).toLocaleString('en-IN')} in 7 days for ${a.signups < 0.5 ? 'no' : '1'} sign-up.`;
    } else if (ratio !== null && ratio >= R.costlyRatio && a.spend >= R.costlyMinSpend) {
      verdict = 'Costly'; why = `${ratio.toFixed(1)}× the ${g} cost per sign-up.`;
    } else if (ratio !== null && ratio <= R.scaleRatio && lostBudget !== null && lostBudget >= R.scaleLostBudget) {
      verdict = 'Scale'; why = `Cheaper than the ${g} average and losing ${Math.round(lostBudget * 100)}% of searches to budget.`;
    } else if (ratio !== null && ratio >= 1.4) {
      verdict = 'Watch'; why = `${ratio.toFixed(1)}× the ${g} cost per sign-up.`;
    }
    // With BigQuery FTR, campaigns with enough spend are judged on paying sellers instead of sign-ups.
    const sVerdict = verdict, sWhy = why;
    let excessWeek = verdict === 'Cut' ? a.spend : verdict === 'Costly' && gc ? Math.max(0, a.spend - a.signups * gc) : 0;
    const sExcess = excessWeek;
    let judgedOn: 'ftr' | 'signups' = 'signups';
    const fa = ftrAcc[a.name];
    const fs = ftrSpend[a.name] || 0;
    const gF = groupFtrCost(g);
    if (hasFtr && web && verdict !== 'Check tracking' && fs >= R.ftrMinSpend) {
      judgedOn = 'ftr';
      const f = fa ? fa.ftr : 0, su = fa ? fa.signups : 0;
      const cpf = f > 0 ? fs / f : 0;
      const wk = 7 / ftrDays;
      // No paying seller is only a verdict with real evidence: spend worth 2 first recharges, or enough sign-ups to expect 3+.
      if (f === 0 && gF && fs < 2 * gF && su * webFtrRate < 3) {
        // Not enough spend yet to expect paying sellers: too early to cut on FTR.
        verdict = 'Watch'; excessWeek = 0;
        why = `No first recharge yet from ${inr0(fs)} and ${num0(su)} sign-ups over ${ftrDays} days; ${g} pays ${inr0(gF)} per first recharge, so it’s too early to call.`;
      } else if (f === 0) {
        verdict = 'Cut'; excessWeek = fs * wk;
        why = `${inr0(fs)} over ${ftrDays} days and ${num0(su)} sign-ups, but no first recharge in that time (${gF ? `${g} pays ${inr0(gF)} per first recharge` : `no ${g} campaign brought a first recharge`}${su * webFtrRate >= 3 ? `; at the usual ${(webFtrRate * 100).toFixed(1)}% rate these sign-ups would bring about ${Math.round(su * webFtrRate)}` : ''}).`;
      } else if (gF && cpf >= R.costlyRatio * gF) {
        verdict = 'Costly'; excessWeek = Math.max(0, fs - f * gF) * wk;
        why = `${inr0(cpf)} per first recharge vs ${inr0(gF)} for ${g} (${(cpf / gF).toFixed(1)}×).`;
      } else if (gF && f >= 3 && cpf <= R.scaleRatio * gF && lostBudget !== null && lostBudget >= R.scaleLostBudget) {
        verdict = 'Scale'; excessWeek = 0;
        why = `${inr0(cpf)} per first recharge, cheaper than ${g} (${inr0(gF)}), and losing ${Math.round(lostBudget * 100)}% of searches to budget.`;
      } else if (gF && cpf >= 1.4 * gF) {
        verdict = 'Watch'; excessWeek = 0;
        why = `${inr0(cpf)} per first recharge, ${(cpf / gF).toFixed(1)}× ${g} (${inr0(gF)}).`;
      } else {
        const was = verdict;
        verdict = 'Keep'; excessWeek = 0;
        why = (was === 'Cut' || was === 'Costly' || was === 'Watch' ? 'Sign-ups look costly, but ' : '') + `${inr0(cpf)} per first recharge is in line with ${g}${gF ? ` (${inr0(gF)})` : ''}.`;
      }
    }
    // Undercounted UTM makes FTR look worse than it is: never cut, trim or watch on it; good FTR still stands.
    const utm = utmOf(a.name, g);
    if (judgedOn === 'ftr' && (utm.status === 'low' || utm.status === 'none') && (verdict === 'Cut' || verdict === 'Costly' || verdict === 'Watch')) {
      judgedOn = 'signups'; verdict = sVerdict; why = sWhy; excessWeek = sExcess;
      why = `FTR not used: ${utmLostText(utm)}, so its FTR is undercounted. On sign-ups: ` + why;
    } else if (judgedOn === 'ftr' && (utm.status === 'low' || utm.status === 'none')) {
      why += ` (FTR is probably undercounted: ${utmLostText(utm)}.)`;
    }
    return {
      name: a.name, group: g, channel: a.channel, utm,
      spend: a.spend, signups: a.signups, conversions: a.conv, cps,
      prevSpend: a.pSpend, prevSignups: a.pSignups, prevCps: safeDiv(a.pSpend, a.pSignups),
      groupCps: gc, ratio,
      budget: st.daily_budget !== undefined && s(st.daily_budget) !== '' ? n(st.daily_budget) : null,
      impressionShare: sh ? sh.is / sh.k : null, lostBudget, lostRank: sh ? sh.lr / sh.k : null,
      bidding: s(st.bidding), searchPartners: s(st.search_partners) === 'yes',
      verdict, why, otherConversions: other.slice(0, 4), judgedOn, excessWeek, groupCostPerFtr: gF,
      ftrSignups: ftrAcc[a.name] ? ftrAcc[a.name].signups : 0,
      ftr: hasFtr ? (ftrAcc[a.name] ? ftrAcc[a.name].ftr : 0) : null,
      newFtr: hasFtr ? (ftrAcc[a.name] ? ftrAcc[a.name].newFtr : 0) : null,
      ftrSpend: ftrSpend[a.name] || 0,
      costPerFtr: hasFtr && ftrAcc[a.name] && ftrAcc[a.name].ftr > 0 ? (ftrSpend[a.name] || 0) / ftrAcc[a.name].ftr : null,
      ftrRate: hasFtr && ftrAcc[a.name] && ftrAcc[a.name].signups > 0 ? ftrAcc[a.name].ftr / ftrAcc[a.name].signups : null,
    };
  }).sort((x, y) => y.spend - x.spend);
  const byName: Record<string, LmCampaign> = {};
  campaigns.forEach((c) => { byName[c.name] = c; });

  const webCampaigns = campaigns.filter((c) => WEB_GROUPS.indexOf(c.group) >= 0);
  const totals = {
    spend: webCampaigns.reduce((z, c) => z + c.spend, 0),
    signups: webCampaigns.reduce((z, c) => z + c.signups, 0),
    cps: null as number | null,
    prevSpend: webCampaigns.reduce((z, c) => z + c.prevSpend, 0),
    prevSignups: webCampaigns.reduce((z, c) => z + c.prevSignups, 0),
    prevCps: null as number | null,
    appSpend: campaigns.filter((c) => c.group === 'App').reduce((z, c) => z + c.spend, 0),
    ftr: 0, newFtr: 0, ftrSpend: 0, ftrSignups: 0, costPerFtr: null as number | null, ftrRate: null as number | null,
  };
  const webFtr = webCampaigns.reduce((z, c) => z + (c.ftr || 0), 0);
  const webFtrSpend = webCampaigns.reduce((z, c) => z + c.ftrSpend, 0);
  const webFtrSignups = webCampaigns.reduce((z, c) => z + c.ftrSignups, 0);
  totals.newFtr = webCampaigns.reduce((z, c) => z + (c.newFtr || 0), 0);
  totals.ftr = webFtr; totals.ftrSpend = webFtrSpend; totals.ftrSignups = webFtrSignups;
  totals.costPerFtr = hasFtr ? safeDiv(webFtrSpend, webFtr) : null;
  totals.ftrRate = hasFtr ? safeDiv(webFtr, webFtrSignups) : null;
  totals.cps = safeDiv(totals.spend, totals.signups);
  totals.prevCps = safeDiv(totals.prevSpend, totals.prevSignups);
  const allSpend = campaigns.reduce((z, c) => z + c.spend, 0);
  const mix = (['Brand', 'Non-brand', 'Competitor', 'PMax', 'App', 'Display', 'Other'] as Group[])
    .filter((g) => groupTotals[g])
    .map((g) => {
      const cs = campaigns.filter((c) => c.group === g);
      const f = cs.reduce((z, c) => z + (c.ftr || 0), 0), fs = cs.reduce((z, c) => z + c.ftrSpend, 0), fu = cs.reduce((z, c) => z + c.ftrSignups, 0);
      return { group: g, spend: groupTotals[g].spend, share: allSpend ? groupTotals[g].spend / allSpend : 0, signups: groupTotals[g].signups, cps: WEB_GROUPS.indexOf(g) >= 0 ? groupCps(g) : null, campaigns: groupTotals[g].campaigns,
        ftr: f, costPerFtr: hasFtr ? safeDiv(fs, f) : null, ftrRate: hasFtr ? safeDiv(f, fu) : null };
    });

  // ----- ad groups (7 days) -----
  const agAcc: Record<string, { campaign: string; name: string; spend: number; signups: number }> = {};
  t('adgroups_daily').forEach((r) => {
    if (!inCur(dateOf(r.date))) return;
    const k = key(r.campaign, r.ad_group);
    const x = agAcc[k] || (agAcc[k] = { campaign: s(r.campaign), name: s(r.ad_group), spend: 0, signups: 0 });
    x.spend += n(r.cost);
  });
  t('adgroup_conversions_daily').forEach((r) => {
    if (!inCur(dateOf(r.date)) || !isSignup(r.conversion_action)) return;
    const x = agAcc[key(r.campaign, r.ad_group)];
    if (x) x.signups += n(r.conversions);
  });
  const adGroups: Record<string, LmAdGroup[]> = {};
  Object.keys(agAcc).forEach((k) => {
    const a = agAcc[k];
    const c = byName[a.campaign];
    if (!c || a.spend <= 0) return;
    const cps = safeDiv(a.spend, a.signups);
    let verdict: LmAdGroup['verdict'] = 'Keep';
    let why = 'Close to its campaign.';
    if (a.spend < R.agMinSpend && a.signups < 3) { verdict = 'Too early'; why = 'Too little spend to judge.'; }
    else if (a.signups < 0.5 && a.spend >= Math.max(R.agMinSpend, 2 * (c.cps || 0))) { verdict = 'No sign-ups'; why = `₹${Math.round(a.spend).toLocaleString('en-IN')} with no sign-ups.`; }
    else if (cps !== null && c.cps && cps >= R.costlyRatio * c.cps) { verdict = 'Costly'; why = `${(cps / c.cps).toFixed(1)}× its campaign's cost per sign-up.`; }
    else if (cps !== null && c.cps && cps <= 0.7 * c.cps && a.signups >= 5) { verdict = 'Best'; why = `${Math.round((1 - cps / c.cps) * 100)}% cheaper than its campaign.`; }
    (adGroups[a.campaign] = adGroups[a.campaign] || []).push({ campaign: a.campaign, name: a.name, spend: a.spend, signups: a.signups, cps, verdict, why });
  });
  Object.keys(adGroups).forEach((k) => adGroups[k].sort((x, y) => y.spend - x.spend));

  // ----- search terms (90 days; older snapshots: 30) -----
  // Newer scripts send 90 days in search_terms_90d plus a slim last-30-days tab (search_terms_30d) for 'still spending'.
  const has90 = (tabs['search_terms_90d'] || []).length > 0;
  const termDays = has90 ? 90 : 30;
  const termTab = has90 ? 'search_terms_90d' : 'search_terms_30d';
  const termConvTab = has90 ? 'search_term_conversions_90d' : 'search_term_conversions_30d';
  const termAcc: Record<string, LmTerm> = {};
  t(termTab).forEach((r) => {
    if (low(r.added_or_excluded) === 'excluded') return; // already blocked
    const k = key(r.campaign, r.ad_group, low(r.search_term));
    const x = termAcc[k] || (termAcc[k] = { campaign: s(r.campaign), adGroup: s(r.ad_group), term: low(r.search_term), keyword: s(r.matched_keyword), matchType: s(r.keyword_match_type), cost: 0, clicks: 0, signups: 0, cps: null, campaignCps: null, recentCost: 0, recentClicks: 0, intent: null, relevance: null });
    x.cost += n(r.cost); x.clicks += n(r.clicks);
  });
  t(termConvTab).forEach((r) => {
    if (!isSignup(r.conversion_action)) return;
    const x = termAcc[key(r.campaign, r.ad_group, low(r.search_term))];
    if (x) x.signups += n(r.conversions);
  });
  const terms = Object.keys(termAcc).map((k) => termAcc[k]);
  // What the person wanted: stored label, else a fixed rule, else unknown.
  terms.forEach((x) => { const it = labels[x.term] || ruleIntent(x.term); if (it) { x.intent = it.intent; x.relevance = it.relevance; } });
  const labelled = Object.keys(labels).length > 0;
  const signupsIgnored = (x: LmTerm) => !!x.intent && !INTENT_INFO[x.intent].signupsCount;
  // Last 30 days per term: from the slim tab with 90-day data, otherwise the window is already 30 days.
  if (has90) {
    t('search_terms_30d').forEach((r) => {
      const x = termAcc[key(r.campaign, r.ad_group, low(r.search_term))];
      if (x) { x.recentCost += n(r.cost); x.recentClicks += n(r.clicks); }
    });
  } else terms.forEach((x) => { x.recentCost = x.cost; x.recentClicks = x.clicks; });
  // Campaign cost per sign-up over the same window, from the search terms themselves.
  const camp30: Record<string, { cost: number; signups: number }> = {};
  terms.forEach((x) => { const c = camp30[x.campaign] || (camp30[x.campaign] = { cost: 0, signups: 0 }); c.cost += x.cost; c.signups += x.signups; });
  terms.forEach((x) => { x.cps = safeDiv(x.cost, x.signups); const c = camp30[x.campaign]; x.campaignCps = c ? safeDiv(c.cost, c.signups) : null; });
  const termSpend = terms.reduce((z, x) => z + x.cost, 0);

  // Negatives already in place (exact text), so nothing is proposed twice.
  const negs: Record<string, boolean> = {};
  t('negatives').forEach((r) => { negs[key(r.campaign, low(r.text))] = true; });
  const listCamps: Record<string, string[]> = {};
  t('negative_list_campaigns').forEach((r) => { (listCamps[s(r.list)] = listCamps[s(r.list)] || []).push(s(r.campaign)); });
  t('negative_lists').forEach((r) => { (listCamps[s(r.list)] || []).forEach((c) => { negs[key(c, low(r.text))] = true; }); });
  const blocked = (x: LmTerm) => !!negs[key(x.campaign, x.term)];

  // Enough evidence: clicks, spend well above the campaign's cost per sign-up, zero sign-ups in the whole window, still spending now.
  // Never a negative for high- or medium-intent searches; once searches are labelled, only low-intent ones qualify.
  // Tracking, login and not-a-customer searches: their sign-ups never recharge, so they don't count (spend and clicks decide).
  const wasted = terms.filter((x) => {
    if (blocked(x) || x.relevance === 'high' || x.relevance === 'medium' || (labelled && x.relevance !== 'low')) return false;
    if (x.clicks < R.termMinClicks || x.recentCost <= 0) return false;
    if (signupsIgnored(x)) return x.cost >= R.termMinWaste;
    return x.signups < 0.5 && x.cost >= Math.max(R.termMinWaste, R.termWasteRatio * (x.campaignCps || 0));
  })
    .sort((a, b) => b.cost - a.cost);
  const wastedCost = wasted.reduce((z, x) => z + x.cost, 0);

  // Enabled keyword texts per campaign, to never propose a negative that blocks the campaign's own keywords.
  const campKw: Record<string, string[]> = {};
  t('keywords_30d').forEach((r) => { (campKw[s(r.campaign)] = campKw[s(r.campaign)] || []).push(' ' + low(r.keyword).replace(/\be[\s-]+commerce\b/g, 'ecommerce').split(/[^a-z0-9]+/).join(' ') + ' '); });
  const wordInKeywords = (camp: string, w: string) => (campKw[camp] || []).some((k) => k.indexOf(' ' + w + ' ') >= 0);
  const uniq = (xs: string[]) => xs.filter((x, i) => xs.indexOf(x) === i);

  // Words that keep costing money across many searches (n-grams of one and two words).
  const STOP: Record<string, boolean> = {};
  'in for the of to and a an with near me my online best top india indian from on at by is how what which service services company companies'.split(' ').forEach((w) => { STOP[w] = true; });
  const wordAcc: Record<string, { cost: number; signups: number; expected: number; terms: number; ex: { term: string; cost: number }[]; camps: Record<string, { cost: number; signups: number; good: number }> }> = {};
  const brandish = /shiprocket|ship rocket|shiprokt|shiproket/;
  // "e commerce" / "e-commerce" count as one word, so they aren't split into a meaningless "commerce".
  const norm = (txt: string) => txt.replace(/\be[\s-]+commerce\b/g, 'ecommerce').replace(/\bb2b\b/g, 'b2b');
  terms.forEach((x) => {
    const toks = norm(x.term).split(/[^a-z0-9]+/).filter((w) => w.length > 1);
    const grams: Record<string, boolean> = {};
    toks.forEach((w, i) => {
      if (!STOP[w]) grams[w] = true;
      // two-word phrases only when both words carry meaning (no "partner for", "courier in")
      if (i < toks.length - 1 && !STOP[w] && !STOP[toks[i + 1]]) grams[w + ' ' + toks[i + 1]] = true;
    });
    Object.keys(grams).forEach((g) => {
      if (brandish.test(g)) return;
      const a = wordAcc[g] || (wordAcc[g] = { cost: 0, signups: 0, expected: 0, terms: 0, ex: [], camps: {} });
      const cc = a.camps[x.campaign] || (a.camps[x.campaign] = { cost: 0, signups: 0, good: 0 });
      cc.cost += x.cost; cc.signups += x.signups;
      if (x.relevance === 'high' || x.relevance === 'medium') cc.good += 1;
      a.cost += x.cost; a.signups += x.signups; a.terms += 1; a.ex.push({ term: x.term, cost: x.cost });
      // sign-ups this spend would have brought at its own campaign's cost per sign-up
      if (x.campaignCps) a.expected += x.cost / x.campaignCps;
    });
  });
  const words: LmWord[] = Object.keys(wordAcc).filter((w) => {
    const a = wordAcc[w];
    // Compared with the campaigns these searches ran in, so brand words are judged against brand, non-brand against non-brand.
    return a.cost >= R.wordMinCost && a.terms >= R.wordMinTerms && a.expected >= 2 && a.signups * R.wordCostlyRatio <= a.expected;
  }).map((w) => {
    const a = wordAcc[w];
    return { word: w, cost: a.cost, signups: a.signups, cps: safeDiv(a.cost, a.signups), expectedCps: safeDiv(a.cost, a.expected), terms: a.terms, examples: uniq(a.ex.sort((p, q) => q.cost - p.cost).map((e) => e.term)).slice(0, 4),
      campaigns: Object.keys(a.camps).map((c) => ({ name: c, cost: a.camps[c].cost, signups: a.camps[c].signups, inKeywords: wordInKeywords(c, w), protected: a.camps[c].good > 0 })).sort((p, q) => q.cost - p.cost) };
  })
    .sort((a, b) => b.cost - a.cost);
  // Keep the most useful words: drop a two-word phrase if its single word already says it with similar cost.
  const wordsOut: LmWord[] = [];
  words.forEach((w) => {
    const dup = wordsOut.some((o) => (w.word.indexOf(o.word) >= 0 || o.word.indexOf(w.word) >= 0) && Math.abs(o.cost - w.cost) <= 0.15 * Math.max(o.cost, w.cost));
    if (!dup) wordsOut.push(w);
  });

  const intents: LmIntent[] = INTENTS.map((it) => {
    const m = terms.filter((x) => it.re.test(x.term) && !blocked(x)).sort((a, b) => b.cost - a.cost);
    const cost = m.reduce((z, x) => z + x.cost, 0);
    const su = m.reduce((z, x) => z + x.signups, 0);
    return { name: it.name, why: it.why, cost, signups: su, cps: safeDiv(cost, su), terms: m };
  }).filter((i) => i.terms.length > 0);

  // Missed winners: converting searches that aren't keywords anywhere in the account yet.
  const kwText: Record<string, boolean> = {};
  t('keywords_30d').forEach((r) => { kwText[low(r.keyword)] = true; });
  const winAcc: Record<string, LmWinner> = {};
  terms.forEach((x) => {
    if (kwText[x.term] || x.signups < 0.5) return;
    const w = winAcc[x.term];
    if (!w) winAcc[x.term] = { term: x.term, campaign: x.campaign, adGroup: x.adGroup, signups: x.signups, cost: x.cost, cps: null, campaignCps: x.campaignCps, matchedKeyword: x.keyword };
    else {
      if (x.signups > w.signups) { w.campaign = x.campaign; w.adGroup = x.adGroup; w.campaignCps = x.campaignCps; w.matchedKeyword = x.keyword; }
      w.signups += x.signups; w.cost += x.cost;
    }
  });
  const winners = Object.keys(winAcc).map((k) => winAcc[k]).map((w) => { w.cps = safeDiv(w.cost, w.signups); return w; })
    .filter((w) => w.signups >= R.winnerMinSignups && w.cps !== null && (w.campaignCps === null || w.cps <= w.campaignCps))
    .sort((a, b) => b.signups - a.signups);

  // Potential keywords: high-intent searches that aren't keywords yet, even if they haven't converted (yet);
  // medium-intent ones (e.g. personal parcel) only once they bring sign-ups. Converting winners are listed separately.
  const winnerTerms: Record<string, boolean> = {};
  winners.forEach((w) => { winnerTerms[w.term] = true; });
  // One row per search text (summed across ad groups), shown under the ad group where it spent most.
  const potAcc: Record<string, LmTerm> = {};
  const potBest: Record<string, number> = {};
  terms.forEach((x) => {
    if (kwText[x.term] || winnerTerms[x.term] || blocked(x) || (x.relevance !== 'high' && x.relevance !== 'medium')) return;
    const p = potAcc[x.term];
    if (!p) { potAcc[x.term] = { ...x }; potBest[x.term] = x.cost; return; }
    if (x.cost > potBest[x.term]) { potBest[x.term] = x.cost; p.campaign = x.campaign; p.adGroup = x.adGroup; p.keyword = x.keyword; p.matchType = x.matchType; }
    p.cost += x.cost; p.clicks += x.clicks; p.signups += x.signups;
  });
  const potential = Object.keys(potAcc).map((k) => potAcc[k]).map((p) => { p.cps = safeDiv(p.cost, p.signups); return p; })
    .filter((x) => (x.relevance === 'high' && x.clicks >= 5) || (x.relevance === 'medium' && x.signups >= 1))
    .sort((a, b) => b.signups - a.signups || b.cost - a.cost).slice(0, 300);

  // Spend by intent.
  const groupAcc: Record<string, LmIntentGroup> = {};
  terms.forEach((x) => {
    const k = x.intent || 'unlabelled';
    const info = x.intent ? INTENT_INFO[x.intent] : null;
    const g = groupAcc[k] || (groupAcc[k] = { intent: k as LmIntentGroup['intent'], label: info ? info.label : 'Not labelled yet', relevance: info ? info.relevance : null, about: info ? info.about : 'Label these searches to judge them.', terms: 0, cost: 0, signups: 0, cps: null, top: [] });
    g.terms += 1; g.cost += x.cost; g.signups += x.signups; g.top.push(x);
  });
  const relOrder: Record<string, number> = { high: 0, medium: 1, low: 2 };
  const byIntent = Object.keys(groupAcc).map((k) => groupAcc[k]).map((g) => {
    g.cps = safeDiv(g.cost, g.signups);
    g.top = g.top.sort((a, b) => b.cost - a.cost).slice(0, 15);
    return g;
  }).sort((a, b) => (a.relevance === null ? 3 : relOrder[a.relevance]) - (b.relevance === null ? 3 : relOrder[b.relevance]) || b.cost - a.cost);
  const unlabelledCost = groupAcc.unlabelled ? groupAcc.unlabelled.cost : 0;

  // ----- keywords (30 days) -----
  const kwSign: Record<string, number> = {};
  t('keyword_conversions_30d').forEach((r) => { if (isSignup(r.conversion_action)) { const k = key(r.campaign, r.ad_group, r.keyword_id); kwSign[k] = (kwSign[k] || 0) + n(r.conversions); } });
  const kwShare: Record<string, Row> = {};
  t('keyword_share_30d').forEach((r) => { kwShare[key(r.campaign, r.ad_group, r.keyword_id)] = r; });
  const keywords: LmKeyword[] = t('keywords_30d').map((r) => {
    const k = key(r.campaign, r.ad_group, r.keyword_id);
    const sh = kwShare[k];
    const su = kwSign[k] || 0;
    return {
      campaign: s(r.campaign), adGroup: s(r.ad_group), keyword: s(r.keyword), matchType: s(r.match_type),
      qs: s(r.quality_score) === '' ? null : n(r.quality_score),
      adRelevance: s(r.ad_relevance), expectedCtr: s(r.expected_ctr), landingPage: s(r.landing_page),
      cost: n(r.cost), clicks: n(r.clicks), signups: su, cps: safeDiv(n(r.cost), su),
      impressionShare: sh ? n(sh.impression_share) : null, lostRank: sh ? n(sh.lost_to_rank) : null,
    };
  });
  const kwSpend = keywords.reduce((z, k) => z + k.cost, 0);
  const lowQuality = keywords.filter((k) => k.qs !== null && k.qs <= 4 && k.cost >= R.keywordMinCost).sort((a, b) => b.cost - a.cost);
  const notRelevant = keywords.filter((k) => k.adRelevance === 'BELOW_AVERAGE' && k.cost >= R.keywordMinCost).sort((a, b) => b.cost - a.cost);
  const noSignups = keywords.filter((k) => {
    const c = camp30[k.campaign];
    const ccps = c ? safeDiv(c.cost, c.signups) || 0 : 0;
    return k.signups < 0.5 && k.cost >= Math.max(R.keywordWaste, 2 * ccps);
  }).sort((a, b) => b.cost - a.cost);
  const dupAcc: Record<string, LmKeyword[]> = {};
  // RLSA campaigns repeat keywords on purpose (for past visitors), so they are left out of this check.
  keywords.forEach((k) => { if (k.cost > 0 && !/rlsa/i.test(k.campaign)) (dupAcc[key(low(k.keyword), k.matchType)] = dupAcc[key(low(k.keyword), k.matchType)] || []).push(k); });
  const duplicates: LmDuplicate[] = Object.keys(dupAcc).map((k) => dupAcc[k]).filter((xs) => {
    const camps: Record<string, boolean> = {};
    xs.forEach((x) => { camps[x.campaign] = true; });
    return Object.keys(camps).length > 1;
  }).map((xs) => {
    const copies = xs.map((x) => ({ campaign: x.campaign, adGroup: x.adGroup, cost: x.cost, signups: x.signups, cps: x.cps })).sort((a, b) => (a.cps === null ? 1e12 : a.cps) - (b.cps === null ? 1e12 : b.cps));
    const best = copies[0].signups >= 3 ? copies[0].cps : null;
    // Only copies clearly costlier than the best one (30%+) count as extra spend.
    const excess = best === null ? 0 : copies.slice(1).reduce((z, c) => z + (c.cps === null || c.cps >= 1.3 * best ? Math.max(0, c.cost - c.signups * best) : 0), 0);
    return { keyword: xs[0].keyword, matchType: xs[0].matchType, copies, excess };
  }).filter((d) => d.excess > 0).sort((a, b) => b.excess - a.excess);
  // Non-brand keywords losing searches to rank (brand exact keywords already win high-intent searches, so they're left out).
  // Each gets one fix: Quality Score first; raise the bid only where its sign-ups are no dearer than the non-brand average.
  const nbKw = keywords.filter((k) => !/brand/i.test(k.campaign) && k.cost > 0);
  const nbSu = nbKw.reduce((z, k) => z + k.signups, 0);
  const nbCps = nbSu ? nbKw.reduce((z, k) => z + k.cost, 0) / nbSu : null;
  // Bids follow FTR: a keyword's own FTR isn't reliable (utm_term), so its campaign's cost per FTR decides.
  const nbC = campaigns.filter((c) => c.group === 'Non-brand');
  const nbFtr = nbC.reduce((z, c) => z + (c.ftr || 0), 0);
  const nbCpf = nbFtr ? nbC.reduce((z, c) => z + c.ftrSpend, 0) / nbFtr : null;
  const campOf: Record<string, LmCampaign> = {};
  campaigns.forEach((c) => { campOf[c.name] = c; });
  const rs = (v: number) => '₹' + Math.round(v).toLocaleString('en-IN');
  const PARTS: Record<string, string> = { adRelevance: 'ad relevance (put the keyword in a headline)', expectedCtr: 'expected CTR (stronger headline / offer)', landingPage: 'landing page (send it to a page about this search)' };
  const priority = nbKw.filter((k) => (k.lostRank || 0) >= 0.25 && k.cost >= 3000)
    .sort((a, b) => b.cost * (b.lostRank || 0) - a.cost * (a.lostRank || 0)).slice(0, 15)
    .map((k) => {
      const weak = (['adRelevance', 'expectedCtr', 'landingPage'] as const).filter((p) => k[p] === 'BELOW_AVERAGE').map((p) => PARTS[p]);
      let fix: string;
      if ((k.qs !== null && k.qs <= 5) || weak.length) fix = `Fix Quality Score before bidding: ${weak.length ? weak.join('; ') : 'QS ' + k.qs}.`;
      else {
        const c = campOf[k.campaign];
        const cpf = c ? c.costPerFtr : null;
        const ftrOk = cpf !== null && nbCpf !== null && cpf <= nbCpf;
        const suOk = k.signups >= 3 && nbCps !== null && k.cps !== null && k.cps <= nbCps * 1.1;
        if (ftrOk && suOk) fix = `Raise the bid 10–15%: campaign FTR at ${rs(cpf!)} (non-brand ${rs(nbCpf!)}) and this keyword's sign-ups at ${rs(k.cps!)} (avg ${rs(nbCps!)}).`;
        else if (!ftrOk) fix = cpf === null ? `Don't raise the bid: no FTR from ${k.campaign} yet. Fix the ad and page first.` : `Don't raise the bid: ${k.campaign} costs ${rs(cpf)} per FTR vs ${rs(nbCpf || 0)} non-brand average. More rank here buys more costly FTR.`;
        else fix = k.signups ? `Don't raise the bid: sign-ups cost ${rs(k.cps || 0)} vs ${rs(nbCps || 0)} non-brand average. Fix the ad and page first.` : `Don't raise the bid: no sign-ups yet. Check its search terms in Wasted spend.`;
      }
      return { ...k, fix };
    });

  // ----- ad copy (30 days) -----
  const rated = rateLmAssets(tabs);
  const counts: Record<string, number> = { Best: 0, Good: 0, Low: 0, 'Too early': 0 };
  rated.forEach((a) => { counts[a.rating] += 1; });
  const copyAcc: Record<string, LmAdGroupCopy> = {};
  rated.forEach((a) => {
    const k = key(a.campaign, a.adGroup);
    const x = copyAcc[k] || (copyAcc[k] = { campaign: a.campaign, adGroup: a.adGroup, low: [], best: [], cost: 0 });
    if (a.rating === 'Low') x.low.push(a);
    if (a.rating === 'Best') x.best.push(a);
  });
  // Ad group spend from the ads themselves (a line's own cost repeats its ad's cost, so lines can't be summed).
  t('ads_30d').forEach((r) => { const x = copyAcc[key(r.campaign, r.ad_group)]; if (x) x.cost += n(r.cost); });
  const copyGroups = Object.keys(copyAcc).map((k) => copyAcc[k]).filter((x) => x.low.length > 0)
    .map((x) => { x.low.sort((a, b) => b.impressions - a.impressions); x.best.sort((a, b) => (b.ratio || 0) - (a.ratio || 0)); return x; })
    .sort((a, b) => b.cost - a.cost);
  const strength: Record<string, number> = {};
  const weakAds: LmAd[] = [];
  t('ads_30d').forEach((r) => {
    const st = s(r.ad_strength) || 'UNKNOWN';
    strength[st] = (strength[st] || 0) + 1;
    if (st === 'POOR' || st === 'AVERAGE') {
      weakAds.push({ campaign: s(r.campaign), adGroup: s(r.ad_group), adId: s(r.ad_id), strength: st, cost: n(r.cost), conversions: n(r.conversions),
        headlines: s(r.headlines) ? s(r.headlines).split(' || ').length : 0, descriptions: s(r.descriptions) ? s(r.descriptions).split(' || ').length : 0, finalUrl: s(r.final_url) });
    }
  });
  weakAds.sort((a, b) => b.cost - a.cost);

  // ----- competitors & auctions -----
  const share: LmShare[] = (['Brand', 'Non-brand', 'Competitor'] as Group[]).map((g) => {
    const cs = campaigns.filter((c) => c.group === g && c.impressionShare !== null);
    const sp = cs.reduce((z, c) => z + c.spend, 0);
    const w = (f: (c: LmCampaign) => number | null) => (sp > 0 ? cs.reduce((z, c) => z + (f(c) || 0) * c.spend, 0) / sp : null);
    return { group: g, spend: sp, impressionShare: w((c) => c.impressionShare), lostBudget: w((c) => c.lostBudget), lostRank: w((c) => c.lostRank) };
  }).filter((x) => x.spend > 0);
  const compAcc: Record<string, LmCompetitorSearch> = {};
  terms.forEach((x) => {
    const g = byName[x.campaign] ? byName[x.campaign].group : groupOf(x.campaign, 'SEARCH');
    COMPETITOR_NAMES.forEach((name) => {
      if (x.term.indexOf(name) < 0) return;
      const label = name === 'bluedart' ? 'blue dart' : name === 'we fast' ? 'wefast' : name === 'nimbus post' ? 'nimbuspost' : name;
      const a = compAcc[label] || (compAcc[label] = { name: label, cost: 0, signups: 0, cps: null, inCompetitorCampaigns: 0, inOtherCampaigns: 0, campaigns: [] });
      a.cost += x.cost; a.signups += x.signups;
      if (g === 'Competitor') a.inCompetitorCampaigns += x.cost; else a.inOtherCampaigns += x.cost;
      if (a.campaigns.indexOf(x.campaign) < 0) a.campaigns.push(x.campaign);
    });
  });
  const searches = Object.keys(compAcc).map((k) => compAcc[k]).map((a) => { a.cps = safeDiv(a.cost, a.signups); return a; }).filter((a) => a.cost >= 500).sort((a, b) => b.cost - a.cost);
  const auctionsAll = t('auction_insights').filter((r) => s(r.display_url_domain));
  const weeks = auctionsAll.map((r) => dateOf(r.week_ending)).filter(Boolean).sort();
  const auctionWeek = weeks.length ? weeks[weeks.length - 1] : '';
  const auctions = auctionsAll.filter((r) => !auctionWeek || dateOf(r.week_ending) === auctionWeek);

  // ----- budget: take from / give to (7 days) -----
  const takeFrom: { campaign: string; amount: number; why: string }[] = [];
  webCampaigns.forEach((c) => {
    if (c.verdict === 'Cut' && c.excessWeek > 0) takeFrom.push({ campaign: c.name, amount: c.excessWeek, why: c.why });
    else if (c.verdict === 'Costly' && c.excessWeek > 0) takeFrom.push({ campaign: c.name, amount: c.excessWeek, why: `${c.why} Bring it to the group average or move the extra.` });
  });
  takeFrom.sort((a, b) => b.amount - a.amount);
  const freed = takeFrom.reduce((z, x) => z + x.amount, 0);
  const receivers = webCampaigns.filter((c) => c.verdict === 'Scale' && c.group !== 'PMax');
  const room = receivers.map((c) => Math.min(c.spend, c.spend * (c.lostBudget || 0) / Math.max(c.impressionShare || 0.1, 0.1)));
  const roomTotal = room.reduce((z, x) => z + x, 0);
  const giveTo = receivers.map((c, i) => {
    const amount = roomTotal > 0 ? Math.min(room[i], freed * (room[i] / roomTotal)) : 0;
    const extra = c.cps ? (amount / c.cps) * 0.8 : 0; // extra money buys sign-ups a bit more expensively
    return { campaign: c.name, amount, cps: c.cps, lostBudget: c.lostBudget, extraSignups: extra };
  }).filter((g) => g.amount > 0).sort((a, b) => b.amount - a.amount);
  const lostFromTake = takeFrom.reduce((z, x) => { const c = byName[x.campaign]; return z + (c && c.verdict === 'Cut' ? c.signups : 0); }, 0);
  const extraSignups = giveTo.reduce((z, g) => z + g.extraSignups, 0) - lostFromTake;
  const moves: LmMove[] = [];
  const utmSummary = {
    median: null as number | null,
    low: webCampaigns.filter((c) => c.utm.status === 'low').length,
    none: webCampaigns.filter((c) => c.utm.status === 'none').length,
    high: webCampaigns.filter((c) => c.utm.status === 'high').length,
    keywordOk: webCampaigns.filter((c) => c.utm.keywordFtrOk).length,
    keywordBad: webCampaigns.filter((c) => c.group !== 'PMax' && !!c.utm.termIssue).length,
    spendLow: webCampaigns.filter((c) => c.utm.status === 'low' || c.utm.status === 'none').reduce((z, c) => z + c.ftrSpend, 0),
  };
  const brandCapped = webCampaigns.filter((c) => c.group === 'Brand' && (c.lostBudget || 0) >= R.scaleLostBudget && c.cps !== null && c.groupCps !== null && c.cps <= c.groupCps * 1.2);

  // ----- tracking health -----
  const tracking: LmCheck[] = [];
  const spendFtr = (c: LmCampaign) => c.ftrSpend;
  const utmBad = webCampaigns.filter((c) => c.utm.status === 'low' || c.utm.status === 'none').sort((x, y) => spendFtr(y) - spendFtr(x));
  if (hasFtr) tracking.push(!hasWeekly
    ? { title: 'UTM check waiting for weekly data', status: 'warn', detail: 'Data script v14 sends 16 weeks of sign-ups from Google Ads and BigQuery, so each campaign can be compared with its own past. Until then STARK does not mark any campaign as “UTM lost”.' }
    : utmBad.length
    ? { title: 'UTM lost: Google Ads still counts the sign-ups, BigQuery no longer credits them to the campaign', status: 'bad', detail: 'Each campaign is compared with its own last 12 weeks. For these, BigQuery now credits far fewer sign-ups to the campaign per Google Ads sign-up than it used to, so their first recharges are undercounted too (FTR follows the sign-up UTM). STARK does not cut or trim them on FTR. Usual cause: a website landing page (www.shiprocket.in) whose sign-up step stops passing the UTM to app.shiprocket.in, or a changed URL, suffix or redirect.',
        rows: utmBad.map((c) => ({ label: c.name, value: `${utmLostText(c.utm)} · ${inr0(c.ftrSpend)} spend` })) }
    : { title: 'UTM steady for every web campaign', status: 'ok', detail: 'Compared with its own last 12 weeks, every web campaign’s sign-ups still reach BigQuery with its UTM at its usual rate.' });
  const kwBad = webCampaigns.filter((c) => c.utm.termIssue && c.group !== 'PMax' && c.ftrSpend > 0).sort((x, y) => spendFtr(y) - spendFtr(x));
  if (hasFtr) tracking.push(kwBad.length
    ? { title: 'Keyword (utm_term) not tracked properly', status: 'warn', detail: 'Keyword-level FTR is switched off for these campaigns until fixed. Fix: set utm_term={keyword} in the final URL or the campaign’s final URL suffix (not a fixed word).',
        rows: kwBad.map((c) => ({ label: c.name, value: `${c.utm.termIssue} · ${inr0(c.ftrSpend)} spend`, note: c.utm.fixNote || undefined,
          fix: c.utm.fixUtm ? { campaign: c.name, kind: 'utm' as const, oldValue: c.utm.currentUtm || '(ad URLs not in the report: the script reads them live)', newValue: c.utm.fixUtm, reason: `Tracking health: ${c.utm.termIssue}` } : undefined })) }
    : { title: 'Keywords tracked in utm_term', status: 'ok', detail: 'Every Search campaign passes the real keyword in utm_term.' });
  const wrongGoal = webCampaigns.filter((c) => c.verdict === 'Check tracking');
  tracking.push(wrongGoal.length
    ? { title: 'Campaigns optimising for something other than sign-ups', status: 'bad', detail: 'Google counts these actions as conversions, so Smart Bidding chases them instead of sign-ups. If that isn’t intended (for example a re-activation campaign), set the campaign goal to the sign-up action only.',
        rows: wrongGoal.map((c) => ({ label: c.name, value: `${Math.round(c.conversions).toLocaleString('en-IN')} conversions · ${Math.round(c.signups)} sign-ups · mostly "${c.otherConversions[0] ? c.otherConversions[0].action : '?'}"` })) }
    : { title: 'Web campaigns count sign-ups as conversions', status: 'ok', detail: 'Every web campaign counts the sign-up action.' });
  const actions: Record<string, number> = {};
  webCampaigns.forEach((c) => c.otherConversions.forEach((o) => { actions[o.action] = (actions[o.action] || 0) + o.conversions; }));
  const otherActs = Object.keys(actions).sort((a, b) => actions[b] - actions[a]);
  if (otherActs.length) tracking.push({ title: 'Other actions counted as conversions in web campaigns (7 days)', status: 'warn', detail: 'Each of these is in the Conversions column of at least one web campaign.',
    rows: otherActs.slice(0, 8).map((a) => ({ label: a, value: Math.round(actions[a]).toLocaleString('en-IN') + ' conversions' })) });
  // Search partners
  const net: Record<string, { cost: number; conv: number }> = {};
  t('networks_daily').forEach((r) => {
    if (!inCur(dateOf(r.date))) return;
    const c = byName[s(r.campaign)];
    if (!c || c.group === 'App' || c.group === 'Display' || c.group === 'PMax') return;
    const x = net[s(r.network)] || (net[s(r.network)] = { cost: 0, conv: 0 });
    x.cost += n(r.cost); x.conv += n(r.conversions);
  });
  if (net.SEARCH_PARTNERS && net.SEARCH_PARTNERS.cost > 0) {
    const sp = net.SEARCH_PARTNERS, gs = net.SEARCH || { cost: 0, conv: 0 };
    const spc = safeDiv(sp.cost, sp.conv), gsc = safeDiv(gs.cost, gs.conv);
    const bad = spc === null || (gsc !== null && spc > 1.5 * gsc);
    tracking.push({ title: 'Search partners (Search campaigns, 7 days)', status: bad ? 'warn' : 'ok',
      detail: bad ? 'Search partners cost more per conversion than Google Search. Consider turning them off in the costliest campaigns.' : 'Search partners convert at a similar cost to Google Search.',
      rows: [{ label: 'Google Search', value: `₹${Math.round(gs.cost).toLocaleString('en-IN')} · ${gsc ? '₹' + Math.round(gsc) + ' per conversion' : 'no conversions'}` },
        { label: 'Search partners', value: `₹${Math.round(sp.cost).toLocaleString('en-IN')} · ${spc ? '₹' + Math.round(spc) + ' per conversion' : 'no conversions'}` }] });
  }
  // Invalid clicks
  const inv: Record<string, { c: number; i: number }> = {};
  t('invalid_clicks_daily').forEach((r) => { if (!inCur(dateOf(r.date))) return; const x = inv[s(r.campaign)] || (inv[s(r.campaign)] = { c: 0, i: 0 }); x.c += n(r.clicks); x.i += n(r.invalid_clicks); });
  const invBad = Object.keys(inv).filter((k) => inv[k].c >= 100 && inv[k].i / (inv[k].c + inv[k].i) > R.invalidRate && byName[k] && WEB_GROUPS.indexOf(byName[k].group) >= 0);
  tracking.push(invBad.length
    ? { title: 'Invalid clicks above 10%', status: 'warn', detail: 'Google filters these and doesn’t charge for them, but a high rate can mean bot traffic on that campaign’s placements.',
        rows: invBad.map((k) => ({ label: k, value: Math.round((inv[k].i / (inv[k].c + inv[k].i)) * 100) + '% of clicks invalid' })) }
    : { title: 'Invalid clicks', status: 'ok', detail: 'No web campaign above 10% invalid clicks this week.' });
  // Landing pages
  const lpAcc: Record<string, { cost: number; conv: number; clicks: number; speed: number; mobile: number }> = {};
  t('landing_pages_30d').forEach((r) => {
    const c = byName[s(r.campaign)];
    if (c && WEB_GROUPS.indexOf(c.group) < 0) return;
    const u = s(r.landing_page).split('?')[0];
    const x = lpAcc[u] || (lpAcc[u] = { cost: 0, conv: 0, clicks: 0, speed: 0, mobile: 0 });
    x.cost += n(r.cost); x.conv += n(r.conversions); x.clicks += n(r.clicks); x.speed = Math.max(x.speed, n(r.speed_score)); x.mobile = Math.max(x.mobile, n(r.mobile_friendly_pct));
  });
  const lpBad = Object.keys(lpAcc).filter((u) => lpAcc[u].cost >= R.lpMinCost && lpAcc[u].conv < 0.5).sort((a, b) => lpAcc[b].cost - lpAcc[a].cost);
  tracking.push(lpBad.length
    ? { title: 'Landing pages with spend and no conversions (30 days)', status: 'bad', detail: 'Check the page loads, the sign-up form works and the tag fires on it.',
        rows: lpBad.slice(0, 8).map((u) => ({ label: u, value: `₹${Math.round(lpAcc[u].cost).toLocaleString('en-IN')} · ${lpAcc[u].clicks.toLocaleString('en-IN')} clicks` })) }
    : { title: 'Landing pages', status: 'ok', detail: 'Every landing page with ₹5,000+ spend has conversions.' });
  const lpSlow = Object.keys(lpAcc).filter((u) => lpAcc[u].cost >= R.lpMinCost && lpAcc[u].speed > 0 && lpAcc[u].speed <= 4).sort((a, b) => lpAcc[b].cost - lpAcc[a].cost);
  if (lpSlow.length) tracking.push({ title: 'Slow landing pages (Google speed score 1–4 of 10)', status: 'warn', detail: 'Slow pages lose sign-ups and lower Quality Score (landing page experience).',
    rows: lpSlow.slice(0, 6).map((u) => ({ label: u, value: `speed ${lpAcc[u].speed}/10 · ₹${Math.round(lpAcc[u].cost).toLocaleString('en-IN')}` })) });
  // Recent changes (context for swings)
  const changes = t('changes_14d');
  const budgetChanges = changes.filter((r) => /BUDGET/i.test(s(r.what)) || /amount_micros|target_cpa/i.test(s(r.fields)));
  if (budgetChanges.length) tracking.push({ title: 'Budget and target changes in the last 14 days', status: 'ok', detail: 'Big changes restart Google’s learning; use these to explain sudden swings.',
    rows: budgetChanges.slice(0, 8).map((r) => ({ label: `${s(r.when).slice(0, 16)} · ${s(r.campaign) || s(r.what)}`, value: `${s(r.fields).slice(0, 60)} · ${s(r.by) || s(r.via)}` })) });

  // ----- fix list (₹ per week, biggest first) -----
  const fixes: LmFix[] = [];
  const wk = 7 / 30;
  const wkT = 7 / termDays;
  webCampaigns.filter((c) => c.verdict === 'Cut').forEach((c) => fixes.push({ section: 'campaigns', kind: 'save', perWeek: c.excessWeek, title: `Cut ${c.name}`, detail: c.why }));
  webCampaigns.filter((c) => c.verdict === 'Costly').forEach((c) => fixes.push({ section: 'campaigns', kind: 'save', perWeek: c.excessWeek, title: `Fix or trim ${c.name}`, detail: c.why }));
  wrongGoal.forEach((c) => fixes.push({ section: 'tracking', kind: 'fix', perWeek: 0, title: `Check the conversion goal of ${c.name}`, detail: `₹${Math.round(c.spend).toLocaleString('en-IN')} this week. ${c.why}` }));
  if (wasted.length) fixes.push({ section: 'keywords', kind: 'save', perWeek: wastedCost * wkT, title: `Block ${wasted.length} search terms with no sign-ups`, detail: `₹${Math.round(wastedCost).toLocaleString('en-IN')} in ${termDays} days, ${R.termMinClicks}+ clicks each, no sign-ups, still spending.` });
  intents.filter((i) => i.name !== 'Rate calculator (mostly existing users)' && (i.cps === null || i.cps > 2 * (totals.cps || 0))).forEach((i) => fixes.push({ section: 'keywords', kind: 'save', perWeek: i.cost * wkT, title: `Block “${i.name}” searches`, detail: `${i.terms.length} searches, ₹${Math.round(i.cost).toLocaleString('en-IN')} in ${termDays} days, ${Math.round(i.signups)} sign-ups.` }));
  const dupExcess = duplicates.reduce((z, d) => z + d.excess, 0);
  if (dupExcess > 0) fixes.push({ section: 'keywords', kind: 'save', perWeek: dupExcess * wk, title: `Stop ${duplicates.length} keywords competing across campaigns`, detail: `The same keyword runs in several campaigns at very different costs per sign-up: up to ₹${Math.round(dupExcess).toLocaleString('en-IN')} extra paid in 30 days.` });
  if (winners.length) fixes.push({ section: 'keywords', kind: 'grow', perWeek: 0, title: `Add ${winners.length} converting searches as keywords`, detail: `${Math.round(winners.reduce((z, w) => z + w.signups, 0))} sign-ups in ${termDays} days came from searches that aren’t keywords yet.` });
  if (potential.length) fixes.push({ section: 'keywords', kind: 'grow', perWeek: 0, title: `${potential.length} high-intent searches aren’t keywords yet`, detail: 'Seller, price and competitor searches already getting clicks: add the best as exact keywords with their own copy.' });
  brandCapped.forEach((c) => fixes.push({ section: 'budget', kind: 'grow', perWeek: 0, title: `Give ${c.name} more budget`, detail: `Your cheapest sign-ups, but ${Math.round((c.lostBudget || 0) * 100)}% of brand searches don’t show an ad because of budget.` }));
  if (copyGroups.length) fixes.push({ section: 'copy', kind: 'fix', perWeek: 0, title: `Replace ${counts.Low} Low ad lines`, detail: `${copyGroups.length} ad groups have lines that bring far fewer sign-ups than the rest.` });
  if (notRelevant.length) fixes.push({ section: 'keywords', kind: 'fix', perWeek: 0, title: `${notRelevant.length} keywords don’t match their ad copy`, detail: 'Ad relevance is below average: move them to a better ad group or add them to the ad copy.' });
  fixes.sort((a, b) => b.perWeek - a.perWeek || (a.kind === 'grow' ? -1 : 1));
  const atStake = fixes.filter((f) => f.kind !== 'grow').reduce((z, f) => z + f.perWeek, 0);

  const counts2: Record<SectionKey, number> = {
    overview: fixes.length,
    impact: 0,
    campaigns: campaigns.filter((c) => c.verdict === 'Cut' || c.verdict === 'Costly' || c.verdict === 'Check tracking').length,
    keywords: wasted.length + winners.length + potential.length + lowQuality.length + duplicates.length,
    copy: counts.Low + weakAds.filter((a) => a.strength === 'POOR').length,
    competitors: searches.filter((x) => x.inOtherCampaigns > 0).length,
    budget: takeFrom.length + giveTo.length + brandCapped.length,
    tracking: tracking.filter((c) => c.status !== 'ok').length,
    landing: 0, // filled in by the page from the landing page analysis
    opportunities: 0,
    utm: 0,
  };

  return {
    range: { start, end, prevStart, prevEnd, detailDays: 30, termDays, hasRecent: has90, hasFtr, ftrStart, ftrEnd },
    totals, mix, ftrChannels, utmSummary, campaigns, adGroups,
    terms: { wasted, wastedCost, words: wordsOut.slice(0, 40), intents, winners, potential, byIntent, labelled, unlabelledCost, covered: terms.length, termSpend },
    keywords: { lowQuality, notRelevant, noSignups, duplicates, priority, count: keywords.length, spend: kwSpend },
    copy: { adGroups: copyGroups, weakAds, counts, strength },
    competitors: { share, searches, auctions, auctionWeek },
    budget: { takeFrom, giveTo, moves, freed, extraSignups, brandCapped },
    tracking, fixes, counts: counts2, atStake,
  };
}
