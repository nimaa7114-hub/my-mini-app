'use strict';
/* =========================================================
 * Diplomacy economy (v0.10.2): sanctions, trade contracts, intelligence operations. Extends Dip (diplomacy.js).
 *
 * Sanctions never subtract a fixed GDP number. Dip.recomputeFx() builds, once per step and per country, a small set of modifiers (eco.dipFx) from
 *   coverage (how much of the target's trade the sanctioning group represents) × openness × (1 − evasion);
 * the existing Economy.step reads eco.dipFx exactly ONCE per step (export revenue, import shortage, inflation, growth) and Dip.step moves the currency score once.
 * Contracts move real units between the two countries' reserves and real money between their treasuries.
 * ======================================================= */
const SANC = {
  level: { limited: 0.35, broad: 0.7, severe: 1 }, mode: { full: 1, limited: 0.4 },
  levelFa: { limited: 'محدود', broad: 'گسترده', severe: 'شدید' },
  domainFa: { trade: 'صادرات و واردات', resources: 'منابع و کالاها', finance: 'مبادلات مالی', market: 'دسترسی به بازار', energy: 'بخش انرژی', industry: 'صنایع', companies: 'همکاری شرکت‌ها', broad: 'تحریم گستردهٔ اقتصادی' },
  chan: { exp: ['trade', 'resources', 'energy', 'market'], imp: ['trade', 'resources', 'industry'], fin: ['finance', 'companies'], ind: ['industry', 'companies', 'energy'] },
  react: { full: 'پیوست (کامل)', limited: 'پیوست (محدود)', ignore: 'نادیده گرفت', oppose: 'مخالفت کرد', aid: 'به کشور تحریم‌شده کمک کرد', profit: 'از فرصت تجاری استفاده کرد' },
  counterCost: { bypass: 0.015, diversify: 0.02, domestic: 0.025, import: 0.02, shield: 0.04 },
  counterFa: { bypass: 'دور زدن تحریم', diversify: 'تغییر شرکای تجاری', domestic: 'توسعهٔ تولید داخلی', import: 'کاهش وابستگی به واردات', shield: 'استفاده از ذخایر ارزی' },
  stepGain: 0.12, maxLevel: 0.6
};
const CONTRACT_RES = ['oil', 'gas', 'iron', 'food', 'electricity', 'petchem'];
// v0.10.2: every contract keeps its record after it stops; the status says how it ended (ended = completed in full, expired = the term ran out with most of it undelivered)
const CONTRACT_STATUS = { active: 'فعال', ended: 'تکمیل‌شده', expired: 'منقضی‌شده', cancelled: 'لغوشده', failed: 'شکست‌خورده', breached: 'نقض‌شده' };

