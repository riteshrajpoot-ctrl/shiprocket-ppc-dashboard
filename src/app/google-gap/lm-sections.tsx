// LM Google, 7-section layout (design agreed 17 Dec 2026): Overview, Campaigns & budget, Wasted spend, Ad copy,
// Opportunities, Competitors, Tracking & landing pages. Server components; charts and search are client components.
import Link from 'next/link';
import { TrendPanel, MoneyDonut, ChannelBars, Spark, FilterBox, AuctionBubbles, GROUP_COLOR, type AuctionRow } from '../../components/lm-charts';
import NegativePicker, { type NegRow } from '../../components/negative-picker';
import { NotApplicable } from '../../components/not-applicable';
import type { LmAnalysis, LmAsset, LmCampaign } from '../../lib/google/lm';
import type { LmCharts } from '../../lib/google/lm-charts';
import type { Move } from '../../lib/google/lm-opps2';
import type { CompSearches } from '../../lib/google/lm-comp';

const inr = (v: number) => '₹' + Math.round(v).toLocaleString('en-IN');
const num = (v: number) => Math.round(v).toLocaleString('en-IN');
const cps = (v: number | null) => (v === null ? '—' : inr(v));
const pct = (v: number | null, d = 0) => (v === null ? '—' : (v * 100).toFixed(d) + '%');
const day = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });

export function Block({ title, sub, right, children, id, tag }: { title: string; sub?: React.ReactNode; right?: React.ReactNode; children: React.ReactNode; id?: string; tag?: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-20 rounded-2xl border border-slate-200 bg-white p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-bold text-slate-900">{title} {tag}</h2>
        {right}
      </div>
      {sub ? <p className="mt-1 text-sm leading-relaxed text-slate-600">{sub}</p> : null}
      <div className="mt-4">{children}</div>
    </section>
  );
}
const Empty = ({ children }: { children: React.ReactNode }) => <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600">{children}</p>;
const Insight = ({ children }: { children: React.ReactNode }) => <p className="mt-3 text-sm text-slate-700"><b>Insight:</b> {children}</p>;

// ======================= 1 · OVERVIEW =======================
export type TopAction = { key: string; kind: string; title: string; why: string; impact: string; cta: string; href: string };
const KIND_COLOR: Record<string, string> = { 'What changed': 'text-orange-300', Budget: 'text-red-300', 'Save money': 'text-red-300', 'Missing keywords': 'text-emerald-300', Location: 'text-sky-300', 'New campaign': 'text-violet-300', Fix: 'text-amber-300', Grow: 'text-emerald-300' };

export function topActions(a: LmAnalysis, moves: Move[], shown: (key: string) => boolean, bk: string = 'lm'): TopAction[] {
  const out: TopAction[] = moves.map((m) => ({ key: m.key, kind: m.kind, title: m.title, why: m.why, impact: m.impact, cta: m.cta, href: m.href.startsWith('#') ? `/google-gap?b=${bk}&s=opportunities${m.href}` : m.href.replace('b=lm', `b=${bk}`) }));
  const SECTION_ALIAS: Record<string, string> = { impact: 'overview', budget: 'campaigns', landing: 'tracking' };
  a.fixes.slice().sort((p, q) => q.perWeek - p.perWeek).forEach((f) => {
    const key = 'fix|' + f.title;
    const camp = (f.title.match(/(SR[_A-Za-z0-9'\/-]+|Sok_[_A-Za-z0-9'\/-]+)/) || [])[1];
    if (out.length >= 5 || !shown(key) || out.some((x) => x.title === f.title || (camp && (x.title + ' ' + x.why).includes(camp)))) return;
    out.push({ key, kind: f.kind === 'save' ? 'Save money' : f.kind === 'grow' ? 'Grow' : 'Fix', title: f.title, why: f.detail, impact: f.kind === 'save' ? `save ≈ ${inr(f.perWeek)}/week` : f.kind === 'grow' ? 'more FTR' : 'fix tracking', cta: 'Open', href: `/google-gap?b=${bk}&s=${SECTION_ALIAS[f.section] || f.section}` });
  });
  return out.slice(0, 5);
}

