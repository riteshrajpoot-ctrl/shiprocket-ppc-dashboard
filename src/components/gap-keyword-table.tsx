'use client';

// Opportunities → Missing keywords: tick keywords and send them for approval. Each goes to the sheet tab
// "Keywords to add" (IDs K…) and is added as an EXACT keyword to that ad group only after someone types Yes.
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import CopyButton from './copy-button';
import { NotApplicable } from './not-applicable';
import { kwKey, type LmGaps } from '../lib/google/lm-gaps';

const inr = (v: number) => '₹' + Math.round(v).toLocaleString('en-IN');
const num = (v: number) => Math.round(v).toLocaleString('en-IN');
const pct = (v: number | null) => (v === null ? '—' : `${v >= 0 ? '+' : '−'}${Math.abs(Math.round(v * 100))}%`);
const tone = (v: number | null) => (v === null ? 'text-slate-500' : v >= 0.02 ? 'text-emerald-700' : v <= -0.02 ? 'text-red-700' : 'text-slate-700');
const STATUS: Record<string, { label: string; cls: string }> = {
  sent: { label: 'Sent for approval', cls: 'bg-amber-100 text-amber-900' },
  sheet: { label: 'In the sheet · type Yes', cls: 'bg-amber-100 text-amber-900' },
  applied: { label: 'Added in Google Ads', cls: 'bg-emerald-100 text-emerald-800' },
};

export default function GapKeywordTable({ gaps, proposed, business = 'lm' }: { gaps: LmGaps; proposed: Record<string, 'sent' | 'sheet' | 'applied'>; business?: string }) {
  const router = useRouter();
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const all = gaps.rows.flatMap((r) => r.keywords.map((k) => ({ r, k, key: kwKey(r.campaign, r.adGroup, k.keyword) }))).filter((x) => !proposed[x.key]);
  const chosen = all.filter((x) => picked[x.key]);
  const toggle = (k: string) => setPicked((p) => { const n = { ...p }; if (n[k]) delete n[k]; else n[k] = true; return n; });
  const allOn = all.length > 0 && all.every((x) => picked[x.key]);

  async function send() {
    let by = '';
    try { by = window.localStorage.getItem('stark_name') || window.localStorage.getItem('stark_user') || ''; } catch {}
    if (!by) by = (window.prompt('Your name (saved on this computer)') || '').trim();
    if (!by) return;
    try { window.localStorage.setItem('stark_name', by); } catch {}
    setBusy(true); setErr(''); setMsg('');
    try {
      const res = await fetch('/api/stark/keywords', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
        b: business, by,
        keywords: chosen.map(({ r, k }) => ({
          campaign: r.campaign, adGroup: r.adGroup, keyword: k.keyword, estCpf: k.estCpf,
          reason: k.source === 'term' ? `Search term: ${num(k.termSignups || 0)} sign-ups in ${gaps.termDays} days via “${k.matchedVia}”` : `Keyword Planner: ${num(k.avg)}/mo, est. ${inr(k.estCpf)} per FTR`,
        })),
      }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Could not send');
      setMsg(`${j.length} keyword${j.length === 1 ? '' : 's'} sent for approval${j.length < chosen.length ? ` (${chosen.length - j.length} already sent)` : ''}. At its next hourly run the “STARK apply” script adds them to the sheet tab “Keywords to add”; each is added as an exact keyword only after a Yes.`);
      setPicked({});
      router.refresh();
    } catch (e: any) { setErr(e?.message || 'Could not send'); }
    setBusy(false);
  }

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
        <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-slate-700">
          <input type="checkbox" className="h-4 w-4 accent-emerald-600" checked={allOn} disabled={!all.length}
            onChange={() => setPicked(allOn ? {} : Object.fromEntries(all.map((x) => [x.key, true])))} />
          Select all {all.length}
        </label>
        <span className="text-sm text-slate-600"><b>{chosen.length}</b> picked</span>
        <button type="button" onClick={send} disabled={!chosen.length || busy}
          className="ml-auto rounded-lg bg-emerald-600 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-300">
          {busy ? 'Sending…' : `Send ${chosen.length || ''} for approval`}
        </button>
      </div>
      {msg ? <p role="status" className="mb-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900">{msg}</p> : null}
      {err ? <p role="alert" className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{err}</p> : null}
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
                    {r.keywords.map((k, i) => {
                      const key = kwKey(r.campaign, r.adGroup, k.keyword);
                      const st = proposed[key];
                      const id = `gap-${gaps.rows.indexOf(r)}-${i}`;
                      return (
                        <div key={k.keyword}>
                          <div className="flex flex-wrap items-center gap-2">
                            {st ? null : <input id={id} type="checkbox" className="h-5 w-5 cursor-pointer accent-emerald-600" checked={!!picked[key]} onChange={() => toggle(key)} aria-label={`Pick ${k.keyword}`} />}
                            <label htmlFor={st ? undefined : id} className={`rounded-lg px-2 py-1 font-semibold ${picked[key] ? 'bg-emerald-100 text-emerald-900' : 'bg-indigo-50 text-indigo-900'} ${st ? '' : 'cursor-pointer'}`}>{k.keyword}</label>
                            <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${k.source === 'term' ? 'bg-emerald-100 text-emerald-800' : 'bg-sky-100 text-sky-900'}`}>{k.source === 'term' ? 'YOUR SEARCH TERM' : 'KEYWORD PLANNER'}</span>
                            {st ? <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${STATUS[st].cls}`}>{STATUS[st].label}</span> : <NotApplicable business={business as any} kind="keyword" itemKey={k.keyword} label={k.keyword} small />}
                          </div>
                          <p className="mt-0.5 text-xs tabular-nums text-indigo-700">
                            {k.source === 'term' ? <>{num(k.termSignups || 0)} sign-ups in {gaps.termDays} days ({inr(k.termCost || 0)}) via “{k.matchedVia}”</>
                              : <>{num(k.avg)}/mo{k.growth !== null ? <> · <b className={tone(k.growth)}>{pct(k.growth)}</b> {k.growthBasis === 'year' ? 'vs last year' : 'vs 3 months before'}</> : null} · bid {k.lowBid ? inr(k.lowBid) : '?'}–{k.highBid ? inr(k.highBid) : '?'}</>}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </td>
                <td className="border-b border-slate-100 p-2.5 text-xs leading-relaxed text-slate-700">{r.evidence}</td>
                <td className="border-b border-slate-100 p-2.5 text-right font-bold tabular-nums text-emerald-700">{r.keywords.length > 1 ? `${inr(Math.min(...r.keywords.map((k) => k.estCpf)))}–${inr(Math.max(...r.keywords.map((k) => k.estCpf)))}` : inr(r.keywords[0].estCpf)}{gaps.nbAvg ? <span className="block text-[11px] font-medium text-slate-500">NB avg {inr(gaps.nbAvg)}</span> : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-slate-500">Nothing changes in Google Ads yet. Each keyword waits in the sheet tab “Keywords to add” and is added as an exact keyword, at the ad group’s default bid, only after someone types Yes.</p>
    </>
  );
}
