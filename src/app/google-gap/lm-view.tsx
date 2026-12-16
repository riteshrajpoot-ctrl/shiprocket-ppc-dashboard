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
import { lmAlerts, type LmAlert } from '../../lib/google/lm-alerts';
import { analyzeOpps, type LmOpps, type AudienceRow, type MarketKw } from '../../lib/google/lm-opps';
import { analyzeGaps, type LmGaps } from '../../lib/google/lm-gaps';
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
import type { Business } from '../../lib/stark/businesses';
import { getGoogleSnapshot } from '../../lib/google';
import { analyzeLm, signupsCount, LM_RULES, LM_SIGNUP_ACTION, type LmAnalysis, type SectionKey, type Group, type CampaignVerdict } from '../../lib/google/lm';

// STARK 2.0 · LM Google Search intelligence: one page, seven sections, picked from the left menu.

type Params = { s?: string; c?: string; k?: string; g?: string; all?: string; p?: string; from?: string; to?: string; bf?: string; bt?: string; af?: string; at?: string; sc?: string };

const SECTIONS: { key: SectionKey; label: string; hint: string }[] = [
  { key: 'overview', label: 'Overview', hint: 'Money at stake and the fix list' },
  { key: 'impact', label: 'Impact', hint: 'What approved changes saved' },
  { key: 'campaigns', label: 'Campaigns & ad groups', hint: 'Each campaign against its own group' },
  { key: 'keywords', label: 'Keywords & search terms', hint: 'Wasted, irrelevant, missed winners' },
  { key: 'copy', label: 'Ad copy', hint: 'Best and Low lines per ad group' },
  { key: 'competitors', label: 'Competitors & auctions', hint: 'Brand, non-brand, competitor searches' },
  { key: 'budget', label: 'Budget & savings', hint: 'Take from, give to' },
  { key: 'landing', label: 'Landing pages', hint: 'Pages, UTMs and URL checks per campaign' },
  { key: 'opportunities', label: 'Opportunities', hint: 'Who pays, what’s trending, what to launch' },
  { key: 'utm', label: 'UTM builder', hint: 'Tracking links for new campaigns' },
  { key: 'tracking', label: 'Tracking health', hint: 'Is Google counting the right thing?' },
];
const KW_TABS: { key: string; label: string }[] = [
  { key: 'wasted', label: 'Wasted search terms' },
  { key: 'words', label: 'Costly words' },
  { key: 'intent', label: 'Search intent' },
  { key: 'potential', label: 'Potential keywords' },
  { key: 'winners', label: 'Missed winners (keyword gap)' },
  { key: 'quality', label: 'Not relevant / low Quality Score' },
  { key: 'dupes', label: 'Competing keywords' },
  { key: 'priority', label: 'Priority keywords' },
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
const loadLm = unstable_cache(async () => {
  const snap = await getGoogleSnapshot('lm');
  if (!snap) return null;
  const info = (snap.tabs.run_info || []).find((r) => String(r.key) === 'signup_action');
  const signupAction = info ? String(info.value) : LM_SIGNUP_ACTION;
  let labels: Record<string, TermIntent> = {};
  let labelNote = '';
  try { labels = await getIntents('lm'); } catch (e) { labelNote = (e as Error).message; }
  // How many of the biggest searches (same list the labelling uses) already have an intent.
  const tab = (snap.tabs.search_terms_90d || []).length ? snap.tabs.search_terms_90d : snap.tabs.search_terms_30d || [];
  const cost: Record<string, number> = {};
  tab.forEach((r) => { const t = String(r.search_term || '').trim().toLowerCase(); if (t) cost[t] = (cost[t] || 0) + (Number(r.cost) || 0); });
  const top = Object.keys(cost).sort((x, y) => cost[y] - cost[x]).slice(0, 1500);
  const labelStatus = { total: top.length, labelled: top.filter((t) => labels[t] || ruleIntent(t)).length, note: labelNote };
  const a = analyzeLm(snap.tabs, signupAction, labels);
  const landing = analyzeLanding(snap.tabs, a);
  let links: UtmLink[] = [];
  try { links = await listUtmLinks('lm'); } catch {}
  let market: { list: any[]; fetchedAt: string | null } = { list: [], fetchedAt: null };
  try { market = await getKeywordTrends('lm'); } catch {}
  const opps = analyzeOpps(snap.tabs, a, market);
  const gaps = analyzeGaps(snap.tabs, a, market, BUSINESSES.lm.competitors);
  const alerts = lmAlerts(snap.tabs, a, landing, signupAction, links);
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
  return { receivedAt: snap.receivedAt, generatedAt: snap.generatedAt, signupAction, labelStatus, a, landing, alerts, opps, gaps, utm };
}, ['lm-google-analysis-v9-gaps'], { revalidate: 3600, tags: ['google-gap'] });

export default async function LmGoogleView({ business, searchParams }: { business: Business; searchParams: Params }) {
  let data;
  try {
    data = await loadLm();
  } catch (e) {
    return <Placeholder business={business} title="Couldn’t read the Google data">{(e as Error).message}</Placeholder>;
  }
  if (!data) {
    return <Placeholder business={business} title="Waiting for the first data">The LM Google Ads script hasn’t sent anything yet. It exports at 5 AM and 5 PM, or run it once by hand in Google Ads.</Placeholder>;
  }
  const { a, signupAction } = data;
  const snap = data;

  const section: SectionKey = (SECTIONS.find((x) => x.key === searchParams.s) || SECTIONS[0]).key;
  // Negatives already proposed (live from the database, not cached), so nothing is proposed twice.
  let negs: NegativeChange[] = [];
  let negNote = '';
  if (section === 'keywords') {
    try { negs = await listNegatives('lm'); } catch (e) { negNote = (e as Error).message; }
  }
  let urlFixes: UrlFix[] = [];
  let urlNote = '';
  if (section === 'landing' || section === 'tracking') {
    try { urlFixes = await listUrlFixes('lm'); } catch (e) { urlNote = (e as Error).message; }
  }
  let comp: CompData | null = null;
  if (section === 'opportunities') {
    comp = { highlights: [], usps: null, ideas: null, trackerRun: '', note: '' };
    try { const intel = await getIntelligence('lm'); comp.highlights = recentHighlights(intel); comp.trackerRun = intel.generatedAt; } catch (e) { comp.note = (e as Error).message; }
    try { comp.usps = await getUsps('lm'); } catch {}
    try { comp.ideas = await getCompIdeas('lm'); } catch {}
  }
  // Ideas marked "Not applicable" (live from the database): hidden everywhere on the Opportunities tab.
  let hidden: Dismissed[] = [];
  try { hidden = await listDismissed('lm'); } catch {}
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
  } : null;
  if (opps) a.counts.opportunities = opps.ideas.length + (gapsShown ? gapsShown.rows.reduce((z, r) => z + r.keywords.length, 0) : 0);
  const impact = section === 'impact' ? await loadLmImpact() : null;
  const savings = section === 'impact' ? await loadSavings(searchParams) : null;
  const all = searchParams.all === '1';
  const link = (p: Params) => {
    const q = new URLSearchParams({ b: 'lm' });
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
              <h1 className="mt-1 text-2xl font-bold tracking-tight lg:text-3xl">Where Shiprocket LM’s search money works, and where it leaks</h1>
              <p className="mt-1 text-sm text-slate-600">
                Google Ads {business.googleCustomerId} · campaigns {day(a.range.start)}–{day(a.range.end)} vs the week before · search terms: last {a.range.termDays} days · keywords and copy: last 30 days · sign-ups = “{signupAction}” · script run {ist(snap.generatedAt || snap.receivedAt)}
              </p>
            </div>
            <div className="flex max-w-md flex-wrap justify-end gap-1.5">
              <Chip cls="bg-emerald-100 text-emerald-800">● Live Google Ads data</Chip>
              {a.range.hasFtr ? <Chip cls="bg-emerald-100 text-emerald-800">● First recharge (FTR) from BigQuery</Chip> : <Chip cls="bg-slate-200 text-slate-700">○ First recharge (FTR): waiting for BigQuery</Chip>}
            </div>
          </div>
        </section>

        <div className="mx-auto flex max-w-7xl flex-col gap-6 px-6 py-6 lg:flex-row lg:px-8">
          <nav aria-label="Google sections" className="flex shrink-0 flex-col gap-1 lg:sticky lg:top-20 lg:w-64 lg:self-start">
            {SECTIONS.map((x) => {
              const on = x.key === section;
              const c = a.counts[x.key];
              return (
                <Link key={x.key} href={`/google-gap?b=lm&s=${x.key}`} aria-current={on ? 'page' : undefined}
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
            <StaleBanner receivedAt={snap.receivedAt} script="Stark-LM-google-ads" />
            {section !== 'tracking' && <AlertsBanner alerts={data.alerts || []} />}
            {section === 'overview' && <Overview a={a} />}
            {section === 'impact' && savings && <LmSavingsView data={savings.data} note={savings.note} />}
            {section === 'impact' && impact && <LmImpactView impact={impact.impact} note={impact.note} />}
            {section === 'campaigns' && <Campaigns a={a} params={searchParams} link={link} />}
            {section === 'keywords' && <Keywords a={a} params={searchParams} link={link} all={all} negs={negs} negNote={negNote} labelStatus={data.labelStatus} />}
            {section === 'copy' && <Copy a={a} link={link} all={all} />}
            {section === 'competitors' && <Competitors a={a} />}
            {section === 'budget' && <Budget a={a} />}
            {section === 'landing' && data.landing && <Landing a={a} l={data.landing} fixes={urlFixes} note={urlNote} />}
            {section === 'opportunities' && opps && <Opportunities o={opps} a={a} comp={comp} hidden={hidden} gaps={gapsShown} />}
            {section === 'utm' && data.utm && (
              <Card title="UTM builder" sub="Make the tracking link for a new campaign. It uses the same source and medium values as the existing data, names the campaign the way the account does, and adds utm_term={keyword} for Search, so sign-ups and first recharges are credited to the right campaign and keyword from day one.">
                <UtmBuilder business="lm" campaigns={data.utm.campaigns} pages={data.utm.pages} log={data.utm.log} />
              </Card>
            )}
            {section === 'tracking' && <><AlertsBanner alerts={data.alerts || []} full /><Tracking a={a} fixes={urlFixes} /></>}
          </main>
        </div>
      </div>
    </>
  );
}


// ---------------- alerts ----------------

function AlertsBanner({ alerts, full }: { alerts: LmAlert[]; full?: boolean }) {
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
            <Link href={`/google-gap?b=lm&s=${x.section}`} className="font-semibold underline-offset-2 hover:underline">{x.title}</Link>
            <span className="block text-slate-700">{x.detail}</span>
          </li>
        ))}
      </ul>
      {!full && alerts.length > shown.length ? <Link href="/google-gap?b=lm&s=tracking" className="mt-2 inline-block text-sm font-semibold text-indigo-800 underline">See all {alerts.length} in Tracking health</Link> : null}
      <p className="mt-2 text-xs text-slate-600">Checked on every data run (5 AM and 5 PM). New alerts are emailed if ALERT_EMAILS is set in the data script.</p>
    </section>
  );
}


