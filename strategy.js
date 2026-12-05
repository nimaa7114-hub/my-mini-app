'use strict';
/* =========================================================
 * Strategic layer (v0.14.0). Pure logic, no DOM. It EXTENDS the existing systems (Economy / Market / Diplomacy / War / Decision Engine / Arms Market) through their own doors:
 *   Dip.recomputeFx → eco.dipFx (inflation / growth / shortage / export of every country) · Market C.shocks-like price overlay · Dip.runContracts (real contracts)
 *   Dip.say / Live news · Dip.shift / addTension (relations) · Dip.tally (the Decision Engine) · Dip.declareWar / respondHelpFor / endWar (war)
 * No rule here names a country: geography (who really lies on a strait), capability (missiles, radar, air cover, money), relations, dependence, character and the engine decide.
 *
 *  1. Straits (strategic chokepoints): three states (open / unsafe / closed), a REAL running cost every round (money, missiles, ammunition, readiness), a control % that
 *     comes from the controller's real resources, exemptions that really change who is hurt, effects on prices, inflation, growth, treasury, contracts, relations, news.
 *  2. War influence («ترغیب به جنگ»): offer money + equipment; the target decides with the Decision Engine; real transfer only when it accepts.
 *  3. Help in war: any combatant may ask allies and friends; the helper chooses join / arms / money / intelligence / politics / mediation / neutrality.
 *  4. Hostility drift: pairs at ≤ −92 slowly worsen; near the extreme the crisis / war probability grows (the war itself is still decided by the engine).
 *  5. Peace with reparations (none / pay / receive) and a small prestige effect.  6. Global tension (a small, bounded modifier).
 * ======================================================= */

/* ---------- 1. data: real chokepoints ----------
 * ctl     countries whose territory really lies on the strait (geography; control also needs real capability, see Straits.control)
 * lanes   share of the world's seaborne oil / gas / petrochemicals that passes (approximate, game scale)
 * inside  exporters whose cargo must pass the strait, and the share without a real bypass (pipelines to other coasts)
 * serves  how strongly each continent depends on the lane (importers' exposure)
 * trade   share of world container trade that uses it · size = scale of the operation (cost, missiles needed) */
const STRAITS = [
  { key: 'hormuz', fa: 'تنگه هرمز', icon: '🛢️', ctl: ['ir', 'om'], size: 1.0, trade: 0.06, lanes: { oil: 0.20, gas: 0.22, petchem: 0.18 },
    inside: { sa: 0.55, ae: 0.45, qa: 1, kw: 1, bh: 1, iq: 0.9, ir: 0.85 }, serves: { AS: 1.0, EU: 0.55, AF: 0.45, OC: 0.5, NA: 0.3, SA: 0.25 } },
  { key: 'suez', fa: 'کانال سوئز', icon: '🚢', ctl: ['eg'], size: 0.8, trade: 0.12, lanes: { oil: 0.09, gas: 0.08, petchem: 0.06 }, inside: {}, serves: { EU: 0.85, AS: 0.55, AF: 0.45, OC: 0.3, NA: 0.3, SA: 0.15 } },
  { key: 'babelmandeb', fa: 'تنگه باب‌المندب', icon: '⚓', ctl: ['ye', 'dj', 'er'], size: 0.8, trade: 0.09, lanes: { oil: 0.09, gas: 0.06, petchem: 0.05 }, inside: {}, serves: { EU: 0.8, AS: 0.55, AF: 0.5, OC: 0.25, NA: 0.2, SA: 0.1 } },
  { key: 'bosphorus', fa: 'تنگه‌های بسفر و داردانل', icon: '🌉', ctl: ['tr'], size: 0.5, trade: 0.03, lanes: { oil: 0.03, gas: 0.01, petchem: 0.02 }, inside: { ru: 0.25, ua: 0.35, ro: 0.15, bg: 0.15, ge: 0.35, tr: 0.1 }, serves: { EU: 0.7, AS: 0.3, AF: 0.3, OC: 0.1, NA: 0.1, SA: 0.1 } },
  { key: 'malacca', fa: 'تنگه مالاکا', icon: '🛳️', ctl: ['my', 'id', 'sg'], size: 1.0, trade: 0.25, lanes: { oil: 0.23, gas: 0.12, petchem: 0.12 }, inside: {}, serves: { AS: 1.0, OC: 0.5, EU: 0.3, AF: 0.2, NA: 0.2, SA: 0.1 } },
  { key: 'gibraltar', fa: 'تنگه جبل‌الطارق', icon: '🪨', ctl: ['es', 'ma', 'gb'], size: 0.6, trade: 0.08, lanes: { oil: 0.05, gas: 0.04, petchem: 0.03 }, inside: {}, serves: { EU: 0.8, AF: 0.55, NA: 0.3, AS: 0.2, SA: 0.2, OC: 0.05 } },
  { key: 'panama', fa: 'کانال پاناما', icon: '🛠️', ctl: ['pa'], size: 0.5, trade: 0.05, lanes: { oil: 0.02, gas: 0.02, petchem: 0.02 }, inside: {}, serves: { NA: 0.7, SA: 0.6, AS: 0.4, EU: 0.2, OC: 0.2, AF: 0.05 } }
];
const STRAIT = Object.fromEntries(STRAITS.map(s => [s.key, s]));
const STR_STATE = { open: { fa: 'باز', icon: '🟢', sev: 0, inten: 0 }, unsafe: { fa: 'ناامن', icon: '🟠', sev: 0.35, inten: 0.5 }, closed: { fa: 'بسته', icon: '🔴', sev: 1, inten: 1 } };
const STRAT = {
  missileW: { short: 1.0, cruise: 1.3, tomahawk: 1.3, ballistic: 0.8, hypersonic: 1.0, icbm: 0 },       // how useful a missile type is against shipping
  useOrder: ['short', 'cruise', 'ballistic', 'hypersonic', 'tomahawk'],
  need0: 70, costShare: 0.10, useRate: 0.08, ammoRate: 0.5, minCap: 20,                                   // missile-weights for a full closure of size 1 · money share of a bi-monthly revenue · missiles used / round
  priceK: { oil: 3.0, gas: 2.5, petchem: 2.0 }, resW: { oil: 0.5, gas: 0.3, petchem: 0.2 }, exemptCut: 0.12, maxExempt: 15,
  drift: { band: -92, every: 12, step: 0.45, crisisAt: -99.5 }, peaceAsk: 4, persuade: { minRel: 90, cool: 6, maxMoney: 0.5 }
};
const sclamp = (v, a, b) => Math.max(a, Math.min(b, v));

const Strat = {
  ver: 1,
  gs: () => (typeof gameState !== 'undefined' ? gameState : null),
  ensure(gs) {
    gs = gs || this.gs(); if (!gs) return null;
    let S = gs.strat;
    if (!S || S.v !== this.ver) S = gs.strat = Object.assign({ v: this.ver, straits: {}, overlay: { oil: 1, gas: 1, petchem: 1 }, tension: 0, tx: [], seq: 1, prestige: {}, ask: {}, pc: {}, news: {} }, S || {}, { v: this.ver });
    S.straits = S.straits || {}; S.overlay = S.overlay || { oil: 1, gas: 1, petchem: 1 }; S.tx = S.tx || []; S.prestige = S.prestige || {}; S.ask = S.ask || {}; S.pc = S.pc || {}; S.news = S.news || {};
    STRAITS.forEach(s => { const o = S.straits[s.key] || (S.straits[s.key] = {}); if (!o.status) o.status = 'open'; o.exempt = o.exempt || []; o.rounds = o.rounds || 0; o.hist = o.hist || []; if (!(o.pct >= 0)) o.pct = 0; });
    if (!isFinite(S.tension)) S.tension = 0; ['oil', 'gas', 'petchem'].forEach(k => { if (!(S.overlay[k] > 0)) S.overlay[k] = 1; });
    return S;
  },
  S() { return this.ensure(this.gs()); },
  mo: () => Dip.month(Dip.gs()),
  name: id => Dip.name(id), fnum: (n, d = 0) => Dip.fnum(n, d), money: b => Dip.fmoney(b),
  cont: id => { const c = Dip.cinfo(id); return c ? c.continent : null; },
  nd: id => Dip.node(id),
  say(text, title, imp, ids, kind, lvl, key) {
    const S = this.S(), mo = this.mo(); if (key) { if (S.news[key] === mo) return; S.news[key] = mo; }
    Dip.say(text, title, imp, ids || [], { kind, lvl: lvl || 2, parties: ids || [], key: key || undefined, ticker: text });
  }
};

