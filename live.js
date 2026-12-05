'use strict';
/* =========================================================
 * Live layer (v0.10.3): «وضعیت کشور» text, importance-ranked live news, and the link war → world markets.
 *
 * This file is a CONNECTION layer: it only READS the existing systems (economy, budget, war damage, diplomacy, market) and
 * adds (a) a text built from the real state of the country, (b) a rated list of world events for the ticker of the Country page,
 * (c) market shocks through the hooks that already exist (Commodity.addShock / Stocks.addShock / Crypto.addShock).
 * Nothing here changes how the economy, war, diplomacy, market, NPCs or time work.
 *
 * Rules that matter:
 *  - A news item exists only because a real event happened (the producer is the real system: Dip.say, Military.finish, Market events,
 *    or a watcher below that compares two real states). Nothing is generated to fill the ticker.
 *  - Importance = level 3 (very important) / 2 (important) / 1 (normal) / 0 (not shown on the ticker). It comes from the kind of event and from
 *    the real weight of the countries / the real size of the contract or damage – not from how many events there are.
 *  - A war changes a market ONLY through the damage it really did (damage / GDP, lost production). `atWar` alone does nothing.
 * ========================================================= */
const LIVE = {
  maxItems: 60,                       // stored ticker items
  show: 7,                            // items on the ticker at most
  maxShown: { 3: 4, 1: 2 },           // at most 4 very important and 2 normal ones are shown at once (important fill the rest)
  life: { 3: 14, 2: 6, 1: 3 },        // months an item stays on the ticker, by level
  pinMax: 36,                         // a war item stays while its war is still on, up to this many months
  freshNormal: 4,                     // normal items are shown only while they are this young (months)
  newsMax: 300,                       // News page keeps this many items (v0.10.5: world-wide news)
  maxChangeNews: 3,                   // change events (GDP / inflation / debt …) per step besides the very important ones
  maxBuildNews: 1,                    // construction news per step (the biggest one)
  relMove: 20,                        // relation points of change (since the last look) that count as «relations changed»
  major: 12, mid: 40,                 // GDP rank: «major power» ≤ 12, «mid» ≤ 40
  war: {
    floor: 0.001,                     // damage below 0.1 % of GDP in one step is noise: no market effect at all
    full: 0.04,                       // damage of 4 % of GDP in one step = full severity (1)
    stockK: 7, stockMax: 45,          // yearly growth change of the damaged country's shares: −7 points per 1 % of GDP destroyed (max −45)
    globK: 70, globMax: 20, minGlob: 0.004,     // world shares: Σ (GDP share × severity) × 70, at most −20 (needs Σ ≥ 0.4 %)
    resK: 80, resMax: 30, minRes: 0.01, disrupt: 0.8,   // commodity premium: Σ (share of WORLD EXPORTS of the damaged country × disruption) × 80 %, at most +30 %
    cryptoK: 45, cryptoMax: 8, minCrypto: 0.006,
    steps: 3, importK: 0.8, energyK: 0.7
  },
  crash: { world2: -0.05, world3: -0.08, country: -0.12, countryRel: -0.07, countryHard: -0.18, cool: 6, breadth: 0.6, minCos: 3 },
  move: { energyUp: 0.12, energyUp3: 0.25, energyDown: -0.15, otherAbs: 0.2, cool: 6 },
  crisis: { growth: -3, inflation: 30, rankMax: 40, cool: 12 },
  // v0.10.4 events from REAL changes. Everything is relative to the country's own size (percent of its own GDP / its own value), never one number for all countries.
  chg: {
    win: 6,                                      // steps (12 months) of rolling history per country
    gdpStep: -0.03, gdpStep3: -0.06, gdpYear: -0.045, gdpYear3: -0.09, boomYear: 0.13, boomYear3: 0.20,
    inflRise: 6, inflMin: 12, inflHigh: 40, inflFall: -10, inflFallFrom: 25,
    debtRise: 12, debtRise3: 25, debtFall: -20,
    deficit: 0.35, deficitClear: 0.2,
    prodStep: -0.10, prodStep3: -0.20, prodYear: -0.12, prodYear3: -0.25, prodBoom: 0.35,
    unempRise: 4, unempMin: 10, satFall: -15, satMax: 45,
    cool: 12
  },
  // what the Country page shows as «changes of the period» (smallest change that is worth a line) and the most lines
  trend: { infl: 0.4, unemp: 0.08, sat: 0.8, growth: 0.12, debt: 0.6, def: 2.5 },   // smallest 2-month move of the indicator that the status text mentions (grows with the length of the period)
  chgShow: { gdp: 0.05, pop: 0.02, rev: 0.1, spend: 0.1, debt: 0.1, treas: 0.1, pp: 0.1, sat: 0.5, prod: 0.3, mis: 1, maxLines: 6 }
};

const LIVE_ICON = { protest: '📢', riot: '🔥', gov_response: '🏛️', gov_reform: '🏛️', gov_collapse: '🔻', gov_warning: '⚠️', trade_commodity: '📦', trade_stock: '📊', build: '🏗️', shortage: '⚠️', reserves: '🛢️', fx_crisis: '💱', money_print: '💱', rel_change: '🤝', offer: '📨', peace_offer: '🕊️', diplo: '🤝', contract_end: '📦', gdp_drop: '📉', gdp_boom: '📈', inflation_surge: '🔥', inflation_fall: '📉', debt_surge: '🏦', debt_cut: '🏦', budget_crisis: '🏛️', production_drop: '🏭', production_boom: '🏭', unemployment_surge: '🧑‍💼', unrest: '⚠️', war_start: '🔴', war_join: '🔴', war_end: '🟢', strike: '💥', strike_fire: '🚀', contract: '🟢', contract_aid: '🟢', sanction: '🚫', sanction_c: '🚫',
  sanction_lift: '🟢', alliance: '🤝', pact_def: '🛡️', pact_na: '🕊️', breach: '⚠️', contract_breach: '⚠️', spy: '🕵️', cut: '⛔', threat: '⚠️', aid_war: '💰', aid_mil: '🚀',
  crash_world: '📉', crash_country: '📉', oil_up: '⛽', oil_down: '⛽', commodity: '📦', crisis_npc: '🔻', market_crisis: '📉', market_crisis_end: '📈', company: '📊', arms_deal: '🛡️', arms_block: '⛔', arms_req: '📨', strait: '🚢', strait_price: '🛢️', strait_econ: '⛽', war_persuade: '⚔️', war_help: '🛡️', drift: '📉', crisis: '⚠️', peace_pay: '💰' };

// News categories (v0.10.5). One event keeps ONE news entry; the category is only a label on it. An event that is both diplomatic and economic
// (a trade contract) is one entry that shows in both views, never two events.
const LIVE_CATS = { dip: { fa: 'اخبار دیپلماتیک', icon: '📰' }, war: { fa: 'اخبار جنگ', icon: '⚔️' }, eco: { fa: 'اخبار اقتصادی', icon: '💰' } };
const LIVE_KIND_CATS = {
  war_start: ['war'], war_join: ['war'], war_end: ['war', 'dip'], strike: ['war'], strike_fire: ['war'], aid_war: ['war', 'dip'], aid_mil: ['war', 'dip'], threat: ['dip', 'war'], peace_offer: ['war', 'dip'],
  alliance: ['dip'], pact_def: ['dip'], pact_na: ['dip'], sanction: ['dip'], sanction_c: ['dip'], sanction_lift: ['dip'], breach: ['dip'], spy: ['dip'], cut: ['dip'], reaction: ['dip'], offer: ['dip'], diplo: ['dip'], rel_change: ['dip'],
  contract_aid: ['dip'], contract: ['dip', 'eco'], contract_breach: ['dip', 'eco'], contract_end: ['dip', 'eco'],
  market_crisis: ['eco'], market_crisis_end: ['eco'], company: ['eco'], crash_world: ['eco'], crash_country: ['eco'], oil_up: ['eco'], oil_down: ['eco'], commodity: ['eco'],
  gdp_drop: ['eco'], gdp_boom: ['eco'], inflation_surge: ['eco'], inflation_fall: ['eco'], debt_surge: ['eco'], debt_cut: ['eco'], budget_crisis: ['eco'], production_drop: ['eco'], production_boom: ['eco'],
  unemployment_surge: ['eco'], unrest: ['eco'], crisis_npc: ['eco'], trade_commodity: ['eco'], trade_stock: ['eco'], build: ['eco'], shortage: ['eco'], reserves: ['eco'], fx_crisis: ['eco'], fx: ['eco'], money_print: ['eco'],
  arms_deal: ['dip', 'eco'], arms_block: ['dip'], arms_req: ['dip'], strait: ['dip', 'eco', 'war'], strait_price: ['eco'], strait_econ: ['eco'], war_persuade: ['dip', 'war'], war_help: ['dip', 'war'], drift: ['dip'], crisis: ['dip', 'war'], peace_pay: ['dip', 'war']
};
const lfa = n => String(n).replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[+d]);
const lclamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lpct = (v, d = 0) => lfa(Math.abs(v).toFixed(d)) + '٪';

