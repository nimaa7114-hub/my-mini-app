'use strict';
/* =========================================================
 * Military system (v0.9): radar, missile silos, 6 missile types, air defence, missile strikes and their effects.
 * Pure logic, no DOM. Every country (player and 194 NPCs) uses the SAME functions on its own state `eco.mil` / `eco.war`.
 * All numbers are GAME PARAMETERS (relative scales), not real orders of battle.
 *
 *  radar   = eco.built.radar (buildings) × quality level → detection RANGE (there is no separate stored "radar power" score)
 *  silo    = eco.built.missilesilo × capacity per silo → storage slots; every missile needs slots (weights below)
 *  stock   = eco.mil.stock[type]; production queue eco.mil.queue (money from the treasury, iron/oil from the warehouse, time, production capacity)
 *  defence = ONE generic system type (eco.mil.def.systems) + shared interceptor ammo (eco.mil.def.ammo)
 *  strike  = gameState.mil.strikes: launched now, resolved after the flight time (distance ÷ speed) with a seeded draw (a reload cannot re-roll it)
 * Radar only DETECTS (early warning, remaining distance, intel); the air defence INTERCEPTS. They are separate in the logic.
 * ======================================================= */
const MIL = {
  radar: { base: 300, k: 540, max: 6000, lvlBoost: 0.15, maxLvl: 5, noRadarKm: 150, maxBuilt: 999 },
  silo: { slots: 24, lvlBoost: 0.25, maxLvl: 5, oldSlots: 6 },     // v0.14: every silo stores 2× as much as in v0.9.2–v0.13 (24 slots; capacity is derived from the silo count, so every country migrates by itself and no missile is lost); what a missile NEEDS (its slot weight) is unchanged
  def: { quality: 0.9, engage: 2, ammoPerSys: 12, price: 0.35, ammoPrice: 0.004, months: 6, ammoMonths: 2, pts: 6, ammoPts: 0.2, sysIron: 1.2, sysOil: 0.2, ammoIron: 0.03, ammoOil: 0.02 },
  opShare: 0.30,                  // operating cost of a launch = 30 % of the unit price of each missile fired
  dmg: { reconShare: 0.4,         // share of the value of what was destroyed paid by the victim as relief / clean-up (rebuilding is ordinary construction)
    // v0.10.1: strike points needed to destroy ONE building of the kind (hardness). Expected kills = N·(1 − e^(−S / (h·N))): about S/h while few are hit,
    // saturating below N (a big stock is not wiped out by a few missiles; a very heavy raid can still destroy most of it).
    hard: { factory: 12, power: 14, radar: 8, silo: 12, infra: 20, base: 10 },
    govMax: 0.02, econMax: 0.12,
    // how well each missile type suits a kind of target: point (radar, silo, bases) / industrial (factories, energy, government) / area (economy, civilians)
    fit: { short: { pt: 1.15, ind: 1.0, area: 0.8 }, cruise: { pt: 1.2, ind: 1.05, area: 0.75 }, tomahawk: { pt: 1.3, ind: 1.1, area: 0.7 },
      hypersonic: { pt: 1.3, ind: 1.1, area: 0.9 }, ballistic: { pt: 0.85, ind: 1.0, area: 1.25 }, icbm: { pt: 0.8, ind: 1.0, area: 1.35 } },
    kind: { radar: 'pt', silo: 'pt', base: 'pt', factory: 'ind', energy: 'ind', gov: 'ind', econ: 'area', civil: 'area' } },
  npc: { share: { 1: 0.05, 2: 0.04, 3: 0.03, 4: 0.02, 5: 0.01 }, ammoFill: 0.85, batch: 4 }
};

// slots = storage weight in silos · pts = production-capacity weight · evade = how hard it is for the air defence (1 = normal)
const MISSILES = [
  { key: 'short', fa: 'موشک کوتاه‌برد', icon: '🚀', range: 800, speed: 1000, power: 1.0, acc: 0.90, price: 0.0015, months: 2, evade: 1.0, slots: 1, pts: 1, iron: 0.04, oil: 0.03, minTier: 5 },
  { key: 'cruise', fa: 'موشک کروز', icon: '✈️', range: 1400, speed: 850, power: 2.0, acc: 0.72, price: 0.0025, months: 4, evade: 0.9, slots: 1, pts: 2, iron: 0.06, oil: 0.05, minTier: 4 },
  { key: 'hypersonic', fa: 'موشک هایپرسونیک', icon: '⚡', range: 5000, speed: 7400, power: 3.5, acc: 0.80, price: 0.025, months: 12, evade: 0.55, slots: 2, pts: 6, iron: 0.30, oil: 0.25, only: 'HYPER' },
  { key: 'ballistic', fa: 'موشک بالستیک', icon: '☄️', range: 6000, speed: 9000, power: 6.0, acc: 0.60, price: 0.012, months: 8, evade: 0.85, slots: 2, pts: 4, iron: 0.20, oil: 0.15, minTier: 3 },
  { key: 'icbm', fa: 'موشک قاره‌پیما (ICBM)', icon: '🌍', range: 20100, speed: 22000, power: 14, acc: 0.70, price: 0.09, months: 18, evade: 0.75, slots: 4, pts: 10, iron: 0.80, oil: 0.60, only: 'ICBM' },
  { key: 'tomahawk', fa: 'موشک تاماهاوک (Tomahawk)', icon: '🦅', range: 1600, speed: 880, power: 2.8, acc: 0.90, price: 0.0035, months: 4, evade: 0.9, slots: 1, pts: 2, iron: 0.06, oil: 0.05, only: 'TOMAHAWK' }
];
const MISSILE = Object.fromEntries(MISSILES.map(m => [m.key, m]));
// Who may own / build the special types (game design; see report)
const MIL_CAP = {
  HYPER: ['us', 'ru', 'cn', 'in', 'fr', 'ir', 'kp'],
  ICBM: ['us', 'ru', 'cn', 'fr', 'gb', 'in', 'kp', 'il'],
  TOMAHAWK: ['us']
};
// Starting stock (missiles) by tier for a country of average size; the tables below override single countries
const MIL_PROFILE = { 1: { short: 60, cruise: 90, ballistic: 50, hypersonic: 4, icbm: 24 }, 2: { short: 40, cruise: 50, ballistic: 24, hypersonic: 2, icbm: 6 },
  3: { short: 24, cruise: 18, ballistic: 6 }, 4: { short: 12, cruise: 4 }, 5: { short: 3 } };
const MIL_STOCK = {
  us: { short: 30, cruise: 40, tomahawk: 70, ballistic: 40, hypersonic: 6, icbm: 30 },
  ru: { short: 90, cruise: 100, ballistic: 70, hypersonic: 16, icbm: 40 },
  cn: { short: 80, cruise: 90, ballistic: 80, hypersonic: 18, icbm: 26 },
  kp: { short: 60, cruise: 10, ballistic: 40, hypersonic: 2, icbm: 6 },
  ir: { short: 60, cruise: 40, ballistic: 55, hypersonic: 3 },
  il: { short: 30, cruise: 30, ballistic: 20, icbm: 4 },
  pk: { short: 40, cruise: 30, ballistic: 30 }, in: { short: 40, cruise: 40, ballistic: 36, hypersonic: 3, icbm: 8 },
  fr: { short: 20, cruise: 40, ballistic: 20, hypersonic: 2, icbm: 8 }, gb: { short: 20, cruise: 40, ballistic: 16, icbm: 6 }
};
const MIL_RADAR = { us: 50, ru: 48, cn: 47, il: 45 };
const MIL_DEF = { us: 30, ru: 32, cn: 26, il: 24 };
const MIL_RADAR_BY_TIER = { 1: 47, 2: 20, 3: 9, 4: 3, 5: 1 };
const MIL_DEF_BY_TIER = { 1: 24, 2: 12, 3: 5, 4: 2, 5: 0 };

// Military buildings: added to the common construction list (economy.js). `war` = shown in the «ساختمان‌های جنگی» category.
PROJECT_TYPES.push(
  { key: 'radar', fa: 'زیرساخت و پایگاه راداری', icon: '📡', war: true, costShare: 0.0022, months: 6, costGrowth: 1.012, max: MIL.radar.maxBuilt,
    fx: { note: 'قدرت و برد شناسایی راداری کشور را بالا می‌برد؛ فقط شناسایی می‌کند، موشک را نابود نمی‌کند.' } },
  { key: 'missilesilo', fa: 'سیلو موشکی', icon: '🚀', war: true, costShare: 0.0030, months: 8, costGrowth: 1.03,
    fx: { note: 'ظرفیت نگهداری و استقرار موشک‌ها را بالا می‌برد.' } },
  { key: 'radarup', fa: 'ارتقای شبکه راداری', icon: '📡', war: true, hidden: true, upgrade: 'radar', costShare: 0.004, months: 10, costFn: (c, e) => Military.upgradeCost(c, e, 'radar'), fx: { note: 'کیفیت همه‌ی رادارها' } },
  { key: 'siloup', fa: 'ارتقای سیلوهای موشکی', icon: '🚀', war: true, hidden: true, upgrade: 'silo', costShare: 0.005, months: 10, costFn: (c, e) => Military.upgradeCost(c, e, 'silo'), fx: { note: 'ظرفیت هر سیلو' } }
);

