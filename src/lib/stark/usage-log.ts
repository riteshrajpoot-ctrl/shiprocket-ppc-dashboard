import { parsePanels } from '../auth-token';
// Daily check-ins: who opened STARK, for which business, and when. One row each time someone presses OK
// on the morning pop-up (once per person, per business, per day). A Google Apps Script copies new rows to the
// team's log sheet every few minutes (GET /api/stark/checkin?after=<id> with the x-stark-key header).
import { neon } from '@neondatabase/serverless';
import type { BusinessKey } from './businesses';

export type CheckIn = { id: number; name: string; email: string; business: BusinessKey; day: string; time: string; page: string; device: string; deviceLabel: string; at: string };

let ready = false;
function db() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is missing in Vercel');
  return neon(process.env.DATABASE_URL, { fetchOptions: { cache: 'no-store' } });   // approval answers must be live
}
async function ensure(sql: any) {
  if (ready) return;
  await sql`CREATE TABLE IF NOT EXISTS stark_usage_log (id bigserial PRIMARY KEY, name text NOT NULL, business text NOT NULL,
    page text NOT NULL DEFAULT '', at timestamptz NOT NULL DEFAULT now())`;
  await sql`ALTER TABLE stark_usage_log ADD COLUMN IF NOT EXISTS device text NOT NULL DEFAULT ''`;
  await sql`ALTER TABLE stark_usage_log ADD COLUMN IF NOT EXISTS device_label text NOT NULL DEFAULT ''`;
  await sql`ALTER TABLE stark_usage_log ADD COLUMN IF NOT EXISTS email text NOT NULL DEFAULT ''`;
  await sql`CREATE INDEX IF NOT EXISTS stark_usage_log_at ON stark_usage_log (at)`;
  ready = true;
}

