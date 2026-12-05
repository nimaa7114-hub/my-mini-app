'use strict';
/* =========================================================
 * Specialized air defence (v0.12.0). Pure logic, no DOM. Sits ON TOP of the generic air defence of v0.9 (eco.mil.def.systems + shared ammo), which stays
 * exactly as it was: it is the basic / general defence every country has and the last layer of every interception.
 *
 *  eco.mil.ads = { v, tech: { system: true }, mtech: { missileType: true }, inv: { system: units }, lost: { system: n }, base: { system: n } }
 *    tech  = the country may BUILD the system (production menu). Inventory is a separate number: units it really owns.
 *    mtech = missile production technology BOUGHT on the arms market (the original capabilities of a country stay in military.js: MIL_CAP / tiers).
 *  production = the normal military order queue (kind 'ads'): treasury money + iron / oil from the warehouse + time + production lines (factories) + radar infrastructure.
 *  interception = Military.resolveWave asks Defense.engage first: the specialized layers (outer → inner) fire at the missiles of the wave with their OWN
 *    probabilities (threat class × accuracy × speed × warning time × evasion × weather), using the SAME shared interceptor ammo (a laser uses electricity instead);
 *    what is left is handled by the generic layer exactly as before.
 * Nothing here creates money, units or technology: every change goes through a country's treasury / resources, or comes from the data tables at the start.
 * ======================================================= */
