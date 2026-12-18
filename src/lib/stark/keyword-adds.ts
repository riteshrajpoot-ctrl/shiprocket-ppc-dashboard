// New keywords proposed from STARK (Opportunities → Missing keywords) and added by the "STARK apply" Google Ads script.
// Same rule as negatives and ad copy: STARK only proposes. The script copies each one into the sheet tab
// "Keywords to add" (IDs K…); it is added as an EXACT keyword, at the ad group's default bid, only after a Yes there.
import { neon } from '@neondatabase/serverless';
import { unstable_noStore as noStore } from 'next/cache';
import type { BusinessKey } from './businesses';
import type { ChangeStatus } from './changes';
import { cleanKeyword } from './negatives';

export type KeywordAdd = {
  id: number; business: BusinessKey; campaign: string; adGroup: string; keyword: string; reason: string;
  estCpf: number | null; pickedBy: string; createdAt: string; status: ChangeStatus; message: string; appliedAt: string | null;
};
export type KeywordAddInput = { campaign: string; adGroup: string; keyword: string; reason?: string; estCpf?: number | null };

function db() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is missing in Vercel');
  noStore();   // status reads must be live
  return neon(process.env.DATABASE_URL, { fetchOptions: { cache: 'no-store' } });
}
let ready = false;
async function ensure(sql: any) {
  if (ready) return;
  await sql`CREATE TABLE IF NOT EXISTS stark_keyword_adds (
    id bigserial PRIMARY KEY, business text NOT NULL, campaign text NOT NULL, ad_group text NOT NULL, keyword text NOT NULL,
    reason text, est_cpf numeric, picked_by text, created_at timestamptz NOT NULL DEFAULT now(),
    status text NOT NULL DEFAULT 'queued', message text, applied_at timestamptz)`;
  ready = true;
}
const toAdd = (r: any): KeywordAdd => ({
  id: Number(r.id), business: r.business, campaign: r.campaign, adGroup: r.ad_group, keyword: r.keyword, reason: r.reason || '',
  estCpf: r.est_cpf === null || r.est_cpf === undefined ? null : Number(r.est_cpf), pickedBy: r.picked_by || '',
  createdAt: new Date(r.created_at).toISOString(), status: r.status, message: r.message || '',
  appliedAt: r.applied_at ? new Date(r.applied_at).toISOString() : null,
});

export async function queueKeywordAdds(business: BusinessKey, list: KeywordAddInput[], by: string): Promise<KeywordAdd[]> {
  const sql = db();
  await ensure(sql);
  const out: KeywordAdd[] = [];
  for (const x of list) {
    const keyword = cleanKeyword(x.keyword);
    const campaign = String(x.campaign || '').trim(), adGroup = String(x.adGroup || '').trim();
    if (!campaign || !adGroup || !keyword) continue;
    if (keyword.length > 80 || keyword.split(' ').length > 10) throw new Error(`“${keyword}” is too long for a keyword (max 10 words, 80 characters)`);
    // Not twice in the same ad group while it waits or after it was added.
    const dup = (await sql`SELECT id FROM stark_keyword_adds WHERE business = ${business} AND campaign = ${campaign} AND ad_group = ${adGroup}
      AND keyword = ${keyword} AND status IN ('queued', 'awaiting', 'preview', 'applied')`) as any[];
    if (dup.length) continue;
    const est = x.estCpf === null || x.estCpf === undefined || !isFinite(Number(x.estCpf)) ? null : Math.round(Number(x.estCpf));
    const rows = (await sql`INSERT INTO stark_keyword_adds (business, campaign, ad_group, keyword, reason, est_cpf, picked_by)
      VALUES (${business}, ${campaign}, ${adGroup}, ${keyword}, ${String(x.reason || '').slice(0, 300)}, ${est}, ${by}) RETURNING *`) as any[];
    out.push(toAdd(rows[0]));
  }
  return out;
}

export async function listKeywordAdds(business: BusinessKey, limit = 300): Promise<KeywordAdd[]> {
  const sql = db();
  await ensure(sql);
  return ((await sql`SELECT * FROM stark_keyword_adds WHERE business = ${business} ORDER BY id DESC LIMIT ${limit}`) as any[]).map(toAdd);
}

// For the script: proposals to copy into the sheet.
export async function pendingKeywordAdds(business: BusinessKey, max = 200): Promise<KeywordAdd[]> {
  const sql = db();
  await ensure(sql);
  return ((await sql`SELECT * FROM stark_keyword_adds WHERE business = ${business} AND status IN ('queued', 'preview') ORDER BY id LIMIT ${max}`) as any[]).map(toAdd);
}

export async function recordKeywordAddResults(business: BusinessKey, results: { id: number; status: ChangeStatus; message?: string }[]): Promise<number> {
  const sql = db();
  await ensure(sql);
  let n = 0;
  for (const r of results) {
    const status = ['awaiting', 'preview', 'applied', 'rejected', 'skipped', 'error'].indexOf(r.status) >= 0 ? r.status : 'error';
    await sql`UPDATE stark_keyword_adds SET status = ${status}, message = ${String(r.message || '').slice(0, 500)},
      applied_at = ${status === 'applied' ? new Date().toISOString() : null} WHERE id = ${Number(r.id)} AND business = ${business}`;
    n++;
  }
  return n;
}

export async function cancelKeywordAdd(id: number): Promise<void> {
  const sql = db();
  await ensure(sql);
  await sql`DELETE FROM stark_keyword_adds WHERE id = ${id} AND status IN ('queued', 'preview', 'error', 'skipped', 'rejected')`;
}
