// Ad-group check: before STARK recommends moving budget between campaigns, it looks inside each campaign for
// duplicate ad groups (same ads competing with each other), money leaks and ad groups too small to learn.
// Pure functions, ES5-safe. First orders are Google's count here (Branch reports campaigns only).
import { isFirstOrder, isInstall, isPartner, type Tabs } from './insights';

export type AdGroupVerdict = 'Best' | 'Keep' | 'Pause: duplicate' | 'Pause: money leak' | 'Remove: barely delivering';
export type AdGroupRow = {
  name: string; spend: number; share: number; share14: number; installs: number; firstOrders: number; costPerFirstOrder: number | null;
  verdict: AdGroupVerdict; why: string; sharedWith: string | null; sharedPct: number | null; sharedItems: string[];
};
export type CampaignAdGroups = {
  campaign: string; avgCost: number | null; groups: AdGroupRow[]; issues: number; summary: string;
  freedSpend: number; extraFirstOrders: number; costAfter: number | null;
  actionable: boolean; // only true when the fixes are estimated to add first orders
};

export const ADGROUP_RULES = { duplicateShare: 0.6, minAssetsToCompare: 3, barelyShare: 0.05, leakMultiple: 2, leakMinSpend: 1000, bestRatio: 0.75, bestMinFo: 3, evidenceFo: 3 };

const n = (v: unknown) => Number(v) || 0;
const day = (v: unknown) => String(v || '').slice(0, 10);
const inr = (v: number) => '₹' + Math.round(v).toLocaleString('en-IN');

