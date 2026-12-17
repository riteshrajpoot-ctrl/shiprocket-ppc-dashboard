// Opportunities tab, design v2 (same layout and colours as the agreed STARK design):
// 4 · best moves (dark panel) → 1 · missing keywords → 2 · market demand → 3 · uncovered themes → 5 · what changed in who pays
// → 6 · top 15 locations → 7 · competitors → hidden ideas.
import Link from 'next/link';
import CopyButton from '../../components/copy-button';
import { NotApplicable, HiddenList, type HiddenItem } from '../../components/not-applicable';
import type { LmGaps } from '../../lib/google/lm-gaps';
import type { DemandTheme, PayChange, LocRow, Move } from '../../lib/google/lm-opps2';

const inr = (v: number) => '₹' + Math.round(v).toLocaleString('en-IN');
const num = (v: number) => Math.round(v).toLocaleString('en-IN');
const pct = (v: number | null) => (v === null ? '—' : `${v >= 0 ? '+' : '−'}${Math.abs(Math.round(v * 100))}%`);
const tone = (v: number | null) => (v === null ? 'text-slate-500' : v >= 0.02 ? 'text-emerald-700' : v <= -0.02 ? 'text-red-700' : 'text-slate-700');

function Block({ id, n, title, sub, children, right }: { id?: string; n: number; title: string; sub?: React.ReactNode; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id || 'b' + n}-h`} className="scroll-mt-20 rounded-2xl border border-slate-200 bg-white p-5 lg:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id={`${id || 'b' + n}-h`} className="text-lg font-bold text-slate-900">{n} · {title}</h2>
        {right}
      </div>
      {sub ? <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{sub}</p> : null}
      <div className="mt-4">{children}</div>
    </section>
  );
}
const Waiting = ({ children }: { children: React.ReactNode }) => <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600">{children}</p>;

function Spark({ v }: { v: number[] }) {
  if (v.length < 2) return null;
  const mx = Math.max(...v), mn = Math.min(...v), w = 220, h = 44;
  const pts = v.map((x, i) => `${((i * w) / (v.length - 1)).toFixed(1)},${(h - 4 - ((x - mn) / (mx - mn || 1)) * (h - 8)).toFixed(1)}`).join(' ');
  return <svg viewBox={`0 0 ${w} ${h}`} width="100%" height={h} aria-hidden="true"><polyline points={pts} fill="none" stroke="#4f46e5" strokeWidth="2" /></svg>;
}

const FLAG: Record<DemandTheme['flag'], { label: string; cls: string; card: string }> = {
  'up-share-down': { label: 'Demand up, share down', cls: 'bg-red-100 text-red-800', card: 'border-red-200 bg-red-50/40' },
  up: { label: 'Growing · you keep up', cls: 'bg-emerald-100 text-emerald-800', card: 'border-slate-200 bg-white' },
  down: { label: 'Shrinking', cls: 'bg-slate-100 text-slate-700', card: 'border-slate-200 bg-white' },
  steady: { label: 'Steady', cls: 'bg-slate-100 text-slate-700', card: 'border-slate-200 bg-white' },
};
const MOVE: Record<LocRow['move'], { label: string; cls: string }> = {
  raise: { label: 'Raise bid +10%', cls: 'bg-emerald-100 text-emerald-800' }, lower: { label: 'Lower bid −10%', cls: 'bg-red-100 text-red-800' }, keep: { label: 'Keep', cls: 'bg-slate-100 text-slate-600' },
};

export default function LmOppsView({ moves, gaps, demand, demandFetched, changes, hasChanges, locs, hidden, competitors }: {
  moves: Move[]; gaps: LmGaps | null; demand: DemandTheme[]; demandFetched: string | null; changes: PayChange[]; hasChanges: boolean;
  locs: { rows: LocRow[]; avgCpf: number | null; appFree: boolean }; hidden: HiddenItem[]; competitors: React.ReactNode | null;
}) {
  return (
    <div className="flex flex-col gap-6">
      <div className="rounded-2xl border border-slate-200 bg-white px-5 py-4">
        <p className="text-xs font-semibold uppercase tracking-wider text-indigo-600">Google · Opportunities</p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 lg:text-3xl">Where LM can win more paying sellers next</h1>
        <p className="mt-1 text-sm text-slate-600">Short answers, refreshed every week. Every idea is judged on first recharge (FTR), not only sign-ups.</p>
        <p className="mt-1 text-xs text-slate-500"><b className="text-slate-700">✕ Not applicable</b> on any idea hides it for good: you pick a reason, and STARK never suggests it, or the same idea reworded, again. Undo from “Hidden” at the bottom.</p>
      </div>

      {/* 4 · best moves: shown in Overview's top 5 actions since the 7-section layout */}
      {moves.length ? (
      <section aria-labelledby="moves-h" className="rounded-2xl bg-slate-900 p-5 text-white lg:p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="moves-h" className="text-xl font-bold">4 · This week’s 3 best moves</h2>
          <span className="text-xs text-slate-400">Picked from the blocks below · biggest FTR gain per rupee first</span>
        </div>
        {moves.length ? (
          <div className="mt-4 grid grid-cols-1 gap-3.5 lg:grid-cols-3">
            {moves.map((m, i) => (
              <article key={m.key} className="flex flex-col gap-2.5 rounded-xl bg-slate-800 p-4">
                <span className="text-xs font-bold text-orange-300">{i + 1} · {m.kind}</span>
                <p className="break-words text-base font-bold leading-snug [overflow-wrap:anywhere]">{m.title}</p>
                <p className="text-sm leading-relaxed text-slate-300 [overflow-wrap:anywhere]">{m.why}</p>
                <p className="text-sm font-bold text-emerald-300">{m.impact}</p>
                <div className="mt-auto flex flex-wrap items-center gap-2">
                  <a href={m.href} className="inline-flex min-h-[40px] items-center rounded-lg bg-orange-500 px-3.5 text-sm font-bold text-white hover:bg-orange-600">{m.cta}</a>
                  <span className="[&_button]:border-slate-600 [&_button]:bg-transparent [&_button]:text-slate-300 [&_button:hover]:bg-slate-700"><NotApplicable business="lm" kind="idea" itemKey={m.key} label={m.title} /></span>
                </div>
              </article>
            ))}
          </div>
        ) : <p className="mt-4 text-sm text-slate-400">No move stands out this week.</p>}
      </section>
      ) : null}

      {/* 1 · missing keywords */}
      <Block id="gaps" n={1} title="Missing keywords in your ad groups"
        sub={<>Each keyword only joins a campaign of its own theme (a courier keyword only a Courier campaign). <b>Your search term</b> = already brought sign-ups through another keyword’s match; <b>Keyword Planner</b> = a search you never showed for. Shown only when the estimated cost per FTR is at or below the Non-brand average{gaps && gaps.nbAvg ? ` (${inr(gaps.nbAvg)})` : ''}. Action: add as exact keywords; the ad group’s ads already fit.</>}>
        {gaps && gaps.rows.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] table-fixed border-collapse text-sm">
              <thead><tr className="text-left text-[11px] uppercase tracking-wide text-slate-500">
                <th className="w-[23%] border-b border-slate-200 p-2">Campaign › ad group</th><th className="w-[43%] border-b border-slate-200 p-2">Add as exact keywords</th><th className="w-[22%] border-b border-slate-200 p-2">Evidence</th><th className="w-[12%] border-b border-slate-200 p-2 text-right">Est. cost / FTR</th>
              </tr></thead>
              <tbody>
                {gaps.rows.map((r) => (
                  <tr key={r.campaign + r.adGroup} className="align-top">
                    <td className="border-b border-slate-100 p-2.5"><p className="font-semibold [overflow-wrap:anywhere]">{r.campaign}</p><p className="text-xs text-slate-500">› {r.adGroup}{r.closeTo ? ` (e.g. “${r.closeTo}”)` : ''}</p><div className="mt-2"><CopyButton text={r.keywords.map((k) => `[${k.keyword}]`).join('\n')} label="Copy as exact" /></div></td>
                    <td className="border-b border-slate-100 p-2.5">
                      <div className="flex flex-col gap-2">
                        {r.keywords.map((k) => (
                          <div key={k.keyword}>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="rounded-lg bg-indigo-50 px-2 py-1 font-semibold text-indigo-900">{k.keyword}</span>
                              <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${k.source === 'term' ? 'bg-emerald-100 text-emerald-800' : 'bg-sky-100 text-sky-900'}`}>{k.source === 'term' ? 'YOUR SEARCH TERM' : 'KEYWORD PLANNER'}</span>
                              <NotApplicable business="lm" kind="keyword" itemKey={k.keyword} label={k.keyword} small />
                            </div>
                            <p className="mt-0.5 text-xs tabular-nums text-indigo-700">
                              {k.source === 'term' ? <>{num(k.termSignups || 0)} sign-ups in {gaps.termDays} days ({inr(k.termCost || 0)}) via “{k.matchedVia}”</>
                                : <>{num(k.avg)}/mo{k.growth !== null ? <> · <b className={tone(k.growth)}>{pct(k.growth)}</b> {k.growthBasis === 'year' ? 'vs last year' : 'vs 3 months before'}</> : null} · bid {k.lowBid ? inr(k.lowBid) : '?'}–{k.highBid ? inr(k.highBid) : '?'}</>}
                            </p>
                          </div>
                        ))}
                      </div>
                    </td>
                    <td className="border-b border-slate-100 p-2.5 text-xs leading-relaxed text-slate-700">{r.evidence}</td>
                    <td className="border-b border-slate-100 p-2.5 text-right font-bold tabular-nums text-emerald-700">{r.keywords.length > 1 ? `${inr(Math.min(...r.keywords.map((k) => k.estCpf)))}–${inr(Math.max(...r.keywords.map((k) => k.estCpf)))}` : inr(r.keywords[0].estCpf)}{gaps.nbAvg ? <span className="block text-[11px] font-medium text-slate-500">NB avg {inr(gaps.nbAvg)}</span> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Waiting>{gaps ? gaps.note : 'Waiting for the weekly Keyword Planner run.'}</Waiting>}
        {gaps && gaps.notWorth.length ? <p className="mt-2 text-xs text-slate-500"><b>Checked, not worth it</b> (above the Non-brand average): {gaps.notWorth.map((k) => `${k.keyword} (${inr(k.estCpf)})`).join(' · ')}</p> : null}
      </Block>

      {/* 2 · market demand */}
      <Block n={2} title="Market demand by theme" right={<span className="text-xs text-slate-500">Keyword Planner, India{demandFetched ? ` · ${new Date(demandFetched).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}` : ''} · seller themes only</span>}
        sub={<>Look for <b>demand up, your share down</b>: the market is growing and your ads aren’t keeping up. Searches = Google searches in India last month for the theme’s keywords (Keyword Planner). Your share = your ads’ impressions in the theme ÷ those searches.</>}>
        {demand.length ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {demand.map((t) => (
              <article key={t.theme} className={`flex flex-col gap-1.5 rounded-xl border p-3.5 ${FLAG[t.flag].card}`}>
                <div><span className="font-bold">{t.theme}</span><p className="text-xs tabular-nums text-slate-500" title="Google searches in India last month for all Keyword Planner keywords in this theme"><b className="text-slate-700">{num(t.searches)}</b> Google searches last month</p></div>
                <Spark v={t.months} />
                <div className="flex flex-wrap gap-3 text-xs tabular-nums">
                  {t.yoy !== null ? <span>vs last year <b className={tone(t.yoy)}>{pct(t.yoy)}</b></span> : null}
                  <span>vs 3 months <b className={tone(t.m3)}>{pct(t.m3)}</b></span>
                </div>
                <div className="text-xs tabular-nums text-slate-700">Your share {t.share === null ? '—' : `${Math.round(t.share * 100)}%`}{t.shareBefore !== null ? ` (was ${Math.round(t.shareBefore * 100)}%)` : ''}</div>
                <span className={`self-start rounded-full px-2 py-0.5 text-[11px] font-bold ${FLAG[t.flag].cls}`}>{FLAG[t.flag].label}</span>
              </article>
            ))}
          </div>
        ) : <Waiting>Arrives with the weekly Keyword Planner run.</Waiting>}
      </Block>

      {/* 3 · uncovered themes */}
      <Block n={3} title="Themes you don’t cover yet" right={<span className="text-xs text-slate-500">Seller searches with no campaign of their own · at most 3</span>}>
        {gaps && gaps.newCampaigns.length ? (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
            {gaps.newCampaigns.slice(0, 3).map((c) => (
              <article key={c.name} className="flex flex-col gap-2 rounded-xl border border-slate-200 p-4">
                <div className="flex items-baseline justify-between gap-2"><span className="text-base font-bold">{c.name}</span><span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">REAL</span></div>
                <p className="text-sm text-slate-700">Sellers search for this every month, and you have no campaign for it. Run it as its own campaign with its own ads, like SR_Amazon, not inside a courier or shipping campaign.</p>
                <p className="text-xs text-indigo-700">{c.keywords.map((k) => `${k.keyword} (${num(k.avg)}${k.growth !== null ? `, ${pct(k.growth)}` : ''})`).join(' · ')}</p>
                <p className="text-xs"><b>{num(c.searches)}</b> seller searches/mo</p>
                <div className="mt-auto flex flex-wrap gap-2">
                  <Link href={`/google-gap?b=lm&s=utm&type=SR_NB&theme=${encodeURIComponent(c.name.split(' ')[0])}&format=Exact`} className="inline-flex min-h-[36px] items-center rounded-lg border border-indigo-600 px-3 text-xs font-bold text-indigo-800 hover:bg-indigo-50">Make its tracking link</Link>
                  <NotApplicable business="lm" kind="idea" itemKey={'campaign ' + c.name} label={`New campaign: ${c.name}`} />
                </div>
              </article>
            ))}
          </div>
        ) : <Waiting>None this week. STARK checks seller searches for Flipkart, Meesho, Shopify and other platforms you have no campaign for (at least 300 searches a month). The new seller seeds reach Keyword Planner at its next run; run runKeywordPlanner once to check now.</Waiting>}
      </Block>

      {/* 5 · what changed in who pays */}
      <Block id="changes" n={5} title="What changed in who reaches FTR" right={<span className="text-xs text-slate-500">Each group vs its own last 12 weeks · BigQuery</span>}
        sub="Shows a group only when its sign-up → FTR % moved 15% or more against its own usual level. No fixed comparisons such as brand vs non-brand, so this block is empty when nothing changed.">
        {!hasChanges ? <Waiting>Arrives with data script v16 (it adds the 12-week comparison and the drill-down).</Waiting> : changes.length ? (
          <div className="flex flex-col gap-4">
            {changes.slice(0, 3).map((c) => {
              const max = Math.max(...c.rows.map((r) => r.rate));
              return (
                <article key={c.key} className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200 p-4 lg:grid-cols-[minmax(0,18rem)_minmax(0,1fr)]">
                  <div className="flex flex-col gap-2.5">
                    <p className="text-base font-bold">{c.title}</p>
                    {c.rows.map((r, i) => (
                      <div key={r.label}>
                        <div className="flex justify-between gap-2 text-xs tabular-nums text-slate-700"><span className="whitespace-nowrap">{r.label}</span><span className="text-right">{num(r.su)} sign-ups → <b>{num(r.ftr)} FTR</b></span></div>
                        <div className="mt-1 h-2.5 rounded bg-slate-100"><div className="h-2.5 rounded" style={{ width: `${Math.max(4, (r.rate / max) * 100)}%`, background: i === 1 && r.rate < c.rows[0].rate ? '#b45309' : '#047857' }} /></div>
                        <p className="mt-0.5 text-xs font-bold tabular-nums" style={{ color: i === 1 && r.rate < c.rows[0].rate ? '#b45309' : '#047857' }}>{(r.rate * 100).toFixed(1)}% reach FTR</p>
                      </div>
                    ))}
                    <p className="text-[11px] text-slate-500">{c.src}</p>
                    <div><NotApplicable business="lm" kind="idea" itemKey={c.key} label={c.title} small /></div>
                  </div>
                  <div className="flex flex-col gap-3">
                    <p className="text-sm leading-relaxed text-slate-800">{c.so}</p>
                    {c.drivers.length ? (
                      <div className="overflow-x-auto">
                        <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Where it comes from</p>
                        <table className="w-full min-w-[520px] table-fixed border-collapse text-xs tabular-nums">
                          <thead><tr className="text-left text-[10px] uppercase tracking-wide text-slate-500"><th className="w-[44%] border-b border-slate-200 p-1.5">Campaign › ad group · keyword</th><th className="w-[16%] border-b border-slate-200 p-1.5 text-right">Sign-ups</th><th className="w-[14%] border-b border-slate-200 p-1.5 text-right">Payers</th><th className="w-[26%] border-b border-slate-200 p-1.5">Weekly sign-ups (8 wks)</th></tr></thead>
                          <tbody>
                            {c.drivers.map((d) => {
                              const mx = Math.max(1, ...d.weekly.map((w) => w.su));
                              return (
                                <tr key={d.campaign + d.adGroup + d.keyword + d.platform} className="align-top">
                                  <td className="border-b border-slate-100 p-1.5"><b className="[overflow-wrap:anywhere]">{d.campaign}</b> › {d.adGroup || '—'}<span className="block text-slate-500">{d.keyword ? `“${d.keyword}” · ` : ''}{d.platform === 'MWEB' ? 'mobile web' : d.platform === 'WEB' ? 'desktop' : d.platform}{d.started ? <> · <b className="text-amber-700">jumped week of {new Date(d.started + 'T00:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })}</b></> : ''}</span></td>
                                  <td className="border-b border-slate-100 p-1.5 text-right">{num(d.suBefore)} → <b>{num(d.suNow)}</b></td>
                                  <td className="border-b border-slate-100 p-1.5 text-right">{num(d.ftrBefore)} → <b>{num(d.ftrNow)}</b></td>
                                  <td className="border-b border-slate-100 p-1.5"><div className="flex h-6 items-end gap-0.5" aria-label="weekly sign-ups">{d.weekly.map((w) => <div key={w.week} title={`${w.week}: ${w.su} sign-ups, ${w.f7} paid in 7 days`} className={`min-w-[6px] flex-1 rounded-sm ${d.started && w.week >= d.started ? 'bg-amber-500' : 'bg-slate-300'}`} style={{ height: `${Math.max(8, (w.su / mx) * 100)}%` }} />)}</div></td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    ) : null}
                    {c.actions.length ? (
                      <div className="rounded-lg border border-orange-200 bg-orange-50 p-3">
                        <p className="text-xs font-bold uppercase tracking-wide text-orange-800">What to do</p>
                        <ol className="mt-1 list-decimal space-y-1 pl-4 text-sm text-slate-800">{c.actions.map((x) => <li key={x}>{x}</li>)}</ol>
                      </div>
                    ) : null}
                  </div>
                </article>
              );
            })}
          </div>
        ) : <Waiting>Nothing moved 15% or more this month.</Waiting>}
      </Block>

      {/* 6 · top 15 locations */}
      <Block id="locations" n={6} title="Top 15 locations" right={<span className="text-xs text-slate-500">Last 28 days · FTR by billing state (BigQuery) · spend from Google Ads, app campaigns excluded</span>}
        sub={<>Ranked by first recharges. A bid move shows only when a state’s cost per FTR is 25% better or worse than the average of these states{locs.avgCpf ? <> (<b>{inr(locs.avgCpf)}</b>)</> : ''}.{!locs.appFree ? ' Until data script v16 runs, spend still includes app campaigns, so cost per FTR is too high.' : ''}</>}>
        {locs.rows.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] border-collapse text-sm tabular-nums">
              <thead><tr className="text-right text-[11px] uppercase tracking-wide text-slate-500">
                <th className="border-b border-slate-200 p-2 text-left">#</th><th className="border-b border-slate-200 p-2 text-left">State</th><th className="border-b border-slate-200 p-2">FTR</th><th className="border-b border-slate-200 p-2">vs prev 28d</th><th className="border-b border-slate-200 p-2">Avg first recharge</th><th className="border-b border-slate-200 p-2">Spend</th><th className="border-b border-slate-200 p-2">Cost / FTR</th><th className="border-b border-slate-200 p-2 text-left">Move</th>
              </tr></thead>
              <tbody>
                {locs.rows.map((r, i) => {
                  const ch = r.ftrBefore ? r.ftr / r.ftrBefore - 1 : null;
                  return (
                    <tr key={r.state}>
                      <td className="border-b border-slate-100 p-2 text-slate-500">{i + 1}</td>
                      <td className="border-b border-slate-100 p-2 font-semibold">{r.state}</td>
                      <td className="border-b border-slate-100 p-2 text-right font-bold">{num(r.ftr)}</td>
                      <td className={`border-b border-slate-100 p-2 text-right ${tone(ch)}`}>{pct(ch)}</td>
                      <td className="border-b border-slate-100 p-2 text-right">{r.avgFirst ? inr(r.avgFirst) : '—'}</td>
                      <td className="border-b border-slate-100 p-2 text-right text-slate-600">{r.spend ? inr(r.spend) : '—'}</td>
                      <td className={`border-b border-slate-100 p-2 text-right font-bold ${r.move === 'raise' ? 'text-emerald-700' : r.move === 'lower' ? 'text-red-700' : ''}`}>{r.costPerFtr ? inr(r.costPerFtr) : '—'}</td>
                      <td className="border-b border-slate-100 p-2"><div className="flex flex-wrap items-center gap-1.5"><span className={`rounded-full px-2 py-0.5 text-xs font-bold ${MOVE[r.move].cls}`}>{MOVE[r.move].label}</span>{r.move !== 'keep' ? <NotApplicable business="lm" kind="idea" itemKey={`geo ${r.state} ${r.move}`} label={`${MOVE[r.move].label} in ${r.state}`} small /> : null}</div></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="mt-2 text-xs text-slate-500">Sign-ups by state are left out on purpose: BigQuery has a state for only about a third of sign-ups, but for nearly all payers.</p>
          </div>
        ) : <Waiting>Arrives with data script v16.</Waiting>}
      </Block>

      {/* 7 · competitors: now its own section */}
      {competitors ? <Block n={7} title="Competitors this week" right={<span className="text-xs text-slate-500">Meta + Google + YouTube ad libraries</span>}>{competitors}</Block> : null}

      <HiddenList business="lm" items={hidden} />
    </div>
  );
}
