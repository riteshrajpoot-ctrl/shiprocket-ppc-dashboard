'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

const REASONS = ['Tried, didn’t work', 'Not our business', 'Already doing it', 'Other'];
const who = () => { try { return window.localStorage.getItem('stark_user') || ''; } catch { return ''; } };

// "✕ Not applicable": asks why, saves it, and the idea (and the same idea reworded) stops showing.
export function NotApplicable({ business, kind, itemKey, label, small }: { business: string; kind: 'idea' | 'keyword' | 'term' | 'comp'; itemKey: string; label: string; small?: boolean }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const router = useRouter();

  async function pick(reason: string) {
    setBusy(true); setErr('');
    try {
      const res = await fetch('/api/stark/dismiss', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ b: business, kind, key: itemKey, label, reason, by: who() }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Could not save');
      setOpen(false); router.refresh();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} title="Hide this for good and remember why"
        className={`whitespace-nowrap rounded-md border border-slate-300 bg-white font-semibold text-slate-600 hover:bg-slate-50 hover:text-slate-900 ${small ? 'min-h-[28px] px-2 text-[11px]' : 'min-h-[32px] px-2.5 text-xs'}`}>
        ✕ Not applicable
      </button>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-1 rounded-md border border-slate-200 bg-slate-50 p-1.5" role="group" aria-label={`Why is “${label}” not applicable?`}>
      <span className="px-1 text-xs font-semibold text-slate-700">Why?</span>
      {REASONS.map((r) => (
        <button key={r} type="button" disabled={busy} onClick={() => pick(r)} className="min-h-[28px] rounded border border-slate-300 bg-white px-2 text-xs hover:bg-indigo-50 disabled:opacity-60">{r}</button>
      ))}
      <button type="button" onClick={() => setOpen(false)} className="min-h-[28px] px-2 text-xs text-slate-500 underline">Cancel</button>
      {err ? <span className="text-xs text-red-700">{err}</span> : null}
    </div>
  );
}

export type HiddenItem = { id: number; kind: string; label: string; reason: string; by: string; at: string };
const KIND: Record<string, string> = { idea: 'Idea', keyword: 'Keyword', term: 'Search', comp: 'Competitor idea' };

// The "Hidden" list at the bottom of Opportunities, with Undo.
export function HiddenList({ business, items }: { business: string; items: HiddenItem[] }) {
  const [busy, setBusy] = useState(0);
  const router = useRouter();
  if (!items.length) return null;
  async function undo(id: number) {
    setBusy(id);
    try { await fetch(`/api/stark/dismiss?b=${business}&id=${id}`, { method: 'DELETE' }); router.refresh(); } finally { setBusy(0); }
  }
  return (
    <details className="rounded-lg border border-slate-200 bg-white p-3">
      <summary className="cursor-pointer text-sm font-semibold text-slate-700">Hidden as not applicable ({items.length})</summary>
      <ul className="mt-2 flex flex-col gap-1.5 text-sm">
        {items.map((x) => (
          <li key={x.id} className="flex flex-wrap items-center gap-2">
            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-600">{KIND[x.kind] || x.kind}</span>
            <span>{x.label}</span>
            <span className="text-xs text-slate-500">· <i>{x.reason}</i>{x.by ? ` · ${x.by}` : ''} · {new Date(x.at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</span>
            <button type="button" disabled={busy === x.id} onClick={() => undo(x.id)} className="min-h-[28px] px-1 text-xs font-semibold text-indigo-800 underline disabled:opacity-60">Undo</button>
          </li>
        ))}
      </ul>
    </details>
  );
}
