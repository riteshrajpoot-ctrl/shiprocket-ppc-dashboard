'use client';

import { useCallback, useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';

// Daily usage log, without a pop-up. People sign in once with work email + name; after that:
//  - the first visit each day (and the first time that day on the other business) is logged silently;
//  - the server's day pass expires every night, so the next day's first page goes through /checkin, which logs the
//    visit and sends them straight on (a blink). Nobody can use STARK without a log row for that day.
//  - a new computer waits on /checkin until the admin says Yes in the usage sheet (each Yes lasts 30 days).
const store = {
  get(k: string) { try { return window.localStorage.getItem(k); } catch { return null; } },
  set(k: string, v: string) { try { window.localStorage.setItem(k, v); } catch { /* private mode: log again next time */ } },
};
const DONE = 'stark_seen_';
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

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

type Biz = 'lm' | 'quick' | 'checkout';
const isBiz = (v: any): v is Biz => v === 'lm' || v === 'quick' || v === 'checkout';
function currentBiz(): Biz {
  const sp = new URLSearchParams(window.location.search);
  const q = sp.get('b');
  if (isBiz(q)) return q;
  // On /checkin the page being opened is in ?next=…, so read its b= (else LM visits were logged as Quick).
  const next = sp.get('next');
  if (next) { try { const nb = new URL(next, window.location.origin).searchParams.get('b'); if (isBiz(nb)) return nb; } catch { /* ignore */ } }
  const m = document.cookie.match(/(?:^|;\s*)stark_business=(lm|quick|checkout)/);
  return m ? (m[1] as Biz) : 'quick';
}
const nextPage = () => {
  const n = new URLSearchParams(window.location.search).get('next') || '/dashboard';
  return n.startsWith('/') && !n.startsWith('//') ? n : '/dashboard';
};

export default function DailyCheckin() {
  const path = usePathname() || '/';
  const onCheckin = path.startsWith('/checkin');
  const [wait, setWait] = useState<'' | 'pending' | 'rejected' | 'error'>('');
  const [who, setWho] = useState('');
  const [msg, setMsg] = useState('');

  const signOut = async () => {
    try { await fetch('/api/auth', { method: 'DELETE' }); } catch { /* go to sign-in anyway */ }
    window.location.href = '/login';
  };

  const act = useCallback((status: string, b: Biz) => {
    if (status === 'approved' || status === 'open') {
      store.set(`${DONE}${b}`, today());
      setWait('');
      if (onCheckin) window.location.replace(nextPage());
      return;
    }
    if (!onCheckin) { window.location.href = '/checkin?next=' + encodeURIComponent(window.location.pathname + window.location.search); return; }
    setWait(status === 'rejected' ? 'rejected' : 'pending');
  }, [onCheckin]);

  // Log this visit (one row) and get this computer's approval.
  const logVisit = useCallback(async () => {
    if (path.startsWith('/login')) return;
    const b = currentBiz();
    if (!onCheckin && store.get(`${DONE}${b}`) === today()) return;
    try {
      const page = onCheckin ? nextPage() : window.location.pathname + window.location.search;
      const res = await fetch('/api/stark/checkin', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ business: b, page, device: deviceId() }) });
      const j = await res.json().catch(() => ({}));
      if (j.row) setWho(j.row.name ? `${j.row.name} (${j.row.email})` : j.row.email || '');
      if (!res.ok) {
        if (/sign in/i.test(j.error || '')) { window.location.href = '/login'; return; }
        throw new Error(j.error || 'Could not log this visit');
      }
      act(j.status, b);
    } catch (e: any) {
      if (onCheckin) { setMsg(e?.message || 'Could not log this visit'); setWait('error'); }
    }
  }, [path, onCheckin, act]);

  // "Check again" while waiting for the admin: no new log row.
  const recheck = useCallback(async () => {
    try {
      const res = await fetch(`/api/stark/checkin?status=1&device=${deviceId()}`, { cache: 'no-store' });
      const j = await res.json().catch(() => ({}));
      if (/sign in/i.test(j.error || '')) { window.location.href = '/login'; return; }
      act(j.status || 'pending', currentBiz());
    } catch { /* try again on the next tick */ }
  }, [act]);

  useEffect(() => { logVisit(); }, [logVisit]);
  // A laptop opened the next morning: log the new day when the tab comes back into view.
  useEffect(() => {
    const onShow = () => { if (document.visibilityState === 'visible') logVisit(); };
    document.addEventListener('visibilitychange', onShow);
    return () => document.removeEventListener('visibilitychange', onShow);
  }, [logVisit]);
  useEffect(() => {
    if (wait !== 'pending') return;
    const t = window.setInterval(recheck, 30000);
    return () => window.clearInterval(t);
  }, [wait, recheck]);

  if (!onCheckin || !wait) return null;

  const title = wait === 'pending' ? 'Waiting for approval' : wait === 'rejected' ? 'Not approved' : 'Could not open STARK';
  const text = wait === 'pending'
    ? 'This email hasn’t been approved on this computer yet (or its 30-day approval ran out). The admin approves it in the STARK usage sheet; STARK opens as soon as they say Yes. This page checks again every 30 seconds.'
    : wait === 'rejected'
      ? 'The admin said this email isn’t used on this computer. If that’s a mistake, ask them to change it to Yes in the usage sheet.'
      : `${msg}. Please try again.`;
  return (
    <div role="dialog" aria-modal="true" aria-labelledby="checkin-h" className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/80 p-4">
      <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-md bg-orange-500 text-xs font-extrabold text-white">S2</span>
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">STARK access</span>
        </div>
        <h2 id="checkin-h" className="mt-3 text-xl font-bold text-slate-900">{title}</h2>
        {who ? <p className="mt-1 text-sm font-semibold text-slate-700">{who}</p> : null}
        <p className="mt-1 text-xs text-slate-500">This computer: <b>#{deviceId().slice(0, 6)}</b> (the same # as its row in the Devices tab)</p>
        <p className="mt-2 text-sm text-slate-600">{text}</p>
        {wait !== 'rejected' ? <button type="button" onClick={() => (wait === 'error' ? logVisit() : recheck())} className="mt-5 w-full rounded-lg bg-orange-500 py-3 text-sm font-bold text-white hover:bg-orange-600">Check again</button> : null}
        <button type="button" onClick={signOut} className="mt-2 w-full py-2 text-xs font-semibold text-slate-500 underline hover:text-slate-800">Not you? Sign out</button>
      </div>
    </div>
  );
}
