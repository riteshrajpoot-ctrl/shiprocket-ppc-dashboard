import { NextResponse } from 'next/server';
import { businessByKey } from '../../../../lib/stark/businesses';
import { cancelNegative, listNegatives, queueNegatives, undoNegative } from '../../../../lib/stark/negatives';

export const dynamic = 'force-dynamic';

// GET  /api/stark/negatives?b=lm                          -> proposed negatives and their status
// POST /api/stark/negatives { b, by, negatives: [...] }   -> propose negatives (they go to the Approvals sheet)
// POST /api/stark/negatives { action: 'undo'|'cancel', id, by }
export async function GET(req: Request) {
  const b = businessByKey(new URL(req.url).searchParams.get('b')).key;
  try { return NextResponse.json(await listNegatives(b)); } catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 500 }); }
}

export async function POST(req: Request) {
  let body: any;
  try { body = await req.json(); } catch { return NextResponse.json({ error: 'Body is not JSON' }, { status: 400 }); }
  const by = String(body?.by || '').trim().slice(0, 60);
  if (!by) return NextResponse.json({ error: 'Please add your name' }, { status: 400 });
  try {
    if (body?.action === 'undo') return NextResponse.json(await undoNegative(Number(body.id), by, businessByKey(body?.b).key));
    if (body?.action === 'cancel') { await cancelNegative(Number(body.id), businessByKey(body?.b).key); return NextResponse.json({ ok: true }); }
    const b = businessByKey(body?.b).key;
    const list = Array.isArray(body?.negatives) ? body.negatives.slice(0, 300) : [];
    if (!list.length) return NextResponse.json({ error: 'No negatives selected' }, { status: 400 });
    return NextResponse.json(await queueNegatives(b, list, by));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
