import { NextResponse } from 'next/server';
import { revalidateTag } from 'next/cache';

export const dynamic = 'force-dynamic';

// The Refresh button: throws away STARK's saved calculations so the page is rebuilt from the latest data
// (Google Ads, BigQuery, Keyword Planner, competitor tracker). Doesn't fetch anything new from Google itself.
export function POST() {
  ['google-gap', 'competitor-intelligence', 'creative-fatigue'].forEach((t) => revalidateTag(t));
  return NextResponse.json({ ok: true, at: new Date().toISOString() });
}
