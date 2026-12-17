'use client';

// Interactive charts and table search for the LM Google page (Recharts).
import { useEffect, useMemo, useRef, useState } from 'react';
import { ResponsiveContainer, ComposedChart, Bar, Line, XAxis, YAxis, Tooltip, CartesianGrid, PieChart, Pie, Cell, BarChart, ScatterChart, Scatter, ZAxis, LabelList, ReferenceLine } from 'recharts';
import type { DayPoint } from '../lib/google/lm-charts';

const inr = (v: number) => '₹' + Math.round(v).toLocaleString('en-IN');
const num = (v: number) => Math.round(v).toLocaleString('en-IN');
const short = (v: number) => (v >= 1e7 ? (v / 1e7).toFixed(1) + 'Cr' : v >= 1e5 ? (v / 1e5).toFixed(1) + 'L' : v >= 1e3 ? (v / 1e3).toFixed(0) + 'k' : String(Math.round(v)));
const dd = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
export const GROUP_COLOR: Record<string, string> = { Brand: '#4f46e5', 'Non-brand': '#f97316', Competitor: '#dc2626', PMax: '#0ea5e9', Display: '#10b981', Other: '#94a3b8', App: '#cbd5e1' };
const chip = (on: boolean) => `min-h-[32px] rounded-full border px-3 text-xs font-semibold ${on ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'}`;
const pctCh = (now: number, before: number) => (before > 0 ? now / before - 1 : null);

