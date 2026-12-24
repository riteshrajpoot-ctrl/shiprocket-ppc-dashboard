import { NextResponse } from 'next/server';
import { businessByKey } from '../../../../lib/stark/businesses';
import { cancelChange, listChanges, queueChanges, undoChange, type ChangeInput } from '../../../../lib/stark/changes';
import { getGoogleSnapshot } from '../../../../lib/google';
import { rateLmAssets } from '../../../../lib/google/lm';

export const dynamic = 'force-dynamic';

// GET  /api/stark/changes?b=quick                       -> recent ad-copy changes and their status
// POST /api/stark/changes { b, by, changes: [...] }     -> queue changes for the "STARK apply" script
// POST /api/stark/changes { action: 'undo'|'cancel', id, by }
export async function GET(req: Request) {
  const b = businessByKey(new URL(req.url).searchParams.get('b')).key;
  try { return NextResponse.json(await listChanges(b)); } catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 500 }); }
}

export async function POST(req: Request) {
  let body: any;
  try { body = await req.json(); } catch { return NextResponse.json({ error: 'Body is not JSON' }, { status: 400 }); }
  const by = String(body?.by || '').trim().slice(0, 60);
  if (!by) return NextResponse.json({ error: 'Please add your name' }, { status: 400 });
  try {
    if (body?.action === 'undo') return NextResponse.json(await undoChange(Number(body.id), by, businessByKey(body?.b).key));
    if (body?.action === 'cancel') { await cancelChange(Number(body.id), businessByKey(body?.b).key); return NextResponse.json({ ok: true }); }
    const b = businessByKey(body?.b).key;
    const list = Array.isArray(body?.changes) ? body.changes.slice(0, 100) : [];
    if (!list.length) return NextResponse.json({ error: 'No changes to apply' }, { status: 400 });
    // LM: save each old line's last-30-day results now, so its CTR and sign-up rate can be compared with the new line later.
    if (b === 'lm' || b === 'checkout') {
      try {
        const snap = await getGoogleSnapshot(b);
        if (snap) {
          const rated = rateLmAssets(snap.tabs);
          (list as ChangeInput[]).forEach((c) => {
            const a = rated.filter((x) => x.campaign === c.campaign && x.adGroup === c.adGroup && x.text.trim().toLowerCase() === String(c.oldText || '').trim().toLowerCase())[0];
            if (a) c.baseline = { impressions: a.impressions, clicks: a.clicks, conversions: a.conversions, days: 30 };
          });
        }
      } catch (e) { /* the change still goes through without a baseline */ }
    }
    return NextResponse.json(await queueChanges(b, list, by));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
