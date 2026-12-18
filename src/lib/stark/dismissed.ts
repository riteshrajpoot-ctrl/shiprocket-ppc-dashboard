// "Not applicable": ideas the team has ruled out, with the reason. STARK hides them, and the same idea
// worded differently (same words in another order, other punctuation), for good. Undo brings one back.
import { neon } from '@neondatabase/serverless';
import { unstable_noStore as noStore } from 'next/cache';
import type { BusinessKey } from './businesses';

export const REASONS = ['Tried, didn’t work', 'Not our business', 'Already doing it', 'Other'] as const;
export const KINDS = ['idea', 'keyword', 'term', 'comp'] as const;
export type DismissKind = (typeof KINDS)[number];
export type Dismissed = { id: number; kind: DismissKind; key: string; label: string; reason: string; by: string; at: string };

// One key per idea, so "COD courier" and "courier, cod" count as the same thing.
export function dismissKey(kind: string, key: string): string {
  const words = String(key || '').toLowerCase().replace(new RegExp('[^\\p{L}\\p{N}]+', 'gu'), ' ').trim().split(/\s+/).filter(Boolean).sort();
  return `${kind}:${words.join(' ')}`;
}

let ready = false;
function db() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is missing in Vercel');
  // Status reads must be live: never let Next's data cache keep an old answer (sent items went missing).
  noStore();
  return neon(process.env.DATABASE_URL, { fetchOptions: { cache: 'no-store' } });
}
async function ensure(sql: any) {
  if (ready) return;
  await sql`CREATE TABLE IF NOT EXISTS stark_dismissed (id bigserial PRIMARY KEY, business text NOT NULL, kind text NOT NULL,
    match_key text NOT NULL, label text NOT NULL DEFAULT '', reason text NOT NULL, by_name text NOT NULL DEFAULT '',
    at timestamptz NOT NULL DEFAULT now(), UNIQUE (business, match_key))`;
  ready = true;
}

export async function listDismissed(business: BusinessKey): Promise<Dismissed[]> {
  const sql = db();
  await ensure(sql);
  const rows = (await sql`SELECT * FROM stark_dismissed WHERE business = ${business} ORDER BY at DESC LIMIT 500`) as any[];
  return rows.map((r) => ({ id: Number(r.id), kind: r.kind, key: r.match_key, label: r.label, reason: r.reason, by: r.by_name, at: new Date(r.at).toISOString() }));
}

export async function dismiss(business: BusinessKey, x: { kind: string; key: string; label: string; reason: string; by: string }): Promise<void> {
  if (!(KINDS as readonly string[]).includes(x.kind)) throw new Error('Unknown kind');
  if (!(REASONS as readonly string[]).includes(x.reason)) throw new Error('Pick a reason');
  const key = dismissKey(x.kind, x.key);
  if (key.length < x.kind.length + 2) throw new Error('Nothing to hide');
  const sql = db();
  await ensure(sql);
  await sql`INSERT INTO stark_dismissed (business, kind, match_key, label, reason, by_name)
    VALUES (${business}, ${x.kind}, ${key.slice(0, 300)}, ${String(x.label || '').slice(0, 200)}, ${x.reason}, ${String(x.by || '').slice(0, 40)})
    ON CONFLICT (business, match_key) DO UPDATE SET reason = EXCLUDED.reason, by_name = EXCLUDED.by_name, at = now()`;
}

export async function undoDismiss(business: BusinessKey, id: number): Promise<void> {
  const sql = db();
  await ensure(sql);
  await sql`DELETE FROM stark_dismissed WHERE business = ${business} AND id = ${id}`;
}
