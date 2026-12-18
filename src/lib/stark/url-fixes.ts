// URL changes proposed from STARK (LM): fix UTM parameters, or move a campaign's ads to another landing page.
// Same rule as ad copy and negatives: STARK only proposes. The "STARK apply" script copies each proposal into the
// "Approvals" sheet tab (IDs U…) and changes Google Ads only after someone types Yes. Results come back here.
import { neon } from '@neondatabase/serverless';
import { unstable_noStore as noStore } from 'next/cache';
import type { BusinessKey } from './businesses';
import type { ChangeStatus } from './changes';

// kind 'utm': set these query parameters on every enabled ad (and keyword) final URL of the campaign, or in the
//             campaign's final URL suffix if the parameter lives there. newValue = "utm_term={keyword}&utm_campaign=…".
// kind 'landing': ads (and keywords) whose final URL page is oldValue move to newValue; their query string is kept.
export type UrlFixKind = 'utm' | 'landing';
export type UrlBaseline = { capture: number | null; termPct: number | null; signups: number; clicks: number; days: number };
export type UrlFix = {
  id: number; business: BusinessKey; campaign: string; kind: UrlFixKind; oldValue: string; newValue: string; reason: string;
  pickedBy: string; createdAt: string; status: ChangeStatus; message: string; appliedAt: string | null; baseline: UrlBaseline | null;
};
export type UrlFixInput = { campaign: string; kind: UrlFixKind; oldValue?: string; newValue: string; reason?: string; baseline?: UrlBaseline | null };

// Landing pages STARK may send ads to: Shiprocket's own sites only.
const ALLOWED_HOST = /^([a-z0-9-]+\.)*shiprocket\.(in|co|com)$/i;
const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'];

function db() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is missing in Vercel');
  // Status reads must be live: never let Next's data cache keep an old answer (sent items went missing).
  noStore();
  return neon(process.env.DATABASE_URL, { fetchOptions: { cache: 'no-store' } });
}
let ready = false;
async function ensure(sql: any) {
  if (ready) return;
  await sql`CREATE TABLE IF NOT EXISTS stark_url_changes (
    id bigserial PRIMARY KEY, business text NOT NULL, campaign text NOT NULL, kind text NOT NULL,
    old_value text NOT NULL DEFAULT '', new_value text NOT NULL, reason text, picked_by text,
    created_at timestamptz NOT NULL DEFAULT now(), status text NOT NULL DEFAULT 'queued', message text,
    applied_at timestamptz, baseline jsonb)`;
  ready = true;
}
const toFix = (r: any): UrlFix => ({
  id: Number(r.id), business: r.business, campaign: r.campaign, kind: r.kind === 'landing' ? 'landing' : 'utm',
  oldValue: r.old_value || '', newValue: r.new_value, reason: r.reason || '', pickedBy: r.picked_by || '',
  createdAt: new Date(r.created_at).toISOString(), status: r.status, message: r.message || '',
  appliedAt: r.applied_at ? new Date(r.applied_at).toISOString() : null, baseline: r.baseline || null,
});

// "utm_term={keyword}&utm_campaign=X" → checked list of [key, value]. Only UTM keys; values without spaces or quotes.
export function parseUtmSet(v: string): [string, string][] {
  const out: [string, string][] = [];
  String(v || '').split('&').forEach((p) => {
    const i = p.indexOf('='); if (i <= 0) return;
    const k = p.slice(0, i).trim().toLowerCase(), val = p.slice(i + 1).trim();
    if (UTM_KEYS.indexOf(k) < 0) throw new Error(`Only UTM parameters can be set (got “${k}”)`);
    if (!val || /[\s"'<>]/.test(val) || val.length > 120) throw new Error(`Bad value for ${k}`);
    out.push([k, val]);
  });
  if (!out.length) throw new Error('No UTM parameter to set');
  return out;
}

// A landing page: https URL on a Shiprocket domain, without query string (the ads' own query string is kept).
export function cleanPage(v: string): string {
  const s = String(v || '').trim().split('#')[0].split('?')[0];
  const m = s.match(/^https:\/\/([^/]+)(\/[^\s]*)?$/i);
  if (!m) throw new Error(`“${s}” is not an https:// page address`);
  if (!ALLOWED_HOST.test(m[1])) throw new Error(`Landing pages must be on a Shiprocket site (got ${m[1]})`);
  return 'https://' + m[1].toLowerCase() + (m[2] || '/');
}

export async function queueUrlFixes(business: BusinessKey, list: UrlFixInput[], by: string): Promise<UrlFix[]> {
  const sql = db();
  await ensure(sql);
  const out: UrlFix[] = [];
  for (const x of list) {
    const campaign = String(x.campaign || '').trim();
    if (!campaign) continue;
    const kind: UrlFixKind = x.kind === 'landing' ? 'landing' : 'utm';
    let oldValue = '', newValue = '';
    if (kind === 'utm') { newValue = parseUtmSet(x.newValue).map((p) => p.join('=')).join('&'); oldValue = String(x.oldValue || '').slice(0, 300); }
    else { oldValue = cleanPage(x.oldValue || ''); newValue = cleanPage(x.newValue); if (oldValue === newValue) throw new Error('The new landing page is the same as the old one'); }
    const dup = (await sql`SELECT id FROM stark_url_changes WHERE business = ${business} AND campaign = ${campaign} AND kind = ${kind}
      AND old_value = ${oldValue} AND new_value = ${newValue} AND status IN ('queued', 'awaiting', 'preview')`) as any[];
    if (dup.length) continue;
    const rows = (await sql`INSERT INTO stark_url_changes (business, campaign, kind, old_value, new_value, reason, picked_by, baseline)
      VALUES (${business}, ${campaign}, ${kind}, ${oldValue}, ${newValue}, ${String(x.reason || '').slice(0, 300)}, ${by},
      ${x.baseline ? JSON.stringify(x.baseline) : null}) RETURNING *`) as any[];
    out.push(toFix(rows[0]));
  }
  return out;
}

export async function listUrlFixes(business: BusinessKey, limit = 200): Promise<UrlFix[]> {
  const sql = db();
  await ensure(sql);
  return ((await sql`SELECT * FROM stark_url_changes WHERE business = ${business} ORDER BY id DESC LIMIT ${limit}`) as any[]).map(toFix);
}

export async function pendingUrlFixes(business: BusinessKey, max = 50): Promise<UrlFix[]> {
  const sql = db();
  await ensure(sql);
  return ((await sql`SELECT * FROM stark_url_changes WHERE business = ${business} AND status IN ('queued', 'preview') ORDER BY id LIMIT ${max}`) as any[]).map(toFix);
}

export async function recordUrlFixResults(business: BusinessKey, results: { id: number; status: ChangeStatus; message?: string }[]): Promise<number> {
  const sql = db();
  await ensure(sql);
  let n = 0;
  for (const r of results) {
    const status = ['awaiting', 'preview', 'applied', 'rejected', 'skipped', 'error'].indexOf(r.status) >= 0 ? r.status : 'error';
    await sql`UPDATE stark_url_changes SET status = ${status}, message = ${String(r.message || '').slice(0, 500)},
      applied_at = ${status === 'applied' ? new Date().toISOString() : null} WHERE id = ${Number(r.id)} AND business = ${business}`;
    n++;
  }
  return n;
}

export async function cancelUrlFix(id: number): Promise<void> {
  const sql = db();
  await ensure(sql);
  await sql`DELETE FROM stark_url_changes WHERE id = ${id} AND status IN ('queued', 'preview', 'error', 'skipped', 'rejected')`;
}