// ---------------- opportunities ----------------

const VERDICT_CLS: Record<string, string> = { Best: 'bg-emerald-100 text-emerald-800', Good: 'bg-slate-100 text-slate-700', Weak: 'bg-red-100 text-red-800', 'Too small': 'bg-slate-50 text-slate-400', 'No data': 'bg-slate-50 text-slate-400' };

function AudienceTable({ rows, label, ads }: { rows: AudienceRow[]; label: string; ads: boolean }) {
  return (
    <Table head={ads ? [label, 'Spend', 'Sign-ups', 'Cost/sign-up', 'FTR AM', 'Pay rate', 'Cost/FTR', ''] : [label, 'Sign-ups (BigQuery)', 'FTR AM', 'New-seller FTR', 'Pay rate', '']}>
      {rows.map((r) => (
        <tr key={r.label} className="border-b border-slate-100">
          <td className={td}>{r.label}{r.note ? <span className="block text-xs text-emerald-700">{r.note}</span> : null}</td>
          {ads ? <><td className={tdn}>{r.cost === null ? '—' : inr(r.cost)}</td><td className={tdn}>{r.cost === null ? '—' : num(r.signups)}</td><td className={tdn}>{cps(r.cps)}</td></> : <td className={tdn}>{num(r.bqSignups)}</td>}
          <td className={`${tdn} font-semibold`}>{num(r.ftr)}</td>
          {!ads ? <td className={tdn}>{num(r.newFtr)}</td> : null}
          <td className={tdn}>{r.payRate === null ? '—' : (r.payRate * 100).toFixed(1) + '%'}</td>
          {ads ? <td className={`${tdn} font-semibold`}>{cps(r.costPerFtr)}</td> : null}
          <td className={td}><span className={`whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-semibold ${VERDICT_CLS[r.verdict]}`}>{r.verdict}</span></td>
        </tr>
      ))}
    </Table>
  );
}

function Spark({ months }: { months: [string, number][] }) {
  if (months.length < 2) return null;
  const v = months.map((m) => m[1]), max = Math.max(1, ...v), w = 72, h = 20;
  const pts = v.map((x, i) => `${((i / (v.length - 1)) * w).toFixed(1)},${(h - (x / max) * (h - 2) - 1).toFixed(1)}`).join(' ');
  return <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true"><polyline points={pts} fill="none" stroke="currentColor" strokeWidth="1.5" className="text-indigo-500" /></svg>;
}

