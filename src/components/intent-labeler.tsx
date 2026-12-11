'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

// Labels the biggest searches by intent: fixed rules first, then Claude in batches of 120 (about 30 seconds each).
export default function IntentLabeler({ business, total, labelled }: { business: string; total: number; labelled: number }) {
  const [state, setState] = useState({ total, labelled });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const router = useRouter();
  const remaining = state.total - state.labelled;

  async function run() {
    setBusy(true); setErr('');
    let left = remaining;
    let guard = 0;
    try {
      while (left > 0 && guard++ < 20) {
        const res = await fetch('/api/stark/intents', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ b: business }) });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || 'Labelling failed');
        setState({ total: json.total, labelled: json.labelled });
        if (json.remaining >= left) break; // nothing more could be labelled
        left = json.remaining;
      }
      router.refresh();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const pct = state.total ? Math.round((state.labelled / state.total) * 100) : 0;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-indigo-200 bg-indigo-50 p-3 text-sm text-indigo-950">
      <div className="min-w-0 flex-1">
        <p><b>Search intent:</b> {state.labelled.toLocaleString('en-IN')} of the top {state.total.toLocaleString('en-IN')} searches labelled ({pct}%).
          {remaining > 0 ? ' Negatives are only offered for low-intent searches, so label the rest first.' : ' All top searches are labelled.'}</p>
        <div className="mt-2 h-2 w-full max-w-md rounded bg-white" aria-hidden><div className="h-2 rounded bg-indigo-600" style={{ width: `${pct}%` }} /></div>
        {err && <p className="mt-1 text-red-700">{err}</p>}
      </div>
      {remaining > 0 ? (
        <button type="button" disabled={busy} onClick={run} className="min-h-[38px] rounded-md bg-indigo-600 px-4 font-semibold text-white disabled:opacity-60">
          {busy ? 'Labelling… (about 30 s per 120)' : `Label ${remaining.toLocaleString('en-IN')} searches with Claude`}
        </button>
      ) : null}
    </div>
  );
}
