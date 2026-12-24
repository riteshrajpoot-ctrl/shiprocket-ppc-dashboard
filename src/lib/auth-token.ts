// Signed cookies for STARK access (works in middleware/edge and in API routes).
// 1) ppc_auth  = who this browser belongs to: name + work email given at login (30 days, no password)
// 2) stark_dev = this name on this computer is approved by the admin (until the end of today, India time),
//    so every person re-confirms daily and a "No" in the usage sheet locks them out by the next day at the latest.
export type Token = { k: 'pw' | 'dev'; n?: string; nm?: string; d?: string; p?: string; exp: number };   // n = work email, nm = name, p = panels (dev pass)

function secret(): string {
  const s = process.env.STARK_SESSION_SECRET || (process.env.STARK_INGEST_KEY ? process.env.STARK_INGEST_KEY + '|session' : '');
  if (!s) throw new Error('STARK_INGEST_KEY (or STARK_SESSION_SECRET) is missing in Vercel');
  return s;
}
const enc = new TextEncoder();
const b64u = (bytes: Uint8Array) => btoa(String.fromCharCode(...Array.from(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s: string) => { const b = atob(s.replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(b, (c) => c.charCodeAt(0)); };

async function hmac(data: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret()), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64u(new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(data))));
}

export async function signToken(t: Token): Promise<string> {
  const body = b64u(enc.encode(JSON.stringify(t)));
  return `${body}.${await hmac(body)}`;
}

export async function readToken(v: string | undefined | null, kind: Token['k']): Promise<Token | null> {
  try {
    if (!v || v.indexOf('.') < 0) return null;
    const [body, sig] = v.split('.');
    if ((await hmac(body)) !== sig) return null;
    const t = JSON.parse(new TextDecoder().decode(unb64u(body))) as Token;
    return t.k === kind && t.exp > Date.now() ? t : null;
  } catch { return null; }
}

// End of today in India (IST = UTC+5:30), plus 3 hours so a late-night session isn't cut mid-work.
export function endOfTodayIST(): number {
  const now = Date.now(), ist = now + 5.5 * 3600e3;
  const d = new Date(ist); d.setUTCHours(24, 0, 0, 0);
  return d.getTime() - 5.5 * 3600e3 + 3 * 3600e3;
}

// dev renamed 23 Dec so day passes handed out before the lock ("open") stop working at once.
export const COOKIE = { pw: 'ppc_auth', dev: 'stark_dev2' };
export const cookieOpts = (maxAgeSec: number) => ({ httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax' as const, maxAge: maxAgeSec, path: '/' });

// Panels (23 Dec): which parts of STARK a person may open. Picked per person + computer in the Devices tab:
// "All" | "LM + Quick" | "Checkout" | "LM" | "Quick". Stored and carried as a comma list, e.g. "lm,quick".
export const PANELS = ['lm', 'quick', 'checkout'] as const;
export function parsePanels(v: string | null | undefined): string[] {
  const t = String(v || '').toLowerCase();
  if (!t.trim()) return [];
  if (/\ball\b/.test(t)) return [...PANELS];
  return PANELS.filter((k) => new RegExp('\\b' + k + '\\b').test(t));
}
