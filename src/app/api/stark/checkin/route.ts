import { NextResponse } from 'next/server';
import { addCheckIn, checkInsAfter, cleanDevice, cleanName, deviceLabel } from '../../../../lib/stark/usage-log';

export const dynamic = 'force-dynamic';

// POST /api/stark/checkin  { name, business: 'lm'|'quick', page, device }  -> from the morning pop-up
export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const name = cleanName(body.name);
    const business = body.business === 'lm' ? 'lm' : 'quick';
    const row = await addCheckIn(name, business, body.page, cleanDevice(body.device), deviceLabel(req.headers.get('user-agent') || ''));
    return NextResponse.json({ ok: true, row });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || 'Could not save' }, { status: 400 });
  }
}

// GET /api/stark/checkin?after=<id>  (header x-stark-key)  -> new rows for the Google Sheet script
export async function GET(req: Request) {
  const key = process.env.STARK_INGEST_KEY;
  if (!key || key.length < 16 || req.headers.get('x-stark-key') !== key) return NextResponse.json({ error: 'Wrong or missing key' }, { status: 401 });
  const after = Math.max(0, Number(new URL(req.url).searchParams.get('after')) || 0);
  return NextResponse.json({ rows: await checkInsAfter(after) });
}
