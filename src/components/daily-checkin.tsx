'use client';

import { useCallback, useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';

// Morning check-in: the first time each day someone opens STARK, and the first time that day they switch
// to the other business, a pop-up asks them to confirm their name. OK logs name + business + time.
const NAMES: Record<string, string> = { lm: 'Shiprocket LM', quick: 'Shiprocket Quick' };
const store = {
  get(k: string) { try { return window.localStorage.getItem(k); } catch { return null; } },
  set(k: string, v: string) { try { window.localStorage.setItem(k, v); } catch { /* private mode: ask again next time */ } },
};
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const nowText = () => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date()) + ' IST';

// A random id this browser keeps, so the log can tell computers apart. The server adds only "Chrome · Windows" style labels.
function deviceId(): string {
  let id = store.get('stark_device');
  if (!id || !/^[a-z0-9]{12,40}$/.test(id)) {
    const a = new Uint8Array(12);
    window.crypto.getRandomValues(a);
    id = Array.from(a, (x) => x.toString(16).padStart(2, '0')).join('');
    store.set('stark_device', id);
  }
  return id;
}

function currentBiz(): 'lm' | 'quick' {
  const q = new URLSearchParams(window.location.search).get('b');
  if (q === 'lm' || q === 'quick') return q;
  const m = document.cookie.match(/(?:^|;\s*)stark_business=(lm|quick)/);
  return m ? (m[1] as 'lm' | 'quick') : 'quick';
}

export default function DailyCheckin() {
  const path = usePathname() || '/';
  const [biz, setBiz] = useState<'lm' | 'quick' | null>(null);
  const [name, setName] = useState('');
  const [editing, setEditing] = useState(false);
  const [when, setWhen] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const check = useCallback(() => {
    if (path.startsWith('/login')) return;
    const b = currentBiz();
    if (store.get(`stark_checkin_${b}`) === today()) { setBiz(null); return; }
    const saved = store.get('stark_user') || '';
    setName(saved); setEditing(!saved); setWhen(nowText()); setErr(''); setBiz(b);
  }, [path]);

  // On load, on every page change, and when the tab comes back into view (a laptop opened the next morning).
  useEffect(() => { check(); }, [check]);
  useEffect(() => {
    const onShow = () => { if (document.visibilityState === 'visible') check(); };
    document.addEventListener('visibilitychange', onShow);
    return () => document.removeEventListener('visibilitychange', onShow);
  }, [check]);

  if (!biz) return null;

  const ok = async () => {
    const n = name.replace(/\s+/g, ' ').trim();
    if (n.length < 2) { setErr('Please type your name'); setEditing(true); return; }
    setBusy(true); setErr('');
    try {
      const res = await fetch('/api/stark/checkin', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: n, business: biz, page: path, device: deviceId() }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Could not save');
      store.set('stark_user', n);
      store.set(`stark_checkin_${biz}`, today());
      setBiz(null);
    } catch (e: any) {
      setErr(`${e?.message || 'Could not save'}. Please try again.`);
    }
    setBusy(false);
  };

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="checkin-h" className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/70 p-4">
      <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-md bg-orange-500 text-xs font-extrabold text-white">S2</span>
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Daily check-in</span>
        </div>
        <h2 id="checkin-h" className="mt-3 text-xl font-bold text-slate-900">{editing ? 'Who is using STARK?' : `Hi ${name}, confirm it’s you`}</h2>
        <dl className="mt-4 space-y-2 rounded-lg bg-slate-50 p-3 text-sm">
          <div className="flex justify-between gap-3"><dt className="text-slate-500">Name</dt><dd className="font-semibold text-slate-900">
            {editing
              ? <input autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && ok()} placeholder="Your name" aria-label="Your name" className="w-44 rounded-md border border-slate-300 px-2 py-1 text-right text-sm" />
              : name}
          </dd></div>
          <div className="flex justify-between gap-3"><dt className="text-slate-500">Business</dt><dd className="font-semibold text-slate-900">{NAMES[biz]}</dd></div>
          <div className="flex justify-between gap-3"><dt className="text-slate-500">Date &amp; time</dt><dd className="font-semibold text-slate-900">{when}</dd></div>
        </dl>
        {err && <p className="mt-3 text-sm text-red-600">{err}</p>}
        <button type="button" onClick={ok} disabled={busy} className="mt-5 w-full rounded-lg bg-orange-500 py-3 text-sm font-bold text-white hover:bg-orange-600 disabled:opacity-60">
          {busy ? 'Saving…' : 'OK'}
        </button>
        {!editing && <button type="button" onClick={() => { setEditing(true); setName(''); }} className="mt-2 w-full py-2 text-xs font-semibold text-slate-500 underline hover:text-slate-800">Not {name}? Change name</button>}
        <p className="mt-3 text-center text-[11px] text-slate-400">Logged once a day per business, for the team’s usage sheet. A name used on a new computer is checked by the admin.</p>
      </div>
    </div>
  );
}
