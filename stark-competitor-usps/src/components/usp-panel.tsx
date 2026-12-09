'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

type Usp = { theme: string; summary: string; isNew: boolean; quote: string; proof: string; adUrl: string | null };
type Comp = { name: string; ads: number; messages: number; usps: Usp[]; compare: string };
type Result = { trackerRun: string; createdAt: string; basis: string; competitors: Comp[]; takeaways: string[] };

const THEME: Record<string, string> = {
  Price: 'bg-green-100 text-green-800', Offer: 'bg-orange-100 text-orange-900', Speed: 'bg-blue-100 text-blue-800',
  'Vehicle range': 'bg-violet-100 text-violet-800', 'Business features': 'bg-sky-100 text-sky-900', Reach: 'bg-teal-100 text-teal-800',
  Trust: 'bg-pink-100 text-pink-800', 'Ease of use': 'bg-indigo-100 text-indigo-800', Other: 'bg-slate-100 text-slate-700',
};
const ist = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });

// Top 3 USPs per competitor, at the top of Competitor View. Saved result; "Refresh USPs" asks Claude again.
export default function UspPanel({ business, initial, trackerRun }: { business: string; initial: Result | null; trackerRun: string }) {
  const [data, setData] = useState<Result | null>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const router = useRouter();
  const outdated = !!data && Date.parse(trackerRun) > Date.parse(data.trackerRun);

  async function refresh() {
    setBusy(true); setError('');
    try {
      const res = await fetch('/api/stark/usps', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ b: business }) });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not write the USPs');
      setData(json);
      router.refresh();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  return (
    <details open className="group rounded-lg border border-slate-200 bg-white">
      <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-3 p-4">
        <div>
          <h2 className="text-lg font-semibold">Top 3 USPs per competitor</h2>
          <p className="text-sm text-slate-600">What each rival pushes hardest, read by Claude from their strongest ads (most-viewed, longest-running, most-copied, plus new ones).</p>
        </div>
        <span className="text-xs text-slate-500 group-open:hidden">Show</span>
      </summary>
      <div className="flex flex-col gap-4 border-t border-slate-100 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-slate-600">
            {data ? <>Tracker run {ist(data.trackerRun)} · USPs written {ist(data.createdAt)} · {data.basis}</> : 'No USPs written yet.'}
          </p>
          <button type="button" disabled={busy} onClick={refresh}
            className={`min-h-[36px] rounded-md px-3 text-sm font-semibold disabled:opacity-60 ${data ? 'border border-slate-300 bg-white' : 'bg-indigo-600 text-white'}`}>
            {busy ? 'Claude is reading the ads… (about 30 s)' : data ? 'Refresh USPs' : 'Write USPs'}
          </button>
        </div>
        {outdated && <p className="rounded-md border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">A newer tracker run is available. Click Refresh USPs to update.</p>}
        {error && <p className="text-sm text-red-700">{error}</p>}
        {data && (
          <>
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {data.competitors.map((c) => (
                <article key={c.name} className="flex flex-col gap-3 rounded-lg border border-slate-200 p-4">
                  <div className="flex items-baseline justify-between gap-2">
                    <h3 className="text-lg font-bold">{c.name}</h3>
                    <span className="text-xs text-slate-500">{c.ads.toLocaleString('en-IN')} ads · {c.messages.toLocaleString('en-IN')} messages</span>
                  </div>
                  {c.usps.length === 0 && <p className="text-sm text-slate-500">Not enough readable ads to judge yet.</p>}
                  <ol className="flex flex-col gap-3">
                    {c.usps.map((u, i) => (
                      <li key={i} className="flex gap-2.5">
                        <span className="flex h-6 w-6 flex-none items-center justify-center rounded-full bg-slate-900 text-xs font-bold text-white">{i + 1}</span>
                        <div className="flex min-w-0 flex-col gap-1">
                          <div className="flex flex-wrap gap-1.5">
                            <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${THEME[u.theme] || THEME.Other}`}>{u.theme}</span>
                            {u.isNew && <span className="rounded bg-orange-500 px-1.5 py-0.5 text-[10px] font-bold text-white">New this week</span>}
                          </div>
                          <p className="text-sm font-semibold leading-snug">{u.summary}</p>
                          <p className="break-words rounded bg-slate-50 px-2 py-1.5 text-xs leading-relaxed text-slate-600">“{u.quote}”</p>
                          <p className="text-[11px] text-slate-500">{u.proof}{u.adUrl && <> · <a href={u.adUrl} target="_blank" rel="noopener noreferrer" className="text-blue-800 underline">View ad</a></>}</p>
                        </div>
                      </li>
                    ))}
                  </ol>
                  {c.compare && <p className="border-t border-slate-100 pt-2 text-sm text-slate-700"><b className="text-orange-800">How we compare:</b> {c.compare}</p>}
                </article>
              ))}
            </div>
            {data.takeaways.length > 0 && (
              <div className="rounded-lg bg-slate-50 p-4">
                <p className="text-sm font-semibold">What this means for us</p>
                <ul className="mt-1 list-disc pl-5 text-sm leading-relaxed text-slate-700">{data.takeaways.map((t, i) => <li key={i}>{t}</li>)}</ul>
              </div>
            )}
            <p className="text-xs text-slate-500">Every USP is tied to a real ad; ones Claude couldn’t back with an ad are left out. Rider and driver hiring ads are excluded.</p>
          </>
        )}
      </div>
    </details>
  );
}
