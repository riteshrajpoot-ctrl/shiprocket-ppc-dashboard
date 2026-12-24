import { NextResponse } from 'next/server';
import { addCheckIn, checkInsAfter, cleanDevice, deviceAccess, deviceLabel, setDeviceDecisions } from '../../../../lib/stark/usage-log';
import { COOKIE, cookieOpts, endOfTodayIST, readToken, signToken } from '../../../../lib/auth-token';

// The person is whoever logged in on this browser (work email in the signed login cookie), never a typed name.
async function whoIsIt(req: Request): Promise<{ email: string; name: string }> {
  const m = (req.headers.get('cookie') || '').match(new RegExp('(?:^|;\\s*)' + COOKIE.pw + '=([^;]+)'));
  const t = await readToken(m ? decodeURIComponent(m[1]) : null, 'pw');
  if (!t || !t.n) throw new Error('Please sign in again with your work email');
  return { email: t.n, name: t.nm || t.n };
}

// Approved (or approval not switched on yet): give this browser today's pass, which the middleware checks on every page.
// The pass carries the panels this person may open (LM, Quick, Checkout); the middleware enforces them.
async function withPass(res: NextResponse, status: string, name: string, device: string, panels: string[]) {
  if (status === 'rejected') { res.cookies.set(COOKIE.pw, '', cookieOpts(0)); res.cookies.set(COOKIE.dev, '', cookieOpts(0)); }
  if (status === 'approved' && panels.length) {
    const exp = endOfTodayIST();
    res.cookies.set(COOKIE.dev, await signToken({ k: 'dev', n: name, d: device, p: panels.join(','), exp }), cookieOpts(Math.max(60, Math.floor((exp - Date.now()) / 1000))));
  }
  return res;
}

export const dynamic = 'force-dynamic';

const keyOk = (req: Request) => {
  const key = process.env.STARK_INGEST_KEY;
  return !!key && key.length >= 16 && req.headers.get('x-stark-key') === key;
};

// POST /api/stark/checkin  { business: 'lm'|'quick'|'checkout', page, device }  -> logged silently on the first visit each day (and per business).
// Answers with the computer's approval status: approved/open = come in; pending = wait for the admin; rejected = no.
export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const who = await whoIsIt(req);
    const business = body.business === 'lm' ? 'lm' : body.business === 'checkout' ? 'checkout' : 'quick';
    const device = cleanDevice(body.device);
    const row = await addCheckIn(who.name, who.email, business, body.page, device, deviceLabel(req.headers.get('user-agent') || ''));
    const { status, panels } = await deviceAccess(who.email, device);
    return withPass(NextResponse.json({ ok: true, row, status, panels }), status, who.email, device, panels);
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || 'Could not save' }, { status: 400 });
  }
}

// GET /api/stark/checkin?status=1&device=..  -> "Check again" from the waiting screen (no new log row).
// GET /api/stark/checkin?after=<id>  (header x-stark-key)  -> new rows for the Google Sheet script
export async function GET(req: Request) {
  const u = new URL(req.url);
  if (u.searchParams.get('status')) {
    try {
      const who = await whoIsIt(req), device = cleanDevice(u.searchParams.get('device'));
      const { status, panels } = await deviceAccess(who.email, device);
      return withPass(NextResponse.json({ status, panels }), status, who.email, device, panels);
    } catch (e: any) {
      return NextResponse.json({ error: e?.message || 'Could not check' }, { status: 400 });
    }
  }
  if (!keyOk(req)) return NextResponse.json({ error: 'Wrong or missing key' }, { status: 401 });
  const after = Math.max(0, Number(u.searchParams.get('after')) || 0);
  return NextResponse.json({ rows: await checkInsAfter(after) });
}

// PUT /api/stark/checkin  (header x-stark-key)  { decisions: [{ key: 'email|device', decision: 'Yes'|'No', at, panels }] }  -> from the sheet's Devices tab
export async function PUT(req: Request) {
  if (!keyOk(req)) return NextResponse.json({ error: 'Wrong or missing key' }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const saved = await setDeviceDecisions(Array.isArray(body.decisions) ? body.decisions : []);
  return NextResponse.json({ ok: true, saved });
}
