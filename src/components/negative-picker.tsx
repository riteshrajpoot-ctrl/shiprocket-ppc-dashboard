'use client';

import { useId, useState } from 'react';
import { useRouter } from 'next/navigation';

// cost and signups are over `days`; recentCost is the last 30 days (is it still spending?).
export type NegRow = { campaign: string; adGroup?: string; text: string; matchType: 'EXACT' | 'PHRASE'; cost: number; signups: number; clicks?: number; recentCost?: number; reason: string; detail?: string; tag?: string };

const inr = (v: number) => '₹' + Math.round(v).toLocaleString('en-IN');
const fmt = (r: NegRow) => (r.matchType === 'EXACT' ? `[${r.text}]` : `"${r.text}"`);
const rowKey = (r: NegRow) => `${r.campaign}|${r.adGroup || ''}|${r.text}|${r.matchType}`;

// Pick search terms to block, then send them for approval. Nothing changes in Google Ads until someone types Yes
// in the "Approvals" sheet; the "STARK apply" script then adds them as negatives in that campaign.
// The same negative in the same campaign can come from several ad groups (e.g. [my shiprocket] matched two keywords).
// It is one negative, so the rows are merged: one tick box, costs and clicks added up.
function merge(list: NegRow[]): NegRow[] {
  const by: Record<string, NegRow> = {};
  const out: NegRow[] = [];
  list.forEach((r) => {
    const k = rowKey(r).toLowerCase();
    const x = by[k];
    if (!x) { by[k] = { ...r }; out.push(by[k]); return; }
    x.cost += r.cost; x.signups += r.signups;
    if (r.clicks !== undefined) x.clicks = (x.clicks || 0) + r.clicks;
    if (r.recentCost !== undefined) x.recentCost = (x.recentCost || 0) + r.recentCost;
    if (r.detail && x.detail !== r.detail) x.detail = x.detail ? `${x.detail}; ${r.detail}` : r.detail;
  });
  return out.sort((a, b) => b.cost - a.cost);
}

