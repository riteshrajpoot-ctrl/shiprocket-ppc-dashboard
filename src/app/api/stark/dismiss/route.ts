import { NextResponse } from 'next/server';
import { businessByKey } from '../../../../lib/stark/businesses';
import { dismiss, listDismissed, undoDismiss } from '../../../../lib/stark/dismissed';

export const dynamic = 'force-dynamic';

// GET ?b=lm -> hidden ideas · POST { b, kind, key, label, reason, by } -> hide · DELETE ?b=lm&id=12 -> undo
export async function GET(req: Request) {
  const b = businessByKey(new URL(req.url).searchParams.get('b')).key;
  try { return NextResponse.json({ items: await listDismissed(b) }); } catch (e: any) { return NextResponse.json({ error: e.message }, { status: 500 }); }
}
export async function POST(req: Request) {
  try {
    const x = await req.json();
    await dismiss(businessByKey(x.b).key, { kind: String(x.kind), key: String(x.key), label: String(x.label || ''), reason: String(x.reason), by: String(x.by || '') });
    return NextResponse.json({ ok: true });
  } catch (e: any) { return NextResponse.json({ error: e.message || 'Could not save' }, { status: 400 }); }
}
export async function DELETE(req: Request) {
  const u = new URL(req.url);
  try { await undoDismiss(businessByKey(u.searchParams.get('b')).key, Number(u.searchParams.get('id')) || 0); return NextResponse.json({ ok: true }); }
  catch (e: any) { return NextResponse.json({ error: e.message }, { status: 400 }); }
}
