import type { BusinessKey } from '../../lib/stark/businesses';
import Link from 'next/link';
import { getGoogleSnapshot } from '../../lib/google';
import { computeLmImpact, type LmImpact, type Week } from '../../lib/google/lm-impact';
import { LM_SIGNUP_ACTION } from '../../lib/google/lm';
import { listNegatives } from '../../lib/stark/negatives';
import { listChanges } from '../../lib/stark/changes';

// STARK 2.0 · LM · Impact of the changes approved through STARK (negatives and ad copy).
// Used on the LM Google page (Impact section) and on Tool Impact.

const inr = (v: number) => '₹' + Math.round(v).toLocaleString('en-IN');
const num = (v: number) => Math.round(v).toLocaleString('en-IN');
const cps = (v: number | null) => (v === null ? '—' : inr(v));
const day = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const pctChange = (a: number | null, b: number | null) => (a === null || b === null || !b ? null : Math.round((a / b - 1) * 100));
const ctr = (v: number | null) => (v === null ? '—' : (v * 100).toFixed(2) + '%');
const rate = (v: number | null) => (v === null ? '—' : v.toFixed(1));
const td = 'px-2 py-2 align-top';
const tdn = 'px-2 py-2 text-right align-top';

export async function loadLmImpact(bk: BusinessKey = 'lm'): Promise<{ impact: LmImpact | null; note: string }> {
  try {
    const snap = await getGoogleSnapshot(bk);
    if (!snap) return { impact: null, note: 'No Google data yet.' };
    const info = (snap.tabs.run_info || []).find((r) => String(r.key) === 'signup_action');
    const [negs, copy] = await Promise.all([listNegatives(bk, 1000), listChanges(bk, 500)]);
    return { impact: computeLmImpact(snap.tabs, negs, copy, snap.signupAction || (info ? String(info.value) : LM_SIGNUP_ACTION)), note: '' };
  } catch (e) {
    return { impact: null, note: (e as Error).message };
  }
}

function Change({ v, goodUp }: { v: number | null; goodUp: boolean }) {
  if (v === null) return null;
  const good = goodUp ? v >= 0 : v <= 0;
  return <span className={`ml-1 text-xs font-semibold ${Math.abs(v) < 3 ? 'text-slate-500' : good ? 'text-emerald-700' : 'text-red-700'}`}>{v > 0 ? '+' : ''}{v}%</span>;
}
function WeekCell({ w }: { w: Week | null }) {
  if (!w) return <span className="text-slate-400">—</span>;
  return <span>{inr(w.spend)} · {num(w.signups)} · {cps(w.cps)}<span className="block text-xs text-slate-500">CTR {ctr(w.ctr)}</span></span>;
}
function Kpi({ label, value, sub }: { label: string; value: React.ReactNode; sub: React.ReactNode }) {
  return (
    <div className="rounded-lg bg-slate-50 p-3">
      <p className="text-xs font-semibold uppercase text-slate-500">{label}</p>
      <p className="text-xl font-bold tabular-nums">{value}</p>
      <p className="text-xs text-slate-600">{sub}</p>
    </div>
  );
}
const STATE: Record<string, { label: string; cls: string }> = {
  measured: { label: 'Saved', cls: 'bg-emerald-100 text-emerald-800' },
  leaking: { label: 'Still spending', cls: 'bg-amber-100 text-amber-900' },
  measuring: { label: 'Measuring', cls: 'bg-sky-100 text-sky-900' },
  undone: { label: 'Undone', cls: 'bg-slate-100 text-slate-600' },
};

