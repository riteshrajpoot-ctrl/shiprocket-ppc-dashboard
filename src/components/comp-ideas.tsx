'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { NotApplicable } from './not-applicable';

type Idea = { type: string; title: string; why: string; action: string; evidence: string[]; headlines: string[] };
type Result = { createdAt: string; trackerRun: string; ideas: Idea[] };
const TYPE: Record<string, string> = { 'Ad copy': 'bg-violet-100 text-violet-800', Keywords: 'bg-sky-100 text-sky-900', Offer: 'bg-orange-100 text-orange-900', 'Landing page': 'bg-teal-100 text-teal-800', 'Budget & bids': 'bg-emerald-100 text-emerald-800' };
const ist = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });

// "Ideas for us": Claude reads the competitors' newest ads and USPs next to our Google data. Saved; Refresh asks again.
// Same matching as lib/stark/dismissed.ts dismissKey('comp', title): words, lower case, any order.
const compKey = (t: string) => 'comp:' + String(t || '').toLowerCase().replace(new RegExp('[^\\p{L}\\p{N}]+', 'gu'), ' ').trim().split(/\s+/).filter(Boolean).sort().join(' ');

export default function CompIdeas({ business, initial, trackerRun, hiddenKeys = [] }: { business: string; initial: Result | null; trackerRun: string; hiddenKeys?: string[] }) {
  const [data, setData] = useState<Result | null>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState('');
  const router = useRouter();
  const ideas = data ? data.ideas.filter((x) => !hiddenKeys.includes(compKey(x.title))) : [];
  const outdated = !!data && !!trackerRun && Date.parse(trackerRun) > Date.parse(data.trackerRun);

  async function run() {
    setBusy(true); setError('');
    try {
      const res = await fetch('/api/stark/comp-ideas', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ b: business }) });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not write ideas');
      setData(json); router.refresh();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  async function copy(t: string) { try { await navigator.clipboard.writeText(t); setCopied(t); setTimeout(() => setCopied(''), 1500); } catch {} }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold">Ideas for us</p>
        <button type="button" disabled={busy} onClick={run} className={`min-h-[36px] rounded-md px-3 text-sm font-semibold disabled:opacity-60 ${data ? 'border border-slate-300 bg-white' : 'bg-indigo-600 text-white'}`}>
          {busy ? 'Claude is reading their ads… (about 30 s)' : data ? 'Refresh ideas' : 'Suggest ideas'}
        </button>
      </div>
      {data ? <p className="text-xs text-slate-500">Written {ist(data.createdAt)} from the tracker run of {ist(data.trackerRun)}.</p> : <p className="text-sm text-slate-600">Claude reads the competitors’ newest ads and top USPs next to our auctions, competitor searches, Keyword Planner and approved offers, and suggests 3 to 5 responses. Every idea points to a real ad or USP above.</p>}
      {outdated ? <p className="rounded-md border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">Newer competitor ads are in. Click Refresh ideas.</p> : null}
      {error ? <p className="text-sm text-red-700">{error}</p> : null}
      {data && ideas.length ? (
        <ol className="flex flex-col gap-3">
          {ideas.map((x, i) => (
            <li key={i} className="rounded-lg border border-slate-200 p-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`rounded px-1.5 py-0.5 text-[11px] font-bold ${TYPE[x.type] || 'bg-slate-100 text-slate-700'}`}>{x.type}</span>
                <span className="font-semibold">{x.title}</span>
                <span className="text-xs text-slate-500">based on {x.evidence.join(', ')}</span>
                <span className="ml-auto"><NotApplicable business={business} kind="comp" itemKey={x.title} label={x.title} small /></span>
              </div>
              <p className="mt-1 text-sm text-slate-700">{x.why}</p>
              <p className="mt-1 text-sm"><b>Do this week:</b> {x.action}</p>
              {x.headlines.length ? (
                <div className="mt-2 flex flex-wrap gap-2">
                  {x.headlines.map((h) => (
                    <button key={h} type="button" onClick={() => copy(h)} className="rounded-md border border-violet-200 bg-violet-50 px-2 py-1 text-sm" title="Copy headline">
                      {h} <span className="text-[11px] text-slate-500">{h.length}/30 · {copied === h ? 'copied' : 'copy'}</span>
                    </button>
                  ))}
                  <a href={`/google-gap/assets?b=${business}`} className="self-center text-xs font-semibold text-indigo-800 underline">Use in the ad copy rewrite →</a>
                </div>
              ) : null}
            </li>
          ))}
        </ol>
      ) : data ? <p className="text-sm text-slate-500">No idea could be tied to a real competitor ad this time.</p> : null}
    </div>
  );
}