export function OverviewV2({ a, charts, actions, impact, bk = 'lm' }: { a: LmAnalysis; charts: LmCharts | null; actions: TopAction[]; impact: React.ReactNode; bk?: string }) {
  // Money split over the FTR window: spend, FTR and cost per FTR per group (web campaigns only).
  const groups: Record<string, { spend: number; ftr: number; signups: number }> = {};
  a.campaigns.filter((c) => c.group !== 'App').forEach((c) => { const g = groups[c.group] || (groups[c.group] = { spend: 0, ftr: 0, signups: 0 }); g.spend += c.ftrSpend; g.ftr += c.ftr || 0; g.signups += c.ftrSignups; });
  const mix = Object.keys(groups).map((k) => ({ name: k, spend: groups[k].spend, ftr: groups[k].ftr, signups: groups[k].signups, costPerFtr: groups[k].ftr ? groups[k].spend / groups[k].ftr : null })).filter((x) => x.spend > 0).sort((p, q) => q.spend - p.spend);
  const best = mix.filter((x) => x.costPerFtr).sort((p, q) => (p.costPerFtr || 0) - (q.costPerFtr || 0))[0];
  const big = mix[0];
  const chRows = (a.ftrChannels || []).map((c) => ({ channel: c.channel, signups: c.signups, ftr: c.ftr }));
  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="top5" className="rounded-2xl bg-slate-900 p-5 text-white">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="top5" className="text-xl font-bold">This week’s top {actions.length || 5} actions</h2>
          <span className="text-xs text-slate-400">Save money and grow, in one list · biggest FTR impact first · ✕ Not applicable hides one for good</span>
        </div>
        {actions.length ? (
          <ol className="mt-4 flex flex-col gap-2.5">
            {actions.map((x, i) => (
              <li key={x.key} className="grid grid-cols-[32px_minmax(0,1fr)] gap-3 rounded-xl bg-slate-800 p-3.5 md:grid-cols-[32px_minmax(0,1fr)_auto]">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-orange-400 font-extrabold text-slate-900">{i + 1}</span>
                <div className="min-w-0">
                  <span className={`text-xs font-bold ${KIND_COLOR[x.kind] || 'text-slate-300'}`}>{x.kind}</span>
                  <p className="mt-0.5 font-bold [overflow-wrap:anywhere]">{x.title}</p>
                  <p className="mt-0.5 text-sm leading-relaxed text-slate-300 [overflow-wrap:anywhere]">{x.why}</p>
                  <p className="mt-1 text-sm font-extrabold tabular-nums text-emerald-300">{x.impact}</p>
                </div>
                <div className="col-span-2 flex items-start md:col-span-1">
                  <div className="flex gap-1.5">
                    <Link href={x.href} className="inline-flex min-h-[36px] items-center rounded-lg bg-orange-500 px-3 text-xs font-bold text-white hover:bg-orange-600">{x.cta}</Link>
                    <span className="[&_button]:border-slate-600 [&_button]:bg-transparent [&_button]:text-slate-300 [&_button:hover]:bg-slate-700"><NotApplicable business={bk as any} kind="idea" itemKey={x.key} label={x.title} small /></span>
                  </div>
                </div>
              </li>
            ))}
          </ol>
        ) : <p className="mt-4 text-sm text-slate-400">Nothing stands out this week.</p>}
      </section>

      <Block title="Web spend, sign-ups and FTR" sub="Daily. Web spend = Search, PMax and Display; app campaigns are excluded because app sign-ups carry no UTM, so their FTR can’t be matched.">
        {charts && charts.days.length ? <TrendPanel days={charts.days} groups={charts.groups} ftrUntil={charts.ftrUntil} /> : <Empty>Daily data arrives with the next script run.</Empty>}
      </Block>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <Block title="Where the money goes" sub={a.range.hasFtr ? `Web spend and FTR ${day(a.range.ftrStart)}–${day(a.range.ftrEnd)}. Hover or tap a group.` : 'Web spend by group.'}>
          {mix.length ? <MoneyDonut rows={mix} /> : <Empty>No spend yet.</Empty>}
          {best && big && best.name !== big.name ? <Insight>{big.name} takes the most money ({Math.round((big.spend / mix.reduce((z, x) => z + x.spend, 0)) * 100)}%){big.costPerFtr ? ` at ${inr(big.costPerFtr)} per FTR` : ''}; {best.name} turns money into FTR cheapest ({cps(best.costPerFtr)} per FTR).</Insight> : null}
        </Block>
        <Block title="FTR by channel" sub={a.range.hasFtr ? `All sellers in BigQuery by sign-up channel, ${day(a.range.ftrStart)}–${day(a.range.ftrEnd)}. Switch between FTR, sign-up → FTR % and sign-ups.` : undefined}>
          {chRows.length ? <ChannelBars rows={chRows} /> : <Empty>Arrives with BigQuery.</Empty>}
        </Block>
      </div>

      {impact}
    </div>
  );
}

