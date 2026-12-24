// Alerts for Shiprocket LM (Google): things that break measurement or the funnel, checked on every data run.
// Shown at the top of the LM page and in Tracking health; the data script emails new ones (ALERT_EMAILS).
import type { LmAnalysis } from './lm';
import type { LandingAnalysis } from './lm-landing';

type Tabs = Record<string, any[]>;
// big = hits the whole funnel (Ritesh, 18 Dec): only these are emailed. Everything else shows on STARK's Tracking page only.
export type LmAlert = { key: string; severity: 'bad' | 'warn'; title: string; detail: string; section: 'tracking' | 'landing' | 'campaigns' | 'utm'; big?: boolean };
// Account-wide breaks: sign-up action gone/disabled, account sign-ups collapsed, UTMs stopped reaching BigQuery overall.
const BIG_FAMILIES = ['action-missing', 'action-status', 'signup-drop', 'utm-drop'];
// A landing page is big when it carries this share of all web landing-page spend (30 days).
const BIG_PAGE_SHARE = 0.15;

const s = (v: any) => (v === null || v === undefined ? '' : String(v));
const n = (v: any) => { const x = Number(v); return isFinite(x) ? x : 0; };
const low = (v: any) => s(v).trim().toLowerCase();
const dateOf = (v: any) => s(v).slice(0, 10);
const addDays = (d: string, k: number) => { const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + k); return t.toISOString().slice(0, 10); };
const inr = (v: number) => '₹' + Math.round(v).toLocaleString('en-IN');
const r0 = (v: number) => Math.round(v).toLocaleString('en-IN');
const nice = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });

export function lmAlerts(tabs: Tabs, a: LmAnalysis, landing: LandingAnalysis | null, signupAction: string, links: { campaign: string; createdAt: string }[] = []): LmAlert[] {
  const t = (k: string) => (Array.isArray(tabs[k]) ? tabs[k] : []);
  const out: LmAlert[] = [];
  const end = a.range.end;
  const web: Record<string, boolean> = {};
  a.campaigns.forEach((c) => { if (c.group === 'Brand' || c.group === 'Non-brand' || c.group === 'Competitor' || c.group === 'PMax') web[c.name] = true; });

  // 1) The sign-up conversion action exists and is enabled.
  const acts = t('conversion_actions');
  if (acts.length) {
    const act = acts.find((r) => low(r.name) === low(signupAction));
    if (!act) out.push({ key: 'action-missing', severity: 'bad', section: 'tracking', title: `Sign-up conversion action “${signupAction}” not found`, detail: 'Google Ads no longer has this conversion action, so STARK sees no sign-ups. Check Goals → Conversions, or update SIGNUP_ACTION in the data script.' });
    else if (s(act.status) && s(act.status) !== 'ENABLED') out.push({ key: 'action-status', severity: 'bad', section: 'tracking', title: `Sign-up conversion action is ${s(act.status).toLowerCase()}`, detail: `“${signupAction}” is not enabled, so sign-ups stop being counted and Smart Bidding loses its goal.` });
  }

  // 2) Sign-ups per day vs the 7 days before (web campaigns), with spend for context: a sudden drop with normal spend
  //    usually means the sign-up event or the funnel broke, not demand.
  const su: Record<string, number> = {}, sp: Record<string, number> = {}, cl: Record<string, number> = {};
  const suC: Record<string, Record<string, number>> = {}, spC: Record<string, Record<string, number>> = {};
  t('conversions_daily').forEach((r) => {
    if (low(r.conversion_action) !== low(signupAction) || !web[s(r.campaign)]) return;
    const d = dateOf(r.date); su[d] = (su[d] || 0) + n(r.conversions);
    const m = suC[s(r.campaign)] || (suC[s(r.campaign)] = {}); m[d] = (m[d] || 0) + n(r.conversions);
  });
  t('campaigns_daily').forEach((r) => {
    if (!web[s(r.campaign)]) return;
    const d = dateOf(r.date); sp[d] = (sp[d] || 0) + n(r.cost); cl[d] = (cl[d] || 0) + n(r.clicks);
    const m = spC[s(r.campaign)] || (spC[s(r.campaign)] = {}); m[d] = (m[d] || 0) + n(r.cost);
  });
  const prev = [1, 2, 3, 4, 5, 6, 7].map((k) => addDays(end, -k));
  const avg = (m: Record<string, number>) => prev.reduce((z, d) => z + (m[d] || 0), 0) / 7;
  const aSu = avg(su), aSp = avg(sp), aCl = avg(cl);
  const ySu = su[end] || 0, ySp = sp[end] || 0, yCl = cl[end] || 0;
  if (aSu >= 20 && ySp >= 0.6 * aSp && ySu < 0.4 * aSu) {
    const crNow = yCl ? ySu / yCl : 0, crWas = aCl ? aSu / aCl : 0;
    out.push({ key: 'signup-drop|' + end, severity: 'bad', section: 'tracking', title: `Sign-ups fell to ${r0(ySu)} on ${nice(end)} (usually ${r0(aSu)} a day)`,
      detail: `Spend was normal (${inr(ySp)} vs ${inr(aSp)} a day) and clicks ${r0(yCl)} vs ${r0(aCl)}, but only ${(crNow * 100).toFixed(1)}% of clicks signed up (usually ${(crWas * 100).toFixed(1)}%). Check the sign-up page, the OTP step and the “${signupAction}” tag.` });
  }
  // Per campaign: a campaign that normally signs people up every day got none (skipped when the whole account dropped:
  // one account-level alert says it all).
  const accountDrop = out.some((x) => x.key.indexOf('signup-drop|') === 0);
  const campZero: LmAlert[] = [];
  if (!accountDrop) Object.keys(suC).forEach((c) => {
    const m = suC[c], ms = spC[c] || {};
    const a7 = avg(m), s7 = avg(ms);
    if (a7 >= 8 && !(m[end] || 0) && (ms[end] || 0) >= 0.5 * s7)
      campZero.push({ key: 'camp-zero|' + c + '|' + end, severity: 'warn', section: 'campaigns', title: `${c}: no sign-ups on ${nice(end)}`, detail: `Usually ${r0(a7)} a day; it still spent ${inr(ms[end] || 0)}. Check its landing page and ads.` });
  });
  campZero.slice(0, 5).forEach((x) => out.push(x));

  // 3) UTMs reaching BigQuery: compares BigQuery sign-ups (this account's campaigns) with Google Ads sign-ups.
  const bq: Record<string, number> = {}, bqC: Record<string, Record<string, number>> = {};
  let bqMax = '';
  t('ftr_daily').forEach((r) => {
    const d = dateOf(r.day);
    if (n(r.signups) > 0 && d > bqMax) bqMax = d;
    if (low(r.utm_source) !== 'google' || !web[s(r.utm_campaign)]) return;
    bq[d] = (bq[d] || 0) + n(r.signups);
    const m = bqC[s(r.utm_campaign)] || (bqC[s(r.utm_campaign)] = {}); m[d] = (m[d] || 0) + n(r.signups);
  });
  if (t('ftr_daily').length) {
    const today = addDays(end, 1);
    const lag = bqMax ? Math.round((Date.parse(today) - Date.parse(bqMax)) / 86400000) : 99;
    if (lag >= 3) out.push({ key: 'bq-stale|' + bqMax, severity: 'warn', section: 'tracking', title: `BigQuery sign-ups are ${lag} days old`, detail: `The latest sign-up day in BigQuery is ${bqMax ? nice(bqMax) : 'unknown'}. FTR and UTM checks stop updating until the warehouse refreshes.` });
    // The warehouse fills the latest days over ~2 days (23 Dec: at the 5 AM run 22 Dec had almost nothing and 21 Dec was
    // ~75% loaded, which raised a false "UTMs stopped" alert). So compare only days that are surely complete: up to 2 days
    // before the latest BigQuery day.
    const lastBq = bqMax && bqMax < end ? bqMax : end;
    const last = addDays(lastBq, -2);
    // Days when the Google Ads sign-up tag itself was broken (under 40% of the 7 days before) say nothing about UTMs:
    // leave them out of both sides (e.g. the GTM break 16–18 Dec).
    const adsBroken = (d: string) => {
      const prev: number[] = []; for (let k = 1; k <= 7; k++) prev.push(su[addDays(d, -k)] || 0);
      prev.sort((x, y) => x - y); const med = prev[3];
      return med >= 20 && (su[d] || 0) < 0.4 * med;
    };
    const sumDays = (m: Record<string, number>, from: number, to: number) => { let z = 0; for (let k = from; k <= to; k++) { const d = addDays(last, -k); if (!adsBroken(d)) z += m[d] || 0; } return z; };
    const ads3 = sumDays(su, 0, 2), bq3 = sumDays(bq, 0, 2), ads28 = sumDays(su, 3, 30), bq28 = sumDays(bq, 3, 30);
    if (ads3 >= 50 && ads28 > 0 && bq28 > 0) {
      const r3 = bq3 / ads3, r28 = bq28 / ads28;
      if (r3 < 0.5 * r28) out.push({ key: 'utm-drop|' + last, severity: 'bad', section: 'tracking', title: 'UTMs stopped reaching BigQuery',
        detail: `In the 3 days to ${nice(last)}, ${r0(bq3)} sign-ups in BigQuery carried a Google campaign UTM for ${r0(ads3)} Google Ads sign-ups (${r3.toFixed(1)} per sign-up, usually ${r28.toFixed(1)}). A site, redirect or URL change may be dropping the UTMs; FTR per campaign will be undercounted.` });
    }
    Object.keys(suC).forEach((c) => {
      const m = suC[c], b = bqC[c] || {};
      const a7 = sumDays(m, 0, 6), b7 = sumDays(b, 0, 6), a28 = sumDays(m, 7, 34), b28 = sumDays(b, 7, 34);
      if (a7 >= 25 && a28 >= 50 && b28 > 0 && b7 / a7 < 0.4 * (b28 / a28))
        out.push({ key: 'utm-camp|' + c + '|' + last, severity: 'warn', section: 'tracking', title: `${c}: UTM no longer reaching BigQuery`, detail: `Last 7 days: ${r0(b7)} BigQuery sign-ups for ${r0(a7)} Google Ads sign-ups, against ${(b28 / a28).toFixed(1)} per sign-up before. Check whether its ad URLs, URL suffix or landing page changed. If its FTR holds over the next weeks, it was non-paying sign-ups that stopped, not the UTM (STARK then marks it “Fewer junk sign-ups · FTR steady”).` });
    });
  }

  // 4) Landing pages: broken, or losing the UTM on a redirect (only pages with real spend).
  const pageCost: Record<string, number> = {};
  let allPageCost = 0;
  if (landing) landing.campaigns.forEach((lc) => lc.pages.forEach((p) => { pageCost[p.page] = (pageCost[p.page] || 0) + p.cost; allPageCost += p.cost; }));
  const bigPage = (page: string) => allPageCost > 0 && (pageCost[page] || 0) / allPageCost >= BIG_PAGE_SHARE;
  if (landing) landing.campaigns.forEach((lc) => lc.pages.forEach((p) => {
    if (p.cost < 1000) return;
    if (p.health.status === 'broken') out.push({ key: 'url-broken|' + p.page, severity: 'bad', section: 'landing', title: `Landing page broken: ${p.page} (HTTP ${p.health.code})`, detail: `${lc.campaign} spent ${inr(p.cost)} on it in 30 days.` });
    if (p.health.status === 'utm-dropped') out.push({ key: 'url-utm|' + p.page, severity: 'bad', section: 'landing', title: `Redirect drops the UTMs: ${p.page}`, detail: `It ends on ${p.health.finalUrl.split('?')[0]} without the UTMs, so ${lc.campaign}’s sign-ups lose their campaign.` });
  }));
  // 5) Campaigns launched with a link from STARK's UTM builder: 3+ days later, Google Ads shows sign-ups but BigQuery
  //    credits none to the campaign = the UTM isn't working (wrong name, lost on the website, not pasted).
  if (t('ftr_daily').length) {
    const bqTot: Record<string, number> = {};
    t('ftr_daily').forEach((r) => { bqTot[s(r.utm_campaign)] = (bqTot[s(r.utm_campaign)] || 0) + n(r.signups); });
    const adsTot: Record<string, number> = {};
    Object.keys(suC).forEach((c) => { adsTot[c] = Object.keys(suC[c]).reduce((z, d) => z + suC[c][d], 0); });
    t('conversions_daily').forEach((r) => { if (low(r.conversion_action) === low(signupAction) && !web[s(r.campaign)]) adsTot[s(r.campaign)] = (adsTot[s(r.campaign)] || 0) + n(r.conversions); });
    const now = Date.parse(end + 'T23:59:59Z');
    links.forEach((l) => {
      const age = (now - Date.parse(l.createdAt)) / 86400000;
      if (age < 3 || age > 30) return;
      const ads = adsTot[l.campaign] || 0;
      if (ads >= 5 && !(bqTot[l.campaign] || 0))
        out.push({ key: 'launch|' + l.campaign, severity: 'bad', section: 'utm', title: `New campaign ${l.campaign}: sign-ups not reaching BigQuery`, detail: `Google Ads counts ${r0(ads)} sign-ups since launch, but no seller in BigQuery has this utm_campaign. Check the campaign name matches exactly and the Final URL suffix is set.` });
    });
  }

  // De-duplicate pages shared by several campaigns.
  const seen: Record<string, boolean> = {};
  return out.filter((x) => (seen[x.key] ? false : (seen[x.key] = true))).map((x) => {
    const fam = x.key.split('|')[0];
    const page = x.key.slice(fam.length + 1);
    const big = BIG_FAMILIES.indexOf(fam) >= 0 || ((fam === 'url-broken' || fam === 'url-utm') && bigPage(page));
    return big ? { ...x, big: true, detail: fam.indexOf('url-') === 0 ? `${x.detail} This page carries ${Math.round(100 * (pageCost[page] || 0) / allPageCost)}% of all landing-page spend.` : x.detail } : x;
  });
}