function MarketTable({ rows, dismissable }: { rows: MarketKw[]; dismissable?: boolean }) {
  return (
    <Table head={['Keyword', 'Searches / month', 'Last 3 vs prior 3 months', '12 months', 'Top-of-page bid', 'Competition', 'We bid?', ...(dismissable ? [''] : [])]}>
      {rows.map((k) => (
        <tr key={k.keyword} className="border-b border-slate-100">
          <td className={td}>{k.keyword}</td><td className={tdn}>{num(k.avg)}</td>
          <td className={`${tdn} font-semibold ${k.growth === null ? '' : k.growth >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>{k.growth === null ? '—' : `${k.growth >= 0 ? '+' : ''}${Math.round(k.growth * 100)}%`}</td>
          <td className={td}><Spark months={k.months} /></td>
          <td className={tdn}>{k.lowBid || k.highBid ? `${k.lowBid ? inr(k.lowBid) : '?'}–${k.highBid ? inr(k.highBid) : '?'}` : '—'}</td>
          <td className={td}>{k.competition ? k.competition.toLowerCase() : '—'}</td>
          <td className={td}>{k.ours ? 'Yes' : <span className="font-semibold text-indigo-800">No</span>}</td>
          {dismissable ? <td className={td}><NotApplicable business="lm" kind="keyword" itemKey={k.keyword} label={k.keyword} small /></td> : null}
        </tr>
      ))}
    </Table>
  );
}

type CompData = { highlights: Highlight[]; usps: UspResult | null; ideas: CompIdeasResult | null; trackerRun: string; note: string };

function GapsCard({ g }: { g: LmGaps | null }) {
  const pct = (v: number | null) => (v === null ? '' : `${v >= 0 ? '+' : '−'}${Math.abs(Math.round(v * 100))}%`);
  const sub = <>Two kinds of missing keyword, each added to the ad group of its own theme (a courier keyword only into a Courier campaign, a Flipkart keyword only into a Flipkart campaign): <b>Your search terms</b> that already brought sign-ups through another keyword’s broad or phrase match, and <b>Keyword Planner</b> searches you never showed for. Shown only when the estimated cost per first recharge is at or below the Non-brand average{g && g.nbAvg ? ` (${inr(g.nbAvg)})` : ''}. Action: add them as exact keywords in that ad group; its existing ads already fit the theme.</>;
  return (
    <Card title="1 · Missing keywords in your ad groups" sub={sub}>
      {g && g.rows.length ? (
        <Table head={['Campaign › ad group', 'Add as exact keywords', 'Why this ad group', 'Est. cost / FTR', '']}>
          {g.rows.map((r) => (
            <tr key={r.campaign + r.adGroup} className="border-b border-slate-100">
              <td className={td}><p className="font-semibold">{r.campaign}</p><p className="text-xs text-slate-500">› {r.adGroup}{r.closeTo ? ` (e.g. “${r.closeTo}”)` : ''}</p></td>
              <td className={td}>
                <div className="flex flex-col gap-2">
                  {r.keywords.map((k) => (
                    <div key={k.keyword}>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-md bg-indigo-50 px-2 py-0.5 text-sm font-semibold text-indigo-900">{k.keyword}</span>
                        <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${k.source === 'term' ? 'bg-emerald-100 text-emerald-800' : 'bg-sky-100 text-sky-900'}`}>{k.source === 'term' ? 'YOUR SEARCH TERM' : 'KEYWORD PLANNER'}</span>
                        <NotApplicable business="lm" kind="keyword" itemKey={k.keyword} label={k.keyword} small />
                      </div>
                      <p className="mt-0.5 text-xs tabular-nums text-slate-600">
                        {k.source === 'term'
                          ? <>{num(k.termSignups || 0)} sign-ups in {g.termDays} days ({inr(k.termCost || 0)}) when it matched “{k.matchedVia}”</>
                          : <>{num(k.avg)} searches/mo{k.growth !== null ? <> · <b className={k.growth >= 0 ? 'text-emerald-700' : 'text-red-700'}>{pct(k.growth)}</b> {k.growthBasis === 'year' ? 'vs last year' : 'vs 3 months before'}</> : null} · bid {k.lowBid ? inr(k.lowBid) : '?'}–{k.highBid ? inr(k.highBid) : '?'}{k.variants ? ` · +${k.variants} close variant${k.variants > 1 ? 's' : ''}` : ''}</>}
                      </p>
                    </div>
                  ))}
                </div>
              </td>
              <td className={`${td} text-sm text-slate-700`}>{r.evidence}</td>
              <td className={`${tdn} font-semibold text-emerald-700`}>{r.keywords.length > 1 ? `${inr(Math.min(...r.keywords.map((k) => k.estCpf)))}–${inr(Math.max(...r.keywords.map((k) => k.estCpf)))}` : inr(r.keywords[0].estCpf)}</td>
              <td className={td}><CopyButton text={r.keywords.map((k) => `[${k.keyword}]`).join('\n')} label="Copy as exact" /></td>
            </tr>
          ))}
        </Table>
      ) : <Empty>{g ? g.note : 'Waiting for the weekly Keyword Planner run.'}</Empty>}
      {g && g.newCampaigns.length ? (
        <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3">
          <p className="text-sm font-semibold text-amber-900">Needs its own campaign (like SR_Amazon), not a courier or shipping one</p>
          {g.newCampaigns.map((c) => (
            <div key={c.name} className="mt-2 flex flex-wrap items-center gap-2 text-sm">
              <b>{c.name}</b><span className="text-xs text-slate-600">≈ {num(c.searches)} seller searches/mo:</span>
              {c.keywords.map((k) => <span key={k.keyword} className="rounded bg-white px-1.5 py-0.5 text-xs">{k.keyword} <span className="text-slate-500">{num(k.avg)}{k.growth !== null ? ` · ${pct(k.growth)}` : ''}</span></span>)}
              <NotApplicable business="lm" kind="idea" itemKey={'campaign ' + c.name} label={`New campaign: ${c.name}`} small />
            </div>
          ))}
        </div>
      ) : null}
      {g && g.notWorth.length ? <p className="mt-2 text-xs text-slate-500"><b>Checked, not worth it</b> (estimated above the Non-brand average): {g.notWorth.map((k) => `${k.keyword} (${inr(k.estCpf)})`).join(' · ')}</p> : null}
      {g && g.considered ? <p className="mt-1 text-xs text-slate-400">{g.considered} seller keywords checked · Keyword Planner data of {g.fetchedAt ? new Date(g.fetchedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '—'} · left out: competitor and courier brand names, shopper searches (e.g. “flipkart same day delivery”), cargo and international (other accounts), city and “near me” searches.</p> : null}
    </Card>
  );
}

