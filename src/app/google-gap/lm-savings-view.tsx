import type { BusinessKey } from '../../lib/stark/businesses';
import Link from 'next/link';
import { listNegatives } from '../../lib/stark/negatives';
import { listChanges } from '../../lib/stark/changes';
import { getDaily, getNegChecks, historyRange } from '../../lib/stark/lm-history';
import { savingsForPeriod, compareRanges, addDays, istDay, type PeriodSavings, type Compare, type RangeTotals } from '../../lib/google/lm-savings';

// STARK 2.0 · LM · Savings report: money saved in the last 15 / 30 days, all time or custom dates,
// and a before-vs-after comparison for any two date ranges. Shown at the top of the LM Impact section.

export type SavingsParams = { p?: string; from?: string; to?: string; bf?: string; bt?: string; af?: string; at?: string; sc?: string };

const inr = (v: number) => '₹' + Math.round(v).toLocaleString('en-IN');
const num = (v: number) => Math.round(v).toLocaleString('en-IN');
const cps = (v: number | null) => (v === null ? '—' : inr(v));
const ctr = (v: number | null) => (v === null ? '—' : (v * 100).toFixed(2) + '%');
const day = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const isDate = (v?: string) => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v);
const pct = (a: number | null, b: number | null) => (a === null || b === null || !b ? null : Math.round((a / b - 1) * 100));
const td = 'px-2 py-2 align-top';
const tdn = 'px-2 py-2 text-right align-top';

type Data = {
  end: string; historyFrom: string | null; firstChange: string | null; period: PeriodSavings; periodKey: string;
  compare: Compare; bf: string; bt: string; af: string; at: string; scope: 'changed' | 'web'; changedCount: number;
};

export async function loadSavings(params: SavingsParams, bk: BusinessKey = 'lm'): Promise<{ data: Data | null; note: string }> {
  try {
    const [negs, copy, range] = await Promise.all([listNegatives(bk, 2000), listChanges(bk, 1000), historyRange(bk)]);
    const yesterday = istDay(new Date(Date.now() - 86400000).toISOString());
    const end = range ? range.last : yesterday;
    const applied = negs.filter((x) => x.status === 'applied' && x.appliedAt).map((x) => istDay(x.appliedAt as string))
      .concat(copy.filter((c) => c.status === 'applied' && c.appliedAt).map((c) => istDay(c.appliedAt as string))).sort();
    const firstChange = applied.length ? applied[0] : null;

    // Period for the savings total.
    let periodKey = params.p === '30' || params.p === 'all' || params.p === 'custom' ? params.p : '15';
    let from = addDays(end, -14), to = end;
    if (periodKey === '30') from = addDays(end, -29);
    if (periodKey === 'all') from = firstChange || (range ? range.first : addDays(end, -29));
    if (periodKey === 'custom') {
      if (isDate(params.from) && isDate(params.to) && (params.from as string) <= (params.to as string)) { from = params.from as string; to = params.to as string; }
      else periodKey = '15';
    }
    const checks = await getNegChecks(negs.filter((x) => x.op === 'add' && x.status === 'applied').map((x) => x.id));
    const period = savingsForPeriod(negs, checks, copy, from, to);

    // Before vs after: defaults are the 14 days before the first change vs the latest 14 days.
    // "After" never starts before the first change (23 Dec: with the first change 8 days ago, the latest 14 days overlapped "before").
    let af = addDays(end, -13), at = end;
    if (firstChange && firstChange > af && firstChange <= end) af = firstChange;
    let bt = firstChange ? addDays(firstChange, -1) : addDays(af, -1);
    let bf = addDays(bt, -13);
    if (isDate(params.af) && isDate(params.at) && (params.af as string) <= (params.at as string)) { af = params.af as string; at = params.at as string; }
    if (isDate(params.bf) && isDate(params.bt) && (params.bf as string) <= (params.bt as string)) { bf = params.bf as string; bt = params.bt as string; }
    const changed: Record<string, boolean> = {};
    negs.filter((x) => x.status === 'applied').forEach((x) => { changed[x.campaign] = true; });
    copy.filter((c) => c.status === 'applied').forEach((c) => { changed[c.campaign] = true; });
    const changedList = Object.keys(changed);
    const scope: 'changed' | 'web' = params.sc === 'web' || !changedList.length ? 'web' : 'changed';
    const days = (a: string, b: string) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000) + 1;
    const [before, after] = await Promise.all([getDaily(bk, bf, bt), getDaily(bk, af, at)]);
    const compare = compareRanges(before, after, days(bf, bt), days(af, at), scope === 'changed' ? changedList : null);
    return { data: { end, historyFrom: range ? range.first : null, firstChange, period, periodKey, compare, bf, bt, af, at, scope, changedCount: changedList.length }, note: '' };
  } catch (e) {
    return { data: null, note: (e as Error).message };
  }
}