// ---------- daily trend: spend bars, sign-up and FTR lines, range + group filters, KPI deltas ----------
export function TrendPanel({ days, groups, ftrUntil }: { days: DayPoint[]; groups: string[]; ftrUntil: string | null }) {
  const [range, setRange] = useState(14);
  const [group, setGroup] = useState('All');
  const [show, setShow] = useState({ spend: true, ads: true, bq: true, ftr: true });
  const pts = useMemo(() => days.map((p) => {
    const keys = group === 'All' ? Object.keys(p.g) : [group];
    const z = { spend: 0, ads: 0, bq: 0, ftr: 0 };
    keys.forEach((k) => { const x = p.g[k]; if (!x) return; z.spend += x.spend; z.ads += x.ads; z.bq += x.bq; z.ftr += x.ftr; });
    const ftrOk = !ftrUntil || p.day <= ftrUntil;
    return { day: p.day, label: dd(p.day), spend: Math.round(z.spend), ads: Math.round(z.ads), bq: ftrOk ? z.bq : null, ftr: ftrOk ? z.ftr : null };
  }), [days, group, ftrUntil]);
  const cur = pts.slice(-range), prev = pts.slice(-2 * range, -range);
  const sum = (a: typeof pts, k: 'spend' | 'ads' | 'bq' | 'ftr') => a.reduce((z, p) => z + (p[k] || 0), 0);
  const kp = [
    { k: 'Spend', now: sum(cur, 'spend'), was: sum(prev, 'spend'), f: inr, good: 0 },
    { k: 'Sign-ups (Google Ads)', now: sum(cur, 'ads'), was: sum(prev, 'ads'), f: num, good: 1 },
    { k: 'First recharges (FTR)', now: sum(cur, 'ftr'), was: sum(prev, 'ftr'), f: num, good: 1 },
    { k: 'Cost per FTR', now: sum(cur, 'ftr') ? sum(cur, 'spend') / sum(cur, 'ftr') : 0, was: sum(prev, 'ftr') ? sum(prev, 'spend') / sum(prev, 'ftr') : 0, f: inr, good: -1 },
  ];
  const toggle = (k: keyof typeof show) => setShow((x) => ({ ...x, [k]: !x[k] }));
  const LEG: { k: keyof typeof show; label: string; color: string }[] = [
    { k: 'spend', label: 'Spend', color: '#c7d2fe' }, { k: 'ads', label: 'Sign-ups (Google Ads)', color: '#4f46e5' }, { k: 'bq', label: 'Sign-ups (BigQuery)', color: '#0ea5e9' }, { k: 'ftr', label: 'FTR', color: '#f97316' },
  ];
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Campaign group">
          {['All', ...groups].map((g) => <button key={g} type="button" onClick={() => setGroup(g)} className={chip(group === g)} aria-pressed={group === g}>{g}</button>)}
        </div>
        <div className="flex gap-1.5" role="group" aria-label="Date range">
          {[7, 14, 28].map((r) => <button key={r} type="button" onClick={() => setRange(r)} className={chip(range === r)} aria-pressed={range === r}>{r} days</button>)}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {kp.map((x) => {
          const ch = prev.length >= range ? pctCh(x.now, x.was) : null;
          const better = ch === null ? null : x.good === 0 ? null : (ch > 0) === (x.good > 0);
          return (
            <div key={x.k} className="rounded-xl border border-slate-200 bg-white p-3">
              <p className="text-xs text-slate-500">{x.k}</p>
              <p className="mt-0.5 text-xl font-bold tabular-nums text-slate-900">{x.now ? x.f(x.now) : '—'}</p>
              <p className={`text-xs font-semibold tabular-nums ${better === null ? 'text-slate-500' : better ? 'text-emerald-700' : 'text-red-700'}`}>{ch === null ? 'no earlier period' : `${ch >= 0 ? '▲' : '▼'} ${Math.abs(Math.round(ch * 100))}% vs previous ${range} days`}</p>
            </div>
          );
        })}
      </div>
      <div className="flex flex-wrap gap-3 text-xs">
        {LEG.map((l) => (
          <button key={l.k} type="button" onClick={() => toggle(l.k)} aria-pressed={show[l.k]} className={`flex items-center gap-1.5 ${show[l.k] ? 'text-slate-800' : 'text-slate-400 line-through'}`}>
            <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: l.color }} />{l.label}
          </button>
        ))}
      </div>
      <div className="h-72 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={cur} margin={{ top: 5, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid stroke="#f1f5f9" vertical={false} />
            <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={false} interval="preserveStartEnd" />
            <YAxis yAxisId="money" tick={{ fontSize: 11, fill: '#64748b' }} tickFormatter={(v) => '₹' + short(v)} tickLine={false} axisLine={false} width={52} hide={!show.spend} />
            <YAxis yAxisId="count" orientation="right" tick={{ fontSize: 11, fill: '#64748b' }} tickFormatter={short} tickLine={false} axisLine={false} width={40} />
            <YAxis yAxisId="ftr" orientation="right" hide />
            <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8 }} formatter={(v: any, name: any) => [name === 'Spend' ? inr(Number(v)) : num(Number(v)), name]} />
            {show.spend && <Bar yAxisId="money" dataKey="spend" name="Spend" fill="#c7d2fe" radius={[3, 3, 0, 0]} />}
            {show.ads && <Line yAxisId="count" dataKey="ads" name="Sign-ups (Google Ads)" stroke="#4f46e5" strokeWidth={2} dot={false} />}
            {show.bq && <Line yAxisId="count" dataKey="bq" name="Sign-ups (BigQuery)" stroke="#0ea5e9" strokeWidth={2} strokeDasharray="4 3" dot={false} connectNulls={false} />}
            {show.ftr && <Line yAxisId="ftr" dataKey="ftr" name="FTR" stroke="#f97316" strokeWidth={2.5} dot={false} connectNulls={false} />}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <p className="text-[11px] text-slate-500">App campaigns excluded (their first recharges can’t be matched). FTR uses its own scale on the right so its trend stays visible.{ftrUntil ? ` BigQuery data up to ${dd(ftrUntil)}.` : ''}</p>
    </div>
  );
}

