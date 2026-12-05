'use strict';
/* =========================================================
 * Rivals (v0.9.2): the country page, the map and the NPC competition all read ONE list: RIVALS in data/rivals-data.js.
 *
 * NPC competition — the NPC is only a DECISION MAKER. Rivals never give it numbers; they only change how much of its OWN real revenue
 * it is willing to send into the normal systems (construction projects, missile orders, radar / air defence), and WHAT it builds first.
 * Everything is then paid, produced and delivered by the normal game systems (Economy.startProject, Military.order, build time, iron, oil).
 *
 *   gap(metric)   = how far the strongest rival is ahead:  r = rival / own,  p = min(1, ln r / ln 3) · feasibility
 *                   (feasibility = 1 up to r = 4, then falls to 0.3 at r ≥ 25: a hopeless chase is not worth chasing)
 *   pressure      = weighted mean of the gaps of a group:   ECONOMY (GDP .3, GDP per capita .2, revenue .3, production .2)
 *                                                           INFRASTRUCTURE (buildings .5, energy .3, cash reserves .2)
 *                                                           MILITARY (missiles .5, radar .2, air defence .3)
 *   health  H ∈ [0,1] = «can I afford to compete now?» = product of ramps: cash above the treasury floor, debt / GDP, budget balance, growth,
 *                       inflation, satisfaction, war damage, shortages of food / electricity. Any crisis → H falls to 0 → no extra spending at all.
 *   economy first: Pinv = (0.5·Pecon + 0.3·Pinfra) / 0.8 drives the extra investment; the military extra is multiplied by (1 − Pinv) (≥ 0.3),
 *                  so a country that is far behind economically keeps its attention on the economy.
 *   extra spending is small and capped: investment share of revenue × (1 + 0.35·Pinv·H), military share × (1 + 0.6·Pmil·H·prio).
 * ======================================================= */
const RIV = {
  maxRatio: 3, hopeless: 25, hopelessFloor: 0.3,
  groups: {
    econ: { gdp: 0.3, gdppc: 0.2, revenue: 0.3, prod: 0.2 },
    infra: { buildings: 0.5, energy: 0.3, reserves: 0.2 },
    mil: { missiles: 0.5, radar: 0.2, def: 0.3 }
  },
  w: { econ: 0.5, infra: 0.3, mil: 0.2 },
  investBoost: 0.35,        // extra share of the usual construction budget at full pressure and full health
  milBoost: 0.6,            // extra share of the usual military budget
  milStockGrow: 0.5         // missiles / radars / air defence may be raised by at most half of the usual target, and by at most 60 % of the gap
};
const ramp = (x, a, b) => b === a ? (x >= b ? 1 : 0) : Math.min(1, Math.max(0, (x - a) / (b - a)));