function Change({ v, goodUp }: { v: number | null; goodUp: boolean }) {
  if (v === null) return <span className="text-slate-400">—</span>;
  const good = goodUp ? v >= 0 : v <= 0;
  return <span className={`font-semibold ${Math.abs(v) < 3 ? 'text-slate-500' : good ? 'text-emerald-700' : 'text-red-700'}`}>{v > 0 ? '+' : ''}{v}%</span>;
}

function Row({ label, b, a, f, fmt, goodUp }: { label: string; b: RangeTotals; a: RangeTotals; f: (t: RangeTotals) => number | null; fmt: (v: number) => string; goodUp: boolean | null }) {
  const bv = f(b), av = f(a);
  const show = (v: number | null) => (v === null ? '—' : fmt(v));
  return (
    <tr className="border-b border-slate-100">
      <td className={td}>{label}</td>
      <td className={tdn}>{show(bv)}</td>
      <td className={tdn}>{show(av)}</td>
      <td className={tdn}>{goodUp === null ? '' : <Change v={pct(av, bv)} goodUp={goodUp} />}</td>
    </tr>
  );
}

export default function LmSavingsView({ data, note, bk = 'lm' }: { data: Data | null; note: string; bk?: string }) {
  if (!data) return <p className="rounded-lg bg-amber-50 p-4 text-sm text-amber-900">Savings report can’t be shown yet{note ? `: ${note}` : '.'}</p>;
  const P = data.period;
  const C = data.compare;
  const chip = (key: string, label: string) => (
    <Link key={key} href={`/google-gap?b=${bk}&s=impact&p=${key}`} className={`rounded-full border px-3 py-1.5 text-sm ${data.periodKey === key ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-slate-300 bg-white'}`}>{label}</Link>
  );
  const input = 'rounded-md border border-slate-300 px-2 py-1 text-sm';
  return (
    <div className="flex flex-col gap-6">
      <section className="rounded-xl border border-emerald-300 bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">Savings report</h2>
            <p className="text-sm text-slate-600">{day(P.from)} – {day(P.to)} · money saved by negatives approved through STARK</p>
          </div>
          <div className="flex flex-wrap gap-2">{chip('15', 'Last 15 days')}{chip('30', 'Last 30 days')}{chip('all', 'All time')}{chip('custom', 'Custom')}</div>
        </div>
        {(
          <form method="get" action="/google-gap" className="mt-3 flex flex-wrap items-end gap-2 text-sm">
            <input type="hidden" name="b" value={bk} /><input type="hidden" name="s" value="impact" /><input type="hidden" name="p" value="custom" />
            <label className="flex flex-col text-xs text-slate-600">From<input type="date" name="from" defaultValue={P.from} className={input} /></label>
            <label className="flex flex-col text-xs text-slate-600">To<input type="date" name="to" defaultValue={P.to} className={input} /></label>
            <button type="submit" className="min-h-[34px] rounded-md bg-emerald-600 px-3 font-semibold text-white">Show custom dates</button>
          </form>
        )}
        <div className="mt-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
          <div className="rounded-lg bg-emerald-50 p-3"><p className="text-xs font-semibold uppercase text-emerald-800">Saved (measured)</p><p className="text-2xl font-bold tabular-nums text-emerald-900">{inr(P.measured)}</p><p className="text-xs text-emerald-900">negatives with a full week checked</p></div>
          <div className="rounded-lg bg-slate-50 p-3"><p className="text-xs font-semibold uppercase text-slate-500">Expected (still measuring)</p><p className="text-2xl font-bold tabular-nums">{inr(P.expected)}</p><p className="text-xs text-slate-600">first 7 days live, not yet confirmed</p></div>
          <div className="rounded-lg bg-slate-50 p-3"><p className="text-xs font-semibold uppercase text-slate-500">Negatives live in this period</p><p className="text-2xl font-bold tabular-nums">{num(P.negatives)}</p></div>
          <div className="rounded-lg bg-slate-50 p-3"><p className="text-xs font-semibold uppercase text-slate-500">Ad-copy changes went live</p><p className="text-2xl font-bold tabular-nums">{num(P.copyChanges)}</p><p className="text-xs text-slate-600">their effect is in the before vs after below</p></div>
        </div>
        {P.rows.length ? (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead><tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
                <th scope="col" className="px-2 py-2">Negative</th><th scope="col" className="px-2 py-2">Campaign</th><th scope="col" className="px-2 py-2 text-right">Days live</th>
                <th scope="col" className="px-2 py-2 text-right">Cost/day before</th><th scope="col" className="px-2 py-2 text-right">Cost/day now</th><th scope="col" className="px-2 py-2 text-right">Saved</th>
              </tr></thead>
              <tbody className="tabular-nums">
                {P.rows.slice(0, 15).map((r) => (
                  <tr key={r.id} className="border-b border-slate-100">
                    <td className={`${td} font-medium`}>{r.matchType === 'PHRASE' ? `"${r.text}"` : `[${r.text}]`}{r.endedOn ? <span className="block text-xs text-slate-500">undone {day(r.endedOn)}</span> : null}</td>
                    <td className={`${td} text-xs text-slate-600`}>{r.campaign}</td>
                    <td className={tdn}>{r.days}</td>
                    <td className={tdn}>{inr(r.baselineDaily)}</td>
                    <td className={tdn}>{r.afterDaily === null ? <span className="text-sky-800">measuring</span> : inr(r.afterDaily)}</td>
                    <td className={`${tdn} font-semibold text-emerald-800`}>{r.afterDaily === null ? <span className="font-normal text-slate-500">~{inr(r.expected)}</span> : inr(r.saved)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="mt-4 rounded-lg bg-slate-50 p-3 text-sm text-slate-600">No negative approved through STARK was live in this period.</p>}
        <p className="mt-3 text-xs text-slate-600">
          Each live day saves what the search cost per day before it was proposed, minus what it costs per day now (checked weekly on every script run).
          {data.historyFrom ? ` Daily history in STARK starts ${day(data.historyFrom)}.` : ''}{data.firstChange ? ` First STARK change went live ${day(data.firstChange)}.` : ''}
        </p>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-lg font-semibold">Before vs after</h2>
        <p className="text-sm text-slate-600">Pick any two date ranges. Default: the 14 days before the first STARK change vs the latest 14 days (or every day since the first change, if that is shorter). Ranges of different lengths are also compared per day.</p>
        <form method="get" action="/google-gap" className="mt-3 flex flex-wrap items-end gap-2 text-sm">
          <input type="hidden" name="b" value={bk} /><input type="hidden" name="s" value="impact" /><input type="hidden" name="p" value={data.periodKey} />
          {data.periodKey === 'custom' ? <><input type="hidden" name="from" value={P.from} /><input type="hidden" name="to" value={P.to} /></> : null}
          <fieldset className="flex flex-wrap items-end gap-2 rounded-md border border-slate-200 p-2"><legend className="px-1 text-xs font-semibold text-slate-600">Before</legend>
            <input type="date" name="bf" defaultValue={data.bf} className={input} aria-label="Before from" /><span className="text-slate-500">to</span><input type="date" name="bt" defaultValue={data.bt} className={input} aria-label="Before to" />
          </fieldset>
          <fieldset className="flex flex-wrap items-end gap-2 rounded-md border border-slate-200 p-2"><legend className="px-1 text-xs font-semibold text-slate-600">After</legend>
            <input type="date" name="af" defaultValue={data.af} className={input} aria-label="After from" /><span className="text-slate-500">to</span><input type="date" name="at" defaultValue={data.at} className={input} aria-label="After to" />
          </fieldset>
          <label className="flex flex-col text-xs text-slate-600">Campaigns
            <select name="sc" defaultValue={data.scope} className={input}>
              <option value="changed" disabled={!data.changedCount}>With STARK changes ({data.changedCount})</option>
              <option value="web">All Search + PMax</option>
            </select>
          </label>
          <button type="submit" className="min-h-[34px] rounded-md bg-indigo-600 px-3 font-semibold text-white">Compare</button>
        </form>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead><tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
              <th scope="col" className="px-2 py-2"></th>
              <th scope="col" className="px-2 py-2 text-right">Before<span className="block font-normal normal-case">{day(data.bf)} – {day(data.bt)}</span></th>
              <th scope="col" className="px-2 py-2 text-right">After<span className="block font-normal normal-case">{day(data.af)} – {day(data.at)}</span></th>
              <th scope="col" className="px-2 py-2 text-right">Change</th>
            </tr></thead>
            <tbody className="tabular-nums">
              <Row label="Spend" b={C.before} a={C.after} f={(t) => t.spend} fmt={inr} goodUp={null} />
              <Row label="Spend per day" b={C.before} a={C.after} f={(t) => t.perDaySpend} fmt={inr} goodUp={null} />
              <Row label="Sign-ups" b={C.before} a={C.after} f={(t) => t.signups} fmt={num} goodUp />
              <Row label="Sign-ups per day" b={C.before} a={C.after} f={(t) => t.perDaySignups} fmt={(v) => v.toFixed(1)} goodUp />
              <Row label="Cost per sign-up" b={C.before} a={C.after} f={(t) => t.cps} fmt={inr} goodUp={false} />
              <Row label="CTR" b={C.before} a={C.after} f={(t) => t.ctr} fmt={(v) => ctr(v)} goodUp />
            </tbody>
          </table>
        </div>
        {C.campaigns.length ? (
          <details className="mt-4">
            <summary className="cursor-pointer text-sm font-medium text-indigo-700">By campaign ({C.campaigns.length})</summary>
            <div className="mt-2 overflow-x-auto">
              <table className="w-full border-collapse text-sm">
                <thead><tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
                  <th scope="col" className="px-2 py-2">Campaign</th><th scope="col" className="px-2 py-2 text-right">Spend/day</th><th scope="col" className="px-2 py-2 text-right">Sign-ups/day</th>
                  <th scope="col" className="px-2 py-2 text-right">Cost/sign-up</th><th scope="col" className="px-2 py-2 text-right">CTR</th>
                </tr></thead>
                <tbody className="tabular-nums">
                  {C.campaigns.slice(0, 40).map((c) => (
                    <tr key={c.campaign} className="border-b border-slate-100">
                      <td className={`${td} text-xs`}>{c.campaign}</td>
                      <td className={tdn}>{inr(c.before.perDaySpend)} → {inr(c.after.perDaySpend)}</td>
                      <td className={tdn}>{c.before.perDaySignups.toFixed(1)} → {c.after.perDaySignups.toFixed(1)} <Change v={pct(c.after.perDaySignups, c.before.perDaySignups)} goodUp /></td>
                      <td className={tdn}>{cps(c.before.cps)} → {cps(c.after.cps)} <Change v={pct(c.after.cps, c.before.cps)} goodUp={false} /></td>
                      <td className={tdn}>{ctr(c.before.ctr)} → {ctr(c.after.ctr)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        ) : null}
        <p className="mt-3 text-xs text-slate-600">Before/after shows what changed in those campaigns, not proof that STARK caused all of it: budgets, bids, other edits and demand also move. {data.historyFrom ? `Dates before ${day(data.historyFrom)} have no data yet.` : ''}</p>
      </section>
    </div>
  );
}
