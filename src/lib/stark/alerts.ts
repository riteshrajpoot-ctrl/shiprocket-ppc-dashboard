// Remembers which alerts were already emailed, so each one goes out at most once a day (the data script runs twice).
import { neon } from '@neondatabase/serverless';
import type { BusinessKey } from './businesses';
import type { LmAlert } from '../google/lm-alerts';

let ready = false;
export async function markAlerts(business: BusinessKey, alerts: LmAlert[]): Promise<{ new: LmAlert[]; open: number }> {
  if (!process.env.DATABASE_URL) return { new: [], open: alerts.length };
  const sql = neon(process.env.DATABASE_URL);
  if (!ready) {
    await sql`CREATE TABLE IF NOT EXISTS stark_alerts (business text NOT NULL, key text NOT NULL, severity text, title text, detail text,
      first_seen timestamptz NOT NULL DEFAULT now(), last_seen timestamptz NOT NULL DEFAULT now(), last_sent timestamptz, PRIMARY KEY (business, key))`;
    ready = true;
  }
  const fresh: LmAlert[] = [];
  for (const a of alerts) {
    const rows = (await sql`SELECT last_sent FROM stark_alerts WHERE business = ${business} AND key = ${a.key}`) as any[];
    const sent = rows.length && rows[0].last_sent ? new Date(rows[0].last_sent).getTime() : 0;
    const due = Date.now() - sent > 20 * 3600 * 1000;
    await sql`INSERT INTO stark_alerts (business, key, severity, title, detail, last_sent)
      VALUES (${business}, ${a.key}, ${a.severity}, ${a.title}, ${a.detail}, ${due ? new Date().toISOString() : null})
      ON CONFLICT (business, key) DO UPDATE SET severity = EXCLUDED.severity, title = EXCLUDED.title, detail = EXCLUDED.detail,
        last_seen = now(), last_sent = CASE WHEN ${due} THEN now() ELSE stark_alerts.last_sent END`;
    if (due) fresh.push(a);
  }
  return { new: fresh, open: alerts.length };
}