// ---------- money split donut ----------
export function MoneyDonut({ rows }: { rows: { name: string; spend: number; ftr: number; costPerFtr: number | null; signups: number }[] }) {
  const [act, setAct] = useState<number | null>(null);
  const total = rows.reduce((z, r) => z + r.spend, 0);
  const sel = act !== null ? rows[act] : null;
  return (
    <div className="flex flex-col items-center gap-4">
      <div className="relative h-[200px] w-[200px]">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={rows} dataKey="spend" nameKey="name" innerRadius={62} outerRadius={92} paddingAngle={1.5} onMouseEnter={(_: any, i: number) => setAct(i)} onMouseLeave={() => setAct(null)} stroke="none">
              {rows.map((r, i) => <Cell key={r.name} fill={GROUP_COLOR[r.name] || '#94a3b8'} opacity={act === null || act === i ? 1 : 0.35} />)}
            </Pie>
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="text-[11px] text-slate-500">{sel ? sel.name : 'Spend'}</span>
          <span className="text-lg font-bold tabular-nums">{inr(sel ? sel.spend : total)}</span>
          {sel ? <span className="text-[11px] text-slate-600">{Math.round((sel.spend / (total || 1)) * 100)}% of spend</span> : null}
        </div>
      </div>
      <table className="w-full text-sm tabular-nums">
        <thead><tr className="text-left text-[11px] uppercase tracking-wide text-slate-500"><th scope="col" className="pb-1">Group</th><th className="pb-1 text-right">Spend</th><th className="pb-1 text-right">FTR</th><th className="pb-1 text-right">Cost / FTR</th></tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.name} onMouseEnter={() => setAct(i)} onMouseLeave={() => setAct(null)} className={act === i ? 'bg-slate-50' : ''}>
              <td className="py-1"><span className="mr-1.5 inline-block h-2.5 w-2.5 rounded-sm align-middle" style={{ background: GROUP_COLOR[r.name] || '#94a3b8' }} />{r.name} <span className="text-xs text-slate-500">{Math.round((r.spend / (total || 1)) * 100)}%</span></td>
              <td className="py-1 text-right">{inr(r.spend)}</td>
              <td className="py-1 text-right">{r.ftr ? num(r.ftr) : '—'}</td>
              <td className="py-1 text-right font-semibold">{r.costPerFtr ? inr(r.costPerFtr) : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ---------- FTR by channel (horizontal bars) ----------
export function ChannelBars({ rows }: { rows: { channel: string; signups: number; ftr: number }[] }) {
  const [m, setM] = useState<'ftr' | 'rate' | 'signups'>('ftr');
  const data = rows.map((r) => ({ name: r.channel, ftr: r.ftr, signups: r.signups, rate: r.signups ? +(r.ftr / r.signups * 100).toFixed(1) : 0 })).sort((p, q) => q[m] - p[m]).slice(0, 10);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex gap-1.5" role="group" aria-label="Measure">
        {([['ftr', 'FTR'], ['rate', 'Sign-up → FTR %'], ['signups', 'Sign-ups']] as const).map(([k, l]) => <button key={k} type="button" onClick={() => setM(k)} className={chip(m === k)} aria-pressed={m === k}>{l}</button>)}
      </div>
      <div style={{ height: Math.max(160, data.length * 30) }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} layout="vertical" margin={{ top: 0, right: 40, left: 0, bottom: 0 }}>
            <XAxis type="number" hide />
            <YAxis type="category" dataKey="name" width={170} tick={{ fontSize: 11, fill: '#334155' }} tickLine={false} axisLine={false} />
            <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8 }} formatter={(v: any) => [m === 'rate' ? `${v}%` : num(Number(v)), m === 'ftr' ? 'FTR' : m === 'rate' ? 'Sign-up → FTR %' : 'Sign-ups']} />
            <Bar dataKey={m} radius={[0, 4, 4, 0]} label={{ position: 'right', fontSize: 11, fill: '#334155', formatter: (v: any) => (m === 'rate' ? `${v}%` : short(Number(v))) }}>
              {data.map((d) => <Cell key={d.name} fill={/this account/.test(d.name) ? '#f97316' : '#a5b4fc'} />)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

// ---------- sparkline (12 weeks) ----------
export function Spark({ v, color = '#4f46e5', label }: { v: number[]; color?: string; label?: string }) {
  if (!v.length || v.every((x) => !x)) return <span className="text-xs text-slate-400">—</span>;
  const w = 84, h = 24, mx = Math.max(...v), mn = Math.min(...v);
  const pts = v.map((x, i) => `${((i * w) / Math.max(1, v.length - 1)).toFixed(1)},${(h - 2 - ((x - mn) / (mx - mn || 1)) * (h - 4)).toFixed(1)}`).join(' ');
  const ch = v.length >= 8 ? pctCh(v.slice(-4).reduce((z, x) => z + x, 0), v.slice(-8, -4).reduce((z, x) => z + x, 0)) : null;
  return (
    <span className="inline-flex items-center gap-1.5" title={label}>
      <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true"><polyline points={pts} fill="none" stroke={color} strokeWidth="1.8" /></svg>
      {ch !== null ? <span className={`text-[11px] font-semibold tabular-nums ${ch >= 0.05 ? 'text-emerald-700' : ch <= -0.05 ? 'text-red-700' : 'text-slate-500'}`}>{ch >= 0 ? '▲' : '▼'}{Math.abs(Math.round(ch * 100))}%</span> : null}
    </span>
  );
}

// ---------- search + quick filters for any server-rendered table ----------
// Rows inside #target with [data-row] are matched on their text; chips match their data-tag.
export function FilterBox({ target, placeholder = 'Search…', chips = [] }: { target: string; placeholder?: string; chips?: string[] }) {
  const [q, setQ] = useState('');
  const [tag, setTag] = useState('');
  const [count, setCount] = useState<{ shown: number; total: number }>({ shown: 0, total: 0 });
  const ref = useRef(q);
  ref.current = q;
  useEffect(() => {
    const root = document.getElementById(target); if (!root) return;
    const rows = Array.from(root.querySelectorAll<HTMLElement>('[data-row]'));
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    let shown = 0;
    rows.forEach((r) => {
      const text = (r.textContent || '').toLowerCase();
      const ok = words.every((w) => text.includes(w)) && (!tag || (r.dataset.tag || '').split('|').includes(tag));
      r.style.display = ok ? '' : 'none'; if (ok) shown++;
    });
    setCount({ shown, total: rows.length });
  }, [q, tag, target]);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="relative min-w-[220px] flex-1">
        <span aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400">⌕</span>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} aria-label={placeholder}
          className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-white pl-8 pr-3 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200" />
      </div>
      {chips.length ? (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Quick filters">
          {['', ...chips].map((c) => <button key={c || 'all'} type="button" onClick={() => setTag(c)} className={chip(tag === c)} aria-pressed={tag === c}>{c || 'All'}</button>)}
        </div>
      ) : null}
      <span className="text-xs tabular-nums text-slate-500" aria-live="polite">{count.total ? `${num(count.shown)} of ${num(count.total)}` : ''}</span>
    </div>
  );
}

// ---------- auction insights: who you meet and who ranks above you, with "You" alongside ----------
export type AuctionRow = { domain: string; is: number | null; overlap: number | null; above: number | null; top: number | null; outrank: number | null };
const P = (v: number | null) => (v === null ? '—' : Math.round(v * 100) + '%');
const COLORS = ['#dc2626', '#f97316', '#4f46e5', '#0ea5e9', '#10b981', '#64748b', '#a855f7', '#eab308'];
export function AuctionBubbles({ scopes }: { scopes: { scope: string; you: AuctionRow | null; rivals: AuctionRow[]; week: string }[] }) {
  const [i, setI] = useState(Math.max(0, scopes.findIndex((x) => /non/i.test(x.scope))));
  const cur = scopes[i] || scopes[0];
  if (!cur) return null;
  const data = cur.rivals.filter((r) => r.overlap !== null && r.above !== null).slice(0, 8).map((r, k) => ({ x: Math.round((r.overlap || 0) * 100), y: Math.round((r.above || 0) * 100), z: Math.round((r.top || 0.3) * 100), name: r.domain, color: COLORS[k % COLORS.length] }));
  const lead = cur.rivals.filter((r) => r.is !== null && cur.you && cur.you.is !== null && (r.is as number) > (cur.you.is as number));
  const top = cur.rivals.slice().sort((p, q) => (q.above || 0) - (p.above || 0))[0];
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1.5" role="group" aria-label="Campaign group">
          {scopes.map((x, k) => <button key={x.scope} type="button" onClick={() => setI(k)} aria-pressed={k === i} className={chip(k === i)}>{x.scope}</button>)}
        </div>
        <span className="text-xs text-slate-500">Week ending {cur.week ? dd(cur.week) : '—'} · pasted from Google Ads auction insights</span>
      </div>
      {cur.you ? (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-1 rounded-xl bg-slate-900 px-4 py-3 text-white">
          <span className="text-sm font-extrabold">You · shiprocket.in</span>
          <span className="text-sm tabular-nums">Impression share <b className="text-base">{P(cur.you.is)}</b></span>
          <span className="text-sm tabular-nums">Top of page <b className="text-base">{P(cur.you.top)}</b></span>
          <span className="text-xs text-slate-300">{lead.length ? `${lead.map((r) => r.domain).join(', ')} show${lead.length === 1 ? 's' : ''} more often than you.` : 'No rival shows more often than you.'}</span>
        </div>
      ) : null}
      <div className="grid grid-cols-1 items-center gap-4 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <div className="h-72">
          <ResponsiveContainer width="100%" height="100%">
            <ScatterChart margin={{ top: 16, right: 16, bottom: 24, left: 0 }}>
              <CartesianGrid stroke="#f1f5f9" />
              <XAxis type="number" dataKey="x" name="Overlap" unit="%" domain={[0, 100]} tick={{ fontSize: 11, fill: '#64748b' }} label={{ value: 'How often they show when you show →', position: 'insideBottom', offset: -12, fontSize: 11, fill: '#64748b' }} />
              <YAxis type="number" dataKey="y" name="Above you" unit="%" domain={[0, 100]} tick={{ fontSize: 11, fill: '#64748b' }} width={40} label={{ value: 'Ranked above you →', angle: -90, position: 'insideLeft', fontSize: 11, fill: '#64748b' }} />
              <ZAxis type="number" dataKey="z" range={[120, 520]} />
              <ReferenceLine x={50} stroke="#e2e8f0" /><ReferenceLine y={50} stroke="#e2e8f0" />
              <Tooltip cursor={{ strokeDasharray: '3 3' }} contentStyle={{ fontSize: 12, borderRadius: 8 }} formatter={(v: any, name: any) => [`${v}%`, name === 'z' ? 'Top of page' : name]} labelFormatter={() => ''} />
              <Scatter data={data}>
                {data.map((d) => <Cell key={d.name} fill={d.color} fillOpacity={0.8} />)}
                <LabelList dataKey="name" position="top" style={{ fontSize: 11, fontWeight: 600, fill: '#1e293b' }} />
              </Scatter>
            </ScatterChart>
          </ResponsiveContainer>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-xs tabular-nums">
            <thead><tr className="border-b border-slate-200 text-left uppercase tracking-wide text-slate-500"><th scope="col" className="p-1.5">Domain</th><th scope="col" className="p-1.5 text-right">Impr. share</th><th scope="col" className="p-1.5 text-right">Overlap</th><th scope="col" className="p-1.5 text-right">Above you</th><th scope="col" className="p-1.5 text-right">Top of page</th></tr></thead>
            <tbody>
              {cur.you ? <tr className="border-b border-indigo-100 bg-indigo-50 font-bold"><th scope="row" className="p-1.5 text-left">You</th><td className="p-1.5 text-right">{P(cur.you.is)}</td><td className="p-1.5 text-right text-slate-400">—</td><td className="p-1.5 text-right text-slate-400">—</td><td className="p-1.5 text-right">{P(cur.you.top)}</td></tr> : null}
              {cur.rivals.slice(0, 10).map((r) => (
                <tr key={r.domain} className="border-b border-slate-100">
                  <th scope="row" className="p-1.5 text-left font-semibold">{r.domain}</th>
                  <td className={`p-1.5 text-right ${cur.you && r.is !== null && cur.you.is !== null && r.is > cur.you.is ? 'font-bold text-red-700' : ''}`}>{P(r.is)}</td>
                  <td className="p-1.5 text-right">{P(r.overlap)}</td>
                  <td className={`p-1.5 text-right ${(r.above || 0) >= 0.4 ? 'font-bold text-red-700' : ''}`}>{P(r.above)}</td>
                  <td className="p-1.5 text-right">{P(r.top)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {top ? <p className="text-xs text-slate-600"><b>Insight:</b> {top.domain} meets you in {P(top.overlap)} of your {cur.scope.toLowerCase()} auctions and ranks above you in {P(top.above)} of them{(top.above || 0) >= 0.4 ? ': compete on Quality Score and offers, not only bids.' : '.'}</p> : null}
    </div>
  );
}
