// Search intent: types, labels and the fixed rules (no database, so the analysis can use it anywhere).
export type Intent = 'seller_shipping' | 'price_comparison' | 'competitor' | 'brand' | 'personal_parcel' | 'existing_user' | 'tracking' | 'not_customer';
export type Relevance = 'high' | 'medium' | 'low';
export type TermIntent = { intent: Intent; relevance: Relevance; source: 'rule' | 'claude'; why: string };

// Relevance follows from the intent (agreed 11 Dec 2026). Change here to re-rank a whole group.
// signupsCount: false where a sign-up isn't a real customer (buyers tracking a parcel, existing users logging in, job
// seekers): they never do a first recharge, so their sign-ups don't protect the search from being blocked (agreed 11 Dec 2026).
export const INTENT_INFO: Record<Intent, { label: string; relevance: Relevance; about: string; signupsCount: boolean }> = {
  seller_shipping: { label: 'Seller / business shipping', relevance: 'high', about: 'Online sellers and businesses looking for shipping, courier partners, COD, integrations.', signupsCount: true },
  price_comparison: { label: 'Courier price & comparison', relevance: 'high', about: 'Charges, rates, cheapest courier, comparisons (incl. “shiprocket courier charges”).', signupsCount: true },
  competitor: { label: 'Competitor', relevance: 'high', about: 'Searches naming another courier or shipping platform.', signupsCount: true },
  brand: { label: 'Shiprocket brand (other)', relevance: 'medium', about: 'Shiprocket searches that aren’t login, tracking or price.', signupsCount: true },
  personal_parcel: { label: 'Personal parcel', relevance: 'medium', about: 'Individuals sending a one-off parcel or document.', signupsCount: true },
  existing_user: { label: 'Existing users (login)', relevance: 'low', about: 'People logging in to an account they already have. Their sign-ups are existing users, not new sellers.', signupsCount: false },
  tracking: { label: 'Parcel tracking', relevance: 'low', about: 'Buyers tracking a parcel. Some sign up to track it, but they never do a first recharge, so their sign-ups don’t count.', signupsCount: false },
  not_customer: { label: 'Not a customer', relevance: 'low', about: 'Jobs, franchise, information only, unrelated products. Their sign-ups aren’t sellers.', signupsCount: false },
};
export const INTENT_KEYS = Object.keys(INTENT_INFO) as Intent[];

const COMPETITOR = /\b(delhivery|dtdc|blue ?dart|ekart|shadowfax|xpressbees|porter|nimbus ?post|shipway|ithink|shipdelight|ship delight|pickrr|clickpost|india ?post|speed ?post|professional courier|trackon|ecom express|dunzo|borzo|we ?fast|smartr|shypmax|easyship|shiprazor|vamaship|eshipz|zipship|goswift|gati|safexpress)\b/;
const BRAND = /\bship ?rocket\b|shiprokt|shiproket/;

// Fixed rules first: these never go to Claude.
export function ruleIntent(term: string): TermIntent | null {
  // "fast track" is a courier name, not parcel tracking.
  const t = term.toLowerCase().replace(/\bfast ?track\b/g, 'fasttrack');
  const mk = (intent: Intent, why: string): TermIntent => ({ intent, relevance: INTENT_INFO[intent].relevance, source: 'rule', why });
  if (/\b(jobs?|vacanc\w*|hiring|careers?|salary|naukri|recruit\w*|franchise|delivery boy|work from home|part time)\b/.test(t)) return mk('not_customer', 'job or franchise search');
  if (/\b(log ?in|sign ?in|signin)\b/.test(t)) return mk('existing_user', 'login search');
  if (/\b(track|tracking|awb|status|where is my)\b/.test(t)) return mk('tracking', 'tracking search');
  if (/\b(meaning|what is|wikipedia|definition|pdf|ppt)\b/.test(t)) return mk('not_customer', 'information only');
  if (BRAND.test(t) && /\b(charges?|rates?|price|prices|pricing|cost|plans?|fees?)\b/.test(t)) return mk('price_comparison', 'Shiprocket price search');
  if (COMPETITOR.test(t) && !BRAND.test(t)) return mk('competitor', 'names a competitor');
  return null;
}