export default function NegativePicker({ business, rows: rawRows, proposed, cap = 25, days = 90, search = false, initialQuery = '' }: {
  business: string; rows: NegRow[]; proposed: Record<string, string>; cap?: number; days?: number; search?: boolean; initialQuery?: string;
}) {
  const allRows = merge(rawRows);
  // Optional search box + intent chips (rows' tag) above the list.
  const [q, setQ] = useState(initialQuery);
  const [tag, setTag] = useState('');
  const tags = Array.from(new Set(allRows.map((r) => r.tag).filter(Boolean))) as string[];
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const rows = allRows.filter((r) => (!tag || r.tag === tag) && words.every((w) => `${r.text} ${r.campaign} ${r.adGroup || ''} ${r.reason} ${r.detail || ''}`.toLowerCase().includes(w)));
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [showAll, setShowAll] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const router = useRouter();
  const uid = useId().replace(/:/g, '');

  const open = rows.filter((r) => !proposed[rowKey(r).toLowerCase()]);
  const shown = showAll ? rows : rows.slice(0, cap);
  const chosen = allRows.filter((r) => picked[rowKey(r)]);   // picks stay picked when you change the search
  const hiddenPicked = chosen.length - rows.filter((r) => picked[rowKey(r)]).length;
  const chosenCost = chosen.reduce((z, r) => z + r.cost, 0);

  const toggle = (k: string) => setPicked((p) => { const n = { ...p }; if (n[k]) delete n[k]; else n[k] = true; return n; });
  const toggleAll = () => {
    const allOn = open.every((r) => picked[rowKey(r)]);
    setPicked((p) => { const n = { ...p }; open.forEach((r) => { if (allOn) delete n[rowKey(r)]; else n[rowKey(r)] = true; }); return n; });
  };

  async function send() {
    let by = '';
    try { by = window.localStorage.getItem('stark_name') || ''; } catch {}
    if (!by) by = (window.prompt('Your name (saved on this computer)') || '').trim();
    if (!by) return;
    try { window.localStorage.setItem('stark_name', by); } catch {}
    setBusy(true); setErr(''); setMsg('');
    try {
      const res = await fetch('/api/stark/negatives', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ b: business, by, negatives: chosen.map((r) => ({ campaign: r.campaign, adGroup: r.adGroup || '', text: r.text, matchType: r.matchType, reason: r.reason, cost: r.cost, costDays: days })) }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not send the negatives');
      setMsg(`${json.length} negative${json.length === 1 ? '' : 's'} sent for approval${json.length < chosen.length ? ` (${chosen.length - json.length} were already proposed)` : ''}. At its next hourly run the “STARK apply” script adds them to the “${(business === 'lm' || business === 'checkout') ? 'Negatives' : 'Approvals'}” tab of the ${business === 'checkout' ? 'Checkout' : business === 'lm' ? 'LM' : 'Quick'} approvals sheet. Type Yes to add each one.`);
      setPicked({}); setConfirming(false);
      router.refresh();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!allRows.length) return null;
  const chip = (on: boolean) => `min-h-[32px] rounded-full border px-3 text-xs font-semibold ${on ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'}`;
  return (
    <div className="flex flex-col gap-3">
      {search ? (
        <div className="flex flex-wrap items-center gap-2">
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search terms, campaigns…" aria-label="Search terms, campaigns"
            className="min-h-[38px] min-w-[220px] flex-1 rounded-lg border border-slate-300 bg-white px-3 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200" />
          {tags.length ? (
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter by intent">
              {['', ...tags].map((t) => <button key={t || 'all'} type="button" onClick={() => setTag(t)} aria-pressed={tag === t} className={chip(tag === t)}>{t || 'All'}</button>)}
            </div>
          ) : null}
          <span className="text-xs tabular-nums text-slate-500" aria-live="polite">{rows.length} of {allRows.length}</span>
        </div>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2">
        <p className="text-sm text-slate-700"><b>{chosen.length}</b> picked{chosen.length ? ` · ${inr(chosenCost)} in ${days} days (about ${inr((chosenCost * 7) / days)} a week)` : ''}{hiddenPicked > 0 ? ` · ${hiddenPicked} not shown by this search` : ''}{chosen.length ? <button type="button" onClick={() => setPicked({})} className="ml-2 text-xs font-semibold text-indigo-700 underline">Clear picks</button> : null}</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={toggleAll} disabled={!open.length} className="min-h-[36px] rounded-md border border-slate-300 bg-white px-3 text-sm font-semibold disabled:opacity-40">
            {open.length && open.every((r) => picked[rowKey(r)]) ? 'Clear' : `Select all ${open.length}`}
          </button>
          <button type="button" disabled={!chosen.length || busy} onClick={() => setConfirming(true)}
            className="min-h-[36px] rounded-md bg-emerald-600 px-4 text-sm font-semibold text-white disabled:opacity-40">Send {chosen.length || ''} for approval</button>
        </div>
      </div>
      {msg && <p className="rounded-md border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900">{msg}</p>}
      {confirming && (
        <div className="flex flex-col gap-3 rounded-lg border-2 border-emerald-500 bg-white p-4">
          <p className="font-semibold">Send these {chosen.length} negatives for approval?</p>
          <ul className="max-h-60 overflow-auto rounded-md border border-slate-200 text-xs">
            {chosen.map((r) => <li key={rowKey(r)} className="border-b border-slate-100 p-2"><b>{fmt(r)}</b> → {r.campaign}{r.adGroup ? ` › ${r.adGroup}` : ' (whole campaign)'}</li>)}
          </ul>
          <p className="text-xs text-slate-600">
            Nothing changes in Google Ads yet. Each one waits in the sheet tab “{(business === 'lm' || business === 'checkout') ? 'Negatives' : 'Approvals'}” until someone types Yes. Exact [..] blocks only that search; phrase “..” blocks every search containing those words, so check phrase negatives carefully.
          </p>
          {err && <p className="text-sm text-red-700">{err}</p>}
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={send} className="min-h-[38px] rounded-md bg-emerald-600 px-4 text-sm font-semibold text-white disabled:opacity-50">{busy ? 'Sending…' : 'Yes, send for approval'}</button>
            <button type="button" onClick={() => setConfirming(false)} className="min-h-[38px] rounded-md border border-slate-300 bg-white px-4 text-sm font-semibold">Cancel</button>
          </div>
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
              <th scope="col" className="w-8 px-2 py-2"><span className="sr-only">Pick</span></th>
              <th scope="col" className="px-2 py-2 font-semibold">Negative</th>
              <th scope="col" className="px-2 py-2 font-semibold">Campaign</th>
              <th scope="col" className="px-2 py-2 text-right font-semibold">Cost ({days}d)</th>
              <th scope="col" className="px-2 py-2 text-right font-semibold">Clicks ({days}d)</th>
              <th scope="col" className="px-2 py-2 text-right font-semibold">Sign-ups ({days}d)</th>
              <th scope="col" className="px-2 py-2 text-right font-semibold">Cost (last 30d)</th>
              <th scope="col" className="px-2 py-2 font-semibold">Why</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {shown.map((r, i) => {
              const k = rowKey(r);
              const status = proposed[k.toLowerCase()];
              const id = `neg-${uid}-${i}`;   // unique per row, whatever characters the search has
              return (
                <tr key={k} onClick={(e) => { if (status || (e.target as HTMLElement).closest('input,label,a,button')) return; toggle(k); }}
                  className={`border-b border-slate-100 ${status ? '' : 'cursor-pointer hover:bg-slate-50'} ${picked[k] ? 'bg-emerald-50 hover:bg-emerald-50' : ''}`}>
                  <td className="px-2 py-2 align-top">
                    {status ? null : <input id={id} type="checkbox" className="h-5 w-5 cursor-pointer accent-emerald-600" checked={!!picked[k]} onChange={() => toggle(k)} />}
                  </td>
                  <td className="px-2 py-2 align-top">
                    <label htmlFor={id} className="font-medium">{fmt(r)}</label>
                    {status ? <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-700">{status}</span> : null}
                    {r.detail ? <span className="block text-xs text-slate-500">{r.detail}</span> : null}
                  </td>
                  <td className="px-2 py-2 align-top text-xs text-slate-600">{r.campaign}{r.adGroup ? <><br />{r.adGroup}</> : null}</td>
                  <td className="px-2 py-2 text-right align-top">{inr(r.cost)}</td>
                  <td className="px-2 py-2 text-right align-top">{r.clicks === undefined ? '—' : Math.round(r.clicks).toLocaleString('en-IN')}</td>
                  <td className="px-2 py-2 text-right align-top">{Math.round(r.signups)}</td>
                  <td className="px-2 py-2 text-right align-top">{r.recentCost === undefined ? '—' : inr(r.recentCost)}</td>
                  <td className="px-2 py-2 align-top text-xs text-slate-600">{r.reason}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {rows.length > cap && (
        <button type="button" onClick={() => setShowAll(!showAll)} className="self-start text-sm font-medium text-indigo-700 underline">
          {showAll ? 'Show fewer' : `Show all ${rows.length}`}
        </button>
      )}
    </div>
  );
}
