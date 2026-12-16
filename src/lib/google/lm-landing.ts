// Landing page analysis for Shiprocket LM (Google Search): which pages each campaign sends people to, how many sign
// up on each, whether the UTMs are right, whether the page loads and keeps the UTM, and what to change.
// Fixes STARK can make itself (UTM parameters, moving ads to another page) are proposed for approval (U… rows).
import type { LmAnalysis, LmCampaign, Group } from './lm';
import type { UrlFixInput } from '../stark/url-fixes';

type Tabs = Record<string, any[]>;
const s = (v: any) => (v === null || v === undefined ? '' : String(v));
const n = (v: any) => { const x = Number(v); return isFinite(x) ? x : 0; };
const inr = (v: number) => '₹' + Math.round(v).toLocaleString('en-IN');
const pct = (v: number) => (v * 100).toFixed(1) + '%';

export const SIGNUP_PAGE = 'https://app.shiprocket.in/newlogin';
export type PageType = 'App sign-up page' | 'Website home' | 'Website page' | 'Other site';
export type Severity = 'bad' | 'warn' | 'info';
export type PageHealth = {
  status: 'ok' | 'broken' | 'utm-dropped' | 'slow' | 'blocked' | 'error' | 'unchecked';
  code: number | null; finalUrl: string; hops: number; ms: number; links: number | null; linksUtm: number | null; readsUtm: boolean | null; error: string;
};
export type LandingIssue = { severity: Severity; text: string };
export type LandingPage = {
  page: string; type: PageType; ads: number; cost: number; clicks: number; signups: number; cr: number | null; cps: number | null;
  utmCampaign: string; utmTerm: string; utmSource: string; health: PageHealth; issues: LandingIssue[];
};
export type LandingSuggestion = {
  severity: Severity; title: string; detail: string;
  plain?: string;   // one plain sentence for the "Do now" list
  impact?: string;  // what it is worth, e.g. "≈ +40 sign-ups a month"
  score?: number;   // ₹ at stake a month, for ordering
  // A change STARK can make (goes to the Approvals sheet). Missing = needs the website/dev team or a person.
  fix?: UrlFixInput; key: string;
};
export type LandingCampaign = {
  campaign: string; group: Group; cost: number; clicks: number; signups: number; cr: number | null;
  utmStatus: string; pages: LandingPage[]; suggestions: LandingSuggestion[]; noAdData: boolean;
};
export type LandingAnalysis = {
  campaigns: LandingCampaign[];
  byType: { group: Group; type: PageType; cost: number; clicks: number; signups: number; cr: number | null; campaigns: number }[];
  checked: number; broken: number; utmDropped: number; linksWithoutUtm: number; slow: number;
  counts: { bad: number; warn: number; fixes: number };
};

export function pageOf(url: string): string {
  const p = s(url).split('#')[0].split('?')[0].trim();
  const m = p.match(/^(https?:\/\/)([^/]+)(\/.*)?$/i);
  return m ? 'https://' + m[2].toLowerCase() + (m[3] || '/') : p;
}
function params(url: string): Record<string, string> {
  const out: Record<string, string> = {};
  const q = s(url).split('#')[0].split('?')[1] || '';
  q.split('&').forEach((x) => { const i = x.indexOf('='); if (i > 0) { const k = x.slice(0, i).toLowerCase(); let v = x.slice(i + 1); try { v = decodeURIComponent(v.replace(/\+/g, ' ')); } catch {} out[k] = v; } });
  return out;
}
function typeOf(page: string): PageType {
  const m = page.match(/^https:\/\/([^/]+)(\/.*)$/);
  if (!m) return 'Other site';
  if (/^app\.shiprocket\.in$/.test(m[1])) return 'App sign-up page';
  if (/^www\.shiprocket\.in$/.test(m[1]) || m[1] === 'shiprocket.in') return m[2] === '/' ? 'Website home' : 'Website page';
  return 'Other site';
}
const rank: Record<PageHealth['status'], number> = { broken: 6, 'utm-dropped': 5, error: 4, slow: 3, blocked: 2, ok: 1, unchecked: 0 };

