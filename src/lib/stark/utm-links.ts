// Links made with STARK's UTM builder. Kept so the team can look them up, and so STARK can check that a new
// campaign's sign-ups really reach BigQuery with its UTM a few days after launch.
import { neon } from '@neondatabase/serverless';
import type { BusinessKey } from './businesses';

export type UtmLink = {
  id: number; business: BusinessKey; channel: string; campaign: string; url: string; suffix: string;
  createdBy: string; createdAt: string;
};

let ready = false;
function db() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is missing in Vercel');
  return neon(process.env.DATABASE_URL);
}
async function ensure(sql: any) {
  if (ready) return;
  await sql`CREATE TABLE IF NOT EXISTS stark_utm_links (id bigserial PRIMARY KEY, business text NOT NULL, channel text NOT NULL,
    campaign text NOT NULL, url text NOT NULL, suffix text NOT NULL DEFAULT '', created_by text, created_at timestamptz NOT NULL DEFAULT now())`;
  ready = true;
}
const toLink = (r: any): UtmLink => ({
  id: Number(r.id), business: r.business, channel: r.channel, campaign: r.campaign, url: r.url, suffix: r.suffix || '',
  createdBy: r.created_by || '', createdAt: new Date(r.created_at).toISOString(),
});

export async function saveUtmLink(business: BusinessKey, x: { channel: string; campaign: string; url: string; suffix?: string }, by: string): Promise<UtmLink> {
  const campaign = String(x.campaign || '').trim(), url = String(x.url || '').trim();
  if (!campaign || !/^[A-Za-z0-9_\-/.']{3,120}$/.test(campaign)) throw new Error('Campaign name: 3–120 letters, digits, _ - / . only (no spaces)');
  if (!/^https:\/\/([a-z0-9-]+\.)*shiprocket\.(in|co|com)(\/|$|\?)/i.test(url)) throw new Error('The link must be an https:// Shiprocket page');
  const sql = db();
  await ensure(sql);
  const rows = (await sql`INSERT INTO stark_utm_links (business, channel, campaign, url, suffix, created_by)
    VALUES (${business}, ${String(x.channel || '').slice(0, 40)}, ${campaign}, ${url.slice(0, 1000)}, ${String(x.suffix || '').slice(0, 500)}, ${by}) RETURNING *`) as any[];
  return toLink(rows[0]);
}

export async function listUtmLinks(business: BusinessKey, limit = 100): Promise<UtmLink[]> {
  const sql = db();
  await ensure(sql);
  return ((await sql`SELECT * FROM stark_utm_links WHERE business = ${business} ORDER BY id DESC LIMIT ${limit}`) as any[]).map(toLink);
}