// ======================= 2 · CAMPAIGNS (table; budget cards follow from lm-view) =======================
const VERDICT_CLS: Record<string, string> = { Scale: 'bg-emerald-100 text-emerald-800', Keep: 'bg-slate-100 text-slate-700', Watch: 'bg-amber-100 text-amber-900', Costly: 'bg-orange-100 text-orange-900', Cut: 'bg-red-100 text-red-800', 'Check tracking': 'bg-violet-100 text-violet-800' };
export function CampaignsTable({ a, charts, link, open, utmBadge }: { a: LmAnalysis; charts: LmCharts | null; link: (c: string) => string; open?: string; utmBadge: (c: LmCampaign) => React.ReactNode }) {
  const list = a.campaigns.filter((c) => c.group !== 'App');
  const nb = a.campaigns.filter((c) => c.group === 'Non-brand' && (c.ftr || 0) > 0);
  const nbAvg = nb.reduce((z, c) => z + (c.ftr || 0), 0) ? nb.reduce((z, c) => z + c.ftrSpend, 0) / nb.reduce((z, c) => z + (c.ftr || 0), 0) : null;
  const verdicts = Array.from(new Set(list.map((c) => c.verdict)));
  return (
    <Block title="Campaigns, judged on FTR" id="campaigns-table"
      sub={<>Spend and sign-ups: last 7 days. FTR, sign-up → FTR % and cost per FTR: {a.range.hasFtr ? `${day(a.range.ftrStart)}–${day(a.range.ftrEnd)}` : 'when BigQuery arrives'} (FTR AM, as in Metabase). Each campaign is judged against its own group{nbAvg ? `; Non-brand average ${inr(nbAvg)} per FTR` : ''}. Click a campaign for its ad groups.</>}>
      <div className="mb-3"><FilterBox target="campaigns-table" placeholder="Search campaigns…" chips={verdicts} /></div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[820px] border-collapse text-sm tabular-nums">
          <thead><tr className="border-b border-slate-200 text-left text-[11px] uppercase tracking-wide text-slate-500">
            <th scope="col" className="w-[30%] p-2">Campaign</th><th scope="col" className="p-2 text-right">Spend</th><th scope="col" className="p-2 text-right">Sign-ups</th><th scope="col" className="p-2 text-right">FTR</th><th scope="col" className="p-2 text-right">Sign-up → FTR %</th><th scope="col" className="p-2 text-right">Cost / FTR</th><th scope="col" className="p-2">FTR, 12 weeks</th><th scope="col" className="p-2">Verdict</th>
          </tr></thead>
          <tbody>
            {list.map((c) => {
              const sr = charts ? charts.series[c.name] : undefined;
              const vs = c.costPerFtr && nbAvg ? c.costPerFtr / nbAvg : null;
              return (
                <tr key={c.name} data-row data-tag={c.verdict} className={`border-b border-slate-100 ${open === c.name ? 'bg-indigo-50' : ''}`}>
                  <td className="p-2 align-top">
                    <Link href={link(c.name)} className="font-semibold text-indigo-800 [overflow-wrap:anywhere] hover:underline">{c.name}</Link>
                    <span className="block text-xs text-slate-500">{c.group} · {c.why}</span>
                    {utmBadge(c)}
                  </td>
                  <td className="p-2 text-right align-top">{inr(c.spend)}</td>
                  <td className="p-2 text-right align-top">{num(c.signups)}</td>
                  <td className="p-2 text-right align-top font-semibold">{c.ftr === null ? '—' : num(c.ftr)}</td>
                  <td className="p-2 text-right align-top">{pct(c.ftrRate, 1)}</td>
                  <td className="p-2 text-right align-top font-bold">{cps(c.costPerFtr)}{vs !== null ? <span className={`block text-xs font-semibold ${vs < 0.8 ? 'text-emerald-700' : vs > 1.3 ? 'text-red-700' : 'text-slate-500'}`}>{vs.toFixed(1)}× NB avg</span> : null}</td>
                  <td className="p-2 align-top">{sr ? <Spark v={sr.ftr || sr.bq} color={sr.ftr ? '#f97316' : '#0ea5e9'} label={sr.ftr ? 'FTR per week, last 12 weeks' : 'BigQuery sign-ups per week (FTR per week arrives with data script v16)'} /> : <span className="text-xs text-slate-400">—</span>}</td>
                  <td className="p-2 align-top"><span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-bold ${VERDICT_CLS[c.verdict] || ''}`}>{c.verdict}</span></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Block>
  );
}

// ======================= 4 · AD COPY =======================
const THEMES: { theme: string; re: RegExp }[] = [
  { theme: 'Price (₹, cheapest, rates)', re: /(₹|rs\.?\s?\d|cheap|lowest|rate|price|save|discount|off\b)/i },
  { theme: 'COD & remittance', re: /(cod|cash on delivery|remittance)/i },
  { theme: 'Speed & pickup', re: /(same day|next day|fast|quick|express|pickup|24)/i },
  { theme: 'Reach (pincodes, couriers)', re: /(pincode|courier partners|\d+\+? couriers|across india|nationwide|reach)/i },
  { theme: 'Free / no minimum', re: /(free|no minimum|zero|no fee)/i },
  { theme: 'Trust (sellers, brands)', re: /(trusted|sellers|brands|merchants|lakh|#1|leading)/i },
];
export function CopyV2({ a, assets, bk = 'lm' }: { a: LmAnalysis; assets: LmAsset[]; bk?: string }) {
  const rated = assets.filter((x) => x.impressions > 0);
  const totalImpr = rated.reduce((z, x) => z + x.impressions, 0);
  const lowImpr = rated.filter((x) => x.rating === 'Low').reduce((z, x) => z + x.impressions, 0);
  const themes = THEMES.map((t) => { const xs = rated.filter((x) => t.re.test(x.text)); const im = xs.reduce((z, x) => z + x.impressions, 0); const cv = xs.reduce((z, x) => z + x.conversions, 0); return { theme: t.theme, lines: xs.length, impr: im, rate: im ? (cv / im) * 1000 : 0 }; }).filter((t) => t.impr >= 2000).sort((p, q) => q.rate - p.rate);
  const maxRate = Math.max(0.01, ...themes.map((t) => t.rate));
  const rows = rated.slice().sort((p, q) => (p.rating === 'Low' ? 0 : p.rating === 'Best' ? 1 : 2) - (q.rating === 'Low' ? 0 : q.rating === 'Best' ? 1 : 2) || q.impressions - p.impressions).slice(0, 300);
  const R: Record<string, string> = { Low: 'bg-red-100 text-red-800', Best: 'bg-emerald-100 text-emerald-800', Good: 'bg-slate-100 text-slate-700', 'Too early': 'bg-slate-50 text-slate-500' };
  const weak = a.copy.weakAds.slice(0, 8);
  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-slate-900 p-5 text-white">
        <div>
          <p className="text-xl font-bold">{num(a.copy.counts.Low || 0)} Low lines take {totalImpr ? Math.round((lowImpr / totalImpr) * 100) : 0}% of your ad impressions</p>
          <p className="mt-1 text-sm text-slate-300">Each headline and description is rated against the other lines of its ad group: sign-ups per 1,000 impressions, last 30 days. Low = under half the ad group’s rate, Best = 1.5× or more.</p>
        </div>
        <Link href={`/google-gap/assets?b=${bk}`} className="inline-flex min-h-[44px] items-center rounded-lg bg-orange-500 px-4 text-sm font-bold text-white hover:bg-orange-600">Rewrite Low lines with Claude →</Link>
      </section>

      {themes.length ? (
        <Block title="Which message brings sign-ups" sub="All your ad lines grouped by what they promise: sign-ups per 1,000 impressions. Lean on the top themes when you rewrite Low lines.">
          <div className="flex flex-col gap-2">
            {themes.map((t) => (
              <div key={t.theme} className="grid grid-cols-[190px_minmax(0,1fr)_170px] items-center gap-3 text-sm">
                <span className="font-semibold">{t.theme}</span>
                <span className="h-3.5 rounded bg-slate-100"><span className="block h-3.5 rounded bg-indigo-400" style={{ width: `${Math.max(3, (t.rate / maxRate) * 100)}%` }} /></span>
                <span className="text-right text-xs tabular-nums text-slate-600">{t.rate.toFixed(2)} per 1k · {num(t.lines)} lines</span>
              </div>
            ))}
          </div>
        </Block>
      ) : null}

      <Block title="Every ad line, rated" id="copy-table" sub="Search a word, a campaign or an ad group. Low lines first.">
        <div className="mb-3"><FilterBox target="copy-table" placeholder="Search lines, ad groups…" chips={['Low', 'Best', 'Good', 'Too early', 'Headline', 'Description']} /></div>
        {rows.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] border-collapse text-sm tabular-nums">
              <thead><tr className="border-b border-slate-200 text-left text-[11px] uppercase tracking-wide text-slate-500"><th scope="col" className="w-[34%] p-2">Line</th><th scope="col" className="p-2">Campaign › ad group</th><th scope="col" className="p-2 text-right">Impressions</th><th scope="col" className="w-[18%] p-2">vs ad group rate</th><th scope="col" className="p-2">Rating</th></tr></thead>
              <tbody>
                {rows.map((x) => (
                  <tr key={x.id + x.campaign + x.adGroup} data-row data-tag={`${x.rating}|${x.field === 'HEADLINE' ? 'Headline' : 'Description'}`} className="border-b border-slate-100">
                    <td className="p-2 align-top">“{x.text}”<span className="block text-xs text-slate-500">{x.field === 'HEADLINE' ? 'Headline' : 'Description'}</span></td>
                    <td className="p-2 align-top text-xs text-slate-600 [overflow-wrap:anywhere]">{x.campaign} › {x.adGroup}</td>
                    <td className="p-2 text-right align-top">{num(x.impressions)}</td>
                    <td className="p-2 align-top">{x.ratio === null ? <span className="text-xs text-slate-400">—</span> : <span className="flex items-center gap-2"><span className="h-2.5 w-24 rounded bg-slate-100"><span className={`block h-2.5 rounded ${x.ratio < 0.5 ? 'bg-red-400' : x.ratio >= 1.5 ? 'bg-emerald-500' : 'bg-slate-400'}`} style={{ width: `${Math.min(100, x.ratio * 50)}%` }} /></span><span className="text-xs">{Math.round(x.ratio * 100)}%</span></span>}</td>
                    <td className="p-2 align-top"><span className={`rounded-full px-2 py-0.5 text-xs font-bold ${R[x.rating]}`}>{x.rating}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty>No ad lines with impressions in the last 30 days.</Empty>}
      </Block>

      {weak.length ? (
        <Block title="Ads with weak ad strength" sub="Poor or Average in Google Ads: usually too few headlines or descriptions.">
          <ul className="flex flex-col gap-1.5 text-sm">
            {weak.map((w) => <li key={w.adId} className="flex flex-wrap justify-between gap-2 border-b border-slate-100 pb-1.5"><span className="[overflow-wrap:anywhere]"><b>{w.campaign}</b> › {w.adGroup}</span><span className="text-xs text-slate-600">{w.strength.toLowerCase()} · {w.headlines} headlines · {w.descriptions} descriptions · {inr(w.cost)}</span></li>)}
          </ul>
        </Block>
      ) : null}
    </div>
  );
}

// ======================= 6 · COMPETITORS =======================
const frac = (v: any): number | null => {
  if (v === null || v === undefined || v === '' || v === '--') return null;
  const t = String(v).trim();
  if (/^</.test(t)) return 0.05;
  const x = parseFloat(t.replace(/[^0-9.]/g, ''));
  if (!isFinite(x)) return null;
  return /%/.test(t) || x > 1 ? x / 100 : x;
};
export function auctionScopes(rows: Record<string, any>[], week: string) {
  const by: Record<string, { you: AuctionRow | null; rivals: AuctionRow[] }> = {};
  rows.forEach((r) => {
    const scope = String(r.scope || 'All') || 'All';
    const x = by[scope] || (by[scope] = { you: null, rivals: [] });
    const d = String(r.display_url_domain || '').trim();
    const row: AuctionRow = { domain: d, is: frac(r.impression_share), overlap: frac(r.overlap_rate), above: frac(r.position_above_rate), top: frac(r.top_of_page_rate), outrank: frac(r.outranking_share) };
    if (/^you$/i.test(d) || /shiprocket/i.test(d)) x.you = row; else if (d) x.rivals.push(row);
  });
  return Object.keys(by).map((k) => ({ scope: k, week, you: by[k].you, rivals: by[k].rivals.sort((p, q) => (q.overlap || 0) - (p.overlap || 0)) }));
}
const ACTION_CLS: Record<string, string> = { Block: 'bg-red-100 text-red-800', Move: 'bg-violet-100 text-violet-800', Improve: 'bg-indigo-100 text-indigo-800', 'Lower bid': 'bg-amber-100 text-amber-900', Keep: 'bg-emerald-100 text-emerald-800' };
const ACTION_LABEL: Record<string, string> = { Block: 'Block this search', Move: 'Move to Competitors campaign', Improve: 'Keep · fix ad & page', 'Lower bid': 'Lower bid', Keep: 'Keep' };

export function CompetitorsV2({ a, cs, proposed, ads, ideas, bk = 'lm' }: { a: LmAnalysis; cs: CompSearches | null; proposed: Record<string, string>; ads: React.ReactNode; ideas: React.ReactNode; bk?: string }) {
  const C = a.competitors;
  const scopes = auctionScopes(C.auctions as any, C.auctionWeek);
  const blockRows: NegRow[] = cs ? cs.rows.filter((x) => x.action === 'Block').map((x) => ({ campaign: x.campaign, adGroup: x.adGroup, text: x.term, matchType: 'EXACT', cost: x.cost, signups: x.signups, clicks: x.clicks, reason: x.why, detail: `matched [${x.keyword}] ${x.matchType.toLowerCase()}`, tag: x.leak ? 'Leak' : 'Wrong intent' })) : [];
  const nonBrand = C.share.find((s) => s.group === 'Non-brand');
  return (
    <div className="flex flex-col gap-6">
      <Block title="What rivals are saying now" sub="New ads this tracker week from the Meta Ad Library and Google Ads Transparency Center (incl. YouTube): their offers, their USPs, and how we answer. Rivals with the most new ads first.">{ads}</Block>
      <Block title="Ideas for us" sub="Each idea answers a real ad (H…) or USP (U…) above. Rules: never bid on tracking, login, customer care, franchise or job searches; budget and bid ideas need our own FTR data, and brand or event ads are never a reason to change bids.">{ideas}</Block>
      <Block title="How often your ads show · 7 days" right={<span className="flex gap-3 text-xs"><span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-sm bg-indigo-600" />Shown</span><span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-sm bg-orange-500" />Lost to budget</span><span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-sm bg-slate-300" />Lost to rank</span></span>}>
        {C.share.length ? (
          <div className="flex flex-col gap-3">
            {C.share.map((s) => {
              const sh = s.impressionShare || 0, lb = s.lostBudget || 0, lr = s.lostRank || 0;
              return (
                <div key={s.group} className="grid grid-cols-[110px_minmax(0,1fr)_220px] items-center gap-3 text-sm">
                  <span className="font-semibold">{s.group}</span>
                  <div className="flex h-6 overflow-hidden rounded-md" role="img" aria-label={`${s.group}: shown ${pct(sh)}, lost to budget ${pct(lb)}, lost to rank ${pct(lr)}`}>
                    <div className="flex items-center bg-indigo-600 pl-1.5 text-[11px] font-bold text-white" style={{ width: `${sh * 100}%` }}>{pct(sh)}</div>
                    <div className="bg-orange-500" style={{ width: `${lb * 100}%` }} />
                    <div className="bg-slate-300" style={{ width: `${lr * 100}%` }} />
                  </div>
                  <span className="text-xs tabular-nums text-slate-600">{inr(s.spend)} · lost {pct(lb)} to budget · {pct(lr)} to rank</span>
                </div>
              );
            })}
          </div>
        ) : <Empty>No impression share data this week.</Empty>}
        {nonBrand && (nonBrand.lostRank || 0) > (nonBrand.lostBudget || 0) ? <Insight>Non-brand loses more searches to rank ({pct(nonBrand.lostRank)}) than to budget ({pct(nonBrand.lostBudget)}): better Quality Score and bids win more than extra budget.</Insight> : null}
      </Block>

      <Block title="Who you meet in the auction">
        {scopes.length ? <AuctionBubbles scopes={scopes} /> : (
          <Empty>Nothing pasted yet. Weekly: Google Ads → Insights and reports → Auction insights → pick Brand or Non-brand campaigns, last 7 days → download → paste the rows (including the “You” row) into the <b>auction_insights_upload</b> tab of “STARK – LM Google Ads” (week_ending = last date, scope = Brand / Non-brand / Competitor).</Empty>
        )}
      </Block>

      <Block title={`Competitor-name searches you pay for · ${cs ? cs.days : 90} days`} id="comp-searches"
        sub={<>You bid on rival names on purpose, so a <b>relevant</b> rival search (charges, rates, vs, alternative, review) is never blocked: it is judged on FTR and fixed with the ad, the landing page or the bid. STARK blocks only <b>wrong intent</b> (login, tracking, franchise, jobs, customer care) and <b>leaks</b> (rival searches showing in non-competitor campaigns). FTR is tracked per keyword (utm_term), so the FTR shown is the matched keyword’s.</>}>
        {cs && cs.rows.length ? (
          <>
            <p className="mb-3 text-sm text-slate-700">{inr(cs.blockCost)} on {cs.rows.filter((x) => x.action === 'Block').length} searches to block · {inr(cs.fixCost)} on {cs.rows.filter((x) => x.action === 'Improve' || x.action === 'Lower bid').length} relevant rival searches to fix · {cs.leaks} leak{cs.leaks === 1 ? '' : 's'} · {cs.rows.filter((x) => x.action === 'Move').length} rival searches your Competitors campaign doesn’t cover yet.</p>
            <div className="mb-3"><FilterBox target="comp-searches" placeholder="Search rival or search term…" chips={['Leak', ...cs.rivals]} /></div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] table-fixed border-collapse text-sm tabular-nums">
                <thead><tr className="border-b border-slate-200 text-left text-[11px] uppercase tracking-wide text-slate-500"><th scope="col" className="w-[15%] p-2">Search</th><th scope="col" className="w-[24%] p-2">Matched in · via keyword</th><th scope="col" className="w-[9%] p-2 text-right">Spend</th><th scope="col" className="w-[8%] p-2 text-right">Sign-ups</th><th scope="col" className="w-[8%] p-2 text-right" title="FTR of the matched keyword across all its searches (utm_term is the keyword, not the search)">Keyword FTR</th><th scope="col" className="w-[36%] p-2">STARK says</th></tr></thead>
                <tbody>
                  {cs.rows.map((x) => (
                    <tr key={x.campaign + x.adGroup + x.term} data-row data-tag={`${x.rival}${x.leak ? '|Leak' : ''}`} className="border-b border-slate-100">
                      <td className="p-2 align-top font-semibold [overflow-wrap:anywhere]">{x.term}<span className="block text-xs font-normal text-slate-500">{x.rival}</span></td>
                      <td className="p-2 align-top text-xs [overflow-wrap:anywhere]"><b>{x.campaign}</b> › {x.adGroup}<span className="block text-slate-500">via [{x.keyword}] {x.matchType.toLowerCase()}</span>{x.leak ? <span className={`mt-1 inline-block rounded-full px-2 py-0.5 text-[10px] font-extrabold ${x.action === 'Block' ? 'bg-red-100 text-red-800' : 'bg-violet-100 text-violet-800'}`}>{x.action === 'Block' ? 'LEAK · covered by your Competitors campaign' : 'NOT IN YOUR COMPETITORS CAMPAIGN'}</span> : null}</td>
                      <td className="p-2 text-right align-top">{inr(x.cost)}</td>
                      <td className="p-2 text-right align-top">{num(x.signups)}</td>
                      <td className="p-2 text-right align-top">{x.kwSignups ? <><b>{(100 * x.kwFtr / x.kwSignups).toFixed(1)}%</b><span className="block text-[11px] text-slate-500">{num(x.kwFtr)} FTR of {num(x.kwSignups)} sign-ups on [{x.keyword}]</span></> : '—'}</td>
                      <td className="p-2 align-top">
                        <span className={`rounded-full px-2 py-0.5 text-xs font-extrabold ${ACTION_CLS[x.action]}`}>{ACTION_LABEL[x.action]}</span>
                        <span className="mt-1 block text-xs font-semibold text-slate-800 [overflow-wrap:anywhere]">{x.where}</span>
                        <span className="mt-0.5 block text-xs text-slate-500">{x.why}</span>
                        {x.action === 'Block' ? <a href="#comp-block" className="mt-1 inline-block text-xs font-bold text-indigo-800 underline">Tick it below to block →</a> : x.action === 'Improve' ? <Link href={`/google-gap?b=${bk}&s=copy`} className="mt-1 inline-block text-xs font-bold text-indigo-800 underline">Open Ad copy →</Link> : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {blockRows.length ? (
              <div id="comp-block" className="mt-5 scroll-mt-20 rounded-xl border-2 border-red-200 bg-red-50/40 p-4">
                <p className="mb-2 font-bold">Block these {blockRows.length} searches in the campaign › ad group where they matched</p>
                <NegativePicker business={bk as any} proposed={proposed} cap={40} days={cs.days} rows={blockRows} search />
              </div>
            ) : null}
          </>
        ) : <Empty>No search with a rival’s name spent ₹300+ in the last {cs ? cs.days : 90} days.</Empty>}
      </Block>

      {a.keywords.priority.length ? (
        <Block title="Non-brand keywords losing searches to rank" id="prio" sub="Non-brand keywords with ₹3,000+ in 30 days that lose 25%+ of their searches to rank, biggest loss first. Brand keywords are left out: they already win high-intent searches. Each row says the one fix to make.">
          <div className="mb-3"><FilterBox target="prio" placeholder="Search keywords…" /></div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] table-fixed border-collapse text-sm tabular-nums">
              <thead><tr className="border-b border-slate-200 text-left text-[11px] uppercase tracking-wide text-slate-500"><th scope="col" className="w-[17%] p-2">Keyword</th><th scope="col" className="w-[22%] p-2">Campaign › ad group</th><th scope="col" className="w-[9%] p-2 text-right">Spend</th><th scope="col" className="w-[8%] p-2 text-right">Shown</th><th scope="col" className="w-[8%] p-2 text-right">Lost: rank</th><th scope="col" className="w-[5%] p-2 text-right">QS</th><th scope="col" className="w-[31%] p-2">Fix</th></tr></thead>
              <tbody>
                {a.keywords.priority.map((k) => (
                  <tr key={k.campaign + k.adGroup + k.keyword + k.matchType} data-row className="border-b border-slate-100 align-top">
                    <td className="p-2 font-semibold [overflow-wrap:anywhere]">{k.keyword}<span className="block text-xs font-normal text-slate-500">{k.matchType.toLowerCase()} · {num(k.signups)} sign-ups</span></td>
                    <td className="p-2 text-xs text-slate-600 [overflow-wrap:anywhere]">{k.campaign} › {k.adGroup}</td>
                    <td className="p-2 text-right">{inr(k.cost)}</td>
                    <td className="p-2 text-right">{pct(k.impressionShare)}</td>
                    <td className={`p-2 text-right ${(k.lostRank || 0) >= 0.4 ? 'font-bold text-red-700' : ''}`}>{pct(k.lostRank)}</td>
                    <td className="p-2 text-right">{k.qs === null ? '—' : k.qs}</td>
                    <td className="p-2 text-xs leading-relaxed text-slate-700">{k.fix}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Block>
      ) : null}

    </div>
  );
}

// ======================= 7 · TRACKING (top part; landing pages and details follow from lm-view) =======================
const UTM_LABEL: Record<string, [string, string]> = {
  low: ['UTM lost', 'bg-red-100 text-red-800'], none: ['UTM missing', 'bg-red-100 text-red-800'], fewer: ['Fewer junk sign-ups · FTR steady', 'bg-emerald-100 text-emerald-800'],
  high: ['Over-credited', 'bg-amber-100 text-amber-900'], ok: ['OK', 'bg-slate-100 text-slate-700'], unknown: ['Too early', 'bg-slate-50 text-slate-500'],
};
export function TrackingTop({ a }: { a: LmAnalysis }) {
  const checks = a.tracking;
  const n = { ok: checks.filter((c) => c.status === 'ok').length, warn: checks.filter((c) => c.status === 'warn').length, bad: checks.filter((c) => c.status === 'bad').length };
  const DOT: Record<string, [string, string, string]> = { ok: ['bg-emerald-600', '✓', 'border-emerald-200 bg-white'], warn: ['bg-amber-500', '!', 'border-amber-200 bg-amber-50/60'], bad: ['bg-red-600', '✕', 'border-red-200 bg-red-50/60'] };
  const camps = a.campaigns.filter((c) => c.group !== 'App' && c.utm && (c.utm.capture !== null || c.utm.status !== 'unknown' || (!!c.utm.termIssue && c.group !== 'PMax')));
  return (
    <div className="flex flex-col gap-6">
      <Block title="Is every sign-up and FTR counted?" right={<span className="text-sm font-bold tabular-nums">{n.ok} fine · {n.warn} to check · {n.bad} to fix now</span>}>
        {checks.length ? (
          <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-2">
            {checks.map((c) => (
              <div key={c.title} className={`grid grid-cols-[26px_minmax(0,1fr)] gap-2.5 rounded-xl border p-3 ${DOT[c.status][2]}`}>
                <span className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-extrabold text-white ${DOT[c.status][0]}`} aria-hidden="true">{DOT[c.status][1]}</span>
                <div><p className="text-sm font-bold">{c.title}</p><p className="mt-0.5 text-xs leading-relaxed text-slate-600">{c.detail}</p></div>
              </div>
            ))}
          </div>
        ) : <Empty>No checks yet.</Empty>}
      </Block>

      <Block title="UTM status per campaign" id="utm-table" sub="Last 4 weeks vs the campaign’s own 12 weeks before: BigQuery sign-ups ÷ Google Ads sign-ups, and FTR a week. A campaign is “UTM lost” only when its FTR drops too; if sign-ups fall but FTR holds, it was non-paying sign-ups that stopped.">
        {camps.length ? <>
        <div className="mb-3"><FilterBox target="utm-table" placeholder="Search campaigns…" chips={['UTM lost', 'Fewer junk sign-ups · FTR steady', 'Keyword not tracked', 'OK']} /></div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] border-collapse text-sm tabular-nums">
            <thead><tr className="border-b border-slate-200 text-left text-[11px] uppercase tracking-wide text-slate-500"><th scope="col" className="w-[32%] p-2">Campaign</th><th scope="col" className="p-2 text-right">BigQuery ÷ Ads sign-ups</th><th scope="col" className="p-2 text-right">FTR a week</th><th scope="col" className="p-2">Status</th><th scope="col" className="p-2">Keyword (utm_term)</th></tr></thead>
            <tbody>
              {camps.map((c) => {
                const u = c.utm; const lab = UTM_LABEL[u.status] || UTM_LABEL.unknown;
                const kwBad = !!u.termIssue && c.group !== 'PMax';
                return (
                  <tr key={c.name} data-row data-tag={`${lab[0]}${kwBad ? '|Keyword not tracked' : ''}`} className="border-b border-slate-100">
                    <td className="p-2 align-top font-semibold [overflow-wrap:anywhere]">{c.name}<span className="block text-xs font-normal text-slate-500">{c.group}{u.since ? ` · changed from the week of ${day(u.since)}` : ''}</span></td>
                    <td className="p-2 text-right align-top">{u.baseCapture === null ? '—' : u.baseCapture.toFixed(2)} → <b>{u.capture === null ? '—' : u.capture.toFixed(2)}</b></td>
                    <td className="p-2 text-right align-top">{u.ftrPerWeekBefore === null || u.ftrPerWeekBefore === undefined ? '—' : u.ftrPerWeekBefore.toFixed(1)} → <b>{u.ftrPerWeek === null || u.ftrPerWeek === undefined ? '—' : u.ftrPerWeek.toFixed(1)}</b></td>
                    <td className="p-2 align-top"><span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-bold ${lab[1]}`}>{lab[0]}</span></td>
                    <td className="p-2 align-top text-xs">{kwBad ? <span className="font-semibold text-indigo-800">Not tracked: fix below in “Tracking details”</span> : <span className="text-slate-500">OK</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        </> : <Empty>Arrives once the data script sends 16 weeks of sign-ups from Google Ads and BigQuery (data script v14+).</Empty>}
      </Block>
    </div>
  );
}
