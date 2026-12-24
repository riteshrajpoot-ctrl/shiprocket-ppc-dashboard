import Link from 'next/link';
import { unstable_cache } from 'next/cache';
import StarkHeader from '../../components/stark-header';
import StaleBanner from '../../components/stale-banner';
import CopyButton from '../../components/copy-button';
import NegativePicker, { type NegRow } from '../../components/negative-picker';
import NegativesLog from '../../components/negatives-log';
import { listNegatives, cleanKeyword, type NegativeChange } from '../../lib/stark/negatives';
import LmImpactView, { loadLmImpact } from './lm-impact-view';
import LmSavingsView, { loadSavings } from './lm-savings-view';
import IntentLabeler from '../../components/intent-labeler';
import UrlFixPicker, { type UrlFixRow } from '../../components/url-fix-picker';
import { listUrlFixes, type UrlFix } from '../../lib/stark/url-fixes';
import { analyzeLanding, type LandingAnalysis } from '../../lib/google/lm-landing';
import { lmAlerts, signupGapDays, type LmAlert } from '../../lib/google/lm-alerts';
import { analyzeOpps, type LmOpps } from '../../lib/google/lm-opps';
import { analyzeGaps, type LmGaps } from '../../lib/google/lm-gaps';
import { marketDemand, payChanges, locations, bestMoves } from '../../lib/google/lm-opps2';
import LmOppsView from './lm-opps-view';
import { listKeywordAdds } from '../../lib/stark/keyword-adds';
import { kwKey } from '../../lib/google/lm-gaps';
import { OverviewV2, CampaignsTable, CopyV2, CompetitorsV2, TrackingTop, topActions } from './lm-sections';
import { analyzeCharts } from '../../lib/google/lm-charts';
import { competitorSearches } from '../../lib/google/lm-comp';
import { BUSINESSES } from '../../lib/stark/businesses';
import { getKeywordTrends } from '../../lib/stark/keyword-trends';
import { listUtmLinks, type UtmLink } from '../../lib/stark/utm-links';
import UtmBuilder, { type UtmPage } from '../../components/utm-builder';
import CompIdeas from '../../components/comp-ideas';
import { NotApplicable, HiddenList } from '../../components/not-applicable';
import { listDismissed, dismissKey, type Dismissed } from '../../lib/stark/dismissed';
import UtmFixRows from '../../components/utm-fix-rows';
import { getIntelligence } from '../../lib/competitors';
import { getUsps, type UspResult } from '../../lib/competitors/usp';
import { recentHighlights, getCompIdeas, type Highlight, type CompIdeasResult } from '../../lib/competitors/lm-highlights';
import { getIntents } from '../../lib/stark/intents';
import { ruleIntent, type TermIntent } from '../../lib/google/intent-rules';
import type { Business, BusinessKey } from '../../lib/stark/businesses';
import { getGoogleSnapshot } from '../../lib/google';
import { analyzeLm, rateLmAssets, signupsCount, LM_RULES, LM_SIGNUP_ACTION, type LmAnalysis, type SectionKey, type Group, type CampaignVerdict } from '../../lib/google/lm';

// STARK 2.0 · LM Google Search intelligence: one page, seven sections, picked from the left menu.

type Params = { s?: string; q?: string; c?: string; k?: string; g?: string; all?: string; p?: string; from?: string; to?: string; bf?: string; bt?: string; af?: string; at?: string; sc?: string };

// Seven sections (design agreed 17 Dec 2026). Old links still work: impact → Overview, budget → Campaigns,
// landing → Tracking; the UTM builder keeps its own page (?s=utm), opened from Tracking and Opportunities.
const SECTIONS: { key: SectionKey; label: string; hint: string }[] = [
  { key: 'overview', label: 'Overview', hint: 'Top 5 actions, trends, money split' },
  { key: 'campaigns', label: 'Campaigns & budget', hint: 'Each campaign judged, where to move money' },
  { key: 'keywords', label: 'Wasted spend', hint: 'Searches and keywords to block' },
  { key: 'copy', label: 'Ad copy', hint: 'Every line rated, what to rewrite' },
  { key: 'opportunities', label: 'Opportunities', hint: 'Missing keywords, demand, locations' },
  { key: 'competitors', label: 'Competitors', hint: 'Share, auctions, rival searches, new ads' },
  { key: 'tracking', label: 'Tracking & landing pages', hint: 'UTMs, goals, pages, URL checks' },
];
const SECTION_ALIAS: Record<string, SectionKey> = { impact: 'overview', budget: 'campaigns', landing: 'tracking' };
const KW_TABS: { key: string; label: string }[] = [
  { key: 'wasted', label: 'Wasted search terms' },
  { key: 'words', label: 'Costly words' },
  { key: 'intent', label: 'By search intent' },
  { key: 'quality', label: 'Keyword health' },
];

const inr = (v: number) => '₹' + Math.round(v).toLocaleString('en-IN');
const INTENT_LABEL: Record<string, string> = { seller_shipping: 'Seller shipping', price_comparison: 'Price & comparison', competitor: 'Competitor', brand: 'Brand', personal_parcel: 'Personal parcel', existing_user: 'Existing user', tracking: 'Tracking', not_customer: 'Not a customer' };
const num = (v: number) => Math.round(v).toLocaleString('en-IN');
const cps = (v: number | null) => (v === null ? '—' : inr(v));
const pct = (v: number | null) => (v === null ? '—' : Math.round(v * 100) + '%');
const day = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const ist = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }) + ' IST';
const change = (a: number | null, b: number | null) => (a === null || b === null || !b ? null : Math.round((a / b - 1) * 100));

const VERDICT: Record<CampaignVerdict, string> = {
  Scale: 'bg-emerald-100 text-emerald-800', Keep: 'bg-slate-100 text-slate-700', Watch: 'bg-amber-100 text-amber-900',
  Costly: 'bg-orange-100 text-orange-900', Cut: 'bg-red-100 text-red-800', 'Check tracking': 'bg-violet-100 text-violet-800',
};
const AGV: Record<string, string> = {
  Best: 'bg-emerald-100 text-emerald-800', Keep: 'bg-slate-100 text-slate-700', Costly: 'bg-orange-100 text-orange-900',
  'No sign-ups': 'bg-red-100 text-red-800', 'Too early': 'bg-slate-50 text-slate-500',
};
const GROUP_COLOR: Record<Group, string> = {
  Brand: 'bg-indigo-600', 'Non-brand': 'bg-sky-500', Competitor: 'bg-rose-500', PMax: 'bg-violet-500', App: 'bg-slate-400', Display: 'bg-slate-300', Other: 'bg-slate-200',
};