const Live = {
  /* ---------------- state ---------------- */
  ensure(gs) {
    if (!gs) return null;
    const L = gs.live || (gs.live = {});
    if (!Array.isArray(L.items)) L.items = [];
    L.seq = L.seq || 0; L.cool = L.cool || {}; L.flags = L.flags || {}; L.cause = L.cause || {}; L.hist = L.hist || {};
    if (!L.snap) { L.snap = { damage: {}, prod: {}, mc: null, idx: null }; this.baseline(gs); }
    return L;
  },
  mo(gs) { return gs.gameDate.getUTCFullYear() * 12 + gs.gameDate.getUTCMonth(); },
  nodes(gs) {   // every country that has an economy: the player first, then the other 194
    const out = [], id = gs.selectedCountry, c = gs.countries && gs.countries[id];
    if (c) out.push({ isPlayer: true, id, c, eco: gs.eco, t: gs.treasury });
    Object.keys(gs.world || {}).forEach(k => { const n = gs.world[k]; if (n && n.c) out.push({ isPlayer: false, id: k, c: n.c, eco: n.eco, t: n.t }); });
    return out;
  },
  baseline(gs) {   // the starting point of the «new damage» comparison: what is already there is never counted as new
    const S = gs.live.snap;
    this.nodes(gs).forEach(n => { S.damage[n.id] = (n.eco && n.eco.war && n.eco.war.damage) || 0; S.prod[n.id] = this.prodOf(n); });
    if (gs.market && gs.market.stock) { S.mc = this.mcaps(gs.market); S.idx = gs.market.stock.index; S.px = this.prices(gs.market); }
    // a country that is ALREADY in recession / high inflation when the live layer starts is not «news»: only new crossings are
    const L = gs.live, X = LIVE.crisis;
    this.nodes(gs).forEach(n => { L.hist[n.id] = [this.metrics(n)]; });   // the rolling history starts from today
    this.nodes(gs).forEach(n => { const f = L.flags[n.id] || (L.flags[n.id] = {}); if (n.c.economicGrowth != null && n.c.economicGrowth <= X.growth) f.rec = true; if (n.c.inflation != null && n.c.inflation >= X.inflation) f.inf = true; if (n.eco && n.eco.enabled && n.eco.cb && n.eco.cb.score < 61) f.fx = true; });
  },
  prodOf(n) { const o = {}; if (n.eco && n.eco.enabled && n.eco.resources) ['oil', 'gas', 'iron', 'food', 'petchem'].forEach(k => { const s = n.eco.resources[k]; if (s) o[k] = s.production; }); return o; },
  prices(M) { const o = {}; Object.values(M.stock.cos).forEach(co => { o[co.sym] = co.price; }); return o; },
  mcaps(M) { const o = {}; Object.values(M.stock.cos).forEach(co => { if (co.country) o[co.country] = (o[co.country] || 0) + co.price * co.sh; }); return o; },

  /* ---------------- weight of countries ---------------- */
  ranks(gs) {
    const key = this.mo(gs) + '|' + gs.selectedCountry + '|' + Object.keys(gs.world || {}).length;
    if (this._rk && this._rk.key === key) return this._rk;
    const list = this.nodes(gs).filter(n => n.c.gdp > 0).sort((a, b) => b.c.gdp - a.c.gdp), total = list.reduce((a, n) => a + n.c.gdp, 0) || 1, rank = {}, share = {};
    list.forEach((n, i) => { rank[n.id] = i + 1; share[n.id] = n.c.gdp / total; });
    return (this._rk = { key, rank, share });
  },
  rankOf(gs, id) { return this.ranks(gs).rank[id] || 999; },
  tierCount(gs, ids) { const R = this.ranks(gs).rank; let major = 0, mid = 0; (ids || []).forEach(i => { const r = R[i] || 999; if (r <= LIVE.major) major++; else if (r <= LIVE.mid) mid++; }); return { major, mid }; },
  name(id) { return typeof Dip !== 'undefined' ? Dip.name(id) : id; },
  money(v) { return typeof money === 'function' ? money(v) : lfa(Math.round(v)) + ' میلیارد $'; },

  /* ---------------- rating ---------------- */
  // The kind of an event: explicit (meta.kind) or from the title the producer already gives it
  kindOf(title, meta, text) {
    if (meta && meta.kind) return meta.kind;
    const t = String(title || ''), tx = String(text || '');
    if (/پیشنهاد/.test(t)) return /صلح/.test(tx) ? 'peace_offer' : 'offer';
    const rules = [[/گزارش نظامی/, 'strike'], [/ورود به جنگ/, 'war_join'], [/کمک در جنگ/, 'aid_war'], [/کمک نظامی/, 'aid_mil'], [/نقض پیمان/, 'breach'], [/نقض قرارداد/, 'contract_breach'],
      [/قرارداد تجاری/, 'contract'], [/قرارداد مالی/, 'contract_aid'], [/^.{0,3}\s*قرارداد$|بازنگری قرارداد/, 'contract_end'], [/جاسوسی/, 'spy'], [/دیپلماسی/, 'diplo'], [/تحریم ائتلافی/, 'sanction_c'], [/لغو تحریم|کاهش تحریم/, 'sanction_lift'], [/مقابله با تحریم/, 'minor'],
      [/تحریم/, 'sanction'], [/صلح/, 'war_end'], [/اتحاد/, 'alliance'], [/جاسوسی کشف/, 'spy'], [/قطع روابط/, 'cut'], [/حمله موشکی/, 'strike_fire'], [/واکنش جهانی/, 'reaction'],
      [/تهدید/, 'threat'], [/تعهد دفاعی/, 'minor'], [/پیمان/, /🛡/.test(t) ? 'pact_def' : 'pact_na'], [/جنگ/, 'war_start']];
    for (const [re, k] of rules) if (re.test(t)) return k;
    return null;
  },
  // Market texts that other systems write without a title (fixed wording of market.js)
  classifyText(text) {
    const t = String(text || '');
    if (/بحران مالی جهانی بازارهای سهام را با افت شدید/.test(t)) return { kind: 'market_crisis', lvl: 3, ticker: 'بحران مالی جهانی؛ بازارهای سهام با افت شدید روبه‌رو شدند' };
    if (/بحران مالی جهانی فروکش/.test(t)) return { kind: 'market_crisis_end', lvl: 2, ticker: 'بحران مالی جهانی فروکش کرد؛ بازارهای سهام به‌تدریج آرام شدند' };
    if (/دچار ورشکستگی شد/.test(t)) return { kind: 'company', lvl: 1, ticker: t.replace(/\.$/, '') };
    if (/^خبرهای (مثبت|منفی) اقتصادی ارزش/.test(t)) return { kind: 'company', lvl: 1, ticker: t.replace(/\.$/, '') };
    if (/در بازار جهانی (خرید|فروخت)/.test(t)) return { kind: 'trade_commodity', lvl: /خرید بزرگی|بخش قابل توجهی/.test(t) ? 2 : 1, ticker: t.replace(/\.$/, '') };
    if (/^.+ (سهام قابل توجهی از|بخش مهمی از سهام) /.test(t)) return { kind: 'trade_stock', lvl: 1, ticker: t.replace(/\.$/, '') };
    if (/^پروژه .+ در .+ تکمیل شد\.$/.test(t)) return { kind: 'build', lvl: 0, ticker: null };            // the player's own construction: a News entry, not world news
    if (/^کمبود .+ در .+؛/.test(t)) return { kind: 'shortage', lvl: 0, ticker: null };
    if (/^ذخایر .+ تمام شد\.$/.test(t) || /^خزانه .+ خالی شد/.test(t)) return { kind: 'reserves', lvl: 0, ticker: null };
    if (/پول ملی .+ دچار فروپاشی شد/.test(t)) return { kind: 'fx_crisis', lvl: 2, ticker: t.replace(/\.$/, '') };
    if (/^ارزش پول ملی .+ (بهبود یافت|تضعیف شد)/.test(t)) return { kind: 'fx', lvl: 0, ticker: null };
    if (/پول چاپ کرد|با چاپ پول تسویه کرد/.test(t)) return { kind: 'money_print', lvl: 1, ticker: t.replace(/\.$/, '') };
    return null;
  },
  // The categories of a stored news item (new items carry them; items of older saves are classified from their title / text the same way)
  catsOfNews(n) {
    if (n.cat) return n.cat;
    const k = this.kindOf(n.title, { kind: n.kind }, n.text) || (this.classifyText(n.text) || {}).kind;
    return LIVE_KIND_CATS[k] || [];
  },
  rate(gs, text, title, meta) {
    meta = meta || {};
    const out = { lvl: 0, kind: null, ticker: null, key: null, pin: null };
    let kind = this.kindOf(title, meta, text), lvl = null, ticker = null;
    if (!kind) { const c = this.classifyText(text); if (c) { kind = c.kind; lvl = c.lvl; ticker = c.ticker; } }
    if (!kind) return out;
    const parties = (meta.parties || meta.involve || []).filter(Boolean), T = this.tierCount(gs, parties), me = parties.includes(gs.selectedCountry);
    const n = id => this.name(id);
    const plain = String(text || '').replace(/\.$/, '');
    const m = this.mo(gs);
    if (meta.lvl != null) lvl = meta.lvl;
    switch (kind) {
      case 'war_start': {
        lvl = lvl ?? (T.major >= 1 ? 3 : 2);
        const [a, b] = parties; ticker = a && b ? (meta.surprise ? `${n(a)} با حمله‌ی ناگهانی، جنگ با ${n(b)} را آغاز کرد` : `${n(a)} رسماً جنگ با ${n(b)} را آغاز کرد`) : plain;
        if (meta.warId != null) out.pin = 'war:' + meta.warId;
        out.key = `war:${meta.warId ?? parties.join('-')}:start`; break;
      }
      case 'war_join': lvl = lvl ?? (T.major >= 1 ? 3 : 2); ticker = plain; if (meta.warId != null) out.pin = 'war:' + meta.warId; out.key = 't:' + plain; break;
      case 'war_end': {
        lvl = lvl ?? (T.major >= 1 ? 3 : 2); const [a, b] = parties;
        ticker = a && b ? (meta.how === 'peace' ? `${n(a)} و ${n(b)} آتش‌بس و صلح امضا کردند` : `جنگ میان ${n(a)} و ${n(b)} پایان یافت`) : plain;
        out.key = `war:${meta.warId ?? parties.join('-')}:end`; break;
      }
      case 'strike': {
        const r = meta.rep || {}, tgt = r.tgt || parties[1], att = r.att || parties[0], tn = (gs.world && gs.world[tgt] && gs.world[tgt].c) || (gs.countries && gs.countries[tgt]);
        const share = tn && tn.gdp > 0 ? (r.damage || 0) / tn.gdp : 0;
        lvl = lvl ?? (!(r.hits > 0) ? 1 : (share >= 0.015 || (r.popLost || 0) >= 1 ? 3 : 2));
        const extra = !(r.hits > 0) ? '؛ همه‌ی موشک‌ها رهگیری شد' : `؛ ${lfa(r.hits)} موشک به هدف رسید` + (share >= 0.003 ? `؛ خسارت اقتصادی ${this.money(r.damage)}` : '');
        ticker = att && tgt ? `${n(att)} به ${n(tgt)} حمله‌ی موشکی کرد${extra}` : plain; out.key = `strike:${att}:${tgt}`; break;
      }
      case 'strike_fire': lvl = lvl ?? (T.major >= 1 ? 2 : 1); ticker = plain; out.key = 't:' + plain; break;
      case 'contract': case 'contract_aid': {
        const v = meta.value || 0, ga = meta.gdps || [], low = ga.length ? Math.min(...ga) : 0, rel = low > 0 ? v / low : 0;
        lvl = lvl ?? ((v >= 250 || (rel >= 0.04 && v >= 40 && T.major >= 1)) ? 3 : ((rel >= 0.01 && v >= 5) || v >= 60) ? 2 : 1);
        const [b, s] = [meta.buyer || parties[0], meta.seller || parties[1]];
        ticker = meta.resFa && b && s ? `${n(b)} و ${n(s)} قرارداد ${lfa(meta.years || 1)}ساله ${meta.resFa} امضا کردند` + (lvl >= 2 && v > 0 ? `؛ ارزش سالانه ${this.money(v)}` : '') : plain;
        out.key = `contract:${meta.contractId ?? plain}`;
        if (lvl === 1 && v < 2 && rel < 0.002 && !me) out.minor = true;           // tiny contract between two other countries: not world news
        break;
      }
      case 'sanction': lvl = lvl ?? (T.major >= 2 ? 3 : T.major >= 1 ? 2 : 1); ticker = plain; out.key = 't:' + plain; break;
      case 'sanction_c': lvl = lvl ?? (T.major >= 1 ? 2 : 1); ticker = plain; out.key = 't:' + plain; break;
      case 'sanction_lift': lvl = lvl ?? (T.major >= 1 ? 2 : 1); ticker = plain; out.key = 't:' + plain; break;
      case 'alliance': case 'pact_def': lvl = lvl ?? (T.major >= 2 ? 3 : (T.major >= 1 || T.mid >= 1 || me) ? 2 : 1); ticker = plain; out.key = 't:' + plain; break;
      case 'pact_na': lvl = lvl ?? (T.major >= 2 ? 2 : 1); ticker = plain; out.key = 't:' + plain; break;
      case 'breach': case 'contract_breach': lvl = lvl ?? (T.major >= 1 ? 2 : me ? 1 : 0); ticker = plain; out.key = 't:' + plain; break;
      case 'spy': lvl = lvl ?? (T.major >= 1 || me ? 2 : 1); ticker = plain; out.key = 't:' + plain; break;
      case 'cut': lvl = lvl ?? (T.major >= 2 || me ? 2 : 1); ticker = plain; out.key = 't:' + plain; break;
      case 'threat': lvl = lvl ?? (T.major >= 2 ? 2 : 1); ticker = plain; out.key = 't:' + plain; break;
      case 'aid_war': case 'aid_mil': lvl = lvl ?? 1; ticker = plain; out.key = 't:' + plain; break;
      case 'reaction': case 'minor': lvl = 0; break;
      case 'offer': lvl = lvl ?? (me ? 1 : 0); ticker = plain; out.key = 't:' + plain; break;
      case 'peace_offer': lvl = lvl ?? (T.major >= 1 ? 2 : 1); ticker = plain; out.key = 't:' + plain; break;
      case 'diplo': lvl = lvl ?? (/خارج شد|لغو شد/.test(plain) ? (T.major >= 1 ? 2 : 1) : (me ? 1 : 0)); ticker = plain; out.key = 't:' + plain; break;
      case 'contract_end': lvl = lvl ?? (T.major >= 2 || me ? 1 : 0); ticker = plain; out.key = 't:' + plain; break;
      default: lvl = lvl ?? 1; ticker = ticker || plain; out.key = meta.key || 't:' + (ticker || plain);
    }
    if (meta.ticker) ticker = meta.ticker;
    if (meta.key) out.key = meta.key;
    out.cats = meta.cats || LIVE_KIND_CATS[kind] || []; out.parties = parties; out.kind = kind; out.lvl = lvl || 0; out.ticker = ticker; out.icon = LIVE_ICON[kind] || '📰'; out.m = m;
    if (out.lvl === 0 && !me && kind !== 'reaction' && parties.length && LIVE_KIND_CATS[kind] && !['trade_commodity', 'build', 'shortage', 'reserves', 'fx', 'fx_crisis', 'money_print', 'company'].includes(kind)) out.minor = true;   // a level-0 event of two other countries is not the world's concern
    return out;
  },

  /* ---------------- ticker store ---------------- */
  feed(gs, text, title, meta) {
    const r = this.rate(gs, text, title, meta);
    if (r.lvl >= 1 && r.ticker) this.add(gs, r);
    return r;
  },
  add(gs, r) {
    const L = this.ensure(gs), m = this.mo(gs), key = r.key || ('t:' + r.ticker);
    const dup = L.items.find(x => x.key === key && m - x.m <= 3);
    if (dup) { if (r.lvl > dup.lvl) { dup.lvl = r.lvl; dup.text = r.ticker; dup.icon = r.icon; dup.m = m; } return false; }   // no duplicates; a stronger report of the same thing upgrades it
    L.items.unshift({ id: ++L.seq, m, lvl: r.lvl, text: r.ticker, icon: r.icon, key, pin: r.pin || null, p: r.parties && r.parties.length ? r.parties.slice(0, 3) : null });
    this.prune(gs);
    return true;
  },
  warActive(gs, pin) { const id = Number(String(pin).replace('war:', '')); const d = gs.dip; return !!(d && Array.isArray(d.wars) && d.wars.some(w => w.id === id && w.end == null)); },
  alive(gs, x, m) {
    const age = m - x.m;
    if (age < 0) return true;
    if (age <= LIVE.life[x.lvl]) return true;
    return !!(x.pin && age <= LIVE.pinMax && this.warActive(gs, x.pin));        // a running war does not disappear from the ticker
  },
  score(x, m) { const age = Math.max(0, m - x.m); return x.lvl * 100 - age * (x.lvl === 3 ? 1 : x.lvl === 2 ? 4 : 12) + (x.pin ? 20 : 0); },
  prune(gs) {
    const L = this.ensure(gs), m = this.mo(gs);
    L.items = L.items.filter(x => this.alive(gs, x, m));
    if (L.items.length > LIVE.maxItems) L.items = L.items.sort((a, b) => this.score(b, m) - this.score(a, m)).slice(0, LIVE.maxItems);
  },
  // The items the ticker shows: the most important first; small events never push out a big one
  visible(gs) {
    const L = this.ensure(gs), m = this.mo(gs);
    const pool = L.items.filter(x => this.alive(gs, x, m) && (x.lvl > 1 || m - x.m <= LIVE.freshNormal)).sort((a, b) => this.score(b, m) - this.score(a, m) || b.id - a.id), out = [];
    const take = (lvl, max) => { pool.filter(x => x.lvl === lvl).slice(0, max).forEach(x => out.length < LIVE.show && out.push(x)); };
    take(3, LIVE.maxShown[3]); take(2, LIVE.show); take(1, LIVE.maxShown[1]);
    return out.sort((a, b) => this.score(b, m) - this.score(a, m) || b.id - a.id);
  },
  say(gs, text, title, meta) { if (typeof Sim !== 'undefined') Sim.addNews(text, title, meta); },
  cooled(gs, key, months) { const L = this.ensure(gs), m = this.mo(gs); if (L.cool[key] != null && m - L.cool[key] < months) return false; L.cool[key] = m; return true; },

  /* ---------------- «وضعیت کشور»: a text made only from the real state ---------------- */
  status(gs) {
    const c = gs.countries && gs.countries[gs.selectedCountry], eco = gs.eco;
    if (!c) return { text: '', tone: '', flags: [] };
    const nm = c.nameFa;
    if (c.economicGrowth == null || !eco || !eco.enabled) return { text: `داده‌های اقتصادی ${nm} هنوز تکمیل نشده است؛ وضعیت کشور پس از تکمیل داده‌ها نمایش داده می‌شود.`, tone: 'warn', flags: ['nodata'] };
    const g = c.economicGrowth, inf = c.inflation, un = c.unemployment, P = [];
    const add = (id, sev, text) => P.push({ id, sev, text });
    // war: only what the war REALLY did (damage already turned into lost growth / satisfaction / money), never the bare fact of being at war
    const w = eco.war || {}, lb = eco.lastBudget || null, wp = w.growthPen || 0, ws = w.sat || 0, wsp = lb && lb.revenue > 0 ? (lb.war || 0) / lb.revenue : 0;
    if (wp >= 0.8 || (wp >= 0.4 && ws >= 4)) add('war', 3, 'خسارت‌های جنگ رشد اقتصادی و تولید را به‌طور محسوس کاهش داده است');
    else if (wp >= 0.3) add('war', 2, 'اثر جنگ بر تولید و رشد اقتصادی محسوس است');
    else if (ws >= 6) add('war', 2, 'فشار جنگ بر روحیه و رضایت مردم محسوس است');
    else if (wsp >= 0.05) add('war', 2, 'هزینه‌های جنگ فشار مالی قابل‌توجهی وارد کرده است');
    // budget / debt / treasury
    let bud = lb; if (!bud && typeof Economy !== 'undefined') { try { bud = Economy.estimate(c, eco); } catch (e) { bud = null; } }
    const dr = bud && bud.revenue > 0 && bud.balance < 0 ? -bud.balance / bud.revenue : 0;
    if (gs.treasury != null && gs.treasury < 0) add('treasury', 3, 'خزانه‌ی دولت منفی شده و فشار مالی شدید است');
    else if (dr >= 0.25) add('budget', 3, 'کسری بودجه‌ی شدید فشار مالی سنگینی ایجاد کرده است');
    else if (dr >= 0.12) add('budget', 2, 'هزینه‌های دولت کسری بودجه ایجاد کرده است');
    else if (dr >= 0.05) add('budget', 1, 'کسری بودجه فشار مالی محدودی وارد کرده است');
    if (inf != null) { if (inf >= 20) add('inflation', 3, 'تورم بسیار بالا فشار سنگینی بر خانوارها وارد کرده است'); else if (inf >= 10) add('inflation', 2, 'تورم دورقمی فشار قابل‌توجهی ایجاد کرده است'); else if (inf > 6) add('inflation', 1, 'سطح تورم فشار بیشتری بر اقتصاد وارد کرده است'); }
    if (un != null) { if (un >= 15) add('unemployment', 3, 'بیکاری بالا بازار کار را تحت فشار شدید گذاشته است'); else if (un >= 10) add('unemployment', 2, 'بیکاری بالا بازار کار را تحت فشار گذاشته است'); else if (un >= 7) add('unemployment', 1, 'بازار کار با فشار بیکاری روبه‌رو است'); }
    const sat = eco.satisfaction;
    if (sat != null) { if (sat < 30) add('satisfaction', 3, 'نارضایتی داخلی شدید است'); else if (sat < 45) add('satisfaction', 2, 'نارضایتی داخلی دیده می‌شود'); }
    const R = eco.resources || {};
    [['food', 'غذا'], ['electricity', 'برق']].forEach(([k, fa]) => { if (R[k] && R[k].shortage > 0.05) add('short_' + k, 2, `کمبود ${fa} بر زندگی مردم فشار آورده است`); });
    if (c.gdp > 0 && eco.debt / c.gdp >= 1) add('debt', 2, 'بار بدهی دولت سنگین شده است');
    // v0.10.4: what REALLY changed in the last period (start of the last Time Advance → now) also shapes the text, with the real numbers
    const T = this.trends(gs);
    T.press.forEach(t => { const i = P.findIndex(x => x.id === t.id); if (i >= 0) P[i] = { id: t.id, sev: Math.max(P[i].sev, t.sev), text: t.text }; else P.push(t); });
    const top = P.slice().sort((a, b) => b.sev - a.sev).slice(0, 2), relief = T.relief.sort((a, b) => b.sev - a.sev)[0];
    const main = g < 0 ? `اقتصاد ${nm} دچار رکود شده است` : g < 1 ? `رشد اقتصادی ${nm} ضعیف و نزدیک به ایستایی است` : g < 3 ? `اقتصاد ${nm} در مسیر رشد متعادل قرار دارد` : g < 6 ? `اقتصاد ${nm} در مسیر رشد قرار دارد` : `اقتصاد ${nm} با رشد سریع پیش می‌رود`;
    let text;
    if (!top.length) text = g >= 3 ? `${main} و شاخص‌های اصلی پایدار است.` : g >= 1 ? `${main}؛ فشار مهمی در شاخص‌های اصلی دیده نمی‌شود.` : `${main}؛ با این حال تورم و بیکاری هنوز در محدوده‌ی قابل‌کنترل است.`;
    else text = `${main}${g >= 1 ? '، اما ' : ' و '}${top.map(p => p.text).join(' و ')}.`;
    if (relief && top.length) text += ` در مقابل، ${relief.text}.`;
    else if (relief) text = text.replace(/[.]$/, '') + `؛ ${relief.text}.`;
    const worst = top.length ? top[0].sev : 0, tone = worst >= 3 || g < 0 ? 'bad' : worst >= 2 || g < 1 ? 'warn' : '';
    return { text, tone, flags: P.map(p => p.id) };
  },

  // Real change of the last period (start of the last Time Advance → now) for the player's country; thresholds grow with the length of the period
  trends(gs) {
    const out = { press: [], relief: [] }, id = gs.selectedCountry, p = gs.live && gs.live.pr, n = this.nodeOf(gs, id);
    if (!p || !p.a[id] || !n) return out;
    // thresholds are in units of how much each indicator REALLY moves in this engine (a 6-month move of 0.5 pt of inflation is normal, of 0.1 pt of unemployment is a lot)
    const a = p.a[id], b = this.metrics(n), I = this.MI, W = LIVE.trend, k = Math.sqrt(Math.max(2, this.prMonths(gs)) / 2), F = (v, d) => this.F(v, d);
    const has = i => a[i] != null && b[i] != null, sev = (d, th) => { const r = Math.abs(d) / (th * k); return r >= 4 ? 3 : r >= 2 ? 2 : 1; };
    const P = (idn, s, text) => out.press.push({ id: idn, sev: s, text }), R = (s, text) => out.relief.push({ sev: s, text });
    if (has(I.infl)) { const d = b[I.infl] - a[I.infl], t = `تورم از ${F(a[I.infl], 1)}٪ به ${F(b[I.infl], 1)}٪`;
      if (d >= W.infl * k && b[I.infl] >= 4) P('inflation', sev(d, W.infl), `${t} رسیده و فشار قیمتی را بیشتر کرده است`); else if (d <= -W.infl * k && a[I.infl] >= 4) R(sev(d, W.infl), `${t} کاهش یافته است`); }
    if (has(I.unemp)) { const d = b[I.unemp] - a[I.unemp], t = `بیکاری از ${F(a[I.unemp], 1)}٪ به ${F(b[I.unemp], 1)}٪`;
      if (d >= W.unemp * k && b[I.unemp] >= 6) P('unemployment', sev(d, W.unemp), `${t} افزایش یافته و بازار کار تحت فشار است`); else if (d <= -W.unemp * k && a[I.unemp] >= 6) R(sev(d, W.unemp), `${t} کاهش یافته است`); }
    if (has(I.sat)) { const d = b[I.sat] - a[I.sat], t = `رضایت مردم از ${F(a[I.sat], 0)} به ${F(b[I.sat], 0)}`;
      if (d <= -W.sat * k && b[I.sat] < 70) P('satisfaction', sev(d, W.sat), `${t} کاهش یافته است`); else if (d >= W.sat * k && a[I.sat] < 70) R(sev(d, W.sat), `${t} افزایش یافته است`); }
    if (has(I.growth)) { const d = b[I.growth] - a[I.growth], t = `رشد اقتصادی از ${F(a[I.growth], 1)}٪ به ${F(b[I.growth], 1)}٪`;
      if (d <= -W.growth * k && b[I.growth] < 5) P('slowdown', sev(d, W.growth), `${t} کند شده است`); else if (d >= W.growth * k && a[I.growth] < 5) R(sev(d, W.growth), `${t} شتاب گرفته است`); }
    const dr = v => v[I.debt] != null && v[I.gdp] > 0 ? v[I.debt] / v[I.gdp] * 100 : null, d0 = dr(a), d1 = dr(b);
    if (d0 != null && d1 != null) { const d = d1 - d0, t = `بدهی دولت از ${F(d0, 0)}٪ به ${F(d1, 0)}٪ GDP`; if (d >= W.debt * k && d1 >= 40) P('debt', sev(d, W.debt), `${t} رسیده است`); else if (d <= -W.debt * k && d0 >= 40) R(sev(d, W.debt), `${t} کاهش یافته است`); }
    const df = v => v[I.rev] > 0 && v[I.spend] != null ? Math.max(0, (v[I.spend] - v[I.rev]) / v[I.rev]) * 100 : null, f0 = df(a), f1 = df(b);
    if (f0 != null && f1 != null) { const d = f1 - f0; if (d >= W.def * k && f1 >= 8) P('budget', sev(d, W.def), `کسری بودجه به ${F(f1, 0)}٪ درآمد دولت رسیده است`); else if (d <= -W.def * k && f0 >= 8) R(sev(d, W.def), 'کسری بودجه کاهش یافته است'); }
    return out;
  },

  /* ---------------- after every 2-month step ---------------- */
  afterStep(gs, M) {
    try {
      this.ensure(gs); const nodes = this.nodes(gs);
      this.warMarkets(gs, M, nodes); this.watchMarkets(gs, M); this.watchChanges(gs, nodes); this.flushBuilds(gs); this.watchRelations(gs); this.watchCurrency(gs, nodes);
      this.prune(gs);
    } catch (e) { console.error('Live.afterStep', e); }   // the live layer must never break the clock
  },

  // War → markets. Every effect is a function of the damage the war REALLY did in this step (new damage / GDP, lost production).
  warMarkets(gs, M, nodes) {
    const L = gs.live, S = L.snap, W = LIVE.war, R = this.ranks(gs), m = this.mo(gs);
    const worldExp = {}, expVal = (n, k) => { const s = n.eco && n.eco.enabled && n.eco.resources && n.eco.resources[k]; return s && s.export > 0 ? s.export * s.unitValue : 0; };   // exports in value: units differ between countries, value does not
    ['oil', 'gas', 'iron', 'food', 'petchem'].forEach(k => { worldExp[k] = nodes.reduce((a, n) => a + expVal(n, k), 0); });
    let globalSev = 0; const exp = {}, hit = [];
    nodes.forEach(n => {
      const w = n.eco && n.eco.war, dmg = (w && w.damage) || 0, d0 = S.damage[n.id], p0 = S.prod[n.id] || {}, p1 = this.prodOf(n);
      S.damage[n.id] = dmg; S.prod[n.id] = p1;
      if (d0 == null || !(n.c.gdp > 0)) return;
      const loss = Math.max(0, dmg - d0) / n.c.gdp;
      if (loss < W.floor) return;                                         // no real damage → no effect (being at war is not an effect)
      const sev = lclamp(loss / W.full, 0, 1); hit.push({ id: n.id, loss, sev });
      L.cause[n.id] = { m, loss };
      if (M && M.stock) Stocks.addShock(M, { country: n.id, pct: -lclamp(W.stockK * loss * 100, 0, W.stockMax), steps: W.steps });   // the damaged country's own shares
      globalSev += (R.share[n.id] || 0) * sev;
      Object.keys(p1).forEach(k => {
        if (!(worldExp[k] > 0) || !n.eco.resources[k]) return;
        const drop = p0[k] > 0 ? Math.max(0, 1 - p1[k] / p0[k]) : 0, share = expVal(n, k) / worldExp[k];
        exp[k] = (exp[k] || 0) + share * Math.max(sev * W.disrupt, lclamp(drop / 0.15, 0, 1));    // disruption of the exports of this country (heavy damage or lost production)
      });
    });
    if (!M) return hit;
    if (globalSev >= W.minGlob) Stocks.addShock(M, { pct: -lclamp(W.globK * globalSev, 0, W.globMax), steps: W.steps });          // the big economy is hurt: the whole market feels it
    if (globalSev >= W.minCrypto && M.crypto && M.crypto.enabled && typeof Crypto !== 'undefined') Crypto.addShock(M, { pct: -lclamp(W.cryptoK * globalSev, 0, W.cryptoMax), steps: W.steps });
    Object.keys(exp).forEach(k => {
      if (exp[k] < W.minRes) return;
      const pct = lclamp(W.resK * exp[k], 0, W.resMax);
      Commodity.addShock(M, { res: k, pct, steps: W.steps, reason: 'اختلال جنگ' });
      L.cause[k] = { m, pct };
      if (k === 'oil' || k === 'gas') this.importChain(gs, M, nodes, k, pct);
    });
    return hit;
  },
  // Supply disruption of oil / gas hurts the shares of the countries that depend on imports and helps energy companies (market layer only)
  importChain(gs, M, nodes, k, pct) {
    const W = LIVE.war, have = new Set(Object.values(M.stock.cos).map(co => co.country).filter(Boolean));
    nodes.forEach(n => {
      if (!have.has(n.id) || !n.eco || !n.eco.resources || !n.eco.resources[k]) return;
      const s = n.eco.resources[k], dep = s.consumption > 0 ? lclamp(1 - s.production / s.consumption, 0, 1) : 0;
      if (dep >= 0.3) Stocks.addShock(M, { country: n.id, pct: -lclamp(W.importK * pct * dep, 0, 8), steps: W.steps });
    });
    Stocks.addShock(M, { sector: 'energy', pct: lclamp(W.energyK * pct, 0, 15), steps: W.steps });
  },

  // Market news: only from real price moves between two steps
  watchMarkets(gs, M) {
    const L = gs.live, S = L.snap, C = LIVE.crash, K = LIVE.move, m = this.mo(gs);
    if (!M || !M.stock) return;
    const mc = this.mcaps(M), idx = M.stock.index, prev = S.mc, idx0 = S.idx, px = this.prices(M), px0 = S.px || null;
    S.mc = mc; S.idx = idx; S.px = px;
    // a market «crash» must be broad: the share of companies that really fell. One company going bankrupt in a small market is a company event, not a crash.
    const cos = Object.values(M.stock.cos), cnt = {}, down = {}; let downAll = 0;
    if (px0) cos.forEach(co => { const p0 = px0[co.sym]; if (!(p0 > 0)) return; if (co.country) cnt[co.country] = (cnt[co.country] || 0) + 1; if (co.price <= 0.94 * p0 && co.country) down[co.country] = (down[co.country] || 0) + 1; if (co.price <= 0.97 * p0) downAll++; });
    const crisis = M.stock.crisis && M.stock.crisis.left > 0;
    if (prev && idx0 > 0) {
      const wch = idx / idx0 - 1;
      if (!crisis && wch <= C.world2 && downAll / Math.max(1, cos.length) >= C.breadth && this.cooled(gs, 'crash:world', C.cool)) {
        const lvl = wch <= C.world3 ? 3 : 2;
        this.say(gs, `بازار سهام جهانی در یک دوره ${lpct(wch * 100)} ارزش از دست داد.`, '📉 بازار سهام', { kind: 'crash_world', lvl, ticker: `بازار سهام جهانی با افت ${lfa(Math.abs(wch * 100).toFixed(0))}٪ روبه‌رو شد`, key: `crash:world:${m}` });
      }
      Object.keys(mc).forEach(id => {
        if (!(prev[id] > 0)) return;
        const ch = mc[id] / prev[id] - 1;
        if ((cnt[id] || 0) < C.minCos || (down[id] || 0) / cnt[id] < C.breadth) return;                    // needs several companies, most of them down
        if (!(ch <= C.country && (ch - wch <= C.countryRel || (!crisis && ch <= C.countryHard)))) return;
        if (!this.cooled(gs, 'crash:' + id, C.cool)) return;
        const war = L.cause[id] && m - L.cause[id].m <= 2, nmf = this.name(id), T = this.tierCount(gs, [id]);
        const why = war ? ' در پی خسارت‌های جنگ' : '';
        this.say(gs, `بورس ${nmf}${why} ${lpct(ch * 100)} افت کرد.`, '📉 بورس', { kind: 'crash_country', lvl: T.major >= 1 || ch <= C.countryHard ? 3 : 2, parties: [id], ticker: `بورس ${nmf}${why} با افت شدید ${lpct(ch * 100)} روبه‌رو شد`, key: `crash:${id}:${m}` });
      });
    }
    // commodity: change over the last 3 steps (6 months), so a gradual shock is seen as one move
    const CM = M.commodity;
    (typeof COMMODITIES !== 'undefined' ? COMMODITIES : []).forEach(d => {
      const h = CM.hist[d.key] || []; if (h.length < 4) return;
      const ch = h[h.length - 1] / h[h.length - 4] - 1, energy = d.key === 'oil' || d.key === 'gas', war = L.cause[d.key] && m - L.cause[d.key].m <= 6;
      let lvl = 0, up = ch > 0;
      if (energy) { if (ch >= K.energyUp) lvl = ch >= K.energyUp3 ? 3 : 2; else if (ch <= K.energyDown) lvl = 2; } else if (Math.abs(ch) >= K.otherAbs) lvl = 1;
      if (!lvl || !this.cooled(gs, `cm:${d.key}:${up ? 'up' : 'down'}`, K.cool)) return;
      const txt = up ? `قیمت جهانی ${d.fa} در شش ماه ${lpct(ch * 100)} بالا رفت${war ? '؛ اختلال ناشی از جنگ در تولید و صادرات بر بازار فشار آورد' : ''}.`
        : `قیمت جهانی ${d.fa} در شش ماه ${lpct(ch * 100)} کاهش یافت.`;
      this.say(gs, txt, `${d.icon} بازار کالا`, { kind: energy ? (up ? 'oil_up' : 'oil_down') : 'commodity', lvl, ticker: txt.replace(/\.$/, ''), key: `cm:${d.key}:${up ? 'up' : 'down'}:${m}` });
    });
  },

  /* ======================= v0.10.4: real changes of every period =======================
   * metrics(n) reads the REAL state of a country (the player: gameState; the others: gameState.world, the same state World.stepAll changes).
   * A period = one Time Advance (2 / 6 / 12 months): a snapshot of all 195 countries is taken before it and after it.
   * Nothing is cached between periods: every value shown is read from the live state, or from the two snapshots of the last period.
   * ============================================================================================ */
  MI: { gdp: 0, growth: 1, pop: 2, infl: 3, unemp: 4, treas: 5, rev: 6, spend: 7, debt: 8, sat: 9, built: 10, prod: 11, mis: 12, wb: 13, fx: 14 },
  metrics(n) {
    const c = n.c, e = n.eco, en = !!(e && e.enabled), b = en && e.lastBudget || null, rnd = v => v == null || !isFinite(v) ? null : +Number(v).toPrecision(6);
    let prod = null, mis = null, wb = null;
    if (en && e.resources) { prod = 0; Object.keys(e.resources).forEach(k => { const s = e.resources[k]; if (s && s.unitValue) prod += s.production * s.unitValue; }); }
    if (en && e.mil && e.mil.stock) mis = Object.values(e.mil.stock).reduce((a, v) => a + (+v || 0), 0);
    if (en && e.built) wb = PROJECT_TYPES.filter(t => t.war).reduce((a, t) => a + (e.built[t.key] || 0), 0);
    return [c.gdp, c.economicGrowth, c.population, c.inflation, c.unemployment, n.t, b ? b.revenue : null, b ? b.spending : null, en ? e.debt : null, en ? e.satisfaction : null,
      en && typeof buildingsOf === 'function' ? buildingsOf(e) : null, prod, mis, wb, en && e.cb ? e.cb.score : null].map(rnd);
  },
  nodeOf(gs, id) { return this.nodes(gs).find(n => n.id === id) || null; },
  snapAll(gs) { const o = {}; this.nodes(gs).forEach(n => { o[n.id] = this.metrics(n); }); return o; },
  periodStart(gs) { const L = this.ensure(gs); L.pend = { from: gs.gameDate.toISOString(), a: this.snapAll(gs) }; },
  periodEnd(gs) {
    const L = this.ensure(gs), P = L.pend; if (!P) return null;
    L.pr = { from: P.from, to: gs.gameDate.toISOString(), a: P.a, b: this.snapAll(gs) }; L.pend = null;
    return L.pr;
  },
  prMonths(gs) { const p = gs.live && gs.live.pr; if (!p) return 0; const a = new Date(p.from), b = new Date(p.to); return (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + b.getUTCMonth() - a.getUTCMonth(); },
  monthsFa(mo) { return mo === 2 ? 'دو ماه گذشته' : mo === 6 ? 'شش ماه گذشته' : mo === 12 ? 'یک سال گذشته' : `${lfa(mo)} ماه گذشته`; },
  F(v, d = 1) { return typeof fa === 'function' ? fa(v, d) : lfa(Number(v).toFixed(d)); },

  // Rows of «what changed in the last period» for one country. scope 'public' = only what the Ranking already shows for every country.
  // A row exists only if the change is real and big enough to be worth a line (thresholds in LIVE.show); nothing is invented.
  changeRows(gs, id, scope) {
    const p = gs.live && gs.live.pr; if (!p || !p.a[id] || !p.b[id]) return [];
    const a = p.a[id], b = p.b[id], I = this.MI, S = LIVE.chgShow, F = (v, d) => this.F(v, d), M = v => this.money(v), gdpB = b[I.gdp] || 0, out = [];
    const rel = (k) => (a[k] != null && b[k] != null && a[k] > 0) ? (b[k] / a[k] - 1) * 100 : null;
    const row = (key, label, d, th, good, text, from, to, fmt) => { if (d == null || !isFinite(d) || Math.abs(d) < th) return; out.push({ key, label, d, up: d > 0, good: good == null ? null : (d > 0) === good, sig: Math.abs(d) / th, text, from, to, fmt }); };
    const pctTxt = d => F(Math.abs(d), Math.abs(d) < 10 ? 1 : 0) + '٪';
    const mk = (key, label, k, th, good, upT, downT, fmt) => { const d = rel(k); row(key, label, d, th, good, d == null ? '' : (d > 0 ? upT : downT).replace('{x}', pctTxt(d)), a[k], b[k], fmt); };
    mk('gdp', 'GDP', I.gdp, S.gdp, true, 'اقتصاد در این دوره {x} رشد کرد.', 'اقتصاد در این دوره {x} کوچک شد.', M);
    if (a[I.growth] != null && b[I.growth] != null) { const d = b[I.growth] - a[I.growth]; row('growth', 'رشد اقتصادی', d, 0.1, true, `نرخ رشد از ${F(a[I.growth], 1)}٪ به ${F(b[I.growth], 1)}٪ ${d > 0 ? 'افزایش یافت' : 'کاهش یافت'}.`, a[I.growth], b[I.growth], v => F(v, 1) + '٪'); }
    mk('pop', 'جمعیت', I.pop, S.pop, true, 'جمعیت {x} افزایش یافت.', 'جمعیت {x} کاهش یافت.', v => typeof people === 'function' ? people(v) : F(v, 2));
    if (scope !== 'public') {
      mk('rev', 'درآمد دولت', I.rev, S.rev, true, 'درآمد دولت {x} افزایش یافت.', 'درآمد دولت {x} کاهش یافت.', M);
      mk('spend', 'هزینه‌های دولت', I.spend, S.spend, null, 'هزینه‌های دولت {x} افزایش یافت.', 'هزینه‌های دولت {x} کاهش یافت.', M);
    }
    mk('debt', 'بدهی', I.debt, S.debt, false, 'بدهی {x} افزایش یافت.', 'بدهی {x} کاهش یافت.', M);
    if (a[I.treas] != null && b[I.treas] != null && gdpB > 0) { const d = b[I.treas] - a[I.treas]; row('treas', 'خزانه', d / gdpB * 100, S.treas, true, `خزانه ${M(Math.abs(d))} ${d > 0 ? 'افزایش' : 'کاهش'} یافت.`, a[I.treas], b[I.treas], M); }
    if (scope !== 'public') {
      [['infl', 'تورم', false], ['unemp', 'بیکاری', false]].forEach(([k, lab, good]) => { if (a[I[k]] != null && b[I[k]] != null) { const d = b[I[k]] - a[I[k]]; row(k, lab, d, S.pp, good, `${lab} از ${F(a[I[k]], 1)}٪ به ${F(b[I[k]], 1)}٪ ${d > 0 ? 'افزایش یافت' : 'کاهش یافت'}.`, a[I[k]], b[I[k]], v => F(v, 1) + '٪'); } });
      if (a[I.sat] != null && b[I.sat] != null) { const d = b[I.sat] - a[I.sat]; row('sat', 'رضایت مردم', d, S.sat, true, `رضایت مردم از ${F(a[I.sat], 0)} به ${F(b[I.sat], 0)} ${d > 0 ? 'افزایش یافت' : 'کاهش یافت'}.`, a[I.sat], b[I.sat], v => F(v, 0)); }
    }
    if (a[I.built] != null && b[I.built] != null) { const d = b[I.built] - a[I.built]; row('built', 'ساختمان‌ها', d, 1, true, d > 0 ? `${F(d, 0)} ساختمان جدید ساخته شد.` : `${F(-d, 0)} ساختمان از بین رفت.`, a[I.built], b[I.built], v => F(v, 0)); }
    if (scope !== 'public') {
      mk('prod', 'تولید منابع', I.prod, S.prod, true, 'تولید منابع {x} افزایش یافت.', 'تولید منابع {x} کاهش یافت.', v => F(v, 1));
      if (a[I.mis] != null && b[I.mis] != null) { const d = b[I.mis] - a[I.mis]; row('mis', 'ذخیره‌ی موشکی', d, S.mis, null, `ذخیره‌ی موشکی ${F(Math.abs(d), 0)} فروند ${d > 0 ? 'افزایش' : 'کاهش'} یافت.`, a[I.mis], b[I.mis], v => F(v, 0)); }
      if (a[I.wb] != null && b[I.wb] != null) { const d = b[I.wb] - a[I.wb]; row('wb', 'ساختمان‌های جنگی', d, 1, null, d > 0 ? `${F(d, 0)} ساختمان جنگی جدید آماده شد.` : `${F(-d, 0)} ساختمان جنگی از بین رفت.`, a[I.wb], b[I.wb], v => F(v, 0)); }
    }
    if (scope === 'public' && a[I.fx] != null && b[I.fx] != null) { const d = b[I.fx] - a[I.fx]; row('fx', 'ارزش پول ملی', d, 0.5, true, '', a[I.fx], b[I.fx], v => F(v, 0)); }
    return out;
  },
  // The lines of the Country page: the most meaningful changes first (size relative to the smallest change worth showing), at most maxLines
  changeLines(gs, id) {
    const rows = this.changeRows(gs, id, id === gs.selectedCountry ? 'full' : 'public'), keep = new Set(rows.slice().sort((x, y) => y.sig - x.sig).slice(0, LIVE.chgShow.maxLines).map(r => r.key));
    return rows.filter(r => keep.has(r.key));
  },
  // Important events (level ≥ 2) of the last months that name this country: the same events that are in News and on the ticker
  recentFor(gs, id, max = 2) {
    const L = this.ensure(gs), m = this.mo(gs);
    return L.items.filter(x => x.p && x.p.includes(id) && x.lvl >= 2 && m - x.m <= 6).sort((a, b) => this.score(b, m) - this.score(a, m)).slice(0, max);
  },

  // The single entry for an event found by comparing real states. News, ticker and the Country page all read what this writes.
  TITLES: { gdp_drop: '📉 اقتصاد', gdp_boom: '📈 اقتصاد', inflation_surge: '🔥 تورم', inflation_fall: '📉 تورم', debt_surge: '🏦 بدهی', debt_cut: '🏦 بدهی', budget_crisis: '🏛️ بودجه', production_drop: '🏭 تولید', production_boom: '🏭 تولید', unemployment_surge: '🧑‍💼 بازار کار', unrest: '⚠️ نارضایتی', crisis_npc: '🔻 بحران اقتصادی' },
  // Change events are collected for the whole step and only the most important few are written: a normal step never floods the News
  queue(gs, kind, text, lvl, parties) { (this._q = this._q || []).push({ kind, text, lvl, parties }); },
  flushQueue(gs) {
    const q = (this._q || []).splice(0), R = this.ranks(gs).rank, SMALL = ['budget_crisis', 'production_drop', 'production_boom', 'unemployment_surge', 'unrest', 'debt_surge', 'debt_cut'];
    const ok = q.filter(e => { const id = e.parties[0]; return id === gs.selectedCountry || (R[id] || 999) <= LIVE.mid || !SMALL.includes(e.kind); });       // budget / labour / debt troubles of tiny economies are not world news
    ok.sort((a, b) => b.lvl - a.lvl || (R[a.parties[0]] || 999) - (R[b.parties[0]] || 999));
    let rest = LIVE.maxChangeNews;
    ok.forEach(e => { if (e.lvl >= 3 || e.parties[0] === gs.selectedCountry) this.emit(gs, e.kind, e.text, e.lvl, e.parties); else if (rest > 0) { rest--; this.emit(gs, e.kind, e.text, e.lvl, e.parties); } });
  },
  emit(gs, kind, text, lvl, parties, key) {
    const id = parties[0], rk = this.rankOf(gs, id), player = id === gs.selectedCountry;
    if (!player && rk > LIVE.mid) lvl = Math.max(1, lvl - 1);                  // small economies: the same event matters less to the world
    this.say(gs, text + '.', this.TITLES[kind] || '📰', { kind, lvl, parties, key: `${kind}:${id}:${this.mo(gs)}`, ticker: text });
  },

  // After every step: each country's real state against its own state one step and 12 months ago.
  watchChanges(gs, nodes) {
    const L = gs.live, X = LIVE.crisis, K = LIVE.chg, I = this.MI, m = this.mo(gs), R = this.ranks(gs), F = (v, d) => this.F(v, d);
    nodes.forEach(n => {
      if (!n.c || !n.eco || !n.eco.enabled || n.c.economicGrowth == null) return;
      const id = n.id, f = L.flags[id] || (L.flags[id] = {}), H = L.hist[id] || (L.hist[id] = []), cur = this.metrics(n), p1 = H[H.length - 1], p6 = H.length >= K.win ? H[H.length - K.win] : null;
      H.push(cur); while (H.length > K.win) H.shift();
      const nm = n.c.nameFa, rk = R.rank[id] || 999, major = rk <= LIVE.major, war = !!(L.cause[id] && m - L.cause[id].m <= 6), why = war ? ' (در پی خسارت‌های جنگ)' : '';
      const g = n.c.economicGrowth, inf = n.c.inflation, ch = (a, b) => a != null && b != null && a > 0 ? b / a - 1 : null;
      const gStep = p1 ? ch(p1[I.gdp], cur[I.gdp]) : null, gYear = p6 ? ch(p6[I.gdp], cur[I.gdp]) : null;
      // growth / inflation hysteresis of the v0.10.3 crises (kept; they now share the cooldown of the new events)
      if (g > X.growth + 1.5) f.rec = false; if (inf != null && inf < X.inflation - 10) f.inf = false;
      // --- GDP: a fall (one step or one year) or a boom, relative to the country's own GDP
      let gdpDone = false;
      if ((gStep != null && gStep <= K.gdpStep) || (gYear != null && gYear <= K.gdpYear)) {
        const sudden = gStep != null && gStep <= K.gdpStep, x = Math.abs(sudden ? gStep : gYear) * 100, lvl = (gStep != null && gStep <= K.gdpStep3) || (gYear != null && gYear <= K.gdpYear3) ? 3 : 2;
        if (this.cooled(gs, 'ev:gdp:' + id, K.cool)) this.queue(gs, 'gdp_drop', `اقتصاد ${nm} در ${sudden ? 'یک دوره' : 'یک سال گذشته'} ${F(x, 1)}٪ کوچک شد${why}`, lvl, [id]);
        gdpDone = true;
      } else if (g <= X.growth && !f.rec) {
        f.rec = true;
        if (this.cooled(gs, 'ev:gdp:' + id, X.cool)) this.queue(gs, 'crisis_npc', `اقتصاد ${nm}${why} وارد رکود عمیق شد؛ رشد اقتصادی به ${lpct(g, 1)} منفی رسید`, rk <= LIVE.major ? 3 : 2, [id]);
        gdpDone = true;
      }
      if (!gdpDone && gYear != null && gYear >= K.boomYear && this.cooled(gs, 'ev:boom:' + id, K.cool)) this.queue(gs, 'gdp_boom', `اقتصاد ${nm} در یک سال گذشته ${F(gYear * 100, 1)}٪ رشد کرد`, gYear >= K.boomYear3 && major ? 3 : 2, [id]);
      // --- inflation: a real surge (not a threshold crossing alone)
      if (p6 && p6[I.infl] != null && inf != null && inf - p6[I.infl] >= Math.max(K.inflRise, 0.25 * p6[I.infl]) && inf >= K.inflMin) {   // a rise must be big against the country's OWN level: 133 → 140 % is not a surge
        if (this.cooled(gs, 'ev:inf:' + id, K.cool)) { f.inf = true; this.queue(gs, 'inflation_surge', `تورم در ${nm} در یک سال از ${F(p6[I.infl], 1)}٪ به ${F(inf, 1)}٪ رسید`, inf >= K.inflHigh || inf - p6[I.infl] >= 15 ? 3 : 2, [id]); }
      } else if (inf != null && inf >= X.inflation && !f.inf) {
        f.inf = true;
        if (this.cooled(gs, 'ev:inf:' + id, X.cool)) this.queue(gs, 'crisis_npc', `تورم در ${nm} از ${lpct(X.inflation)} گذشت و اقتصاد با بحران قیمت‌ها روبه‌رو شد`, rk <= LIVE.major ? 3 : 2, [id]);
      } else if (p6 && p6[I.infl] != null && inf != null && inf - p6[I.infl] <= K.inflFall && p6[I.infl] >= K.inflFallFrom && this.cooled(gs, 'ev:infdown:' + id, K.cool))
        this.queue(gs, 'inflation_fall', `تورم در ${nm} در یک سال از ${F(p6[I.infl], 1)}٪ به ${F(inf, 1)}٪ کاهش یافت`, 1, [id]);
      // --- debt as a share of the country's own GDP
      const dr = v => v && v[I.debt] != null && v[I.gdp] > 0 ? v[I.debt] / v[I.gdp] * 100 : null, d0 = dr(p6), d1 = dr(cur);
      if (d0 != null && d1 != null) {
        if (d1 - d0 >= K.debtRise && this.cooled(gs, 'ev:debt:' + id, K.cool)) this.queue(gs, 'debt_surge', `بدهی دولت ${nm} در یک سال از ${F(d0, 0)}٪ به ${F(d1, 0)}٪ GDP رسید`, d1 - d0 >= K.debtRise3 && major ? 3 : 2, [id]);
        else if (d1 - d0 <= K.debtFall && this.cooled(gs, 'ev:debtcut:' + id, K.cool)) this.queue(gs, 'debt_cut', `بدهی دولت ${nm} در یک سال از ${F(d0, 0)}٪ به ${F(d1, 0)}٪ GDP کاهش یافت`, 1, [id]);
      }
      // --- budget crisis: the real deficit of the last step against the government's own revenue
      const lb = n.eco.lastBudget, def = lb && lb.revenue > 0 && lb.balance < 0 ? -lb.balance / lb.revenue : 0;
      if (def < K.deficitClear) f.def = false;
      else if (def >= K.deficit && !f.def) { f.def = true; if (this.cooled(gs, 'ev:def:' + id, K.cool)) this.queue(gs, 'budget_crisis', def >= 1 ? `کسری بودجه‌ی ${nm} از کل درآمد دولت فراتر رفت و بودجه وارد بحران شد` : `کسری بودجه‌ی ${nm} به ${F(def * 100, 0)}٪ درآمد دولت رسید و بودجه وارد بحران شد`, major ? 3 : 2, [id]); }
      // --- production of resources (damage, lost buildings, big expansion)
      const pStep = p1 ? ch(p1[I.prod], cur[I.prod]) : null, pYear = p6 ? ch(p6[I.prod], cur[I.prod]) : null;
      if ((pStep != null && pStep <= K.prodStep) || (pYear != null && pYear <= K.prodYear)) {
        const sudden = pStep != null && pStep <= K.prodStep, x = Math.abs(sudden ? pStep : pYear) * 100;
        if (this.cooled(gs, 'ev:prod:' + id, K.cool)) this.queue(gs, 'production_drop', `تولید منابع ${nm} در ${sudden ? 'یک دوره' : 'یک سال گذشته'} ${F(x, 0)}٪ کاهش یافت${why}`, (pStep != null && pStep <= K.prodStep3) || (pYear != null && pYear <= K.prodYear3) ? 3 : 2, [id]);
      } else if (pYear != null && pYear >= K.prodBoom && this.cooled(gs, 'ev:produp:' + id, K.cool)) this.queue(gs, 'production_boom', `تولید منابع ${nm} در یک سال ${F(pYear * 100, 0)}٪ افزایش یافت`, 1, [id]);
      // --- labour market and public mood
      if (p6 && p6[I.unemp] != null && n.c.unemployment != null && n.c.unemployment - p6[I.unemp] >= K.unempRise && n.c.unemployment >= K.unempMin && this.cooled(gs, 'ev:unemp:' + id, K.cool))
        this.queue(gs, 'unemployment_surge', `بیکاری در ${nm} در یک سال از ${F(p6[I.unemp], 1)}٪ به ${F(n.c.unemployment, 1)}٪ رسید`, 2, [id]);
      if (p6 && p6[I.sat] != null && cur[I.sat] != null && cur[I.sat] - p6[I.sat] <= K.satFall && cur[I.sat] < K.satMax && this.cooled(gs, 'ev:sat:' + id, K.cool))
        this.queue(gs, 'unrest', `رضایت عمومی در ${nm} در یک سال از ${F(p6[I.sat], 0)} به ${F(cur[I.sat], 0)} کاهش یافت`, 2, [id]);
    });
    this.flushQueue(gs);
  },

  /* ======================= v0.10.5: world-wide news from the real events of every country =======================
   * npcEvents: World.step hands over the events that Economy.step ALREADY produces for every NPC (they were thrown away before).
   * Construction news is ranked by the real cost of the building against the world (cost = costShare × the country's GDP) and only the biggest
   * few per step are kept, so ordinary building in small countries never becomes news. Everything goes through emit() → Sim.addNews.
   * ============================================================================================================ */
  npcEvents(gs, n, events) {
    if (!gs || !gs.live || !events || !events.length || !n || !n.c) return;
    const L = gs.live, id = n.c.id, nm = n.c.nameFa, rk = this.rankOf(gs, id), m = this.mo(gs);
    events.forEach(t => {
      let r;
      if ((r = /^پروژه (.+) در (.+) تکمیل شد\.$/.exec(t))) {
        const type = (typeof PROJECT_TYPES !== 'undefined' ? PROJECT_TYPES : []).find(x => x.fa === r[1]); if (!type || !(n.c.gdp > 0)) return;
        const cost = type.costShare * n.c.gdp, energy = ['oilref', 'gasref', 'power'].includes(type.key);              // $B
        const lvl = cost >= 20 && rk <= 25 ? 2 : (cost >= 10 || (energy && cost >= 5)) && rk <= 40 ? 1 : 0;
        if (lvl > 0) (L.pendBuild = L.pendBuild || []).push({ id, nm, type: type.fa, key: type.key, cost, lvl });
      } else if ((r = /^کمبود (.+) در (.+)؛/.exec(t))) {
        if (rk <= LIVE.mid && this.cooled(gs, `ev:short:${id}:${r[1]}`, 12)) this.say(gs, t, '⚠️ کمبود منابع', { kind: 'shortage', lvl: rk <= LIVE.major ? 2 : 1, parties: [id], key: `shortage:${id}:${r[1]}:${m}`, ticker: `کمبود ${r[1]} در ${nm} فشار بر اقتصاد و رضایت مردم را بیشتر کرد` });
      } else if ((r = /^ذخایر (.+) (.+) تمام شد\.$/.exec(t))) {
        if (rk <= LIVE.mid && this.cooled(gs, `ev:res:${id}:${r[1]}`, 24)) this.say(gs, t, '🛢️ ذخایر', { kind: 'reserves', lvl: /نفت|گاز/.test(r[1]) && rk <= LIVE.major ? 2 : 1, parties: [id], key: `reserves:${id}:${r[1]}:${m}`, ticker: t.replace(/\.$/, '') });
      }
    });
  },
  flushBuilds(gs) {
    const L = gs.live, P = L.pendBuild || []; L.pendBuild = [];
    P.sort((a, b) => b.cost - a.cost).slice(0, LIVE.maxBuildNews).forEach(b => {
      const text = `${b.nm} ${b.type} جدیدی را به بهره‌برداری رساند؛ هزینه‌ی ساخت حدود ${this.money(b.cost)}`;
      this.say(gs, text + '.', '🏗️ ساخت‌وساز', { kind: 'build', lvl: b.lvl, parties: [b.id], key: `build:${b.id}:${b.key}:${this.mo(gs)}`, ticker: text });
    });
  },
  // Relations that really moved (the value of Dip.rel since the last look), only between countries that matter; a worsening that comes from a war,
  // a cut of relations or a sanction is not repeated here (those events have their own news)
  watchRelations(gs) {
    if (typeof Dip === 'undefined') return;
    const d = Dip.ensure(gs), L = gs.live, B = L.relBase || (L.relBase = {}), m = this.mo(gs), R = this.ranks(gs).rank;
    Object.keys(d.dev || {}).forEach(k => {
      const [a, b] = k.split('|'); if (!a || !b) return;
      const ra = R[a] || 999, rb = R[b] || 999, me = a === gs.selectedCountry || b === gs.selectedCountry;
      if (!(me || Math.min(ra, rb) <= LIVE.major || (ra <= LIVE.mid && rb <= LIVE.mid))) return;
      const v = Dip.rel(a, b), o = B[k];
      if (!o) { B[k] = { v, m }; return; }
      const dv = v - o.v;
      if (Math.abs(dv) >= LIVE.relMove) {
        const quiet = dv > 0 || !(Dip.atWar(a, b) || d.cut[k] != null || d.sanctions.some(x => (x.by === a && x.target === b) || (x.by === b && x.target === a)));
        B[k] = { v, m };
        const lvl = Math.min(ra, rb) <= LIVE.major && Math.max(ra, rb) <= LIVE.major ? 2 : 1;
        if (quiet && this.cooled(gs, 'ev:rel:' + k, 12)) { const t = `روابط ${Dip.name(a)} و ${Dip.name(b)} ${dv > 0 ? 'بهبود یافت' : 'بدتر شد'}؛ شاخص رابطه از ${this.F(o.v, 0)} به ${this.F(v, 0)} رسید`; this.say(gs, t + '.', '🤝 دیپلماسی', { kind: 'rel_change', lvl, parties: [a, b], key: `rel:${k}:${m}`, ticker: t }); }
      } else if (m - o.m >= 24) B[k] = { v, m };                   // drift over a long time is re-based, not reported
    });
  },
  // The national currency collapsing into the worst bands (real state of the central bank), once per crisis
  watchCurrency(gs, nodes) {
    const L = gs.live, R = this.ranks(gs).rank;
    nodes.forEach(n => {
      const sc = n.eco && n.eco.enabled && n.eco.cb ? n.eco.cb.score : null; if (sc == null) return;
      const f = L.flags[n.id] || (L.flags[n.id] = {}), low = sc < 61;
      if (!low) { f.fx = false; return; }
      if (f.fx || (R[n.id] || 999) > LIVE.mid) { f.fx = true; return; }
      f.fx = true;
      if (this.cooled(gs, 'ev:fx:' + n.id, 18)) { const t = `ارزش پول ملی ${n.c.nameFa} به سطح «${typeof CentralBank !== 'undefined' ? CentralBank.state(sc).text : 'بحران'}» رسید`; this.say(gs, t + '.', '💱 ارز', { kind: 'fx_crisis', lvl: (R[n.id] || 999) <= LIVE.major ? 3 : 2, parties: [n.id], key: `fx:${n.id}:${this.mo(gs)}`, ticker: t }); }
    });
  }
};
if (typeof module !== 'undefined') module.exports = { LIVE, Live };
