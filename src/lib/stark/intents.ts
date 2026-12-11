// What a person searching wants, for each LM search term: decides whether a search may become a negative
// (low intent only) or is a potential keyword (high intent). Clear cases come from fixed rules agreed with the team;
// the rest are labelled by Claude once and stored, so each search is read only once.
import { neon } from '@neondatabase/serverless';
import type { BusinessKey } from './businesses';
import { askClaude, parseJson } from './claude';

import { INTENT_INFO, ruleIntent, type Intent, type TermIntent } from '../google/intent-rules';
export { INTENT_INFO, INTENT_KEYS, ruleIntent } from '../google/intent-rules';
export type { Intent, Relevance, TermIntent } from '../google/intent-rules';

function db() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is missing in Vercel');
  return neon(process.env.DATABASE_URL);
}
let ready = false;
async function ensure(sql: any) {
  if (ready) return;
  await sql`CREATE TABLE IF NOT EXISTS stark_term_intents (
    business text NOT NULL, term text NOT NULL, intent text NOT NULL, source text NOT NULL, why text,
    created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (business, term))`;
  ready = true;
}

export async function getIntents(business: BusinessKey): Promise<Record<string, TermIntent>> {
  const sql = db();
  await ensure(sql);
  const rows = (await sql`SELECT term, intent, source, why FROM stark_term_intents WHERE business = ${business}`) as any[];
  const out: Record<string, TermIntent> = {};
  rows.forEach((r) => {
    const intent = (INTENT_INFO[r.intent as Intent] ? r.intent : 'brand') as Intent;
    out[r.term] = { intent, relevance: INTENT_INFO[intent].relevance, source: r.source === 'rule' ? 'rule' : 'claude', why: r.why || '' };
  });
  return out;
}

async function save(business: BusinessKey, list: { term: string; t: TermIntent }[]) {
  if (!list.length) return;
  const sql = db();
  await ensure(sql);
  for (const x of list) {
    await sql`INSERT INTO stark_term_intents (business, term, intent, source, why) VALUES (${business}, ${x.term}, ${x.t.intent}, ${x.t.source}, ${x.t.why.slice(0, 200)})
      ON CONFLICT (business, term) DO UPDATE SET intent = EXCLUDED.intent, source = EXCLUDED.source, why = EXCLUDED.why, created_at = now()`;
  }
}

const SYSTEM = `You label Google search terms for Shiprocket's Google Ads (India).
Shiprocket (core product, "LM") is a shipping and courier platform for online sellers and businesses: one dashboard to ship with
many courier partners, COD, pickups, NDR/RTO tools, integrations with Shopify, Amazon, WooCommerce etc. The ads aim for seller sign-ups.
Give each search exactly one intent:
- seller_shipping: a seller or business looking for shipping, courier service, logistics or delivery partners, COD, ecommerce shipping, bulk/B2B courier, integrations, shipping software.
- price_comparison: courier charges, rates per kg, price calculators for sending, cheapest courier, comparing couriers.
- competitor: names another courier or shipping company (Delhivery, DTDC, Blue Dart, Porter, Borzo, Wefast...).
- brand: a Shiprocket search that isn't login, tracking or price (e.g. "shiprocket", "shiprocket website", "shiprocket cargo").
- personal_parcel: an individual sending a one-off parcel, document or gift (e.g. "send parcel to mumbai", "courier to usa from home").
- existing_user: logging in or using an account they already have.
- tracking: tracking a shipment or order.
- not_customer: jobs, franchise, information only, unrelated products, students.
When unsure between seller_shipping and personal_parcel, choose seller_shipping if business words appear (store, seller, business, ecommerce, bulk, COD, API), otherwise personal_parcel.
Reply with JSON only: {"labels": [{"i": 0, "intent": "seller_shipping", "why": "max 8 words"}]}`;

// Labels up to `max` of the given searches that have no label yet (biggest spend first). Returns how many it labelled.
export async function labelTerms(business: BusinessKey, terms: string[], known: Record<string, TermIntent>, max = 120): Promise<{ rules: number; claude: number }> {
  const todo = terms.filter((t) => !known[t]);
  const ruled: { term: string; t: TermIntent }[] = [];
  const rest: string[] = [];
  todo.forEach((t) => { const r = ruleIntent(t); if (r) ruled.push({ term: t, t: r }); else rest.push(t); });
  await save(business, ruled);
  const batch = rest.slice(0, max);
  if (!batch.length) return { rules: ruled.length, claude: 0 };
  const raw = await askClaude(SYSTEM, `Search terms:\n${JSON.stringify(batch.map((term, i) => ({ i, term })))}`, 6000);
  const parsed = parseJson<{ labels?: { i: number; intent: string; why?: string }[] }>(raw);
  const out: { term: string; t: TermIntent }[] = [];
  (parsed.labels || []).forEach((l) => {
    const term = batch[Number(l.i)];
    const intent = l.intent as Intent;
    if (!term || !INTENT_INFO[intent]) return;
    out.push({ term, t: { intent, relevance: INTENT_INFO[intent].relevance, source: 'claude', why: String(l.why || '').slice(0, 80) } });
  });
  await save(business, out);
  return { rules: ruled.length, claude: out.length };
}