/* =========================================================
 * 1. STRAITS
 * ======================================================= */
const Straits = {
  list: STRAITS,
  state: key => Strat.S().straits[key],
  geo: (key, id) => STRAIT[key].ctl.includes(id),
  // The control power of country `id` over strait `key` in state `status` ('unsafe' | 'closed'), from REAL resources. Returns the % and every factor (for the UI).
  control(key, id, status) {
    const st = STRAIT[key], n = Strat.nd(id), inten = (STR_STATE[status || 'closed'] || STR_STATE.closed).inten || 0.5;
    const out = { pct: 0, factors: [], need: 0, cost: { money: 0, missiles: 0, ammo: 0 }, weakest: null, stock: 0, ok: false };
    if (!n || !n.eco || !n.eco.enabled || !n.eco.mil) return out;
    const e = n.eco, m = e.mil, war = Dip.warsOf(id), atWar = war.length ? 1 : 0;
    const need = STRAT.need0 * st.size * (0.6 + 0.4 * inten); out.need = need;
    let power = 0, units = 0; STRAT.useOrder.concat(['icbm']).forEach(k => { const q = m.stock[k] || 0; power += q * (STRAT.missileW[k] || 0); units += q; }); out.stock = units; out.power = power;
    // factors (each 0…1): missiles, readiness, surveillance (radar), air cover, the pressure of the enemies, logistics (money)
    const fMsl = 1 - Math.exp(-2.2 * power / need);
    let exh = 0; war.forEach(w => { exh = Math.max(exh, w.ex && w.ex[id] != null ? w.ex[id] : 0); });
    const stage = e.gov ? e.gov.stage || 0 : 0, mon = e.lastBudget && e.lastBudget.months ? e.lastBudget.spending / e.lastBudget.months : 0, cov = mon > 0 ? n.t / mon : 3;
    const fReady = sclamp(1 - 0.5 * exh - 0.2 * Math.max(0, stage - 3) / 3 - (cov < 1 ? 0.2 : 0), 0.15, 1);
    const radar = (e.built && e.built.radar) || 0, fRadar = 0.6 + 0.4 * Math.min(1, radar / (10 * st.size));
    const air = (m.def.systems || 0) + (typeof Defense !== 'undefined' ? Defense.total(e) * 2 : 0), fAir = 0.75 + 0.25 * Math.min(1, air / (6 * st.size));
    let press = 0; war.forEach(w => { const P = Dip.participants(w), foes = P.A.includes(id) ? P.B : P.A; foes.forEach(x => { press += Dip.strength(x); }); });
    Dip.ids().forEach(x => { if (x !== id && !Dip.atWar(id, x) && Dip.rel(id, x) <= -75) press += 0.08 * Dip.strength(x); });      // a hostile country at peace is a small pressure; the enemies of a real war count fully (above)
    const fEnemy = 1 / (1 + 0.5 * sclamp(press / Math.max(1, Dip.strength(id)), 0, 2.5));
    const cost = this.roundCost(key, id, status || 'closed', 0), fLogi = sclamp(0.55 + 0.45 * Math.min(1, n.t / Math.max(1e-6, cost.money * 4)), 0.3, 1);
    out.cost = cost;
    out.factors = [{ k: 'msl', fa: 'ذخیره موشکی', v: fMsl, tip: 'با افزایش ذخیره موشکی، توان کنترل افزایش می‌یابد.', low: 'کمبود موشک توان کنترل تردد را کاهش می‌دهد.' },
      { k: 'ready', fa: 'آمادگی نیروها', v: fReady, tip: 'آمادگی و ثبات داخلی بالا کنترل را پایدار می‌کند.', low: 'فرسودگی جنگ و بحران داخلی آمادگی نیروها را کاهش داده است.' },
      { k: 'radar', fa: 'رادار و رصد', v: fRadar, tip: 'شبکه راداری بیشتر پوشش تنگه را بهتر می‌کند.', low: 'کمبود رادار پوشش تنگه را کم می‌کند.' },
      { k: 'air', fa: 'پوشش هوایی', v: fAir, tip: 'پدافند بیشتر نیروهای کنترل را در برابر حمله حفظ می‌کند.', low: 'پدافند ناکافی نیروهای کنترل را آسیب‌پذیر کرده است.' },
      { k: 'enemy', fa: 'فشار دشمنان', v: fEnemy, tip: 'دشمنان ضعیف‌تر یا کمتر، کنترل را آسان‌تر می‌کنند.', low: 'قدرت دشمنان توان کنترل را کاهش می‌دهد.' },
      { k: 'logi', fa: 'منابع مالی و لجستیک', v: fLogi, tip: 'خزانه‌ی پرتر هزینه‌ی عملیات را تأمین می‌کند.', low: 'کمبود بودجه عملیات توان کنترل تردد را کاهش می‌دهد.' }];
    let p = 0.995; out.factors.forEach(f => { p *= f.v; }); out.pct = Math.round(Math.min(98, 100 * p));
    out.weakest = out.factors.slice().sort((a, b) => a.v - b.v)[0]; out.ok = out.pct >= STRAT.minCap;
    return out;
  },
  // What one round (2 months) costs the controller: money, missiles (weights) and interceptor ammunition. Grows with size, intensity, war, enemy pressure and the DURATION of the control.
  roundCost(key, id, status, rounds) {
    const st = STRAIT[key], inten = STR_STATE[status].inten, n = Strat.nd(id); if (!n || !n.eco) return { money: 0, missiles: 0, ammo: 0 };
    const atWar = Dip.warsOf(id).length ? 1 : 0, dur = 1 + Math.min(2, 0.1 * (rounds || 0)), rev = Dip.revenueOf(id);
    const money = rev / 6 * STRAT.costShare * st.size * inten * (1 + 0.8 * atWar) * dur;
    const need = STRAT.need0 * st.size * (0.6 + 0.4 * inten), missiles = need * STRAT.useRate * inten * (1 + 0.8 * atWar) * dur;
    return { money, missiles, ammo: Math.ceil(missiles * STRAT.ammoRate) };
  },
  eligible(id) {   // strait keys that country `id` may control: it lies on the strait AND has the capability
    return STRAITS.filter(s => s.ctl.includes(id) && this.control(s.key, id, 'unsafe').ok).map(s => s.key);
  },
  geoOnly(id) { return STRAITS.filter(s => s.ctl.includes(id)).map(s => s.key); },
  blocked(key) {   // fraction of the traffic that is really stopped (severity × control %)
    const o = Strat.S().straits[key]; return STR_STATE[o.status].sev * (o.status === 'open' ? 0 : o.pct / 100);
  },
  exFactor(key, id) { const o = Strat.S().straits[key]; return id === o.by || o.exempt.includes(id) ? STRAT.exemptCut : 1; },

  /* ---- player / NPC action ---- */
  setStatus(id, key, status, opts) {
    const S = Strat.S(), o = S.straits[key], st = STRAIT[key], fail = msg => ({ ok: false, msg });
    if (!st || !STR_STATE[status]) return fail('تنگه یا وضعیت نامعتبر است.');
    if (!st.ctl.includes(id)) return fail('این کشور از نظر جغرافیایی به این تنگه دسترسی کنترلی ندارد.');
    if (o.status !== 'open' && o.by && o.by !== id) return fail(`این تنگه هم‌اکنون توسط ${Strat.name(o.by)} کنترل می‌شود.`);
    const n = Strat.nd(id); if (!n || !n.eco || !n.eco.mil) return fail('اطلاعات نظامی کشور کامل نیست.');
    if (status !== 'open') {
      const c = this.control(key, id, status); if (!c.ok) return fail('توان نظامی و زیرساخت لازم برای کنترل این تنگه را نداری.');
      const first = this.roundCost(key, id, status, 0);
      if (o.status === 'open' && n.t < first.money) return fail(`خزانه برای هزینه‌ی اولین دور کنترل کافی نیست (${Strat.money(first.money)}).`);
      if (o.status === 'open') { n.t -= first.money; n.eco.milSpend = (n.eco.milSpend || 0) + first.money; Military.commit(Strat.gs(), n); }        // mobilisation: the first round is paid at once
    }
    const old = o.status; if (old === status) return { ok: true, msg: 'وضعیت تغییری نکرد.' };
    o.status = status; o.by = status === 'open' ? null : id; o.since = Strat.mo(); if (status === 'open') { o.rounds = 0; o.pct = 0; o.hist = []; }
    if (opts && opts.exempt) o.exempt = opts.exempt.filter(x => x !== id).slice(0, STRAT.maxExempt);
    if (status !== 'open' && old === 'open' && !(opts && opts.exempt) && !o.exempt.length && !Strat.isP(id)) o.exempt = this.autoExempt(key, id);
    if (status !== 'open') { const c = this.control(key, id, status); o.pct = c.pct; o.hist = [c.pct]; }
    this.announceChange(key, id, old, status); this.invalidate();
    return { ok: true, msg: `وضعیت ${st.fa} به «${STR_STATE[status].fa}» تغییر کرد.` };
  },
  setExempt(id, key, list) {
    const o = Strat.S().straits[key]; if (!STRAIT[key].ctl.includes(id)) return { ok: false, msg: 'این تنگه زیر کنترل این کشور نیست.' };
    if (o.status !== 'open' && o.by !== id) return { ok: false, msg: 'کنترل تنگه دست کشور دیگری است.' };
    const prev = new Set(o.exempt), next = list.filter(x => x !== id).slice(0, STRAT.maxExempt); o.exempt = next; this.invalidate();
    if (o.status !== 'open') this.politics(key, id, prev, new Set(next));
    return { ok: true, msg: 'فهرست کشورهای مجاز ذخیره شد.' };
  },
  // an NPC controller lets friends / allies / big partners pass (chosen by relations and trade, never by name)
  autoExempt(key, id) {
    const sh = Dip.partnerShares(id), cand = Dip.ids().filter(x => x !== id).map(x => ({ x, s: Dip.rel(id, x) / 100 + (Dip.alliedNow(id, x) ? 0.5 : 0) + 4 * (sh[x] || 0) + 0.3 * Dip.pactsBetween(id, x).length }))
      .filter(r => r.s >= 0.55).sort((a, b) => b.s - a.s).slice(0, STRAT.maxExempt).map(r => r.x); return cand;
  },
  // a decision about who may pass changes how others see the controller (exempted friends up, hurt countries down, their friends slightly down)
  politics(key, id, prev, next) {
    try {
      const added = [...next].filter(x => !prev.has(x)), removed = [...prev].filter(x => !next.has(x));
      added.forEach(x => Dip.shift(id, x, 2.0, 'strait')); removed.forEach(x => Dip.shift(id, x, -3.0, 'strait'));
      removed.forEach(x => Dip.ids().forEach(c => { if (c !== id && c !== x && Dip.rel(c, x) > 60 && Dip.rel(c, id) < 30) Dip.shift(c, id, -0.5, 'strait'); }));
    } catch (e) { /* diplomacy must not break the action */ }
  },
  announceChange(key, id, from, to) {
    const st = STRAIT[key], who = Strat.name(id), a = STR_STATE[from].fa, b = STR_STATE[to].fa, big = to === 'closed' || from === 'closed';
    Strat.say(`${who} وضعیت ${st.fa} را از «${a}» به «${b}» تغییر داد.`, `${STR_STATE[to].icon} ${st.fa}`, big ? 6 : 5, [id], 'strait', big ? 3 : 2, `st:${key}:${to}`);
  },
  invalidate() { this._imp = null; },

  /* ---- economic exposure of a country to the blocked straits ---- */
  dep(id, res) { const n = Strat.nd(id), s = n && n.eco && n.eco.resources && n.eco.resources[res]; if (!s || !(s.d0 > 0)) return 0; return sclamp(((s.imported || 0) + (s.shortage > 0.01 ? s.d0 * s.shortage : 0)) / s.d0, 0, 1); },
  impactOf(id) {
    const mo = Strat.mo(); this._imp = this._imp && this._imp.mo === mo ? this._imp : { mo, map: {} };
    if (this._imp.map[id]) return this._imp.map[id];
    const S = Strat.S(), out = { infl: 0, growth: 0, shortage: 0, exportMul: 1, bill: 0, harm: 0, by: {} };
    STRAITS.forEach(st => {
      const o = S.straits[st.key]; if (o.status === 'open') return; const B = this.blocked(st.key); if (!(B > 0.01)) return;
      const ex = this.exFactor(st.key, id), srv = st.serves[Strat.cont(id)] ?? 0.2;
      let E = 0; Object.keys(STRAT.resW).forEach(r => { E += STRAT.resW[r] * this.dep(id, r) * Math.min(1.5, st.lanes[r] / 0.2); });
      E *= srv; const T = st.trade * Dip.openness(id) * srv * 4;
      const ins = st.inside[id] || 0;
      const v = (E + 0.35 * T) * B * ex;
      out.infl += (5.0 * E + 1.6 * T) * B * ex; out.growth += (2.4 * E + 0.9 * T) * B * ex; out.shortage += 0.10 * E * B * ex; out.bill += 0.02 * E * B * ex;
      if (ins) { const lost = 0.7 * ins * B * ex; out.exportMul *= 1 - lost; out.harm += lost; out.by[st.key] = (out.by[st.key] || 0) + lost; }
      out.harm += v; if (v > 0) out.by[st.key] = (out.by[st.key] || 0) + v;
    });
    out.infl = Math.min(6, out.infl); out.growth = Math.min(3, out.growth); out.shortage = Math.min(0.15, out.shortage); out.bill = Math.min(0.06, out.bill); out.exportMul = Math.max(0.3, out.exportMul);
    return (this._imp.map[id] = out);
  },
  priceTarget(res) {   // world price multiplier of an energy commodity caused by the blocked lanes (+ a small part of the global tension)
    let m = 1; STRAITS.forEach(st => { const B = this.blocked(st.key); if (B > 0) m *= 1 + STRAT.priceK[res] * B * st.lanes[res]; });
    if (res === 'oil' || res === 'gas') m *= 1 + 0.0012 * (Strat.S().tension || 0);
    return m;
  },

  /* ---- one step (2 months): costs, resources, effects, politics, news ---- */
  step(months) {
    const S = Strat.S(), mo = Strat.mo(); this.invalidate();
    STRAITS.forEach(st => {
      const o = S.straits[st.key]; if (o.status === 'open') return;
      const id = o.by, n = Strat.nd(id); if (!n || !n.eco || !n.eco.mil) { o.status = 'open'; return; }
      // the controller pays the round with REAL resources; if it cannot, the control weakens, then ends
      const c0 = this.control(st.key, id, o.status), cost = this.roundCost(st.key, id, o.status, o.rounds);
      const e = n.eco, m = e.mil; let payMoney = Math.min(cost.money, Math.max(0, n.t)), short = payMoney < cost.money - 1e-9;
      n.t -= payMoney; e.milSpend = (e.milSpend || 0) + payMoney;
      let w = cost.missiles, used = 0; for (const k of STRAT.useOrder) { if (w <= 0) break; const have = m.stock[k] || 0, per = STRAT.missileW[k], q = Math.min(have, Math.ceil(w / per)); if (q > 0) { m.stock[k] -= q; used += q; w -= q * per; } }
      if (w > 0.5) short = true;
      const ammoUse = Math.min(m.def.ammo || 0, cost.ammo); m.def.ammo -= ammoUse; Military.commit(Strat.gs(), n);
      o.rounds++; o.last = { money: payMoney, missiles: used, ammo: ammoUse, mo };
      const c1 = this.control(st.key, id, o.status); const prev = o.pct; o.pct = short ? Math.round(c1.pct * 0.75) : c1.pct; o.hist = [...(o.hist || []), o.pct].slice(-8);
      if (o.pct < STRAT.minCap || (short && o.pct < 35)) { const old = o.status; o.status = old === 'closed' ? 'unsafe' : 'open'; o.since = mo; if (o.status === 'open') { o.by = null; o.rounds = 0; o.hist = []; }
        Strat.say(`${Strat.name(id)} به دلیل کمبود منابع و ${c1.weakest ? c1.weakest.fa : 'توان'} ناچار شد ${st.fa} را از «${STR_STATE[old].fa}» به «${STR_STATE[o.status].fa}» برگرداند.`, `${STR_STATE[o.status].icon} ${st.fa}`, 5, [id], 'strait', 2, `stlow:${st.key}`); }
      else if (prev - o.pct >= 8 && o.pct < 90) Strat.say(`توان عملیاتی ${Strat.name(id)} برای کنترل ${st.fa} به ${Strat.fnum(o.pct)}٪ کاهش یافت (${c1.weakest ? c1.weakest.low : ''}).`, `${STR_STATE[o.status].icon} ${st.fa}`, 4, [id], 'strait', 2, `stpct:${st.key}`);
      this.invalidate();
    });
    // NPC controllers decide (rarely, from war / tension, never by name)
    try { this.npcDecide(); } catch (e) { console.error('Straits.npcDecide', e); }
    // effects on the world
    const active = STRAITS.filter(st => S.straits[st.key].status !== 'open');
    if (active.length) { try { this.worldEffects(active, months); } catch (e) { console.error('Straits.worldEffects', e); } }
    else Object.keys(S.news).forEach(k => { if (k.startsWith('stp') || k.startsWith('stbill') || k.startsWith('stoil')) delete S.news[k]; });
  },
  worldEffects(active, months) {
    const S = Strat.S(), mo = Strat.mo(); let hit = [];
    Dip.ids().forEach(id => {
      const n = Strat.nd(id); if (!n || !n.eco || !n.eco.enabled) return; const I = this.impactOf(id); if (!(I.harm > 0.02)) return;
      // the energy bill: a real, bounded charge on the treasury of importers (money leaves, nothing is created)
      if (I.bill > 0 && n.t > 0) { const lb = n.eco.lastBudget, rev = lb && lb.months ? lb.revenue / lb.months * months : Dip.revenueOf(id) / 6, pay = Math.min(n.t, rev * I.bill); if (pay > 0) { n.t -= pay; Military.commit(Strat.gs(), n); } }
      hit.push([id, I.harm]);
      // relations: the more a country is hurt, the more it turns against the controller (bounded per step)
      active.forEach(st => {
        const o = S.straits[st.key], ctl = o.by, v = I.by[st.key] || 0; if (!ctl || id === ctl || v < 0.04) return;
        const dur = 1 + Math.min(1, o.rounds / 6), r = Dip.rel(id, ctl), al = Dip.alliedNow(id, ctl) ? 0.6 : 1, pact = Dip.pactsBetween(id, ctl).length ? 0.8 : 1;
        Dip.shift(id, ctl, -Math.min(5, (0.6 + 9 * v) * dur * al * pact * (r > 40 ? 1.2 : 1)), 'strait'); if (v > 0.15) Dip.addTension(id, ctl, 2 * v * 10);
        if (this.exFactor(st.key, id) < 1 && id !== ctl) Dip.shift(id, ctl, 0.5, 'strait');
      });
    });
    this.contracts(active, months);
    // news from the real numbers
    hit.sort((a, b) => b[1] - a[1]); const top = hit.slice(0, 2).map(x => Strat.name(x[0])), st0 = active[0];
    const oil = S.overlay.oil;
    if (oil >= 1.08) Strat.say(`قیمت جهانی نفت به‌دلیل اختلال در ${active.map(s => s.fa).join(' و ')} ${Strat.fnum(Math.round((oil - 1) * 100))}٪ بالاتر از سطح عادی است.`, '🛢 قیمت انرژی', 5, [S.straits[st0.key].by], 'strait_price', 3, `stoil:${Math.floor(mo / 3)}`);
    if (top.length) Strat.say(`${top.join(' و ')} با افزایش هزینه حمل و واردات انرژی مواجه شدند و خزانه‌ی آن‌ها تحت فشار است.`, '⛽ فشار اقتصادی', 4, hit.slice(0, 2).map(x => x[0]), 'strait_econ', 2, `stbill:${Math.floor(mo / 4)}`);
  },
  // real trade contracts that depend on a blocked route: price ↑, volume ↓, some fail; parties renegotiate (exempt parties are barely touched)
  contracts(active, months) {
    const d = Dip.ensure(Strat.gs()), mo = Strat.mo(); let n = 0, failed = 0, renegot = 0;
    d.contracts.forEach(c => {
      if (c.status !== 'active') { if (c.stBase) { delete c.stBase; } return; }
      if (!['oil', 'gas', 'petchem'].includes(c.res)) return;
      let B = 0; active.forEach(st => {
        const o = Strat.S().straits[st.key], b = this.blocked(st.key), sIn = st.inside[c.seller] || 0, bIn = st.inside[c.buyer] || 0;
        let on = 0; if (sIn > bIn) on = sIn - bIn; else if (!sIn && !bIn && (st.serves[Strat.cont(c.seller)] ?? 0) * (st.serves[Strat.cont(c.buyer)] ?? 0) >= 0.25 && Strat.cont(c.seller) !== Strat.cont(c.buyer)) on = 0.5 * st.lanes[c.res] / 0.2;
        B = Math.max(B, on * b * Math.max(this.exFactor(st.key, c.buyer), this.exFactor(st.key, c.seller) === STRAT.exemptCut && this.exFactor(st.key, c.buyer) === STRAT.exemptCut ? STRAT.exemptCut : this.exFactor(st.key, c.buyer)));
      });
      if (!c.stBase) { if (B < 0.03) return; c.stBase = { price: c.price, qty: c.qty }; renegot++; }
      if (B < 0.02) { c.price = c.stBase.price; c.qty = c.stBase.qty; delete c.stBase; return; }
      c.price = c.stBase.price * (1 + 0.5 * B); c.qty = Math.max(0.01, c.stBase.qty * (1 - 0.5 * B)); n++;
      if (B >= 0.6 && hash01(`${c.id}:${mo}:stk`) < 0.2 * B) { c.status = 'failed'; c.endedAt = mo; c.cause = 'strait'; failed++; Dip.touch(); }
    });
    if (failed || renegot) Strat.say(`${Strat.fnum(renegot + failed)} قرارداد تجاری انرژی تحت تأثیر اختلال تنگه قرار گرفت؛ ${Strat.fnum(failed)} قرارداد لغو شد و بقیه با قیمت و حجم جدید ادامه می‌یابد.`, '📦 قراردادها', 4, [], 'strait_econ', 2, `stc:${Math.floor(mo / 3)}`);
  },
  // the market overlay: a smooth multiplier on the REAL commodity price series (volatility and mean reversion of the market are untouched)
  overlay(M) {
    const S = Strat.S(), C = M.commodity; if (!C) return;
    ['oil', 'gas', 'petchem'].forEach(k => {
      const cur = S.overlay[k] || 1, tgt = this.priceTarget(k), nx = Math.max(0.5, cur + (tgt - cur) * 0.4); if (Math.abs(nx - cur) < 1e-4) return;
      const f = nx / cur; S.overlay[k] = nx;
      if (C.idx[k] != null) { C.idx[k] = Math.min(MARKET.commodity.max, Math.max(MARKET.commodity.min, C.idx[k] * f)); if (C.anchor && C.anchor[k]) C.anchor[k] *= f; if (C.hist && C.hist[k] && C.hist[k].length) C.hist[k][C.hist[k].length - 1] = +C.idx[k].toFixed(4); }
    });
  },

  /* ---- NPC controllers (Decision Engine; war / tension only) ---- */
  npcDecide() {
    const S = Strat.S(), mo = Strat.mo();
    STRAITS.forEach(st => {
      const o = S.straits[st.key];
      if (o.status !== 'open' && o.by && !Strat.isP(o.by)) {      // de-escalate when the reason is gone
        const id = o.by, war = Dip.warsOf(id).length, hostile = Dip.ids().some(x => Dip.rel(id, x) <= -70 && Dip.tens(id, x) >= 40);
        if (!war && !hostile && o.rounds >= 2 && hash01(`${st.key}:${mo}:reopen`) < 0.5) this.setStatus(id, st.key, o.status === 'closed' ? 'unsafe' : 'open');
        else if (o.status === 'closed' && !war && o.rounds >= 4 && hash01(`${st.key}:${mo}:down`) < 0.3) this.setStatus(id, st.key, 'unsafe');
        return;
      }
      if (o.status !== 'open') return;
      st.ctl.filter(id => !Strat.isP(id)).forEach(id => {
        if (o.status !== 'open' || hash01(`${st.key}:${id}:${mo}:go`) > 0.3) return;
        const war = Dip.warsOf(id), foes = new Set(); war.forEach(w => { const P = Dip.participants(w); (P.A.includes(id) ? P.B : P.A).forEach(x => foes.add(x)); });
        Dip.ids().forEach(x => { if (Dip.rel(id, x) <= -70 && Dip.tens(id, x) >= 50) foes.add(x); });
        if (!foes.size || !(war.length || Dip.threatOf(id) > 0.5)) return;
        const D = this.npcScore(st, id, foes), want = D.score >= 1.0 && war.length ? 'closed' : D.score >= 0.45 ? 'unsafe' : 'open';
        if (want !== 'open') this.setStatus(id, st.key, want);
      });
    });
  },
  npcScore(st, id, foes) {
    const cl = Dip._cl, ex = x => { let E = 0; Object.keys(STRAT.resW).forEach(r => { E += STRAT.resW[r] * this.dep(x, r) * Math.min(1.5, st.lanes[r] / 0.2); }); return E * (st.serves[Strat.cont(x)] ?? 0.2); };
    let lev = 0, wsum = 1e-6; foes.forEach(x => { const w = Dip.strength(x); lev += w * cl(ex(x) * 1.6 + (st.inside[x] ? 0.8 : 0), 0, 1); wsum += w; }); lev /= wsum;
    const sh = Dip.partnerShares(id); let own = 0; Object.keys(sh).forEach(x => { if (!foes.has(x)) own += sh[x] * cl(ex(x) * 1.2, 0, 1); }); own = Math.min(1, own * 3) + (st.inside[id] ? 0.25 : 0);
    const ctl = this.control(st.key, id, 'unsafe'), pw = Dip.profile(id).prio, sat = Dip.satOf(id);
    const exporter = ['oil', 'gas'].some(r => { const s = Strat.nd(id).eco.resources[r]; return s && s.d0 > 0 && s.production > s.d0 * 1.3; });
    const parts = { goal: 1.4 * lev + 0.4 * pw.influence, trade: -1.3 * own, risk: -0.9 * (1 - ctl.pct / 100) - 0.5 * Math.min(1, [...foes].reduce((a, x) => a + Dip.strength(x), 0) / Math.max(1, Dip.strength(id)) / 2), mil: 0.5 * ctl.pct / 100 + 0.3 * pw.military,
      econ: (exporter ? 0.5 * (1 - (st.inside[id] || 0)) : 0) - 0.3 * (this.roundCost(st.key, id, 'unsafe', 0).money / Math.max(1e-6, Dip.revenueOf(id) / 6)), public: -0.2 * Math.max(0, 0.65 - sat), dep: -0.3 * Dip.depOn(id, [...foes][0]), rel: -0.4 * own };
    const T = Dip.tally(id, parts, `${st.key}:${id}:${Strat.mo()}:strait`); return { score: T.score, rows: T.rows };
  }
};
Strat.isP = id => Dip.isPlayer(id);