function Opportunities({ o, a, comp, hidden, gaps }: { o: LmOpps; a: LmAnalysis; comp: CompData | null; hidden: Dismissed[]; gaps: LmGaps | null }) {
  const maxG = Math.max(0.01, ...o.themes.map((t) => Math.abs(t.growth || 0)));
  return (
    <>
      <GapsCard g={gaps} />

      <Card title="What to launch next" sub="At most 5 ideas, each backed by your own sign-ups and first recharges or by Google’s search data. STARK only suggests: you build the campaign, then make its tracking link in the UTM builder.">
        {o.ideas.length ? (
          <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
            {o.ideas.map((x) => (
              <div key={x.key} className="flex flex-col gap-2 rounded-lg border border-slate-200 p-3">
                <p className="font-semibold">{x.title}</p>
                <p className="text-sm text-slate-700">{x.why}</p>
                {x.keywords.length ? <p className="text-xs text-slate-600"><b>Keywords:</b> {x.keywords.slice(0, 10).join(' · ')}</p> : null}
                <p className="text-xs text-slate-600"><b>Budget:</b> {x.budget} · <b>Expect:</b> {x.expect}</p>
                <div className="mt-auto flex flex-wrap items-center justify-between gap-2">
                  {x.utm ? <Link href={`/google-gap?b=lm&s=utm&type=${encodeURIComponent(x.utm.type)}&theme=${encodeURIComponent(x.utm.theme)}&format=${encodeURIComponent(x.utm.format)}`} className="text-sm font-semibold text-indigo-800 underline">Make its tracking link →</Link> : <span />}
                  <NotApplicable business="lm" kind="idea" itemKey={x.key} label={x.title} />
                </div>
              </div>
            ))}
          </div>
        ) : <Empty>No strong idea yet. Ideas need gap searches with sign-ups, Keyword Planner data or the audience split (data script v15).</Empty>}
      </Card>

      <Card title="Who signs up, and who pays (last 28 days)" sub="Sign-ups and spend from Google Ads; first recharges (FTR AM) from BigQuery for this account’s campaigns. Pay rate = FTR ÷ sign-ups. Best/Weak = 30% better/worse than the average pay rate. Judge on pay rate and cost per FTR, not cost per sign-up.">
        {o.has.device ? <><p className="mb-1 text-sm font-semibold">Device</p><AudienceTable rows={o.device} label="Device" ads /></> : <Empty>Device split arrives with data script v15.</Empty>}
        {o.segments.length ? <><p className="mb-1 mt-4 text-sm font-semibold">Brand / Non-brand × new / remarketing (team’s channel labels)</p><AudienceTable rows={o.segments} label="Segment" ads={false} /></> : null}
        {o.has.states ? <><p className="mb-1 mt-4 text-sm font-semibold">States (top 15 by spend)</p><AudienceTable rows={o.states} label="State" ads /><p className="mt-1 text-xs text-slate-500">State FTR uses the billing state, filled in at first recharge, so the pay rate is FTR ÷ Google Ads sign-ups from that state.</p></> : null}
      </Card>

      <Card title="Search themes: rising and falling" sub={o.has.weekly ? `Your own search terms (impressions per week): the last 4 weeks vs the 8 before. Rising themes are demand to capture; falling ones may need less budget or new angles.` : 'Arrives with data script v15 (12 weeks of search terms).'}>
        {o.themes.length ? (
          <div className="flex flex-col gap-1">
            {o.themes.map((t) => (
              <div key={t.theme} className="grid grid-cols-[minmax(0,11rem)_minmax(0,1fr)_4rem] items-center gap-2 text-sm">
                <span className="truncate">{t.theme}</span>
                <span className="relative h-3 rounded bg-slate-100">
                  <span className={`absolute top-0 h-3 rounded ${(t.growth || 0) >= 0 ? 'left-1/2 bg-emerald-500' : 'right-1/2 bg-red-400'}`} style={{ width: `${Math.min(50, (Math.abs(t.growth || 0) / maxG) * 50)}%` }} />
                </span>
                <span className={`text-right font-semibold tabular-nums ${(t.growth || 0) >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>{t.growth === null ? 'new' : `${t.growth >= 0 ? '+' : ''}${Math.round(t.growth * 100)}%`}</span>
              </div>
            ))}
          </div>
        ) : null}
        {o.risingTerms.length ? (
          <>
            <p className="mb-1 mt-4 text-sm font-semibold">Fastest-rising searches</p>
            <Table head={['Search', 'Theme', 'Impressions / week now', 'Before', '']}>
              {o.risingTerms.map((x) => <tr key={x.term} className="border-b border-slate-100"><td className={td}>{x.term}</td><td className={td}>{x.theme}</td><td className={tdn}>{num(x.recent)}</td><td className={tdn}>{x.base ? num(x.base) : 'new'}</td><td className={td}><NotApplicable business="lm" kind="term" itemKey={x.term} label={x.term} small /></td></tr>)}
            </Table>
          </>
        ) : null}
      </Card>

      <Card title="The market: Google Keyword Planner" sub={o.has.market ? `India, Google Search, monthly searches for the last 12 months (updated ${o.market.fetchedAt ? new Date(o.market.fetchedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '—'}). Bid range = what advertisers pay for the top of the page, the closest public signal of competitor bids.` : 'Waiting for the weekly n8n Keyword Planner job (see setup). It pulls 12 months of search volume and bid ranges for your keywords, gap searches, competitor names and new ideas.'}>
        {o.has.market ? (
          <div className="flex flex-col gap-4">
            {o.market.rising.length ? <div><p className="mb-1 text-sm font-semibold text-emerald-800">Growing in the industry</p><MarketTable rows={o.market.rising} dismissable /></div> : null}
            {o.market.falling.length ? <div><p className="mb-1 text-sm font-semibold text-red-800">Shrinking in the industry</p><MarketTable rows={o.market.falling} /></div> : null}
            {o.market.untapped.length ? <div><p className="mb-1 text-sm font-semibold">Big keywords we don’t bid on</p><MarketTable rows={o.market.untapped} dismissable /></div> : null}
          </div>
        ) : null}
      </Card>

      <Card title="Competitors: what they just launched" sub="The 3 rivals launching the most new ads right now, from the competitor ad tracker (Meta Ad Library and Google Ads Transparency Center, incl. YouTube). Image and video ads without readable text are counted but not read, their newest ads, offers and top USPs, and Claude’s ideas for us. Rider and driver hiring ads are left out.">
        {comp && comp.note ? <p className="text-sm text-red-700">Competitor tracker: {comp.note}</p> : null}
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
                  <p className="text-[11px] text-slate-500">Active: Meta {num(h.channels.meta)} · Google {num(h.channels.google)} · YouTube {num(h.channels.youtube)}{h.channels.google + h.channels.youtube > 0 ? ` · ${num(h.googleReadable)} Google/YouTube ads readable` : ''}</p>
                  {h.channels.google + h.channels.youtube === 0 ? <p className="text-[11px] text-amber-800">No Google ads tracked for {h.name}: add its Google advertiser account to the tracker.</p> : null}
                  {h.newOffers.length ? <div className="flex flex-wrap gap-1">{h.newOffers.map((x) => <span key={x} className="rounded bg-orange-100 px-1.5 py-0.5 text-[11px] font-bold text-orange-900">New offer: {x}</span>)}</div> : null}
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
                    ) : <a href="/competitors?b=lm" className="text-xs text-indigo-800 underline">Write USPs in Competitor View →</a>}
                  </div>
                </article>
              );
            })}
          </div>
        ) : comp && !comp.note ? <Empty>No competitor ads in the tracker for LM yet.</Empty> : null}
        {comp && comp.usps ? <p className="mt-2 text-xs text-slate-500">USPs written {new Date(comp.usps.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}. Refresh them in <a href="/competitors?b=lm" className="underline">Competitor View</a>.</p> : null}
        {comp && comp.highlights.length ? <div className="mt-4 border-t border-slate-100 pt-3"><CompIdeas business="lm" initial={comp.ideas} trackerRun={comp.trackerRun} hiddenKeys={hidden.filter((h) => h.kind === 'comp').map((h) => h.key)} /></div> : null}
      </Card>

      <Card title="Competitor names in search" sub="No tool can show a competitor’s actual bids. Closest signals: search demand and top-of-page bid ranges for their names (Keyword Planner), and who you meet in auctions.">
        {o.market.competitors.length ? <MarketTable rows={o.market.competitors} /> : <Empty>Competitor keyword volumes arrive with the Keyword Planner job.</Empty>}
        <Link href="/google-gap?b=lm&s=competitors" className="mt-2 inline-block text-sm font-semibold text-indigo-800 underline">Open Competitors & auctions →</Link>
      </Card>

      <HiddenList business="lm" items={hidden} />
    </>
  );
}

// ---------------- landing pages ----------------

const HEALTH_LABEL: Record<string, string> = { ok: 'Loads', broken: 'Broken', 'utm-dropped': 'Drops UTM', slow: 'Slow', blocked: 'Blocked our check', error: 'Check failed', unchecked: 'Not checked' };
const HEALTH_CLS: Record<string, string> = { ok: 'bg-emerald-100 text-emerald-800', broken: 'bg-red-100 text-red-800', 'utm-dropped': 'bg-red-100 text-red-800', slow: 'bg-amber-100 text-amber-900', blocked: 'bg-slate-100 text-slate-600', error: 'bg-amber-100 text-amber-900', unchecked: 'bg-slate-50 text-slate-500' };

function Landing({ a, l, fixes, note }: { a: LmAnalysis; l: LandingAnalysis; fixes: UrlFix[]; note: string }) {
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
        {rows.length ? <UrlFixPicker business="lm" rows={rows} proposed={proposed} initial={5} /> : <Empty>Nothing to fix right now.</Empty>}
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

function Overview({ a }: { a: LmAnalysis }) {
  const T = a.totals;
  return (
    <>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Kpi label="Web spend (7 days)" value={inr(T.spend)} sub={<Delta v={change(T.spend, T.prevSpend)} goodUp />} />
        <Kpi label="Sign-ups" value={num(T.signups)} sub={<Delta v={change(T.signups, T.prevSignups)} goodUp />} />
        <Kpi label="Cost per sign-up" value={cps(T.cps)} sub={<Delta v={change(T.cps, T.prevCps)} goodUp={false} />} />
        <Kpi label="Money at stake / week" value={inr(a.atStake)} tone="border-orange-300" sub="Spend the fix list below could save or move" />
      </div>
      {a.range.hasFtr ? (
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <Kpi label="First recharges (FTR AM)" value={num(T.ftr)} tone="border-emerald-300" sub={`first recharges ${day(a.range.ftrStart)}–${day(a.range.ftrEnd)}, credited to the sign-up campaign (same as Metabase)`} />
          <Kpi label="Cost per FTR" value={cps(T.costPerFtr)} tone="border-emerald-300" sub={`web spend ${inr(T.ftrSpend)} in the same dates`} />
          <Kpi label="FTR ÷ sign-ups" value={T.ftrRate === null ? '—' : (T.ftrRate * 100).toFixed(1) + '%'} sub={`${num(T.ftrSignups)} sign-ups in the same dates (BigQuery, Google UTM)`} />
          <Kpi label="New-seller FTR" value={num(T.newFtr)} sub="of those sign-ups, recharged within 7 days; the rest of FTR AM came from older sign-ups" />
        </div>
      ) : null}

      <Card title="Fix list, biggest money first" sub="Each line opens the section with the detail. Savings are per week; growth items have no rupee figure because they add sign-ups.">
        {a.fixes.length ? (
          <ol className="flex flex-col divide-y divide-slate-100">
            {a.fixes.map((f, i) => (
              <li key={i} className="flex flex-wrap items-start justify-between gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <Link href={`/google-gap?b=lm&s=${f.section}`} className="font-semibold text-indigo-800 underline-offset-2 hover:underline">{f.title}</Link>
                  <p className="text-sm text-slate-600">{f.detail}</p>
                </div>
                {f.kind === 'save' ? <span className="whitespace-nowrap font-bold tabular-nums text-orange-800">{inr(f.perWeek)}/wk</span>
                  : <Chip cls={f.kind === 'grow' ? 'bg-emerald-100 text-emerald-800' : 'bg-violet-100 text-violet-800'}>{f.kind === 'grow' ? 'More sign-ups' : 'Fix'}</Chip>}
              </li>
            ))}
          </ol>
        ) : <Empty>Nothing to fix this week.</Empty>}
      </Card>

      <Card title="Where the money goes (7 days)" sub="All Google spend. Cost per sign-up is shown for web campaigns only; app campaigns are judged on app sign-ups.">
        <Table head={['Group', 'Spend', 'Share', 'Sign-ups', 'Cost/sign-up', 'FTR AM (28d)', 'Cost/FTR (28d)', 'Campaigns']}>
          {a.mix.map((m) => (
            <tr key={m.group} className="border-b border-slate-100">
              <td className={td}><span className={`mr-2 inline-block h-2.5 w-2.5 rounded-sm ${GROUP_COLOR[m.group]}`} aria-hidden />{m.group}</td>
              <td className={tdn}>{inr(m.spend)}</td>
              <td className={tdn}>
                <span className="inline-flex items-center gap-2"><span className="hidden h-2 w-24 rounded bg-slate-100 sm:inline-block"><span className={`block h-2 rounded ${GROUP_COLOR[m.group]}`} style={{ width: `${Math.max(2, m.share * 100)}%` }} /></span>{pct(m.share)}</span>
              </td>
              <td className={tdn}>{m.cps === null ? '—' : num(m.signups)}</td>
              <td className={tdn}>{cps(m.cps)}</td>
              <td className={tdn}>{a.range.hasFtr ? num(m.ftr) : '—'}</td>
              <td className={`${tdn} font-semibold`}>{cps(m.costPerFtr)}</td>
              <td className={tdn}>{m.campaigns}</td>
            </tr>
          ))}
        </Table>
      </Card>

      {a.range.hasFtr && a.ftrChannels && a.ftrChannels.length ? (
        <Card title={`First recharges by channel, ${day(a.range.ftrStart)}–${day(a.range.ftrEnd)}`} sub="All sellers in BigQuery, by the UTM they signed up with. FTR AM: first recharges in these dates, whenever the seller signed up. New-seller FTR: signed up in these dates and recharged within 7 days.">
          <Table head={['Channel', 'FTR AM', 'Share', 'Sign-ups', 'New-seller FTR', 'New-seller rate']}>
            {a.ftrChannels.map((c) => (
              <tr key={c.channel} className={`border-b border-slate-100 ${c.channel === 'Google Ads (this account)' ? 'bg-emerald-50/60 font-semibold' : ''}`}>
                <td className={td}>{c.channel}</td>
                <td className={tdn}>{num(c.ftr)}</td>
                <td className={tdn}>{pct(c.share)}</td>
                <td className={tdn}>{num(c.signups)}</td>
                <td className={tdn}>{num(c.newFtr)}</td>
                <td className={tdn}>{c.signups > 0 ? ((c.newFtr / c.signups) * 100).toFixed(1) + '%' : '—'}</td>
              </tr>
            ))}
          </Table>
        </Card>
      ) : null}
    </>
  );
}

function UtmBadge({ c }: { c: LmAnalysis['campaigns'][number] }) {
  const u = c.utm;
  if (!u) return null;
  if (u.status === 'low' || u.status === 'none') return <span className="mt-1 inline-block whitespace-nowrap rounded bg-red-100 px-1.5 py-0.5 text-[11px] font-semibold text-red-800" title={`Last 4 weeks: ${Math.round(u.adsSignups)} Google Ads sign-ups, ${Math.round(u.utmSignups)} credited in BigQuery (${(u.capture || 0).toFixed(2)} each; before: ${(u.baseCapture || 0).toFixed(2)}). FTR follows the sign-up UTM, so it is undercounted.`}>UTM lost vs its past</span>;
  if (u.status === 'high') return <span className="mt-1 inline-block whitespace-nowrap rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800" title={`${Math.round(u.adsSignups)} Google Ads sign-ups → ${Math.round(u.utmSignups)} in BigQuery. FTR may be overcounted.`}>UTM over-credited</span>;
  if (u.termIssue && c.group !== 'PMax') return <span className="mt-1 inline-block whitespace-nowrap rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600" title={u.termIssue}>keyword not tracked</span>;
  return null;
}

function Campaigns({ a, params, link }: { a: LmAnalysis; params: Params; link: (p: Params) => string }) {
  const groups: Group[] = ['Brand', 'Non-brand', 'Competitor', 'PMax', 'App', 'Display'];
  const g = groups.indexOf(params.g as Group) >= 0 ? (params.g as Group) : null;
  const list = a.campaigns.filter((c) => (g ? c.group === g : c.group !== 'App' && c.group !== 'Display'));
  const open = params.c ? a.campaigns.find((c) => c.name === params.c) : undefined;
  const ags = open ? a.adGroups[open.name] || [] : [];
  return (
    <>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Campaign group">
        <Link href={link({ g: undefined, c: undefined })} className={`rounded-full border px-3 py-1.5 text-sm ${!g ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-slate-300 bg-white'}`}>All web</Link>
        {groups.filter((x) => a.campaigns.some((c) => c.group === x)).map((x) => (
          <Link key={x} href={link({ g: x, c: undefined })} className={`rounded-full border px-3 py-1.5 text-sm ${g === x ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-slate-300 bg-white'}`}>{x}</Link>
        ))}
      </div>

      {open ? (
        <Card title={`Ad groups in ${open.name}`} sub={`7 days · campaign cost per sign-up ${cps(open.cps)} · judged against the campaign`} right={<Link href={link({ c: undefined, g: params.g })} className="text-sm text-indigo-700 underline">Close</Link>}>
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
      ) : null}

      <Card title="Campaigns, judged against their own group" sub={`Brand vs Brand, Non-brand vs Non-brand. Cut: ${inr(LM_RULES.cutMinSpend)}+ for ≤1 sign-up. Costly: ${LM_RULES.costlyRatio}× the group. Scale: cheaper than the group and losing ${Math.round(LM_RULES.scaleLostBudget * 100)}%+ of searches to budget. Click a campaign for its ad groups.${a.range.hasFtr ? ` With BigQuery: campaigns that spent ${inr(LM_RULES.ftrMinSpend)}+ between ${day(a.range.ftrStart)} and ${day(a.range.ftrEnd)} are judged on cost per first recharge (FTR AM, as in Metabase), not sign-ups.` : ''}`}>
        <Table head={['Campaign', 'Spend', 'Sign-ups', 'Cost/sign-up', 'vs group', 'Shown', 'Lost: budget', 'Lost: rank', 'Cost/FTR', 'Verdict']}>
          {list.map((c) => (
            <tr key={c.name} className={`border-b border-slate-100 ${open && open.name === c.name ? 'bg-indigo-50' : ''}`}>
              <td className={`${td} max-w-xs`}>
                <Link href={link({ c: c.name, g: params.g })} className="font-medium text-indigo-800 hover:underline">{c.name}</Link>
                <span className="block text-xs text-slate-500">{c.group} · {c.judgedOn === 'ftr' ? <b className="font-semibold text-emerald-800">on paying sellers: </b> : null}{c.why}</span>
              </td>
              <td className={tdn}>{inr(c.spend)}</td>
              <td className={tdn}>{num(c.signups)}</td>
              <td className={tdn}>{cps(c.cps)}</td>
              <td className={tdn}>{c.ratio === null ? '—' : c.ratio.toFixed(1) + '×'}</td>
              <td className={tdn}>{pct(c.impressionShare)}</td>
              <td className={`${tdn} ${(c.lostBudget || 0) >= 0.1 ? 'font-semibold text-amber-800' : ''}`}>{pct(c.lostBudget)}</td>
              <td className={tdn}>{pct(c.lostRank)}</td>
              <td className={tdn} title={a.range.hasFtr ? `Spend ${day(a.range.ftrStart)}–${day(a.range.ftrEnd)} ÷ first recharges in those dates credited to this campaign (FTR AM)` : 'Arrives with BigQuery access'}>{a.range.hasFtr ? <>{cps(c.costPerFtr)}<span className="block text-xs text-slate-500">{c.ftr === null ? '' : `${num(c.ftr)} FTR${c.newFtr ? ` · ${num(c.newFtr)} new` : ''}`}</span><UtmBadge c={c} /></> : <span className="text-slate-400">—</span>}</td>
              <td className={tdn}><Chip cls={VERDICT[c.verdict]}>{c.verdict}</Chip></td>
            </tr>
          ))}
        </Table>
      </Card>
    </>
  );
}

function Keywords({ a, params, link, all, negs, negNote, labelStatus }: { a: LmAnalysis; params: Params; link: (p: Params) => string; all: boolean; negs: NegativeChange[]; negNote: string; labelStatus: { total: number; labelled: number; note: string } }) {
  // Negatives are proposed for Search campaigns only (PMax and App don't take keyword negatives here).
  const searchCamp = (c: string) => { const x = a.campaigns.find((k) => k.name === c); return !x || x.channel === 'SEARCH'; };
  const proposed: Record<string, string> = {};
  negs.forEach((nc) => {
    if (nc.op !== 'add' || ['queued', 'awaiting', 'preview', 'applied'].indexOf(nc.status) < 0) return;
    proposed[`${nc.campaign}|${nc.adGroup}|${nc.text}|${nc.matchType}`.toLowerCase()] = nc.status === 'applied' ? 'Added' : 'Sent for approval';
  });
  const termRow = (x: LmAnalysis['terms']['wasted'][number], reason: string): NegRow => ({
    campaign: x.campaign, text: cleanKeyword(x.term), matchType: 'EXACT', cost: x.cost, signups: x.signups, clicks: x.clicks,
    recentCost: a.range.hasRecent ? x.recentCost : undefined, reason,
    detail: `matched “${x.keyword}” (${x.matchType.toLowerCase()}) in ${x.adGroup}`,
  });
  const k = KW_TABS.find((x) => x.key === params.k) ? (params.k as string) : 'wasted';
  const cap = (n: number) => (all ? n : Math.min(n, 25));
  const T = a.terms, K = a.keywords;
  const D = a.range.termDays;
  const tabCount: Record<string, number> = {
    wasted: T.wasted.length, words: T.words.length, intent: T.byIntent.length, potential: T.potential.length, winners: T.winners.length,
    quality: K.notRelevant.length + K.lowQuality.length, dupes: K.duplicates.length, priority: K.priority.length,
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
      {labelStatus.note ? <p className="text-xs text-amber-800">Intent labels unavailable: {labelStatus.note}</p> : <IntentLabeler business="lm" total={labelStatus.total} labelled={labelStatus.labelled} />}
      <p className="text-xs text-slate-500">Search terms: last {D} days{a.range.hasRecent ? ', with the last 30 days alongside' : ''} · keywords: last 30 days · enabled campaigns and ad groups · {num(T.covered)} search terms covering {inr(T.termSpend)} (the script sends the top searches by spend) · {num(K.count)} keywords.</p>

      {k === 'wasted' && (
        <Card title="Search terms that cost money and brought no sign-ups"
          sub={`Over ${D} days: ${LM_RULES.termMinClicks}+ clicks, at least ${inr(LM_RULES.termMinWaste)} and ${LM_RULES.termWasteRatio}× their campaign’s cost per sign-up, zero sign-ups${a.range.hasRecent ? ', and still spending in the last 30 days' : ''}${T.labelled ? ', and low intent (login, tracking, not a customer)' : ', and not a seller, price or competitor search'}. For login, tracking and not-a-customer searches, sign-ups don’t count (they never recharge), so ₹${LM_RULES.termMinWaste}+ and ${LM_RULES.termMinClicks}+ clicks is enough. Terms already added as negatives are left out. Total ${inr(T.wastedCost)} (about ${inr((T.wastedCost * 7) / D)} a week).`}
          right={T.wasted.length ? <CopyButton label="Copy as [exact] negatives" text={T.wasted.map((x) => `[${x.term}]`).join('\n')} note="Review, then paste into the campaign's negative keywords" /> : null}>
          {T.wasted.length ? (
            <NegativePicker business="lm" proposed={proposed} cap={all ? 1000 : 25} days={D}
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
                    {negRows.length ? <NegativePicker business="lm" proposed={proposed} cap={all ? 1000 : 20} days={D} rows={negRows} /> : <Empty>Every campaign where these words spend also uses them in its own keywords, so none is offered as a negative.</Empty>}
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
                <NegativePicker business="lm" proposed={proposed} cap={10} days={D}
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

      {k === 'potential' && (
        <Card title="Potential keywords: high-intent searches that aren’t keywords yet"
          sub={`Seller, price and competitor searches with 5+ clicks in ${D} days (and personal-parcel searches once they bring sign-ups) that aren’t a keyword anywhere in the account. Not converting yet doesn’t make them bad: give the best ones an exact keyword with their own ad group, copy and landing page, then judge them.`}
          right={T.potential.length ? <CopyButton label="Copy as [exact] keywords" text={T.potential.map((x) => `[${x.term}]`).join('\n')} /> : null}>
          {!T.labelled ? <p className="mb-3 rounded-md bg-amber-50 p-2 text-sm text-amber-900">Only searches matched by the fixed rules are judged so far. Label the searches with Claude (above) to fill this list.</p> : null}
          {T.potential.length ? (
            <>
              <Table head={['Search term', 'Intent', 'Campaign · ad group', 'Clicks', 'Cost', 'Sign-ups', 'Cost/sign-up']} numFrom={3}>
                {T.potential.slice(0, cap(T.potential.length)).map((x, i) => (
                  <tr key={i} className="border-b border-slate-100">
                    <td className={`${td} font-medium`}>{x.term}<span className="block text-xs font-normal text-slate-500">came in through “{x.keyword}” ({x.matchType.toLowerCase()})</span></td>
                    <td className={`${td} text-xs`}>{x.intent ? INTENT_LABEL[x.intent] : '—'}</td>
                    <td className={`${td} text-xs text-slate-600`}>{x.campaign}<br />{x.adGroup}</td>
                    <td className={tdn}>{num(x.clicks)}</td>
                    <td className={tdn}>{inr(x.cost)}</td>
                    <td className={tdn}>{num(x.signups)}</td>
                    <td className={tdn}>{cps(x.cps)}</td>
                  </tr>
                ))}
              </Table>
              <More shown={25} total={all ? 0 : T.potential.length} href={link({ k, all: '1' })} />
            </>
          ) : <Empty>No high-intent searches missing as keywords.</Empty>}
        </Card>
      )}

      {k === 'winners' && (
        <Card title="Missed winners: converting searches that aren’t keywords yet"
          sub={`${LM_RULES.winnerMinSignups}+ sign-ups in ${D} days, at or below their campaign’s cost per sign-up, and not a keyword anywhere in the account. Adding them as exact keywords gives you control over bids and copy.`}
          right={T.winners.length ? <CopyButton label="Copy as [exact] keywords" text={T.winners.map((w) => `[${w.term}]`).join('\n')} /> : null}>
          {T.winners.length ? (
            <>
              <Table head={['Search term', 'Best campaign · ad group', 'Sign-ups', 'Cost', 'Cost/sign-up', 'Campaign cost/sign-up']} numFrom={2}>
                {T.winners.slice(0, cap(T.winners.length)).map((w) => (
                  <tr key={w.term} className="border-b border-slate-100">
                    <td className={`${td} font-medium`}>{w.term}<span className="block text-xs font-normal text-slate-500">came in through “{w.matchedKeyword}”</span></td>
                    <td className={`${td} text-xs text-slate-600`}>{w.campaign}<br />{w.adGroup}</td>
                    <td className={tdn}>{num(w.signups)}</td>
                    <td className={tdn}>{inr(w.cost)}</td>
                    <td className={`${tdn} font-semibold text-emerald-700`}>{cps(w.cps)}</td>
                    <td className={tdn}>{cps(w.campaignCps)}</td>
                  </tr>
                ))}
              </Table>
              <More shown={25} total={all ? 0 : T.winners.length} href={link({ k, all: '1' })} />
            </>
          ) : <Empty>No converting searches missing as keywords.</Empty>}
        </Card>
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

      {k === 'dupes' && (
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

      {k === 'priority' && (
        <Card title="Priority keywords: how often they show" sub="Your 15 biggest keywords by spend. Shown = impression share. Lost to rank means bids or Quality Score are too low; budget losses are on the campaign (see Campaigns).">
          <Table head={['Keyword', 'Campaign', 'Cost', 'Sign-ups', 'Cost/sign-up', 'QS', 'Shown', 'Lost: rank']} numFrom={2}>
            {K.priority.map((x, i) => (
              <tr key={i} className="border-b border-slate-100">
                <td className={`${td} font-medium`}>{x.keyword} <span className="text-xs text-slate-500">({x.matchType.toLowerCase()})</span></td>
                <td className={`${td} text-xs text-slate-600`}>{x.campaign}</td>
                <td className={tdn}>{inr(x.cost)}</td>
                <td className={tdn}>{num(x.signups)}</td>
                <td className={tdn}>{cps(x.cps)}</td>
                <td className={tdn}>{x.qs === null ? '—' : x.qs}</td>
                <td className={tdn}>{pct(x.impressionShare)}</td>
                <td className={`${tdn} ${(x.lostRank || 0) >= 0.3 ? 'font-semibold text-amber-800' : ''}`}>{pct(x.lostRank)}</td>
              </tr>
            ))}
          </Table>
        </Card>
      )}
      <Card title="Negatives sent for approval" sub="Status from the “STARK apply” script in the LM account. Each one needs a Yes in the “Approvals” tab of the LM sheet before it goes live. Undo proposes removing it again.">
        {negNote ? <p className="text-sm text-amber-800">{negNote}</p> : <NegativesLog initial={negs} />}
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

function Copy({ a, link, all }: { a: LmAnalysis; link: (p: Params) => string; all: boolean }) {
  const C = a.copy;
  const groups = all ? C.adGroups : C.adGroups.slice(0, 12);
  const strengthOrder = ['EXCELLENT', 'GOOD', 'AVERAGE', 'POOR', 'PENDING', 'UNKNOWN'];
  return (
    <>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Kpi label="Best lines" value={num(C.counts.Best)} tone="border-emerald-300" />
        <Kpi label="Good lines" value={num(C.counts.Good)} />
        <Kpi label="Low lines" value={num(C.counts.Low)} tone="border-red-300" />
        <Kpi label="Too early to rate" value={num(C.counts['Too early'])} sub={`under ${num(LM_RULES.assetMinImpr)} impressions or too few sign-ups yet`} />
      </div>
      <p className="text-sm text-slate-600">
        Google no longer rates single ad lines, so STARK rates each headline and description against the other lines of the same ad group: sign-ups per 1,000 impressions over 30 days.
        <b> Low</b> = under half the ad group’s rate, <b>Best</b> = 1.5× or more. Replace Low lines with the angle of the Best ones.
      </p>

      <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border-2 border-indigo-500 bg-indigo-50 p-5">
        <div className="min-w-0 flex-1 text-sm text-indigo-950">
          <p className="text-base font-semibold">Replace Low lines: send them for approval</p>
          <ol className="mt-1 list-decimal pl-5">
            <li>Open the rewrite page and add LM’s <b>approved offers</b> once (Claude only writes prices and claims from that list).</li>
            <li>Click <b>Suggest</b> on an ad group (or <b>Suggest for all</b>): Claude writes 2–3 replacements per Low line.</li>
            <li>Pick one per line and click <b>Send for approval</b>. It goes to the Approvals sheet; nothing changes until someone types Yes.</li>
          </ol>
        </div>
        <Link href="/google-gap/assets?b=lm" className="rounded-md bg-indigo-600 px-5 py-3 text-sm font-semibold text-white hover:bg-indigo-700">Rewrite Low lines with Claude →</Link>
      </section>

      <Card title="Ad groups with Low lines" sub="Biggest spend first. The Best lines in the same ad group show what works there.">
        {groups.length ? (
          <div className="flex flex-col gap-4">
            {groups.map((g) => (
              <div key={g.campaign + g.adGroup} className="rounded-lg border border-slate-200 p-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-sm font-semibold">{g.adGroup} <span className="font-normal text-slate-500">· {g.campaign} · {inr(g.cost)} in 30 days</span></p>
                  <Link href="/google-gap/assets?b=lm" className="text-xs font-semibold text-indigo-700 underline">Rewrite these with Claude →</Link>
                </div>
                <div className="mt-2 grid gap-3 md:grid-cols-2">
                  <div>
                    <p className="text-xs font-semibold uppercase text-red-700">Low: replace</p>
                    <ul className="mt-1 flex flex-col gap-1 text-sm">
                      {g.low.map((x, i) => (
                        <li key={i} className="rounded bg-red-50 px-2 py-1">
                          “{x.text}” <span className="text-xs text-slate-600">· {x.field === 'HEADLINE' ? 'headline' : 'description'} · {num(x.impressions)} impr · {x.ratio === null ? '—' : Math.round(x.ratio * 100) + '% of the ad group rate'}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <p className="text-xs font-semibold uppercase text-emerald-700">Best in this ad group</p>
                    {g.best.length ? (
                      <ul className="mt-1 flex flex-col gap-1 text-sm">
                        {g.best.slice(0, 4).map((x, i) => (
                          <li key={i} className="rounded bg-emerald-50 px-2 py-1">“{x.text}” <span className="text-xs text-slate-600">· {x.ratio === null ? '' : (x.ratio).toFixed(1) + '× the rate'}</span></li>
                        ))}
                      </ul>
                    ) : <p className="mt-1 text-sm text-slate-500">No line stands out yet.</p>}
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : <Empty>No Low lines this month.</Empty>}
        <More shown={12} total={all ? 0 : C.adGroups.length} href={link({ all: '1' })} />
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-indigo-50 p-3 text-sm text-indigo-950">
          <p>Claude writes 2–3 replacements for each Low line, using only LM’s approved offers. Picked ones go to the “Approvals” sheet; nothing changes until someone types Yes.</p>
          <Link href="/google-gap/assets?b=lm" className="rounded-md bg-indigo-600 px-4 py-2 font-semibold text-white hover:bg-indigo-700">Rewrite Low lines with Claude →</Link>
        </div>
      </Card>

      <Card title="Ad strength" sub="Google’s rating of each enabled responsive search ad with impressions (30 days). Poor ads usually have too few or too similar headlines.">
        <div className="mb-3 flex flex-wrap gap-2">
          {strengthOrder.filter((s) => C.strength[s]).map((s) => (
            <Chip key={s} cls={s === 'POOR' ? 'bg-red-100 text-red-800' : s === 'AVERAGE' ? 'bg-amber-100 text-amber-900' : s === 'EXCELLENT' || s === 'GOOD' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-700'}>
              {s.charAt(0) + s.slice(1).toLowerCase()}: {C.strength[s]}
            </Chip>
          ))}
        </div>
        {C.weakAds.length ? (
          <Table head={['Ad group', 'Strength', 'Headlines', 'Descriptions', 'Cost', 'Conversions']} numFrom={2}>
            {C.weakAds.slice(0, all ? C.weakAds.length : 15).map((x) => (
              <tr key={x.adId} className="border-b border-slate-100">
                <td className={`${td} text-xs`}>{x.adGroup}<span className="block text-slate-500">{x.campaign}</span></td>
                <td className={td}><Chip cls={x.strength === 'POOR' ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-900'}>{x.strength.charAt(0) + x.strength.slice(1).toLowerCase()}</Chip></td>
                <td className={tdn}>{x.headlines} / 15</td>
                <td className={tdn}>{x.descriptions} / 4</td>
                <td className={tdn}>{inr(x.cost)}</td>
                <td className={tdn}>{num(x.conversions)}</td>
              </tr>
            ))}
          </Table>
        ) : null}
      </Card>
    </>
  );
}

function Competitors({ a }: { a: LmAnalysis }) {
  const C = a.competitors;
  const auctionCols = ['display_url_domain', 'scope', 'impression_share', 'overlap_rate', 'position_above_rate', 'top_of_page_rate', 'outranking_share'];
  const fmt = (v: any) => { const x = Number(v); return v === '' || v === undefined ? '—' : isFinite(x) && x <= 1 ? Math.round(x * 100) + '%' : String(v); };
  return (
    <>
      <Card title="How often your ads show: Brand, Non-brand, Competitor (7 days)" sub="Spend-weighted across each group’s search campaigns. Lost to budget = the campaign ran out of money; lost to rank = bids or Quality Score too low.">
        <Table head={['Group', 'Spend', 'Shown', 'Lost: budget', 'Lost: rank']}>
          {C.share.map((s) => (
            <tr key={s.group} className="border-b border-slate-100">
              <td className={`${td} font-medium`}>{s.group}</td>
              <td className={tdn}>{inr(s.spend)}</td>
              <td className={tdn}>{pct(s.impressionShare)}</td>
              <td className={`${tdn} ${(s.lostBudget || 0) >= 0.1 ? 'font-semibold text-amber-800' : ''}`}>{pct(s.lostBudget)}</td>
              <td className={tdn}>{pct(s.lostRank)}</td>
            </tr>
          ))}
        </Table>
        {C.share.some((s) => s.group === 'Brand' && (s.lostBudget || 0) >= 0.1) ? (
          <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-950">Brand searches are your cheapest sign-ups, yet some don’t show an ad because of budget. Competitors bidding on “shiprocket” get those clicks.</p>
        ) : null}
      </Card>

      <Card title="Competitor searches you already pay for" sub={`Search terms (last ${a.range.termDays} days) that name a competitor, across all campaigns. Most run in non-competitor campaigns; their cost per sign-up shows whether a dedicated competitor campaign is worth it.`}>
        {C.searches.length ? (
          <Table head={['Competitor', 'Cost', 'Sign-ups', 'Cost/sign-up', 'In competitor campaign', 'In other campaigns']}>
            {C.searches.map((s) => (
              <tr key={s.name} className="border-b border-slate-100">
                <td className={`${td} font-medium capitalize`}>{s.name}<span className="block text-xs font-normal normal-case text-slate-500">{s.campaigns.slice(0, 3).join(', ')}{s.campaigns.length > 3 ? ` +${s.campaigns.length - 3}` : ''}</span></td>
                <td className={tdn}>{inr(s.cost)}</td>
                <td className={tdn}>{num(s.signups)}</td>
                <td className={`${tdn} ${s.cps !== null && a.totals.cps !== null && s.cps <= a.totals.cps * 1.2 ? 'font-semibold text-emerald-700' : ''}`}>{cps(s.cps)}</td>
                <td className={tdn}>{inr(s.inCompetitorCampaigns)}</td>
                <td className={tdn}>{inr(s.inOtherCampaigns)}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No competitor-name searches with ₹500+ this month.</Empty>}
      </Card>

      <Card title="Auction insights" sub={C.auctionWeek ? `Week ending ${day(C.auctionWeek)}, pasted from Google Ads.` : 'Google doesn’t let scripts read auction insights, so they’re pasted in by hand.'}>
        {C.auctions.length ? (
          <Table head={['Competitor domain', 'Scope', 'Impression share', 'Overlap', 'Above you', 'Top of page', 'You outrank them']} numFrom={2}>
            {C.auctions.map((r, i) => (
              <tr key={i} className="border-b border-slate-100">
                {auctionCols.map((c, j) => <td key={c} className={j < 2 ? td : tdn}>{j < 2 ? String(r[c] || '') : fmt(r[c])}</td>)}
              </tr>
            ))}
          </Table>
        ) : (
          <Empty>
            Nothing pasted yet. Weekly: Google Ads → Insights and reports → Auction insights → pick Brand, Non-brand or Competitor campaigns, last 7 days → download →
            paste the rows into the <b>auction_insights_upload</b> tab of “STARK – LM Google Ads” (week_ending = last date, scope = Brand / Non-brand / Competitor). The next run brings it here.
          </Empty>
        )}
      </Card>
    </>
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

function Tracking({ a, fixes = [] }: { a: LmAnalysis; fixes?: UrlFix[] }) {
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
                <UtmFixRows business="lm" rows={c.rows} proposed={proposed} />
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