// Strike targets: pts = strike points that destroy one building of the category (see Military.applyDamage)
const STRIKE_TARGETS = [
  { key: 'factory', fa: 'کارخانه‌ها و مراکز تولیدی', icon: '🏭' }, { key: 'gov', fa: 'ساختمان‌های دولتی', icon: '🏛️' },
  { key: 'energy', fa: 'زیرساخت‌های انرژی', icon: '⚡' }, { key: 'base', fa: 'پایگاه‌های نظامی', icon: '🎖️' },
  { key: 'radar', fa: 'تأسیسات و ساختمان‌های راداری', icon: '📡' }, { key: 'silo', fa: 'سیلوهای موشکی', icon: '🚀' },
  { key: 'econ', fa: 'مراکز اقتصادی', icon: '💹' }, { key: 'civil', fa: 'مناطق و مراکز غیرنظامی', icon: '🏘️' }
];

function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const q2m = x => Math.round(x * 100 + 1e-9) / 100;

const Military = {
  /* ---------- geography ---------- */
  distance(a, b) {
    const A = GEO[a], B = GEO[b]; if (!A || !B) return null;
    const r = Math.PI / 180, dLa = (B[0] - A[0]) * r, dLo = (B[1] - A[1]) * r;
    const h = Math.sin(dLa / 2) ** 2 + Math.cos(A[0] * r) * Math.cos(B[0] * r) * Math.sin(dLo / 2) ** 2;
    return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
  },
  tierOf: c => MIL_TIER_OF[c.id] || (c.gdp != null && c.gdp > 400 ? 3 : 4),
  scaleF: c => c.gdp > 0 ? clampE(0.55 + 0.45 * Math.log10(c.gdp) / 3.6, 0.55, 1.15) : 0.7,
  canMake(id, key) {
    const m = MISSILE[key]; if (!m) return false;
    const tier = MIL_TIER_OF[id] || 4;
    if (m.only ? MIL_CAP[m.only].includes(id) : tier <= m.minTier) return true;
    return typeof Defense !== 'undefined' && Defense.boughtMissileTech(id, key);      // v0.12: production technology bought on the arms market (the original abilities above stay as they were)
  },
  tier(c) { return this.tierOf(c); },

  /* ---------- state ---------- */
  slotsOfStock(stock) { return MISSILES.reduce((a, m) => a + (stock[m.key] || 0) * m.slots, 0); },
  capPerSilo: eco => Math.floor(MIL.silo.slots * (1 + MIL.silo.lvlBoost * ((eco.mil && eco.mil.lvl.silo) || 0))),
  // Initial inventory of a country: derived from tier, GDP and the small override tables. Same function for the player and the NPCs.
  initial(c) {
    const tier = this.tierOf(c), f = this.scaleF(c) / 0.85, fs = clampE(f, 0.6, 1.2), stock = {};
    const over = MIL_STOCK[c.id], prof = MIL_PROFILE[tier] || {};
    MISSILES.forEach(m => {
      if (!this.canMake(c.id, m.key)) return;
      let n = over && over[m.key] != null ? over[m.key] : Math.round((prof[m.key] || 0) * (tier === 1 ? 1 : fs));
      if (n > 0) stock[m.key] = n;
    });
    const radar = MIL_RADAR[c.id] || Math.max(1, Math.round(MIL_RADAR_BY_TIER[tier] * (tier === 1 ? 1 : fs)));
    let def = MIL_DEF[c.id] != null ? MIL_DEF[c.id] : Math.round(MIL_DEF_BY_TIER[tier] * (tier === 1 ? 1 : fs));
    if (tier <= 4) def = Math.max(1, def);
    // v0.9.2: the starting number of silos is 2× the old one (old rule: stock × 1.15 ÷ 6 slots) and so is the starting stock; every silo also holds 2× (12 slots)
    const oldSilo = this.slotsOfStock(stock) > 0 ? Math.ceil(this.slotsOfStock(stock) * 1.15 / MIL.silo.oldSlots) : 0;
    Object.keys(stock).forEach(k => { stock[k] *= 2; });
    return { radar, silo: oldSilo * 2, def, ammo: Math.round(def * MIL.def.ammoPerSys * 0.75), stock };
  },
  // Creates / completes the military state. Safe for old saves: nothing the player already owns is reset.
  ensure(eco, c) {
    if (!eco) return eco;
    eco.built = eco.built || {};
    if (!eco.mil) {
      const i = c ? this.initial(c) : { radar: 1, silo: 0, def: 0, ammo: 0, stock: {} };
      eco.mil = { v: 1, v092: true, lvl: { radar: 0, silo: 0 }, stock: { ...i.stock }, queue: [], def: { systems: i.def, ammo: i.ammo }, prodDmg: 0, nextId: 1,
        base: { radar: i.radar, silo: i.silo, def: i.def, stock: { ...i.stock }, gdp: c && c.gdp ? c.gdp : null }, fund: 0, lost: { radar: 0, silo: 0, def: 0, missiles: 0, buildings: 0 } };
      if (eco.built.radar == null) eco.built.radar = i.radar;
      if (eco.built.missilesilo == null) eco.built.missilesilo = i.silo;
    }
    const m = eco.mil;
    m.lvl = m.lvl || { radar: 0, silo: 0 }; m.stock = m.stock || {}; m.queue = m.queue || []; m.def = m.def || { systems: 0, ammo: 0 };
    m.base = m.base || { radar: eco.built.radar || 0, silo: eco.built.missilesilo || 0, def: m.def.systems, stock: { ...m.stock }, gdp: null };
    m.lost = m.lost || { radar: 0, silo: 0, def: 0, missiles: 0, buildings: 0 };
    // v0.9.2 (one time, old saves): the STARTING silos and the STARTING missile stock of every country double (silos the player built later keep their count;
    // every silo, old or new, now holds 2× because the capacity per silo changed). `base` keeps the starting inventory, so nothing is invented.
    if (!m.v092) {
      m.v092 = true;
      const bs = m.base.silo || 0; eco.built.missilesilo = (eco.built.missilesilo || 0) + bs; m.base.silo = bs * 2;
      const b = m.base.stock || {}; Object.keys(b).forEach(k => { const add = b[k] || 0; if (add > 0) { m.stock[k] = (m.stock[k] || 0) + add; b[k] = add * 2; } });
    }
    m.prodDmg = 0;      // v0.9.1: the artificial «production capacity» no longer exists
    ['fund'].forEach(k => { if (typeof m[k] !== 'number' || !isFinite(m[k])) m[k] = 0; }); if (!(m.nextId > 0)) m.nextId = 1;
    MISSILES.forEach(x => { if (!(m.stock[x.key] >= 0)) m.stock[x.key] = 0; });
    if (!(m.def.systems >= 0)) m.def.systems = 0; if (!(m.def.ammo >= 0)) m.def.ammo = 0;
    if (typeof eco.built.radar !== 'number') eco.built.radar = 0; if (typeof eco.built.missilesilo !== 'number') eco.built.missilesilo = 0;
    eco.war = eco.war || {};
    ['sat', 'growthPen', 'popLost', 'damage', 'recon'].forEach(k => { if (typeof eco.war[k] !== 'number' || !isFinite(eco.war[k])) eco.war[k] = 0; });
    ['milSpend', 'warSpend'].forEach(k => { if (typeof eco[k] !== 'number' || !isFinite(eco[k])) eco[k] = 0; });
    if (typeof Defense !== 'undefined') Defense.ensure(eco, c);       // v0.12: specialized air defence (technology / inventory); old saves get the real starting inventory once
    return eco;
  },
  ready: n => !!(n && n.eco && n.eco.mil && n.eco.enabled && n.c && n.c.gdp != null && n.t != null),

  /* ---------- radar ---------- */
  radarCount: eco => (eco.built && eco.built.radar) || 0,
  radarRange(eco) {
    const n = this.radarCount(eco), L = (eco.mil && eco.mil.lvl.radar) || 0, R = MIL.radar;
    if (n <= 0) return 0;
    return Math.min(R.max, R.base + R.k * Math.log(1 + n * (1 + R.lvlBoost * L)));
  },
  // 0–100 derived value for the display only (it is computed from the range, never stored)
  radarIndex(eco) { return Math.min(100, this.radarRange(eco) / 40); },

  /* ---------- silos ---------- */
  capacity(eco) { return ((eco.built && eco.built.missilesilo) || 0) * this.capPerSilo(eco); },
  slotsUsed(eco) { return this.slotsOfStock(eco.mil.stock); },
  slotsQueued(eco) { return eco.mil.queue.reduce((a, o) => a + (o.kind === 'missile' ? ((o.qty - (o.delivered || 0)) * MISSILE[o.type].slots) : 0), 0); },
  freeSlots(eco) { return Math.max(0, this.capacity(eco) - this.slotsUsed(eco) - this.slotsQueued(eco)); },
  totalMissiles: eco => MISSILES.reduce((a, m) => a + (eco.mil.stock[m.key] || 0), 0),

  /* ---------- air defence ---------- */
  ammoCap: eco => eco.mil.def.systems * MIL.def.ammoPerSys + (typeof Defense !== 'undefined' ? Defense.ammoBonus(eco) : 0),      // v0.12: the specialized units add storage for the SAME shared ammo
  ammoQueued: eco => eco.mil.queue.reduce((a, o) => a + (o.kind === 'ammo' ? o.qty - (o.delivered || 0) : 0), 0),
  speedF: v => clampE(1 - 0.45 * Math.log10(Math.max(v, 800) / 800), 0.2, 1),
  detF: warnMin => 0.25 + 0.75 * Math.min(1, Math.max(0, warnMin) / 8),
  // Probability that ONE interceptor stops ONE missile: system quality × missile evasiveness × speed × quality of the radar warning
  interceptProb(m, warnMin) { return clampE(MIL.def.quality * m.evade * this.speedF(m.speed) * this.detF(warnMin), 0.02, 0.95); },
  // What the radar of the defender gives for a launch from `dist` km away
  detection(defEco, m, dist) {
    const R = this.radarRange(defEco), horizon = Math.max(R, MIL.radar.noRadarKm), covered = dist <= R;
    const remain = covered ? dist : Math.min(dist, horizon), warnMin = remain / m.speed * 60;
    const level = warnMin >= 30 ? 'هشدار زودهنگام' : warnMin >= 10 ? 'هشدار محدود' : warnMin >= 3 ? 'هشدار دیرهنگام' : 'شناسایی در لحظه‌ی آخر';
    return { range: R, covered, remainKm: remain, warnMin, detectedAfterH: (dist - remain) / m.speed, level };
  },

  /* ---------- production / purchase ---------- */
  unit(kind, type) {
    if (kind === 'missile') { const m = MISSILE[type]; return { price: m.price, months: m.months, pts: m.pts, iron: m.iron, oil: m.oil, fa: m.fa }; }
    if (kind === 'ads') return Defense.unit(type);
    if (kind === 'defsys') return { price: MIL.def.price, months: MIL.def.months, pts: MIL.def.pts, iron: MIL.def.sysIron, oil: MIL.def.sysOil, fa: 'سامانه پدافندی' };
    return { price: MIL.def.ammoPrice, months: MIL.def.ammoMonths, pts: MIL.def.ammoPts, iron: MIL.def.ammoIron, oil: MIL.def.ammoOil, fa: 'مهمات پدافند' };
  },
  // Checks everything an order needs: capability, storage, production capacity, resources, money. Returns the full price list.
  quoteOrder(node, kind, type, qty) {
    const fail = msg => ({ ok: false, msg });
    if (!this.ready(node)) return fail('سیستم نظامی برای این کشور فعال نیست.');
    qty = Math.floor(Number(qty));
    if (!(qty >= 1)) return fail('تعداد معتبر نیست.');
    const e = node.eco, u = this.unit(kind, type), R = e.resources;
    if (kind === 'missile') {
      if (!MISSILE[type]) return fail('نوع موشک نامعتبر است.');
      if (!this.canMake(node.id, type)) return fail('این کشور توانایی تولید این نوع موشک را ندارد.');
      if (qty * MISSILE[type].slots > this.freeSlots(e)) return fail('ظرفیت سیلوهای موشکی کافی نیست؛ سیلوی جدید بساز.');
    } else if (kind === 'ammo') {
      if (e.mil.def.systems <= 0) return fail('ابتدا یک سامانه پدافندی لازم است.');
      if (e.mil.def.ammo + this.ammoQueued(e) + qty > this.ammoCap(e)) return fail('ظرفیت انبار مهمات پدافند کافی نیست.');
    } else if (kind === 'ads') {
      const ck = Defense.check(node, type, qty); if (!ck.ok) return ck;
    } else if (kind !== 'defsys') return fail('نوع سفارش نامعتبر است.');
    const iron = u.iron * qty, oil = u.oil * qty, cost = u.price * qty;
    if (!R || R.iron.reserve + 1e-9 < iron) return fail('آهن موجود در انبار کافی نیست (از بازار جهانی تهیه کن).');
    if (R.oil.reserve + 1e-9 < oil) return fail('نفت موجود در انبار کافی نیست (از بازار جهانی تهیه کن).');
    if (node.t < cost - 1e-9) return fail('خزانه کافی نیست.');
    return { ok: true, qty, cost, iron, oil, months: u.months, fa: u.fa };
  },
  // Largest order the country can pay for RIGHT NOW: limited only by money, iron, oil and (for missiles / ammo) free storage. Closed form, any size.
  maxInfo(node, kind, type) {
    if (!this.ready(node)) return { max: 0, limit: 'none' };
    if (kind === 'missile' && !this.canMake(node.id, type)) return { max: 0, limit: 'tech' };
    if (kind === 'ammo' && node.eco.mil.def.systems <= 0) return { max: 0, limit: 'nosys' };
    if (kind === 'ads' && !Defense.hasTech(node.eco, type)) return { max: 0, limit: 'tech' };
    const u = this.unit(kind, type), R = node.eco.resources, lim = [];
    lim.push(['money', u.price > 0 ? Math.floor(Math.max(0, node.t) / u.price + 1e-9) : Infinity]);
    lim.push(['iron', u.iron > 0 ? Math.floor(R.iron.reserve / u.iron + 1e-9) : Infinity]);
    lim.push(['oil', u.oil > 0 ? Math.floor(R.oil.reserve / u.oil + 1e-9) : Infinity]);
    if (kind === 'missile') lim.push(['silo', Math.floor(this.freeSlots(node.eco) / MISSILE[type].slots)]);
    if (kind === 'ads') { lim.push(['line', Defense.lineFree(node.eco)]); lim.push(['infra', Defense.infraFree(node.eco)]); }
    if (kind === 'ammo') lim.push(['ammoStore', Math.max(0, this.ammoCap(node.eco) - node.eco.mil.def.ammo - this.ammoQueued(node.eco))]);
    const best = lim.reduce((a, x) => x[1] < a[1] ? x : a);
    return { max: Math.max(0, best[1]), limit: best[0] };
  },
  maxOrder(node, kind, type) { return this.maxInfo(node, kind, type).max; },
  order(node, kind, type, qty) {
    const q = this.quoteOrder(node, kind, type, qty); if (!q.ok) return q;
    const e = node.eco, R = e.resources;
    node.t -= q.cost; e.milSpend += q.cost;
    ['iron', 'oil'].forEach(k => { const s = R[k]; s.reserve = q2m(Math.max(0, s.reserve - q[k])); s.bought = Math.min(s.bought || 0, s.reserve); });
    e.mil.queue.push({ id: e.mil.nextId++, kind, type: type || kind, qty: q.qty, delivered: 0, left: q.months, total: q.months, cost: q.cost });
    return q;
  },
  // Production step (called by Economy.step for every country): progress, delivery into free silo space, recovery of damaged capacity
  step(c, eco, months) {
    this.ensure(eco, c); const m = eco.mil, out = [];
    const k2 = months / ECON.stepMonths;
    m.queue.forEach(o => {
      if (o.left > 0) o.left = Math.max(0, o.left - months);
      if (o.left > 0) return;
      const rest = o.qty - o.delivered;
      if (rest <= 0) return;
      let n = 0;
      if (o.kind === 'missile') { n = Math.min(rest, Math.floor(this.slotsFreeNow(eco) / MISSILE[o.type].slots)); m.stock[o.type] = (m.stock[o.type] || 0) + n; }
      else if (o.kind === 'ammo') n = Math.min(rest, Math.max(0, this.ammoCap(eco) - m.def.ammo)), m.def.ammo += n;
      else if (o.kind === 'ads') n = rest, Defense.deliver(eco, o, n);
      else n = rest, m.def.systems += n;
      o.delivered += n;
    });
    m.queue = m.queue.filter(o => o.delivered < o.qty);
    const w = eco.war; w.sat = w.sat < 0.05 ? 0 : w.sat * Math.pow(0.75, k2); w.growthPen = w.growthPen < 0.01 ? 0 : w.growthPen * Math.pow(0.8, k2);
    return out;
  },
  slotsFreeNow(eco) { return Math.max(0, this.capacity(eco) - this.slotsUsed(eco)); },

  /* ---------- upgrades ---------- */
  upgradeLevel: (eco, kind) => (eco.mil && eco.mil.lvl[kind]) || 0,
  upgradeCost(c, eco, kind) {
    const t = PROJECT_TYPES.find(x => x.upgrade === kind), running = eco.projects.filter(p => p.type === t.key).length;
    return Math.max(t.costShare * c.gdp, ECON.minProjectCost) * Math.pow(1.8, this.upgradeLevel(eco, kind) + running);
  },
  // Hook for Economy.startProject: returns an error text or null
  block(c, eco, type) {
    if (!type.war) return null;
    if (type.upgrade) {
      if (this.upgradeLevel(eco, type.upgrade) >= MIL.radar.maxLvl) return 'این ارتقا به بیشترین سطح رسیده است.';
      if (eco.projects.some(p => p.type === type.key)) return 'یک ارتقای مشابه هم‌اکنون در حال ساخت است.';
      return null;
    }
    if (type.max && ((eco.built[type.key] || 0) + eco.projects.filter(p => p.type === type.key).length) >= type.max) return `حداکثر تعداد این ساختمان ${type.max} عدد است.`;
    return null;
  },
  onComplete(eco, type) { if (type.upgrade) { eco.mil.lvl[type.upgrade] = (eco.mil.lvl[type.upgrade] || 0) + 1; return true; } return false; },

  /* ---------- nodes of the game state ---------- */
  nodeOf(gs, id) {
    if (id === gs.selectedCountry) return { isPlayer: true, id, c: gs.countries[id], eco: gs.eco, t: gs.treasury };
    const n = gs.world && gs.world[id]; return n ? { isPlayer: false, id, c: n.c, eco: n.eco, t: n.t, _n: n } : null;
  },
  commit(gs, node) { if (node.isPlayer) gs.treasury = node.t; else node._n.t = node.t; },
  gsEnsure(gs) { if (!gs.mil) gs.mil = { strikes: [], reports: [], counter: 0 }; gs.mil.strikes = gs.mil.strikes || []; gs.mil.reports = gs.mil.reports || []; gs.mil.counter = gs.mil.counter || 0;
    gs.mil.strikes.forEach(o => this.upgradeOp(o)); gs.mil.reports.forEach(r => this.upgradeReport(r));       // v0.9.0 saves: single-type strikes / reports
    return gs.mil; },

  /* ---------- strikes (v0.9.1: one OPERATION may mix any number of missiles of any types) ---------- */
  hours: h => { const f = n => String(n).replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[d]); return h < 1 ? `${f(Math.max(1, Math.round(h * 60)))} دقیقه` : `${f(Math.floor(h))} ساعت${Math.round((h % 1) * 60) ? ' و ' + f(Math.round((h % 1) * 60)) + ' دقیقه' : ''}`; },
  // Range and flight time of one missile type to one target (null = unknown geography)
  trip(attId, tgtId, key) {
    const d = this.distance(attId, tgtId), m = MISSILE[key]; if (d == null) return null;
    return { dist: d, inRange: key === 'icbm' || d <= m.range, hours: Math.max(0.02, d / m.speed) };
  },
  // items = [{ type, qty }]; same type given twice is merged. Every missile keeps its own type: range, stock, price, flight time are checked per type.
  normItems(items) {
    const by = {};
    (items || []).forEach(it => { const q = Math.floor(Number(it && it.qty)); if (MISSILE[it && it.type] && q >= 1) by[it.type] = (by[it.type] || 0) + q; });
    return MISSILES.filter(m => by[m.key]).map(m => ({ type: m.key, qty: by[m.key] }));
  },
  quoteLaunch(gs, attId, tgtId, items) {
    const fail = msg => ({ ok: false, msg }), a = this.nodeOf(gs, attId), t = this.nodeOf(gs, tgtId);
    if (!a || !t) return fail('کشور نامعتبر است.');
    if (attId === tgtId) return fail('نمی‌توان به کشور خودت حمله کرد.');
    if (!a.eco.mil) return fail('سیستم نظامی فعال نیست.');
    const list = this.normItems(items); if (!list.length) return fail('هیچ موشکی انتخاب نشده است.');
    let cost = 0, total = 0, hours = 0; const rows = [];
    for (const it of list) {
      const m = MISSILE[it.type], have = a.eco.mil.stock[it.type] || 0;
      if (it.qty > have) return fail(`موجودی ${m.fa} کافی نیست (${have} موجود).`);
      const tr = this.trip(attId, tgtId, it.type); if (!tr) return fail('فاصله قابل محاسبه نیست.');
      if (!tr.inRange) return fail(`هدف خارج از برد ${m.fa} است (فاصله ${Math.round(tr.dist)} کیلومتر، برد ${m.range}).`);
      const c = it.qty * m.price * MIL.opShare; cost += c; total += it.qty; hours = Math.max(hours, tr.hours);
      rows.push({ m, qty: it.qty, tr, cost: c, det: this.detection(t.eco, m, tr.dist) });
    }
    if (!(a.t != null) || a.t < cost - 1e-9) return fail('خزانه برای هزینه‌ی عملیات کافی نیست.');
    return { ok: true, a, t, rows, qty: total, cost, hours, dist: rows[0].tr.dist };
  },
  // Fires the missiles: each one leaves ITS stock now and the operating cost is paid now; the result comes when the last flight time has passed.
  launch(gs, attId, tgtId, items, cat) {
    const q = this.quoteLaunch(gs, attId, tgtId, items); if (!q.ok) return q;
    if (!STRIKE_TARGETS.some(x => x.key === cat)) return { ok: false, msg: 'هدف حمله نامعتبر است.' };
    const S = this.gsEnsure(gs), e = q.a.eco;
    q.rows.forEach(r => { e.mil.stock[r.m.key] -= r.qty; });
    q.a.t -= q.cost; e.milSpend += q.cost; this.commit(gs, q.a);
    const id = ++S.counter;
    const op = { v: 2, id, att: attId, tgt: tgtId, cat, dist: q.dist, etaH: q.hours, remainH: q.hours, cost: q.cost, qty: q.qty,
      groups: q.rows.map(r => ({ type: r.m.key, qty: r.qty, etaH: r.tr.hours, warn: r.det.level, warnMin: r.det.warnMin, covered: r.det.covered })),
      seed: (Math.imul(id, 2654435761) ^ Math.floor(hash01(attId + tgtId + cat + q.qty) * 4294967295) ^ Math.floor(gs.gameDate.getTime() / 3600000)) >>> 0,
      launched: gs.gameDate.toISOString() };
    S.strikes.push(op);
    this.emit('launch', { id, qty: q.qty, types: op.groups.length, att: attId, tgt: tgtId });
    if (op.groups.some(g => g.covered)) this.emit('radar', { id });        // the target's radar has seen (part of) the operation
    return { ok: true, strike: op, cost: q.cost };
  },
  // Time passes inside the military clock (hours). v0.9.2: every group of missiles lands at ITS OWN flight time and is judged then (interception, ammo, damage);
  // the combined report of the operation is written when its last group has landed. `onEvent` (set by the sound layer) is only told what happened.
  pass(gs, hours, addNews) {
    const S = this.gsEnsure(gs), done = []; this.waves = [];
    S.strikes.slice().sort((a, b) => a.id - b.id).forEach(s => {
      s.remainH = Math.max(0, s.remainH - hours);
      const rep = this.land(gs, s, addNews);
      if (rep) done.push(rep);
      else if (s.remainH > 1e-9 && s.remainH <= 0.25 && !s.alerted) { s.alerted = true; this.emit('alert', { id: s.id, remainH: s.remainH }); }
    });
    S.strikes = S.strikes.filter(s => !s.finished);
    return done;
  },
  // v0.9.2 display layer only (the result logic is untouched): the status follows the REAL remaining flight time.
  // in the air → last 3.4 minutes «در آسمان هدف» → last 1.2 minutes «درگیری با پدافند». A short flight simply starts in a later phase (never a negative time).
  PHASES: { sky: 3.4 / 60, engage: 1.2 / 60 },
  phase(remainH) {
    const r = Math.max(0, remainH), P = this.PHASES;
    return r <= P.engage + 1e-9 ? { key: 'engage', fa: 'درگیری با پدافند' } : r <= P.sky + 1e-9 ? { key: 'sky', fa: 'در آسمان هدف' } : { key: 'flight', fa: 'در پرواز' };
  },
  phaseOf(st) { return this.phase(this.nextArrival(st)); },
  emit(type, data) { try { if (typeof Dip !== 'undefined' && Dip.onEvent) Dip.onEvent({ type, ...data }); } catch (e) { /* diplomacy must never break the clock */ }
    try { if (typeof this.onEvent === 'function') this.onEvent({ type, ...data }); } catch (e) { /* sound must never break the game */ } },
  // Time since launch (hours), and which groups of an operation have landed / are still in the air
  elapsed: st => Math.max(0, st.etaH - st.remainH),
  nextArrival(st) { const e = this.elapsed(st), p = st.groups.filter(g => !g.done); return p.length ? Math.max(0, Math.min(...p.map(g => g.etaH)) - e) : 0; },
  // Resolves every group whose flight time has passed (earliest first); returns the final report when the whole operation is over
  land(gs, st, addNews) {
    const e = this.elapsed(st), all = st.remainH <= 1e-9;
    st.groups.map((g, i) => ({ g, i })).filter(x => !x.g.done && (all || x.g.etaH <= e + 1e-9)).sort((a, b) => a.g.etaH - b.g.etaH || a.i - b.i)
      .forEach(x => this.resolveWave(gs, st, x.g));
    if (!st.groups.every(g => g.done)) return null;
    return this.finish(gs, st, addNews);
  },
  // Compatibility: lets the whole operation land at once (used by tests / old call sites)
  resolve(gs, st, addNews) { st.remainH = 0; const r = this.land(gs, st, addNews); gs.mil.strikes = gs.mil.strikes.filter(x => !x.finished); return r; },
  fit(type, cat) { const f = MIL.dmg.fit[type], k = MIL.dmg.kind[cat]; return f && k ? f[k] : 1; },
  // v0.10.1: expected number of buildings destroyed by S strike points when N of the kind exist (see MIL.dmg.hard)
  expKills(S, N, h) { return N > 0 && S > 0 ? N * (1 - Math.exp(-S / (h * N))) : 0; },
  // One group (wave): its own speed, warning time, interception chance, power and accuracy. Only missiles that really hit add strike points.
  // One interceptor per attempt; every system can engage MIL.def.engage missiles per wave; the ammo of the defender is shared by all waves.
  resolveWave(gs, st, g) {
    const D = this.nodeOf(gs, st.tgt), dm = D.eco.mil.def, sys = dm.systems, m = MISSILE[g.type];
    const acc = st.acc = st.acc || { fired: 0, intercepted: 0, hits: 0, points: 0, lines: [], fx: {}, recon: 0, damage: 0, popLost: 0, systems: sys, ammoBefore: dm.ammo };
    const det = this.detection(D.eco, m, st.dist), p = this.interceptProb(m, det.warnMin);
    const rng = mulberry32((st.seed + Math.imul(MISSILES.findIndex(x => x.key === g.type) + 1, 2654435761)) >>> 0);   // own stream per group: chunking the time cannot change the result
    // v0.12: the specialized layers (outer → inner) fire first and use the shared ammo / their own energy; a country without them gets exactly the old result
    const pre = typeof Defense !== 'undefined' ? Defense.engage(gs, D, m, det, st.dist, g.qty, rng) : { layers: [], engaged: 0, intercepted: 0 };
    const rem0 = g.qty - pre.intercepted, eng = Math.min(rem0, sys * MIL.def.engage, dm.ammo); let ic = 0;
    for (let i = 0; i < eng; i++) if (rng() < p) ic++;
    dm.ammo -= eng;                                          // every attempt uses exactly one interceptor
    const rest = rem0 - eng, icT = ic + pre.intercepted, hit = g.qty - icT, noAmmo = sys > 0 && dm.ammo <= 0 ? rest : 0, saturated = sys > 0 ? rest - noAmmo : 0, pts = hit * m.power * m.acc * this.fit(m.key, st.cat);
    g.res = { engaged: eng + pre.engaged, intercepted: icT, hits: hit, noAmmo, saturated, prob: p, warnMin: det.warnMin, warn: det.level, covered: det.covered, remainKm: Math.round(det.remainKm), detectedAfterH: det.detectedAfterH, points: pts, layers: pre.layers };
    g.done = true;
    acc.fired += g.qty; acc.intercepted += icT; acc.hits += hit; acc.points += pts;
    this.commit(gs, D);
    (this.waves = this.waves || []).push({ id: st.id, type: g.type, qty: g.qty, hits: hit, intercepted: icT });
    this.emit('wave', { id: st.id, mtype: g.type, qty: g.qty, hits: hit, intercepted: icT });
    if (hit > 0) this.emit('impact', { id: st.id, hits: hit, power: pts });
  },
  finish(gs, st, addNews) {
    const S = this.gsEnsure(gs), A = this.nodeOf(gs, st.att), D = this.nodeOf(gs, st.tgt), cat = STRIKE_TARGETS.find(x => x.key === st.cat), acc = st.acc, dm = D.eco.mil.def;
    const groups = st.groups.slice().sort((a, b) => a.etaH - b.etaH).map(g => ({ type: g.type, qty: g.qty, etaH: g.etaH, ...g.res }));
    const { fired, intercepted, hits } = acc;
    // The damage is computed ONCE from the strike points of all the waves that really hit (so every cap of the damage model holds per operation);
    // which missiles hit and which were intercepted was decided wave by wave, at each wave's own arrival time.
    const eff = hits > 0 ? this.applyDamage(D, st.cat, acc.points, mulberry32((st.seed ^ 0x5bd1e995) >>> 0)) : { lines: [], recon: 0, damage: 0, popLost: 0, fx: {} };
    this.commit(gs, D);
    Object.assign(acc, { recon: eff.recon, damage: eff.damage, popLost: eff.popLost });
    const toFa = t => String(t).replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[d]), lines = eff.lines.map(toFa), fx = eff.fx; fx.cat = st.cat; fx.recon = eff.recon;
    const result = hits === 0 ? 'همه‌ی موشک‌ها رهگیری شدند؛ هیچ خسارتی وارد نشد.' : intercepted === 0 ? 'حمله موفق بود؛ هیچ موشکی رهگیری نشد.' : toFa(`${intercepted} موشک رهگیری شد و ${hits} موشک به هدف رسید.`);
    const rep = { v: 2, id: st.id, date: gs.gameDate.toISOString(), att: st.att, tgt: st.tgt, cat: st.cat, dist: Math.round(st.dist), etaH: st.etaH, groups, fired, intercepted, hits, points: acc.points,
      systems: acc.systems, ammoBefore: acc.ammoBefore, ammoAfter: dm.ammo, result, lines, recon: acc.recon, damage: acc.damage, popLost: acc.popLost, opCost: st.cost, fx };
    S.reports.unshift(rep); S.reports = S.reports.slice(0, 40);
    st.finished = true;
    if (addNews) addNews(this.newsText(rep, A, D, cat), 'گزارش نظامی', { kind: 'strike', parties: [st.att, st.tgt], rep: { att: st.att, tgt: st.tgt, hits, fired, intercepted, damage: eff.damage, popLost: eff.popLost } });
    return rep;
  },
  // Old (v0.9.0) strikes / reports had one missile type: they are turned into the group form so the rest of the code sees only one format
  upgradeOp(o) {
    if (o && !o.groups && o.type) { o.groups = [{ type: o.type, qty: o.qty, etaH: o.etaH, warn: o.warn, warnMin: o.warnMin, covered: o.detCovered }]; o.v = 2; }
    return o;
  },
  upgradeReport(r) {
    if (r && !r.groups && r.type) {
      r.groups = [{ type: r.type, qty: r.qty, engaged: r.intercepted + Math.max(0, r.hits - (r.noAmmo || 0) - (r.saturated || 0)), intercepted: r.intercepted, hits: r.hits, noAmmo: r.noAmmo || 0, saturated: r.saturated || 0, prob: r.prob, warnMin: r.warnMin, warn: r.warn, covered: r.covered, remainKm: r.remainKm, detectedAfterH: r.detectedAfterH, etaH: r.etaH, points: null }];
      r.fired = r.qty; r.v = 2; r.fx = r.fx || {};
    }
    return r;
  },
  typesText: groups => groups.map(g => `${g.qty} ${MISSILE[g.type].fa}`).join(' + '),
  newsText(r, A, D, cat) {
    const a = A ? A.c.nameFa : r.att, d = D ? D.c.nameFa : r.tgt;
    return `${a} با ${this.typesText(r.groups)} به ${cat.fa} در ${d} حمله کرد. ${r.result}` + (r.lines.length ? ' ' + r.lines.join('، ') + '.' : '');
  },

  /* ---------- v0.10.1 before → after (damage report) ---------- */
  snap(node) {
    const e = node.eco, c = node.c, caps = {}; if (e.resources) Object.entries(e.resources).forEach(([k, s]) => { caps[k] = s.capacity; });
    return { built: { ...e.built }, cap: caps, siloCap: this.capacity(e), radarN: this.radarCount(e), range: Math.round(this.radarRange(e)), sys: e.mil ? e.mil.def.systems : 0, ammo: e.mil ? e.mil.def.ammo : 0, ads: e.mil && e.mil.ads ? { ...e.mil.ads.inv } : {},
      missiles: e.mil ? this.totalMissiles(e) : 0, gdp: c.gdp, pop: c.population };
  },
  // Sections of {k, b, a} (before / after), {k, v} or {k, n} lines. Only what really changed is listed; every number comes from the two snapshots.
  beforeAfter(b, a, node) {
    const out = [], resFa = k => (RESOURCES.find(r => r.key === k) || {}).fa || k, used = new Set();
    // v0.10.2: for a FOREIGN target the military part (silos, radar, air defence) lists ONLY what was destroyed; totals / what is left stay secret (that is what Espionage is for). Economic buildings keep before → after.
    const hide = !(typeof Dip !== 'undefined' && Dip.isPlayer && Dip.isPlayer(node.c.id));
    PROJECT_TYPES.forEach(t => {
      const b0 = b.built[t.key] || 0, a0 = a.built[t.key] || 0; if (b0 === a0 || t.key === 'radar' || t.key === 'missilesilo') return;
      const lines = [{ k: 'نابود شد', n: b0 - a0, noun: t.fa }, { k: 'تعداد ' + t.fa, b: b0, a: a0 }];
      if (t.fx.cap && b.cap[t.fx.cap.res] != null && Math.abs(b.cap[t.fx.cap.res] - a.cap[t.fx.cap.res]) > 0.005) { const r = t.fx.cap.res; used.add(r); lines.push({ k: 'ظرفیت تولید ' + resFa(r), b: b.cap[r], a: a.cap[r], d: 1 }); }
      out.push({ t: `${t.icon} خسارت ${t.fa}`, lines });
    });
    const sb = b.built.missilesilo || 0, sa = a.built.missilesilo || 0;
    if (sb !== sa || b.siloCap !== a.siloCap) { const l = hide ? [] : [{ k: 'ظرفیت سیلو', b: b.siloCap, a: a.siloCap }, { k: 'ظرفیت از دست‌رفته', v: b.siloCap - a.siloCap }];
      if (sb !== sa) l.unshift(...(hide ? [{ k: 'سیلوی نابودشده', n: sb - sa, noun: 'سیلو' }] : [{ k: 'نابود شد', n: sb - sa, noun: 'سیلو' }, { k: 'تعداد سیلو', b: sb, a: sa }]));
      if (b.missiles !== a.missiles) l.push(hide ? { k: 'موشک نابودشده', n: b.missiles - a.missiles, noun: 'موشک' } : { k: 'موجودی موشک', b: b.missiles, a: a.missiles }); if (l.length) out.push({ t: '🚀 خسارت سیلو', lines: l }); }
    if (b.radarN !== a.radarN) out.push({ t: '📡 خسارت راداری', lines: hide ? [{ k: 'رادار نابودشده', n: b.radarN - a.radarN, noun: 'رادار' }] : [{ k: 'نابود شد', n: b.radarN - a.radarN, noun: 'رادار' }, { k: 'تعداد رادار', b: b.radarN, a: a.radarN }, { k: 'برد راداری (کیلومتر)', b: b.range, a: a.range }, { k: 'کاهش برد', v: b.range - a.range }] });
    if (b.sys !== a.sys || b.ammo !== a.ammo) { const l = []; if (b.sys !== a.sys) { l.push({ k: hide ? 'پدافند نابودشده' : 'نابود شد', n: b.sys - a.sys, noun: hide ? 'سامانه پدافندی' : 'سامانه پدافندی' }); if (!hide) l.push({ k: 'سامانه‌های پدافندی', b: b.sys, a: a.sys }); } if (b.ammo !== a.ammo) l.push(hide ? { k: 'مهمات پدافند نابودشده', v: b.ammo - a.ammo } : { k: 'مهمات پدافند', b: b.ammo, a: a.ammo }); out.push({ t: '🛡️ خسارت پدافند', lines: l }); }
    if (typeof DEF !== 'undefined') { const l = []; DEF_SYSTEMS.forEach(d => { const b0 = (b.ads || {})[d.key] || 0, a0 = (a.ads || {})[d.key] || 0; if (b0 !== a0) { l.push({ k: hide ? 'نابود شد: ' + d.fa : 'نابود شد: ' + d.fa, n: b0 - a0, noun: 'واحد' }); if (!hide) l.push({ k: 'تعداد ' + d.fa, b: b0, a: a0 }); } }); if (l.length) out.push({ t: '🛡️ خسارت پدافند تخصصی', lines: l }); }
    const caps = Object.keys(b.cap).filter(r => !used.has(r) && Math.abs(b.cap[r] - a.cap[r]) > 0.005).map(r => ({ k: 'ظرفیت تولید ' + resFa(r), b: b.cap[r], a: a.cap[r], d: 1 }));
    if (caps.length) out.push({ t: '⚙️ ظرفیت تولید', lines: caps });
    const eco = []; if (b.gdp != null && a.gdp != null && Math.abs(b.gdp - a.gdp) > 1e-6) eco.push({ k: 'GDP', b: b.gdp, a: a.gdp, m: 1 });
    if (b.pop != null && a.pop != null && Math.abs(b.pop - a.pop) > 1e-7) eco.push({ k: 'جمعیت', b: b.pop, a: a.pop, p: 1 });
    if (eco.length) out.push({ t: '💹 اثر کلی', lines: eco });
    return out;
  },

  /* ---------- effects on the target (real changes of buildings, capacity, population, GDP, treasury) ---------- */
  // Number of things destroyed by `x` expected losses: the integer part always, the fraction by the seeded draw; never more than exist
  cnt(x, have, rng) { const f = Math.floor(x), n = f + (rng() < x - f ? 1 : 0); return Math.max(0, Math.min(have, n)); },
  baseCost: (c, key) => Math.max(PROJECT_TYPES.find(t => t.key === key).costShare * c.gdp, ECON.minProjectCost),
  // Destroys up to n buildings chosen among `keys` (weighted by how many exist); undoes their capacity and effect right now
  killBuildings(node, keys, n, rng) {
    const e = node.eco, lost = {}; let recon = 0;
    for (let i = 0; i < n; i++) {
      const pool = keys.filter(k => (e.built[k] || 0) > 0), tot = pool.reduce((a, k) => a + e.built[k], 0); if (!tot) break;
      let r = rng() * tot, key = pool[0]; for (const k of pool) { r -= e.built[k]; if (r <= 0) { key = k; break; } }
      const t = PROJECT_TYPES.find(x => x.key === key); e.built[key]--; lost[key] = (lost[key] || 0) + 1;
      if (e.started && e.started[key] > 0) e.started[key] = Math.min(e.started[key], e.built[key] + (e.projects || []).filter(p => p.type === key).length);   // v0.10.1: the next price follows the buildings that are left
      if (e.ramp && e.ramp[key] > e.built[key]) e.ramp[key] = e.built[key];
      if (t.fx.cap && e.resources) { const s = e.resources[t.fx.cap.res]; if (s) s.capacity = Math.max(0.05, s.capacity - t.fx.cap.units); }
      if (t.fx.storage && e.resources) Object.values(e.resources).forEach(s => { s.reserveCap = Math.max(s.d0 * 0.5, s.reserveCap - s.d0 * t.fx.storage); });
      recon += this.baseCost(node.c, key) * MIL.dmg.reconShare;
    }
    return { lost, n: Object.values(lost).reduce((a, v) => a + v, 0), recon };
  },
  nameOf: k => PROJECT_TYPES.find(t => t.key === k).fa,
  lostText(lost) { return Object.entries(lost).map(([k, v]) => `${v} ${this.nameOf(k)}`).join(' و '); },
  // Reduces the capacity of resources by a share (permanent until new buildings are built); returns the value lost per year
  capDamage(node, keys, pct) {
    const e = node.eco; let value = 0;
    if (!e.resources) return 0;
    keys.forEach(k => { const s = e.resources[k]; if (!s) return; const d = s.capacity * pct; s.capacity = Math.max(0.05, s.capacity - d); value += d * s.unitValue * 2; });
    return value;
  },
  // v0.9.2 helpers. Value-weighted production capacity of all resources (what the industry can really produce)
  capValue(e) { return e.resources ? Object.values(e.resources).reduce((a, s) => a + (s.capacity || 0) * (s.unitValue || 0), 0) : 0; },
  // The same strike hurts a huge economy proportionally less than a small one (relative scale of GDP in USD bn, 0.5 … 3)
  sizeF: c => clampE(Math.pow(Math.max(1, c.gdp || 1) / 100, 0.35), 0.5, 3),
  // Yearly state revenue from the current state (taxes follow GDP at once; export income follows the production that was lost)
  revenueNow(node) { try { return node.eco.enabled && node.c.gdp != null ? Economy.estimate(node.c, node.eco, 12).revenue : 0; } catch (err) { return 0; } },
  // Human losses: depend on the TARGET TYPE (rate per strike point), on the strike points (hits × power × accuracy) and on how severe the destruction was (0…1).
  // Civilian areas are the worst; radar / silo are low unless a large share of them was destroyed.
  CAS: { civil: [4.5e-5, 0.30, 0], econ: [1.4e-5, 0.08, 1.5], gov: [0.9e-5, 0.05, 1.5], factory: [1.0e-5, 0.06, 1.5], energy: [0.8e-5, 0.05, 1.5], base: [0.35e-5, 0.03, 4], radar: [0.12e-5, 0.01, 4], silo: [0.15e-5, 0.01, 4] },
  casualties(node, cat, S, sev) {
    const c = node.c, pop = c.population || 0, [rate, cap, k] = this.CAS[cat] || [0, 0, 0];
    const lost = pop * Math.min(cap, S * rate * (1 + k * clampE(sev || 0, 0, 1)));
    if (!(lost > 0)) return 0;
    c.population = pop - lost; if (c.gdp > 0 && c.population > 0) c.gdpPerCapita = Math.round(c.gdp / c.population * 1000);
    node.eco.war.popLost += lost;
    return lost;
  },
  applyDamage(node, cat, S, rng) {
    const c = node.c, e = node.eco, w = e.war, lines = [], gdp = c.gdp, fx = { cat }, out = { lines, recon: 0, damage: 0, popLost: 0, fx };
    const hasEco = e.enabled && gdp != null, sat0 = w.sat, gp0 = w.growthPen, rev0 = hasEco ? this.revenueNow(node) : 0, cap0 = this.capValue(e), size = this.sizeF(c);
    const gdpLoss = frac => { if (!hasEco || !(frac > 0)) return 0; const loss = gdp * frac; c.gdp = gdp - loss; if (c.population > 0) c.gdpPerCapita = Math.round(c.gdp / c.population * 1000); return loss; };
    const sat = v => { w.sat = Math.min(40, w.sat + v); }, gp = v => { w.growthPen = Math.min(4, w.growthPen + v); };
    const addB = lost => { fx.buildings = fx.buildings || {}; Object.entries(lost).forEach(([k, v]) => { fx.buildings[k] = (fx.buildings[k] || 0) + v; }); };
    const built = keys => keys.reduce((a, k) => a + (e.built[k] || 0), 0);
    let sev = 0, popOverride = null; const snap0 = this.snap(node), H = MIL.dmg.hard;
    if (cat === 'factory') {
      const keys = ['factory', 'ironmine', 'food', 'oilref', 'gasref', 'petchem'], nb0 = built(keys);
      const k = this.killBuildings(node, keys, this.cnt(this.expKills(S, nb0, H.factory), 999, rng), rng);
      const restS = Math.max(0, S - k.n * H.factory), pct = Math.min(0.2, restS * 0.002);
      const v = this.capDamage(node, ['oil', 'gas', 'iron', 'food', 'petchem'], pct);
      if (k.n) { lines.push(`${this.lostText(k.lost)} نابود شد`); addB(k.lost); }
      if (pct > 0.0005 && hasEco) { lines.push(`ظرفیت تولید صنعتی ${(pct * 100).toFixed(1)}٪ کاهش یافت`); fx.capPct = pct; }
      // v0.9.2: real production lost (capacity of what was destroyed + capacity cut) → GDP in proportion to the destruction (industry ≈ 25 % of GDP)
      const prodPct = cap0 > 0 ? clampE(1 - this.capValue(e) / cap0, 0, 1) : 0, bldShare = nb0 ? k.n / nb0 : 0;
      const frac = Math.min(0.12, 0.20 * (1 - (1 - prodPct) * (1 - bldShare)) / Math.max(1, size * 0.5 + 0.5));
      const gl = gdpLoss(frac); sev = Math.max(bldShare, prodPct);
      if (prodPct > 0.0005 && hasEco) { fx.prodPct = prodPct; lines.push(`تولید واقعی صنعتی ${(prodPct * 100).toFixed(1)}٪ کمتر شد`); }
      if (gl > 0) { fx.gdpLoss = gl; lines.push(`GDP کشور هدف ${money(gl)} کاهش یافت`); }
      out.recon = k.recon + v * MIL.dmg.reconShare + (sev >= 0.25 ? gl * 0.25 : 0);       // severe destruction → extra reconstruction cost
      out.damage = out.recon / MIL.dmg.reconShare + gl; gp(S * 0.01); sat(S * 0.1);
    } else if (cat === 'gov') {
      const loss = hasEco ? MIL.dmg.govMax * (1 - Math.exp(-S / (300 * size))) * gdp : 0;
      out.damage = loss; out.recon = loss; sat(Math.min(10, S * 0.15)); gp(Math.min(1.5, S * 0.01)); fx.govLoss = loss; sev = Math.min(1, loss / Math.max(1e-9, MIL.dmg.govMax * gdp));
      lines.push('ساختمان‌ها و ادارات دولتی آسیب دید');
    } else if (cat === 'energy') {
      const pw0 = built(['power']), k = this.killBuildings(node, ['power'], this.cnt(this.expKills(S, pw0, H.power), 999, rng), rng), restS = Math.max(0, S - k.n * H.power);
      const pe = Math.min(0.25, restS * 0.004), og = Math.min(0.12, restS * 0.002);
      const v = this.capDamage(node, ['electricity'], pe) + this.capDamage(node, ['oil', 'gas'], og);
      if (k.n) { lines.push(`${this.lostText(k.lost)} نابود شد`); addB(k.lost); }
      if (pe > 0.0005 && hasEco) { lines.push(`ظرفیت تولید برق ${(pe * 100).toFixed(1)}٪ کاهش یافت`); fx.elecPct = pe; }
      // v0.9.2: electricity lost = destroyed plants + capacity cut; the sectors that depend on power lose output and the GDP follows the real loss
      const elecLoss = 1 - (1 - (pw0 ? k.n / pw0 : 0)) * (1 - pe);
      const dep = Math.min(0.12, 0.2 * elecLoss); if (dep > 0.0005 && hasEco) { this.capDamage(node, ['iron', 'food', 'petchem'], dep); fx.depPct = dep; lines.push(`تولید بخش‌های وابسته به انرژی ${(dep * 100).toFixed(1)}٪ کاهش یافت`); }
      const frac = Math.min(0.15, (0.15 * elecLoss + 0.04 * og) / Math.max(1, size * 0.5 + 0.5)), gl = gdpLoss(frac); sev = elecLoss;
      const prodPct = cap0 > 0 ? clampE(1 - this.capValue(e) / cap0, 0, 1) : 0; if (prodPct > 0.0005 && hasEco) fx.prodPct = prodPct;
      if (gl > 0) { fx.gdpLoss = gl; lines.push(`GDP کشور هدف ${money(gl)} کاهش یافت`); }
      out.recon = k.recon + v * MIL.dmg.reconShare + (sev >= 0.25 ? gl * 0.25 : 0); out.damage = out.recon / MIL.dmg.reconShare + gl; gp(S * 0.015); sat(S * 0.15);
    } else if (cat === 'base') {
      const m = e.mil, def0 = m.def.systems, adsN = typeof Defense !== 'undefined' ? Defense.total(e) : 0, Sg = adsN > 0 ? S * def0 / Math.max(1, def0 + adsN) : S;    // v0.12: the strike points are shared between the generic and the specialized units (no one has more to lose than the strike can give)
      const dSys = this.cnt(this.expKills(Sg, m.def.systems, H.base), m.def.systems, rng), dAmmo = Math.min(m.def.ammo, Math.round(S * 0.8));
      const dAds = adsN > 0 ? Defense.damage(node, S - Sg, rng) : { lost: {}, n: 0 };
      if (dAds.n) { lines.push(`${Defense.lostText(dAds.lost)} نابود شد`); fx.adsLost = dAds.lost; }
      m.def.systems -= dSys; m.def.ammo = Math.min(Math.max(0, m.def.ammo - dAmmo), m.def.systems * MIL.def.ammoPerSys); m.lost.def += dSys;
      const delay = S >= 3 && m.queue.some(o => o.left > 0) ? Math.min(6, 2 * Math.ceil(S / 12)) : 0;     // production lines damaged: running orders finish later
      if (delay) m.queue.forEach(o => { if (o.left > 0) o.left += delay; });
      if (dSys) { lines.push(`${dSys} سامانه پدافندی نابود شد`); fx.defSystems = dSys; } if (dAmmo) { lines.push(`${dAmmo} واحد مهمات پدافند از بین رفت`); fx.ammoLost = dAmmo; }
      if (delay) { lines.push(`تولید نظامی ${delay} ماه به تأخیر افتاد`); fx.delayMonths = delay; }
      out.recon = (dSys * MIL.def.price + dAmmo * MIL.def.ammoPrice + Object.entries(dAds.lost).reduce((a, [k, v]) => a + v * DEF[k].price, 0)) * MIL.dmg.reconShare; out.damage = out.recon / MIL.dmg.reconShare; sat(S * 0.05); sev = def0 + adsN ? (dSys + dAds.n) / (def0 + adsN) : 0;
    } else if (cat === 'radar') {
      const r0 = built(['radar']), k = this.killBuildings(node, ['radar'], this.cnt(this.expKills(S, r0, H.radar), 9999, rng), rng);
      e.mil.lost.radar += k.n; if (k.n) { lines.push(`${k.n} ساختمان راداری نابود شد`); fx.radarLost = k.n; fx.radarRange = Math.round(this.radarRange(e)); }
      out.recon = k.recon; out.damage = out.recon / MIL.dmg.reconShare; sev = r0 ? k.n / r0 : 0;
    } else if (cat === 'silo') {
      const s0 = built(['missilesilo']), k = this.killBuildings(node, ['missilesilo'], this.cnt(this.expKills(S, s0, H.silo), 9999, rng), rng), m = e.mil;
      m.lost.silo += k.n; let lostM = 0;
      const over = this.slotsUsed(e) - this.capacity(e);
      if (over > 0) {                                           // missiles that no longer have a silo are destroyed with it (largest stocks first)
        let need = over; const order = MISSILES.slice().sort((a, b) => (m.stock[b.key] || 0) * b.slots - (m.stock[a.key] || 0) * a.slots);
        while (need > 0 && this.slotsUsed(e) > 0) { const t = order.find(x => (m.stock[x.key] || 0) > 0); if (!t) break; m.stock[t.key]--; need -= t.slots; lostM++; m.lost.missiles++; }
      }
      if (k.n) { lines.push(`${k.n} سیلوی موشکی نابود شد`); fx.siloLost = k.n; fx.siloCapacity = this.capacity(e); }
      if (lostM) { lines.push(`${lostM} موشک همراه سیلوها از بین رفت`); fx.missilesLost = lostM; }
      out.recon = k.recon; out.damage = out.recon / MIL.dmg.reconShare; sev = s0 ? k.n / s0 : 0;
    } else if (cat === 'econ') {
      // v0.9.2: GDP loss saturates with the strike points and is smaller for a big economy; production, infrastructure and income fall with it
      const frac = MIL.dmg.econMax * (1 - Math.exp(-S / (900 * size))), loss = gdpLoss(frac); sev = frac / MIL.dmg.econMax;
      const k = this.killBuildings(node, ['infra'], this.cnt(this.expKills(S, built(['infra']), H.infra), 999, rng), rng); if (k.n) { lines.push(`${this.lostText(k.lost)} نابود شد`); addB(k.lost); }
      const pc = Math.min(0.12, frac * 0.6); if (pc > 0.0005 && hasEco) this.capDamage(node, ['electricity', 'oil', 'gas', 'iron', 'food', 'petchem'], pc);
      const prodPct = cap0 > 0 ? clampE(1 - this.capValue(e) / cap0, 0, 1) : 0; if (prodPct > 0.0005 && hasEco) { fx.prodPct = prodPct; lines.push(`تولید کل ${(prodPct * 100).toFixed(1)}٪ کمتر شد`); }
      out.damage = loss; out.recon = loss * 0.5 + k.recon; gp(Math.min(3, S * 0.03)); sat(Math.min(8, S * 0.2));
      if (loss > 0) { lines.push(`فعالیت اقتصادی کاهش یافت (GDP ${money(loss)} کمتر)`); fx.gdpLoss = loss; }
    } else if (cat === 'civil') {
      const pop = c.population || 0, lostM = pop * Math.min(0.3, S * 0.000045);
      c.population = pop - lostM; if (c.gdp > 0 && c.population > 0) c.gdpPerCapita = Math.round(c.gdp / c.population * 1000);
      out.popLost = lostM; w.popLost += lostM; sat(Math.min(25, S * 0.5)); gp(Math.min(1, S * 0.01)); popOverride = true;
      out.recon = hasEco ? Math.min(0.08 * gdp, lostM * 4) : 0; out.damage = out.recon;
      lines.push(`جمعیت کشور ${people(lostM)} کاهش یافت`); fx.popLost = lostM;
    }
    // v0.9.2: every kind of target can kill people; how many depends on the target type, the strike points and the severity of the destruction
    if (!popOverride) {
      const lostM = this.casualties(node, cat, S, sev);
      if (lostM * 1e6 >= 1) { out.popLost = lostM; fx.popLost = lostM; lines.push(`جمعیت کشور ${people(lostM)} کاهش یافت`); sat(Math.min(6, lostM / Math.max(1e-9, c.population + lostM) * 300)); }
    }
    // income: tax revenue follows the lower GDP at once; export income follows the lost production (state share of exports)
    if (hasEco && (fx.gdpLoss > 0 || fx.prodPct > 0)) {
      const exp = Object.values(e.resources).reduce((a, s) => a + (s.exportRevenue || 0), 0) * (12 / ECON.reportMonths);
      const il = Math.max(0, rev0 - this.revenueNow(node)) + (fx.prodPct || 0) * exp * ECON.base.exportGovShare;
      if (il > 0) fx.incomeLoss = il;
    }
    // the victim pays the relief / reconstruction from its own treasury: it MAY go negative (the next time step turns the hole into debt)
    if (out.recon > 0 && node.t != null) { node.t -= out.recon; e.warSpend += out.recon; w.recon += out.recon; }
    w.damage += out.damage;
    if (out.recon > 0) lines.push(`هزینه‌ی بازسازی برای کشور هدف: ${money(out.recon)}`);
    fx.ba = this.beforeAfter(snap0, this.snap(node), node);
    fx.recon = out.recon; fx.satHit = w.sat - sat0; fx.growthHit = w.growthPen - gp0;
    if (e.enabled && e.cb && typeof CentralBank !== 'undefined') { const pts = Math.min(25, 2 + S * 0.5); CentralBank.addShock(e, { pts: -pts, steps: 3, reason: 'حمله موشکی' }); fx.cbPts = pts; }
    return out;
  },

  /* ---------- intel from the radar ---------- */
  // Own radar sees the military strength of another country only inside its coverage; outside it only a rough class is known
  intel(gs, myId, tgtId) {
    const a = this.nodeOf(gs, myId), t = this.nodeOf(gs, tgtId); if (!a || !t) return null;
    const d = this.distance(myId, tgtId), R = this.radarRange(a.eco), seen = d != null && d <= R;
    const te = t.eco, tier = this.tierOf(t.c);
    return { seen, dist: d, range: R, tier, radar: seen ? this.radarCount(te) : null, systems: seen ? te.mil.def.systems : null, ammo: seen ? te.mil.def.ammo : null,
      missiles: seen ? this.totalMissiles(te) : null, byType: seen ? { ...te.mil.stock } : null, targetRange: this.radarRange(te) };
  },

  /* ---------- NPC behaviour: same actions as the player, paid from a small share of the revenue ---------- */
  stockTarget(n, key) {
    const b = n.eco.mil.base, g = n.c.gdp > 0 && b.gdp > 0 ? clampE(Math.sqrt(n.c.gdp / b.gdp), 0.5, 2) : 1;
    return Rivals.stockTarget(n, key, Math.round((b.stock[key] || 0) * g));       // v0.9.2: may be raised towards a stronger rival (bought through the normal orders)
  },
  npcStep(n, months) {
    if (!this.ready(n)) return n.t;
    const e = n.eco, m = e.mil, c = n.c, lb = e.lastBudget; if (!lb) return n.t;
    const tier = this.tierOf(c), floor = Economy.floor(e), sound = n.t > 0 && e.debt / c.gdp < WORLD.maxDebtRatio && (typeof Fiscal === 'undefined' || Fiscal.sound(n));
    m.fund += sound ? (MIL.npc.share[tier] || 0.02) * Rivals.milBoost(n) * lb.revenue : 0;      // v0.9.2: rivalry can raise the military share by at most 60 % (only when healthy, economy first)
    m.fund = Math.min(m.fund, lb.revenue * 2);                       // the fund cannot pile up without limit
    const can = (cost, soft) => m.fund >= cost && n.t - cost >= floor * (soft ? 0.3 : 1);     // restoring lost defences / radars / silos may use more of the cash than growth
    const buy = (kind, type, qty, soft) => {
      for (; qty >= 1; qty = Math.floor(qty / 2)) {
        const q = this.quoteOrder(n, kind, type, qty);
        if (q.ok && can(q.cost, soft)) { const r = this.order(n, kind, type, qty); if (r.ok) { m.fund -= r.cost; return true; } }
      }
      return false;
    };
    // 1 interceptors to the normal level, 2 lost defence systems, 3 missiles up to the target stock of the country
    const ammoWant = Math.floor(this.ammoCap(e) * MIL.npc.ammoFill) - m.def.ammo - this.ammoQueued(e);
    if (ammoWant > 0) buy('ammo', null, ammoWant, true);
    const rv = e.rival, defTarget = m.base.def + (rv ? Rivals.extra(n, m.base.def, (rv.built || {}).__def) : 0), radarTarget = m.base.radar + (rv ? Rivals.extra(n, m.base.radar, (rv.built || {}).__radar) : 0);
    if (m.def.systems < defTarget && !m.queue.some(o => o.kind === 'defsys')) buy('defsys', null, Math.min(2, defTarget - m.def.systems), m.def.systems < m.base.def);
    for (const t of MISSILES) {
      if (!this.canMake(n.id, t.key)) continue;
      const short = this.stockTarget(n, t.key) - (m.stock[t.key] || 0) - m.queue.filter(o => o.type === t.key).reduce((a, o) => a + o.qty - o.delivered, 0);
      if (short > 0 && buy('missile', t.key, Math.min(short, MIL.npc.batch))) break;     // one kind per step: no sudden mass production
    }
    // 4 buildings: lost radars / silos are rebuilt, and silos are added when the storage is full (through the normal construction projects)
    if (e.projects.length < WORLD.npcMaxProjects + 2) {      // the military has its own two extra construction slots (civil building keeps its three)
      const needSilo = this.slotsUsed(e) + this.slotsQueued(e) + 4 > this.capacity(e) && (e.built.missilesilo || 0) < m.base.silo * 2 + 2 && Object.keys(m.base.stock).length;
      const wantRadar = (e.built.radar || 0) < radarTarget;
      const key = wantRadar ? 'radar' : needSilo ? 'missilesilo' : null;
      if (key && !e.projects.some(p => p.type === key)) {
        const type = Economy.typeOf(key), cost = Economy.projectCost(c, type, e);
        if (can(cost, true)) { const r = Economy.startProject(c, e, n.t, key); if (r.ok) { m.fund -= cost; n.t = r.treasury; } }
      }
    }
    if (typeof Defense !== 'undefined') Defense.npcStep(n);        // v0.12: specialized systems (own technology only), from the same military fund
    return n.t;
  },

  /* ---------- summary for the UI ---------- */
  summary(node) {
    const e = node.eco, m = e.mil;
    return { radar: this.radarCount(e), radarRange: this.radarRange(e), radarLvl: m.lvl.radar, silos: e.built.missilesilo || 0, siloLvl: m.lvl.silo, capacity: this.capacity(e), used: this.slotsUsed(e),
      queued: this.slotsQueued(e), free: this.freeSlots(e), stock: m.stock, total: this.totalMissiles(e), systems: m.def.systems, ammo: m.def.ammo, ammoCap: this.ammoCap(e), ammoQueued: this.ammoQueued(e),
      queue: m.queue };
  }
};
if (typeof module !== 'undefined') module.exports = { MIL, MISSILES, MISSILE, STRIKE_TARGETS, Military, MIL_CAP };
