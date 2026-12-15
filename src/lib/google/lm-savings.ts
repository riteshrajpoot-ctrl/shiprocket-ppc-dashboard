// STARK 2.0 · LM · savings for any period, and before vs after for any two date ranges.
// Negatives: each live day saves (what the search cost per day before it was proposed) − (what it costs per day now,
// from the weekly checks). Days before the first full-week check count as "expected", not "measured".
import type { NegativeChange } from '../stark/negatives';
import type { AdChange } from '../stark/changes';
import type { DailyRow, NegCheck } from '../stark/lm-history';

const DAY = 86400000;
export const addDays = (d: string, k: number) => new Date(Date.parse(d + 'T00:00:00Z') + k * DAY).toISOString().slice(0, 10);
const diff = (a: string, b: string) => Math.round((Date.parse(a + 'T00:00:00Z') - Date.parse(b + 'T00:00:00Z')) / DAY);
export const istDay = (iso: string) => new Date(Date.parse(iso) + 5.5 * 3600000).toISOString().slice(0, 10);

export type NegSaving = {
  id: number; campaign: string; adGroup: string; text: string; matchType: string; appliedOn: string; endedOn: string | null;
  days: number; baselineDaily: number; afterDaily: number | null; saved: number; expected: number;
};
export type PeriodSavings = { from: string; to: string; measured: number; expected: number; negatives: number; rows: NegSaving[]; copyChanges: number };

export function savingsForPeriod(negs: NegativeChange[], checks: NegCheck[], copy: AdChange[], from: string, to: string): PeriodSavings {
  const ended: Record<number, string> = {};
  negs.forEach((x) => { if (x.op === 'remove' && x.status === 'applied' && x.undoOf && x.appliedAt) ended[x.undoOf] = istDay(x.appliedAt); });
  const byNeg: Record<number, NegCheck[]> = {};
  checks.forEach((c) => { (byNeg[c.negId] = byNeg[c.negId] || []).push(c); });
  const rows: NegSaving[] = [];
  negs.filter((x) => x.op === 'add' && x.status === 'applied' && x.appliedAt).forEach((x) => {
    const applied = istDay(x.appliedAt as string);
    const end = ended[x.id] || null;
    // Live days inside the period: from the day after it went live, until it was undone (or the period ends).
    const start = applied >= from ? addDays(applied, 1) : from;
    const stop = end && end < to ? addDays(end, -1) : to;
    const days = stop >= start ? diff(stop, start) + 1 : 0;
    if (days <= 0) return;
    const baselineDaily = x.cost / Math.max(1, x.costDays || 30);
    // Only checks whose whole 7-day window is after the negative went live.
    const valid = (byNeg[x.id] || []).filter((c) => addDays(c.endDay, -6) > applied && (!end || c.endDay <= end));
    const afterDaily = valid.length ? valid.reduce((z, c) => z + c.cost, 0) / valid.length / 7 : null;
    const saved = afterDaily === null ? 0 : Math.max(0, baselineDaily - afterDaily) * days;
    const expected = afterDaily === null ? baselineDaily * days : 0;
    rows.push({ id: x.id, campaign: x.campaign, adGroup: x.adGroup, text: x.text, matchType: x.matchType, appliedOn: applied, endedOn: end, days, baselineDaily, afterDaily, saved, expected });
  });
  rows.sort((a, b) => b.saved + b.expected - (a.saved + a.expected));
  const copyChanges = copy.filter((c) => c.status === 'applied' && c.appliedAt && !c.undoOf && istDay(c.appliedAt) >= from && istDay(c.appliedAt) <= to).length;
  return { from, to, measured: rows.reduce((z, r) => z + r.saved, 0), expected: rows.reduce((z, r) => z + r.expected, 0), negatives: rows.length, rows, copyChanges };
}

export type RangeTotals = { spend: number; signups: number; impressions: number; clicks: number; days: number; cps: number | null; ctr: number | null; perDaySpend: number; perDaySignups: number };
export type CampCompare = { campaign: string; before: RangeTotals; after: RangeTotals };
export type Compare = { before: RangeTotals; after: RangeTotals; campaigns: CampCompare[] };

function totals(rows: DailyRow[], days: number): RangeTotals {
  const spend = rows.reduce((z, r) => z + r.cost, 0), signups = rows.reduce((z, r) => z + r.signups, 0);
  const impressions = rows.reduce((z, r) => z + r.impressions, 0), clicks = rows.reduce((z, r) => z + r.clicks, 0);
  return { spend, signups, impressions, clicks, days, cps: signups > 0 ? spend / signups : null, ctr: impressions > 0 ? clicks / impressions : null,
    perDaySpend: days ? spend / days : 0, perDaySignups: days ? signups / days : 0 };
}

// Before vs after for the chosen campaigns (empty list = all web search/PMax campaigns). Ranges of different
// lengths are compared per day as well, so a 10-day "after" can be set against a 14-day "before".
export function compareRanges(before: DailyRow[], after: DailyRow[], bDays: number, aDays: number, campaigns: string[] | null): Compare {
  const keep = (r: DailyRow) => (campaigns ? campaigns.indexOf(r.campaign) >= 0 : r.channel === 'SEARCH' || r.channel === 'PERFORMANCE_MAX');
  const b = before.filter(keep), a = after.filter(keep);
  const names: Record<string, boolean> = {};
  b.concat(a).forEach((r) => { names[r.campaign] = true; });
  const camps = Object.keys(names).map((c) => ({ campaign: c, before: totals(b.filter((r) => r.campaign === c), bDays), after: totals(a.filter((r) => r.campaign === c), aDays) }))
    .sort((x, y) => y.before.spend + y.after.spend - (x.before.spend + x.after.spend));
  return { before: totals(b, bDays), after: totals(a, aDays), campaigns: camps };
}