/* =========================================================
 * 2. WAR INFLUENCE («ترغیب به جنگ») — the player (or any country) offers money + equipment; the target decides with the Decision Engine
 * ======================================================= */
const WarPlus = {
  value(offer) {   // value of an offer in USD bn (units at their production price; technology is never part of it)
    let v = offer.money || 0; Object.entries(offer.missiles || {}).forEach(([k, q]) => { if (MISSILE[k]) v += (MISSILE[k].price || 0) * q; }); Object.entries(offer.ads || {}).forEach(([k, q]) => { if (DEF[k]) v += DEF[k].price * q; });
    return v;
  },
  gate(from, to, enemy, offer) {
    const fail = msg => ({ ok: false, msg }); if (!from || !to || !enemy || from === to || to === enemy || from === enemy) return fail('انتخاب کشورها معتبر نیست.');
    if (Dip.rel(from, to) < STRAT.persuade.minRel) return fail(`برای ترغیب به جنگ، رابطه با ${Strat.name(to)} باید دست‌کم ${Strat.fnum(STRAT.persuade.minRel)} باشد.`);
    if (Dip.atWar(from, to)) return fail('دو کشور در جنگ‌اند.');
    if (Dip.atWar(to, enemy)) return fail(`${Strat.name(to)} هم‌اکنون با ${Strat.name(enemy)} در جنگ است.`);
    const S = Strat.S(), mo = Strat.mo(), last = S.pc[`${from}>${to}`]; if (last != null && mo - last < STRAT.persuade.cool) return fail(`پیشنهاد بعدی به این کشور ${Strat.fnum(STRAT.persuade.cool - (mo - last))} ماه دیگر ممکن است.`);
    const A = Military.nodeOf(Strat.gs(), from), B = Military.nodeOf(Strat.gs(), to); if (!A || !B || !A.eco.mil || !B.eco.mil) return fail('اطلاعات نظامی کشور کامل نیست.');
    if ((offer.money || 0) > A.t + 1e-9) return fail('خزانه برای این مبلغ کافی نیست.');
    for (const [k, q] of Object.entries(offer.missiles || {})) if (q > (A.eco.mil.stock[k] || 0)) return fail(`موجودی ${MISSILE[k].fa} کافی نیست.`);
    for (const [k, q] of Object.entries(offer.ads || {})) if (q > Defense.inv(A.eco, k)) return fail(`موجودی ${DEF[k].fa} کافی نیست.`);
    const slots = Object.entries(offer.missiles || {}).reduce((a, [k, q]) => a + MISSILE[k].slots * q, 0); if (slots > Military.freeSlots(B.eco)) return fail('ظرفیت سیلوی کشور مقابل برای این تعداد موشک کافی نیست.');
    if (Object.values(offer.ads || {}).reduce((a, q) => a + q, 0) > Defense.infraFree(B.eco)) return fail('زیرساخت راداری کشور مقابل برای این پدافند کافی نیست.');
    return { ok: true, A, B };
  },
  parts(c, from, enemy, offer) {
    const rF = Dip.rel(c, from) / 100, rE = Dip.rel(c, enemy) / 100, sC = Dip.strength(c), sE = Dip.strength(enemy), cl = Dip._cl, q = Dip.profile(c).prio, sat = Dip.satOf(c), rev = Math.max(0.05, Dip.revenueOf(c));
    const eAl = Dip.alliesOf(enemy).filter(x => x !== c && x !== from).reduce((a, x) => a + Dip.strength(x) * (Dip.rel(x, enemy) > 20 ? 1 : 0.3), 0);
    const val = this.value(offer), eq = Math.min(1, this.value({ missiles: offer.missiles, ads: offer.ads }) / (0.15 * rev * 4 + 1e-6)), mon = Math.min(1.4, Math.sqrt((offer.money || 0) / (0.12 * rev)));
    const dInf = (Dip.influence(from) - Dip.influence(c)) / 60, defending = Dip.alliedNow(c, from) ? 0.2 : 0, pw = Math.sqrt(sC / Dip.maxStrength());
    const wars = Dip.warsOf(c).length, atkd = 0;      // an attack on c itself would already be a war: persuasion is only for countries not yet at war with the enemy
    return {
      rel: 0.8 * rF - 0.7 * rE, ally: 0.4 * (Dip.alliedNow(c, from) ? 1 : 0) - 0.9 * (Dip.alliedNow(c, enemy) ? 1 : 0) - 0.5 * Math.min(1, Dip.pactsBetween(c, enemy).length) + 0.3 * Dip.commonEnemies(c, from),
      threat: -0.9 * Math.min(1.5, (sE + 0.5 * eAl) / Math.max(0.2, sC)) * Dip.prox(c, enemy) + 0.6 * Math.max(0, -rE) + 0.3 * Dip.threatOf(c),
      mil: 0.5 * Dip.pwr(c, enemy) + 0.3 * (Dip.milOf(c) > 20 ? 1 : -0.7) + 0.9 * eq,
      econ: 1.1 * mon - 0.7 * cl(Dip.debtOf(c) - 0.6, 0, 1) - (Dip.treasuryOf(c) < Dip.revenueOf(c) * 0.08 ? 0.6 : 0) - 0.35,
      trade: -1.0 * Dip.depOn(c, enemy) - 0.6 * Dip.resDep(c, enemy) + 0.5 * Dip.depOn(c, from),
      public: -Math.max(0, 0.7 - sat) * 1.2 - 0.4, risk: (-0.7 * Math.min(1.3, sE / Math.max(0.2, sC)) * Dip.prox(c, enemy) - 0.5 * Math.min(1, wars) - 0.3 * Math.min(1, eAl / Math.max(0.5, sC))) * (1 - 0.45 * cl(dInf, 0, 1.2) * Math.max(0, rF)),      // a country that lives under the influence of the persuader (and likes it) fears the enemy a little less (influence ≠ control: it only lowers the fear)
      dep: 1.3 * cl(dInf, -0.5, 1) + 0.5 * Dip.depOn(c, from), goal: q.influence * 0.35 * Math.max(0, -rE) - 0.6 * pw * (1 - Math.max(0, rF)) - 0.2
    };
  },
  odds(from, to, enemy, offer) {
    const T = Dip.tally(to, this.parts(to, from, enemy, offer), `${from}>${to}>${enemy}:war`), S = T.score, p = 1 / (1 + Math.exp(-(S - 1.0) / 0.55));
    return { p: sclamp(p, 0.01, 0.97), score: S, rows: T.rows, reason: Dip.reasonOf(T.rows, 2, S >= 1.0 ? 1 : -1) };
  },
  persuade(from, to, enemy, offer) {
    const g = this.gate(from, to, enemy, offer); if (!g.ok) return g;
    const S = Strat.S(), mo = Strat.mo(), od = this.odds(from, to, enemy, offer), draw = hash01(`${from}>${to}>${enemy}:draw:${mo}`), accept = draw < od.p;
    S.pc[`${from}>${to}`] = mo; const tx = { id: S.seq++, from, to, enemy, offer: { money: offer.money || 0, missiles: { ...(offer.missiles || {}) }, ads: { ...(offer.ads || {}) } }, p: od.p, status: accept ? 'accepted' : 'rejected', mo, reason: od.reason };
    S.tx.unshift(tx); if (S.tx.length > 60) S.tx.length = 60;
    if (!accept) { Dip.shift(from, to, -1, 'reject'); Strat.say(`${Strat.name(to)} پیشنهاد ${Strat.name(from)} برای جنگ با ${Strat.name(enemy)} را نپذیرفت${od.reason ? ' (' + od.reason + ')' : ''}.`, '⚔️ ترغیب به جنگ', 4, [from, to, enemy], 'war_persuade', 2, `wp:${tx.id}`); return { ok: true, accepted: false, tx, od, msg: `${Strat.name(to)} نپذیرفت (احتمال پذیرش ${Strat.fnum(Math.round(od.p * 100))}٪).` }; }
    // real transfer: money from the treasury of the proposer; units from its inventory to the target's (no technology moves)
    const A = g.A, B = g.B;
    A.t -= offer.money || 0; B.t += offer.money || 0; A.eco.milSpend = (A.eco.milSpend || 0) + (offer.money || 0);
    Object.entries(offer.missiles || {}).forEach(([k, q]) => { if (q > 0) { A.eco.mil.stock[k] -= q; B.eco.mil.stock[k] = (B.eco.mil.stock[k] || 0) + q; } });
    Object.entries(offer.ads || {}).forEach(([k, q]) => { if (q > 0) { A.eco.mil.ads.inv[k] -= q; B.eco.mil.ads.inv[k] = (B.eco.mil.ads.inv[k] || 0) + q; } });
    Military.commit(Strat.gs(), A); Military.commit(Strat.gs(), B); if (typeof Arms !== 'undefined') Arms.bump();
    Dip.shift(from, to, 3, 'accept'); Dip.addCred(to, -1);
    const w = Dip.declareWar(to, enemy, { reason: `به درخواست ${Strat.name(from)}` });
    Strat.say(`${Strat.name(to)} پس از پیشنهاد ${Strat.name(from)} (${Strat.money(WarPlus.value(offer))}) وارد جنگ با ${Strat.name(enemy)} شد.`, '⚔️ ترغیب به جنگ', 6, [from, to, enemy], 'war_persuade', 3, `wp:${tx.id}`);
    return { ok: true, accepted: true, tx, od, war: w, msg: `${Strat.name(to)} پیشنهاد را پذیرفت و وارد جنگ با ${Strat.name(enemy)} شد.` };
  },

  /* ---------- 3. war help: any combatant asks allies and friends ---------- */
  // `from` is a combatant; `helper` decides with the engine (join / arms / money / intelligence / politics / mediation / neutrality)
  askHelp(from, helper, opt) {
    const d = Dip.ensure(Strat.gs()), fail = msg => ({ ok: false, msg }); opt = opt || {};
    const ws = Dip.warsOf(from); if (!ws.length) return fail('این کشور در جنگ نیست.');
    const w = opt.war ? ws.find(x => x.id === opt.war) : ws[0]; if (!w) return fail('جنگ نامعتبر است.');
    const P = Dip.participants(w), mine = P.A.includes(from) ? P.A : P.B, foes = P.A.includes(from) ? P.B : P.A;
    if (helper === from || foes.includes(helper) || mine.includes(helper)) return fail('این کشور از قبل طرف جنگ است.');
    if (Dip.atWar(helper, from)) return fail('این کشور با ما در جنگ است.');
    const S = Strat.S(), mo = Strat.mo(), key = `${from}>${helper}:${w.id}`; if (S.ask[key] != null && mo - S.ask[key] < STRAT.peaceAsk * 2) return fail('اخیراً از این کشور کمک خواسته شده است.');
    S.ask[key] = mo;
    const enemy = foes.includes(w.b) || foes.includes(w.a) ? (foes.includes(w.a) ? w.a : w.b) : foes[0], defending = (w.b === from || (w.sideB || []).includes(from));
    const p = { victim: from, aggressor: enemy, war: w.id, obligation: Dip.pactsBetween(helper, from).some(x => x.type === 'defense') || Dip.alliedNow(helper, from), attackerSide: !defending, requested: true };
    if (Dip.isPlayer(helper)) { d.offers.push({ id: Dip.id(d), type: 'help', from, to: helper, params: p, created: mo, due: mo + DIPC.helpMonths, status: 'pending' }); Strat.say(`${Strat.name(from)} از ${Strat.name(helper)} درخواست کمک در جنگ کرد.`, '🛡️ درخواست کمک', 5, [helper, from], 'war_help', 3); return { ok: true, pending: true, msg: 'درخواست ارسال شد.' }; }
    const D = Dip.helpDecision(helper, p); p.reason = D.reason; const choice = D.choice === 'neutral' ? 'refuse' : D.choice;
    const r = Dip.respondHelpFor(helper, p, choice, true);
    return { ok: true, choice: D.choice, score: D.score, reason: D.reason, msg: r && r.msg ? r.msg : 'پاسخ داده شد.', rows: D.rows };
  },
  // at the start of a war every combatant also asks its closest friends (not only treaty partners); the old code only asked allies
  askFriends(w) {
    const P = Dip.participants(w); [[w.a, true], [w.b, false]].forEach(([side, att]) => {
      if (Dip.isPlayer(side)) return;      // the player asks by hand
      const taken = new Set([...P.A, ...P.B]), c = Dip.ids().filter(x => !taken.has(x) && Dip.rel(x, side) >= 55 && !Dip.alliesOf(side).includes(x) && !Dip.atWar(x, side)).sort((a, b) => Dip.rel(b, side) * Dip.strength(b) - Dip.rel(a, side) * Dip.strength(a)).slice(0, 3);
      c.forEach(h => { try { this.askHelp(side, h, { war: w.id }); } catch (e) { console.error('askFriends', e); } });
    });
  },
  // a combatant under strain asks again, once a year, those who can still help (NPC only)
  reask(w) {
    const mo = Strat.mo(), P = Dip.participants(w);
    [w.a, w.b].forEach(x => { if (Dip.isPlayer(x) || w.end != null) return; if ((w.ex && w.ex[x] || 0) < 0.35 || hash01(`${w.id}:${x}:${mo}:re`) > 0.25) return;
      const taken = new Set([...P.A, ...P.B]), c = Dip.ids().filter(h => !taken.has(h) && Dip.rel(h, x) >= 35).sort((a, b) => Dip.rel(b, x) * Dip.strength(b) - Dip.rel(a, x) * Dip.strength(a))[0]; if (c) this.askHelp(x, c, { war: w.id }); });
  },

  /* ---------- 4. hostility drift and the road to crisis ---------- */
  drift(months) {
    const d = Dip.ensure(Strat.gs()), mo = Strat.mo(), S = Strat.S(), D = STRAT.drift, pairs = Object.keys(Dip.pairMap()); let news = 0;
    pairs.forEach(k => {
      const [a, b] = k.split('|'); const r = Dip.rel(a, b); if (r > D.band) return; if (Dip.atWar(a, b)) return;
      const last = d.ctr['drift|' + k]; if (last != null && mo - last < D.every) { if (r <= D.crisisAt + 0.3) this.crisis(a, b, r); return; }
      d.ctr['drift|' + k] = mo;
      const tn = Dip.tens(a, b), calm = tn < 18 && !Dip.sanctionBetween(a, b) && !Dip.warsOf(a).length && !Dip.warsOf(b).length, T = S.tension / 100;
      const sev = sclamp((D.band - r) / Math.abs(D.band + 100 + 1e-6) + 0, 0, 1);
      let delta = calm ? +0.35 : -(D.step + 0.9 * sev) * (1 + 0.5 * T);                  // calm and improving → the drift stops and reverses; otherwise it gets worse by about a point a year
      Dip.shift(a, b, delta, calm ? 'improve' : 'drift');
      if (!calm) { Dip.addTension(a, b, 3 + 5 * sev); if (news < 2 && r <= -95) { news++; Strat.say(`روابط ${Strat.name(a)} و ${Strat.name(b)} همچنان بدتر می‌شود و تنش میان دو کشور بالا رفته است.`, '📉 روند منفی روابط', 3, [a, b], 'drift', 2, `drift:${k}`); } }
      this.crisis(a, b, Dip.rel(a, b));
    });
  },
  // near the extreme the probabilities of crisis / threat / sanction / incident grow; WAR itself is still decided by npcWarDecision (Decision Engine) – tension only opens the door
  crisis(a, b, r) {
    const mo = Strat.mo(), ext = sclamp((-r - 92) / 8, 0, 1), roll = hash01(`${a}|${b}:${mo}:crisis`); if (roll > 0.08 + 0.4 * ext * ext) return;
    const kind = Math.floor(hash01(`${a}|${b}:${mo}:ck`) * 4), s = Dip.strength(a) >= Dip.strength(b) ? a : b, w = s === a ? b : a;
    if (kind === 0) { Dip.addTension(a, b, 6 + 10 * ext); Strat.say(`بحران میان ${Strat.name(a)} و ${Strat.name(b)} شدت گرفت و نیروها در حالت آماده‌باش قرار گرفتند.`, '⚠️ بحران', 4, [a, b], 'crisis', 3, `cr:${a}|${b}:${Math.floor(mo / 6)}`); }
    else if (kind === 1) { Dip.shift(a, b, -1.2, 'drift'); Dip.addTension(a, b, 5); Strat.say(`حادثه‌ی مرزی/دریایی میان ${Strat.name(a)} و ${Strat.name(b)} روابط را تیره‌تر کرد.`, '⚠️ حادثه', 3, [a, b], 'crisis', 2, `inc:${a}|${b}:${Math.floor(mo / 6)}`); }
    else if (kind === 2 && !Dip.sanctionsOn(w).some(x => x.by === s) && Dip.node(s) && Dip.node(s).t > 0) { try { Dip.imposeSanction(s, w, { level: 'limited', domains: ['trade'], retaliation: false }); } catch (e) { /* sanctions are optional here */ } }
    else { Dip.addTension(a, b, 8 + 8 * ext); Dip.say(`رزمایش‌ها و تهدیدهای متقابل ${Strat.name(a)} و ${Strat.name(b)} افزایش یافت.`, '🪖 تنش نظامی', 3, [a, b], { kind: 'crisis', lvl: 2, parties: [a, b] }); }
  },

  /* ---------- 5. peace with reparations ---------- */
  // who is in the stronger position (positive = `a` is ahead): exhaustion, missiles, money, power
  standing(a, b, w) { const ea = w ? Dip.exhaustion(w, a) : 0.5, eb = w ? Dip.exhaustion(w, b) : 0.5; return sclamp((eb - ea) * 1.6 + 0.8 * Math.log(Math.max(0.05, Dip.strength(a) / Math.max(0.05, Dip.strength(b)))) / 2.5, -1, 1); },
  pride(id) { const q = Dip.profile(id).prio; return sclamp(0.35 * q.influence + 0.25 * q.military + 0.2 * Math.sqrt(Dip.strength(id) / Dip.maxStrength()) + 0.25 * hash01(id + ':pride') - 0.1 * q.stability, 0, 1); },
  // An NPC combatant asks for peace only when its own situation and character make it willing; the old rule fired as soon as exhaustion passed a fixed number
  npcPeaceMove(x, y, w) {
    const mo = Strat.mo(), age = mo - w.start, ex = (w.ex && w.ex[x]) || 0, st = this.standing(x, y, w); if (age < 4) return false;
    const will = ex + 0.35 * Math.max(0, -st) - 0.55 * this.pride(x) - 0.2 * (Dip.profile(x).prio.influence) + 0.01 * Math.min(24, age) - 0.1 + (Dip.node(x) && Dip.node(x).t < Dip.revenueOf(x) * 0.05 ? 0.15 : 0);
    if (will < 0.2 || hash01(`${x}>${y}:peace:${mo}`) > 0.5) return false;
    const rev = Math.max(0.05, Dip.revenueOf(y)); let rep = 'none', amount = 0;
    if (st < -0.35 && Dip.treasuryOf(x) > rev * 0.2) { rep = 'pay'; amount = Math.min(Dip.treasuryOf(x) * 0.25, rev * (0.1 + 0.25 * -st)); }
    else if (st > 0.45 && !Dip.isPlayer(y)) { rep = 'receive'; amount = Math.min(Dip.treasuryOf(y) * 0.25, rev * (0.1 + 0.2 * st)); }
    const r = Dip.act(x, y, 'peace', { rep, amount: Math.round(amount * 1000) / 1000 }); Dip.remember(x, `پیشنهاد صلح به ${Dip.name(y)}`); return !!(r && r.accepted);
  },
  repText: (rep, amount) => rep === 'pay' ? `با پرداخت غرامت ${Dip.fmoney(amount)}` : rep === 'receive' ? `با دریافت غرامت ${Dip.fmoney(amount)}` : 'بدون غرامت'
};

