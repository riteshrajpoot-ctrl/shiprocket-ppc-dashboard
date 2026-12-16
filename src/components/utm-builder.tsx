'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';

export type UtmPage = { page: string; type: string; cr: number | null; clicks: number; warn: string };
export type UtmLogRow = { id: number; channel: string; campaign: string; url: string; createdBy: string; createdAt: string; seen: number | null };

// Source / medium values already used in BigQuery, so new campaigns land in the same channel as the old ones.
const PRESETS: Record<string, { label: string; source: string; medium: string; term: string; content: string; where: string }> = {
  search: { label: 'Google Ads · Search', source: 'google', medium: 'cpc', term: '{keyword}', content: '', where: 'Google Ads → the campaign → Settings → Campaign URL options → Final URL suffix' },
  pmax: { label: 'Google Ads · Performance Max', source: 'google', medium: 'cpc', term: '', content: '', where: 'Google Ads → the campaign → Settings → Campaign URL options → Final URL suffix' },
  demandgen: { label: 'Google Ads · Demand Gen / Display / YouTube', source: 'google', medium: 'cpc', term: '', content: '{placement}', where: 'Google Ads → the campaign → Settings → Campaign URL options → Final URL suffix' },
  meta: { label: 'Meta Ads', source: 'facebook', medium: 'new', term: '{{ad.id}}', content: '{{adset.name}}', where: 'Meta Ads Manager → the ad → Tracking → URL parameters' },
  bing: { label: 'Microsoft (Bing) Ads', source: 'bing', medium: 'cpc', term: '{keyword}', content: '', where: 'Microsoft Ads → the campaign → Settings → Campaign URL options → Final URL suffix' },
  chatgpt: { label: 'ChatGPT Ads', source: 'chatgpt_ads', medium: 'gpt_ads', term: '', content: '', where: 'Paste the full link as the ad’s destination URL' },
  other: { label: 'Other (type source and medium)', source: '', medium: '', term: '', content: '', where: 'Use the full link' },
};
const TYPES = [['Brand', 'SR_Brand'], ['Non-brand', 'SR_NB'], ['Competitor', 'SR_NB_Competitor'], ['Cargo', 'SR_Cargo'], ['Remarketing', 'SR_RM']];
const FORMATS = ['Exact', 'Phrase', 'Broad', 'AI_Max', 'Performance_Max', 'RLSA', 'Demand_Gen', 'Display'];
const today = () => { const d = new Date(); const p = (n: number) => String(n).padStart(2, '0'); return `${p(d.getDate())}_${p(d.getMonth() + 1)}_${d.getFullYear()}`; };
const clean = (v: string) => v.trim().replace(/\s+/g, '_').replace(/[^A-Za-z0-9_\-/.']/g, '');
const lower = (v: string) => v.trim().toLowerCase().replace(/\s+/g, '_');

export default function UtmBuilder({ business, campaigns, pages, log }: { business: string; campaigns: string[]; pages: UtmPage[]; log: UtmLogRow[] }) {
  const [preset, setPreset] = useState('search');
  const [source, setSource] = useState(PRESETS.search.source);
  const [medium, setMedium] = useState(PRESETS.search.medium);
  const [term, setTerm] = useState(PRESETS.search.term);
  const [content, setContent] = useState('');
  const [type, setType] = useState('SR_NB');
  const [theme, setTheme] = useState('');
  const [format, setFormat] = useState('Exact');
  const [nameEdit, setNameEdit] = useState<string | null>(null);
  const [page, setPage] = useState(pages[0] ? pages[0].page : 'https://app.shiprocket.in/newlogin');
  const [custom, setCustom] = useState('');
  const [copied, setCopied] = useState('');
  const [test, setTest] = useState<any>(null);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const router = useRouter();
  // Prefill from a launch idea's link (?type=SR_NB&theme=COD&format=Exact).
  useEffect(() => {
    try {
      const q = new URLSearchParams(window.location.search);
      const ty = q.get('type'), th = q.get('theme'), fo = q.get('format');
      if (ty && TYPES.some((x) => x[1] === ty)) setType(ty);
      if (th) setTheme(th);
      if (fo && FORMATS.indexOf(fo) >= 0) setFormat(fo);
    } catch {}
  }, []);

  const pick = (k: string) => { const p = PRESETS[k]; setPreset(k); setSource(p.source); setMedium(p.medium); setTerm(p.term); setContent(p.content); setTest(null);
    if (k === 'pmax') setFormat('Performance_Max'); if (k === 'demandgen') setFormat('Demand_Gen'); };
  const auto = [type, clean(theme) || 'Theme', format, today()].join('_');
  const name = nameEdit !== null ? clean(nameEdit) : auto;
  const landing = (custom.trim() || page).trim();
  const params = [['utm_source', lower(source)], ['utm_medium', lower(medium)], ['utm_campaign', name], ['utm_term', term.trim()], ['utm_content', content.trim()]].filter((x) => x[1]);
  const suffix = params.map((x) => x.join('=')).join('&');
  const full = landing ? landing.split('#')[0] + (landing.indexOf('?') >= 0 ? '&' : '?') + suffix : '';
  const pageInfo = pages.find((p) => p.page === landing.split('?')[0]);

  const problems = useMemo(() => {
    const out: { bad: boolean; text: string }[] = [];
    if (!source || !medium) out.push({ bad: true, text: 'Source and medium are required.' });
    if (!clean(theme) && nameEdit === null) out.push({ bad: true, text: 'Add a theme (e.g. Courier, COD, International) to the campaign name.' });
    const same = campaigns.find((c) => c.toLowerCase() === name.toLowerCase());
    if (same && same !== name) out.push({ bad: true, text: `“${same}” already exists with different capitals. BigQuery matches names exactly: use one spelling.` });
    else if (same) out.push({ bad: false, text: `“${name}” already exists in Google Ads. Fine if you are re-tagging that campaign; for a new campaign pick another name, or sign-ups of both get mixed.` });
    if (name !== auto && nameEdit !== null && /\s/.test(nameEdit)) out.push({ bad: false, text: 'Spaces were replaced with “_”.' });
    if (!/^https:\/\/([a-z0-9-]+\.)*shiprocket\.(in|co|com)(\/|$|\?)/i.test(landing)) out.push({ bad: true, text: 'The landing page must be an https:// Shiprocket page.' });
    if (pageInfo && pageInfo.warn) out.push({ bad: false, text: pageInfo.warn });
    if ((preset === 'search' || preset === 'bing') && term !== '{keyword}') out.push({ bad: false, text: 'For Search, keep utm_term={keyword} so each sign-up carries its keyword (needed for keyword-level FTR).' });
    if (source !== source.toLowerCase() || medium !== medium.toLowerCase()) out.push({ bad: false, text: 'Source and medium are saved in lower case, like the existing data.' });
    return out;
  }, [source, medium, theme, nameEdit, name, auto, campaigns, landing, pageInfo, preset, term]);
  const blocking = problems.some((p) => p.bad);

  async function copy(text: string, what: string) { try { await navigator.clipboard.writeText(text); setCopied(what); setTimeout(() => setCopied(''), 1500); } catch { setCopied('Copy failed: select and copy by hand'); } }
  async function runTest() {
    setBusy('test'); setTest(null);
    try { const r = await fetch('/api/stark/utm-test', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: full }) }); setTest(await r.json()); }
    catch (e) { setTest({ error: (e as Error).message }); } finally { setBusy(''); }
  }
  async function save() {
    let by = '';
    try { by = window.localStorage.getItem('stark_name') || ''; } catch {}
    if (!by) by = (window.prompt('Your name (saved on this computer)') || '').trim();
    if (!by) return;
    try { window.localStorage.setItem('stark_name', by); } catch {}
    setBusy('save'); setMsg('');
    try {
      const r = await fetch('/api/stark/utm-links', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ b: business, by, link: { channel: PRESETS[preset].label, campaign: name, url: full, suffix } }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || 'Could not save');
      setMsg('Saved. STARK will check in 3 days that this campaign’s sign-ups reach BigQuery with its UTM, and alert if not.');
      router.refresh();
    } catch (e) { setMsg((e as Error).message); } finally { setBusy(''); }
  }

  const input = 'min-h-[40px] w-full rounded-md border border-slate-300 bg-white px-3 text-base';
  const lab = 'block text-sm font-semibold text-slate-700';
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4">
          <label className={lab} htmlFor="utm-preset">1. Where will the ad run?</label>
          <select id="utm-preset" className={input} value={preset} onChange={(e) => pick(e.target.value)}>
            {Object.keys(PRESETS).map((k) => <option key={k} value={k}>{PRESETS[k].label}</option>)}
          </select>
          <div className="grid grid-cols-2 gap-2">
            <div><label className={lab} htmlFor="utm-src">utm_source</label><input id="utm-src" className={input} value={source} onChange={(e) => setSource(e.target.value)} readOnly={preset !== 'other'} /></div>
            <div><label className={lab} htmlFor="utm-med">utm_medium</label><input id="utm-med" className={input} value={medium} onChange={(e) => setMedium(e.target.value)} readOnly={preset !== 'other'} /></div>
          </div>

          <p className={lab}>2. Campaign name (also the utm_campaign: must match the ad platform exactly)</p>
          <div className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_minmax(0,9rem)] gap-2">
            <select aria-label="Campaign type" className={input} value={type} onChange={(e) => { setType(e.target.value); setNameEdit(null); }}>{TYPES.map(([l, v]) => <option key={v} value={v}>{l}</option>)}</select>
            <input aria-label="Theme" className={input} placeholder="Theme, e.g. Courier" value={theme} onChange={(e) => { setTheme(e.target.value); setNameEdit(null); }} />
            <select aria-label="Format" className={input} value={format} onChange={(e) => { setFormat(e.target.value); setNameEdit(null); }}>{FORMATS.map((f) => <option key={f}>{f}</option>)}</select>
          </div>
          <input aria-label="Campaign name" className={`${input} font-mono text-sm`} value={name} onChange={(e) => setNameEdit(e.target.value)} />
          <p className="text-xs text-slate-500">Pattern: type_theme_format_date, like the account’s existing names. You can edit it.</p>

          <label className={lab} htmlFor="utm-page">3. Landing page</label>
          <select id="utm-page" className={input} value={page} onChange={(e) => { setPage(e.target.value); setCustom(''); setTest(null); }}>
            {pages.map((p) => <option key={p.page} value={p.page}>{p.page.replace(/^https:\/\//, '')}{p.cr !== null ? ` · ${(p.cr * 100).toFixed(1)}% of clicks sign up` : ''}{p.warn ? ' · ⚠' : ''}</option>)}
            {!pages.some((p) => p.page === 'https://app.shiprocket.in/newlogin') ? <option value="https://app.shiprocket.in/newlogin">app.shiprocket.in/newlogin</option> : null}
          </select>
          <input aria-label="Or another page" className={input} placeholder="…or paste another https://…shiprocket.in page" value={custom} onChange={(e) => { setCustom(e.target.value); setTest(null); }} />

          <div className="grid grid-cols-2 gap-2">
            <div><label className={lab} htmlFor="utm-term">utm_term</label><input id="utm-term" className={input} value={term} onChange={(e) => setTerm(e.target.value)} /></div>
            <div><label className={lab} htmlFor="utm-content">utm_content (optional)</label><input id="utm-content" className={input} value={content} onChange={(e) => setContent(e.target.value)} placeholder="e.g. cod_offer" /></div>
          </div>
        </div>

        <div className="flex flex-col gap-3 rounded-xl border-2 border-indigo-200 bg-indigo-50/40 p-4">
          <p className="font-semibold">Your tracking</p>
          {problems.length ? (
            <ul className="flex flex-col gap-1 text-sm">{problems.map((p, i) => <li key={i} className={p.bad ? 'text-red-700' : 'text-amber-800'}>{p.bad ? '✕ ' : '! '}{p.text}</li>)}</ul>
          ) : <p className="text-sm text-emerald-800">✓ Looks right.</p>}
          <div>
            <p className={lab}>{preset === 'meta' ? 'URL parameters' : 'Final URL suffix'} <span className="font-normal text-slate-500">(recommended: set once, covers every ad)</span></p>
            <p className="text-xs text-slate-500">{PRESETS[preset].where}</p>
            <code className="mt-1 block break-all rounded-md border border-slate-200 bg-white p-2 text-sm">{suffix}</code>
            <button type="button" disabled={blocking} onClick={() => copy(suffix, 'suffix')} className="mt-1 min-h-[36px] rounded-md bg-indigo-600 px-3 text-sm font-semibold text-white disabled:opacity-40">{copied === 'suffix' ? 'Copied' : 'Copy suffix'}</button>
          </div>
          <div>
            <p className={lab}>Full link</p>
            <code className="mt-1 block break-all rounded-md border border-slate-200 bg-white p-2 text-sm">{full}</code>
            <div className="mt-1 flex flex-wrap gap-2">
              <button type="button" disabled={blocking} onClick={() => copy(full, 'full')} className="min-h-[36px] rounded-md border border-indigo-600 bg-white px-3 text-sm font-semibold text-indigo-700 disabled:opacity-40">{copied === 'full' ? 'Copied' : 'Copy link'}</button>
              <button type="button" disabled={blocking || busy === 'test'} onClick={runTest} className="min-h-[36px] rounded-md border border-slate-300 bg-white px-3 text-sm font-semibold disabled:opacity-40">{busy === 'test' ? 'Testing…' : 'Test the link'}</button>
              <button type="button" disabled={blocking || busy === 'save'} onClick={save} className="min-h-[36px] rounded-md bg-emerald-600 px-3 text-sm font-semibold text-white disabled:opacity-40">{busy === 'save' ? 'Saving…' : 'Save to the log'}</button>
            </div>
            {copied && copied !== 'suffix' && copied !== 'full' ? <p className="text-xs text-red-700">{copied}</p> : null}
          </div>
          {test ? (
            <div className={`rounded-md border p-2 text-sm ${test.ok ? 'border-emerald-300 bg-emerald-50' : test.blocked ? 'border-slate-300 bg-slate-50' : 'border-red-300 bg-red-50'}`}>
              {test.error ? <p>Test failed: {test.error}</p> : test.blocked ? <p>The site blocked the test (HTTP {test.status}). Open the link yourself to check.</p> : (
                <>
                  <p className="font-semibold">{test.ok ? '✓ Page loads and the UTMs survive.' : test.lost && test.lost.length ? `✕ The UTMs are lost on the way: ${test.lost.join(', ')}` : `✕ The page answered HTTP ${test.status}.`}</p>
                  <ol className="mt-1 list-decimal pl-5 text-xs text-slate-600">{(test.hops || []).map((h: any, i: number) => <li key={i} className="break-all">{h.status || 'left Shiprocket'} · {h.url}</li>)}</ol>
                  <p className="mt-1 text-xs text-slate-500">Checks redirects only. A sign-up button on a website page can still drop the UTM: STARK’s 3-day check after launch catches that.</p>
                </>
              )}
            </div>
          ) : null}
          {msg ? <p className="text-sm text-slate-700">{msg}</p> : null}
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <p className="mb-2 font-semibold">Links made here ({log.length})</p>
        {log.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-b border-slate-200 text-left text-xs uppercase text-slate-500"><th className="p-2">When</th><th className="p-2">Who</th><th className="p-2">Channel</th><th className="p-2">Campaign</th><th className="p-2">Sign-ups in BigQuery</th><th className="p-2">Link</th></tr></thead>
              <tbody>
                {log.map((l) => (
                  <tr key={l.id} className="border-b border-slate-100 align-top">
                    <td className="p-2 whitespace-nowrap">{new Date(l.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</td>
                    <td className="p-2">{l.createdBy}</td><td className="p-2">{l.channel}</td><td className="p-2 font-mono text-xs">{l.campaign}</td>
                    <td className="p-2">{l.seen === null ? <span className="text-slate-400">—</span> : l.seen > 0 ? <span className="text-emerald-700">✓ {l.seen}</span> : <span className="text-amber-800">none yet</span>}</td>
                    <td className="p-2"><button type="button" onClick={() => copy(l.url, 'row')} className="text-indigo-800 underline">Copy</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="text-sm text-slate-500">No links yet.</p>}
      </div>
    </div>
  );
}
