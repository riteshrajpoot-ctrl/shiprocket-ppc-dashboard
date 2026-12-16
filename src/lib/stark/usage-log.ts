// Daily check-ins: who opened STARK, for which business, and when. One row each time someone presses OK
// on the morning pop-up (once per person, per business, per day). A Google Apps Script copies new rows to the
// team's log sheet every few minutes (GET /api/stark/checkin?after=<id> with the x-stark-key header).
import { neon } from '@neondatabase/serverless';
import type { BusinessKey } from './businesses';

export type CheckIn = { id: number; name: string; business: BusinessKey; day: string; time: string; page: string; device: string; deviceLabel: string; at: string };

let ready = false;
function db() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is missing in Vercel');
  return neon(process.env.DATABASE_URL);
}
async function ensure(sql: any) {
  if (ready) return;
  await sql`CREATE TABLE IF NOT EXISTS stark_usage_log (id bigserial PRIMARY KEY, name text NOT NULL, business text NOT NULL,
    page text NOT NULL DEFAULT '', at timestamptz NOT NULL DEFAULT now())`;
  await sql`ALTER TABLE stark_usage_log ADD COLUMN IF NOT EXISTS device text NOT NULL DEFAULT ''`;
  await sql`ALTER TABLE stark_usage_log ADD COLUMN IF NOT EXISTS device_label text NOT NULL DEFAULT ''`;
  await sql`CREATE INDEX IF NOT EXISTS stark_usage_log_at ON stark_usage_log (at)`;
  ready = true;
}

// India time, worked out on the server so a wrong laptop clock can't change the log.
const IST = 'Asia/Kolkata';
const dayOf = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: IST, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const timeOf = (d: Date) => new Intl.DateTimeFormat('en-GB', { timeZone: IST, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(d);

const toRow = (r: any): CheckIn => {
  const at = new Date(r.at);
  return { id: Number(r.id), name: r.name, business: r.business, day: dayOf(at), time: timeOf(at), page: r.page || '', device: r.device || '', deviceLabel: r.device_label || '', at: at.toISOString() };
};

export function cleanName(v: unknown): string {
  const s = String(v || '').replace(/\s+/g, ' ').trim();
  if (s.length < 2 || s.length > 40 || !new RegExp("^[\\p{L}\\p{M} .'-]+$", 'u').test(s)) throw new Error('Please type your name (2–40 letters)');
  return s;
}

// Which computer/browser: a random id the browser keeps, plus "Chrome · Windows" read from the browser's user agent.
// Nothing else about the device is stored. The sheet asks for a one-time Yes the first time a name appears on a new device.
export function cleanDevice(v: unknown): string {
  const s = String(v || '');
  return /^[a-z0-9]{12,40}$/i.test(s) ? s.toLowerCase() : 'unknown';
}
export function deviceLabel(ua: string): string {
  const b = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const o = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iPhone/iPad' : /Mac OS X/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'Other';
  return `${b} · ${o}`;
}

export async function addCheckIn(name: string, business: BusinessKey, page: string, device: string, label: string): Promise<CheckIn> {
  const sql = db();
  await ensure(sql);
  const p = String(page || '').startsWith('/') ? String(page).slice(0, 120) : '';
  const rows = (await sql`INSERT INTO stark_usage_log (name, business, page, device, device_label)
    VALUES (${name}, ${business}, ${p}, ${device}, ${label.slice(0, 40)}) RETURNING *`) as any[];
  return toRow(rows[0]);
}

// New rows for the sheet, oldest first.
export async function checkInsAfter(afterId: number, limit = 500): Promise<CheckIn[]> {
  const sql = db();
  await ensure(sql);
  const rows = (await sql`SELECT * FROM stark_usage_log WHERE id > ${afterId} ORDER BY id LIMIT ${limit}`) as any[];
  return rows.map(toRow);
}