// India time, worked out on the server so a wrong laptop clock can't change the log.
const IST = 'Asia/Kolkata';
const dayOf = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: IST, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const timeOf = (d: Date) => new Intl.DateTimeFormat('en-GB', { timeZone: IST, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(d);

const toRow = (r: any): CheckIn => {
  const at = new Date(r.at);
  return { id: Number(r.id), name: r.name, email: r.email || '', business: r.business, day: dayOf(at), time: timeOf(at), page: r.page || '', device: r.device || '', deviceLabel: r.device_label || '', at: at.toISOString() };
};

// Login id = work email. Allowed domains come from STARK_EMAIL_DOMAINS (comma list), default Shiprocket's.
export function cleanEmail(v: unknown): string {
  const s = String(v || '').trim().toLowerCase();
  if (s.length > 80 || !/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(s)) throw new Error('Please enter your work email');
  const domains = String(process.env.STARK_EMAIL_DOMAINS || 'shiprocket.com,shiprocket.in').toLowerCase().split(',').map((d) => d.trim()).filter(Boolean);
  if (!domains.some((d) => s.endsWith('@' + d))) throw new Error(`Use your ${domains.map((d) => '@' + d).join(' or ')} email`);
  return s;
}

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

export async function addCheckIn(name: string, email: string, business: BusinessKey, page: string, device: string, label: string): Promise<CheckIn> {
  const sql = db();
  await ensure(sql);
  const p = String(page || '').startsWith('/') ? String(page).slice(0, 120) : '';
  const rows = (await sql`INSERT INTO stark_usage_log (name, email, business, page, device, device_label)
    VALUES (${name}, ${email}, ${business}, ${p}, ${device}, ${label.slice(0, 40)}) RETURNING *`) as any[];
  return toRow(rows[0]);
}

// New rows for the sheet, oldest first.
export async function checkInsAfter(afterId: number, limit = 500): Promise<CheckIn[]> {
  const sql = db();
  await ensure(sql);
  const rows = (await sql`SELECT * FROM stark_usage_log WHERE id > ${afterId} ORDER BY id LIMIT ${limit}`) as any[];
  return rows.map(toRow);
}

// ---------- new-computer approval ----------
// The admin answers "Is it really them?" in the Devices tab of the usage sheet; the sheet script sends each Yes/No here,
// with the date it was typed. STARK lets an email in on a computer only with a Yes from the last 30 days; after that
// the sheet asks again. Until the sheet has sent its first answer nobody is held (an old sheet script can't lock anyone out).
export const APPROVAL_DAYS = 30;
export type DeviceStatus = 'open' | 'approved' | 'pending' | 'rejected';
const devKey = (name: string, device: string) => `${name.toLowerCase()}|${device || 'unknown'}`;

async function ensureDev(sql: any) {
  await sql`CREATE TABLE IF NOT EXISTS stark_device_ok (key text PRIMARY KEY, status text NOT NULL, at timestamptz NOT NULL DEFAULT now())`;
  await sql`ALTER TABLE stark_device_ok ADD COLUMN IF NOT EXISTS panels text`;
}

export async function deviceStatus(name: string, device: string): Promise<DeviceStatus> {
  return (await deviceAccess(name, device)).status;
}

// Status plus the panels this email + computer may open. A Yes with no panel picked = waiting ("pick a panel").
// Rows saved before panels existed (panels NULL) keep LM + Quick, which is what they could open then.
export async function deviceAccess(name: string, device: string): Promise<{ status: DeviceStatus; panels: string[] }> {
  const sql = db();
  await ensureDev(sql);
  // 23 Dec (Ritesh): nobody gets in until the admin picks Yes in the Devices tab, not even before the first Yes.
  const rows = (await sql`SELECT status, at, panels FROM stark_device_ok WHERE key = ${devKey(name, device)}`) as any[];
  if (!rows.length) return { status: 'pending', panels: [] };
  if (rows[0].status !== 'yes') return { status: 'rejected', panels: [] };
  if (Date.now() - new Date(rows[0].at).getTime() > APPROVAL_DAYS * 86400e3) return { status: 'pending', panels: [] };
  const panels = rows[0].panels === null || rows[0].panels === undefined ? ['lm', 'quick'] : parsePanels(rows[0].panels);
  return panels.length ? { status: 'approved', panels } : { status: 'pending', panels: [] };
}

// From the sheet script: [{ key: "ritesh@shiprocket.com|ab12…", decision: "Yes" | "No", at: "2026-12-18T10:00:00Z" }]. Blank answers are skipped.
export async function setDeviceDecisions(list: { key: string; decision: string; at?: string; panels?: string }[]): Promise<number> {
  const sql = db();
  await ensureDev(sql);
  let n = 0;
  for (const x of list.slice(0, 2000)) {
    const key = String(x.key || '').toLowerCase().slice(0, 140);
    const d = String(x.decision || '').trim().toLowerCase();
    if (!/^[^|]{2,80}\|[a-z0-9]{3,40}$/.test(key) || (d !== 'yes' && d !== 'no')) continue;
    // When the admin typed it (sheet's "Approved on"); never later than now, so a typo can't stretch the 30 days.
    const t = Date.parse(String(x.at || ''));
    const at = new Date(isNaN(t) ? Date.now() : Math.min(t, Date.now())).toISOString();
    // panels: sent by sheet script v4.3+ ("" = none picked yet). Older scripts send nothing: keep what is stored.
    if (x.panels === undefined) await sql`INSERT INTO stark_device_ok (key, status, at) VALUES (${key}, ${d}, ${at}) ON CONFLICT (key) DO UPDATE SET status = ${d}, at = ${at}`;
    else { const pn = parsePanels(String(x.panels)).join(','); await sql`INSERT INTO stark_device_ok (key, status, at, panels) VALUES (${key}, ${d}, ${at}, ${pn}) ON CONFLICT (key) DO UPDATE SET status = ${d}, at = ${at}, panels = ${pn}`; }
    n++;
  }
  return n;
}