/* =========================================================
 * hooks (wrappers: the originals stay reachable and do their job first / last)
 * ======================================================= */
(function hook() {
  // --- peace variants: validate / evaluate / apply ---
  const validate = Dip.validate;
  Dip.validate = function (from, to, type, p = {}) {
    const v = validate.call(this, from, to, type, p); if (!v.ok || type !== 'peace' || !p.rep || p.rep === 'none') return v;
    const amt = Number(p.amount) || 0; if (!(amt > 0)) return { ok: false, msg: 'مبلغ غرامت را وارد کن.' };
    if (p.rep === 'pay' && Dip.treasuryOf(from) < amt - 1e-9) return { ok: false, msg: 'خزانه برای پرداخت این غرامت کافی نیست.' };
    return v;
  };
  const evaluate = Dip.evaluate;
  Dip.evaluate = function (from, to, type, p = {}) {
    const ev = evaluate.call(this, from, to, type, p); if (type !== 'peace' || !p || ev.hard) return ev;      // v0.14: every kind of peace (also without reparations) is judged on the data of the war
    try {
      const w = this.warBetween(from, to), amt = Number(p.amount) || 0, rev = Math.max(0.05, Dip.revenueOf(to)), F = ev.factors.slice(); let s = ev.score, need = ev.need;
      const st = WarPlus.standing(to, from, w), pr = WarPlus.pride(to), age = w ? Dip.monthsAt(w) : 0, add = (fa, v) => { if (Math.abs(v) >= 0.5) { F.push({ fa, v: Math.round(v * 10) / 10 }); s += v; } };
      if (!p.rep || p.rep === 'none') { add('موقعیت کشور در جنگ', -10 * Math.max(0, st)); add('غرور ملی و اهداف جنگ', -9 * pr * Math.max(0, st)); add('فشار اقتصادی و فرسودگی خزانه', 6 * Math.max(0, Dip.exhaustion(w, to) - 0.4)); }
      else if (p.rep === 'pay') { add('غرامت دریافتی', 30 * Math.min(1, Math.sqrt(amt / (0.3 * rev)))); add('غرور ملی و اهداف جنگ', -8 * pr * Math.max(0, st)); }
      else { if (Dip.treasuryOf(to) < amt * 1.1) return { accept: false, score: -50, need, factors: [{ fa: 'خزانه‌ی کشور مقابل توان پرداخت این غرامت را ندارد', v: -50 }], hard: true }; add('بار غرامت درخواستی', -42 * Math.min(1.5, amt / (0.25 * rev))); add('موقعیت ضعیف در جنگ', 14 * Math.max(0, -st)); add('غرور ملی و اهداف جنگ', -12 * pr); }
      add('مدت جنگ', Math.min(8, 0.3 * age)); need = need + 0.04 * (pr * 30 - 10);
      return { ...ev, accept: s >= need, score: Math.round(s * 10) / 10, need: Math.round(need * 10) / 10, factors: F.sort((x, y) => Math.abs(y.v) - Math.abs(x.v)).slice(0, 8) };
    } catch (e) { console.error('peace evaluate', e); return ev; }
  };
  const applyAccepted = Dip.applyAccepted;
  Dip.applyAccepted = function (from, to, type, p, cost) {
    if (type !== 'peace') return applyAccepted.call(this, from, to, type, p, cost);
    const rep = p && p.rep, amt = Number(p && p.amount) || 0, payer = rep === 'pay' ? from : rep === 'receive' ? to : null, payee = payer === from ? to : from;
    const w = this.warBetween(from, to); if (!w) return { ok: false, msg: 'جنگی نیست.' };
    if (payer && amt > 0) { if (!this.pay(payer, amt)) return { ok: false, msg: 'خزانه‌ی پرداخت‌کننده کافی نیست.' }; this.receive(payee, amt); }
    const st = WarPlus.standing(from, to, w); const r = applyAccepted.call(this, from, to, type, p, cost);
    if (r && r.ok) {
      const S = Strat.S(), rev = Math.max(0.05, Dip.revenueOf(payer || to)), sev = payer ? sclamp(amt / (0.5 * rev), 0, 1) : 0.25, win = payer ? payee : (st >= 0 ? from : to), lose = win === from ? to : from;
      S.prestige[win] = (S.prestige[win] || 0) + 1.5 + 3 * sev; S.prestige[lose] = (S.prestige[lose] || 0) - 1.5 - 3 * sev; Dip._infl = null; Dip._cache = {};
      if (payer) Strat.say(`${Strat.name(payer)} برای پایان جنگ با ${Strat.name(payee)} ${Dip.fmoney(amt)} غرامت پرداخت کرد.`, '💰 صلح با غرامت', 5, [payer, payee], 'peace_pay', 3, `pp:${w.id}`);
      r.msg = `${r.msg} (${WarPlus.repText(rep, amt)})`;
    }
    return r;
  };
  // prestige: a small, fading change of the diplomatic influence index after a lopsided peace
  const infl = Dip.influenceMap;
  Dip.influenceMap = function () {
    const m = infl.call(this), S = Strat.gs() && Strat.gs().strat; if (!S || !S.prestige) return m;
    if (this._pm && this._pm === m) return m;
    const out = {}; Object.keys(m).forEach(k => { out[k] = Math.max(0, Math.min(100, m[k] + (S.prestige[k] || 0))); }); this._pm = out; return out;
  };
  // war start: also ask the closest friends, not only treaty partners
  const requestHelp = Dip.requestHelp;
  Dip.requestHelp = function (w) { requestHelp.call(this, w); try { WarPlus.askFriends(w); } catch (e) { console.error('askFriends', e); } };
  // strategic step: runs once per diplomacy step, right where the sanction effects are rebuilt
  const recompute = Dip.recomputeFx;
  Dip.recomputeFx = function (months) {
    try { Straits.step(months); } catch (e) { console.error('Straits.step', e); }
    recompute.call(this, months);
    try { Strat.afterFx(months); } catch (e) { console.error('Strat.afterFx', e); }
  };
  // the old fixed «exhaustion > 0.45 → ask for peace» rule is replaced by the willingness of the country (character, position, pressure)
  const warStep = Dip.warStep;
  Dip.warStep = function (months) { warStep.call(this, months); try { Dip.activeWars().forEach(w => WarPlus.reask(w)); } catch (e) { console.error('reask', e); } };
  if (typeof Market !== 'undefined') { const mstep = Market.step; Market.step = function (M, nodes, events) { const r = mstep.call(this, M, nodes, events); try { Straits.overlay(M); } catch (e) { console.error('Straits.overlay', e); } return r; }; }
})();

