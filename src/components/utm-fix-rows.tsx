'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

type Fix = { campaign: string; kind: 'utm'; oldValue: string; newValue: string; reason: string };
type Row = { label: string; value: string; note?: string; fix?: Fix };

// Rows of a Tracking health check, each with "Fix it": sends the campaign's current UTMs and the corrected ones to the
// Approvals sheet (U… rows). Nothing changes in Google Ads until someone types Yes there.
export default function UtmFixRows({ business, rows, proposed }: { business: string; rows: Row[]; proposed: Record<string, string> }) {
  const [sent, setSent] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const router = useRouter();
  const statusOf = (c: string) => sent[c] || proposed[c] || '';
  const fixable = rows.filter((r) => r.fix && !statusOf(r.fix.campaign));

  async function send(list: Fix[], key: string) {
    if (!list.length) return;
    let by = '';
    try { by = window.localStorage.getItem('stark_name') || ''; } catch {}
    if (!by) by = (window.prompt('Your name (saved on this computer)') || '').trim();
    if (!by) return;
    try { window.localStorage.setItem('stark_name', by); } catch {}
    setBusy(key); setErr('');
    try {
      const res = await fetch('/api/stark/urlfixes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ b: business, by, fixes: list }) });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not send');
      setSent((m) => { const n = { ...m }; list.forEach((f) => { n[f.campaign] = 'sent for approval'; }); return n; });
      router.refresh();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(''); }
  }

  return (
    <div className="mt-2 flex flex-col gap-2">
      {fixable.length > 1 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-emerald-200 bg-emerald-50 p-2">
          <p className="text-sm text-emerald-900">Send all {fixable.length} fixes to the approval sheet ({(business === 'lm' || business === 'checkout') ? 'tab “UTM & final URL changes”' : 'tab “Approvals”'}). Each row there shows the current UTMs and the new ones; nothing changes until someone types Yes.</p>
          <button type="button" disabled={busy === 'all'} onClick={() => send(fixable.map((r) => r.fix as Fix), 'all')} className="min-h-[36px] rounded-md bg-emerald-600 px-3 text-sm font-semibold text-white disabled:opacity-50">{busy === 'all' ? 'Sending…' : `Fix all ${fixable.length}`}</button>
        </div>
      ) : null}
      {err ? <p className="text-sm text-red-700">{err}</p> : null}
      <ul className="divide-y divide-slate-100 text-sm">
        {rows.map((r) => {
          const st = r.fix ? statusOf(r.fix.campaign) : '';
          return (
            <li key={r.label} className="py-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="min-w-0 break-all font-medium text-slate-800">{r.label}</span>
                <span className="flex flex-wrap items-center gap-2">
                  <span className="text-slate-600">{r.value}</span>
                  {r.fix ? (st
                    ? <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-700">{st}</span>
                    : <>
                        <button type="button" onClick={() => setOpen((o) => ({ ...o, [r.label]: !o[r.label] }))} className="text-xs text-indigo-800 underline">{open[r.label] ? 'Hide' : 'See change'}</button>
                        <button type="button" disabled={busy === r.label} onClick={() => send([r.fix as Fix], r.label)} className="min-h-[32px] rounded-md bg-emerald-600 px-3 text-xs font-semibold text-white disabled:opacity-50">{busy === r.label ? 'Sending…' : 'Fix it'}</button>
                      </>)
                    : null}
                </span>
              </div>
              {r.note ? <p className="mt-0.5 text-xs text-slate-500">{r.note}</p> : null}
              {r.fix && open[r.label] ? (
                <div className="mt-1 grid gap-1 rounded-md bg-slate-50 p-2 text-xs">
                  <p className="break-all"><b>Now:</b> <code>{r.fix.oldValue}</code></p>
                  <p className="break-all"><b>New:</b> <code className="text-emerald-800">{r.fix.newValue}</code></p>
                  <p className="text-slate-500">Applied on Yes to every enabled ad and keyword URL of the campaign (or its URL suffix where the UTM lives there). Other parameters stay as they are.</p>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