function Chip({ cls, children }: { cls: string; children: React.ReactNode }) {
  return <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${cls}`}>{children}</span>;
}
function Card({ title, sub, children, right }: { title: string; sub?: React.ReactNode; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">{title}</h2>
          {sub ? <p className="mt-0.5 text-sm text-slate-600">{sub}</p> : null}
        </div>
        {right}
      </div>
      {children}
    </section>
  );
}
function Table({ head, children, numFrom = 1 }: { head: string[]; children: React.ReactNode; numFrom?: number }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
            {head.map((h, i) => <th key={h + i} scope="col" className={`px-2 py-2 font-semibold ${i >= numFrom ? 'text-right' : ''}`}>{h}</th>)}
          </tr>
        </thead>
        <tbody className="tabular-nums">{children}</tbody>
      </table>
    </div>
  );
}
const td = 'px-2 py-2 align-top';
const tdn = 'px-2 py-2 text-right align-top';
function Empty({ children }: { children: React.ReactNode }) {
  return <p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-600">{children}</p>;
}
function More({ shown, total, href }: { shown: number; total: number; href: string }) {
  if (total <= shown) return null;
  return <p className="mt-3 text-sm"><Link className="font-medium text-indigo-700 underline" href={href}>Show all {num(total)}</Link></p>;
}

function Placeholder({ business, title, children }: { business: Business; title: string; children: React.ReactNode }) {
  return (
    <>
      <StarkHeader business={business} path="/google-gap" />
      <main className="mx-auto flex max-w-3xl flex-col gap-4 p-8 text-slate-900">
        <h1 className="text-2xl font-semibold">Google · Search intelligence</h1>
        <div className="rounded-lg border border-orange-200 bg-orange-50 p-5 text-sm text-orange-950">
          <p className="font-semibold">{title}</p>
          <div className="mt-1">{children}</div>
        </div>
      </main>
    </>
  );
}

// The raw LM snapshot is large (search terms, keywords, ads), so the finished analysis is what gets cached.
// It refreshes when the script sends new data (tag google-gap) or after an hour.
const loadLm = (bk: BusinessKey) => unstable_cache(async () => {
  const snap = await getGoogleSnapshot(bk);
  if (!snap) return null;
  const info = (snap.tabs.run_info || []).find((r) => String(r.key) === 'signup_action');
  // 24 Dec: the action sent with the export comes first (run_info in the payload is the previous run's, empty on a first run).
  const signupAction = snap.signupAction || (info ? String(info.value) : LM_SIGNUP_ACTION);
  let labels: Record<string, TermIntent> = {};
  let labelNote = '';
  try { labels = await getIntents(bk); } catch (e) { labelNote = (e as Error).message; }
  // How many of the biggest searches (same list the labelling uses) already have an intent.
  const tab = (snap.tabs.search_terms_90d || []).length ? snap.tabs.search_terms_90d : snap.tabs.search_terms_30d || [];
  const cost: Record<string, number> = {};
  tab.forEach((r) => { const t = String(r.search_term || '').trim().toLowerCase(); if (t) cost[t] = (cost[t] || 0) + (Number(r.cost) || 0); });
  const top = Object.keys(cost).sort((x, y) => cost[y] - cost[x]).slice(0, 1500);
  const labelStatus = { total: top.length, labelled: top.filter((t) => labels[t] || ruleIntent(t)).length, note: labelNote };
  const a = analyzeLm(snap.tabs, signupAction, labels);
  const landing = analyzeLanding(snap.tabs, a);
  let links: UtmLink[] = [];
  try { links = await listUtmLinks(bk); } catch {}
  let market: { list: any[]; fetchedAt: string | null } = { list: [], fetchedAt: null };
  try { market = await getKeywordTrends(bk); } catch {}
  const opps = analyzeOpps(snap.tabs, a, market);
  const gaps = analyzeGaps(snap.tabs, a, market, BUSINESSES[bk].competitors);
  const charts = analyzeCharts(snap.tabs, a, signupAction);
  const compSearch = competitorSearches(snap.tabs, a, BUSINESSES[bk].competitors, a.range.termDays);
  const assets = rateLmAssets(snap.tabs).sort((p, q) => q.impressions - p.impressions).slice(0, 800);
  const opps2 = { demand: marketDemand(snap.tabs, a, market), demandFetched: market.fetchedAt, changes: payChanges(snap.tabs), locs: locations(snap.tabs) };
  const alerts = lmAlerts(snap.tabs, a, landing, signupAction, links);
  const webNames = a.campaigns.filter((c) => c.group === 'Brand' || c.group === 'Non-brand' || c.group === 'Competitor' || c.group === 'PMax').map((c) => c.name);
  const gapDays = signupGapDays(snap.tabs, signupAction, webNames);
  a.counts.landing = landing.counts.bad + landing.counts.warn;
  a.counts.opportunities = opps.ideas.length;
  a.counts.utm = alerts.filter((x) => x.section === 'utm').length;
  // For the UTM builder: BigQuery sign-ups per utm_campaign (last 45 days) to show whether a new link is working.
  const seenAll: Record<string, number> = {};
  (snap.tabs.ftr_daily || []).forEach((r) => { const c = String(r.utm_campaign || ''); if (c) seenAll[c] = (seenAll[c] || 0) + (Number(r.signups) || 0); });
  const log = links.map((l) => ({ id: l.id, channel: l.channel, campaign: l.campaign, url: l.url, createdBy: l.createdBy, createdAt: l.createdAt, seen: (snap.tabs.ftr_daily || []).length ? seenAll[l.campaign] || 0 : null }));
  const lostOn: Record<string, string[]> = {};
  landing.campaigns.forEach((c) => { if (c.utmStatus === 'low' || c.utmStatus === 'none') c.pages.forEach((p) => { (lostOn[p.page] || (lostOn[p.page] = [])).push(c.campaign); }); });
  const pageAcc: Record<string, UtmPage> = {};
  landing.campaigns.forEach((c) => c.pages.forEach((p) => {
    const x = pageAcc[p.page] || (pageAcc[p.page] = { page: p.page, type: p.type, cr: null, clicks: 0, warn: '' });
    x.clicks += p.clicks; (x as any).su = ((x as any).su || 0) + p.signups;
  }));
  const utmPages = Object.keys(pageAcc).map((k) => {
    const x = pageAcc[k]; const su = (x as any).su || 0;
    const warn = lostOn[k] ? `Sign-up tracking was lost for ${lostOn[k].slice(0, 2).join(', ')} landing here: the website step may drop the UTM.` : x.type !== 'App sign-up page' ? 'Website page: people must click through to sign up; check the UTM reaches the sign-up.' : '';
    return { page: k, type: x.type, cr: x.clicks >= 100 ? su / x.clicks : null, clicks: x.clicks, warn };
  }).sort((p, q) => q.clicks - p.clicks).slice(0, 25);
  const utm = { campaigns: a.campaigns.map((c) => c.name), pages: utmPages, log };
  a.counts.tracking += alerts.filter((x) => x.section === 'tracking').length;
  return { receivedAt: snap.receivedAt, generatedAt: snap.generatedAt, signupAction, gapDays, labelStatus, a, landing, alerts, opps, gaps, opps2, utm, charts, compSearch, assets };
}, ['lm-google-analysis-v14', bk], { revalidate: 3600, tags: ['google-gap'] })();

const addDaysIso = (d: string, k: number) => { const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + k); return t.toISOString().slice(0, 10); };

export default async function LmGoogleView({ business, searchParams }: { business: Business; searchParams: Params }) {
  const bk = business.key;
  let data;
  try {
    data = await loadLm(bk);
  } catch (e) {
    return <Placeholder business={business} title="Couldn’t read the Google data">{(e as Error).message}</Placeholder>;
  }
  if (!data) {
    return <Placeholder business={business} title="Waiting for the first data">The {bk === 'checkout' ? 'Checkout' : 'LM'} Google Ads data script hasn’t sent anything yet. It exports at 5 AM and 5 PM, or run it once by hand in Google Ads.</Placeholder>;
  }
  const { a, signupAction } = data;
  const snap = data;

  const wanted = (SECTION_ALIAS[searchParams.s || ''] || searchParams.s) as string;
  const section: SectionKey = searchParams.s === 'utm' ? 'utm' : (SECTIONS.find((x) => x.key === wanted) || SECTIONS[0]).key;
  // Negatives already proposed (live from the database, not cached), so nothing is proposed twice.
  let negs: NegativeChange[] = [];
  let negNote = '';
  if (section === 'keywords' || section === 'competitors') {
    try { negs = await listNegatives(bk); } catch (e) { negNote = (e as Error).message; }
  }
  // Keywords already sent from Opportunities → Missing keywords (shown as Sent / In the sheet / Added).
  const kwProposed: Record<string, 'sent' | 'sheet' | 'applied'> = {};
  if (section === 'opportunities') {
    try {
      (await listKeywordAdds(bk)).forEach((k) => {
        if (['rejected', 'skipped', 'error'].indexOf(k.status) >= 0) return;
        kwProposed[kwKey(k.campaign, k.adGroup, k.keyword)] = k.status === 'applied' ? 'applied' : k.status === 'awaiting' ? 'sheet' : 'sent';
      });
    } catch { /* the table still works without status */ }
  }
  let urlFixes: UrlFix[] = [];
  let urlNote = '';
  if (section === 'tracking') {
    try { urlFixes = await listUrlFixes(bk); } catch (e) { urlNote = (e as Error).message; }
  }
  let comp: CompData | null = null;
  if (section === 'competitors') {
    comp = { highlights: [], usps: null, ideas: null, trackerRun: '', note: '' };
    try { const intel = await getIntelligence(bk); comp.highlights = recentHighlights(intel); comp.trackerRun = intel.generatedAt; } catch (e) { comp.note = (e as Error).message; }
    try { comp.usps = await getUsps(bk); } catch {}
    try { comp.ideas = await getCompIdeas(bk); } catch {}
  }
  // Ideas marked "Not applicable" (live from the database): hidden everywhere on the Opportunities tab.
  let hidden: Dismissed[] = [];
  try { hidden = await listDismissed(bk); } catch {}
  const hid = new Set(hidden.map((h) => h.key));
  const shown = (kind: string, key: string) => !hid.has(dismissKey(kind, key));
  const opps: LmOpps | null = data.opps ? {
    ...data.opps,
    ideas: data.opps.ideas.filter((x) => shown('idea', x.key)),
    risingTerms: data.opps.risingTerms.filter((x) => shown('term', x.term)),
    market: { ...data.opps.market, rising: data.opps.market.rising.filter((k) => shown('keyword', k.keyword)), falling: data.opps.market.falling.filter((k) => shown('keyword', k.keyword)), untapped: data.opps.market.untapped.filter((k) => shown('keyword', k.keyword)) },
  } : null;
  const gapsShown: LmGaps | null = data.gaps ? {
    ...data.gaps,
    rows: data.gaps.rows.map((r) => ({ ...r, keywords: r.keywords.filter((k) => shown('keyword', k.keyword)) })).filter((r) => r.keywords.length),
    notWorth: data.gaps.notWorth.filter((k) => shown('keyword', k.keyword)),
    newCampaigns: data.gaps.newCampaigns.filter((c) => shown('idea', 'campaign ' + c.name)),
  } : null;
  const o2 = data.opps2;
  const changesShown = o2 ? o2.changes.list.filter((c) => shown('idea', c.key)) : [];
  const locsShown = o2 ? { ...o2.locs, rows: o2.locs.rows.map((r) => (r.move !== 'keep' && !shown('idea', `geo ${r.state} ${r.move}`) ? { ...r, move: 'keep' as const } : r)) } : { rows: [], avgCpf: null, appFree: false };
  const moves = bestMoves(a, gapsShown, changesShown, locsShown, (k) => shown('idea', k));
  if (opps) a.counts.opportunities = moves.length + (gapsShown ? gapsShown.rows.reduce((z, r) => z + r.keywords.length, 0) : 0);
  const impact = section === 'overview' ? await loadLmImpact(bk).catch(() => null) : null;
  const savings = section === 'overview' ? await loadSavings(searchParams, bk).catch(() => null) : null;
  const actions = topActions(a, moves, (k) => shown('idea', k), bk);
  const proposedNeg: Record<string, string> = {};
  negs.forEach((nc) => { if (nc.op === 'add' && ['queued', 'awaiting', 'preview', 'applied'].indexOf(nc.status) >= 0) proposedNeg[`${nc.campaign}|${nc.adGroup}|${nc.text}|${nc.matchType}`.toLowerCase()] = nc.status === 'applied' ? 'Added' : 'Sent for approval'; });
  a.counts.overview = actions.length;
  a.counts.campaigns = (a.counts.campaigns || 0) + (a.counts.budget || 0);
  a.counts.tracking = (a.counts.tracking || 0) + (a.counts.landing || 0);
  a.counts.competitors = data.compSearch ? data.compSearch.rows.filter((x) => x.action !== 'Keep').length : a.counts.competitors;
  const all = searchParams.all === '1';
  const link = (p: Params) => {
    const q = new URLSearchParams({ b: bk });
    const merged: Params = { s: section, ...p };
    (Object.keys(merged) as (keyof Params)[]).forEach((k) => { const v = merged[k]; if (v) q.set(k, v); });
    return `/google-gap?${q.toString()}`;
  };

  return (
    <>
      <StarkHeader business={business} path="/google-gap" />
      <div className="min-h-screen bg-slate-50 text-slate-900">
        <section className="border-b border-slate-200 bg-white px-6 py-5 lg:px-8">
          <div className="mx-auto flex max-w-7xl flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-widest text-indigo-600">Google · Search intelligence</p>
              <h1 className="mt-1 text-2xl font-bold tracking-tight lg:text-3xl">Where {business.name}’s search money works, and where it leaks</h1>
              <p className="mt-1 text-sm text-slate-600">
                Google Ads {business.googleCustomerId} · campaigns {day(a.range.start)}–{day(a.range.end)} vs the week before · search terms: last {a.range.termDays} days · keywords and copy: last 30 days · sign-ups = “{signupAction}” · script run {ist(snap.generatedAt || snap.receivedAt)}
              </p>
              {(() => {
                const gaps: string[] = ((data as any).gapDays || []).filter((d: string) => d > addDaysIso(a.range.end, -28));
                if (!gaps.length) return null;
                const runs: string[][] = [];
                gaps.forEach((d) => { const last = runs[runs.length - 1]; if (last && addDaysIso(last[last.length - 1], 1) === d) last.push(d); else runs.push([d]); });
                const txt = runs.map((r) => r.length > 1 ? `${day(r[0])}–${day(r[r.length - 1])}` : day(r[0])).join(', ');
                const lastGap = gaps[gaps.length - 1];
                return (
                  <p role="note" className="mt-2 max-w-4xl rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                    <b>Sign-up tracking gap: {txt}.</b> Google Ads counted almost no sign-ups on these days although spend was normal (a tracking break, not real demand). Sign-ups, cost per sign-up and before/after comparisons that include these days look worse than reality; FTR from BigQuery is not affected. 7-day views are clean again from {day(addDaysIso(lastGap, 8))}, 28-day views from {day(addDaysIso(lastGap, 29))}.
                  </p>
                );
              })()}
            </div>
            <div className="flex max-w-md flex-wrap justify-end gap-1.5">
              <Chip cls="bg-emerald-100 text-emerald-800">● Live Google Ads data</Chip>
              {a.range.hasFtr ? <Chip cls="bg-emerald-100 text-emerald-800">● First recharge (FTR) from BigQuery</Chip> : bk === 'checkout' ? <Chip cls="bg-slate-200 text-slate-700">○ Judged on Google Ads sign-ups (paying-merchant data not connected yet)</Chip> : <Chip cls="bg-slate-200 text-slate-700">○ First recharge (FTR): waiting for BigQuery</Chip>}
            </div>
          </div>
        </section>

        <div className="mx-auto flex max-w-7xl flex-col gap-6 px-6 py-6 lg:flex-row lg:px-8">
          <nav aria-label="Google sections" className="flex shrink-0 flex-col gap-1 lg:sticky lg:top-20 lg:w-64 lg:self-start">
            {SECTIONS.map((x) => {
              const on = x.key === section || (section === 'utm' && x.key === 'tracking');
              const c = a.counts[x.key];
              return (
                <Link key={x.key} href={`/google-gap?b=${bk}&s=${x.key}`} aria-current={on ? 'page' : undefined}
                  className={`flex min-h-[46px] items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm ${on ? 'border-indigo-600 bg-indigo-600 font-semibold text-white' : 'border-slate-200 bg-white hover:border-indigo-400'}`}>
                  <span>{x.label}<span className={`block text-xs font-normal ${on ? 'text-indigo-100' : 'text-slate-500'}`}>{x.hint}</span></span>
                  {c ? <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${on ? 'bg-white text-indigo-700' : 'bg-orange-100 text-orange-900'}`}>{num(c)}</span> : null}
                </Link>
              );
            })}
            <p className="mt-3 rounded-lg border border-slate-200 bg-white p-3 text-xs text-slate-600">
              STARK only proposes. Nothing changes in Google Ads until a person makes the change (or approves it in the Approvals sheet).
            </p>
          </nav>

          <main className="flex min-w-0 flex-1 flex-col gap-6">
            <StaleBanner receivedAt={snap.receivedAt} script={bk === 'checkout' ? 'Stark-Checkout-google-ads' : 'Stark-LM-google-ads'} />
            {section !== 'tracking' && <AlertsBanner bk={bk} alerts={data.alerts || []} />}
            {section === 'overview' && <OverviewV2 bk={bk} a={a} charts={data.charts || null} actions={actions} impact={<>{savings ? <LmSavingsView bk={bk} data={savings.data} note={savings.note} /> : null}{impact ? <LmImpactView bk={bk} impact={impact.impact} note={impact.note} /> : null}</>} />}
            {section === 'campaigns' && <><CampaignsTable a={a} charts={data.charts || null} open={searchParams.c} link={(c) => link({ c })} utmBadge={(c) => <UtmBadge c={c} />} />{searchParams.c ? <AdGroupsCard a={a} name={searchParams.c} close={link({ c: undefined })} /> : null}<Budget a={a} /></>}
            {section === 'keywords' && <Keywords bk={bk} a={a} params={searchParams} link={link} all={all} negs={negs} negNote={negNote} labelStatus={data.labelStatus} />}
            {section === 'copy' && <CopyV2 bk={bk} a={a} assets={data.assets || []} />}
            {section === 'competitors' && <CompetitorsV2 bk={bk} a={a} cs={data.compSearch || null} proposed={proposedNeg} ads={<CompetitorsInner bk={bk} comp={comp} hidden={hidden} part="cards" />} ideas={<CompetitorsInner bk={bk} comp={comp} hidden={hidden} part="ideas" />} />}
            {section === 'opportunities' && opps && <LmOppsView bk={bk} moves={[]} gaps={gapsShown} demand={o2 ? o2.demand : []} demandFetched={o2 ? o2.demandFetched : null} changes={changesShown} hasChanges={!!o2 && o2.changes.has} locs={locsShown} hidden={hidden} competitors={null} kwProposed={kwProposed} />}
            {section === 'utm' && data.utm && (
              <Card title="UTM builder" sub="Make the tracking link for a new campaign. It uses the same source and medium values as the existing data, names the campaign the way the account does, and adds utm_term={keyword} for Search, so sign-ups and first recharges are credited to the right campaign and keyword from day one.">
                <UtmBuilder business={bk} campaigns={data.utm.campaigns} pages={data.utm.pages} log={data.utm.log} />
              </Card>
            )}
            {section === 'tracking' && <><AlertsBanner bk={bk} alerts={data.alerts || []} full /><TrackingTop a={a} />{data.landing ? <Landing bk={bk} a={a} l={data.landing} fixes={urlFixes} note={urlNote} /> : null}<details className="rounded-2xl border border-slate-200 bg-white p-5"><summary className="cursor-pointer text-lg font-bold">Tracking details and one-click UTM fixes</summary><div className="mt-4 flex flex-col gap-6"><Tracking bk={bk} a={a} fixes={urlFixes} /></div></details><div className="flex justify-end"><Link href={`/google-gap?b=${bk}&s=utm`} className="inline-flex min-h-[44px] items-center rounded-lg bg-indigo-600 px-4 text-sm font-bold text-white hover:bg-indigo-700">+ Make a tracking link (UTM builder)</Link></div></>}
          </main>
        </div>
      </div>
    </>
  );
}


