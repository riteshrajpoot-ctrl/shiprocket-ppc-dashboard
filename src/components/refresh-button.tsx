'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

// Top-bar "Refresh": rebuilds the page from the latest data now, instead of waiting for the hourly refresh.
export default function RefreshButton() {
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  async function go() {
    setBusy(true);
    try { await fetch('/api/stark/refresh', { method: 'POST' }); } catch { /* still reload */ }
    router.refresh();
    setTimeout(() => setBusy(false), 2500);
  }
  return (
    <button type="button" onClick={go} disabled={busy} title="Rebuild this page from the latest data"
      className="flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-600 px-3 text-sm font-semibold text-slate-200 hover:bg-slate-800 hover:text-white disabled:opacity-60">
      <span aria-hidden="true" className={busy ? 'inline-block animate-spin' : 'inline-block'}>↻</span>{busy ? 'Refreshing…' : 'Refresh'}
    </button>
  );
}
