// STARK 2.0 · LM · what the changes made through STARK did.
// Negatives: what the blocked searches cost per week before (from the proposal), what they cost in the latest
// full week after (search_terms_7d). Campaigns: the week before the first change vs the latest full week after.
// Ad copy: the new line's own results and its ad group's week before vs latest week.
// Before/after comparisons show what changed, not proof of cause: other edits, seasonality and budgets also move.
import { rateLmAssets, LM_SIGNUP_ACTION, type Tabs } from './lm';
import type { NegativeChange } from '../stark/negatives';
import type { AdChange } from '../stark/changes';

export type Week = { spend: number; signups: number; cps: number | null; impressions: number; clicks: number; ctr: number | null };
export type LineStats = { impressions: number; clicks: number; conversions: number; ctr: number | null; signupsPer1000: number | null };
export type NegImpact = {
  id: number; campaign: string; adGroup: string; text: string; matchType: string; appliedOn: string; by: string;
  baselineWeek: number; afterWeek: number | null; saved: number | null; state: 'measured' | 'measuring' | 'leaking' | 'undone'; daysLeft: number;
};
export type CampImpact = { campaign: string; firstChange: string; negatives: number; copyChanges: number; before: Week | null; after: Week | null; daysLeft: number };
export type CopyImpact = {
  id: number; campaign: string; adGroup: string; field: string; oldText: string; newText: string; appliedOn: string; by: string;
  line: (LineStats & { ratio: number | null; rating: string }) | null; oldLine: LineStats | null;
  before: Week | null; after: Week | null; daysLeft: number; undo: boolean;
};
export type LmImpact = {
  asOf: string; hasRecentTerms: boolean;
  negatives: NegImpact[]; campaigns: CampImpact[]; copy: CopyImpact[];
  totals: {
    negativesLive: number; measured: number; measuring: number; savedPerWeek: number; expectedPerWeek: number; measuringPerWeek: number; leakPerWeek: number;
    campaignsMeasured: number; before: Week; after: Week; copyLive: number; copyMeasured: number;
    linesCompared: number; oldLines: LineStats; newLines: LineStats; adGroupsMeasured: number; agBefore: Week; agAfter: Week;
  };
};

const n = (v: any) => { const x = Number(v); return isFinite(x) ? x : 0; };
const s = (v: any) => (v === null || v === undefined ? '' : String(v));
const low = (v: any) => s(v).trim().toLowerCase();
const DAY = 86400000;
const addDays = (d: string, k: number) => new Date(Date.parse(d + 'T00:00:00Z') + k * DAY).toISOString().slice(0, 10);
const diffDays = (a: string, b: string) => Math.round((Date.parse(a + 'T00:00:00Z') - Date.parse(b + 'T00:00:00Z')) / DAY);
// Changes are applied in India time; the date that counts is the IST calendar day.
const istDay = (iso: string) => new Date(Date.parse(iso) + 5.5 * 3600000).toISOString().slice(0, 10);
const week = (spend: number, signups: number, impressions = 0, clicks = 0): Week => ({ spend, signups, cps: signups > 0 ? spend / signups : null, impressions, clicks, ctr: impressions > 0 ? clicks / impressions : null });
const lineStats = (impressions: number, clicks: number, conversions: number): LineStats => ({ impressions, clicks, conversions, ctr: impressions > 0 ? clicks / impressions : null, signupsPer1000: impressions > 0 ? (conversions / impressions) * 1000 : null });

// Phrase match: the negative's words appear together, in order, in the search.
function phraseIn(term: string, phrase: string): boolean {
  const t = ' ' + term.split(/\s+/).join(' ') + ' ';
  return t.indexOf(' ' + phrase.split(/\s+/).join(' ') + ' ') >= 0;
}

