'use strict';
/* =========================================================
 * The rest of the world: every country except the player's runs the SAME engine (Economy.step + Sim.advance)
 * on its own state { c, eco, t, gt }, so population, GDP, treasury, budget, resources and buildings all evolve.
 * Countries differ because each starts from its own data and has its own long-run growth (gt).
 * Also: the ranking of all 195 countries (computed from live state, never stored).
 * ======================================================= */
const WORLD = {
  growthMin: -6, growthMax: 10, targetMin: -2, targetMax: 7,   // limits of an NPC's starting growth and of its long-run growth (%/yr)
  growthBlend: 0.6, fallbackGrowth: 2.0,   // long-run growth = 60 % own growth + 40 % world average; fallback when a country has no growth data
  npcMaxProjects: 3,                        // simultaneous projects of an NPC
  investBase: 0.04, investPerGrowth: 0.01, investMax: 0.12,   // share of government revenue put into construction: 4 % + 1 % per point of growth (max 12 %)
  maxDebtRatio: 1.2,                        // an NPC with more debt than this (share of GDP) stops building
  inflationCap: 150,                        // keeps long-run NPC inflation inside a believable range
  // v0.7 debt repayment: only out of a real surplus, and never below the treasury floor (Economy.floor)
  repaySurplus: 0.5, repayReserve: 0.15,    // share of this step's surplus / yearly share of the cash above the floor that goes to debt
  // v0.7 petrochemicals: a small share of the investable budget is saved for it; needs spare oil, long oil reserves, growth and moderate debt
  driveGain: 1.0, driveMax: 1.35,           // v0.11.3: construction drive = 1 + gain × need × capacity (max ×1.35)
  petFundShare: 0.25, petMaxDebt: 0.8, petMinGrowth: 1.0, petMinOilYears: 15, petSpareOil: 1.5, petMaxPlants: 6
};

