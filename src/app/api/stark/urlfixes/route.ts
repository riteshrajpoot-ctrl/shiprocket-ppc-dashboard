import { NextResponse } from 'next/server';
import { businessByKey } from '../../../../lib/stark/businesses';
import { cancelUrlFix, listUrlFixes, queueUrlFixes } from '../../../../lib/stark/url-fixes';

export const dynamic = 'force-dynamic';

// GET  /api/stark/urlfixes?b=lm                       -> proposed URL fixes and their status
// POST /api/stark/urlfixes { b, by, fixes: [...] }    -> propose (they go to the Approvals sheet as U… rows)
// POST /api/stark/urlfixes { action: 'cancel', id, by }
export async function GET(req: Request) {
  const b = businessByKey(new URL(req.url).searchParams.get('b')).key;
  try { return NextResponse.json(await listUrlFixes(b)); } catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 500 }); }
}

export async function POST(req: Request) {
  let body: any;
  try { body = await req.json(); } catch { return NextResponse.json({ error: 'Body is not JSON' }, { status: 400 }); }
  const by = String(body?.by || '').trim().slice(0, 60);
  if (!by) return NextResponse.json({ error: 'Please add your name' }, { status: 400 });
  try {
    if (body?.action === 'cancel') { await cancelUrlFix(Number(body.id)); return NextResponse.json({ ok: true }); }
    const b = businessByKey(body?.b).key;
    const list = Array.isArray(body?.fixes) ? body.fixes.slice(0, 50) : [];
    if (!list.length) return NextResponse.json({ error: 'No fix selected' }, { status: 400 });
    return NextResponse.json(await queueUrlFixes(b, list, by));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