export function analyzeLanding(tabs: Tabs, a: LmAnalysis): LandingAnalysis {
  const t = (k: string) => (Array.isArray(tabs[k]) ? tabs[k] : []);
  const byCamp: Record<string, LmCampaign> = {};
  a.campaigns.forEach((c) => { byCamp[c.name] = c; });

  // URL checks from the data script, by full URL.
  const health: Record<string, PageHealth> = {};
  t('url_health').forEach((r) => {
    const code = n(r.final_status) || null, first = n(r.status) || null;
    let st: PageHealth['status'] = 'ok';
    if (s(r.error)) st = 'error';
    else if (code && (code === 403 || code === 429)) st = 'blocked';
    else if (code && code >= 400) st = 'broken';
    else if (s(r.utm_kept) === 'no') st = 'utm-dropped';
    else if (n(r.ms) > 4000) st = 'slow';
    health[s(r.url)] = {
      status: st, code: code || first, finalUrl: s(r.final_url), hops: n(r.hops), ms: n(r.ms),
      links: s(r.signup_links) === '' ? null : n(r.signup_links), linksUtm: s(r.signup_links_with_utm) === '' ? null : n(r.signup_links_with_utm),
      readsUtm: s(r.page_reads_utm) === '' ? null : s(r.page_reads_utm) === 'yes', error: s(r.error),
    };
  });
  const hasHealth = t('url_health').length > 0;
  const suffixOf: Record<string, string> = {};
  t('campaign_urls').forEach((r) => { suffixOf[s(r.campaign)] = s(r.final_url_suffix); });

  const adSu: Record<string, number> = {};
  t('ad_signups_30d').forEach((r) => { adSu[s(r.campaign) + '|' + s(r.ad_id)] = (adSu[s(r.campaign) + '|' + s(r.ad_id)] || 0) + n(r.signups); });

  type Acc = { page: string; ads: number; cost: number; clicks: number; signups: number; urls: Record<string, number> };
  const acc: Record<string, Record<string, Acc>> = {};
  t('ads_30d').forEach((r) => {
    const c = s(r.campaign), u = s(r.final_url); if (!u) return;
    const pg = pageOf(u);
    const m = acc[c] || (acc[c] = {});
    const x = m[pg] || (m[pg] = { page: pg, ads: 0, cost: 0, clicks: 0, signups: 0, urls: {} });
    x.ads++; x.cost += n(r.cost); x.clicks += n(r.clicks); x.signups += adSu[c + '|' + s(r.ad_id)] || 0;
    x.urls[u] = (x.urls[u] || 0) + n(r.cost) + 0.01;
  });

  const campaigns: LandingCampaign[] = [];
  const typeAcc: Record<string, { group: Group; type: PageType; cost: number; clicks: number; signups: number; camps: Record<string, boolean> }> = {};
  let checked = 0, broken = 0, utmDropped = 0, linksWithoutUtm = 0, slow = 0;

  const names = Object.keys(acc);
  // Search campaigns with a keyword-tracking problem but no ad rows (e.g. ads not in the report) still get a UTM fix.
  a.campaigns.forEach((c) => { if (c.group !== 'PMax' && c.group !== 'App' && c.group !== 'Display' && c.utm && c.utm.termIssue && !acc[c.name] && c.ftrSpend > 0) names.push(c.name); });

  names.forEach((name) => {
    const c = byCamp[name];
    if (!c || c.group === 'App' || c.group === 'Display') return;
    const suffix = params('?' + (suffixOf[name] || ''));
    const pages: LandingPage[] = Object.keys(acc[name] || {}).map((k) => {
      const x = acc[name][k];
      const urls = Object.keys(x.urls).sort((p, q) => x.urls[q] - x.urls[p]);
      const main = urls[0];
      const p = { ...params(main), ...suffix }; // a final URL suffix parameter wins over the ad URL's
      // Worst check result across this page's URLs.
      let h: PageHealth = { status: 'unchecked', code: null, finalUrl: '', hops: 0, ms: 0, links: null, linksUtm: null, readsUtm: null, error: '' };
      urls.forEach((u) => { const hh = health[u]; if (hh && rank[hh.status] > rank[h.status]) h = hh; });
      const issues: LandingIssue[] = [];
      if (h.status !== 'unchecked') checked++;
      if (h.status === 'broken') { broken++; issues.push({ severity: 'bad', text: `Page returns HTTP ${h.code}: people clicking the ad don't reach a working page.` }); }
      if (h.status === 'utm-dropped') { utmDropped++; issues.push({ severity: 'bad', text: `A redirect drops the UTMs (ends on ${h.finalUrl.split('?')[0]}), so sign-ups lose the campaign name.` }); }
      if (h.status === 'error') issues.push({ severity: 'warn', text: `Could not open the page: ${h.error}` });
      if (h.status === 'slow') { slow++; issues.push({ severity: 'warn', text: `Slow: the server took ${(h.ms / 1000).toFixed(1)}s to answer.` }); }
      if (h.links !== null && h.links > 0 && !h.linksUtm && h.readsUtm === false) { linksWithoutUtm++; issues.push({ severity: 'warn', text: `${h.links} sign-up link${h.links > 1 ? 's' : ''} to app.shiprocket.in on this page carry no UTM, and the page doesn't seem to read the UTM: sign-ups from here can lose the campaign.` }); }
      if (!p.utm_campaign) issues.push({ severity: 'bad', text: 'No utm_campaign: sign-ups can’t be tied to this campaign.' });
      else if (p.utm_campaign !== name) issues.push({ severity: 'bad', text: `utm_campaign is “${p.utm_campaign}”, not the campaign name: its sign-ups and FTR go to the wrong campaign.` });
      if (c.group !== 'PMax') {
        if (!p.utm_term) issues.push({ severity: 'warn', text: 'No utm_term: keyword-level FTR is not possible.' });
        else if (p.utm_term.indexOf('{') < 0) issues.push({ severity: 'warn', text: `utm_term is fixed to “${p.utm_term}”, not {keyword}.` });
      }
      const type = typeOf(k);
      const ta = typeAcc[c.group + '|' + type] || (typeAcc[c.group + '|' + type] = { group: c.group, type, cost: 0, clicks: 0, signups: 0, camps: {} });
      ta.cost += x.cost; ta.clicks += x.clicks; ta.signups += x.signups; ta.camps[name] = true;
      return {
        page: k, type, ads: x.ads, cost: x.cost, clicks: x.clicks, signups: x.signups,
        cr: x.clicks >= 30 ? x.signups / x.clicks : null, cps: x.signups > 0 ? x.cost / x.signups : null,
        utmCampaign: p.utm_campaign || '', utmTerm: p.utm_term || '', utmSource: [p.utm_source, p.utm_medium].filter(Boolean).join(' / '), health: h, issues,
      };
    }).sort((p, q) => q.cost - p.cost);

    const cost = pages.reduce((z, p) => z + p.cost, 0), clicks = pages.reduce((z, p) => z + p.clicks, 0), signups = pages.reduce((z, p) => z + p.signups, 0);
    campaigns.push({ campaign: name, group: c.group, cost, clicks, signups, cr: clicks >= 30 ? signups / clicks : null, utmStatus: c.utm ? c.utm.status : 'unknown', pages, suggestions: [], noAdData: !pages.length });
  });

  const byType = Object.keys(typeAcc).map((k) => { const x = typeAcc[k]; return { group: x.group, type: x.type, cost: x.cost, clicks: x.clicks, signups: x.signups, cr: x.clicks >= 100 ? x.signups / x.clicks : null, campaigns: Object.keys(x.camps).length }; })
    .sort((p, q) => (p.group < q.group ? -1 : p.group > q.group ? 1 : q.cost - p.cost));
  const typeCr = (g: Group, ty: PageType) => { const x = byType.find((b) => b.group === g && b.type === ty); return x ? x.cr : null; };

  // ----- suggestions per campaign -----
  campaigns.forEach((lc) => {
    const c = byCamp[lc.campaign];
    const base = { capture: c.utm ? c.utm.capture : null, termPct: c.utm ? c.utm.termPct : null, signups: lc.signups, clicks: lc.clicks, days: 30 };
    // 1) UTM parameters STARK can fix itself.
    // STARK only ever sets utm_term. A missing or different utm_campaign is flagged for a person to decide: changing it
    // would move sign-ups and FTR between names in BigQuery and Metabase.
    const set: [string, string][] = [];
    const wrongCamp = false;
    const campOff = lc.pages.filter((p) => !p.utmCampaign || p.utmCampaign !== lc.campaign);
    if (campOff.length) lc.suggestions.push({ key: 'camp|' + lc.campaign, severity: 'warn', title: `utm_campaign is ${campOff[0].utmCampaign ? `“${campOff[0].utmCampaign}”` : 'missing'}, not the campaign name`, detail: 'STARK does not change utm_campaign, because BigQuery and Metabase group sign-ups and FTR by it. Check by hand whether this is intended.' });
    const termBad = lc.group !== 'PMax' && (lc.pages.length ? lc.pages.some((p) => p.utmTerm.indexOf('{') < 0) : !!(c.utm && c.utm.termIssue && !/\{keyword\}/.test(c.utm.termIssue)));
    if (termBad) set.push(['utm_term', '{keyword}']);
    if (set.length) {
      const was = lc.pages.length
        ? Array.from(new Set(lc.pages.map((p) => `utm_campaign=${p.utmCampaign || '(none)'} · utm_term=${p.utmTerm || '(none)'}`))).slice(0, 2).join(' / ')
        : (c.utm && c.utm.termIssue) || 'utm_term missing';
      lc.suggestions.push({
        key: 'utm|' + lc.campaign, severity: wrongCamp ? 'bad' : 'warn',
        title: `Fix the UTMs: set ${set.map((x) => x.join('=')).join(' & ')}`,
        detail: `${wrongCamp ? 'Sign-ups and FTR are credited to the wrong campaign (or none). ' : ''}${termBad ? 'With {keyword}, every sign-up carries the keyword that brought it, so STARK can judge keywords on first recharges. ' : ''}Now: ${was}.${lc.noAdData ? ' (This campaign’s ad URLs aren’t in the report; the apply script finds them live.)' : ''}`,
        fix: { campaign: lc.campaign, kind: 'utm', oldValue: was, newValue: set.map((x) => x.join('=')).join('&'), reason: 'UTM fix from STARK landing pages', baseline: base },
      });
    }
    // 2) Pages that break or lose the UTM: needs the website team (or a different page).
    lc.pages.forEach((p) => {
      if (p.health.status === 'broken' || p.health.status === 'utm-dropped')
        lc.suggestions.push({ key: 'health|' + lc.campaign + '|' + p.page, severity: 'bad', title: `${p.page} ${p.health.status === 'broken' ? `is broken (HTTP ${p.health.code})` : 'drops the UTMs on redirect'}`, detail: `${inr(p.cost)} spent on it in 30 days. Ask the website team to fix it, or move these ads to a working page.`, fix: p.type !== 'App sign-up page' ? { campaign: lc.campaign, kind: 'landing', oldValue: p.page, newValue: SIGNUP_PAGE, reason: `Page ${p.health.status}`, baseline: base } : undefined });
    });
    // 3) A weaker page inside the same campaign: move its ads to the campaign's best page.
    const solid = lc.pages.filter((p) => p.clicks >= 150 && p.cr !== null && p.health.status !== 'broken');
    if (solid.length >= 2) {
      const best = solid.slice().sort((p, q) => (q.cr || 0) - (p.cr || 0))[0];
      solid.forEach((p) => {
        if (p === best || (p.cr || 0) >= 0.6 * (best.cr || 0)) return;
        const extra = p.clicks * ((best.cr || 0) - (p.cr || 0));
        lc.suggestions.push({
          key: 'move|' + lc.campaign + '|' + p.page, severity: 'warn',
          title: `Move ads from ${short(p.page)} to ${short(best.page)}`,
          detail: `${short(p.page)}: ${pct(p.cr || 0)} of clicks sign up (${Math.round(p.signups)} from ${Math.round(p.clicks)} clicks). ${short(best.page)}: ${pct(best.cr || 0)}. At the better rate these clicks would have brought about ${Math.round(extra)} more sign-ups in 30 days. Sign-ups per ad are Google’s count.`,
          fix: { campaign: lc.campaign, kind: 'landing', oldValue: p.page, newValue: best.page, reason: `Landing page test: ${pct(p.cr || 0)} → ${pct(best.cr || 0)} sign-up rate`, baseline: base },
        });
      });
    }
    // 4) UTM lost on a website page: the sign-up step loses it. Offer a test on the app sign-up page.
    const lost = c.utm && (c.utm.status === 'low' || c.utm.status === 'none');
    const web = lc.pages.filter((p) => p.type === 'Website home' || p.type === 'Website page').sort((p, q) => q.cost - p.cost)[0];
    if (lost && web) {
      const crWeb = typeCr(lc.group, web.type), crApp = typeCr(lc.group, 'App sign-up page');
      lc.suggestions.push({
        key: 'lost|' + lc.campaign, severity: 'bad',
        title: `UTM is lost after ${short(web.page)}: test the app sign-up page`,
        detail: `Google Ads still counts this campaign’s sign-ups, but BigQuery now credits ${c.utm.status === 'none' ? 'none' : `only ${Math.round((c.utm.vsTypical || 0) * 100)}% as many`} of them to it as in its previous 12 weeks${c.utm.since ? ` (since the week of ${new Date(c.utm.since + 'T00:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })})` : ''}, so its first recharges are undercounted too. People land on the website and the sign-up step seems to drop the UTM${web.health.links !== null && web.health.links > 0 && !web.health.linksUtm ? ` (the page’s ${web.health.links} sign-up links carry no UTM)` : ''}. Best fix: the website team passes the UTMs on to app.shiprocket.in. Quick test from STARK: move this campaign’s ads to the app sign-up page.${crWeb !== null && crApp !== null ? ` In ${lc.group}, website pages turn ${pct(crWeb)} of clicks into sign-ups and the app sign-up page ${pct(crApp)}.` : ''}`,
        fix: { campaign: lc.campaign, kind: 'landing', oldValue: web.page, newValue: SIGNUP_PAGE, reason: 'UTM lost on the website: test the app sign-up page', baseline: base },
      });
    }
    // 5) Website sign-up links without UTM on any page (even if FTR still looks fine).
    lc.pages.forEach((p) => {
      if (!lost && p.health.links !== null && p.health.links > 0 && !p.health.linksUtm && p.health.readsUtm === false && p.cost >= 5000)
        lc.suggestions.push({ key: 'links|' + lc.campaign + '|' + p.page, severity: 'warn', title: `Sign-up links on ${short(p.page)} carry no UTM`, detail: 'Ask the website team to pass utm_source, utm_medium, utm_campaign and utm_term on to app.shiprocket.in links, so every sign-up keeps its campaign and keyword.' });
    });
  });

  // Plain wording, impact and ₹ at stake for every suggestion (used by the "Do now" list).
  campaigns.forEach((lc) => lc.suggestions.forEach((x) => {
    const kind = x.key.split('|')[0], page = x.key.split('|')[2] || '';
    const pg = lc.pages.find((p) => p.page === page);
    const cps = lc.signups > 0 ? lc.cost / lc.signups : 0;
    if (kind === 'utm') {
      const wrong = x.severity === 'bad';
      x.plain = wrong ? `${lc.campaign}: sign-ups are credited to the wrong campaign. Fix its UTMs.` : `${lc.campaign}: add utm_term={keyword} so each sign-up keeps its keyword.`;
      x.impact = wrong ? `${inr(lc.cost)} a month of spend is mis-credited` : `${inr(lc.cost)} a month of spend gets keyword-level FTR`;
      x.score = lc.cost * (wrong ? 2 : 0.6);
    } else if (kind === 'health') {
      x.plain = `${short(page)} ${pg && pg.health.status === 'broken' ? 'is broken' : 'loses the UTM on a redirect'}. Fix it or move the ads.`;
      x.impact = pg ? `${inr(pg.cost)} a month lands there` : '';
      x.score = (pg ? pg.cost : lc.cost) * 3;
    } else if (kind === 'move') {
      const m = x.detail.match(/about (\d+) more sign-ups/);
      const extra = m ? Number(m[1]) : 0;
      x.plain = `${lc.campaign}: send the ${pg ? short(pg.page) : 'weaker page'} traffic to the better page.`;
      x.impact = extra ? `≈ +${extra} sign-ups a month` : '';
      x.score = extra * (cps || 150);
    } else if (kind === 'lost') {
      x.plain = `${lc.campaign}: sign-up tracking is lost on the website. Test the app sign-up page.`;
      x.impact = `${inr(lc.cost)} a month with undercounted FTR`;
      x.score = lc.cost * 1.5;
    } else if (kind === 'links') {
      x.plain = `${short(page)}: sign-up links don’t pass the UTM (website team).`;
      x.impact = pg ? `${inr(pg.cost)} a month lands there` : '';
      x.score = (pg ? pg.cost : 0) * 0.5;
    }
  }));
  campaigns.sort((p, q) => (sevScore(q) - sevScore(p)) || (q.cost - p.cost));
  const all = campaigns.reduce((z, c) => z.concat(c.suggestions), [] as LandingSuggestion[]);
  return {
    campaigns, byType, checked: hasHealth ? checked : 0, broken, utmDropped, linksWithoutUtm, slow,
    counts: { bad: all.filter((x) => x.severity === 'bad').length, warn: all.filter((x) => x.severity === 'warn').length, fixes: all.filter((x) => !!x.fix).length },
  };
}

function short(page: string) { return page.replace(/^https:\/\//, '').replace(/\/$/, '') || page; }
function sevScore(c: LandingCampaign) { return c.suggestions.reduce((z, x) => z + (x.severity === 'bad' ? 3 : x.severity === 'warn' ? 1 : 0), 0); }
