'use strict';
/* =========================================================
 * Economy system (v0.5): budget, taxes, industry, construction.
 * Pure logic, no DOM. Every number below is a tunable game parameter, not real-world data.
 * Chain: taxes → revenue → treasury → construction → capacity → production/exports → revenue & GDP.
 * ======================================================= */
const ECON = {
  timeOptions: [2, 6, 12],                     // choices offered to the player (months)
  stepMonths: 2,                               // the engine always advances in steps of this many months (2, 6 and 12 month options are 1, 3 and 6 steps)
  budgetMonths: 12,                            // the budget screen shows the live forecast for this many months (12 = «سالانه»)
  reportMonths: 6,                             // basis of displayed rates (units / 6 months) and of the budget forecast
  baseTax: { citizen: 15, corporate: 20, import: 5 },   // % rates at game start (effects are measured against these)
  taxMax: { citizen: 50, corporate: 50, import: 40 },
  base: {
    citizenBase: 0.50, corporateBase: 0.25, importBase: 0.20,  // tax bases as share of GDP
    otherRevenue: 0.01,                        // other state income, share of GDP per year
    exportGovShare: 0.15,                      // share of export revenue that reaches the treasury
    spendRatio: 0.15,                          // regular government spending, share of GDP per year
    debtRatio: 0.40, debtInterest: 0.04        // starting debt (share of GDP) and yearly interest
  },
  // Effect of 1 percentage point above (+) or below (−) the starting rate, per year
  taxEffect: {
    citizen:   { growth: -0.06, satisfaction: -0.6, pop: -0.02 },
    corporate: { growth: -0.08, investment: -0.6, satisfaction: -0.1 },
    import:    { growth: -0.03, inflation: 0.05, investment: -0.1, satisfaction: -0.15, protect: 0.003 }
  },
  convexity: 25,                               // effects grow faster far from the base rate
  cap: { growth: 3, inflation: 15 },
  baseUnits: 20, baseUtil: 0.85, exportShare: 0.85, reserveCapPeriods: 3,
  shortage: { electricityGrowth: 4, foodInflation: 8, electricitySat: 20, foodSat: 25 },
  industryGrowth: 0.6, exportGrowth: 3,
  costGrowth: 1.25,                            // each completed building of a type makes the next one of that type 1.25× dearer
  spendShares: { infrastructure: 0.12, services: 0.28, welfare: 0.30, military: 0.12, other: 0.18 },   // split of regular spending (sums to 1)
  levelCap: 8,                                 // max effective levels of one building type (growth, jobs, productivity, value)
  rampSpeed: 0.3,                              // building effects phase in gradually: 30 % of the gap per 6 months
  satBonusCap: 1.0,                            // total one-off satisfaction bonus from buildings
  baseGrowthRef: 2.5,
  maxProjects: 15, minProjectCost: 0.005,      // construction slots; USD bn
  // v0.7 petrochemical plant (building 'petchem'): turns oil into petrochemicals. All numbers are game parameters.
  petchem: {
    capPerPlant: 4,         // + units of petrochemical capacity per completed plant (units / 6 months)
    oilPerPlant: 1.2,       // oil consumed per plant at full operation (units / 6 months); fed from the country's own oil balance
    stateShare: 0.12        // extra share of the plants' output value that reaches the treasury (state-owned plants), on top of the 15 % export share
  },
  // v0.7.2: every silo raises the warehouse capacity of ALL resources by this share of each resource's base demand (d0); capacities add up
  silo: { capPeriods: 0.75 },
  floorYears: 0.25          // NPC governments keep at least this much of a year's spending (3 months) in the treasury before repaying debt or investing
};

