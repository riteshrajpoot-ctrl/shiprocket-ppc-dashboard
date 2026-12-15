// STARK 2.0 · LM · history that outlives the 35-day window the Google Ads script sends.
// On every run (ingest) STARK keeps:
//   - daily spend, impressions, clicks and sign-ups per campaign and per ad group (stark_lm_daily)
//   - a weekly check of every live negative: what its search still cost in the last 7 days (stark_negative_checks)
// so savings and before/after comparisons work for "all time" and any custom dates.
import { neon } from '@neondatabase/serverless';
import type { BusinessKey } from './businesses';
import { LM_SIGNUP_ACTION, type Tabs } from '../google/lm';
import type { NegativeChange } from './negatives';

export type DailyRow = { day: string; campaign: string; adGroup: string; channel: string; cost: number; impressions: number; clicks: number; signups: number };
export type NegCheck = { negId: number; endDay: string; cost: number };

const n = (v: any) => { const x = Number(v); return isFinite(x) ? x : 0; };
const s = (v: any) => (v === null || v === undefined ? '' : String(v));
const low = (v: any) => s(v).trim().toLowerCase();

function db() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is missing in Vercel');
  return neon(process.env.DATABASE_URL);
}
let ready = false;
async function ensure(sql: any) {
  if (ready) return;
  await sql`CREATE TABLE IF NOT EXISTS stark_lm_daily (
    business text NOT NULL, day date NOT NULL, campaign text NOT NULL, ad_group text NOT NULL DEFAULT '', channel text NOT NULL DEFAULT '',
    cost numeric NOT NULL DEFAULT 0, impressions numeric NOT NULL DEFAULT 0, clicks numeric NOT NULL DEFAULT 0, signups numeric NOT NULL DEFAULT 0,
    PRIMARY KEY (business, day, campaign, ad_group))`;
  await sql`CREATE TABLE IF NOT EXISTS stark_negative_checks (
    neg_id bigint NOT NULL, end_day date NOT NULL, cost numeric NOT NULL, PRIMARY KEY (neg_id, end_day))`;
  ready = true;
}

function phraseIn(term: string, phrase: string): boolean {
  return (' ' + term.split(/\s+/).join(' ') + ' ').indexOf(' ' + phrase.split(/\s+/).join(' ') + ' ') >= 0;
}