// ---------------- alerts ----------------

function AlertsBanner({ alerts, full, bk = 'lm' }: { alerts: LmAlert[]; full?: boolean; bk?: BusinessKey }) {
  if (!alerts.length) return full ? <p className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">No alerts: sign-ups, UTMs, BigQuery and landing pages look normal in the latest data.</p> : null;
  const bad = alerts.filter((x) => x.severity === 'bad');
  const shown = full ? alerts : alerts.slice(0, 4);
  return (
    <section aria-label="Alerts" className={`rounded-xl border-2 p-4 ${bad.length ? 'border-red-300 bg-red-50' : 'border-amber-300 bg-amber-50'}`}>
      <p className="font-semibold">{alerts.length} alert{alerts.length > 1 ? 's' : ''} in the latest data{bad.length ? ` · ${bad.length} need action now` : ''}</p>
      <ul className="mt-2 flex flex-col gap-2">
        {shown.map((x) => (
          <li key={x.key} className="text-sm">
            <span className={`mr-2 inline-block rounded px-1.5 py-0.5 text-[11px] font-bold ${x.severity === 'bad' ? 'bg-red-600 text-white' : 'bg-amber-500 text-white'}`}>{x.severity === 'bad' ? 'Action' : 'Check'}</span>
            <Link href={`/google-gap?b=${bk}&s=${x.section}`} className="font-semibold underline-offset-2 hover:underline">{x.title}</Link>
            <span className="block text-slate-700">{x.detail}</span>
          </li>
        ))}
      </ul>
      {!full && alerts.length > shown.length ? <Link href={`/google-gap?b=${bk}&s=tracking`} className="mt-2 inline-block text-sm font-semibold text-indigo-800 underline">See all {alerts.length} in Tracking health</Link> : null}
      <p className="mt-2 text-xs text-slate-600">Checked on every data run (5 AM and 5 PM). New alerts are emailed if ALERT_EMAILS is set in the data script.</p>
    </section>
  );
}


