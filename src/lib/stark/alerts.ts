// Open issues and their emails. An issue is one "family" (the alert key without its date, e.g. "signup-drop"), so the
// same break on the next day stays one issue instead of a new alert. For each check, STARK answers:
//   new      → email "STARK alert" (once, when the issue starts)
//   still    → email "still broken" reminder, at most once a day while it stays open
//   resolved → email "Fixed": the issue was open and this check no longer finds it
// Two sources resolve separately: "daily" (full data export, twice a day) and "live" (hourly sign-up check).
import { neon } from '@neondatabase/serverless';
import { unstable_noStore as noStore } from 'next/cache';
import type { BusinessKey } from './businesses';
import type { LmAlert } from '../google/lm-alerts';

export type AlertSource = 'daily' | 'live';
export type ResolvedAlert = LmAlert & { openedAt: string; resolvedAt: string; fixedDetail: string };
export type AlertResult = { new: LmAlert[]; still: LmAlert[]; resolved: ResolvedAlert[]; open: number };

const REMIND_MS = 24 * 3600 * 1000;
// "signup-drop|2026-12-17" → "signup-drop"; "camp-zero|SR_X|2026-12-17" → "camp-zero|SR_X"; others stay as they are.
export const familyOf = (key: string) => String(key).replace(/\|\d{4}-\d{2}-\d{2}$/, '');

let ready = false;
async function ensure(sql: any) {
  if (ready) return;
  await sql`CREATE TABLE IF NOT EXISTS stark_alerts (business text NOT NULL, key text NOT NULL, severity text, title text, detail text,
    first_seen timestamptz NOT NULL DEFAULT now(), last_seen timestamptz NOT NULL DEFAULT now(), last_sent timestamptz, PRIMARY KEY (business, key))`;
  // Rows from before families existed get state 'old' and are never reported as fixed.
  await sql`ALTER TABLE stark_alerts ADD COLUMN IF NOT EXISTS state text NOT NULL DEFAULT 'old'`;
  await sql`ALTER TABLE stark_alerts ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'daily'`;
  await sql`ALTER TABLE stark_alerts ADD COLUMN IF NOT EXISTS resolved_at timestamptz`;
  ready = true;
}

// evaluated = false: this check couldn't judge (e.g. too few sign-ups at night), so nothing is marked fixed.
export async function markAlerts(business: BusinessKey, alerts: LmAlert[], source: AlertSource = 'daily', evaluated = true, fixedDetail = ''): Promise<AlertResult> {
  if (!process.env.DATABASE_URL) return { new: [], still: [], resolved: [], open: alerts.length };
  noStore();
  const sql = neon(process.env.DATABASE_URL, { fetchOptions: { cache: 'no-store' } });
  await ensure(sql);
  const out: AlertResult = { new: [], still: [], resolved: [], open: alerts.length };
  const seen: string[] = [];
  for (const a of alerts) {
    const fam = familyOf(a.key);
    if (seen.indexOf(fam) >= 0) continue;
    seen.push(fam);
    const rows = (await sql`SELECT state, last_sent FROM stark_alerts WHERE business = ${business} AND key = ${fam}`) as any[];
    const isOpen = rows.length && rows[0].state === 'open';
    if (!isOpen) {
      await sql`INSERT INTO stark_alerts (business, key, severity, title, detail, first_seen, last_seen, last_sent, state, source, resolved_at)
        VALUES (${business}, ${fam}, ${a.severity}, ${a.title}, ${a.detail}, now(), now(), now(), 'open', ${source}, null)
        ON CONFLICT (business, key) DO UPDATE SET severity = EXCLUDED.severity, title = EXCLUDED.title, detail = EXCLUDED.detail,
          first_seen = now(), last_seen = now(), last_sent = now(), state = 'open', source = EXCLUDED.source, resolved_at = null`;
      out.new.push(a);
    } else {
      const sent = rows[0].last_sent ? new Date(rows[0].last_sent).getTime() : 0;
      const due = Date.now() - sent > REMIND_MS - 3600 * 1000;   // daily reminder (an hour of slack for the schedule)
      await sql`UPDATE stark_alerts SET severity = ${a.severity}, title = ${a.title}, detail = ${a.detail}, last_seen = now(),
        last_sent = CASE WHEN ${due} THEN now() ELSE last_sent END WHERE business = ${business} AND key = ${fam}`;
      if (due) out.still.push(a);
    }
  }
  if (evaluated) {
    const open = (await sql`SELECT key, severity, title, detail, first_seen FROM stark_alerts
      WHERE business = ${business} AND source = ${source} AND state = 'open'`) as any[];
    for (const r of open) {
      if (seen.indexOf(r.key) >= 0) continue;
      await sql`UPDATE stark_alerts SET state = 'resolved', resolved_at = now() WHERE business = ${business} AND key = ${r.key}`;
      out.resolved.push({ key: r.key, severity: r.severity, section: 'tracking', title: r.title, detail: r.detail,
        openedAt: new Date(r.first_seen).toISOString(), resolvedAt: new Date().toISOString(), fixedDetail } as ResolvedAlert);
    }
  }
  return out;
}
