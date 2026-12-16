import { NextResponse } from 'next/server';
import { businessByKey } from '../../../../lib/stark/businesses';
import { listUtmLinks, saveUtmLink } from '../../../../lib/stark/utm-links';

export const dynamic = 'force-dynamic';

// GET  /api/stark/utm-links?b=lm             -> links made with the UTM builder
// POST /api/stark/utm-links { b, by, link }  -> save one
export async function GET(req: Request) {
  const b = businessByKey(new URL(req.url).searchParams.get('b')).key;
  try { return NextResponse.json(await listUtmLinks(b)); } catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 500 }); }
}

export async function POST(req: Request) {
  let body: any;
  try { body = await req.json(); } catch { return NextResponse.json({ error: 'Body is not JSON' }, { status: 400 }); }
  const by = String(body?.by || '').trim().slice(0, 60);
  if (!by) return NextResponse.json({ error: 'Please add your name' }, { status: 400 });
  try { return NextResponse.json(await saveUtmLink(businessByKey(body?.b).key, body?.link || {}, by)); }
  catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 400 }); }
}
