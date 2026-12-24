// Negative keywords proposed from STARK (LM Search campaigns) and applied by the "STARK apply" Google Ads script.
// Same rule as ad copy: STARK only proposes. The script copies proposals into the sheet tab "Approvals"; a negative
// is added (or removed, for an undo) only after someone types Yes there. Results come back here.
import { neon } from '@neondatabase/serverless';
import { unstable_noStore as noStore } from 'next/cache';
import type { BusinessKey } from './businesses';
import type { ChangeStatus } from './changes';

export type MatchType = 'EXACT' | 'PHRASE';
export type NegativeChange = {
  id: number; business: BusinessKey; campaign: string; adGroup: string; text: string; matchType: MatchType;
  op: 'add' | 'remove'; reason: string; cost: number; costDays: number; pickedBy: string; createdAt: string;
  status: ChangeStatus; message: string; appliedAt: string | null; undoOf: number | null;
};
// cost = what the search cost over costDays before it was proposed (the baseline for measuring savings).
export type NegativeInput = { campaign: string; adGroup?: string; text: string; matchType: MatchType; reason?: string; cost?: number; costDays?: number };

function db() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is missing in Vercel');
  // Status reads must be live: never let Next's data cache keep an old answer (sent items went missing).
  noStore();
  return neon(process.env.DATABASE_URL, { fetchOptions: { cache: 'no-store' } });
}
let ready = false;
async function ensure(sql: any) {
  if (ready) return;
  await sql`CREATE TABLE IF NOT EXISTS stark_negative_changes (
    id bigserial PRIMARY KEY, business text NOT NULL, campaign text NOT NULL, ad_group text NOT NULL DEFAULT '',
    text text NOT NULL, match_type text NOT NULL, op text NOT NULL DEFAULT 'add', reason text, cost numeric,
    picked_by text, created_at timestamptz NOT NULL DEFAULT now(), status text NOT NULL DEFAULT 'queued',
    message text, applied_at timestamptz, undo_of bigint)`;
  await sql`ALTER TABLE stark_negative_changes ADD COLUMN IF NOT EXISTS cost_days integer NOT NULL DEFAULT 30`;
  ready = true;
}
const toNeg = (r: any): NegativeChange => ({
  id: Number(r.id), business: r.business, campaign: r.campaign, adGroup: r.ad_group || '', text: r.text, matchType: r.match_type,
  op: r.op === 'remove' ? 'remove' : 'add', reason: r.reason || '', cost: Number(r.cost) || 0, costDays: Number(r.cost_days) || 30, pickedBy: r.picked_by || '',
  createdAt: new Date(r.created_at).toISOString(), status: r.status, message: r.message || '',
  appliedAt: r.applied_at ? new Date(r.applied_at).toISOString() : null, undoOf: r.undo_of ? Number(r.undo_of) : null,
});

// Google rejects these characters in keywords; a negative is at most 10 words and 80 characters.
export function cleanKeyword(t: string): string {
  return String(t || '').toLowerCase().replace(/[!@%^*=(){};~`<>?\\|,"\[\]]/g, ' ').replace(/\s+/g, ' ').trim();
}

export async function queueNegatives(business: BusinessKey, list: NegativeInput[], by: string): Promise<NegativeChange[]> {
  const sql = db();
  await ensure(sql);
  const out: NegativeChange[] = [];
  for (const x of list) {
    const text = cleanKeyword(x.text);
    const match: MatchType = x.matchType === 'PHRASE' ? 'PHRASE' : 'EXACT';
    const campaign = String(x.campaign || '').trim();
    const adGroup = String(x.adGroup || '').trim();
    if (!campaign || !text) continue;
    if (text.length > 80 || text.split(' ').length > 10) throw new Error(`“${text}” is too long for a negative keyword (max 10 words, 80 characters)`);
    // The same negative already proposed or added in this campaign isn't queued twice.
    const dup = (await sql`SELECT id FROM stark_negative_changes WHERE business = ${business} AND campaign = ${campaign} AND ad_group = ${adGroup}
      AND text = ${text} AND match_type = ${match} AND op = 'add' AND status IN ('queued', 'awaiting', 'preview', 'applied')`) as any[];
    if (dup.length) continue;
    const days = Math.min(365, Math.max(1, Math.round(Number(x.costDays) || 30)));
    const rows = (await sql`INSERT INTO stark_negative_changes (business, campaign, ad_group, text, match_type, reason, cost, cost_days, picked_by)
      VALUES (${business}, ${campaign}, ${adGroup}, ${text}, ${match}, ${String(x.reason || '').slice(0, 200)}, ${Number(x.cost) || 0}, ${days}, ${by}) RETURNING *`) as any[];
    out.push(toNeg(rows[0]));
  }
  return out;
}

export async function listNegatives(business: BusinessKey, limit = 200): Promise<NegativeChange[]> {
  const sql = db();
  await ensure(sql);
  return ((await sql`SELECT * FROM stark_negative_changes WHERE business = ${business} ORDER BY id DESC LIMIT ${limit}`) as any[]).map(toNeg);
}

// For the script: proposals to copy into the sheet.
export async function pendingNegatives(business: BusinessKey, max = 200): Promise<NegativeChange[]> {
  const sql = db();
  await ensure(sql);
  return ((await sql`SELECT * FROM stark_negative_changes WHERE business = ${business} AND status IN ('queued', 'preview') ORDER BY id LIMIT ${max}`) as any[]).map(toNeg);
}

export async function recordNegativeResults(business: BusinessKey, results: { id: number; status: ChangeStatus; message?: string }[]): Promise<number> {
  const sql = db();
  await ensure(sql);
  let n = 0;
  for (const r of results) {
    const status = ['awaiting', 'preview', 'applied', 'rejected', 'skipped', 'error'].indexOf(r.status) >= 0 ? r.status : 'error';
    const msg = String(r.message || '').slice(0, 500);
    await sql`UPDATE stark_negative_changes SET status = ${status}, message = ${msg}, applied_at = ${status === 'applied' ? new Date().toISOString() : null}
      WHERE id = ${Number(r.id)} AND business = ${business}`;
    n++;
  }
  return n;
}

// Undo = a proposal to remove the negative again (also needs a Yes in the sheet).
export async function undoNegative(id: number, by: string, business?: string): Promise<NegativeChange> {
  const sql = db();
  await ensure(sql);
  const rows = (await sql`SELECT * FROM stark_negative_changes WHERE id = ${id}`) as any[];
  if (rows.length && business && rows[0].business !== business) throw new Error('Not found in this business');
  if (!rows.length) throw new Error('Negative not found');
  const c = toNeg(rows[0]);
  if (c.status !== 'applied' || c.op !== 'add') throw new Error('Only added negatives can be undone');
  const ins = (await sql`INSERT INTO stark_negative_changes (business, campaign, ad_group, text, match_type, op, reason, picked_by, undo_of)
    VALUES (${c.business}, ${c.campaign}, ${c.adGroup}, ${c.text}, ${c.matchType}, 'remove', ${'Undo of #' + c.id}, ${by}, ${c.id}) RETURNING *`) as any[];
  return toNeg(ins[0]);
}

export async function cancelNegative(id: number, business?: string): Promise<void> {
  const sql = db();
  await ensure(sql);
  if (business) await sql`DELETE FROM stark_negative_changes WHERE id = ${id} AND business = ${business} AND status IN ('queued', 'preview', 'error', 'skipped', 'rejected')`;
  else await sql`DELETE FROM stark_negative_changes WHERE id = ${id} AND status IN ('queued', 'preview', 'error', 'skipped', 'rejected')`;
}