Object.assign(Dip, {
  /* ================= trade weights (gravity) ================= */
  tradeW(a, b) {
    const k = 'tw' + this.key(a, b); if (this._cache[k] != null) return this._cache[k];
    const d = this.dist(a, b) || 8000, r = Math.max(-100, Math.min(100, this.rel(a, b)));
    return (this._cache[k] = Math.sqrt(this.gdpOf(a) * this.gdpOf(b)) / Math.pow(1 + d / 2500, 0.8) * Math.max(0.35, Math.min(1.7, 1 + r / 150)));
  },
  partnerShares(id) {
    const k = 'ps' + id; if (this._cache[k]) return this._cache[k];
    const w = {}; let tot = 0; this.ids().forEach(o => { if (o === id) return; w[o] = this.tradeW(id, o); tot += w[o]; });
    Object.keys(w).forEach(o => { w[o] /= tot || 1; }); return (this._cache[k] = w);
  },
  openness(id) {
    const n = this.node(id); if (!n || !n.eco || !n.eco.resources || !(n.c.gdp > 0)) return 0.4;
    const exp = Object.values(n.eco.resources).reduce((s, r) => s + (r.exportRevenue || 0), 0) * 2;      // per year
    return Math.max(0.3, Math.min(1, 0.3 + 4 * exp / n.c.gdp));
  },
  counterOf(id) { const d = this.ensure(this.gs()); return d.counter[id] || (d.counter[id] = { bypass: 0, diversify: 0, domestic: 0, import: 0, shield: 0 }); },

  /* ================= sanctions ================= */
  domainsOf(level, doms) { const base = ['trade', 'resources', 'finance', 'market', 'energy', 'industry', 'companies']; if (!doms || !doms.length) doms = level === 'limited' ? ['finance'] : level === 'broad' ? ['trade', 'finance'] : ['trade', 'finance', 'energy']; return doms.includes('broad') ? base : doms.filter(x => base.includes(x)); },
  imposeSanction(from, to, p = {}) {
    const gs = this.gs(), d = this.ensure(gs), level = SANC.level[p.level] ? p.level : 'limited', doms = this.domainsOf(level, p.domains), nf = this.name(from), nt = this.name(to);
    if (this.sanctionsOn(to).some(s => s.by === from)) return { ok: false, msg: 'این تحریم از قبل وجود دارد.' };
    const s = { id: this.id(d), by: from, target: to, level, domains: doms, start: this.month(gs), coalition: [], reactions: {}, retaliation: !!p.retaliation, seed: false };
    d.sanctions.push(s); this.touch();
    this.shift(from, to, { limited: -6, broad: -10, severe: -14 }[level], 'sanction'); this.addTension(from, to, { limited: 6, broad: 12, severe: 18 }[level]);
    this.record(from, to, 'sanction', true, `تحریم ${SANC.levelFa[level]} علیه ${nt}`);
    this.say(`${nf} ${s.retaliation ? 'در پاسخ متقابل ' : ''}تحریم ${SANC.levelFa[level]} علیه ${nt} اعمال کرد.`, '🚫 تحریم', 5, [from, to]);
    const res = this.coalition(s);
    // the retaliation of an NPC target is an AI decision (diplomacy-ai.js), the player decides for himself
    return { ok: true, accepted: true, sanction: s, msg: `تحریم ${SANC.levelFa[level]} علیه ${nt} اعمال شد. ${res.summary}`, reactions: res };
  },
  // Third countries decide independently (none is forced): full / limited / ignore / oppose / aid / profit
  coalition(s) {
    const gs = this.gs(), d = this.ensure(gs), by = s.by, t = s.target, sBy = this.strength(by), st = this.strength(t), out = { full: [], limited: [], ignore: 0, oppose: [], aid: [], profit: [] };
    this.ids().forEach(c => {
      if (c === by || c === t) return;
      if (this.isPlayer(c)) { d.offers.push({ id: this.id(d), type: 'joinsanc', from: by, to: c, params: { sanction: s.id }, created: this.month(gs), due: this.month(gs) + DIPC.offerMonths, status: 'pending' }); return; }
      const mode = this.decideJoin(c, s); this.applyJoin(c, s, mode, true); out[mode] = Array.isArray(out[mode]) ? (out[mode].push(c), out[mode]) : (out[mode] + 1);
    });
    const names = arr => arr.slice(0, 4).map(x => this.name(x)).join('، ') + (arr.length > 4 ? ` و ${this.fnum(arr.length - 4)} کشور دیگر` : '');
    const parts = []; if (out.full.length) parts.push(`${this.fnum(out.full.length)} کشور کامل پیوستند (${names(out.full)})`); if (out.limited.length) parts.push(`${this.fnum(out.limited.length)} کشور به‌صورت محدود`);
    if (out.oppose.length) parts.push(`${this.fnum(out.oppose.length)} کشور مخالفت کردند`); if (out.aid.length) parts.push(`${this.fnum(out.aid.length)} کشور به هدف کمک کردند`);
    const summary = parts.length ? parts.join('؛ ') + '.' : 'هیچ کشوری به تحریم نپیوست.';
    if (parts.length) this.say(`واکنش‌ها به تحریم ${this.name(t)} توسط ${this.name(by)}: ${summary}`, '🚫 تحریم ائتلافی', 4, [by, t]);
    return { ...out, summary };
  },
  decideJoin(c, s) {
    const by = s.by, t = s.target, rBy = this.rel(c, by), rT = this.rel(c, t), share = this.partnerShares(c)[t] || 0, sc = this.strength(c), lvl = SANC.level[s.level];
    const cost = lvl * share * this.openness(c) * 6;                     // how much the country itself would lose (share of its trade with the target)
    const allied = this.alliesOf(c).includes(by) ? 1 : 0, pBy = Math.log(Math.max(0.1, this.strength(by) / sc)), pT = Math.log(Math.max(0.1, this.strength(t) / sc));
    const noise = (hash01(`${c}:${s.id}:join`) - 0.5) * 10;
    const join = 0.38 * rBy - 0.3 * Math.max(0, rT) + 0.2 * Math.max(0, -rT) + 14 * allied + 5 * Math.max(0, Math.min(2, pBy)) - 5 * Math.max(0, Math.min(2, pT)) - 55 * cost + noise;
    const friendOfT = rT > 45 && rBy < 20;
    if (friendOfT && join < -4 && this.treasuryOf(c) > 0) return rT > 60 ? 'aid' : 'oppose';
    if (join > 26) return 'full'; if (join > 12) return 'limited';
    if (rT > 20 && rBy < 10 && join < 2) return 'oppose';
    if (share > 0.012 && rBy < 25 && rT > -20) return 'profit';
    return 'ignore';
  },
  applyJoin(c, s, mode, silent) {
    s.reactions[c] = mode; const by = s.by, t = s.target;
    if (mode === 'full' || mode === 'limited') { s.coalition = s.coalition.filter(x => x.id !== c); s.coalition.push({ id: c, mode }); this.shift(c, t, mode === 'full' ? -4 : -2, 'sanction'); this.shift(c, by, 2, 'mutual'); }
    else if (mode === 'oppose') { this.shift(c, by, -3, 'sanction'); this.shift(c, t, 2, 'mutual'); }
    else if (mode === 'aid') { this.shift(c, t, 4, 'aid'); this.shift(c, by, -2, 'sanction'); }
    else if (mode === 'profit') { this.shift(c, t, 1, 'trade'); }
    this.touch();
  },
  respondJoin(o, accept, extra) {
    const s = this.ensure(this.gs()).sanctions.find(x => x.id === o.params.sanction); o.status = 'accepted'; if (!s) return { ok: false, msg: 'تحریم دیگر وجود ندارد.' };
    const mode = ['full', 'limited', 'ignore', 'oppose', 'aid'].includes(extra.mode) ? extra.mode : (accept ? 'full' : 'ignore'); this.applyJoin(o.to, s, mode);
    this.say(`${this.name(o.to)} در برابر تحریم ${this.name(s.target)}: ${SANC.react[mode]}.`, '🚫 تحریم', 2, [o.to, s.target]); return { ok: true, msg: SANC.react[mode] };
  },
  liftSanction(id, by) {
    const d = this.ensure(this.gs()), s = d.sanctions.find(x => x.id === id); if (!s) return { ok: false, msg: 'تحریم یافت نشد.' };
    if (by && s.by !== by) { if (s.coalition.some(x => x.id === by)) { s.coalition = s.coalition.filter(x => x.id !== by); this.touch(); this.say(`${this.name(by)} از تحریم ${this.name(s.target)} خارج شد.`, '🚫 تحریم', 2, [by, s.target]); return { ok: true, msg: 'از ائتلاف خارج شدی.' }; } return { ok: false, msg: 'این تحریم متعلق به تو نیست.' }; }
    d.sanctions = d.sanctions.filter(x => x !== s); this.touch(); this.shift(s.by, s.target, 4, 'peace');
    this.say(`${this.name(s.by)} تحریم ${this.name(s.target)} را لغو کرد.`, '🚫 لغو تحریم', 4, [s.by, s.target]); return { ok: true, msg: 'تحریم لغو شد.' };
  },
  // The sanctioned country asks the imposer to lower / lift the sanction; a sweetener (real money, paid to the imposer) raises the chance
  negotiate(target, sancId, sweet = 0) {
    const gs = this.gs(), d = this.ensure(gs), s = d.sanctions.find(x => x.id === sancId && x.target === target); if (!s) return { ok: false, msg: 'تحریمی با این مشخصات نیست.' };
    if (sweet > 0 && this.treasuryOf(target) < sweet) return { ok: false, msg: 'خزانه برای این امتیاز کافی نیست.' };
    const imp = s.by, r = this.rel(imp, target), costToImposer = this.imposerCost(s), conflict = this.conflict(imp, target);
    const score = 0.4 * r - 30 * this.tens(imp, target) / 100 + 45 * costToImposer + 28 * Math.min(1, sweet / Math.max(0.05, this.revenueOf(imp) * 0.1)) - 12 * conflict + (hash01(`${imp}>${target}:neg:${this.month(gs)}`) - 0.5) * 8 - 8 + (this.atWar(imp, target) ? -60 : 0);
    if (score < 8) { this.shift(target, imp, -1, 'reject'); return { ok: true, accepted: false, score: Math.round(score), msg: `${this.name(imp)} مذاکره را بی‌نتیجه گذاشت.` }; }
    if (sweet > 0) { this.pay(target, sweet); this.receive(imp, sweet); }      // paid only when the imposer accepts
    if (s.level === 'limited') this.liftSanction(s.id); else { s.level = this.lowerLevel(s.level); this.touch(); this.say(`${this.name(imp)} پس از مذاکره، تحریم ${this.name(target)} را به سطح «${SANC.levelFa[s.level]}» کاهش داد.`, '🚫 کاهش تحریم', 4, [imp, target]); }
    this.shift(target, imp, 3, 'accept'); return { ok: true, accepted: true, score: Math.round(score), msg: `${this.name(imp)} تحریم را کاهش داد.` };
  },
  imposerCost(s) { const sh = this.partnerShares(s.by)[s.target] || 0; return Math.min(1, SANC.level[s.level] * sh * this.openness(s.by) * 8); },
  // Countermeasures of a sanctioned country: all cost a share of its revenue and build up slowly (levels persist and fade slowly)
  counter(id, kind) {
    const gs = this.gs(); if (!SANC.counterCost[kind]) return { ok: false, msg: 'اقدام نامعتبر.' };
    if (!this.sanctionsOn(id).length && !this.index(gs).sanc) return { ok: false, msg: 'تحریمی علیه تو نیست.' };
    if (!this.sanctionsOn(id).length) return { ok: false, msg: 'در حال حاضر تحریمی علیه تو فعال نیست.' };
    const cost = SANC.counterCost[kind] * this.revenueOf(id), c = this.counterOf(id);
    if (kind !== 'shield' && c[kind] >= SANC.maxLevel - 1e-9) return { ok: false, msg: 'این اقدام به سقف اثر خود رسیده است.' };
    if (!this.pay(id, cost)) return { ok: false, msg: `خزانه کافی نیست (هزینه: ${this.fmoney(cost)}).` };
    if (kind === 'shield') c.shield = 12; else c[kind] = Math.min(SANC.maxLevel, c[kind] + SANC.stepGain);
    this.record(id, id, 'counter', true, `${SANC.counterFa[kind]}`); this.say(`${this.name(id)} برای مقابله با تحریم‌ها اقدام «${SANC.counterFa[kind]}» را اجرا کرد.`, '🚫 مقابله با تحریم', 2, [id]);
    return { ok: true, msg: `${SANC.counterFa[kind]} انجام شد (هزینه ${this.fmoney(cost)}).`, cost };
  },
  // v0.10.2: what a sanction would roughly do BEFORE it is imposed. A hypothetical sanction is put in the real list for a moment, the real decision
  // functions of the other countries (decideJoin) and the real sanction-effect function (fxFor) are asked, then it is removed again: nothing is stored.
  // The NPCs and third countries may still react differently later, so this is an estimate of the direct effect, not a promise.
  previewSanction(from, to, level, domains) {
    const gs = this.gs(), d = this.ensure(gs), lv = SANC.level[level] ? level : 'limited', doms = this.domainsOf(lv, domains), modes = { full: [], limited: [], ignore: [], oppose: [], aid: [], profit: [] };
    const hypo = { id: d.nextId, by: from, target: to, level: lv, domains: doms, start: this.month(gs), coalition: [], reactions: {}, retaliation: false, seed: false };
    this.ids().forEach(c => { if (c === from || c === to || this.isPlayer(c)) return; const m = this.decideJoin(c, hypo); modes[m].push(c); hypo.reactions[c] = m; if (m === 'full' || m === 'limited') hypo.coalition.push({ id: c, mode: m }); });
    const T = this.node(to), F = this.node(from); if (!T || !F || !T.eco || !F.eco) return null;
    const b = { t: this.fxFor(to), f: this.fxFor(from) }; let a;
    d.sanctions.push(hypo); this.touch();
    try { a = { t: this.fxFor(to), f: this.fxFor(from) }; } finally { d.sanctions.pop(); this.touch(); }
    const gdp = (dg, y) => dg * (y === 1 ? 0.1036 : 0.813);          // growth moves 20 %/yr toward its new target (Sim.advance): the average shift over 1 / 3 years
    const side = (node, bb, aa) => {
      const e = node.eco, expAnn = e.resources ? Object.values(e.resources).reduce((s, r) => s + (r.exportRevenue || 0), 0) * 2 : 0, rev = Math.max(1e-9, Military.revenueNow(node)), gov = ECON.base.exportGovShare;
      const ratio = bb.exportMul > 0 ? aa.exportMul / bb.exportMul : 1, dg = aa.growth - bb.growth, g1 = gdp(dg, 1);
      const revLoss = expAnn * gov * (1 - ratio) + Math.max(0, rev - expAnn * gov) * g1 / 100;
      return { infl: aa.infl - bb.infl, gdp1: -g1, gdp3: -gdp(dg, 3), exports: (ratio - 1) * 100, revenue: -revLoss / rev * 100, fxPts: aa.fx - bb.fx, fxPct: e.cb && e.cb.score > 0 ? -(aa.fx - bb.fx) / e.cb.score * 100 : 0 };
    };
    const names = arr => arr.slice().sort((x, y) => this.gdpOf(y) - this.gdpOf(x)).slice(0, 6);
    return { level: lv, domains: doms, target: side(T, b.t, a.t), self: side(F, b.f, a.f), world: { join: modes.full.length + modes.limited.length, full: names(modes.full), limited: names(modes.limited), oppose: modes.oppose.length, opposeList: names(modes.oppose), aid: modes.aid.length, aidList: names(modes.aid), profit: modes.profit.length, ignore: modes.ignore.length } };
  },
  // Who actually stands where after a sanction (read from the real decisions stored in the sanction): imposers, partners, helpers of the target and what kind of help
  sanctionRoles(s) {
    const t = s.target, sh = this.partnerShares(t), imposers = [s.by], partners = [], helpers = [], opposers = [];
    s.coalition.forEach(c => { if (c.mode === 'full') imposers.push(c.id); else partners.push(c.id); });
    const cs = this.contractsOf(t).filter(k => k.status === 'active');
    Object.entries(s.reactions || {}).forEach(([c, mode]) => {
      if (mode !== 'aid' && mode !== 'oppose') return;   // countries that merely trade on (mode 'profit') are not listed as helpers
      const types = [], mine = cs.filter(k => k.buyer === c || k.seller === c), share = sh[c] || 0, r = this.rel(c, t);
      if (share > 0.015 || mine.some(k => k.res !== 'cash')) types.push('تجارت');
      if (mine.some(k => k.res !== 'cash' && k.seller === c)) types.push('منابع');
      if (mine.some(k => k.res === 'cash' && k.seller === c)) types.push('کمک مالی');
      if (mode === 'aid' && share > 0.01) types.push('دور زدن تحریم');
      if (mode !== 'profit' && r >= 20) types.push('حمایت دیپلماتیک');
      if (mode === 'oppose') opposers.push({ id: c, types: types.length ? types : ['حمایت دیپلماتیک'] }); else helpers.push({ id: c, types: types.length ? types : ['حمایت دیپلماتیک'] });
    });
    const byGdp = (a, b) => this.gdpOf(b.id || b) - this.gdpOf(a.id || a);
    return { imposers, partners: partners.sort(byGdp), helpers: helpers.sort(byGdp), opposers: opposers.sort(byGdp) };
  },
  // The retaliation of the target against an imposer (reverse sanction)
  retaliate(target, imposer, level) { return this.imposeSanction(target, imposer, { level: level || 'limited', domains: ['trade'], retaliation: true }); },

  /* ----- effect of all sanctions on one country (computed once per step) ----- */
  coverage(id) {
    const sh = this.partnerShares(id), by = {};      // imposer → { ch → weight }
    this.sanctionsOn(id).forEach(s => {
      const lv = SANC.level[s.level], members = [{ id: s.by, w: 1 }].concat(s.coalition.map(c => ({ id: c.id, w: SANC.mode[c.mode] || 0.4 })));
      const flags = {}; Object.entries(SANC.chan).forEach(([ch, list]) => { flags[ch] = list.some(x => s.domains.includes(x)) ? 1 : 0; });
      members.forEach(m => { const o = by[m.id] || (by[m.id] = { exp: 0, imp: 0, fin: 0, ind: 0 }); Object.keys(flags).forEach(ch => { o[ch] = Math.max(o[ch], lv * m.w * flags[ch]); }); });
    });
    const cov = { exp: 0, imp: 0, fin: 0, ind: 0 }; Object.entries(by).forEach(([m, o]) => Object.keys(cov).forEach(ch => { cov[ch] += (sh[m] || 0) * o[ch]; }));
    // partners that did not join and are on friendly terms are an alternative market (evasion); `aid` / `profit` reactions count more
    let alt = 0; this.sanctionsOn(id).forEach(s => { Object.entries(s.reactions || {}).forEach(([c, r]) => { if (r === 'aid') alt += (sh[c] || 0) * 0.6; else if (r === 'profit') alt += (sh[c] || 0) * 0.35; }); });
    Object.keys(cov).forEach(ch => { cov[ch] = Math.min(1, cov[ch]); });
    return { cov, alt: Math.min(0.4, alt), imposers: Object.keys(by).length };
  },
  fxFor(id) {
    const n = this.node(id), fx = { exportMul: 1, infl: 0, growth: 0, shortage: 0, fx: 0, E: 0, lines: [] };
    if (!n || !n.eco || !n.eco.enabled || !(n.c.gdp > 0)) return fx;
    const own = this.sanctionsOn(id).length ? this.coverage(id) : null, open = this.openness(id), c = this.counterOf(id);
    if (own) {
      const sh = this.partnerShares(id); let freePartners = 0; Object.keys(sh).forEach(o => { if (!this.sanctionsOn(id).some(s => s.by === o || s.coalition.some(x => x.id === o)) && this.rel(id, o) >= 20) freePartners += sh[o]; });
      const evade = Math.max(0, Math.min(0.75, 0.45 * c.bypass / SANC.maxLevel * 0.6 + 0.35 * c.diversify / SANC.maxLevel * 0.6 + 0.2 * Math.min(0.5, freePartners) + own.alt));
      const E = ch => Math.max(0, Math.min(0.85, own.cov[ch] * open * (1 - evade)));
      const eExp = E('exp'), eImp = E('imp'), eFin = E('fin'), eInd = E('ind');
      const shield = c.shield > 0 ? 0.5 : 0, dom = c.domestic / SANC.maxLevel, imp = c.import / SANC.maxLevel;
      fx.exportMul *= 1 - 0.7 * eExp; fx.infl += (6 * eImp * (1 - 0.5 * imp) + 4 * eFin * (1 - shield)); fx.growth += 3.2 * (0.5 * eInd + 0.3 * eExp + 0.2 * eFin) * (1 - 0.5 * dom);
      fx.shortage += 0.22 * eImp * (1 - 0.6 * imp); fx.fx += 18 * eFin * (1 - shield); fx.E = Math.max(eExp, eImp, eFin, eInd); fx.evade = evade; fx.cov = own.cov;
    }
    // the sanctioning side pays too: a small part of its own trade is with the target (stacks as 1−Π(1−x), never added twice)
    let cost = 0; this.ensure(this.gs()).sanctions.forEach(s => {
      const lead = s.by === id, mem = s.coalition.find(x => x.id === id); if (!lead && !mem) return;
      const w = lead ? 1 : (SANC.mode[mem.mode] || 0.4), sh = this.partnerShares(id)[s.target] || 0; cost = 1 - (1 - cost) * (1 - Math.min(0.5, SANC.level[s.level] * w * sh * this.openness(id) * 1.2));
    });
    if (cost > 0) { fx.exportMul *= 1 - 0.5 * cost; fx.growth += 1.5 * cost; fx.infl += 1.5 * cost; fx.cost = cost; }
    fx.exportMul = Math.max(0.2, fx.exportMul); fx.infl = Math.min(9, fx.infl); fx.growth = Math.min(4, fx.growth); fx.shortage = Math.min(0.3, fx.shortage);
    return fx;
  },
  recomputeFx(months) {
    const gs = this.gs(); const mo = this.month(gs);
    this.ids().forEach(id => {
      const n = this.node(id); if (!n || !n.eco || !n.eco.enabled) return;
      const fx = this.fxFor(id); fx.m = mo;
      if (fx.E > 0.002 || fx.cost > 0.002 || n.eco.dipFx) n.eco.dipFx = fx.E > 0.002 || fx.cost > 0.002 ? fx : null;
      if (n.eco.dipFx && n.eco.cb && fx.fx > 0) n.eco.cb.score = Math.max(15, n.eco.cb.score - fx.fx * months / 12);     // pressure on the currency, applied once per step
    });
    const d = this.ensure(gs); Object.values(d.counter).forEach(c => { ['bypass', 'diversify', 'domestic', 'import'].forEach(k => { c[k] *= 0.985; }); c.shield = Math.max(0, (c.shield || 0) - months); });
  },

  /* ================= trade contracts ================= */
  resInfo(id, res) { const n = this.node(id); return n && n.eco && n.eco.enabled && n.eco.resources ? n.eco.resources[res] : null; },
  supplyOf(id, res) { const s = this.resInfo(id, res); if (!s) return 0; return Math.max(0, (s.export || 0) + Math.max(0, s.reserve - 0.2 * s.d0) / 3); },   // units per 6 months that the seller could really deliver
  needOf(id, res) { const s = this.resInfo(id, res); if (!s) return 0; return Math.max(0, (s.imported || 0) + (s.shortage > 0.01 ? s.d0 * s.shortage : 0)); },
  contractQuote(buyer, seller, res, qty, priceMul) {
    const s = this.resInfo(seller, res), price = s ? s.price * (priceMul || 1) : 0, per = ECON.stepMonths / 6; return { price, market: s ? s.price : 0, perStep: qty * price * per, perYear: qty * price * 2, supply: this.supplyOf(seller, res), need: this.needOf(buyer, res) };
  },
  createContract(from, to, p) {
    const gs = this.gs(), d = this.ensure(gs), role = p.role === 'sell' ? 'sell' : 'buy', buyer = role === 'buy' ? from : to, seller = role === 'buy' ? to : from, years = [1, 3, 5].includes(p.years) ? p.years : 1;
    { const blk = this.stateBlock(from, to, 'trade', p); if (blk) return { ok: false, msg: blk }; }
    if (p.res === 'cash') return this.createAidContract(from, to, p);
    if (!CONTRACT_RES.includes(p.res)) return { ok: false, msg: 'منبع نامعتبر.' };
    const qty = Math.max(0, Number(p.qty) || 0); if (!(qty > 0)) return { ok: false, msg: 'مقدار قرارداد را وارد کن.' };
    const pm = Math.max(0.5, Math.min(2, Number(p.priceMul) || 1)), q = this.contractQuote(buyer, seller, p.res, qty, pm); if (!(q.price > 0)) return { ok: false, msg: 'قیمت قابل محاسبه نیست.' };
    if (qty > q.supply * 1.0001) return { ok: false, msg: `فروشنده بیش از ${this.fnum(q.supply, 2)} واحد در ۶ ماه توان تحویل ندارد.` };
    const nb = this.node(buyer); if (nb.t == null || nb.t < q.perStep - 1e-9) return { ok: false, msg: `خزانهٔ خریدار برای نخستین پرداخت (${this.fmoney(q.perStep)}) کافی نیست.` };
    const k = this.key(buyer, seller); if ((this.index(gs).contr[k] || []).some(c => c.res === p.res && c.buyer === buyer)) return { ok: false, msg: 'قرارداد فعال مشابهی وجود دارد.' };
    const c = { id: this.id(d), buyer, seller, res: p.res, qty, price: q.price, start: this.month(gs), end: this.month(gs) + years * 12, years, status: 'active', delivered: 0, paid: 0, short: 0, missed: 0, renegotiated: false, kind: 'goods', priceMul: pm, market: q.market, signedBy: from };
    d.contracts.push(c); this.touch(); this.shift(buyer, seller, 3, 'trade');
    const rf = RESOURCES.find(r => r.key === p.res);
    this.say(`${this.name(buyer)} و ${this.name(seller)} قرارداد ${this.fnum(years)}ساله ${rf ? rf.fa : p.res} امضا کردند (${this.fnum(qty, 1)} واحد در ۶ ماه).`, '📦 قرارداد تجاری', 3, [buyer, seller], { kind: 'contract', parties: [buyer, seller], buyer, seller, resFa: rf ? rf.fa : p.res, years, value: q.perYear, gdps: [buyer, seller].map(i => (this.node(i) && this.node(i).c && this.node(i).c.gdp) || 0), contractId: c.id });
    this.record(from, to, 'trade', true, `قرارداد ${rf ? rf.fa : p.res} با ${this.name(to)}`); return { ok: true, contract: c, msg: `قرارداد امضا شد (ارزش سالانه ${this.fmoney(q.perYear)}).` };
  },
  createAidContract(from, to, p) {   // economic aid / financial contract: the donor pays `qty` $B per six months to the recipient (real treasury transfers)
    const gs = this.gs(), d = this.ensure(gs), qty = Math.max(0, Number(p.qty) || 0), years = [1, 3, 5].includes(p.years) ? p.years : 1, donor = p.role === 'sell' ? from : to, rec = donor === from ? to : from;
    if (!(qty > 0)) return { ok: false, msg: 'مبلغ را وارد کن.' }; const per = qty * ECON.stepMonths / 6;
    if (this.treasuryOf(donor) < per) return { ok: false, msg: 'خزانهٔ کمک‌کننده برای نخستین پرداخت کافی نیست.' };
    const c = { id: this.id(d), buyer: rec, seller: donor, res: 'cash', qty, price: 1, start: this.month(gs), end: this.month(gs) + years * 12, years, status: 'active', delivered: 0, paid: 0, short: 0, missed: 0, renegotiated: false, kind: 'aid', priceMul: 1, market: 1, signedBy: from };
    d.contracts.push(c); this.touch(); this.shift(donor, rec, 4, 'aid'); this.say(`${this.name(donor)} و ${this.name(rec)} قرارداد کمک مالی ${this.fnum(years)}ساله امضا کردند (${this.fmoney(qty)} در ۶ ماه).`, '💰 قرارداد مالی', 3, [donor, rec], { kind: 'contract_aid', parties: [donor, rec], buyer: rec, seller: donor, resFa: 'کمک مالی', years, value: qty * 2, gdps: [donor, rec].map(i => (this.node(i) && this.node(i).c && this.node(i).c.gdp) || 0), contractId: c.id });
    return { ok: true, contract: c, msg: 'قرارداد کمک مالی امضا شد.' };
  },
  cancelContract(id, by) {
    const d = this.ensure(this.gs()), c = d.contracts.find(x => x.id === id && x.status === 'active'); if (!c || (by && c.buyer !== by && c.seller !== by)) return { ok: false, msg: 'قرارداد یافت نشد.' };
    c.status = 'cancelled'; c.endedAt = this.month(this.gs()); c.cause = 'cancel'; c.cancelBy = by || c.buyer; this.touch(); this.shift(c.buyer, c.seller, -4, 'contractBreach'); this.addCred(by || c.buyer, -3);
    this.say(`${this.name(by || c.buyer)} قرارداد با ${this.name(by === c.buyer ? c.seller : c.buyer)} را پیش از موعد لغو کرد.`, '📦 قرارداد', 2, [c.buyer, c.seller]); return { ok: true };
  },
  // Once per step. Order inside a step: contracts run after the economy of this step and before the AI decides (so a contract cannot be paid twice).
  runContracts(months) {
    const gs = this.gs(), d = this.ensure(gs), mo = this.month(gs), k = months / 6, gov = ECON.base.exportGovShare, flows = {};
    const flow = (id, key, v) => { const f = flows[id] || (flows[id] = { in: 0, out: 0 }); f[key] += v; };
    d.contracts.forEach(c => {
      if (c.status !== 'active') return;
      if (mo >= c.end) { c.endedAt = mo; c.status = c.delivered >= 0.7 * c.qty * c.years * 2 ? 'ended' : 'expired'; this.touch(); this.say(`قرارداد ${this.name(c.buyer)} و ${this.name(c.seller)} (${c.res === 'cash' ? 'کمک مالی' : (RESOURCES.find(r => r.key === c.res) || {}).fa}) با پایان مدت منقضی شد.`, '📦 قرارداد', 2, [c.buyer, c.seller]); return; }
      if (this.atWar(c.buyer, c.seller) || this.sanctionBlocks(c)) { c.status = 'failed'; c.endedAt = mo; c.cause = this.atWar(c.buyer, c.seller) ? 'war' : 'sanction'; this.touch(); this.say(`قرارداد ${this.name(c.buyer)} و ${this.name(c.seller)} بر اثر تحریم/جنگ متوقف شد.`, '📦 قرارداد', 3, [c.buyer, c.seller]); return; }
      const B = this.node(c.buyer), S = this.node(c.seller); if (!B || !S || !B.eco.enabled || !S.eco.enabled) return;
      let deliver = 0, pay = 0, breacher = null;
      if (c.res === 'cash') {
        pay = c.qty * k; if (this.treasuryOf(c.seller) >= pay) { this.pay(c.seller, pay); this.receive(c.buyer, pay); deliver = pay; flow(c.seller, 'out', pay); flow(c.buyer, 'in', pay); } else { c.short++; c.missed++; breacher = c.seller; }
      } else {
        const sS = S.eco.resources[c.res], sB = B.eco.resources[c.res]; if (!sS || !sB) return;
        const want = c.qty * k, avail = Math.max(0, (sS.export || 0) * k + Math.max(0, sS.reserve - 0.2 * sS.d0)), room = Math.max(0, sB.reserveCap - sB.reserve);
        deliver = Math.min(want, avail, room); const due = deliver * c.price;
        if (B.t == null || B.t < due - 1e-9) { deliver = c.price > 0 ? Math.max(0, B.t || 0) / c.price : 0; breacher = c.buyer; c.missed++; }
        if (deliver < want * 0.7 && !breacher) { c.short++; if (avail < want * 0.7) breacher = c.seller; } else if (!breacher) { c.short = 0; c.missed = 0; }
        pay = deliver * c.price;
        if (deliver > 1e-9) {
          const fromExport = Math.min(deliver, (sS.export || 0) * k); sS.reserve = Math.max(0, Math.round((sS.reserve - (deliver - fromExport)) * 100) / 100);
          sB.reserve = Math.round((sB.reserve + deliver) * 100) / 100; sB.bought = (sB.bought || 0) + deliver;
          this.pay(c.buyer, pay); this.receive(c.seller, pay - fromExport * sS.price * gov);       // the seller no longer sells these units on the open market
          flow(c.buyer, 'out', pay); flow(c.seller, 'in', pay);
        }
      }
      c.delivered += deliver; c.paid += pay;
      if (c.short >= 2 && !c.renegotiated && breacher === c.seller && c.res !== 'cash') { const ok = this.supplyOf(c.seller, c.res); c.qty = Math.max(0.01, Math.min(c.qty, ok * 0.9)); c.renegotiated = true; c.short = 0; this.say(`حجم قرارداد ${this.name(c.seller)} و ${this.name(c.buyer)} به‌دلیل کمبود عرضه کاهش یافت.`, '📦 بازنگری قرارداد', 2, [c.buyer, c.seller]); }
      else if (c.short >= 3 || c.missed >= 3) {
        c.status = 'breached'; c.endedAt = mo; this.touch(); const bad = breacher || c.seller; const other = bad === c.seller ? c.buyer : c.seller;
        this.shift(bad, other, -10, 'contractBreach'); this.addCred(bad, -8); this.say(`${this.name(bad)} قرارداد خود با ${this.name(other)} را نقض کرد.`, '📦 نقض قرارداد', 4, [bad, other]);
      } else if (deliver > 0 && c.res !== 'cash') this.shift(c.buyer, c.seller, 0.25, 'trade');
    });
    { const keep = new Set(), me = gs.selectedCountry; d.contracts = d.contracts.filter(c => c.status === 'active' || c.buyer === me || c.seller === me || mo - (c.endedAt != null ? c.endedAt : mo) < 24); }   // history of other countries' contracts is kept for 2 years, the player's for ever
    Object.entries(flows).forEach(([id, f]) => { const n = this.node(id); if (n && n.eco && n.eco.lastBudget) { n.eco.lastBudget.contractIn = f.in; n.eco.lastBudget.contractOut = f.out; } });
  },
  sanctionBlocks(c) {
    const I = this.index(this.gs()), has = (a, b) => (I.sanc[a + '>' + b] || []).some(s => s.domains.some(x => x === 'trade' || x === 'resources' || (x === 'energy' && (c.res === 'oil' || c.res === 'gas')) || (x === 'finance' && c.res === 'cash')));
    return has(c.buyer, c.seller) || has(c.seller, c.buyer);
  },
  contractsOf(id) { return this.ensure(this.gs()).contracts.filter(c => (c.buyer === id || c.seller === id)); },

  /* ================= intelligence ================= */
  spyKinds: { eco: { fa: 'جاسوسی اقتصادی', months: 2, mul: 1, icon: '💹' }, mil: { fa: 'شناسایی نظامی', months: 4, mul: 1.3, icon: '🎖️' }, pol: { fa: 'نفوذ سیاسی', months: 4, mul: 1.6, icon: '🕵️' } },
  polModes: { influence: 'افزایش نفوذ', improve: 'بهبود روابط', damage: 'کاهش روابط دو کشور دیگر', reveal: 'شناسایی تصمیمات و برنامه‌ها' },
  spyOdds(by, target, kind) {
    const r = Math.log10(Math.max(0.05, this.strength(by) / this.strength(target))), rel = this.rel(by, target);
    const pS = Math.max(0.2, Math.min(0.88, 0.58 + 0.16 * r + (kind === 'eco' ? 0.04 : kind === 'pol' ? -0.05 : 0))), pD = Math.max(0.08, Math.min(0.7, 0.22 - 0.14 * r + (rel < -20 ? 0.1 : 0) + (kind === 'pol' ? 0.04 : 0)));
    return { pS, pD, pFail: 1 - pS, pDetFail: Math.min(0.85, pD * 1.5) };
  },
  spyCost(by, target, kind) { const g = (this.gdpOf(by) + this.gdpOf(target)) / 2; return Math.max(0.03, 0.0004 * g) * this.spyKinds[kind].mul; },
  startSpy(by, target, kind, p = {}) {
    const gs = this.gs(), d = this.ensure(gs), K = this.spyKinds[kind]; if (!K) return { ok: false, msg: 'نوع عملیات نامعتبر.' }; if (by === target) return { ok: false, msg: 'هدف نامعتبر.' };
    if (!this.node(target) || !this.node(by)) return { ok: false, msg: 'کشور نامعتبر.' };
    if (d.spy.some(o => o.status === 'running' && o.by === by && o.target === target && o.kind === kind)) return { ok: false, msg: 'عملیات مشابهی در حال اجراست.' };
    if (kind === 'pol') { if (!this.polModes[p.mode]) return { ok: false, msg: 'نوع نفوذ را انتخاب کن.' }; if (p.mode === 'damage' && (!p.third || p.third === by || p.third === target || !this.cinfo(p.third))) return { ok: false, msg: 'کشور سوم را انتخاب کن.' }; }
    const cost = this.spyCost(by, target, kind); if (!this.pay(by, cost)) return { ok: false, msg: `خزانه کافی نیست (هزینه: ${this.fmoney(cost)}).` };
    const odds = this.spyOdds(by, target, kind), months = kind === 'pol' && p.mode === 'reveal' ? 2 : K.months, id = this.id(d);
    const op = { id, by, target, kind, mode: p.mode || null, third: p.third || null, cost, start: this.month(gs), due: this.month(gs) + months, pS: odds.pS, pD: odds.pD, seed: Math.floor(hash01(`${id}:${by}>${target}:${kind}`) * 1e9), status: 'running' };
    d.spy.push(op); this.record(by, target, 'spy', true, `${K.fa} علیه ${this.name(target)} آغاز شد`); return { ok: true, op, msg: `${K.fa} آغاز شد؛ نتیجه تا ${this.fnum(months)} ماه دیگر.` };
  },
  approx(v, op, tag, spread) { if (v == null) return null; const u = hash01(`${op.seed}:${tag}`) * 2 - 1; return v * (1 + u * spread); },
  resolveSpy(op) {
    const gs = this.gs(), d = this.ensure(gs), K = this.spyKinds[op.kind], T = this.node(op.target), u1 = hash01(`${op.seed}:s`), u2 = hash01(`${op.seed}:d`);
    const success = u1 < op.pS, detected = u2 < (success ? op.pD : Math.min(0.85, op.pD * 1.5)); op.status = 'done'; op.success = success; op.detected = detected; op.doneAt = this.month(gs);
    if (success && T && T.eco) {
      const e = T.eco, sp = 0.12 - 0.05 * (op.pS - 0.5), data = {};
      if (op.kind === 'eco') { const b = e.lastBudget; Object.assign(data, { treasury: this.approx(T.t, op, 't', sp), gdp: this.approx(T.c.gdp, op, 'g', sp), growth: T.c.economicGrowth, inflation: T.c.inflation, debt: this.approx(e.debt, op, 'd', sp), revenue: b ? this.approx(b.revenue, op, 'r', sp) : null, spending: b ? this.approx(b.spending, op, 'x', sp) : null,
        exportRevenue: e.resources ? this.approx(Object.values(e.resources).reduce((a, s) => a + (s.exportRevenue || 0), 0) * 2, op, 'e', sp) : null, fx: e.cb ? e.cb.score : null, sanctions: this.sanctionsOn(op.target).length, resources: e.resources ? Object.fromEntries(Object.entries(e.resources).map(([k, s]) => [k, { reserve: this.approx(s.reserve, op, 'rs' + k, sp), shortage: s.shortage }])) : null }); }
      else if (op.kind === 'mil' && e.mil) { const sp2 = 0.2 - 0.08 * op.pS; data.missiles = this.approx(Military.totalMissiles(e), op, 'm', sp2); data.silos = Math.round(this.approx(e.built.missilesilo || 0, op, 'si', sp2)); data.radar = Math.round(this.approx(Military.radarCount(e), op, 'ra', sp2)); data.defense = Math.round(this.approx(e.mil.def.systems || 0, op, 'df', sp2)); data.ammo = this.approx(e.mil.def.ammo, op, 'am', sp2); data.range = Military.radarRange(e); data.byType = Object.fromEntries(Object.entries(e.mil.stock).map(([k, v]) => [k, Math.round(this.approx(v, op, 'bt' + k, sp2))])); }
      else if (op.kind === 'pol') {
        if (op.mode === 'reveal') { const pr = this.profile(op.target); data.prio = pr.prio; data.style = pr.style; data.last = ((d.npc[op.target] || {}).last || []).slice(0, 5); data.wars = this.warsOf(op.target).length; data.allies = this.alliesOf(op.target).map(x => this.name(x)); }
        else if (op.mode === 'influence') { const k = this.key(op.by, op.target); d.infl[k] = Math.min(14, (d.infl[k] || 0) + 6); data.done = 'نفوذ سیاسی افزایش یافت'; this.shift(op.by, op.target, 2, 'influence'); }
        else if (op.mode === 'improve') { const g = this.shift(op.by, op.target, 4, 'influence'); data.done = `روابط ${this.fnum(g)} واحد بهتر شد`; }
        else if (op.mode === 'damage') { const g = this.shift(op.target, op.third, -9, 'spy'); data.done = `روابط ${this.name(op.target)} و ${this.name(op.third)} ${this.fnum(Math.abs(g))} واحد کاهش یافت`; }
      }
      if (op.kind === 'eco') {   // v0.10.2: the complete picture of the economy (oil output, reserves, important contracts)
        const oil = e.resources && e.resources.oil; data.oilProd = oil ? this.approx(oil.production * 2, op, 'op', sp) : null; data.oilReserve = oil ? this.approx(oil.reserve, op, 'or', sp) : null;
        data.contracts = this.contractsOf(op.target).filter(k => k.status === 'active').sort((x, y) => y.qty * y.price - x.qty * x.price).slice(0, 4).map(k => ({ other: k.buyer === op.target ? k.seller : k.buyer, role: k.buyer === op.target ? 'buy' : 'sell', res: k.res, qty: k.qty, price: k.price, years: k.years }));
      }
      if (op.kind === 'pol') data.rel = this.rel(op.by, op.target);
      d.intel[`${op.by}>${op.target}:${op.kind}`] = { m: this.month(gs), mode: op.mode, data };
    }
    if (op.by === gs.selectedCountry) {   // the player's operations: the full result is kept and shown on the main screen until it is read
      d.spyLog.unshift({ id: op.id, by: op.by, target: op.target, kind: op.kind, mode: op.mode || null, third: op.third || null, cost: op.cost, doneAt: op.doneAt, success, detected, pS: op.pS, pDet: success ? op.pD : Math.min(0.85, op.pD * 1.5), data: (d.intel[`${op.by}>${op.target}:${op.kind}`] && success) ? d.intel[`${op.by}>${op.target}:${op.kind}`].data : null, seen: false });
      if (d.spyLog.length > 30) d.spyLog.length = 30;
    }
    if (detected) {
      this.shift(op.by, op.target, -(7 + Math.round(hash01(`${op.seed}:x`) * 5)), 'spy'); this.addTension(op.by, op.target, 10); this.addCred(op.by, -3);
      this.say(`${this.name(op.target)} یک عملیات ${K.fa} از سوی ${this.name(op.by)} را کشف کرد؛ روابط و تنش میان دو کشور بدتر شد.`, '🕵️ جاسوسی کشف شد', 4, [op.by, op.target]);
    } else if (success && (op.by === gs.selectedCountry)) this.say(`${K.fa} علیه ${this.name(op.target)} با موفقیت و بدون شناسایی انجام شد.`, '🕵️ جاسوسی', 2, [op.by]);
    else if (!success && op.by === gs.selectedCountry) this.say(`${K.fa} علیه ${this.name(op.target)} ناموفق بود.`, '🕵️ جاسوسی', 2, [op.by]);
    this.record(op.by, op.target, 'spy', success, `${K.fa} علیه ${this.name(op.target)}: ${success ? 'موفق' : 'ناموفق'}${detected ? '، کشف شد' : ''}`);
  },
  unseenSpy() { return this.ensure(this.gs()).spyLog.filter(x => !x.seen); },
  markSpySeen(id) { const x = this.ensure(this.gs()).spyLog.find(r => r.id === id); if (x) x.seen = true; },
  runSpy() { const d = this.ensure(this.gs()), mo = this.month(this.gs()); d.spy.forEach(op => { if (op.status === 'running' && mo >= op.due) this.resolveSpy(op); }); d.spy = d.spy.filter(o => o.status === 'running' || mo - (o.doneAt || mo) < 24); }
});