const World = {
  monthsBetween: (a, b) => (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + b.getUTCMonth() - a.getUTCMonth(),

  fresh(base) {
    const c = { ...base }, eco = Economy.init(c);
    const g = clampE(base.economicGrowth ?? WORLD.fallbackGrowth, WORLD.growthMin, WORLD.growthMax);   // extreme data (wars, crises) is kept within a playable range
    if (c.gdp != null) c.economicGrowth = g;
    return { c, eco, t: Sim.initialTreasury(c),
      gt: clampE(WORLD.growthBlend * g + (1 - WORLD.growthBlend) * RULES.longRunGrowth, WORLD.targetMin, WORLD.targetMax) };
  },
  init(excludeId) {
    const w = {};
    COUNTRIES.forEach(b => { if (b.id !== excludeId) w[b.id] = this.fresh(b); });
    return w;
  },

  // One step of `months` for one country
  step(n, months) {
    const st = Economy.step(n.c, n.eco, n.t, months);                       // budget, taxes (baseline), resources, projects
    if (typeof Live !== 'undefined' && typeof gameState !== 'undefined' && gameState && gameState.live && st.events && st.events.length) Live.npcEvents(gameState, n, st.events);   // v0.10.5: real NPC events (construction, shortages) → world news
    const a = Sim.advance(n.c, st.treasury, months, { ...st.policy, growthTarget: n.gt }).after;
    if (a.inflation != null) a.inflation = Math.min(a.inflation, WORLD.inflationCap);
    n.c = a; n.t = st.treasury;
    if (n.eco.enabled && typeof Gov !== 'undefined') Gov.step(n, months);              // v0.11: health / welfare effects, support, pressure, protests and the government's own decisions
    if (n.eco.enabled) { Rivals.update(n); if (typeof Fiscal !== 'undefined' && n.eco.fis) { Fiscal.npcStep(n, months); n.t = this.build(n); n.t = this.petchem(n, months); n.t = Fiscal.surplus(n); } else { n.t = this.build(n); n.t = this.petchem(n, months); n.t = this.payDebt(n, months); } n.t = Military.npcStep(n, months); CentralBank.step(n, months); }
    n.eco.history = [];                                                     // not needed for NPCs (keeps saves small)
  },
  stepAll(world, months) { for (const id in world) this.step(world[id], months); },
  catchUp(world, months) { for (let m = 0; m < months; m += ECON.stepMonths) this.stepAll(world, ECON.stepMonths); },

  // Systematic construction: a share of revenue (more when the economy grows) goes into a fund; the building that the country needs
  // most is started once the fund and the treasury can pay its (escalating) price. Nothing here is random.
  build(n) {
    const e = n.eco, b = e.lastBudget;
    if (!b) return n.t;
    const growth = clampE(n.c.economicGrowth ?? 0, 0, 8), base = Math.min(WORLD.investMax, WORLD.investBase + WORLD.investPerGrowth * growth);
    const drive = this.buildDrive(n);      // v0.11.3: need + financial capacity → ≈ ×1.2–1.3 tendency to build (never free money: it only raises the share of the NPC's OWN revenue)
    const ratio = Math.min(WORLD.investMax * (1 + RIV.investBoost) * WORLD.driveMax, base * Rivals.investBoost(n) * drive);      // v0.9.2: a rival that is ahead (and a healthy budget) raises the share of the NPC's OWN revenue that goes to construction — never above +35 %
    const sound = n.t > 0 && e.debt / n.c.gdp < WORLD.maxDebtRatio && (typeof Fiscal === 'undefined' || Fiscal.sound(n));
    // A small part (petFundShare) of the investable budget of an eligible country is kept for petrochemicals; the rest goes to the general fund
    const toPet = sound && this.petchemEligible(n) ? WORLD.petFundShare * ratio * b.revenue : 0;
    e.npcPetFund = (e.npcPetFund || 0) + toPet;
    e.npcFund = (e.npcFund || 0) + (sound ? ratio * b.revenue - toPet : 0);
    if (e.projects.length >= WORLD.npcMaxProjects) return n.t;
    const type = this.pick(n), cost = Economy.projectCost(n.c, type, e);
    if (e.npcFund < cost || !(typeof Fiscal === 'undefined' || !e.fis ? n.t >= cost : Fiscal.fund(n, cost))) return n.t;
    const r = Economy.startProject(n.c, e, n.t, type.key);
    if (!r.ok) return n.t;
    e.npcFund -= cost;
    return r.treasury;
  },
  // v0.11.3: how strongly a country WANTS to build now (0…1 need) × whether it can afford it (0…1). A weak or indebted country gets ≈ ×1.0, i.e. nothing extra.
  buildDrive(n) {
    const e = n.eco, c = n.c, b = e.lastBudget, R = e.resources; if (!b || !R || !(c.gdp > 0)) return 1;
    const cl = (v, a = 0, z = 1) => Math.max(a, Math.min(z, v));
    const shortage = Math.max(R.electricity.shortage || 0, R.food.shortage || 0, R.iron.shortage || 0), infra = cl(shortage * 4);              // lack of infrastructure / basic supply
    const growth = cl((c.economicGrowth ?? 0) / 6), pop = cl((c.popGrowth ?? 0) / 2.5);                                                          // growing economy and population
    const keys = ['electricity', 'food', 'iron', 'oil'], use = keys.reduce((a, k) => a + (R[k] && R[k].capacity > 0 ? Math.min(1, R[k].production / R[k].capacity) : 0), 0) / keys.length;  // industry running near its limits needs capacity
    const sec = cl(((e.war && e.war.damage) > 0 ? 0.6 : 0) + (e.mil ? 0.2 * cl(Military.slotsUsed(e) / 60) : 0));                                // security / military needs and war damage
    const need = 0.3 * infra + 0.2 * growth + 0.15 * pop + 0.2 * use + 0.15 * sec;
    const debtR = e.debt / c.gdp, sound = Math.sqrt(cl(1 - debtR / WORLD.maxDebtRatio)), cash = cl(n.t / Math.max(1e-9, b.revenue * 0.5)), bal = b.balance < 0 ? cl(1 + b.balance / Math.max(1e-9, b.revenue) * 4) : 1;
    return 1 + WORLD.driveGain * need * sound * (0.6 + 0.4 * cash) * (0.6 + 0.4 * bal);   // a country in deficit / without cash / deep in debt gets little or nothing extra
  },
  // Systematic petrochemical investment (no randomness): only a sound, growing country with oil to spare, from its own small fund
  // Can this country support another plant? Needs: sound finances, growth, spare oil beyond today's demand (incl. its plants), long oil reserves
  petchemEligible(n) {
    const e = n.eco, c = n.c, R = e.resources;
    if (!R || !R.petchem || !R.oil || c.gdp == null) return false;
    if (!(n.t > 0 && e.debt / c.gdp < WORLD.petMaxDebt && (c.economicGrowth ?? 0) >= WORLD.petMinGrowth && (c.inflation ?? 0) < 40)) return false;
    if ((e.started.petchem || 0) >= WORLD.petMaxPlants) return false;
    const oil = R.oil, years = Economy.reserveYears(oil), spare = oil.production - oil.consumption;
    return spare >= ECON.petchem.oilPerPlant * WORLD.petSpareOil && (years == null || years >= WORLD.petMinOilYears) && oil.shortage <= 0.02;
  },
  petchem(n) {
    const e = n.eco, c = n.c;
    if (!e.lastBudget || !this.petchemEligible(n)) return n.t;
    if (e.projects.length >= WORLD.npcMaxProjects || e.projects.some(p => p.type === 'petchem')) return n.t;
    const type = Economy.typeOf('petchem'), cost = Economy.projectCost(c, type, e);
    if ((e.npcPetFund || 0) < cost || n.t - cost < Economy.floor(e)) return n.t;
    const r = Economy.startProject(c, e, n.t, 'petchem');
    if (!r.ok) return n.t;
    e.npcPetFund -= cost;
    return r.treasury;
  },
  // Debt repayment: a share of the real surplus (and of cash above the floor when the budget is in surplus). Deficit or crisis → nothing.
  payDebt(n) {
    const e = n.eco, c = n.c, b = e.lastBudget;
    if (!b || !(e.debt > 0) || !b.months) return n.t;
    const floor = Economy.floor(e), free = n.t - floor;
    if (free <= 0 || b.balance <= 0) return n.t;
    const y = b.months / 12;
    let health = 1;
    if ((c.economicGrowth ?? 0) < -2) health *= 0.4;
    if ((c.inflation ?? 0) > 30) health *= 0.5;
    if ((e.satisfaction ?? 60) < 30) health *= 0.5;
    if (e.debt / c.gdp > 1) health = Math.min(1.5, health * 1.3);   // heavy debt: repay more eagerly
    const want = health * (WORLD.repaySurplus * b.balance + WORLD.repayReserve * y * Math.max(0, free - b.balance));
    const r = Economy.payDebtAmount(e, n.t, Math.min(want, free));
    if (r.paid > 0) {
      e.fin.debtPaid += r.paid; b.debtPaid = r.paid; b.treasuryAfter = r.treasury; b.debt = e.debt;   // same-period recalculation: interest base, budget and treasury now match
    }
    return r.treasury;
  },
  pick(n) {
    const R = n.eco.resources, started = n.eco.started, need = {
      power: 0.6 + 8 * R.electricity.shortage, food: 0.6 + 8 * R.food.shortage,
      ironmine: 0.3 + (R.iron.production >= R.iron.consumption ? 0.3 : 0),
      oilref: 0.2 + (R.oil.export > 0.05 ? 0.6 : 0), gasref: 0.2 + (R.gas.export > 0.05 ? 0.6 : 0),
      factory: 0.5, infra: 0.7 };
    let best = null, bestV = -1;
    PROJECT_TYPES.forEach(t => {          // petrochemicals have their own rule (petchem); every building of a type makes the next one less attractive (variety), hash only breaks exact ties
      if (t.key === 'petchem' || t.key === 'silo' || t.war) return;
      const v = ((need[t.key] ?? 0.3) + Rivals.buildBias(n, t.key)) / (1 + 0.5 * (started[t.key] || 0)) + hash01(n.c.id + t.key) * 1e-6;     // v0.9.2: + wish for the buildings in which a rival is ahead
      if (v > bestV) { bestV = v; best = t; }
    });
    return best;
  },

  // Compact form for localStorage
  pack(world) {
    const o = {};
    for (const id in world) {
      const n = world[id], c = n.c;
      o[id] = { d: [c.population, c.gdp, c.gdpPerCapita, c.economicGrowth, c.inflation, c.unemployment], e: n.eco, t: n.t, gt: n.gt };
    }
    return o;
  },
  // Countries missing from the save (older saves) are created and fast-forwarded by elapsedMonths
  unpack(saved, excludeId, elapsedMonths) {
    const w = {};
    COUNTRIES.forEach(b => {
      if (b.id === excludeId) return;
      const s = saved && saved[b.id];
      if (!s || !s.d || (s.d[1] == null && b.gdp != null)) {      // v0.14: a country that had no economic data in the old save (kp, va …) is created from the fallback data layer and fast-forwarded
        const n = this.fresh(b);
        for (let m = 0; m < elapsedMonths; m += ECON.stepMonths) this.step(n, ECON.stepMonths);
        w[b.id] = n; return;
      }
      const [population, gdp, gdpPerCapita, economicGrowth, inflation, unemployment] = s.d;
      const c = { ...b, population, gdp, gdpPerCapita, economicGrowth, inflation, unemployment };
      if (s.e) Economy.ensure(s.e, c);   // migrates saves from before v0.7 (petrochemicals, portfolio, ledger)
      w[b.id] = { c, eco: s.e, t: s.t, gt: s.gt };
    });
    return w;
  }
};

/* ---------- Ranking ---------- */
const buildingsOf = eco => eco ? PROJECT_TYPES.filter(t => !t.war).reduce((a, t) => a + ((eco.built && eco.built[t.key]) || 0), 0) : 0;
// One place that defines the ranking criteria (get = value of a row, fmt = how the UI prints it)
const RANK_METRICS = [
  { key: 'gdp', fa: 'GDP', get: r => r.gdp },
  { key: 'gdppc', fa: 'GDP سرانه', get: r => r.gdppc },
  { key: 'pop', fa: 'جمعیت', get: r => r.pop },
  { key: 'treasury', fa: 'خزانه دولت', get: r => r.treasury },
  { key: 'buildings', fa: 'ساختمان‌ها', get: r => r.buildings },
  { key: 'debt', fa: 'Debt', get: r => r.debt, noCombine: true },     // sortable, but not part of the combined score (more debt is not "better")
  { key: 'fx', fa: 'ارزش پول ملی (از ۳۰۰)', get: r => r.fx, noCombine: true },
  { key: 'influence', fa: 'نفوذ دیپلماتیک', get: r => r.influence, noCombine: true }     // v0.10: not part of the combined score, so every existing ranking stays as it was   // v0.8 currency index (not in the combined score: it would count the economy twice)
];
const COMBINED_METRICS = RANK_METRICS.filter(m => !m.noCombine);

const Ranking = {
  // Rows of all 195 countries, read from the live state (player: gameState; others: gameState.world)
  rows() {
    const out = [], pid = gameState.selectedCountry;
    const infl = typeof Dip !== 'undefined' && gameState.dip ? Dip.influenceMap() : null;
    const add = (b, c, t, eco, me) => out.push({ influence: infl ? infl[b.id] : null, id: b.id, nameFa: b.nameFa, flag: b.flag, flagEmoji: b.flagEmoji, me,
      gdp: c.gdp, gdppc: c.gdpPerCapita, pop: c.population, treasury: t, buildings: buildingsOf(eco), debt: eco && eco.enabled ? eco.debt : null, fx: eco && eco.cb ? eco.cb.score : (typeof CB !== 'undefined' ? CB.start : 150) });
    COUNTRIES.forEach(b => {
      if (b.id === pid) add(b, currentCountry(), gameState.treasury, gameState.eco, true);
      else { const n = gameState.world && gameState.world[b.id]; if (n) add(b, n.c, n.t, n.eco, false); }
    });
    return out;
  },
  // Unknown values go last; ties are broken by GDP, then by name, so the order is stable
  compare: (a, b, get) => {
    const x = get(a), y = get(b);
    if ((x == null) !== (y == null)) return x == null ? 1 : -1;
    return (y - x) || ((b.gdp ?? -1) - (a.gdp ?? -1)) || a.nameFa.localeCompare(b.nameFa, 'fa');
  },
  // Sorted rows with rank 1..N. sort = metric key or 'combined' (weights in %; each metric counts by percentile, so outliers do not dominate)
  // Rank 1 = the LARGEST value of the criterion. dir 'asc' only shows the same rows from the smallest value up (rank numbers stay true).
  sorted(sort, weights, rows = this.rows(), dir = 'desc') {
    if (sort !== 'combined') {
      const m = RANK_METRICS.find(x => x.key === sort) || RANK_METRICS[0];
      const list = rows.slice().sort((a, b) => this.compare(a, b, m.get)).map((r, i) => ({ ...r, rank: i + 1 }));
      if (dir !== 'asc') return list;
      const known = list.filter(r => m.get(r) != null).reverse();      // unknown values stay last in both directions
      return known.concat(list.filter(r => m.get(r) == null));
    }
    weights = weights || {};
    const total = COMBINED_METRICS.reduce((a, m) => a + (weights[m.key] || 0), 0) || COMBINED_METRICS.length;
    const score = new Map(rows.map(r => [r.id, 0]));
    COMBINED_METRICS.forEach(m => {
      const w = (total === COMBINED_METRICS.length && !COMBINED_METRICS.some(x => weights[x.key]) ? 1 : (weights[m.key] || 0)) / total;
      rows.slice().sort((a, b) => this.compare(a, b, m.get)).forEach((r, i) => {
        if (m.get(r) != null) score.set(r.id, score.get(r.id) + w * 100 * (rows.length - 1 - i) / (rows.length - 1));
      });
    });
    return rows.map(r => ({ ...r, score: score.get(r.id) })).sort((a, b) => (b.score - a.score) || this.compare(a, b, x => x.gdp))
      .map((r, i) => ({ ...r, rank: i + 1 }));
  },
  // Rank of every country for every criterion (used to show movement after a time step)
  snapshot() {
    const rows = this.rows(), snap = {};
    RANK_METRICS.forEach(m => { snap[m.key] = {}; this.sorted(m.key, null, rows).forEach(r => { snap[m.key][r.id] = r.rank; }); });
    return snap;
  }
};
if (typeof module !== 'undefined') module.exports = { World, Ranking, RANK_METRICS, COMBINED_METRICS, WORLD };