Object.assign(Strat, {
  // merge the strait effects into the modifiers the Economy already reads (eco.dipFx); sanctions keep working exactly as before
  afterFx(months) {
    const mo = this.mo(); Straits.invalidate(); const any = STRAITS.some(s => this.S().straits[s.key].status !== 'open');
    this.updateTension();
    Dip.ids().forEach(id => {
      const n = Dip.node(id); if (!n || !n.eco || !n.eco.enabled) return;
      const I = any ? Straits.impactOf(id) : null;
      if (!I || I.harm < 0.01) { if (n.eco.dipFx && n.eco.dipFx.str) { n.eco.dipFx.infl -= n.eco.dipFx.str.infl; n.eco.dipFx.growth -= n.eco.dipFx.str.growth; delete n.eco.dipFx.str; if (!(n.eco.dipFx.E > 0.002 || n.eco.dipFx.cost > 0.002)) n.eco.dipFx = null; } return; }
      const fx = n.eco.dipFx || (n.eco.dipFx = { exportMul: 1, infl: 0, growth: 0, shortage: 0, fx: 0, E: 0, lines: [], m: mo });
      fx.exportMul = Math.max(0.2, fx.exportMul * I.exportMul); fx.infl += I.infl; fx.growth += I.growth; fx.shortage = Math.min(0.3, fx.shortage + I.shortage); fx.str = { infl: I.infl, growth: I.growth };
    });
  },
  // Global tension 0…100 from the real state of the world (wars, closed straits, sanctions, rivalry of the great powers); smoothed, bounded, used only as a small modifier
  updateTension() {
    const S = this.S(), wars = Dip.activeWars(), maxS = Dip.maxStrength();
    let w = 0; wars.forEach(x => { const P = Dip.participants(x); w += [...P.A, ...P.B].reduce((a, id) => a + Math.sqrt(Dip.strength(id) / maxS), 0); });
    let st = 0; STRAITS.forEach(s => { st += Straits.blocked(s.key) * s.size * Math.min(1.5, (s.lanes.oil + s.lanes.gas) * 4); });
    const sanc = Dip.ensure(this.gs()).sanctions.length, top = Dip.ids().map(id => [id, Dip.strength(id)]).sort((a, b) => b[1] - a[1]).slice(0, 4);
    let riv = 0, cnt = 0; for (let i = 0; i < top.length; i++) for (let j = i + 1; j < top.length; j++) { riv += Math.max(0, -Dip.rel(top[i][0], top[j][0]) - 20) / 80; cnt++; } riv = cnt ? riv / cnt : 0;
    const raw = 100 * (1 - Math.exp(-(0.30 * w + 0.9 * st + 0.012 * sanc + 0.35 * riv)));
    S.tension = Math.round((S.tension + (raw - S.tension) * 0.3) * 10) / 10; S.tensionRaw = raw;
    Object.keys(S.prestige).forEach(k => { S.prestige[k] *= 0.94; if (Math.abs(S.prestige[k]) < 0.1) delete S.prestige[k]; });
    this._pm = null;
  },
  tensionFx: () => 0.0012 * (Strat.S().tension || 0)
});
// hostility drift runs once per diplomacy step (after the NPC decisions of the old logic)
(function hookDrift() { const npcStep = Dip.npcStep; Dip.npcStep = function (months) { npcStep.call(this, months); try { if (Math.floor(Strat.mo() / ECON.stepMonths) % 2 === 0) WarPlus.drift(months); } catch (e) { console.error('drift', e); } }; })();
if (typeof module !== 'undefined') module.exports = { Strat, Straits, WarPlus, STRAITS, STR_STATE, STRAT };