const Rivals = {
  enabled: true,
  of(id) { return (typeof RIVALS !== 'undefined' && RIVALS[id]) || []; },
  // a country's live state: the player's country or any NPC (same shape {c, eco, t})
  node(id) {
    try { if (typeof Military !== 'undefined' && typeof gameState !== 'undefined' && gameState.countries) { const n = Military.nodeOf(gameState, id); if (n && n.c) return n; } } catch (e) { /* not in a game */ }
    return null;
  },
  metrics(node) {
    const c = node.c, e = node.eco, m = e.mil, b = e.lastBudget, R = e.resources;
    return { gdp: c.gdp, gdppc: c.gdpPerCapita, revenue: b ? b.revenue : null,
      prod: R ? Military.capValue(e) : null, buildings: buildingsOf(e), energy: R && R.electricity ? R.electricity.production : null, reserves: Math.max(0, node.t || 0),
      missiles: m ? Military.slotsUsed(e) : null, radar: m ? Military.radarCount(e) : null, def: m ? m.def.systems : null };
  },
  // one metric: pressure 0…1 (how far the rival is ahead, scaled by how realistic catching up is)
  gap(own, rival) {
    if (own == null || rival == null || !(rival > 0)) return null;
    const r = own > 0 ? rival / own : RIV.maxRatio * 1.34;
    if (r <= 1.05) return 0;
    const p = Math.min(1, Math.log(r) / Math.log(RIV.maxRatio)), over = Math.log(Math.min(r, RIV.hopeless) / 4) / Math.log(RIV.hopeless / 4);
    return p * (r <= 4 ? 1 : 1 - (1 - RIV.hopelessFloor) * over);
  },
  groupPressure(own, rv, group) {
    let s = 0, w = 0;
    Object.entries(RIV.groups[group]).forEach(([k, wt]) => { const g = this.gap(own[k], rv[k]); if (g != null) { s += g * wt; w += wt; } });
    return w ? s / w : 0;
  },
  // «can I afford to compete now?» 0…1 (0 in any crisis)
  health(n) {
    const e = n.eco, c = n.c, b = e.lastBudget;
    if (!b || !(c.gdp > 0) || !(b.revenue > 0)) return 0;
    const R = e.resources, floor = Economy.floor(e), debtR = (e.debt || 0) / c.gdp, short = R ? Math.max((R.food || {}).shortage || 0, (R.electricity || {}).shortage || 0) : 0;
    return ramp(n.t - floor, 0, b.revenue * 0.5) * (1 - ramp(debtR, WORLD.maxDebtRatio * 0.4, WORLD.maxDebtRatio * 0.8)) * ramp(b.balance, -0.02 * b.revenue, 0.02 * b.revenue)
      * ramp(c.economicGrowth ?? 0, -2, 1) * (1 - ramp(c.inflation ?? 0, 25, 50)) * ramp(e.satisfaction ?? 60, 30, 55)
      * (1 - ramp(e.war ? e.war.sat : 0, 5, 20)) * (1 - ramp(short, 0.03, 0.15));
  },
  // The periodic comparison with the rivals. Stores a small record in the country's own economy state (it is saved with it).
  update(n) {
    const e = n.eco;
    if (!this.enabled) { e.rival = null; return null; }
    const ids = this.of(n.c.id);
    if (!ids.length) { e.rival = { ids: [], pe: 0, pi: 0, pm: 0, h: 0, lead: null }; return e.rival; }
    const own = this.metrics(n); let pe = 0, pi = 0, pm = 0, lead = null, best = -1; const built = {}, stock = {};
    ids.forEach(id => {
      const rn = this.node(id); if (!rn || !rn.eco || !rn.c) return;
      const rv = this.metrics(rn), a = this.groupPressure(own, rv, 'econ'), b = this.groupPressure(own, rv, 'infra'), d = e.mil && rn.eco.mil ? this.groupPressure(own, rv, 'mil') : 0;
      pe = Math.max(pe, a); pi = Math.max(pi, b); pm = Math.max(pm, d);
      const tot = RIV.w.econ * a + RIV.w.infra * b + RIV.w.mil * d; if (tot > best) { best = tot; lead = id; }
      Object.entries(rn.eco.built || {}).forEach(([k, v]) => { built[k] = Math.max(built[k] || 0, v || 0); });
      if (rn.eco.mil) Object.entries(rn.eco.mil.stock || {}).forEach(([k, v]) => { stock[k] = Math.max(stock[k] || 0, v || 0); });
      built.__radar = Math.max(built.__radar || 0, rv.radar || 0); built.__def = Math.max(built.__def || 0, rv.def || 0);
    });
    e.rival = { ids, pe: +pe.toFixed(3), pi: +pi.toFixed(3), pm: +pm.toFixed(3), h: +this.health(n).toFixed(3), lead, built, stock };
    return e.rival;
  },
  /* ---- what the pressure changes (all multipliers ≥ 1; 1 = no rivalry effect) ---- */
  pinv(r) { return (RIV.w.econ * r.pe + RIV.w.infra * r.pi) / (RIV.w.econ + RIV.w.infra); },
  investBoost(n) { const r = this.enabled && n.eco.rival; return r && r.ids.length ? 1 + RIV.investBoost * this.pinv(r) * r.h : 1; },
  milGrow(n) { const r = this.enabled && n.eco.rival; return r && r.ids.length ? r.pm * r.h * Math.max(0.3, 1 - this.pinv(r)) : 0; },     // 0…1
  milBoost(n) { return 1 + RIV.milBoost * this.milGrow(n); },
  // extra desire for a building type: only where a rival really has more of it, and only for an economically / infrastructure-minded country
  buildBias(n, key) {
    const r = this.enabled && n.eco.rival; if (!r || !r.ids.length || !r.h) return 0;
    const rv = r.built[key] || 0, own = n.eco.built[key] || 0; if (rv <= own) return 0;
    return this.pinv(r) * r.h * 0.6 * Math.min(1, (rv - own) / rv);
  },
  // raised stock target of one missile type: closes at most 60 % of the gap and adds at most half of the usual target
  stockTarget(n, key, base) {
    const g = this.milGrow(n), r = n.eco.rival; if (!g || !base) return base;
    const rv = (r.stock || {})[key] || 0; if (rv <= base) return base;
    return Math.round(base + Math.min(0.6 * (rv - base), RIV.milStockGrow * base) * g);
  },
  extra(n, base, rivalVal) { const g = this.milGrow(n); return g && (rivalVal || 0) > base ? Math.round(base * RIV.milStockGrow * g) : 0; }
};
if (typeof module !== 'undefined') module.exports = { RIV, Rivals };