// ---------------- opportunities ----------------

type CompData = { highlights: Highlight[]; usps: UspResult | null; ideas: CompIdeasResult | null; trackerRun: string; note: string };

function CompetitorsInner({ comp, hidden, part, bk = 'lm' }: { comp: CompData | null; hidden: Dismissed[]; part: 'cards' | 'ideas'; bk?: BusinessKey }) {
  if (part === 'ideas') {
    return comp && comp.highlights.length ? <CompIdeas business={bk} initial={comp.ideas} trackerRun={comp.trackerRun} hiddenKeys={hidden.filter((h) => h.kind === 'comp').map((h) => h.key)} /> : <Empty>Ideas need competitor ads in the tracker first.</Empty>;
  }
  const ideas = comp && comp.ideas ? comp.ideas.ideas : [];
  return (
    <>
        {comp && comp.note ? <p className="text-sm text-red-700">Competitor tracker: {comp.note}</p> : null}
        {comp && comp.trackerRun && Date.now() - Date.parse(comp.trackerRun) > 10 * 86400000 ? (
          <p role="note" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            <b>The competitor tracker last ran {ist(comp.trackerRun)}</b> ({Math.floor((Date.now() - Date.parse(comp.trackerRun)) / 86400000)} days ago), so newer rival ads are missing here. It is a separate app (sr-ad-intelligence); restart its weekly run to refresh this section.
          </p>
        ) : null}
        {comp && comp.highlights.length ? (
          <div className="grid grid-cols-1 gap-3 xl:grid-cols-3">
            {comp.highlights.map((h) => {
              const u = comp.usps ? comp.usps.competitors.find((c) => c.name.toLowerCase() === h.name.toLowerCase()) : null;
              return (
                <article key={h.name} className="flex flex-col gap-2 rounded-lg border border-slate-200 p-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <h3 className="text-base font-bold">{h.name}</h3>
                    <span className="text-xs text-slate-500">{h.newAds ? <b className="text-orange-700">{h.newAds} new</b> : 'no new'} · {num(h.activeAds)} active</span>
                  </div>
                  {(() => {
                    const tot = h.channels.meta + h.channels.google + h.channels.youtube || 1;
                    return (
                      <div className="flex h-2 overflow-hidden rounded bg-slate-100" aria-hidden="true">
                        <span className="h-full bg-indigo-600" style={{ width: `${(100 * h.channels.meta) / tot}%` }} />
                        <span className="h-full bg-orange-500" style={{ width: `${(100 * h.channels.google) / tot}%` }} />
                        <span className="h-full bg-red-500" style={{ width: `${(100 * h.channels.youtube) / tot}%` }} />
                      </div>
                    );
                  })()}
                  <p className="text-[11px] text-slate-500">Active: Meta {num(h.channels.meta)} · Google {num(h.channels.google)} · YouTube {num(h.channels.youtube)}{h.channels.google + h.channels.youtube > 0 ? ` · ${num(h.googleReadable)} Google/YouTube ads readable` : ''}</p>
                  {h.channels.google + h.channels.youtube === 0 ? <p className="text-[11px] text-amber-800">No Google ads tracked for {h.name}: add its Google advertiser account to the tracker.</p> : null}
                  {(() => {
                    const offers: string[] = [];
                    h.newOffers.concat(...h.ads.map((ad) => ad.offers)).forEach((x) => { if (offers.indexOf(x) < 0) offers.push(x); });
                    // The tracker doesn't always tag offers; pick up prices written in the ad (₹0 COD charges, ₹39*).
                    if (!offers.length) h.ads.forEach((ad) => (ad.text.match(/₹\s?\d[\d,]*\*?(?:\s+(?:COD|charges?|per|off|cashback|shipping|onwards)){0,2}/gi) || []).forEach((x) => { const t = x.trim(); if (offers.length < 4 && offers.indexOf(t) < 0) offers.push(t); }));
                    return (
                      <div>
                        <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Offers they’re pushing</p>
                        {offers.length ? <div className="mt-1 flex flex-wrap gap-1">{offers.map((x) => <span key={x} className={`rounded-full border px-2 py-0.5 text-[11px] font-bold ${h.newOffers.indexOf(x) >= 0 ? 'border-orange-300 bg-orange-100 text-orange-900' : 'border-orange-200 bg-orange-50 text-orange-800'}`}>{h.newOffers.indexOf(x) >= 0 ? 'New: ' : ''}{x}</span>)}</div> : <p className="mt-1 text-xs text-slate-500">No price or offer in their newest ads (brand / awareness).</p>}
                      </div>
                    );
                  })()}
                  {h.ads.map((ad) => (
                    <div key={ad.id} className="rounded-md bg-slate-50 p-2">
                      <p className="text-[11px] text-slate-500"><b>{ad.id}</b> · {ad.sources.map((x) => ({ meta: 'Meta', google: 'Google', youtube: 'YouTube' } as Record<string, string>)[x.toLowerCase()] || x).join(' + ')} · since {new Date(ad.firstSeen).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}{ad.versions > 1 ? ` · ${ad.versions} versions` : ''}{ad.isNew ? ' · ' : ''}{ad.isNew ? <span className="font-bold text-orange-700">new</span> : null}</p>
                      <p className="mt-0.5 break-words text-sm leading-snug">“{ad.text.length > 200 ? ad.text.slice(0, 197) + '…' : ad.text}”</p>
                      {ad.offers.length ? <p className="mt-1 text-[11px] text-orange-900">Offer: {ad.offers.join(' · ')}</p> : null}
                      {ad.adUrl ? <a href={ad.adUrl} target="_blank" rel="noopener noreferrer" className="text-[11px] text-indigo-800 underline">View ad</a> : null}
                    </div>
                  ))}
                  <div>
                    <p className="text-xs font-semibold text-slate-700">Top USPs</p>
                    {u && u.usps.length ? (
                      <ol className="mt-1 flex flex-col gap-1 text-sm">
                        {u.usps.map((x, i) => <li key={i}><span className="mr-1 rounded bg-slate-100 px-1 text-[10px] font-bold text-slate-700">{x.theme}</span>{x.summary}{x.isNew ? <span className="ml-1 text-[10px] font-bold text-orange-700">NEW</span> : null}</li>)}
                      </ol>
                    ) : <a href={`/competitors?b=${bk}`} className="text-xs text-indigo-800 underline">Write USPs in Competitor View →</a>}
                  </div>
                  {(() => {
                    const ids = h.ads.map((ad) => ad.id);
                    const idea = ideas.find((x) => x.evidence.some((e) => ids.indexOf(e) >= 0));
                    return (
                      <p className="rounded-r-md border-l-4 border-indigo-500 bg-indigo-50 px-2.5 py-2 text-sm">
                        <b className="text-indigo-900">How we answer: </b>
                        {idea ? <>{idea.title} <span className="text-xs text-slate-500">({idea.type}, see Ideas for us)</span></> : h.ads.some((ad) => ad.offers.length) ? 'Press “Suggest ideas” below for a response to these offers.' : 'Brand / awareness ads: no change to our bids. Keep their searches on the FTR rules below.'}
                      </p>
                    );
                  })()}
                </article>
              );
            })}
          </div>
        ) : comp && !comp.note ? <Empty>No competitor ads in the tracker for this business yet.</Empty> : null}
        {comp && comp.usps ? <p className="mt-2 text-xs text-slate-500">USPs written {new Date(comp.usps.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}. Refresh them in <a href={`/competitors?b=${bk}`} className="underline">Competitor View</a>.</p> : null}
    </>
  );
}

// ---------------- landing pages ----------------

const HEALTH_LABEL: Record<string, string> = { ok: 'Loads', broken: 'Broken', 'utm-dropped': 'Drops UTM', slow: 'Slow', blocked: 'Blocked our check', error: 'Check failed', unchecked: 'Not checked' };
const HEALTH_CLS: Record<string, string> = { ok: 'bg-emerald-100 text-emerald-800', broken: 'bg-red-100 text-red-800', 'utm-dropped': 'bg-red-100 text-red-800', slow: 'bg-amber-100 text-amber-900', blocked: 'bg-slate-100 text-slate-600', error: 'bg-amber-100 text-amber-900', unchecked: 'bg-slate-50 text-slate-500' };

function Landing({ a, l, fixes, note, bk = 'lm' }: { a: LmAnalysis; l: LandingAnalysis; fixes: UrlFix[]; note: string; bk?: BusinessKey }) {
  const proposed: Record<string, string> = {};
  fixes.forEach((f) => {
    if (['rejected', 'skipped', 'error'].indexOf(f.status) >= 0) return;
    proposed[`${f.campaign}|${f.kind}|${f.kind === 'landing' ? f.oldValue : ''}|${f.newValue}`.toLowerCase()] = f.status === 'applied' ? 'applied' : f.status === 'awaiting' ? 'in the sheet' : 'sent';
  });
  type Row = UrlFixRow & { score: number };
  const rows: Row[] = [];
  const team: { key: string; text: string; impact: string; score: number }[] = [];
  l.campaigns.forEach((c) => c.suggestions.forEach((x) => {
    if (x.fix) rows.push({ key: x.key, campaign: c.campaign, severity: x.severity, title: x.plain || x.title, detail: `${x.impact ? x.impact + '. ' : ''}${x.detail}`, fix: x.fix as UrlFixRow['fix'], score: x.score || 0 });
    else team.push({ key: x.key, text: x.plain || x.title, impact: x.impact || '', score: x.score || 0 });
  }));
  rows.sort((p, q) => q.score - p.score);
  team.sort((p, q) => q.score - p.score);

  // Sign-up rate of each campaign against its group (all its pages together).
  const grp: Record<string, { clicks: number; signups: number }> = {};
  l.campaigns.forEach((c) => { const g = grp[c.group] || (grp[c.group] = { clicks: 0, signups: 0 }); g.clicks += c.clicks; g.signups += c.signups; });
  const grpCr = (g: string) => (grp[g] && grp[g].clicks >= 100 ? grp[g].signups / grp[g].clicks : null);
  const rateCls = (cr: number | null, g: string) => { const gc = grpCr(g); if (cr === null || gc === null) return 'text-slate-500'; return cr >= gc * 1.1 ? 'text-emerald-700' : cr <= gc * 0.8 ? 'text-red-700' : 'text-amber-700'; };
  const tracking = (c: LandingAnalysis['campaigns'][number]): [string, string] => {
    if (c.utmStatus === 'low' || c.utmStatus === 'none') return ['Lost', 'bg-red-100 text-red-800'];
    if (c.pages.some((p) => !p.utmCampaign || p.utmCampaign !== c.campaign)) return ['Wrong UTM', 'bg-red-100 text-red-800'];
    if (c.group !== 'PMax' && c.pages.some((p) => p.utmTerm.indexOf('{') < 0)) return ['No keyword', 'bg-amber-100 text-amber-900'];
    return ['OK', 'bg-emerald-100 text-emerald-800'];
  };
  const pageState = (c: LandingAnalysis['campaigns'][number]) => {
    const order = ['broken', 'utm-dropped', 'error', 'slow', 'blocked', 'ok', 'unchecked'];
    const worst = c.pages.map((p) => p.health.status).sort((x, y) => order.indexOf(x) - order.indexOf(y))[0] || 'unchecked';
    return worst;
  };
  const withPages = l.campaigns.filter((c) => c.pages.length);
  const groups = Array.from(new Set(l.byType.map((b) => b.group)));
  const maxCr = Math.max(0.0001, ...l.byType.map((b) => b.cr || 0));

  return (
    <>
      <Card title="Do now" sub="The changes worth the most, biggest first. Tick and send: they go to the Approvals sheet and change nothing until someone types Yes.">
        {note ? <p className="text-sm text-red-700">{note}</p> : null}
        {rows.length ? <UrlFixPicker business={bk} rows={rows} proposed={proposed} initial={5} /> : <Empty>Nothing to fix right now.</Empty>}
      </Card>

      {team.length ? (
        <Card title="For the website team" sub="STARK can’t change the website. Share these with whoever owns www.shiprocket.in and the sign-up flow.">
          <ul className="flex flex-col divide-y divide-slate-100">
            {team.slice(0, 6).map((x) => <li key={x.key} className="py-2 text-sm">{x.text}{x.impact ? <span className="ml-1 text-slate-500">({x.impact})</span> : null}</li>)}
          </ul>
        </Card>
      ) : null}

      <Card title="Every campaign at a glance (30 days)" sub="Sign-up rate is coloured against the campaign’s own group: green = better, amber = close, red = 20%+ worse. Tracking: can sign-ups and keywords be tied to the campaign? Page: does the landing page load and keep the UTM?">
        <Table head={['Campaign', 'Lands on', 'Spend', 'Clicks → sign-up', 'Tracking', 'Page', 'To do']}>
          {withPages.map((c) => {
            const [tLabel, tCls] = tracking(c);
            const ps = pageState(c);
            const main = c.pages[0];
            return (
              <tr key={c.campaign} className="border-b border-slate-100">
                <td className={td}>{c.campaign}<span className="block text-xs text-slate-500">{c.group}</span></td>
                <td className={td}>{main ? main.page.replace(/^https:\/\//, '').replace(/\/$/, '') : '—'}{c.pages.length > 1 ? <span className="block text-xs text-slate-500">+{c.pages.length - 1} more page{c.pages.length > 2 ? 's' : ''}</span> : null}</td>
                <td className={tdn}>{inr(c.cost)}</td>
                <td className={`${tdn} font-semibold ${rateCls(c.cr, c.group)}`}>{c.cr === null ? '—' : (c.cr * 100).toFixed(1) + '%'}</td>
                <td className={td}><span className={`whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-semibold ${tCls}`}>{tLabel}</span></td>
                <td className={td}><span className={`whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-semibold ${HEALTH_CLS[ps]}`}>{HEALTH_LABEL[ps]}</span></td>
                <td className={td}>{c.suggestions.length ? <span className="font-semibold text-indigo-800">{c.suggestions.length}</span> : <span className="text-slate-400">—</span>}</td>
              </tr>
            );
          })}
        </Table>
      </Card>

      <Card title="Which kind of page turns clicks into sign-ups" sub="All campaigns of a group together, 30 days. Compare inside a group: brand searchers behave differently from non-brand.">
        <div className="flex flex-col gap-4">
          {groups.map((g) => (
            <div key={g}>
              <p className="mb-1 text-sm font-semibold">{g}</p>
              {l.byType.filter((b) => b.group === g).map((b) => (
                <div key={b.type} className="grid grid-cols-[minmax(0,10rem)_minmax(0,1fr)_4.5rem] items-center gap-2 py-0.5 text-sm">
                  <span className="truncate text-slate-700">{b.type}</span>
                  <span className="h-3 rounded bg-slate-100"><span className="block h-3 rounded bg-indigo-500" style={{ width: `${b.cr === null ? 0 : Math.max(2, (b.cr / maxCr) * 100)}%` }} /></span>
                  <span className="text-right font-semibold tabular-nums">{b.cr === null ? '—' : (b.cr * 100).toFixed(1) + '%'}</span>
                </div>
              ))}
            </div>
          ))}
        </div>
      </Card>

      <details className="rounded-xl border border-slate-200 bg-white p-4">
        <summary className="cursor-pointer font-semibold">Page-by-page details ({withPages.reduce((z, c) => z + c.pages.length, 0)} pages)</summary>
        <div className="mt-3 flex flex-col gap-4">
          {withPages.map((c) => (
            <div key={c.campaign}>
              <p className="mb-1 text-sm font-semibold">{c.campaign}</p>
              <Table head={['Landing page', 'Spend', 'Clicks', 'Sign-ups', 'Clicks → sign-up', 'utm_campaign', 'utm_term', 'Page check']}>
                {c.pages.map((p) => (
                  <tr key={p.page} className="border-b border-slate-100 align-top">
                    <td className={`${td} break-all`}>{p.page.replace(/^https:\/\//, '')}
                      {p.issues.map((i, k) => <span key={k} className={`mt-1 block text-xs ${i.severity === 'bad' ? 'text-red-700' : 'text-amber-800'}`}>{i.text}</span>)}
                    </td>
                    <td className={tdn}>{inr(p.cost)}</td><td className={tdn}>{num(p.clicks)}</td><td className={tdn}>{num(p.signups)}</td>
                    <td className={`${tdn} font-semibold`}>{p.cr === null ? '—' : (p.cr * 100).toFixed(1) + '%'}</td>
                    <td className={td}>{p.utmCampaign === c.campaign ? '✓ matches' : p.utmCampaign || '—'}</td>
                    <td className={td}>{p.utmTerm || '—'}</td>
                    <td className={td}><span className={`whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-semibold ${HEALTH_CLS[p.health.status]}`}>{HEALTH_LABEL[p.health.status]}</span>
                      {p.health.code ? <span className="block text-xs text-slate-500">HTTP {p.health.code}{p.health.hops ? ` · ${p.health.hops} redirect${p.health.hops > 1 ? 's' : ''}` : ''}</span> : null}</td>
                  </tr>
                ))}
              </Table>
            </div>
          ))}
        </div>
      </details>

      {fixes.length ? (
        <details className="rounded-xl border border-slate-200 bg-white p-4 text-sm">
          <summary className="cursor-pointer font-semibold">URL fixes sent so far ({fixes.length})</summary>
          <Table head={['ID', 'Campaign', 'Change', 'Status', 'Details']}>
            {fixes.map((f) => (
              <tr key={f.id} className="border-b border-slate-100">
                <td className={td}>U{f.id}</td><td className={td}>{f.campaign}</td>
                <td className={td}>{f.kind === 'landing' ? `${f.oldValue} → ${f.newValue}` : `set ${f.newValue}`}</td>
                <td className={td}>{f.status}</td><td className={td}>{f.message}</td>
              </tr>
            ))}
          </Table>
        </details>
      ) : null}
    </>
  );
}

// ---------------- sections ----------------

function Kpi({ label, value, sub, tone }: { label: string; value: string; sub?: React.ReactNode; tone?: string }) {
  return (
    <div className={`rounded-xl border bg-white p-4 ${tone || 'border-slate-200'}`}>
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-1 text-2xl font-bold tabular-nums">{value}</p>
      {sub ? <p className="mt-1 text-xs text-slate-600">{sub}</p> : null}
    </div>
  );
}
function Delta({ v, goodUp }: { v: number | null; goodUp: boolean }) {
  if (v === null) return <span>no prior week</span>;
  const good = goodUp ? v >= 0 : v <= 0;
  return <span className={Math.abs(v) < 3 ? 'text-slate-500' : good ? 'font-medium text-emerald-700' : 'font-medium text-red-700'}>{v > 0 ? '+' : ''}{v}% vs prior week</span>;
}

function UtmBadge({ c }: { c: LmAnalysis['campaigns'][number] }) {
  const u = c.utm;
  if (!u) return null;
  if (u.status === 'low' || u.status === 'none') return <span className="mt-1 inline-block whitespace-nowrap rounded bg-red-100 px-1.5 py-0.5 text-[11px] font-semibold text-red-800" title={`Last 4 weeks: ${Math.round(u.adsSignups)} Google Ads sign-ups, ${Math.round(u.utmSignups)} credited in BigQuery (${(u.capture || 0).toFixed(2)} each; before: ${(u.baseCapture || 0).toFixed(2)}). FTR follows the sign-up UTM, so it is undercounted.`}>UTM lost vs its past</span>;
  if (u.status === 'fewer') return <span className="mt-1 inline-block whitespace-nowrap rounded bg-emerald-50 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-800" title={`Last 4 weeks: ${Math.round(u.adsSignups)} Google Ads sign-ups, ${Math.round(u.utmSignups)} in BigQuery (${(u.capture || 0).toFixed(2)} each; before ${(u.baseCapture || 0).toFixed(2)}). FTR held: ${(u.ftrPerWeek || 0).toFixed(1)} a week vs ${(u.ftrPerWeekBefore || 0).toFixed(1)} before. The sign-ups that disappeared were non-paying ones; FTR is still counted correctly.`}>Fewer junk sign-ups · FTR steady</span>;
  if (u.status === 'high') return <span className="mt-1 inline-block whitespace-nowrap rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800" title={`${Math.round(u.adsSignups)} Google Ads sign-ups → ${Math.round(u.utmSignups)} in BigQuery. FTR may be overcounted.`}>UTM over-credited</span>;
  if (u.termIssue && c.group !== 'PMax') return <span className="mt-1 inline-block whitespace-nowrap rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600" title={u.termIssue}>keyword not tracked</span>;
  return null;
}

function AdGroupsCard({ a, name, close }: { a: LmAnalysis; name: string; close: string }) {
  const open = a.campaigns.find((c) => c.name === name);
  if (!open) return null;
  const ags = a.adGroups[open.name] || [];
  return (
    <Card title={`Ad groups in ${open.name}`} sub={`7 days · campaign cost per sign-up ${cps(open.cps)} · judged against the campaign`} right={<Link href={close} className="text-sm text-indigo-700 underline">Close</Link>}>
      {ags.length ? (
        <Table head={['Ad group', 'Spend', 'Sign-ups', 'Cost/sign-up', 'Verdict']}>
          {ags.map((x) => (
            <tr key={x.name} className="border-b border-slate-100">
              <td className={td}>{x.name}<span className="block text-xs text-slate-500">{x.why}</span></td>
              <td className={tdn}>{inr(x.spend)}</td>
              <td className={tdn}>{num(x.signups)}</td>
              <td className={tdn}>{cps(x.cps)}</td>
              <td className={tdn}><Chip cls={AGV[x.verdict]}>{x.verdict}</Chip></td>
            </tr>
          ))}
        </Table>
      ) : <Empty>No ad group spend this week.</Empty>}
    </Card>
  );
}

function Keywords({ a, params, link, all, negs, negNote, labelStatus, bk = 'lm' }: { bk?: BusinessKey;  a: LmAnalysis; params: Params; link: (p: Params) => string; all: boolean; negs: NegativeChange[]; negNote: string; labelStatus: { total: number; labelled: number; note: string } }) {
  // Negatives are proposed for Search campaigns only (PMax and App don't take keyword negatives here).
  const searchCamp = (c: string) => { const x = a.campaigns.find((k) => k.name === c); return !x || x.channel === 'SEARCH'; };
  const proposed: Record<string, string> = {};
  negs.forEach((nc) => {
    if (nc.op !== 'add' || ['queued', 'awaiting', 'preview', 'applied'].indexOf(nc.status) < 0) return;
    proposed[`${nc.campaign}|${nc.adGroup}|${nc.text}|${nc.matchType}`.toLowerCase()] = nc.status === 'applied' ? 'Added' : 'Sent for approval';
  });
  const termRow = (x: LmAnalysis['terms']['wasted'][number], reason: string): NegRow => ({
    campaign: x.campaign, text: cleanKeyword(x.term), matchType: 'EXACT', cost: x.cost, signups: x.signups, clicks: x.clicks, tag: x.intent ? INTENT_LABEL[x.intent] || undefined : undefined,
    recentCost: a.range.hasRecent ? x.recentCost : undefined, reason,
    detail: `matched “${x.keyword}” (${x.matchType.toLowerCase()}) in ${x.adGroup}`,
  });
  const k = KW_TABS.find((x) => x.key === params.k) ? (params.k as string) : 'wasted';
  // (?q= arrives from Competitors › “Block it in Wasted spend”: the list opens filtered to that search.)
  const cap = (n: number) => (all ? n : Math.min(n, 25));
  const T = a.terms, K = a.keywords;
  const D = a.range.termDays;
  const tabCount: Record<string, number> = {
    wasted: T.wasted.length, words: T.words.length, intent: T.byIntent.length,
    quality: K.notRelevant.length + K.lowQuality.length + K.duplicates.length,
  };
  return (
    <>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Keyword views">
        {KW_TABS.map((x) => (
          <Link key={x.key} href={link({ k: x.key })} className={`rounded-full border px-3 py-1.5 text-sm ${k === x.key ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-slate-300 bg-white'}`}>
            {x.label} <span className={k === x.key ? 'text-indigo-100' : 'text-slate-500'}>{num(tabCount[x.key])}</span>
          </Link>
        ))}
      </div>
      {labelStatus.note ? <p className="text-xs text-amber-800">Intent labels unavailable: {labelStatus.note}</p> : <IntentLabeler business={bk} total={labelStatus.total} labelled={labelStatus.labelled} />}
      <p className="text-xs text-slate-500">Search terms: last {D} days{a.range.hasRecent ? ', with the last 30 days alongside' : ''} · keywords: last 30 days · enabled campaigns and ad groups · {num(T.covered)} search terms covering {inr(T.termSpend)} (the script sends the top searches by spend) · {num(K.count)} keywords.</p>

      {k === 'wasted' && (
        <Card title="Search terms that cost money and brought no sign-ups"
          sub={`Over ${D} days: ${LM_RULES.termMinClicks}+ clicks, at least ${inr(LM_RULES.termMinWaste)} and ${LM_RULES.termWasteRatio}× their campaign’s cost per sign-up, zero sign-ups${a.range.hasRecent ? ', and still spending in the last 30 days' : ''}${T.labelled ? ', and low intent (login, tracking, not a customer)' : ', and not a seller, price or competitor search'}. For login, tracking and not-a-customer searches, sign-ups don’t count (they never recharge), so ₹${LM_RULES.termMinWaste}+ and ${LM_RULES.termMinClicks}+ clicks is enough. Terms already added as negatives are left out. Total ${inr(T.wastedCost)} (about ${inr((T.wastedCost * 7) / D)} a week).`}
          right={T.wasted.length ? <CopyButton label="Copy as [exact] negatives" text={T.wasted.map((x) => `[${x.term}]`).join('\n')} note="Review, then paste into the campaign's negative keywords" /> : null}>
          {T.wasted.length ? (
            <NegativePicker business={bk} proposed={proposed} cap={all ? 1000 : 25} days={D} search initialQuery={params.q || ''}
              rows={T.wasted.filter((x) => searchCamp(x.campaign)).map((x) => termRow(x, !signupsCount(x.intent) ? `${x.intent === 'tracking' ? 'Parcel tracking' : x.intent === 'existing_user' ? 'Login (existing users)' : 'Not a customer'}: ${Math.round(x.signups)} sign-ups that never recharge` : `${/shiprocket|ship rocket/.test(x.term) ? 'Brand search, likely existing users. ' : ''}No sign-ups · campaign ${cps(x.campaignCps)} per sign-up`))} />
          ) : <Empty>No search term crosses the line this month.</Empty>}
        </Card>
      )}

      {k === 'words' && (() => {
        // Words with no sign-ups at all can be blocked; words that bring sign-ups are expensive, not irrelevant.
        const dead = T.words.filter((w) => w.signups < 0.5);
        const pricey = T.words.filter((w) => w.signups >= 0.5);
        const row = (w: LmAnalysis['terms']['words'][number]) => (
          <tr key={w.word} className="border-b border-slate-100">
            <td className={`${td} font-semibold`}>“{w.word}”</td>
            <td className={tdn}>{inr(w.cost)}</td>
            <td className={tdn}>{num(w.terms)}</td>
            <td className={tdn}>{num(w.signups)}</td>
            <td className={`${tdn} font-semibold text-orange-800`}>{cps(w.cps)}</td>
            <td className={tdn}>{cps(w.expectedCps)}</td>
            <td className={`${td} text-xs text-slate-600`}>{w.examples.join(' · ')}</td>
          </tr>
        );
        const head = ['Word', 'Cost', 'Searches', 'Sign-ups', 'Cost/sign-up', 'Normal for these campaigns', 'Examples'];
        const negRows = dead.reduce((rows: NegRow[], w) => rows.concat(w.campaigns.filter((c) => c.cost >= LM_RULES.termMinWaste && searchCamp(c.name) && !c.inKeywords && !c.protected).map((c) => ({
          campaign: c.name, text: cleanKeyword(w.word), matchType: 'PHRASE' as const, cost: c.cost, signups: c.signups,
          reason: `“${w.word}”: no sign-ups in ${D} days across ${w.terms} searches`, detail: w.examples.slice(0, 2).join(' · '),
        }))), []);
        return (
          <>
            <Card title="Words with spend and no sign-ups at all"
              sub={`One- and two-word parts of search terms over ${D} days: ${inr(LM_RULES.wordMinCost)}+ across ${LM_RULES.wordMinTerms}+ searches and zero sign-ups. These are the candidates for phrase negatives.`}>
              {dead.length ? (
                <>
                  <Table head={head} numFrom={1}>{dead.slice(0, cap(dead.length)).map(row)}</Table>
                  <div className="mt-5 border-t border-slate-200 pt-4">
                    <p className="mb-2 text-sm font-semibold">Block as a phrase negative, campaign by campaign</p>
                    <p className="mb-3 text-xs text-slate-600">A phrase negative blocks <b>every</b> search containing the word in that campaign. Left out: campaigns where the word is part of your own keywords, or appears in a seller, price, competitor, brand or personal-parcel search there.</p>
                    {negRows.length ? <NegativePicker business={bk} proposed={proposed} cap={all ? 1000 : 20} days={D} rows={negRows} /> : <Empty>Every campaign where these words spend also uses them in its own keywords, so none is offered as a negative.</Empty>}
                  </div>
                </>
              ) : <Empty>No word with real spend and zero sign-ups.</Empty>}
            </Card>
            <Card title="Relevant but expensive: don’t block, make them cheaper"
              sub={`Words that do bring sign-ups, but at ${LM_RULES.wordCostlyRatio}× or more the cost per sign-up their campaigns normally get. Blocking them would lose those sign-ups. Instead: give the best searches their own ad group with matching copy and landing page, add them as exact keywords, or lower bids on them.`}>
              {pricey.length ? <Table head={head} numFrom={1}>{pricey.slice(0, cap(pricey.length)).map(row)}</Table> : <Empty>None this period.</Empty>}
            </Card>
          </>
        );
      })()}

      {k === 'intent' && (
        <>
          <p className="text-sm text-slate-600">
            Every search grouped by what the person wanted. <b>High</b> intent (sellers, prices, competitors) is never offered as a negative.
            <b> Medium</b> (other brand searches, personal parcels) isn’t either. Only <b>low</b> intent (login, tracking, not a customer) can be blocked, and only searches with no sign-ups.
          </p>
          {T.byIntent.map((g) => (
            <Card key={g.intent} title={g.label}
              sub={`${g.about} ${num(g.terms)} searches · ${inr(g.cost)} · ${num(g.signups)} sign-ups · ${cps(g.cps)} per sign-up (all web: ${cps(a.totals.cps)}).`}
              right={<Chip cls={g.relevance === 'high' ? 'bg-emerald-100 text-emerald-800' : g.relevance === 'medium' ? 'bg-sky-100 text-sky-900' : g.relevance === 'low' ? 'bg-red-100 text-red-800' : 'bg-slate-100 text-slate-600'}>{g.relevance ? `${g.relevance} intent` : 'not labelled'}</Chip>}>
              {g.relevance === 'low' ? (
                <NegativePicker business={bk} proposed={proposed} cap={10} days={D}
                  rows={g.top.filter((x) => searchCamp(x.campaign) && (x.signups < 0.5 || !signupsCount(x.intent))).map((x) => termRow(x, signupsCount(x.intent) ? g.label : `${g.label}: sign-ups here never recharge`))} />
              ) : (
                <Table head={['Search term', 'Campaign', 'Cost', 'Clicks', 'Sign-ups', 'Cost/sign-up']} numFrom={2}>
                  {g.top.slice(0, 10).map((x, i) => (
                    <tr key={i} className="border-b border-slate-100">
                      <td className={`${td} font-medium`}>{x.term}</td>
                      <td className={`${td} text-xs text-slate-600`}>{x.campaign}</td>
                      <td className={tdn}>{inr(x.cost)}</td>
                      <td className={tdn}>{num(x.clicks)}</td>
                      <td className={tdn}>{num(x.signups)}</td>
                      <td className={tdn}>{cps(x.cps)}</td>
                    </tr>
                  ))}
                </Table>
              )}
              {g.relevance === 'low' && g.top.some((x) => x.signups >= 0.5) ? <p className="mt-2 text-xs text-slate-500">{g.intent !== 'unlabelled' && !signupsCount(g.intent) ? 'Sign-ups from these searches are buyers or existing users who never do a first recharge, so they are offered as negatives anyway.' : 'Searches here that brought sign-ups aren’t offered as negatives.'}</p> : null}
            </Card>
          ))}
        </>
      )}



      {k === 'quality' && (
        <>
          <Card title="Keywords not relevant to their ad copy" sub={`Google rates ad relevance below average: the ad doesn’t talk about what this keyword asks for. Move the keyword to an ad group whose ads fit, or add it to the ad copy. ${inr(LM_RULES.keywordMinCost)}+ in 30 days.`}>
            {K.notRelevant.length ? (
              <KwTable rows={K.notRelevant.slice(0, cap(K.notRelevant.length))} />
            ) : <Empty>Every keyword with spend has average or better ad relevance.</Empty>}
            <More shown={25} total={all ? 0 : K.notRelevant.length} href={link({ k, all: '1' })} />
          </Card>
          <Card title="Low Quality Score (1–4)" sub="Low scores raise what you pay per click. The three parts show what to fix: ad relevance → copy, expected CTR → headline, landing page → page.">
            {K.lowQuality.length ? <KwTable rows={K.lowQuality.slice(0, cap(K.lowQuality.length))} /> : <Empty>No keyword with spend has a Quality Score below 5.</Empty>}
          </Card>
          <Card title="Keywords with spend and no sign-ups" sub={`${inr(LM_RULES.keywordWaste)}+ in 30 days and at least twice their campaign’s cost per sign-up, with zero sign-ups.`}>
            {K.noSignups.length ? <KwTable rows={K.noSignups.slice(0, cap(K.noSignups.length))} /> : <Empty>None this month.</Empty>}
          </Card>
        </>
      )}

      {k === 'quality' && (
        <Card title="The same keyword competing in several campaigns" sub="Same text and match type in more than one campaign, at very different costs per sign-up. Keep it where it’s cheapest and add it as an exact negative in the others. RLSA campaigns are left out (they repeat keywords on purpose).">
          {K.duplicates.length ? (
            <div className="flex flex-col gap-4">
              {K.duplicates.slice(0, cap(K.duplicates.length)).map((d) => (
                <div key={d.keyword + d.matchType} className="rounded-lg border border-slate-200 p-3">
                  <p className="font-semibold">{d.keyword} <span className="text-xs font-normal text-slate-500">({d.matchType.toLowerCase()}) · up to {inr(d.excess)} extra in 30 days</span></p>
                  <Table head={['Campaign · ad group', 'Cost', 'Sign-ups', 'Cost/sign-up']}>
                    {d.copies.map((c, i) => (
                      <tr key={i} className="border-b border-slate-100">
                        <td className={`${td} text-xs`}>{i === 0 ? <Chip cls="mr-1 bg-emerald-100 text-emerald-800">Keep here</Chip> : null}{c.campaign} · {c.adGroup}</td>
                        <td className={tdn}>{inr(c.cost)}</td>
                        <td className={tdn}>{num(c.signups)}</td>
                        <td className={tdn}>{cps(c.cps)}</td>
                      </tr>
                    ))}
                  </Table>
                </div>
              ))}
            </div>
          ) : <Empty>No keyword competes with itself across campaigns.</Empty>}
        </Card>
      )}

      <Card title="Negatives sent for approval" sub={`Status from the “STARK apply” script in the ${bk === 'checkout' ? 'Checkout' : 'LM'} account. Each one needs a Yes in the “Negatives” tab of the ${bk === 'checkout' ? 'Checkout' : 'LM'} approvals sheet before it goes live. Undo proposes removing it again.`}>
        {negNote ? <p className="text-sm text-amber-800">{negNote}</p> : <NegativesLog initial={negs} business={bk} />}
      </Card>
    </>
  );
}

const PART: Record<string, string> = { ABOVE_AVERAGE: 'Above', AVERAGE: 'Average', BELOW_AVERAGE: 'Below' };
function Part({ v }: { v: string }) {
  if (!v) return <span className="text-slate-400">—</span>;
  return <span className={v === 'BELOW_AVERAGE' ? 'font-semibold text-red-700' : v === 'ABOVE_AVERAGE' ? 'text-emerald-700' : ''}>{PART[v] || v}</span>;
}
function KwTable({ rows }: { rows: LmAnalysis['keywords']['notRelevant'] }) {
  return (
    <Table head={['Keyword', 'Campaign · ad group', 'QS', 'Ad relevance', 'Expected CTR', 'Landing page', 'Cost', 'Sign-ups']} numFrom={2}>
      {rows.map((x, i) => (
        <tr key={i} className="border-b border-slate-100">
          <td className={`${td} font-medium`}>{x.keyword} <span className="text-xs font-normal text-slate-500">({x.matchType.toLowerCase()})</span></td>
          <td className={`${td} text-xs text-slate-600`}>{x.campaign}<br />{x.adGroup}</td>
          <td className={tdn}>{x.qs === null ? '—' : x.qs}</td>
          <td className={tdn}><Part v={x.adRelevance} /></td>
          <td className={tdn}><Part v={x.expectedCtr} /></td>
          <td className={tdn}><Part v={x.landingPage} /></td>
          <td className={tdn}>{inr(x.cost)}</td>
          <td className={tdn}>{num(x.signups)}</td>
        </tr>
      ))}
    </Table>
  );
}

function Budget({ a }: { a: LmAnalysis }) {
  const B = a.budget;
  return (
    <>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-3">
        <Kpi label="Money freed / week" value={inr(B.freed)} tone="border-orange-300" sub="From Cut campaigns and the extra cost of Costly ones" />
        <Kpi label="Extra sign-ups / week (estimate)" value={(B.extraSignups >= 0 ? '+' : '') + num(B.extraSignups)} tone="border-emerald-300" sub="Moved money buys sign-ups at 80% of the receiving campaign’s rate" />
        <Kpi label="Budget-capped brand campaigns" value={num(B.brandCapped.length)} sub="Cheapest sign-ups, missing searches for lack of budget" />
      </div>
      <Card title="Take from" sub="7 days. Cut = the whole spend; Costly = only the part above the group’s cost per sign-up.">
        {B.takeFrom.length ? (
          <Table head={['Campaign', 'Amount / week']}>
            {B.takeFrom.map((x) => (
              <tr key={x.campaign} className="border-b border-slate-100">
                <td className={td}><span className="font-medium">{x.campaign}</span><span className="block text-xs text-slate-500">{x.why}</span></td>
                <td className={`${tdn} font-semibold text-orange-800`}>{inr(x.amount)}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No campaign to take money from this week.</Empty>}
      </Card>
      <Card title="Give to" sub="Search campaigns cheaper than their group and losing searches to budget. Each gets a share of the freed money, capped by how many searches it misses.">
        {B.giveTo.length ? (
          <Table head={['Campaign', 'Add / week', 'Cost/sign-up', 'Lost to budget', 'Extra sign-ups']}>
            {B.giveTo.map((x) => (
              <tr key={x.campaign} className="border-b border-slate-100">
                <td className={`${td} font-medium`}>{x.campaign}</td>
                <td className={`${tdn} font-semibold text-emerald-700`}>{inr(x.amount)}</td>
                <td className={tdn}>{cps(x.cps)}</td>
                <td className={tdn}>{pct(x.lostBudget)}</td>
                <td className={tdn}>+{num(x.extraSignups)}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No campaign is both cheap and short of budget.</Empty>}
        <p className="mt-3 text-xs text-slate-500">
          Daily budget = weekly amount ÷ 7. Change budgets in steps of 20% or less so Smart Bidding doesn’t restart learning. STARK never changes budgets itself.
        </p>
      </Card>
    </>
  );
}

function Tracking({ a, fixes = [], bk = 'lm' }: { a: LmAnalysis; fixes?: UrlFix[]; bk?: BusinessKey }) {
  // Campaigns with a UTM fix already on its way (sent, in the sheet or applied).
  const proposed: Record<string, string> = {};
  fixes.forEach((f) => { if (f.kind === 'utm' && ['rejected', 'skipped', 'error'].indexOf(f.status) < 0 && !proposed[f.campaign]) proposed[f.campaign] = f.status === 'applied' ? 'applied' : f.status === 'awaiting' ? 'in the Approvals sheet' : 'sent for approval'; });
  const ICON = { ok: '✓', warn: '!', bad: '✕' } as const;
  const TONE = { ok: 'bg-emerald-100 text-emerald-800', warn: 'bg-amber-100 text-amber-900', bad: 'bg-red-100 text-red-800' } as const;
  return (
    <>
      {a.tracking.map((c, i) => (
        <section key={i} className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-start gap-3">
            <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-bold ${TONE[c.status]}`} aria-label={c.status}>{ICON[c.status]}</span>
            <div className="min-w-0 flex-1">
              <h2 className="font-semibold">{c.title}</h2>
              <p className="text-sm text-slate-600">{c.detail}</p>
              {c.rows && c.rows.some((r) => r.fix || r.note) ? (
                <UtmFixRows business={bk} rows={c.rows} proposed={proposed} />
              ) : c.rows && c.rows.length ? (
                <dl className="mt-2 divide-y divide-slate-100 text-sm">
                  {c.rows.map((r, j) => (
                    <div key={j} className="flex flex-wrap justify-between gap-2 py-1.5">
                      <dt className="min-w-0 break-all text-slate-800">{r.label}</dt>
                      <dd className="tabular-nums text-slate-600">{r.value}</dd>
                    </div>
                  ))}
                </dl>
              ) : null}
            </div>
          </div>
        </section>
      ))}
      {a.range.hasFtr ? null : (
        <section className="rounded-xl border border-dashed border-slate-300 bg-white p-5 text-sm text-slate-600">
          <b>Coming with BigQuery:</b> first recharge (FTR) per campaign from UTM data, so each campaign is judged on paying sellers, not only sign-ups.
        </section>
      )}
    </>
  );
}