export function computeLmImpact(tabs: Tabs, negs: NegativeChange[], copy: AdChange[], signupAction: string = LM_SIGNUP_ACTION): LmImpact {
  const t = (k: string) => tabs[k] || [];
  const isSignup = (a: any) => low(a) === low(signupAction);
  const days = t('campaigns_daily').map((r) => s(r.date).slice(0, 10)).filter(Boolean).sort();
  const end = days.length ? days[days.length - 1] : new Date().toISOString().slice(0, 10);
  const first = days.length ? days[0] : end;
  const recentStart = addDays(end, -6);

  // Daily spend and sign-ups per campaign and per ad group.
  type Day = { spend: number; signups: number; impressions: number; clicks: number };
  const campDay: Record<string, Record<string, Day>> = {};
  const agDay: Record<string, Record<string, Day>> = {};
  const bump = (m: Record<string, Record<string, Day>>, k: string, d: string, sp: number, su: number, im = 0, cl = 0) => {
    const x = (m[k] = m[k] || {});
    const y = (x[d] = x[d] || { spend: 0, signups: 0, impressions: 0, clicks: 0 });
    y.spend += sp; y.signups += su; y.impressions += im; y.clicks += cl;
  };
  t('campaigns_daily').forEach((r) => bump(campDay, s(r.campaign), s(r.date).slice(0, 10), n(r.cost), 0, n(r.impressions), n(r.clicks)));
  t('conversions_daily').forEach((r) => { if (isSignup(r.conversion_action)) bump(campDay, s(r.campaign), s(r.date).slice(0, 10), 0, n(r.conversions)); });
  t('adgroups_daily').forEach((r) => bump(agDay, s(r.campaign) + '\u0001' + s(r.ad_group), s(r.date).slice(0, 10), n(r.cost), 0, n(r.impressions), n(r.clicks)));
  t('adgroup_conversions_daily').forEach((r) => { if (isSignup(r.conversion_action)) bump(agDay, s(r.campaign) + '\u0001' + s(r.ad_group), s(r.date).slice(0, 10), 0, n(r.conversions)); });
  const agFirst = t('adgroups_daily').map((r) => s(r.date).slice(0, 10)).filter(Boolean).sort()[0] || end;
  const sumWeek = (m: Record<string, Day> | undefined, from: string, to: string): Week => {
    let sp = 0, su = 0, im = 0, cl = 0;
    if (m) Object.keys(m).forEach((d) => { if (d >= from && d <= to) { sp += m[d].spend; su += m[d].signups; im += m[d].impressions; cl += m[d].clicks; } });
    return week(sp, su, im, cl);
  };
  // Before = the 7 days ending the day before the change; after = the latest full week, once it starts after the change.
  const windows = (applied: string, dataStart: string, m: Record<string, Day> | undefined) => {
    const bFrom = addDays(applied, -7), bTo = addDays(applied, -1);
    const before = bFrom >= dataStart ? sumWeek(m, bFrom, bTo) : null;
    const ready = recentStart > applied;
    return { before, after: ready ? sumWeek(m, recentStart, end) : null, daysLeft: ready ? 0 : diffDays(addDays(applied, 7), end) };
  };

  // ----- negatives -----
  const recentTerms = t('search_terms_7d');
  const hasRecentTerms = recentTerms.length > 0;
  const undone: Record<number, boolean> = {};
  negs.forEach((x) => { if (x.op === 'remove' && x.status === 'applied' && x.undoOf) undone[x.undoOf] = true; });
  const negatives: NegImpact[] = negs.filter((x) => x.op === 'add' && x.status === 'applied' && x.appliedAt).map((x) => {
    const appliedOn = istDay(x.appliedAt as string);
    const baselineWeek = (x.cost * 7) / Math.max(1, x.costDays || 30);
    const ready = recentStart > appliedOn;
    let afterWeek: number | null = null;
    if (ready && hasRecentTerms) {
      afterWeek = 0;
      recentTerms.forEach((r) => {
        if (s(r.campaign) !== x.campaign) return;
        if (x.adGroup && s(r.ad_group) !== x.adGroup) return;
        const term = low(r.search_term);
        if (x.matchType === 'PHRASE' ? phraseIn(term, x.text) : term === x.text) afterWeek = (afterWeek as number) + n(r.cost);
      });
    }
    const state: NegImpact['state'] = undone[x.id] ? 'undone' : !ready || afterWeek === null ? 'measuring' : afterWeek > 0.2 * baselineWeek && afterWeek > 50 ? 'leaking' : 'measured';
    const saved = state === 'measured' || state === 'leaking' ? Math.max(0, baselineWeek - (afterWeek || 0)) : null;
    return { id: x.id, campaign: x.campaign, adGroup: x.adGroup, text: x.text, matchType: x.matchType, appliedOn, by: x.pickedBy, baselineWeek, afterWeek, saved, state,
      daysLeft: ready ? 0 : diffDays(addDays(appliedOn, 7), end) };
  }).sort((a, b) => b.baselineWeek - a.baselineWeek);

  // ----- ad copy -----
  const rated = rateLmAssets(tabs);
  const copyOut: CopyImpact[] = copy.filter((c) => c.status === 'applied' && c.appliedAt).map((c) => {
    const appliedOn = istDay(c.appliedAt as string);
    const line = rated.filter((a) => a.campaign === c.campaign && a.adGroup === c.adGroup && low(a.text) === low(c.newText))[0];
    const w = windows(appliedOn, agFirst, agDay[c.campaign + '\u0001' + c.adGroup]);
    return { id: c.id, campaign: c.campaign, adGroup: c.adGroup, field: c.field, oldText: c.oldText, newText: c.newText, appliedOn, by: c.pickedBy,
      line: line ? { ...lineStats(line.impressions, line.clicks, line.conversions), ratio: line.ratio, rating: line.rating } : null,
      oldLine: c.baseline ? lineStats(n(c.baseline.impressions), n(c.baseline.clicks), n(c.baseline.conversions)) : null,
      before: w.before, after: w.after, daysLeft: w.daysLeft, undo: !!c.undoOf };
  }).sort((a, b) => (a.appliedOn < b.appliedOn ? 1 : -1));

  // ----- campaigns that had changes -----
  const firstChange: Record<string, { day: string; negatives: number; copy: number }> = {};
  const note = (camp: string, d: string, kind: 'neg' | 'copy') => {
    const x = firstChange[camp] || (firstChange[camp] = { day: d, negatives: 0, copy: 0 });
    if (d < x.day) x.day = d;
    if (kind === 'neg') x.negatives++; else x.copy++;
  };
  negatives.filter((x) => x.state !== 'undone').forEach((x) => note(x.campaign, x.appliedOn, 'neg'));
  copyOut.filter((x) => !x.undo).forEach((x) => note(x.campaign, x.appliedOn, 'copy'));
  const campaigns: CampImpact[] = Object.keys(firstChange).map((c) => {
    const f = firstChange[c];
    const w = windows(f.day, first, campDay[c]);
    return { campaign: c, firstChange: f.day, negatives: f.negatives, copyChanges: f.copy, before: w.before, after: w.after, daysLeft: w.daysLeft };
  }).sort((a, b) => (b.before ? b.before.spend : 0) - (a.before ? a.before.spend : 0));

  const live = negatives.filter((x) => x.state !== 'undone');
  const measuredC = campaigns.filter((c) => c.before && c.after);
  const sumW = (ws: Week[]) => week(ws.reduce((z, w) => z + w.spend, 0), ws.reduce((z, w) => z + w.signups, 0), ws.reduce((z, w) => z + w.impressions, 0), ws.reduce((z, w) => z + w.clicks, 0));
  const tot = (k: 'before' | 'after') => sumW(measuredC.map((c) => c[k] as Week));
  // Old line (when proposed) vs new line (since live): only once the new line has 300+ impressions.
  const compared = copyOut.filter((c) => !c.undo && c.oldLine && c.line && c.line.impressions >= 300);
  const sumL = (ls: LineStats[]) => lineStats(ls.reduce((z, l) => z + l.impressions, 0), ls.reduce((z, l) => z + l.clicks, 0), ls.reduce((z, l) => z + l.conversions, 0));
  // Each ad group counted once, from its first copy change.
  const agSeen: Record<string, boolean> = {};
  const agMeasured = copyOut.filter((c) => !c.undo && c.before && c.after).sort((a, b) => (a.appliedOn < b.appliedOn ? -1 : 1))
    .filter((c) => { const k = c.campaign + '\u0001' + c.adGroup; if (agSeen[k]) return false; agSeen[k] = true; return true; });
  return {
    asOf: end, hasRecentTerms, negatives, campaigns, copy: copyOut,
    totals: {
      negativesLive: live.length,
      measured: live.filter((x) => x.state === 'measured' || x.state === 'leaking').length,
      measuring: live.filter((x) => x.state === 'measuring').length,
      savedPerWeek: live.reduce((z, x) => z + (x.saved || 0), 0),
      expectedPerWeek: live.reduce((z, x) => z + x.baselineWeek, 0),
      measuringPerWeek: live.filter((x) => x.state === 'measuring').reduce((z, x) => z + x.baselineWeek, 0),
      leakPerWeek: live.filter((x) => x.state === 'leaking').reduce((z, x) => z + (x.afterWeek || 0), 0),
      campaignsMeasured: measuredC.length, before: tot('before'), after: tot('after'),
      copyLive: copyOut.filter((x) => !x.undo).length, copyMeasured: copyOut.filter((x) => !x.undo && x.after).length,
      linesCompared: compared.length, oldLines: sumL(compared.map((c) => c.oldLine as LineStats)), newLines: sumL(compared.map((c) => c.line as LineStats)),
      adGroupsMeasured: agMeasured.length, agBefore: sumW(agMeasured.map((c) => c.before as Week)), agAfter: sumW(agMeasured.map((c) => c.after as Week)),
    },
  };
}
