import { NextResponse } from 'next/server';
import { businessByKey } from '../../../../lib/stark/businesses';
import { cancelKeywordAdd, listKeywordAdds, queueKeywordAdds } from '../../../../lib/stark/keyword-adds';

export const dynamic = 'force-dynamic';

// GET  /api/stark/keywords?b=lm                           -> proposed keywords and their status
// POST /api/stark/keywords { b, by, keywords: [...] }     -> propose exact keywords (they go to the approval sheet)
// POST /api/stark/keywords { action: 'cancel', id, by }
export async function GET(req: Request) {
  const b = businessByKey(new URL(req.url).searchParams.get('b')).key;
  try { return NextResponse.json(await listKeywordAdds(b)); } catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 500 }); }
}

export async function POST(req: Request) {
  let body: any;
  try { body = await req.json(); } catch { return NextResponse.json({ error: 'Body is not JSON' }, { status: 400 }); }
  const by = String(body?.by || '').trim().slice(0, 60);
  if (!by) return NextResponse.json({ error: 'Please add your name' }, { status: 400 });
  try {
    if (body?.action === 'cancel') { await cancelKeywordAdd(Number(body.id)); return NextResponse.json({ ok: true }); }
    const b = businessByKey(body?.b).key;
    const list = Array.isArray(body?.keywords) ? body.keywords.slice(0, 100) : [];
    if (!list.length) return NextResponse.json({ error: 'No keywords selected' }, { status: 400 });
    return NextResponse.json(await queueKeywordAdds(b, list, by));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
