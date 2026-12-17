// Chart data for the LM Google page: daily spend / sign-ups / first recharges (with a group filter), and each
// campaign's last 12 weeks for the sparklines in the campaign table. App campaigns are left out everywhere:
// app sign-ups carry no Google UTM, so their first recharges can't be matched.
import { groupOf, type Group, type LmAnalysis } from './lm';

type Tabs = Record<string, any[]>;
const s = (v: any) => (v === null || v === undefined ? '' : String(v));
const n = (v: any) => { const x = Number(v); return isFinite(x) ? x : 0; };
const day = (v: any) => s(v).slice(0, 10);

export type DayPoint = { day: string; g: Record<string, { spend: number; ads: number; bq: number; ftr: number }> };
export type CampaignSeries = { weeks: string[]; ads: number[]; bq: number[]; ftr: number[] | null };
export type LmCharts = { days: DayPoint[]; groups: string[]; series: Record<string, CampaignSeries>; ftrUntil: string | null };

export function analyzeCharts(tabs: Tabs, a: LmAnalysis, signupAction: string): LmCharts {
  const t = (k: string) => (Array.isArray(tabs[k]) ? tabs[k] : []);
  const low = (v: any) => s(v).trim().toLowerCase();
  const groupOfCamp: Record<string, Group> = {};
  t('campaigns_daily').forEach((r) => { groupOfCamp[s(r.campaign)] = groupOf(s(r.campaign), s(r.channel)); });
  a.campaigns.forEach((c) => { groupOfCamp[c.name] = c.group; });
  const keep = (c: string) => !!groupOfCamp[c] && groupOfCamp[c] !== 'App';

  const D: Record<string, DayPoint> = {};
  const cell = (d: string, g: string) => { const p = D[d] || (D[d] = { day: d, g: {} }); return p.g[g] || (p.g[g] = { spend: 0, ads: 0, bq: 0, ftr: 0 }); };
  t('campaigns_daily').forEach((r) => { const c = s(r.campaign); if (!keep(c)) return; cell(day(r.date), groupOfCamp[c]).spend += n(r.cost); });
  t('conversions_daily').forEach((r) => { const c = s(r.campaign); if (!keep(c) || low(r.conversion_action) !== low(signupAction)) return; cell(day(r.date), groupOfCamp[c]).ads += n(r.conversions); });
  const spendDays = Object.keys(D);
  const first = spendDays.sort()[0] || '';
  let ftrUntil: string | null = null;
  t('ftr_daily').forEach((r) => {
    const c = s(r.utm_campaign), d = day(r.day);
    if (!keep(c) || low(r.utm_source) !== 'google' || d < first) return;
    const x = cell(d, groupOfCamp[c]); x.bq += n(r.signups); x.ftr += n(r.ftr_am);
    if (!ftrUntil || d > ftrUntil) ftrUntil = d;
  });
  const days = Object.values(D).sort((p, q) => (p.day < q.day ? -1 : 1));
  const groups = Array.from(new Set(days.flatMap((p) => Object.keys(p.g)))).sort((p, q) => ['Brand', 'Non-brand', 'Competitor', 'PMax', 'Display', 'Other'].indexOf(p) - ['Brand', 'Non-brand', 'Competitor', 'PMax', 'Display', 'Other'].indexOf(q));

  // Weekly series per campaign (last 12 complete weeks).
  const wAds: Record<string, Record<string, number>> = {}, wBq: Record<string, Record<string, number>> = {}, wF: Record<string, Record<string, number>> = {};
  let hasF = false; const allW = new Set<string>();
  t('signups_weekly').forEach((r) => { const w = day(r.week), c = s(r.campaign); allW.add(w); (wAds[c] || (wAds[c] = {}))[w] = n(r.signups); });
  t('bq_signups_weekly').forEach((r) => {
    const w = day(r.week), c = s(r.utm_campaign); (wBq[c] || (wBq[c] = {}))[w] = n(r.signups);
    if (r.ftr_am !== undefined && r.ftr_am !== '') { hasF = true; (wF[c] || (wF[c] = {}))[w] = n(r.ftr_am); }
  });
  // Drop the current, incomplete week.
  const today = new Date(); const dow = (today.getUTCDay() + 6) % 7; const monday = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - dow)).toISOString().slice(0, 10);
  const weeks = Array.from(allW).filter((w) => w < monday).sort().slice(-12);
  const series: Record<string, CampaignSeries> = {};
  a.campaigns.forEach((c) => {
    if (!wAds[c.name] && !wBq[c.name]) return;
    series[c.name] = { weeks, ads: weeks.map((w) => Math.round((wAds[c.name] || {})[w] || 0)), bq: weeks.map((w) => (wBq[c.name] || {})[w] || 0), ftr: hasF ? weeks.map((w) => (wF[c.name] || {})[w] || 0) : null };
  });
  return { days, groups, series, ftrUntil };
}
