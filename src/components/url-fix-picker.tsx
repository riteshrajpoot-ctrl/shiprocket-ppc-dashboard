'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

export type UrlFixRow = {
  key: string; campaign: string; severity: 'bad' | 'warn' | 'info'; title: string; detail: string;
  fix: { campaign: string; kind: 'utm' | 'landing'; oldValue?: string; newValue: string; reason?: string; baseline?: any };
};

// Pick URL fixes (UTM parameters or landing page moves) and send them for approval. Nothing changes in Google Ads
// until someone types Yes in the "Approvals" sheet; the "STARK apply" script then updates the ads' final URLs.
export default function UrlFixPicker({ business, rows, proposed, initial }: { business: string; rows: UrlFixRow[]; proposed: Record<string, string>; initial?: number }) {
  const [showAll, setShowAll] = useState(false);
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const router = useRouter();
  const pkey = (r: UrlFixRow) => `${r.fix.campaign}|${r.fix.kind}|${r.fix.kind === 'landing' ? r.fix.oldValue : ''}|${r.fix.newValue}`.toLowerCase();
  const chosen = rows.filter((r) => picked[r.key]);

  async function send() {
    let by = '';
    try { by = window.localStorage.getItem('stark_name') || ''; } catch {}
    if (!by) by = (window.prompt('Your name (saved on this computer)') || '').trim();
    if (!by) return;
    try { window.localStorage.setItem('stark_name', by); } catch {}
    setBusy(true); setErr(''); setMsg('');
    try {
      const res = await fetch('/api/stark/urlfixes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ b: business, by, fixes: chosen.map((r) => r.fix) }) });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not send the fixes');
      setMsg(`${json.length} fix${json.length === 1 ? '' : 'es'} sent for approval${json.length < chosen.length ? ` (${chosen.length - json.length} already proposed)` : ''}. At its next hourly run the “STARK apply” script adds them to the “${(business === 'lm' || business === 'checkout') ? 'UTM & final URL changes' : 'Approvals'}” tab (IDs U…). Type Yes to apply each one.`);
      setPicked({}); setConfirming(false);
      router.refresh();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }

  if (!rows.length) return null;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2">
        <p className="text-sm text-slate-700"><b>{chosen.length}</b> of {rows.length} fixes picked</p>
        <button type="button" disabled={!chosen.length || busy} onClick={() => setConfirming(true)} className="min-h-[36px] rounded-md bg-emerald-600 px-4 text-sm font-semibold text-white disabled:opacity-40">Send {chosen.length || ''} for approval</button>
      </div>
      {msg && <p className="rounded-md border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900">{msg}</p>}
      {confirming && (
        <div className="flex flex-col gap-3 rounded-lg border-2 border-emerald-500 bg-white p-4">
          <p className="font-semibold">Send these {chosen.length} URL fixes for approval?</p>
          <ul className="max-h-60 overflow-auto rounded-md border border-slate-200 text-xs">
            {chosen.map((r) => <li key={r.key} className="border-b border-slate-100 p-2"><b>{r.fix.campaign}</b>: {r.fix.kind === 'landing' ? `${r.fix.oldValue} → ${r.fix.newValue}` : `set ${r.fix.newValue}`}</li>)}
          </ul>
          <p className="text-xs text-slate-600">Nothing changes yet. On Yes, the script edits the final URLs of the campaign’s enabled ads and keywords (or its URL suffix). Edited ads go through Google’s review again for a short while; their history is kept. A landing page move changes where people land, so treat it as a test and check sign-ups after a week.</p>
          {err && <p className="text-sm text-red-700">{err}</p>}
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={send} className="min-h-[38px] rounded-md bg-emerald-600 px-4 text-sm font-semibold text-white disabled:opacity-50">{busy ? 'Sending…' : 'Yes, send for approval'}</button>
            <button type="button" onClick={() => setConfirming(false)} className="min-h-[38px] rounded-md border border-slate-300 bg-white px-4 text-sm font-semibold">Cancel</button>
          </div>
        </div>
      )}
      <ul className="flex flex-col divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
        {(showAll || !initial ? rows : rows.slice(0, initial)).map((r) => {
          const st = proposed[pkey(r)];
          const id = 'fix-' + r.key.replace(/[^a-z0-9]/gi, '-');
          return (
            <li key={r.key} className={`flex gap-3 p-3 ${picked[r.key] ? 'bg-emerald-50' : ''}`}>
              <div className="pt-0.5">{st ? null : <input id={id} type="checkbox" className="h-4 w-4" checked={!!picked[r.key]} onChange={() => setPicked((p) => { const n = { ...p }; if (n[r.key]) delete n[r.key]; else n[r.key] = true; return n; })} />}</div>
              <div className="min-w-0 flex-1">
                <label htmlFor={id} className="block text-sm font-semibold">
                  <span className={`mr-2 inline-block rounded px-1.5 py-0.5 text-[11px] font-bold ${r.fix.kind === 'landing' ? 'bg-sky-100 text-sky-800' : 'bg-violet-100 text-violet-800'}`}>{r.fix.kind === 'landing' ? 'Landing page' : 'UTM'}</span>
                  {r.title.indexOf(r.campaign) === 0 ? r.title : `${r.campaign} · ${r.title}`}
                  {st ? <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-normal text-slate-700">{st}</span> : null}
                </label>
                <p className="mt-0.5 text-xs text-slate-600">{r.detail}</p>
              </div>
            </li>
          );
        })}
      </ul>
      {initial && rows.length > initial ? (
        <button type="button" onClick={() => setShowAll((v) => !v)} className="self-start text-sm font-semibold text-indigo-800 underline">
          {showAll ? 'Show the top ' + initial + ' only' : `Show all ${rows.length} fixes`}
        </button>
      ) : null}
    </div>
  );
}