// Called by the ingest route after each LM run. Re-sent days overwrite older values (Google updates recent days).
export async function saveLmHistory(business: BusinessKey, tabs: Tabs, negs: NegativeChange[], signupAction: string = LM_SIGNUP_ACTION): Promise<{ days: number; checks: number }> {
  const sql = db();
  await ensure(sql);
  const t = (k: string) => tabs[k] || [];
  const isSignup = (a: any) => low(a) === low(signupAction);
  const rows: Record<string, DailyRow> = {};
  const row = (day: string, campaign: string, adGroup: string, channel: string) => {
    const k = day + '\u0001' + campaign + '\u0001' + adGroup;
    return rows[k] || (rows[k] = { day, campaign, adGroup, channel, cost: 0, impressions: 0, clicks: 0, signups: 0 });
  };
  t('campaigns_daily').forEach((r) => { const x = row(s(r.date).slice(0, 10), s(r.campaign), '', s(r.channel)); x.cost += n(r.cost); x.impressions += n(r.impressions); x.clicks += n(r.clicks); });
  t('conversions_daily').forEach((r) => { if (isSignup(r.conversion_action)) { const x = rows[s(r.date).slice(0, 10) + '\u0001' + s(r.campaign) + '\u0001']; if (x) x.signups += n(r.conversions); } });
  t('adgroups_daily').forEach((r) => { const x = row(s(r.date).slice(0, 10), s(r.campaign), s(r.ad_group), ''); x.cost += n(r.cost); x.impressions += n(r.impressions); x.clicks += n(r.clicks); });
  t('adgroup_conversions_daily').forEach((r) => { if (isSignup(r.conversion_action)) { const x = rows[s(r.date).slice(0, 10) + '\u0001' + s(r.campaign) + '\u0001' + s(r.ad_group)]; if (x) x.signups += n(r.conversions); } });

  const list = Object.keys(rows).map((k) => rows[k]).filter((r) => r.day);
  for (let i = 0; i < list.length; i += 2000) {
    const part = list.slice(i, i + 2000);
    await sql`INSERT INTO stark_lm_daily (business, day, campaign, ad_group, channel, cost, impressions, clicks, signups)
      SELECT ${business}, d::date, c, g, ch, co, im, cl, su
      FROM unnest(${part.map((r) => r.day)}::text[], ${part.map((r) => r.campaign)}::text[], ${part.map((r) => r.adGroup)}::text[], ${part.map((r) => r.channel)}::text[],
        ${part.map((r) => r.cost)}::float8[], ${part.map((r) => r.impressions)}::float8[], ${part.map((r) => r.clicks)}::float8[], ${part.map((r) => r.signups)}::float8[])
        AS x(d, c, g, ch, co, im, cl, su)
      ON CONFLICT (business, day, campaign, ad_group) DO UPDATE SET channel = CASE WHEN EXCLUDED.channel <> '' THEN EXCLUDED.channel ELSE stark_lm_daily.channel END,
        cost = EXCLUDED.cost, impressions = EXCLUDED.impressions, clicks = EXCLUDED.clicks, signups = EXCLUDED.signups`;
  }

  // Weekly check of each live negative: its search's cost in the last 7 days of this run.
  let checks = 0;
  const recent = t('search_terms_7d');
  const days = t('campaigns_daily').map((r) => s(r.date).slice(0, 10)).filter(Boolean).sort();
  const endDay = days.length ? days[days.length - 1] : '';
  if (recent.length && endDay) {
    const live = negs.filter((x) => x.op === 'add' && x.status === 'applied' && x.appliedAt);
    const ids: number[] = [], costs: number[] = [];
    live.forEach((x) => {
      let cost = 0;
      recent.forEach((r) => {
        if (s(r.campaign) !== x.campaign || (x.adGroup && s(r.ad_group) !== x.adGroup)) return;
        const term = low(r.search_term);
        if (x.matchType === 'PHRASE' ? phraseIn(term, x.text) : term === x.text) cost += n(r.cost);
      });
      ids.push(x.id); costs.push(cost);
    });
    if (ids.length) {
      await sql`INSERT INTO stark_negative_checks (neg_id, end_day, cost)
        SELECT i, ${endDay}::date, c FROM unnest(${ids}::bigint[], ${costs}::float8[]) AS x(i, c)
        ON CONFLICT (neg_id, end_day) DO UPDATE SET cost = EXCLUDED.cost`;
      checks = ids.length;
    }
  }
  return { days: list.length, checks };
}

export async function getDaily(business: BusinessKey, from: string, to: string, adGroups = false): Promise<DailyRow[]> {
  const sql = db();
  await ensure(sql);
  const rows = (adGroups
    ? await sql`SELECT day::text AS day, campaign, ad_group, channel, cost, impressions, clicks, signups FROM stark_lm_daily WHERE business = ${business} AND day BETWEEN ${from}::date AND ${to}::date AND ad_group <> ''`
    : await sql`SELECT day::text AS day, campaign, ad_group, channel, cost, impressions, clicks, signups FROM stark_lm_daily WHERE business = ${business} AND day BETWEEN ${from}::date AND ${to}::date AND ad_group = ''`) as any[];
  return rows.map((r) => ({ day: String(r.day).slice(0, 10), campaign: r.campaign, adGroup: r.ad_group, channel: r.channel, cost: n(r.cost), impressions: n(r.impressions), clicks: n(r.clicks), signups: n(r.signups) }));
}

export async function historyRange(business: BusinessKey): Promise<{ first: string; last: string } | null> {
  const sql = db();
  await ensure(sql);
  const r = (await sql`SELECT min(day)::text AS first, max(day)::text AS last FROM stark_lm_daily WHERE business = ${business} AND ad_group = ''`) as any[];
  return r.length && r[0].first ? { first: String(r[0].first).slice(0, 10), last: String(r[0].last).slice(0, 10) } : null;
}

export async function getNegChecks(ids: number[]): Promise<NegCheck[]> {
  if (!ids.length) return [];
  const sql = db();
  await ensure(sql);
  const rows = (await sql`SELECT neg_id, end_day::text AS end_day, cost FROM stark_negative_checks WHERE neg_id = ANY(${ids}::bigint[])`) as any[];
  return rows.map((r) => ({ negId: Number(r.neg_id), endDay: String(r.end_day).slice(0, 10), cost: n(r.cost) }));
}