/* =========================================================
 * v0.11.3 — «تغییر شرکای تجاری» as a REAL, timed policy (no more button spam).
 *   · cost = the old cost of this counter-measure × 5.6, paid ONCE when the policy is activated; it is active at once
 *   · it can not be cancelled or chosen again for a year of game time (locked); after that it can be cancelled or chosen anew
 *   · effect on relations: a clear first push, then a much smaller slow push; both capped per country, so years of policy can not swing a relation from −100 to +100
 *   · the economic effect is the existing «diversify» evasion level of the sanction system (held at its maximum while the policy runs)
 * The other four old counter-measures are no longer offered in the UI; the engine behind them is untouched.
 * ======================================================= */
const SHIFT = {
  costMul: 5.6, lockMonths: 12,
  init: { helper: [3, 7], neutral: [2, 4], imposer: [-5, -3], main: [-9, -3] },     // relation points, once, at activation
  slow: { helper: [1, 3], neutral: [1, 2], imposer: [-2, -0.5], main: [-2, -1] },   // relation points over a year (spread over the steps)
  cap: { helper: 14, neutral: 9, imposer: -10, main: -16 },                          // largest total the policy may move one relation (kept in ts.cum, fades slowly)
  minShare: 0.004                                                                    // a neutral partner must really trade with the country
};
Object.assign(Dip, {
  shiftOf(id) { return this.ensure(this.gs()).tshift[id] || null; },
  shiftState(id) {                                      // what the UI needs: is it active, is it locked, when does the lock end
    const ts = this.shiftOf(id), m = this.month(this.gs()); if (!ts || !ts.active) return { active: false, locked: false };
    return { active: true, locked: m < ts.lock, lockEnd: ts.lock, start: ts.start };
  },
  // Who is who for the country `id` under sanctions (from the real sanctions and the real reactions of the other countries)
  shiftRoles(id) {
    const main = new Set(), imp = new Set(), help = new Set(), neutral = new Set(), sh = this.partnerShares(id);
    this.sanctionsOn(id).forEach(s => {
      main.add(s.by); s.coalition.forEach(c => { if (c.mode === 'full' || c.mode === 'limited') imp.add(c.id); });
      Object.entries(s.reactions || {}).forEach(([c, mode]) => { if (mode === 'aid') help.add(c); else if (mode === 'oppose' || mode === 'ignore' || mode === 'profit') neutral.add(c); });
    });
    this.ids().forEach(c => { if (c !== id && (sh[c] || 0) >= SHIFT.minShare && !main.has(c) && !imp.has(c) && !help.has(c)) neutral.add(c); });
    const clean = set => [...set].filter(c => c !== id);
    [imp, help, neutral].forEach(set => main.forEach(c => set.delete(c))); [help, neutral].forEach(set => imp.forEach(c => set.delete(c))); neutral.forEach(c => { if (help.has(c)) neutral.delete(c); });
    return { main: clean(main), imposer: clean(imp), helper: clean(help), neutral: clean(neutral) };
  },
  // One push on every relation of the roles. `frac` = share of the yearly slow push (null = the initial push). Capped by ts.cum.
  shiftPush(id, ts, ranges, frac) {
    const roles = this.shiftRoles(id); ts.cum = ts.cum || {};
    Object.entries(roles).forEach(([role, list]) => list.forEach(c => {
      const r = ranges[role], u = hash01(`${id}>${c}:ts:${role}:${frac == null ? 'i' : 'l'}`), v = (r[0] + (r[1] - r[0]) * u) * (frac == null ? 1 : frac), cap = SHIFT.cap[role], cum = ts.cum[c] || 0;
      let delta = v; if (cap > 0) delta = Math.max(0, Math.min(v, cap - cum)); else delta = Math.min(0, Math.max(v, cap - cum));
      if (Math.abs(delta) < 0.05) return; const got = this.shift(id, c, delta, 'tradeshift'); ts.cum[c] = cum + (got || delta);
    }));
  },
  activateShift(id, again) {
    const gs = this.gs(), d = this.ensure(gs), m = this.month(gs), ts0 = d.tshift[id], st = this.shiftState(id);
    if (!this.sanctionsOn(id).length) return { ok: false, msg: 'در حال حاضر تحریمی علیه تو فعال نیست.' };
    if (st.active && st.locked) return { ok: false, msg: `سیاست تغییر شرکای تجاری فعال است و تا ${this.until ? this.until(st.lockEnd) : 'پایان یک سال'} قابل لغو یا انتخاب مجدد نیست.` };
    if (st.active && !again) return { ok: false, msg: 'این سیاست از قبل فعال است.' };
    const cost = SANC.counterCost.diversify * SHIFT.costMul * this.revenueOf(id);
    if (!this.pay(id, cost)) return { ok: false, msg: `خزانه کافی نیست (هزینه: ${this.fmoney(cost)}).` };
    const ts = d.tshift[id] = { active: true, start: m, lock: m + SHIFT.lockMonths, cost, cum: (ts0 && ts0.cum) || {} };
    this.counterOf(id).diversify = SANC.maxLevel;                       // the economic effect is immediate (existing sanction-evasion logic)
    this.shiftPush(id, ts, SHIFT.init, null); this.touch();
    this.record(id, id, 'counter', true, 'تغییر شرکای تجاری'); this.say(`${this.name(id)} سیاست «تغییر شرکای تجاری» را برای مقابله با تحریم‌ها آغاز کرد.`, '🔀 تغییر شرکای تجاری', 3, [id]);
    return { ok: true, msg: `سیاست تغییر شرکای تجاری فعال شد (هزینه ${this.fmoney(cost)}). تا یک سال امکان لغو یا انتخاب مجدد نیست.`, cost };
  },
  cancelShift(id) {
    const st = this.shiftState(id); if (!st.active) return { ok: false, msg: 'سیاست فعالی وجود ندارد.' };
    if (st.locked) return { ok: false, msg: 'تا پایان یک سال از فعال‌سازی، امکان لغو سیاست نیست.' };
    this.shiftOf(id).active = false; this.touch(); this.say(`${this.name(id)} سیاست «تغییر شرکای تجاری» را پایان داد.`, '🔀 تغییر شرکای تجاری', 2, [id]);
    return { ok: true, msg: 'سیاست تغییر شرکای تجاری لغو شد.' };
  },
  // Once per step (called from recomputeFx): the slow push, the economic effect held at its level, fading of the caps, and the end of a policy that has no purpose left
  shiftStep(months) {
    const d = this.ensure(this.gs()), m = this.month(this.gs());
    Object.keys(d.tshift).forEach(id => {
      const ts = d.tshift[id]; if (!ts) return;
      Object.keys(ts.cum || {}).forEach(c => { ts.cum[c] *= 0.97; if (Math.abs(ts.cum[c]) < 0.1) delete ts.cum[c]; });
      if (!ts.active) return;
      if (!this.sanctionsOn(id).length) { if (m >= ts.lock) ts.active = false; return; }
      this.counterOf(id).diversify = Math.max(this.counterOf(id).diversify, SANC.maxLevel * 0.95);
      this.shiftPush(id, ts, SHIFT.slow, months / 12);
    });
  }
});
(() => {   // the sanction counter-measure «diversify» is now this policy; the other kinds keep working exactly as before (NPCs still use them)
  const base = Dip.counter;
  Dip.counter = function (id, kind) { return kind === 'diversify' ? this.activateShift(id, false) : base.call(this, id, kind); };
  const fx = Dip.recomputeFx; Dip.recomputeFx = function (months) { fx.call(this, months); try { this.shiftStep(months); } catch (e) { console.error('Dip.shiftStep', e); } };
})();
