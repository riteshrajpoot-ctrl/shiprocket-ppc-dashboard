'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

type Neg = {
  id: number; campaign: string; adGroup: string; text: string; matchType: string; op: 'add' | 'remove'; reason: string; cost: number;
  pickedBy: string; createdAt: string; status: string; message: string; appliedAt: string | null; undoOf: number | null;
};
const CHIP: Record<string, string> = {
  queued: 'bg-sky-100 text-sky-900', awaiting: 'bg-amber-100 text-amber-900', preview: 'bg-violet-100 text-violet-800',
  applied: 'bg-emerald-100 text-emerald-800', rejected: 'bg-slate-200 text-slate-700', skipped: 'bg-slate-100 text-slate-700', error: 'bg-red-100 text-red-800',
};
const LABEL: Record<string, string> = {
  queued: 'Approval pending · reaches the sheet at the next hourly run', awaiting: 'Approval pending · in the sheet, type Yes', preview: 'Approval pending · reaches the sheet at the next hourly run',
  applied: 'Approved and live', rejected: 'Rejected in sheet', skipped: 'Skipped', error: 'Error',
};
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '');

// Every negative proposed from STARK, its status from the "STARK apply" script, and Undo / Cancel.
export default function NegativesLog({ initial, business = 'lm' }: { initial: Neg[]; business?: string }) {
  const [busy, setBusy] = useState(0);
  const [error, setError] = useState('');
  const [all, setAll] = useState(false);
  const router = useRouter();

  async function act(action: 'undo' | 'cancel', id: number) {
    let by = '';
    try { by = window.localStorage.getItem('stark_name') || ''; } catch {}
    if (!by) by = (window.prompt('Your name (saved on this computer)') || '').trim();
    if (!by) return;
    try { window.localStorage.setItem('stark_name', by); } catch {}
    setBusy(id); setError('');
    try {
      const res = await fetch('/api/stark/negatives', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, id, by, b: business }) });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed');
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(0);
    }
  }

  if (!initial.length) return <p className="text-sm text-slate-600">No negatives proposed yet. Pick search terms above and send them for approval.</p>;
  const list = all ? initial : initial.slice(0, 15);
  return (
    <div className="flex flex-col gap-2">
      {error && <p className="text-sm text-red-700">{error}</p>}
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
              <th scope="col" className="px-2 py-2 font-semibold">Negative</th>
              <th scope="col" className="px-2 py-2 font-semibold">Campaign</th>
              <th scope="col" className="px-2 py-2 font-semibold">Status</th>
              <th scope="col" className="px-2 py-2 font-semibold">Proposed</th>
              <th scope="col" className="px-2 py-2"><span className="sr-only">Action</span></th>
            </tr>
          </thead>
          <tbody>
            {list.map((n) => (
              <tr key={n.id} className="border-b border-slate-100 align-top">
                <td className="px-2 py-2">
                  <span className="font-medium">{n.op === 'remove' ? 'Remove ' : ''}{n.matchType === 'EXACT' ? `[${n.text}]` : `"${n.text}"`}</span>
                  {n.message && n.status !== 'awaiting' ? <span className="block text-xs text-slate-500">{n.message}</span> : null}
                </td>
                <td className="px-2 py-2 text-xs text-slate-600">{n.campaign}{n.adGroup ? ` › ${n.adGroup}` : ''}</td>
                <td className="px-2 py-2"><span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${CHIP[n.status] || CHIP.error}`}>{LABEL[n.status] || n.status}</span></td>
                <td className="px-2 py-2 text-xs text-slate-600">{when(n.createdAt)} · {n.pickedBy}{n.appliedAt ? <><br />live {when(n.appliedAt)}</> : null}</td>
                <td className="px-2 py-2 text-right">
                  {n.status === 'applied' && n.op === 'add' ? (
                    <button type="button" disabled={busy === n.id} onClick={() => act('undo', n.id)} className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-semibold disabled:opacity-50">Undo</button>
                  ) : ['queued', 'preview', 'error', 'skipped', 'rejected'].indexOf(n.status) >= 0 ? (
                    <button type="button" disabled={busy === n.id} onClick={() => act('cancel', n.id)} className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-semibold disabled:opacity-50">{n.status === 'queued' || n.status === 'preview' ? 'Withdraw' : 'Clear'}</button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {initial.length > 15 && <button type="button" onClick={() => setAll(!all)} className="self-start text-sm font-medium text-indigo-700 underline">{all ? 'Show fewer' : `Show all ${initial.length}`}</button>}
    </div>
  );
}