const Defense = {
  ver: 1,
  ammoMult: s => Math.max(0, Math.min(3, s.ammoUse)) > 0 ? Math.max(0.25, Math.min(3, s.ammoUse)) : 0,    // storage space of the shared ammo that one unit brings (laser: none)
  gsOf: () => (typeof gameState !== 'undefined' ? gameState : null),

  /* ---------- state ---------- */
  initial(c) {
    const id = c && c.id, tech = {}, inv = {};
    DEF_SYSTEMS.forEach(s => { const o = ADS_OWN[s.key] || { tech: [], inv: {} }; if (id && o.tech.includes(id)) tech[s.key] = true; const n = id && o.inv[id] ? o.inv[id] : 0; if (n > 0) inv[s.key] = n; });
    return { tech, inv };
  },
  // Creates / completes the state. Safe for old saves: nothing the country already owns is touched; the starting inventory of the REAL owners is added once.
  ensure(eco, c) {
    if (!eco || !eco.mil) return null;
    const m = eco.mil; let A = m.ads;
    if (!A) {
      const i = this.initial(c);
      A = m.ads = { v: this.ver, tech: i.tech, mtech: {}, inv: { ...i.inv }, lost: {}, base: { ...i.inv }, arrears: 0 };
      // the starting units come with their share of the common interceptor stock (75 % full, like every starting defence)
      const add = Math.round(0.75 * MIL.def.ammoPerSys * DEF_SYSTEMS.reduce((a, s) => a + (A.inv[s.key] || 0) * this.ammoMult(s), 0));
      if (add > 0) m.def.ammo = Math.max(0, (m.def.ammo || 0) + add);
    }
    A.tech = A.tech || {}; A.mtech = A.mtech || {}; A.inv = A.inv || {}; A.lost = A.lost || {}; A.base = A.base || {};
    DEF_SYSTEMS.forEach(s => { if (!(A.inv[s.key] >= 0)) A.inv[s.key] = 0; if (!(A.base[s.key] >= 0)) A.base[s.key] = A.inv[s.key]; });
    if (typeof A.arrears !== 'number' || !isFinite(A.arrears)) A.arrears = 0;
    return A;
  },
  A: eco => (eco && eco.mil && eco.mil.ads) || null,
  inv: (eco, key) => (eco && eco.mil && eco.mil.ads && eco.mil.ads.inv[key]) || 0,
  hasTech: (eco, key) => !!(eco && eco.mil && eco.mil.ads && eco.mil.ads.tech[key]),
  total: eco => { const A = eco && eco.mil && eco.mil.ads; return A ? DEF_SYSTEMS.reduce((a, s) => a + (A.inv[s.key] || 0), 0) : 0; },
  queued(eco, key) { return eco.mil.queue.reduce((a, o) => a + (o.kind === 'ads' && (!key || o.type === key) ? o.qty - (o.delivered || 0) : 0), 0); },
  boughtMissileTech(id, key) {
    const gs = this.gsOf(); if (!gs || typeof Military === 'undefined') return false;
    const n = Military.nodeOf(gs, id); return !!(n && n.eco && n.eco.mil && n.eco.mil.ads && n.eco.mil.ads.mtech && n.eco.mil.ads.mtech[key]);
  },
  // shared ammo storage that the specialized units add to the generic one (see Military.ammoCap)
  ammoBonus(eco) { const A = this.A(eco); return A ? Math.round(MIL.def.ammoPerSys * DEF_SYSTEMS.reduce((a, s) => a + (A.inv[s.key] || 0) * this.ammoMult(s), 0)) : 0; },
  // part of the military power index of the diplomacy layer (Dip.milOf): every specialized unit counts 3 points, so a sold / lost system changes the balance
  milPts(eco) { return 3 * this.total(eco); },

  /* ---------- infrastructure and production lines ---------- */
  deployCap: eco => Math.floor(2 + 1.5 * ((eco.built && eco.built.radar) || 0)),             // units that the radar network can integrate
  infraFree(eco) { return Math.max(0, this.deployCap(eco) - this.total(eco) - this.queued(eco)); },
  lineCap: eco => Math.max(1, Math.round(1 + 0.35 * Math.sqrt(Math.max(0, (eco.built && eco.built.missilesilo) || 0)) + 0.9 * Math.sqrt(Math.max(0, (eco.built && eco.built.factory) || 0)))),   // units that can be in production at the same time: military infrastructure (silo / base network) + factories
  lineFree(eco) { return Math.max(0, this.lineCap(eco) - this.queued(eco)); },

  /* ---------- production (the orders themselves are Military.order with kind 'ads') ---------- */
  unit(key) {
    const s = DEF[key]; if (!s) return { price: 0, months: 1, pts: 1, iron: 0, oil: 0, fa: 'سامانه' };
    return { price: s.price, months: s.months, pts: 4, iron: s.iron, oil: s.oil, fa: s.fa };
  },
  // extra checks of an order: technology, production lines, infrastructure (money / resources are checked by Military.quoteOrder)
  check(node, key, qty) {
    const s = DEF[key]; if (!s) return { ok: false, msg: 'سامانه‌ی نامعتبر است.' };
    const e = node.eco; if (!this.hasTech(e, key)) return { ok: false, msg: 'این کشور فناوری ساخت این سامانه را ندارد.' };
    if (qty > this.lineFree(e)) return { ok: false, msg: `ظرفیت خط تولید کافی نیست (${this.lineFree(e)} واحد آزاد).` };
    if (qty > this.infraFree(e)) return { ok: false, msg: 'زیرساخت راداری برای استقرار این تعداد کافی نیست؛ رادار بساز.' };
    return { ok: true };
  },
  deliver(eco, o, n) { const A = this.ensure(eco, null); A.inv[o.type] = (A.inv[o.type] || 0) + n; },

  /* ---------- interception ---------- */
  // Probability that ONE engagement of system s stops ONE missile m (see the header). 0 = it cannot engage this missile at all.
  pk(s, m, det, wx) {
    const cls = MISSILE_CLASS[m.key], base = (s.pk[cls] || 0); if (base <= 0) return 0;
    const spd = clampE(s.vmax / m.speed, 0.1, 1), warnS = Math.max(0, det.warnMin) * 60, dF = clampE(warnS / (s.react * 5), 0.2, 1);
    const env = s.env > 0 && wx != null ? 1 - s.env * (1 - (0.35 + 0.65 * wx)) : 1;                       // weather: 1 (clear) … 0.35 (bad) of the laser's sensitivity
    return clampE(base * s.acc * Math.pow(spd, 0.8) * Math.pow(m.evade, 0.7) * dF * env, 0, 0.97);
  },
  // Outer → inner layers fire at the `qty` missiles of one wave. Returns { layers, engaged, intercepted }. Draws from the SAME random stream as the generic layer.
  engage(gs, D, m, det, dist, qty, rng) {
    const out = { layers: [], engaged: 0, intercepted: 0 }, e = D.eco, A = this.A(e); if (!A || !(qty > 0)) return out;
    const dm = e.mil.def, R = e.resources && e.resources.electricity; let left = qty;
    DEF_SYSTEMS.filter(s => (A.inv[s.key] || 0) > 0).sort((a, b) => a.layer - b.layer).forEach(s => {
      if (left <= 0) return;
      let units = A.inv[s.key] * (s.ready == null ? 1 : s.ready);
      if (s.energy && R) units *= 1 - Math.min(0.8, Math.max(0, R.shortage || 0) * 4);                      // a country that lacks electricity cannot power its lasers
      const wx = s.env > 0 ? rng() : null, p = this.pk(s, m, det, wx);
      if (p < 0.08) return;                                                                                // it cannot meaningfully engage this missile: no shot is wasted
      let n = Math.min(left, Math.floor(units * s.simul + 1e-9)), ammo = 0, energy = 0;
      if (s.energy) { n = Math.min(n, R ? Math.floor(R.reserve / s.energy + 1e-9) : 0); energy = n * s.energy; }
      else { const per = s.shots * s.ammoUse; if (per > 0) n = Math.min(n, Math.floor(dm.ammo / per + 1e-9)); ammo = Math.ceil(n * s.shots * s.ammoUse - 1e-9); }
      if (n <= 0) return;
      const pe = 1 - Math.pow(1 - p, s.shots); let k = 0; for (let i = 0; i < n; i++) if (rng() < pe) k++;
      dm.ammo = Math.max(0, dm.ammo - ammo);
      if (energy > 0 && R) { R.reserve = q2m(Math.max(0, R.reserve - energy)); R.bought = Math.min(R.bought || 0, R.reserve); }
      if (s.opShot && D.t != null) { const c = Math.min(Math.max(0, D.t), n * s.opShot); D.t -= c; e.milSpend = (e.milSpend || 0) + c; }
      out.layers.push({ key: s.key, units: A.inv[s.key], engaged: n, intercepted: k, ammo, energy: Math.round(energy * 1000) / 1000, p: pe });
      out.engaged += n; out.intercepted += k; left -= k;
    });
    return out;
  },
  // 0…1 reading of how well the specialized layers of a country would stop a threat class (for the player's overview; the engine itself never uses it)
  coverage(eco, cls) {
    const A = this.A(eco); if (!A) return 0; let miss = 1;
    DEF_SYSTEMS.forEach(s => { const u = A.inv[s.key] || 0; if (u > 0 && s.pk[cls] > 0) miss *= 1 - Math.min(0.95, s.pk[cls] * s.acc * (1 - Math.exp(-u * s.simul / 6))); });
    return 1 - miss;
  },
  profile(s) { return THREAT_CLASSES.map(t => ({ key: t.key, fa: t.fa, pct: Math.round((s.pk[t.key] || 0) * s.acc * 100) })); },

  /* ---------- damage (a strike on «military bases» also hits the specialized units) ---------- */
  // Called by Military.applyDamage for cat 'base'. `S` = the strike points that went to the specialized part; returns { lost: {key: n}, n }.
  damage(node, S, rng) {
    const A = this.A(node.eco), lost = {}; let n = 0; if (!A || !(S > 0)) return { lost, n };
    DEF_SYSTEMS.forEach(s => {
      const have = A.inv[s.key] || 0; if (have <= 0) return;
      const k = Military.cnt(Military.expKills(S * have / Math.max(1, this.total(node.eco)), have, MIL.dmg.hard.base * 1.3), have, rng);
      if (k > 0) { A.inv[s.key] -= k; A.lost[s.key] = (A.lost[s.key] || 0) + k; lost[s.key] = k; n += k; }
    });
    return { lost, n };
  },
  lostText: lost => Object.entries(lost).map(([k, v]) => `${v} ${DEF[k].fa}`).join(' و '),

  /* ---------- running cost (booked by the arms module every market step; it is a real cost of the treasury) ---------- */
  upkeepYear(eco) { const A = this.A(eco); return A ? DEF_SYSTEMS.reduce((a, s) => a + (A.inv[s.key] || 0) * s.price * s.upkeep, 0) : 0; },
  payUpkeep(node, months) {
    const e = node.eco, A = this.A(e); if (!A || node.t == null) return 0; const cost = this.upkeepYear(e) * months / 12; if (!(cost > 0)) return 0;
    const pay = Math.min(cost, Math.max(0, node.t)); node.t -= pay; e.milSpend = (e.milSpend || 0) + pay; return pay;
  },

  /* ---------- NPC: keeps its own specialized units up to the starting level, through the SAME orders and prices as the player ---------- */
  npcStep(n) {
    if (!Military.ready(n)) return n.t;
    const e = n.eco, m = e.mil, A = this.A(e); if (!A) return n.t;
    const lb = e.lastBudget; if (!lb) return n.t;
    for (const s of DEF_SYSTEMS) {
      if (!A.tech[s.key]) continue;
      const g = n.c.gdp > 0 && m.base.gdp > 0 ? clampE(Math.sqrt(n.c.gdp / m.base.gdp), 0.7, 1.6) : 1;
      const target = Math.round((A.base[s.key] || 0) * g), short = target - (A.inv[s.key] || 0) - this.queued(e, s.key);
      if (short < 1) continue;
      const q = Military.quoteOrder(n, 'ads', s.key, 1);
      if (q.ok && m.fund >= q.cost && n.t - q.cost >= Economy.floor(e)) { const r = Military.order(n, 'ads', s.key, 1); if (r.ok) { m.fund -= r.cost; break; } }
    }
    return n.t;
  }
};
if (typeof module !== 'undefined') module.exports = { Defense };