const RESOURCES = [   // electricity first: other sectors depend on it
  { key: 'electricity', fa: 'برق', icon: '⚡', share: 0.03, extractive: false, range: [1.0, 1.15] },
  { key: 'oil', fa: 'نفت', icon: '🛢', share: 0.03, extractive: true, range: [0.05, 0.9] },
  { key: 'gas', fa: 'گاز', icon: '🔥', share: 0.015, extractive: true, range: [0.05, 0.9] },
  { key: 'iron', fa: 'آهن', icon: '⛏', share: 0.005, extractive: true, range: [0.05, 1.2] },
  { key: 'food', fa: 'غذا', icon: '🌾', share: 0.05, extractive: false, range: [0.9, 1.5] },
  // v0.7: petrochemicals. Must stay AFTER oil (plants are fed from the oil balance computed earlier in the same step).
  { key: 'petchem', fa: 'مواد پتروشیمی', icon: '⚗️', share: 0.03, extractive: false, range: [0.9, 1.3] }
];
// Game-balance hints (production ÷ domestic demand) for well-known producers; others are derived from a country-code hash.
const SPECIALTY = {
  oil: { sa: 4, ru: 3, iq: 4, kw: 5, ae: 4, qa: 3, ir: 2.5, ng: 2.5, ve: 3, ly: 4, ao: 5, kz: 3, no: 3.5, ca: 2.2, us: 1.6, br: 1.6 },
  gas: { ru: 3.5, qa: 6, ir: 2, us: 1.8, no: 4, dz: 4, tm: 5, au: 3, ng: 1.5, eg: 1.3 },
  iron: { au: 6, br: 4, in: 2, cn: 1.3, ru: 2, ua: 2, za: 2.5, ca: 2, se: 2.5, ir: 1.8 },
  food: { us: 2, br: 3, ar: 3.5, ua: 3.5, au: 3, fr: 1.8, nz: 4, th: 2.5, vn: 2.5, in: 1.4, ca: 2.2, ru: 1.8, nl: 2.2 },
  petchem: { sa: 3, ae: 2.5, qa: 2.5, kw: 2, ir: 2, sg: 2.5, us: 1.8, nl: 2, be: 1.8, kr: 2, cn: 1.6, ru: 1.6, my: 1.6, ca: 1.5, th: 1.5, de: 1.4, jp: 1.3, in: 1.3 }
};
// fx values are per completed building and are the single place to tune building effects.
// cap: resource capacity (units) · value: export price bonus (%) · growth: GDP growth (pp/yr) · jobs: unemployment (pp/yr)
// productivity: production efficiency (%) · satOnce: one-off satisfaction points
const PROJECT_TYPES = [
  { key: 'factory', fa: 'کارخانه دولتی', icon: '🏭', costShare: 0.0025, months: 6, fx: { growth: 0.04, jobs: 0.08, note: 'افزایش فعالیت صنعتی و اشتغال' } },
  { key: 'power', fa: 'نیروگاه', icon: '⚡', costShare: 0.0030, months: 10, fx: { cap: { res: 'electricity', units: 4 }, growth: 0.10, note: 'کاهش ریسک کمبود برق' } },
  { key: 'ironmine', fa: 'معدن آهن', icon: '⛏️', costShare: 0.0020, months: 6, fx: { cap: { res: 'iron', units: 4 }, note: 'تقویت صنایع وابسته و امکان صادرات آهن' } },
  { key: 'oilref', fa: 'پالایشگاه نفت', icon: '🛢️', costShare: 0.0035, months: 10, fx: { cap: { res: 'oil', units: 3 }, value: { res: 'oil', pct: 8 } } },
  { key: 'gasref', fa: 'پالایشگاه گاز', icon: '⛽', costShare: 0.0030, months: 10, fx: { cap: { res: 'gas', units: 3 }, value: { res: 'gas', pct: 8 } } },
  { key: 'food', fa: 'توسعه صنایع غذایی', icon: '🍞', costShare: 0.0020, months: 6, fx: { cap: { res: 'food', units: 4 }, note: 'کاهش فشار کمبود غذا و امنیت غذایی بهتر' } },
  { key: 'infra', fa: 'زیرساخت', icon: '🛣️', costShare: 0.0040, months: 6, fx: { growth: 0.05, productivity: 0.3, satOnce: 0.1 } },
  // v0.7: dearer than the ordinary buildings (0.0045 vs 0.002–0.004 of GDP) and slower to build; same 1.25× price rule per started plant
  // v0.7.2: storage building. Priced from the same rule as the others (above the average 0.0020–0.0040 range, 8 months); it adds capacity only, never stock.
  { key: 'silo', fa: 'سیلو (انبار)', icon: '🏗️', costShare: 0.0035, months: 8, fx: { storage: ECON.silo.capPeriods, note: 'با ساخت سیلو، ظرفیت ذخیره‌سازی تمام منابع کشور افزایش پیدا می‌کند.' } },
  { key: 'petchem', fa: 'پتروشیمی', icon: '⚗️', costShare: 0.0045, months: 12, fx: { cap: { res: 'petchem', units: ECON.petchem.capPerPlant }, growth: 0.06, oilUse: ECON.petchem.oilPerPlant, note: 'نفت مصرف می‌کند و مواد پتروشیمی تولید می‌کند؛ بدون نفت کافی کار نمی‌کند' } }
];
const LEGACY_PROJECT = { mine: 'ironmine' };
const OLD_MONTHS = { factory: 12, power: 18, ironmine: 12, oilref: 18, gasref: 18, food: 12, infra: 12 };   // build times before v0.6.4 (for migrating saves)   // keys used by saves from v0.5.1


const clampE = (v, a, b) => Math.min(b, Math.max(a, v));
const taxEff = (dev, k) => k * dev * (1 + Math.pow(Math.abs(dev) / ECON.convexity, 2));
function hash01(str) {   // deterministic 0..1 (not random)
  let h = 2166136261;
  for (const ch of str) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  return (h >>> 0) / 4294967295;
}

