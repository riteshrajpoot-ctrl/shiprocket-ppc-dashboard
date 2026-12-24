// Claude rewrites the Low-rated headlines and descriptions of Shiprocket LM's Search ads (responsive search ads).
// Low/Best come from STARK's own rating (sign-ups per impression vs the rest of the ad group), because Google
// no longer rates single lines through its API. Same safety rules as Quick: approved offers only, checked before shown.
import type { Tabs } from '../google/insights';
import { rateLmAssets, LM_SIGNUP_ACTION, type LmAsset } from '../google/lm';
import { askClaude, parseJson } from './claude';
import { allowedNumbers, unapprovedNumbers, type GroupSummary, type RewriteItem, type RewriteOption, type RewriteResult } from './rewrite';
import type { Offer } from './offers';

const LIMIT = { Headline: 30, Description: 90 } as const;
const fieldOf = (f: string): 'Headline' | 'Description' => (f === 'DESCRIPTION' ? 'Description' : 'Headline');

// Competitor names may not appear in Shiprocket's ad text (trademark policy and brand safety).
const COMPETITORS = /\b(delhivery|dtdc|blue ?dart|ekart|shadowfax|xpressbees|porter|nimbus ?post|shipway|ithink|shipdelight|pickrr|clickpost|india ?post|speed ?post|trackon|ecom express|dunzo|borzo|we ?fast|smartr|shypmax|amazon|flipkart|meesho)\b/i;

export function listLmGroups(tabs: Tabs): GroupSummary[] {
  const g: Record<string, GroupSummary> = {};
  rateLmAssets(tabs).forEach((a) => {
    const k = a.campaign + '|' + a.adGroup;
    const x = g[k] || (g[k] = { campaign: a.campaign, adGroup: a.adGroup, lowText: 0, strongText: 0, lowImpressions: 0 });
    if (a.rating === 'Low') { x.lowText++; x.lowImpressions += a.impressions; }
    if (a.rating === 'Best' || a.rating === 'Good') x.strongText++;
  });
  return Object.keys(g).map((k) => g[k]).filter((x) => x.lowText > 0).sort((a, b) => b.lowImpressions - a.lowImpressions);
}

const SYSTEM = `You are a performance copywriter for Shiprocket's Google Search ads in India.
Shiprocket is a shipping and courier platform for online sellers and small businesses: one dashboard to ship with many courier partners,
COD, pickups, tracking, NDR/RTO tools. The ads aim for sign-ups.
Rewrite each LOW line (a responsive search ad headline or description that brings far fewer sign-ups than the other lines in its ad group).

Rules:
- Give 2 or 3 options for every LOW line, each with a different angle (price, speed, coverage, ease, proof, offer, the searcher's intent).
- Headlines: at most 30 characters. Descriptions: at most 90 characters. Count carefully, including spaces and symbols.
- Match the ad group's KEYWORDS: people searching those words should see their words or meaning in the line.
- Prices, discounts, numbers, courier counts, pin-code counts and any specific claim may ONLY come from APPROVED_OFFERS, using the same numbers. List the offer id in offer_ids when you use one.
- Never invent numbers, guarantees or superlatives (lowest, cheapest, best, #1, fastest) unless an approved offer says so.
- Never name a competitor or another company (Delhivery, Blue Dart, DTDC, Amazon, Meesho, etc.).
- Learn from the STRONG lines (Best and Good in the same ad group): what they lead with, their length and tone. Don't copy them word for word.
- Write "Shiprocket" exactly like that. Use plain, clear English; Title Case for headlines is fine.
Reply with JSON only, no other text:
{"findings": "one or two plain sentences on why these lines are Low", "rewrites": [{"asset_id": "...", "options": [{"text": "...", "why": "short reason", "offer_ids": [1]}]}]}`;

export async function generateLmRewrites(tabs: Tabs, campaign: string, adGroup: string, offers: Offer[], signupAction: string = LM_SIGNUP_ACTION): Promise<RewriteResult> {
  const all = rateLmAssets(tabs);
  const inGroup = all.filter((a) => a.campaign === campaign && a.adGroup === adGroup);
  const low = inGroup.filter((a) => a.rating === 'Low').sort((a, b) => b.impressions - a.impressions).slice(0, 15);
  if (!low.length) throw new Error('This ad group has no Low lines');
  const strong = inGroup.filter((a) => a.rating === 'Best' || a.rating === 'Good').sort((a, b) => (b.ratio || 0) - (a.ratio || 0)).slice(0, 15);
  const extra: LmAsset[] = strong.length >= 5 ? [] : all.filter((a) => a.rating === 'Best' && a.adGroup !== adGroup).sort((a, b) => b.impressions - a.impressions).slice(0, 8);
  // The ad group's biggest keywords, so the new lines speak to what people search.
  const keywords = (tabs['keywords_30d'] || []).filter((k) => String(k.campaign) === campaign && String(k.ad_group) === adGroup)
    .sort((a, b) => (Number(b.cost) || 0) - (Number(a.cost) || 0)).slice(0, 12).map((k) => String(k.keyword));

  const input = {
    campaign, ad_group: adGroup, goal: `sign-ups (${signupAction})`,
    keywords,
    approved_offers: offers.map((o) => ({ id: o.id, claim: o.claim, conditions: o.conditions })),
    strong_in_this_ad_group: strong.map((a) => ({ field: fieldOf(a.field), text: a.text, rating: a.rating, vs_ad_group: a.ratio === null ? null : Math.round(a.ratio * 100) + '%' })),
    best_elsewhere_in_account: extra.map((a) => ({ field: fieldOf(a.field), text: a.text })),
    low_to_rewrite: low.map((a) => ({ asset_id: a.id, field: fieldOf(a.field), text: a.text, impressions: a.impressions, vs_ad_group: a.ratio === null ? null : Math.round(a.ratio * 100) + '%' })),
  };
  const raw = await askClaude(SYSTEM, `APPROVED_OFFERS, keywords and ad lines:\n${JSON.stringify(input, null, 1)}`, 4000);
  const parsed = parseJson<{ findings?: string; rewrites?: { asset_id: string; options: { text: string; why: string; offer_ids?: number[] }[] }[] }>(raw);

  const ok = allowedNumbers(offers);
  const existing: Record<string, boolean> = {};
  inGroup.forEach((a) => { existing[a.text.trim().toLowerCase()] = true; });
  const usedAcross: Record<string, boolean> = {};
  const items: RewriteItem[] = low.map((a) => {
    const field = fieldOf(a.field);
    const r = (parsed.rewrites || []).filter((x) => String(x.asset_id) === a.id)[0];
    let removed = 0;
    const options: RewriteOption[] = [];
    ((r && r.options) || []).forEach((o) => {
      const text = String(o.text || '').trim();
      if (!text || text.length > LIMIT[field] || existing[text.toLowerCase()] || usedAcross[text.toLowerCase()]
        || unapprovedNumbers(text, ok).length || COMPETITORS.test(text)) { removed++; return; }
      if (options.length < 3) usedAcross[text.toLowerCase()] = true;
      options.push({ text, why: String(o.why || '').slice(0, 140), offerIds: (o.offer_ids || []).filter((id) => offers.some((x) => x.id === id)) });
    });
    return { assetId: a.id, field, current: a.text, impressions: a.impressions, conversions: Math.round(a.conversions), options: options.slice(0, 3), removed };
  });
  return { campaign, adGroup, findings: String(parsed.findings || '').slice(0, 400), items, createdAt: new Date().toISOString() };
}