export function analyseAdGroups(tabs: Tabs, weekStart: string, weekEnd: string): Record<string, CampaignAdGroups> {
  const R = ADGROUP_RULES;
  const daily = tabs.adgroups_daily || [];
  if (!daily.length) return {};
  type G = { spend: number; spend14: number; installs: number; fo: number; enabled: boolean };
  const camps: Record<string, Record<string, G>> = {};
  const get = (c: string, g: string) => ((camps[c] = camps[c] || {})[g] = (camps[c] || {})[g] || { spend: 0, spend14: 0, installs: 0, fo: 0, enabled: true });
  const inW = (d: string) => d >= weekStart && d <= weekEnd;

  daily.forEach((r) => {
    const g = get(String(r.campaign), String(r.ad_group));
    if (String(r.status) && String(r.status) !== 'ENABLED') g.enabled = false;
    g.spend14 += n(r.cost);
    if (inW(day(r.date))) g.spend += n(r.cost);
  });
  (tabs.adgroup_conversions_daily || []).forEach((r) => {
    const a = String(r.conversion_action || '');
    if (!inW(day(r.date)) || isPartner(a)) return;
    const c = camps[String(r.campaign)];
    const g = c && c[String(r.ad_group)];
    if (!g) return;
    if (isInstall(a)) g.installs += n(r.conversions);
    if (isFirstOrder(a)) g.fo += n(r.all_conversions);
  });

  // Live assets per ad group, to spot ad groups carrying the same ads.
  const assets: Record<string, Record<string, { id: string; type: string; text: string }>> = {};
  (tabs.assets_30d || []).forEach((a) => {
    if (String(a.enabled) !== 'yes') return;
    const k = String(a.campaign) + '||' + String(a.ad_group);
    (assets[k] = assets[k] || {})[String(a.asset_id)] = { id: String(a.asset_id), type: String(a.asset_type), text: String(a.text_or_title || '') };
  });

  const out: Record<string, CampaignAdGroups> = {};
  Object.keys(camps).forEach((campaign) => {
    const groups = camps[campaign];
    const names = Object.keys(groups).filter((g) => groups[g].enabled && groups[g].spend14 > 0);
    if (!names.length) return;
    const spend = names.reduce((t, g) => t + groups[g].spend, 0);
    const spend14 = names.reduce((t, g) => t + groups[g].spend14, 0);
    const fo = names.reduce((t, g) => t + groups[g].fo, 0);
    const avg = fo ? spend / fo : null;

    const rows: AdGroupRow[] = names.map((g) => {
      const x = groups[g];
      return {
        name: g, spend: Math.round(x.spend), share: spend ? Math.round((x.spend / spend) * 1000) / 10 : 0,
        share14: spend14 ? Math.round((x.spend14 / spend14) * 1000) / 10 : 0,
        installs: Math.round(x.installs), firstOrders: Math.round(x.fo), costPerFirstOrder: x.fo ? Math.round(x.spend / x.fo) : null,
        verdict: 'Keep', why: avg ? 'Around the campaign average.' : 'No first orders in this campaign yet.', sharedWith: null, sharedPct: null, sharedItems: [],
      };
    });
    const byName: Record<string, AdGroupRow> = {};
    rows.forEach((r) => { byName[r.name] = r; });
    const costOf = (r: AdGroupRow) => (r.costPerFirstOrder === null ? Infinity : r.costPerFirstOrder);

    // 1) Duplicates: two ad groups sharing most of their ads. The costlier one is paused.
    for (let i = 0; i < rows.length; i++) {
      for (let j = i + 1; j < rows.length; j++) {
        const A = assets[campaign + '||' + rows[i].name] || {}, B = assets[campaign + '||' + rows[j].name] || {};
        const a = Object.keys(A), b = Object.keys(B);
        if (a.length < R.minAssetsToCompare || b.length < R.minAssetsToCompare) continue;
        const shared = a.filter((id) => !!B[id]);
        const pct = shared.length / Math.min(a.length, b.length);
        if (pct < R.duplicateShare) continue;
        // Which twin to keep: on cost when both have enough first orders to judge, otherwise the one doing more volume.
        const enough = rows[i].firstOrders >= R.evidenceFo && rows[j].firstOrders >= R.evidenceFo;
        const iWins = enough ? costOf(rows[i]) <= costOf(rows[j])
          : rows[i].firstOrders !== rows[j].firstOrders ? rows[i].firstOrders > rows[j].firstOrders : rows[i].spend >= rows[j].spend;
        const winner = iWins ? rows[i] : rows[j];
        const loser = iWins ? rows[j] : rows[i];
        if (loser.verdict === 'Pause: duplicate' || loser.sharedWith) continue;
        const texts = shared.map((id) => A[id]).filter((x) => x.type === 'TEXT' && x.text).slice(0, 3).map((x) => `“${x.text}”`);
        const imgs = shared.filter((id) => A[id].type === 'IMAGE').length, vids = shared.filter((id) => A[id].type === 'YOUTUBE_VIDEO').length;
        if (imgs) texts.push(`${imgs} image${imgs > 1 ? 's' : ''}`);
        if (vids) texts.push(`${vids} video${vids > 1 ? 's' : ''}`);
        loser.sharedWith = winner.name;
        loser.sharedPct = Math.round(pct * 100);
        loser.sharedItems = texts;
        (winner as any)._keptTwin = true;
        const costly = loser.firstOrders === 0 || (avg !== null && loser.costPerFirstOrder !== null && loser.costPerFirstOrder >= avg);
        const prices = loser.costPerFirstOrder !== null && winner.costPerFirstOrder !== null ? ` (${inr(loser.costPerFirstOrder)} vs ${inr(winner.costPerFirstOrder)} per first order)` : '';
        if (costly) {
          loser.verdict = 'Pause: duplicate';
          loser.why = `Shares ${loser.sharedPct}% of its ads with ${winner.name}, so they bid against each other${prices}. Keep ${winner.name}.`;
        } else {
          loser.why = `Shares ${loser.sharedPct}% of its ads with ${winner.name}${prices}, but it still performs at or below the campaign average. Don’t pause it now; merge the two when you next refresh the ads.`;
        }
      }
    }

    // 2) Money leaks, 3) too small to learn, 4) the best ad group.
    rows.forEach((r) => {
      if (r.verdict !== 'Keep') return;
      if (r.sharedWith) return; // efficient duplicate: keeps its "merge later" note
      if (avg !== null && ((r.firstOrders === 0 && r.spend >= avg) || (r.costPerFirstOrder !== null && r.costPerFirstOrder >= R.leakMultiple * avg && r.spend >= R.leakMinSpend))) {
        r.verdict = 'Pause: money leak';
        r.why = r.firstOrders === 0 ? `${inr(r.spend)} in 7 days with no first orders.` : `${inr(r.costPerFirstOrder as number)} per first order: ${Math.round(((r.costPerFirstOrder as number) / avg) * 10) / 10}× the campaign average.`;
        return;
      }
      if (rows.length > 1 && r.share14 < R.barelyShare * 100 && !(r as any)._keptTwin) {
        const efficient = avg !== null && r.costPerFirstOrder !== null && r.costPerFirstOrder < avg;
        if (efficient) {
          r.why = `Small (${r.share14}% of spend over 14 days) but cheaper than the campaign average: Google may be under-serving it. Leave it running.`;
          return;
        }
        r.verdict = 'Remove: barely delivering';
        r.why = `${r.share14}% of the campaign’s spend over 14 days${r.firstOrders ? ', at or above the campaign’s average cost' : ' with no first orders'}: too small to learn, and it spreads the budget thin.`;
        return;
      }
      if (avg !== null && r.costPerFirstOrder !== null && r.firstOrders >= R.bestMinFo && r.costPerFirstOrder <= R.bestRatio * avg) {
        r.verdict = 'Best';
        r.why = `${Math.round((r.costPerFirstOrder / avg) * 100) / 100}× the campaign average. Pausing weak siblings sends it more budget.`;
        return;
      }
      if (avg !== null && r.costPerFirstOrder !== null) {
        const ratio = Math.round((r.costPerFirstOrder / avg) * 10) / 10;
        r.why = ratio >= 1.5 ? `${ratio}× the campaign average: costly, watch it next week.` : `${ratio}× the campaign average.`;
      }
    });

    // Estimated effect of the fixes: freed spend moves to the remaining ad groups at their cost per first order.
    const flagged = rows.filter((r) => r.verdict.indexOf('Pause') === 0 || r.verdict.indexOf('Remove') === 0);
    const keepers = rows.filter((r) => flagged.indexOf(r) < 0);
    const keepSpend = keepers.reduce((t, r) => t + r.spend, 0), keepFo = keepers.reduce((t, r) => t + r.firstOrders, 0);
    const freed = flagged.reduce((t, r) => t + r.spend, 0);
    const lostFo = flagged.reduce((t, r) => t + r.firstOrders, 0);
    const extra = keepFo && freed ? Math.round(freed / (keepSpend / keepFo) - lostFo) : 0;
    const issues = flagged.length;
    const kinds: string[] = [];
    const dup = flagged.filter((r) => r.verdict === 'Pause: duplicate').length, leak = flagged.filter((r) => r.verdict === 'Pause: money leak').length, small = flagged.filter((r) => r.verdict.indexOf('Remove') === 0).length;
    if (dup) kinds.push(`${dup} duplicate`);
    if (leak) kinds.push(`${leak} money leak`);
    if (small) kinds.push(`${small} barely delivering`);
    const order: AdGroupVerdict[] = ['Pause: duplicate', 'Pause: money leak', 'Remove: barely delivering', 'Best', 'Keep'];
    rows.sort((a, b) => order.indexOf(a.verdict) - order.indexOf(b.verdict) || b.spend - a.spend);
    // Worth acting on: at least +3 first orders a week, or a campaign at least 5% cheaper per first order.
    const costAfterEst = fo + extra > 0 && extra > 0 ? spend / (fo + extra) : null;
    const cheaper = avg !== null && costAfterEst !== null ? (avg - costAfterEst) / avg : 0;
    const actionable = issues > 0 && extra > 0 && (extra >= 3 || cheaper >= 0.05);
    // Not worth acting on: show the flags as notes, not as Pause/Remove instructions.
    if (!actionable) flagged.forEach((r) => { r.verdict = 'Keep'; r.why = `Minor: ${r.why} Worth tidying up, but it won’t move results much.`; });
    rows.forEach((r) => { delete (r as any)._keptTwin; });
    out[campaign] = {
      campaign, avgCost: avg === null ? null : Math.round(avg), groups: rows, issues: actionable ? issues : 0, actionable,
      summary: !issues ? 'OK' : actionable ? `${issues} issue${issues > 1 ? 's' : ''}: ${kinds.join(', ')}` : `OK · minor tidy-up (${kinds.join(', ')})`,
      freedSpend: Math.round(freed), extraFirstOrders: extra,
      costAfter: fo + extra > 0 && extra > 0 ? Math.round(spend / (fo + extra)) : null,
    };
  });
  return out;
}
