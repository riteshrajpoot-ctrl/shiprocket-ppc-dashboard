// Keyword Planner data (Google Ads API, pulled weekly by n8n): 12 months of search volume, competition and the
// top-of-page bid range advertisers pay, for our keywords, gap searches, competitor names and new keyword ideas.
import { neon } from '@neondatabase/serverless';
import type { BusinessKey } from './businesses';

export type KwTrend = {
  keyword: string; kind: 'kw' | 'idea'; avg: number; months: [string, number][]; competition: string; compIndex: number | null;
  lowBid: number | null; highBid: number | null; avgCpc: number | null;
};

let ready = false;
function db() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is missing in Vercel');
  return neon(process.env.DATABASE_URL);
}
async function ensure(sql: any) {
  if (ready) return;
  await sql`CREATE TABLE IF NOT EXISTS stark_keyword_trends (business text NOT NULL, kind text NOT NULL, keyword text NOT NULL,
    avg_monthly bigint, months jsonb, competition text, comp_index int, low_bid numeric, high_bid numeric, avg_cpc numeric,
    fetched_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (business, kind, keyword))`;
  ready = true;
}

const MONTHS = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'];
const micros = (v: any) => (v === undefined || v === null || v === '' ? null : Math.round(Number(v) / 10000) / 100);

// One result of generateKeywordHistoricalMetrics (keywordMetrics) or generateKeywordIdeas (keywordIdeaMetrics).
function parse(r: any, kind: 'kw' | 'idea'): KwTrend | null {
  const keyword = String(r?.text || '').trim().toLowerCase();
  const m = r?.keywordMetrics || r?.keywordIdeaMetrics;
  if (!keyword || !m) return null;
  const months: [string, number][] = (m.monthlySearchVolumes || []).map((x: any) => {
    const mi = typeof x.month === 'number' ? x.month - 1 : MONTHS.indexOf(String(x.month)) ;
    return [`${x.year}-${String(mi + 1).padStart(2, '0')}`, Number(x.monthlySearches) || 0] as [string, number];
  }).filter((x: [string, number]) => /^\d{4}-\d{2}$/.test(x[0])).sort((a: [string, number], b: [string, number]) => (a[0] < b[0] ? -1 : 1));
  return {
    keyword, kind, avg: Number(m.avgMonthlySearches) || 0, months, competition: String(m.competition || ''),
    compIndex: m.competitionIndex === undefined ? null : Number(m.competitionIndex),
    lowBid: micros(m.lowTopOfPageBidMicros), highBid: micros(m.highTopOfPageBidMicros), avgCpc: micros(m.averageCpcMicros),
  };
}

export async function saveKeywordTrends(business: BusinessKey, historical: any[], ideas: any[]): Promise<{ saved: number }> {
  const list = [...(historical || []).map((r) => parse(r, 'kw')), ...(ideas || []).map((r) => parse(r, 'idea'))].filter(Boolean) as KwTrend[];
  if (!list.length) return { saved: 0 };
  const sql = db();
  await ensure(sql);
  await sql`DELETE FROM stark_keyword_trends WHERE business = ${business}`;
  for (let i = 0; i < list.length; i += 500) {
    const part = list.slice(i, i + 500);
    await sql`INSERT INTO stark_keyword_trends (business, kind, keyword, avg_monthly, months, competition, comp_index, low_bid, high_bid, avg_cpc)
      SELECT ${business}, k, w, a, m::jsonb, c, ci, lb, hb, ac FROM unnest(
        ${part.map((x) => x.kind)}::text[], ${part.map((x) => x.keyword)}::text[], ${part.map((x) => x.avg)}::bigint[],
        ${part.map((x) => JSON.stringify(x.months))}::text[], ${part.map((x) => x.competition)}::text[], ${part.map((x) => x.compIndex)}::int[],
        ${part.map((x) => x.lowBid)}::numeric[], ${part.map((x) => x.highBid)}::numeric[], ${part.map((x) => x.avgCpc)}::numeric[]
      ) AS u(k, w, a, m, c, ci, lb, hb, ac)
      ON CONFLICT (business, kind, keyword) DO NOTHING`;
  }
  return { saved: list.length };
}

export async function getKeywordTrends(business: BusinessKey): Promise<{ list: KwTrend[]; fetchedAt: string | null }> {
  if (!process.env.DATABASE_URL) return { list: [], fetchedAt: null };
  const sql = db();
  await ensure(sql);
  const rows = (await sql`SELECT * FROM stark_keyword_trends WHERE business = ${business}`) as any[];
  return {
    fetchedAt: rows.length ? new Date(rows[0].fetched_at).toISOString() : null,
    list: rows.map((r) => ({
      keyword: r.keyword, kind: r.kind, avg: Number(r.avg_monthly) || 0, months: Array.isArray(r.months) ? r.months : [], competition: r.competition || '',
      compIndex: r.comp_index === null ? null : Number(r.comp_index), lowBid: r.low_bid === null ? null : Number(r.low_bid),
      highBid: r.high_bid === null ? null : Number(r.high_bid), avgCpc: r.avg_cpc === null ? null : Number(r.avg_cpc),
    })),
  };
}