// Days when the Google Ads sign-up count itself broke (web sign-ups under 40% of the 7 days before while spend stayed
// at least 60% of usual), e.g. the GTM break 16–18 Dec 2026. STARK shows a notice so sign-up numbers, cost per sign-up
// and before/after comparisons covering those days are read with care. FTR (BigQuery) is not affected.
export function signupGapDays(tabs: Tabs, signupAction: string, webCampaigns: string[]): string[] {
  const t = (k: string) => (Array.isArray(tabs[k]) ? tabs[k] : []);
  const web: Record<string, boolean> = {}; webCampaigns.forEach((c) => { web[c] = true; });
  const su: Record<string, number> = {}, sp: Record<string, number> = {};
  t('conversions_daily').forEach((r) => { if (low(r.conversion_action) === low(signupAction) && web[s(r.campaign)]) { const d = dateOf(r.date); su[d] = (su[d] || 0) + n(r.conversions); } });
  t('campaigns_daily').forEach((r) => { if (web[s(r.campaign)]) { const d = dateOf(r.date); sp[d] = (sp[d] || 0) + n(r.cost); } });
  const med = (m: Record<string, number>, d: string) => { const p: number[] = []; for (let k = 1; k <= 7; k++) p.push(m[addDays(d, -k)] || 0); p.sort((x, y) => x - y); return p[3]; };
  return Object.keys(sp).sort().filter((d) => { const ms = med(su, d), mp = med(sp, d); return ms >= 20 && mp > 0 && (su[d] || 0) < 0.4 * ms && (sp[d] || 0) >= 0.6 * mp; });
}