// Each factor returns 0–100 (higher = better life). topic links it to the kind of news that is written about it.
const WELFARE_FACTORS = [
  { key: 'essentials', fa: 'کالاهای ضروری', topic: 'food', weight: 0.10, score: (c, e) => 100 * clampE(1 - 4 * ((e.resources.food.shortage + e.resources.electricity.shortage) / 2), 0, 1) },
  { key: 'inflation', fa: 'تورم', topic: 'prices', weight: 0.14, score: c => 100 * clampE(1 - (c.inflation ?? 10) / 25, 0, 1) },
  { key: 'unemployment', fa: 'بیکاری', topic: 'jobs', weight: 0.10, score: c => 100 * clampE(1 - ((c.unemployment ?? 5.5) - 3) / 22, 0, 1) },
  { key: 'growth', fa: 'رشد اقتصادی', topic: 'production', weight: 0.10, score: c => c.economicGrowth == null ? 50 : 100 * clampE((c.economicGrowth + 3) / 9, 0, 1) },
  { key: 'income', fa: 'درآمد سرانه', topic: 'power', weight: 0.18, score: c => c.gdpPerCapita == null ? 50 : 100 * clampE(Math.log10(Math.max(c.gdpPerCapita, 100) / 500) / Math.log10(120), 0, 1) },
  { key: 'taxes', fa: 'بار مالیاتی', topic: 'power', weight: 0.06, score: (c, e) => 100 * clampE(1 - (e.taxes.citizen + 0.5 * e.taxes.import - 10) / 50, 0, 1) },
  { key: 'infrastructure', fa: 'زیرساخت', topic: 'services', weight: 0.06, score: (c, e) => Math.min(98, 50 + 6 * Math.min((e.ramp && e.ramp.infra) || 0, ECON.levelCap)) },
  { key: 'production', fa: 'تولید و اشتغال', topic: 'production', weight: 0.06, score: (c, e) => 0.5 * 100 * Math.min(1, (e.resources.food.production / e.resources.food.consumption + e.resources.electricity.production / e.resources.electricity.consumption) / 2) + 0.5 * clampE((e.investment - 40) / 1.2, 0, 100) },
  { key: 'budget', fa: 'وضعیت بودجه', topic: 'services', weight: 0.06, score: (c, e, t) => 100 * clampE(1 - (e.debt / c.gdp - 0.2) / 1.2, 0, 1) * ((t || 0) > 0 ? 1 : 0.5) },
  { key: 'pressure', fa: 'فشار اقتصادی', topic: 'prices', weight: 0.14, score: c => 100 * clampE(1 - ((c.inflation ?? 10) + (c.unemployment ?? 5.5) - 5) / 45, 0, 1) }
];