export default function LmImpactView({ impact, note, compact = false, bk = 'lm' }: { impact: LmImpact | null; note: string; compact?: boolean; bk?: string }) {
  if (!impact) return <p className="rounded-lg bg-amber-50 p-4 text-sm text-amber-900">Impact can’t be shown yet{note ? `: ${note}` : '.'}</p>;
  const T = impact.totals;
  if (!T.negativesLive && !T.copyLive) {
    return (
      <section className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-700">
        <h2 className="text-lg font-semibold text-slate-900">Impact of STARK changes · {bk === 'checkout' ? 'Shiprocket Checkout' : 'Shiprocket LM'}</h2>
        <p className="mt-1">Nothing approved yet. Once negatives or new ad lines are approved and live, this shows what they saved and how the campaigns did the week after.</p>
        <p className="mt-2"><Link className="font-medium text-indigo-700 underline" href={`/google-gap?b=${bk}&s=keywords`}>Pick negatives</Link> · <Link className="font-medium text-indigo-700 underline" href={`/google-gap/assets?b=${bk}`}>Rewrite Low ad lines</Link></p>
      </section>
    );
  }
  const suChange = pctChange(T.after.signups, T.before.signups);
  const cpsChange = pctChange(T.after.cps, T.before.cps);
  const list = compact ? impact.negatives.slice(0, 8) : impact.negatives;
  return (
    <div className="flex flex-col gap-6">
      <section className="rounded-xl border border-emerald-300 bg-white p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-semibold">Impact of STARK changes · {bk === 'checkout' ? 'Shiprocket Checkout' : 'Shiprocket LM'} Google</h2>
          <p className="text-xs text-slate-500">Data up to {day(impact.asOf)}</p>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-3 xl:grid-cols-4">
          <div className="rounded-lg bg-emerald-50 p-3">
            <p className="text-xs font-semibold uppercase text-emerald-800">Saved per week</p>
            <p className="text-2xl font-bold tabular-nums text-emerald-900">{inr(T.savedPerWeek)}</p>
            <p className="text-xs text-emerald-900">from {T.measured} measured negative{T.measured === 1 ? '' : 's'}{T.measuring ? ` · ${T.measuring} still measuring (about ${inr(T.measuringPerWeek)}/wk more expected)` : ''}</p>
          </div>
          <div className="rounded-lg bg-slate-50 p-3">
            <p className="text-xs font-semibold uppercase text-slate-500">Changes live</p>
            <p className="text-2xl font-bold tabular-nums">{T.negativesLive + T.copyLive}</p>
            <p className="text-xs text-slate-600">{T.negativesLive} negatives · {T.copyLive} ad lines</p>
          </div>
          <div className="rounded-lg bg-slate-50 p-3">
            <p className="text-xs font-semibold uppercase text-slate-500">Sign-ups, changed campaigns</p>
            <p className="text-2xl font-bold tabular-nums">{T.campaignsMeasured ? <>{num(T.before.signups)} → {num(T.after.signups)}<Change v={suChange} goodUp /></> : '—'}</p>
            <p className="text-xs text-slate-600">{T.campaignsMeasured ? `${T.campaignsMeasured} campaigns · week before the first change vs latest week` : 'needs a full week after the first change'}</p>
          </div>
          <div className="rounded-lg bg-slate-50 p-3">
            <p className="text-xs font-semibold uppercase text-slate-500">Cost per sign-up, same campaigns</p>
            <p className="text-2xl font-bold tabular-nums">{T.campaignsMeasured ? <>{cps(T.before.cps)} → {cps(T.after.cps)}<Change v={cpsChange} goodUp={false} /></> : '—'}</p>
            <p className="text-xs text-slate-600">spend {inr(T.before.spend)} → {inr(T.after.spend)}</p>
          </div>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-3 xl:grid-cols-4">
          <Kpi label="CTR, changed campaigns" value={T.campaignsMeasured ? <>{ctr(T.before.ctr)} → {ctr(T.after.ctr)}<Change v={pctChange(T.after.ctr, T.before.ctr)} goodUp /></> : '—'} sub="week before the first change vs latest week" />
          <Kpi label="CTR, ad groups with new copy" value={T.adGroupsMeasured ? <>{ctr(T.agBefore.ctr)} → {ctr(T.agAfter.ctr)}<Change v={pctChange(T.agAfter.ctr, T.agBefore.ctr)} goodUp /></> : '—'} sub={T.adGroupsMeasured ? `${T.adGroupsMeasured} ad groups · sign-ups ${num(T.agBefore.signups)} → ${num(T.agAfter.signups)}` : 'needs a full week after the change'} />
          <Kpi label="New lines vs replaced: CTR" value={T.linesCompared ? <>{ctr(T.oldLines.ctr)} → {ctr(T.newLines.ctr)}<Change v={pctChange(T.newLines.ctr, T.oldLines.ctr)} goodUp /></> : '—'} sub={T.linesCompared ? `${T.linesCompared} lines with 300+ impressions` : 'once new lines have 300+ impressions'} />
          <Kpi label="New lines vs replaced: sign-ups / 1,000 impr" value={T.linesCompared ? <>{rate(T.oldLines.signupsPer1000)} → {rate(T.newLines.signupsPer1000)}<Change v={pctChange(T.newLines.signupsPer1000, T.oldLines.signupsPer1000)} goodUp /></> : '—'} sub="replaced line: its last 30 days when proposed" />
        </div>
        <p className="mt-3 text-xs text-slate-600">
          <b>How it’s measured.</b> A negative’s saving = what that search cost per week before it was proposed, minus what it cost in the latest full week after it went live (usually ₹0).
          Campaigns and ad groups compare the 7 days before their first STARK change with the latest 7 days (spend, sign-ups, cost per sign-up, CTR). A new ad line is compared with the line it replaced: the old line’s last 30 days saved when the change was proposed vs the new line since it went live. Those before/after numbers show what changed, not proof that STARK caused all of it: budgets, bids, other edits and demand also move.
          {impact.hasRecentTerms ? '' : ' (Saving per negative needs the updated LM data script, which sends the last 7 days of search terms.)'}
        </p>
      </section>

      {impact.campaigns.length ? (
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="mb-2 font-semibold">Campaigns with STARK changes</h3>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
                  <th scope="col" className="px-2 py-2">Campaign</th><th scope="col" className="px-2 py-2">First change</th>
                  <th scope="col" className="px-2 py-2 text-right">Week before (spend · sign-ups · cost/sign-up)</th>
                  <th scope="col" className="px-2 py-2 text-right">Latest week</th><th scope="col" className="px-2 py-2 text-right">Sign-ups</th><th scope="col" className="px-2 py-2 text-right">Cost/sign-up</th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {impact.campaigns.map((c) => (
                  <tr key={c.campaign} className="border-b border-slate-100">
                    <td className={td}>{c.campaign}<span className="block text-xs text-slate-500">{c.negatives} negatives · {c.copyChanges} ad lines</span></td>
                    <td className={td}>{day(c.firstChange)}</td>
                    <td className={tdn}><WeekCell w={c.before} /></td>
                    <td className={tdn}>{c.after ? <WeekCell w={c.after} /> : <span className="text-sky-800">measuring · {c.daysLeft} day{c.daysLeft === 1 ? '' : 's'} left</span>}</td>
                    <td className={tdn}>{c.before && c.after ? <Change v={pctChange(c.after.signups, c.before.signups)} goodUp /> : '—'}</td>
                    <td className={tdn}>{c.before && c.after ? <Change v={pctChange(c.after.cps, c.before.cps)} goodUp={false} /> : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {impact.negatives.length ? (
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="mb-2 font-semibold">Negatives: cost per week before vs after</h3>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
                  <th scope="col" className="px-2 py-2">Negative</th><th scope="col" className="px-2 py-2">Campaign</th><th scope="col" className="px-2 py-2">Live since</th>
                  <th scope="col" className="px-2 py-2 text-right">Before / week</th><th scope="col" className="px-2 py-2 text-right">After / week</th><th scope="col" className="px-2 py-2 text-right">Saved / week</th><th scope="col" className="px-2 py-2">Status</th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {list.map((x) => (
                  <tr key={x.id} className="border-b border-slate-100">
                    <td className={`${td} font-medium`}>{x.matchType === 'PHRASE' ? `"${x.text}"` : `[${x.text}]`}</td>
                    <td className={`${td} text-xs text-slate-600`}>{x.campaign}{x.adGroup ? ` › ${x.adGroup}` : ''}</td>
                    <td className={`${td} text-xs`}>{day(x.appliedOn)} · {x.by}</td>
                    <td className={tdn}>{inr(x.baselineWeek)}</td>
                    <td className={tdn}>{x.afterWeek === null ? '—' : inr(x.afterWeek)}</td>
                    <td className={`${tdn} font-semibold text-emerald-800`}>{x.saved === null ? '—' : inr(x.saved)}</td>
                    <td className={td}>
                      <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${STATE[x.state].cls}`}>{STATE[x.state].label}</span>
                      {x.state === 'measuring' ? <span className="block text-xs text-slate-500">{x.daysLeft} day{x.daysLeft === 1 ? '' : 's'} left</span> : null}
                      {x.state === 'leaking' ? <span className="block text-xs text-slate-500">a close variant or another ad group still matches</span> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {compact && impact.negatives.length > list.length ? <p className="mt-2 text-sm"><Link className="text-indigo-700 underline" href={`/google-gap?b=${bk}&s=impact`}>All {impact.negatives.length} negatives</Link></p> : null}
        </section>
      ) : null}

      {impact.copy.length && !compact ? (
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="mb-2 font-semibold">New ad lines: how they do</h3>
          <p className="mb-2 text-xs text-slate-600">The replaced line’s CTR and sign-up rate (its last 30 days, saved when proposed) vs the new line’s since it went live, plus the ad group’s week before vs latest week. A new line needs about 2 weeks of impressions before the comparison is reliable.</p>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
                  <th scope="col" className="px-2 py-2">Change</th><th scope="col" className="px-2 py-2">Live since</th><th scope="col" className="px-2 py-2">Old line → new line</th>
                  <th scope="col" className="px-2 py-2 text-right">Ad group: week before</th><th scope="col" className="px-2 py-2 text-right">Latest week</th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {impact.copy.map((c) => (
                  <tr key={c.id} className="border-b border-slate-100">
                    <td className={td}>
                      <span className="text-xs text-slate-500">{c.campaign} › {c.adGroup} · {c.field}{c.undo ? ' · undo' : ''}</span>
                      <span className="block line-through decoration-red-400">{c.oldText}</span>
                      <span className="block font-medium">{c.newText}</span>
                    </td>
                    <td className={`${td} text-xs`}>{day(c.appliedOn)} · {c.by}</td>
                    <td className={td}>
                      {c.oldLine ? <span className="block text-xs text-slate-500">Old: CTR {ctr(c.oldLine.ctr)} · {rate(c.oldLine.signupsPer1000)} sign-ups/1,000 · {num(c.oldLine.impressions)} impr</span> : <span className="block text-xs text-slate-400">Old line not saved</span>}
                      {c.line ? <span className="block text-xs"><b>New ({c.line.rating}):</b> CTR {ctr(c.line.ctr)}<Change v={c.oldLine ? pctChange(c.line.ctr, c.oldLine.ctr) : null} goodUp /> · {rate(c.line.signupsPer1000)} sign-ups/1,000 · {num(c.line.impressions)} impr</span> : <span className="block text-xs text-slate-500">New: no impressions yet</span>}
                    </td>
                    <td className={tdn}><WeekCell w={c.before} /></td>
                    <td className={tdn}>{c.after ? <WeekCell w={c.after} /> : <span className="text-sky-800">measuring · {c.daysLeft}d left</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </div>
  );
}