const Economy = {
  // One resource of a country in its starting state (used by init and by the v0.7 migration of older saves)
  makeResource(r, c) {
    const d0 = ECON.baseUnits;
    const ratio = (SPECIALTY[r.key] || {})[c.id] ?? (r.range[0] + (r.range[1] - r.range[0]) * hash01(c.id + r.key));
    const prod = d0 * ratio, unitValue = r.share * c.gdp / 2 / d0;
    const life = (25 + 35 * hash01(c.id + r.key + 'L')) * (ratio > 1.5 ? 1.5 : 1);
    const exp = Math.max(0, prod - d0) * ECON.exportShare;
    return { exportVal: exp * unitValue, s: { d0, capacity: prod / ECON.baseUtil, production: prod, prod0: prod, consumption: d0, export: exp,
      price: unitValue, exportRevenue: exp * unitValue, reserve: d0, reserveCap: d0 * ECON.reserveCapPeriods, unitValue,
      future: r.extractive ? prod * 2 * life : null, imported: Math.max(0, d0 - prod), shortage: 0, bought: 0, petroUse: 0, plantProd: 0 } };
  },

  // Fills fields that saves from older versions do not have. c = the country's current data (needed to add a missing resource).
  ensure(eco, c) { eco.built = eco.built || {}; eco.ramp = eco.ramp || {}; eco.market = eco.market || {}; eco.satBonus = eco.satBonus || 0; eco.pendingSpend = eco.pendingSpend || 0; eco.newsCounter = eco.newsCounter || 0;
    // v0.7: stock portfolio, financial ledger, petrochemicals (saves before v0.7 get neutral defaults)
    eco.stocks = eco.stocks || {};
    eco.fin = eco.fin || {};
    ['div', 'realized', 'stockBuy', 'stockSell', 'cBuy', 'cSell', 'gdpTrade', 'debtPaid'].forEach(k => { if (typeof eco.fin[k] !== 'number' || !isFinite(eco.fin[k])) eco.fin[k] = 0; });
    ['crBuy', 'crSell', 'crFee', 'crRealized'].forEach(k => { if (typeof eco.fin[k] !== 'number' || !isFinite(eco.fin[k])) eco.fin[k] = 0; });   // v0.8 crypto ledger
    eco.crypto = eco.crypto || {}; eco.crDir = eco.crDir || {};
    if (typeof CentralBank !== 'undefined') CentralBank.ensure(eco, c);     // v0.8 central bank (currency score, reserves, money printing)
    eco.fin.divBy = eco.fin.divBy || {};
    eco.npcPetFund = eco.npcPetFund || 0;
    if (eco.enabled && eco.resources) {
      if (!eco.resources.petchem && c && c.gdp != null) {
        const m = this.makeResource(RESOURCES.find(r => r.key === 'petchem'), c);
        eco.resources.petchem = m.s;
        eco.baseExportShare = (eco.baseExportShare || 0) + m.exportVal / (c.gdp * 0.5);   // the new resource belongs to the baseline, so it does not distort the growth link
      }
      Object.values(eco.resources).forEach(s => { if (s.bought == null) s.bought = 0; if (s.petroUse == null) s.petroUse = 0; if (s.plantProd == null) s.plantProd = 0; });
    }
    if (!eco.started) {          // saves before v0.6.4: every completed or running project counts as started
      eco.started = {}; Object.entries(eco.built).forEach(([k, v]) => { eco.started[k] = v; });
      (eco.projects || []).forEach(p => { const t = this.typeOf(p.type); if (t) eco.started[t.key] = (eco.started[t.key] || 0) + 1; });
    }
    if (!eco.timeVer) {          // saves before v0.6.4: running projects keep their progress on the new, shorter build times
      (eco.projects || []).forEach(p => {
        const t = this.typeOf(p.type), frac = p.total > 0 ? p.left / p.total : 1;
        p.type = t.key; p.total = t.months;
        p.left = Math.max(ECON.stepMonths, Math.round(frac * t.months / ECON.stepMonths) * ECON.stepMonths);
      });
      eco.timeVer = 2;
    }
    if (typeof Military !== 'undefined') Military.ensure(eco, c);     // v0.9 military state (radar, silos, missiles, air defence); old saves get logical defaults
    if (typeof Gov !== 'undefined') Gov.ensure(c, eco);               // v0.11 government, health, welfare, support, protests (old saves: from the dataset / the current state)
    if (typeof Fiscal !== 'undefined') Fiscal.ensure(eco, c);         // v0.13 fiscal layer (old saves: neutral start that reproduces their revenue and spending)
    return eco; },
  typeOf: key => PROJECT_TYPES.find(t => t.key === (LEGACY_PROJECT[key] || key)),
  // Export price per unit. eco.market[res] is the hook for a future world market (1 = neutral).
  exportPrice(r, s, eco) {
    const t = PROJECT_TYPES.find(x => x.fx.value && x.fx.value.res === r.key);
    const lv = t ? Math.min(eco.built[t.key] || 0, ECON.levelCap) : 0;
    return s.unitValue * (eco.market[r.key] ?? 1) * (1 + (t ? t.fx.value.pct / 100 * lv : 0));
  },
  // Years the extractable reserve lasts at the current output (null = renewable / no output)
  reserveYears(s) { return s.future == null || s.production < 0.05 ? null : s.future / (s.production * 2); },

  // Annual revenue of one tax at a given rate
  taxRevenue(kind, rate, gdp) {
    const b = ECON.base;
    if (kind === 'citizen') return gdp * b.citizenBase * rate / 100 * (1 - clampE((rate - 30) / 60, 0, 0.6));   // evasion grows at high rates (Laffer effect)
    if (kind === 'corporate') return gdp * b.corporateBase * rate / 100 * (1 - clampE((rate - 25) / 60, 0, 0.6));
    const volume = clampE(1 - 0.015 * (rate - ECON.baseTax.import), 0.3, 1.3);   // higher tariff → fewer imports
    return gdp * b.importBase * volume * rate / 100;
  },

  init(c) {
    const taxes = { ...ECON.baseTax };
    if (c.gdp == null || c.population == null) return this.ensure({ cb: typeof CentralBank !== 'undefined' ? CentralBank.blank() : undefined, enabled: false, taxes, debt: 0, satisfaction: 60, investment: 100, built: {}, ramp: {}, satBonus: 0, market: {}, pendingSpend: 0, newsCounter: 0, started: {}, timeVer: 2, projects: [], history: [], resources: {}, lastBudget: null, nextId: 1, stocks: {}, fin: { div: 0, realized: 0, stockBuy: 0, stockSell: 0, cBuy: 0, cSell: 0, gdpTrade: 0, debtPaid: 0, divBy: {} }, npcPetFund: 0 }, c);
    const resources = {};
    let exportVal = 0;
    RESOURCES.forEach(r => { const m = this.makeResource(r, c); resources[r.key] = m.s; exportVal += m.exportVal; });
    const eco = { enabled: true, taxes, debt: c.gdp * ECON.base.debtRatio, satisfaction: 60, investment: 100, built: {}, ramp: {}, satBonus: 0, market: {}, elecRatio: 1,
      pendingSpend: 0, newsCounter: 0, started: {}, timeVer: 2, gdp0: c.gdp, pop0: c.population, baseExportShare: exportVal / (c.gdp * 0.5),
      resources, projects: [], history: [], lastBudget: null, nextId: 1, stocks: {}, fin: { div: 0, realized: 0, stockBuy: 0, stockSell: 0, cBuy: 0, cSell: 0, gdpTrade: 0, debtPaid: 0, divBy: {} }, npcPetFund: 0 };
    if (typeof CentralBank !== 'undefined') eco.cb = CentralBank.blank();       // v0.8: every country starts with currency score 150, no reserves
    eco.satisfaction = this.satisfactionTarget(c, eco, 0, 0);          // start from the country's real situation
    eco.previousWelfare = this.welfare(c, eco, c.gdp * 0.1).score;
    this.ensure(eco, c);
    if (typeof Fiscal !== 'undefined') Fiscal.init(eco, c);          // v0.13: a NEW game gives every country its own fiscal structure
    return eco;
  },

  // Itemised budget of one period. Totals are the exact sum of their items.
  // exportRev = export revenue over the same period; months = length of the period
  // extra.stateRev = treasury share of state-owned petrochemical output; extra.dividends = stock dividends (only the forecast passes them: the real
  // payment is credited by the market step, which also adds it to the stored budget of that period)
  budgetOf(c, eco, exportRev, construction = 0, months = ECON.reportMonths, extra = {}) {
    const y = months / 12, T = eco.taxes, b = ECON.base, sh = ECON.spendShares, G = eco.gov, gf = 1 - (G && G.fx ? G.fx.income || 0 : 0);     // v0.11: long protests lower the collected revenue
    const F = typeof Fiscal !== 'undefined' ? Fiscal.view(c, eco) : null;       // v0.13 fiscal layer: tax capacity, state economic revenue, interest rate, spending levels (null = the old numbers)
    const per = k => this.taxRevenue(k, T[k], c.gdp) * y * gf * (F ? F.taxMul[k] : 1);
    const out = { citizen: per('citizen'), corporate: per('corporate'), import: per('import'),
      export: exportRev * b.exportGovShare + (extra.stateRev || 0), other: F ? F.other * y : c.gdp * b.otherRevenue * y, state: F ? F.state * y : 0, dividend: extra.dividends || 0 };
    out.months = months;
    out.tax = out.citizen + out.corporate + out.import;                      // «دریافت مالیات»
    out.revenue = out.tax + out.export + out.state + out.other + out.dividend;
    const base = c.gdp * b.spendRatio * y * (F ? F.spendMul : 1);
    out.interest = eco.debt * (F ? F.rate : b.debtInterest) * y;
    out.expenses = { infrastructure: base * sh.infrastructure, services: base * sh.services, welfare: base * sh.welfare,
      military: base * sh.military, other: base * sh.other, interest: out.interest, construction, procurement: extra.mil || 0, war: extra.war || 0 };
    // v0.11: health and welfare are real government spending (% of GDP of the CURRENT policy level). The health and welfare of the start are carved out of the regular
    // services / welfare budget, so the total of the start is unchanged; a policy change moves real money out of (or into) the Treasury. Nothing is taken from GDP.
    if (G && G.svcPct != null) { const Y = c.gdp * y / 100; out.expenses.health = Y * G.health; out.expenses.welfare = Y * G.welfare; out.expenses.services = Y * G.svcPct; out.expenses.other = Math.max(0, base * sh.other - Y * (G.otherCut || 0)); out.expenses.crisis = extra.crisis || 0; out.crisis = extra.crisis || 0; }
    if (F) { if (G && G.svcPct != null) out.expenses.services *= F.spendMul; out.expenses.welfare *= F.welfareMul; out.expenses.military *= F.milMul; }       // v0.13: welfare / military levels of the government
    out.construction = construction; out.mil = extra.mil || 0; out.war = extra.war || 0;
    out.spending = Object.values(out.expenses).reduce((a, v) => a + v, 0);
    out.balance = out.revenue - out.spending;
    return out;
  },
  // Live budget (per reportMonths) from the CURRENT state: taxes, debt, resources, pending construction. The UI reads this, so
  // every player action is visible immediately and in every round. Nothing is changed here.
  // Revenue, spending and balance are computed for `months` (default ECON.budgetMonths); one-off construction payments are not part of it.
  estimate(c, eco, months = ECON.budgetMonths, extra = {}) {
    const perReport = Object.values(eco.resources).reduce((s, r) => s + r.exportRevenue, 0);   // resource rates are per reportMonths
    const k = months / ECON.reportMonths;
    return this.budgetOf(c, eco, perReport * k, 0, months, { stateRev: this.stateRevenue(eco) * k, dividends: extra.dividends || 0 });
  },
  // Treasury share of the output of the state-owned petrochemical plants (per reportMonths)
  stateRevenue(eco) { const p = eco.resources && eco.resources.petchem; return p ? (p.plantProd || 0) * p.price * ECON.petchem.stateShare : 0; },

  // Direct (non-lagged) values that depend on the player's decisions. Called after every action and every step.
  investmentTarget(eco) {
    const T = eco.taxes, B = ECON.baseTax, E = ECON.taxEffect;
    return clampE(100 + taxEff(T.corporate - B.corporate, E.corporate.investment) + taxEff(T.import - B.import, E.import.investment)
      + Math.min((eco.ramp && eco.ramp.infra) || 0, ECON.levelCap) - (eco.gov && eco.gov.fx ? eco.gov.fx.invest || 0 : 0), 40, 160);     // v0.11: investors leave a country in unrest
  },
  refresh(c, eco) {
    if (!eco || !eco.enabled || c.gdp == null) return eco;
    this.ensure(eco, c);
    eco.investment = this.investmentTarget(eco);
    eco.satisfaction = this.satisfactionTarget(c, eco, eco.resources.food.shortage, eco.resources.electricity.shortage);
    return eco;
  },

  // One simulation step of `months` (normally ECON.stepMonths). Resource rates stay "per 6 months"; stocks change by rate × months/6.
  // Mutates eco; returns the adjustments for the macro model (Sim.advance) and the new treasury.
  step(c, eco, treasury, months = ECON.stepMonths) {
    const out = { policy: {}, treasury, events: [] };
    if (!eco.enabled || c.gdp == null || treasury == null) return out;
    this.ensure(eco, c);
    const y = months / 12, k = months / ECON.reportMonths, T = eco.taxes, B = ECON.baseTax, E = ECON.taxEffect;
    eco.investment = this.investmentTarget(eco);

    // 1. Industry: production, consumption, exports, reserves
    const invF = clampE(eco.investment / 100, 0.8, 1.15);
    const scaleGdp = Math.pow(c.gdp / eco.gdp0, 0.7), scalePop = c.population / eco.pop0;
    let exportRev = 0;                                     // per reportMonths
    RESOURCES.forEach(r => {
      const s = eco.resources[r.key];
      let util = ECON.baseUtil * invF * (r.key === 'electricity' ? 1 : clampE(0.6 + 0.4 * eco.elecRatio, 0.6, 1));
      if (r.key === 'iron' || r.key === 'food') util *= 1 + E.import.protect * (T.import - B.import);
      util *= 1 + Math.min(eco.ramp.infra || 0, ECON.levelCap) * (PROJECT_TYPES.find(x => x.key === 'infra').fx.productivity) / 100;
      const u = clampE(util, 0.3, 1);
      let prod = s.capacity * u, plantProd = 0;
      if (r.key === 'petchem') {
        // Plants are fed from the oil balance of the same step (oil is processed before this resource): unmet oil demand idles the same share of plants
        const plantCap = (eco.built.petchem || 0) * ECON.petchem.capPerPlant, fed = 1 - clampE(eco.resources.oil.shortage, 0, 1);
        plantProd = plantCap * u * fed;
        prod = (s.capacity - plantCap) * u + plantProd;
      }
      if (s.future != null) { prod = Math.min(prod, s.future / k); s.future = Math.max(0, s.future - prod * k); }
      // Oil also feeds the petrochemical plants (fixed physical demand, it does not scale with the economy)
      const petroUse = r.key === 'oil' ? (eco.built.petchem || 0) * ECON.petchem.oilPerPlant : 0;
      const need = s.d0 * (r.key === 'food' ? scalePop * Math.pow(scaleGdp, 0.2) : scaleGdp) + petroUse;
      const flow = (prod - need) * k;                      // units produced minus consumed during this step
      let exp = 0, short = 0;
      if (flow >= 0) {
        const store = clampE(flow * (1 - ECON.exportShare), 0, Math.max(0, s.reserveCap - s.reserve));
        s.reserve += store; exp = flow - store;
      } else {
        const drawn = Math.min(s.reserve, -flow);
        s.reserve -= drawn; short = -flow - drawn;
      }
      s.price = this.exportPrice(r, s, eco);
      Object.assign(s, { production: prod, consumption: need, export: exp / k, exportRevenue: exp / k * s.price,
        imported: short / k, shortage: short / (need * k), petroUse, plantProd });
      s.reserve = Math.round(s.reserve * 100) / 100;       // stocks are kept in hundredths of a unit
      s.bought = Math.min(Math.round((s.bought || 0) * 100) / 100, s.reserve);        // units bought on the world market can only still be there while they are in stock
      const F = eco.dipFx;   // v0.10 sanctions: read ONCE per step (computed by Dip.recomputeFx)
      if (F) { if (F.exportMul < 1) s.exportRevenue *= F.exportMul; if (F.shortage > 0 && s.imported > 0) s.shortage = Math.min(1, s.shortage + F.shortage); }
      exportRev += s.exportRevenue;
      if (r.key === 'electricity') eco.elecRatio = 1 - s.shortage;
      if ((r.key === 'electricity' || r.key === 'food') && s.shortage > 0.05) out.events.push(`کمبود ${r.fa} در ${c.nameFa}؛ فشار بر اقتصاد و رضایت مردم.`);
      if (s.future != null && s.future <= 0) out.events.push(`ذخایر ${r.fa} ${c.nameFa} تمام شد.`);
    });
    const R = eco.resources, elecShort = R.electricity.shortage, foodShort = R.food.shortage;

    // 2. Tax effects and links from industry (all measured against the starting state)
    const dc = T.citizen - B.citizen, dk = T.corporate - B.corporate, di = T.import - B.import;
    const ironDev = (R.iron.production - R.iron.prod0) / R.iron.d0;   // extra iron output relative to base demand
    const exportDev = exportRev / (c.gdp * ECON.reportMonths / 12) - eco.baseExportShare;
    let growth = taxEff(dc, E.citizen.growth) + taxEff(dk, E.corporate.growth) + taxEff(di, E.import.growth)
      - ECON.shortage.electricityGrowth * elecShort + ECON.industryGrowth * clampE(ironDev, -0.5, 0.5)
      + ECON.exportGrowth * clampE(exportDev, -0.05, 0.05);
    // Buildings: effects phase in gradually (ramp follows the number of completed buildings; speed is per 6 months)
    let jobs = 0, fxGrowth = 0;
    const rr = 1 - Math.pow(1 - ECON.rampSpeed, k);
    PROJECT_TYPES.forEach(t => {
      eco.ramp[t.key] = (eco.ramp[t.key] || 0) + ((eco.built[t.key] || 0) - (eco.ramp[t.key] || 0)) * rr;
      const lv = Math.min(eco.ramp[t.key], ECON.levelCap);
      fxGrowth += (t.fx.growth || 0) * lv * (t.key === 'power' ? 1 - elecShort : t.key === 'petchem' ? 1 - clampE(R.oil.shortage, 0, 1) : 1);
      jobs += (t.fx.jobs || 0) * lv;
    });
    growth = clampE(growth + fxGrowth, -ECON.cap.growth, ECON.cap.growth);
    const inflation = clampE(taxEff(di, E.import.inflation) + ECON.shortage.foodInflation * foodShort + (typeof CentralBank !== 'undefined' ? CentralBank.importInflation(eco) : 0), -ECON.cap.inflation, ECON.cap.inflation);   // v0.8: a weak currency makes imports dearer (pass-through)
    eco.satisfaction = this.satisfactionTarget(c, eco, foodShort, elecShort);

    // 3. Budget → treasury → debt (revenue and spending scale with the step length)
    const construction = eco.pendingSpend;       // already paid from the treasury when the projects were ordered
    const milSpend = eco.milSpend || 0, warSpend = eco.warSpend || 0;     // v0.9: procurement / launch costs and war reconstruction were already paid from the treasury
    const crisisSpend = eco.crisisSpend || 0;      // v0.11: emergency payments and government responses were already paid from the treasury when ordered
    const bud = this.budgetOf(c, eco, exportRev * k, construction, months, { stateRev: this.stateRevenue(eco) * k, mil: milSpend, war: warSpend, crisis: crisisSpend });
    let t = treasury + bud.balance + construction + milSpend + warSpend + crisisSpend;
    eco.pendingSpend = 0; eco.milSpend = 0; eco.warSpend = 0; eco.crisisSpend = 0;
    if (t < 0) { eco.debt += -t; t = 0; out.events.push(`خزانه ${c.nameFa} خالی شد؛ کسری از محل بدهی تأمین شد.`); }
    bud.treasuryBefore = treasury + construction + milSpend + warSpend + crisisSpend; bud.treasuryAfter = t; bud.debt = eco.debt; bud.months = months;
    eco.lastBudget = bud;
    eco.history = [...eco.history, { treasury: t, revenue: bud.revenue, spending: bud.spending }].slice(-24);
    if (typeof Fiscal !== 'undefined') Fiscal.step(c, eco, t, months, out);       // v0.13: state efficiency, risk premium, policy consequences, fiscal crisis / recovery

    // 4. Construction progress: a project uses at most the time it still needs and completes exactly once
    eco.projects = eco.projects.filter(p => {
      p.left = Math.max(0, p.left - months);
      if (p.left > 0) return true;
      const type = this.typeOf(p.type), fx = type.fx;
      if (typeof Military !== 'undefined' && Military.onComplete(eco, type)) { out.events.push(`${type.fa} در ${c.nameFa} تکمیل شد.`); return false; }
      if (fx.cap) R[fx.cap.res].capacity += fx.cap.units;
      if (fx.storage) Object.values(R).forEach(r => { r.reserveCap += r.d0 * fx.storage; });   // capacity only: the stock itself is not changed
      if (fx.satOnce) eco.satBonus = Math.min(ECON.satBonusCap, eco.satBonus + fx.satOnce);
      eco.built[type.key] = (eco.built[type.key] || 0) + 1;
      out.events.push(`پروژه ${type.fa} در ${c.nameFa} تکمیل شد.`);
      return false;
    });

    if (typeof Military !== 'undefined') Military.step(c, eco, months);       // v0.9: missile / air-defence production, delivery, recovery after attacks
    out.treasury = t;
    const gv = eco.gov && eco.gov.fx ? eco.gov.fx : null;       // v0.11: health / welfare make the workforce more productive and extend life; long protests slow growth
    out.policy = { growthAdjust: growth + (typeof Fiscal !== 'undefined' ? Fiscal.growthFx(eco) : 0) - ((eco.war && eco.war.growthPen) || 0) - (eco.dipFx ? eco.dipFx.growth : 0) + (gv ? gv.growthBonus - gv.growth : 0), inflationAdjust: inflation + (eco.dipFx ? eco.dipFx.infl : 0), popGrowthAdjust: taxEff(dc, E.citizen.pop) + (gv ? gv.pop : 0),
      unemploymentAdjust: (dk > 15 ? 0.05 * (dk - 15) : 0) - jobs };
    return out;
  },

  // People's satisfaction target (0–100): taxes, shortages, buildings and the real macro situation
  satisfactionTarget(c, eco, foodShort, elecShort) {
    const T = eco.taxes, B = ECON.baseTax, E = ECON.taxEffect;
    const g = c.economicGrowth ?? ECON.baseGrowthRef, infl = c.inflation ?? 0, u = c.unemployment ?? 5.5;
    return clampE(60 + (eco.satBonus || 0) + taxEff(T.citizen - B.citizen, E.citizen.satisfaction) + taxEff(T.corporate - B.corporate, E.corporate.satisfaction)
      + taxEff(T.import - B.import, E.import.satisfaction) - ECON.shortage.foodSat * foodShort - ECON.shortage.electricitySat * elecShort
      + clampE(1.2 * (g - 2.5), -8, 8) - clampE(0.5 * Math.max(0, infl - 4), 0, 20) - clampE(1.2 * (u - 5.5), -6, 15)
      - ((eco.war && eco.war.sat) || 0) + (eco.gov ? eco.gov.satFx || 0 : 0) + (typeof Fiscal !== 'undefined' ? Fiscal.satFx(eco) : 0)      // v0.11: health / welfare policy and protests
      + (typeof CentralBank !== 'undefined' && eco.cb ? clampE(0.04 * (eco.cb.score - CB.start - eco.cb.inflPts), -5, 3) : 0), 0, 100);   // v0.8: purchasing power of the currency (the inflation part is removed: it is already counted above)
  },

  // «رفاه و امنیت مردم» 0–100 = weighted sum of factors. To add a factor, add one entry to WELFARE_FACTORS (weights must sum to 1).
  welfare(c, eco, treasury) {
    const factors = WELFARE_FACTORS.map(f => ({ key: f.key, topic: f.topic, weight: f.weight, score: clampE(f.score(c, eco, treasury), 0, 100) }));
    const score = factors.reduce((a, f) => a + f.score * f.weight, 0);
    return { score: Math.round(score * 10) / 10, factors };
  },

  // Treasury level an NPC government will not go below voluntarily (3 months of the spending of its last budget)
  floor: eco => eco && eco.lastBudget && eco.lastBudget.months ? eco.lastBudget.spending / eco.lastBudget.months * 12 * ECON.floorYears : 0,

  // Pays up to `amount` of debt from the treasury: never more than the debt or the treasury holds, so neither can go negative
  payDebtAmount(eco, treasury, amount) {
    const paid = Math.max(0, Math.min(amount, eco.debt, treasury));
    if (!(paid > 0)) return { paid: 0, treasury };
    eco.debt = paid >= eco.debt - 1e-12 ? 0 : eco.debt - paid;
    return { paid, treasury: Math.max(0, treasury - paid) };
  },

  // What one new petrochemical plant is expected to do (shown before building; same numbers the simulation uses). Rates are per 6 months.
  petchemInfo(c, eco) {
    const t = this.typeOf('petchem'), s = eco.resources.petchem, oil = eco.resources.oil, P = ECON.petchem;
    const util = ECON.baseUtil * clampE(eco.investment / 100, 0.8, 1.15) * clampE(0.6 + 0.4 * (eco.elecRatio ?? 1), 0.6, 1);
    const prodUnits = P.capPerPlant * util, price = s.unitValue * (eco.market.petchem ?? 1), oilPrice = oil.unitValue * (eco.market.oil ?? 1);
    const output = prodUnits * price;                                              // value of the plant's production
    const govShare = output * (ECON.exportShare * ECON.base.exportGovShare + P.stateShare);
    const oilSpare = oil.production - oil.consumption;                             // oil left after today's demand (incl. existing plants)
    return { cost: this.projectCost(c, t, eco), months: t.months, oilUse: P.oilPerPlant, oilValue: P.oilPerPlant * oilPrice, prodUnits, output, govShare,
      gdpGrowth: t.fx.growth, gdpYear: c.gdp * t.fx.growth / 100, oilSpare, oilOk: oilSpare >= P.oilPerPlant, plants: eco.built.petchem || 0 };
  },

  repayDebt(eco, treasury, pct) {
    const fail = msg => ({ ok: false, msg, treasury, paid: 0 });
    if (!eco.enabled || treasury == null) return fail('بازپرداخت بدهی برای این کشور فعال نیست.');
    if (!Number.isInteger(pct) || pct < 1 || pct > 100) return fail('درصد بازپرداخت باید بین ۱ تا ۱۰۰ باشد.');
    if (eco.debt <= 1e-6) return fail('دولت بدهی‌ای ندارد.');
    const amount = eco.debt * pct / 100;
    if (amount > treasury + 1e-9) return fail('خزانه کافی نیست.');
    eco.debt = pct === 100 ? 0 : Math.max(0, eco.debt - amount);
    return { ok: true, msg: 'بدهی پرداخت شد.', treasury: Math.max(0, treasury - amount), paid: amount };
  },

  // Live preview of moving a tax slider: yearly effects relative to the current rate
  previewTax(kind, newRate, c, eco) {
    const cur = eco.taxes[kind], B = ECON.baseTax[kind], E = ECON.taxEffect[kind];
    const d = k => E[k] ? taxEff(newRate - B, E[k]) - taxEff(cur - B, E[k]) : 0;
    return { from: cur, to: newRate, revenue: this.taxRevenue(kind, newRate, c.gdp) - this.taxRevenue(kind, cur, c.gdp),
      growth: d('growth'), satisfaction: d('satisfaction'), pop: d('pop'), investment: d('investment'), inflation: d('inflation') };
  },

  // base cost (by the country's economy) × 1.25 ^ projects of the same type already STARTED (the price rises the moment a project starts)
  // v0.10.1: the price level is the number of buildings of the type that STILL exist (built + running projects), never more than the ever-started counter.
  // A destroyed building therefore lowers the next price at once (10 refineries → 4 destroyed → the next one is priced as the 7th, not the 11th).
  costLevel(eco, key) {
    if (!eco) return 0;
    const live = ((eco.built && eco.built[key]) || 0) + ((eco.projects || []).filter(p => p.type === key).length), st = (eco.started && eco.started[key]) || 0;
    return Math.max(0, Math.min(st, live));
  },
  projectCost: (c, type, eco) => type.costFn ? type.costFn(c, eco) : Math.max(type.costShare * c.gdp, ECON.minProjectCost) * Math.pow(type.costGrowth || ECON.costGrowth, Economy.costLevel(eco, type.key)),
  // reason: 'capacity' (all construction slots busy), 'money' (treasury too low), 'off' (economy disabled)
  startProject(c, eco, treasury, key) {
    this.ensure(eco, c);
    const type = this.typeOf(key), fail = (reason, msg) => ({ ok: false, reason, msg, treasury });
    if (!type || !eco.enabled || treasury == null) return fail('off', 'ساخت‌وساز برای این کشور فعال نیست.');
    if (eco.projects.length >= ECON.maxProjects) return fail('capacity', 'تمام ظرفیت مهندسان و نیروی کار ساخت‌وساز مشغول پروژه‌های دیگر هستند.');
    const blocked = typeof Military !== 'undefined' ? Military.block(c, eco, type) : null;
    if (blocked) return fail('blocked', blocked);
    const cost = this.projectCost(c, type, eco);
    if (treasury < cost) return fail('money', 'خزانه کافی نیست.');
    eco.projects.push({ id: eco.nextId++, type: type.key, cost, total: type.months, left: type.months });
    eco.pendingSpend = (eco.pendingSpend || 0) + cost;
    eco.started[type.key] = (eco.started[type.key] || 0) + 1;   // counted once, at the moment the project starts
    return { ok: true, msg: `ساخت ${type.fa} شروع شد.`, treasury: treasury - cost };
  }
};
if (typeof module !== 'undefined') module.exports = { ECON, RESOURCES, PROJECT_TYPES, Economy };
