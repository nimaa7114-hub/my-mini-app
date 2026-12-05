'use strict';
/* =========================================================
 * Fiscal layer (v0.13.0): Advanced Fiscal, Treasury & NPC Economic Decision System. A LAYER on top of the existing economy: Economy.budgetOf / step,
 * the tax system (Laffer, taxEffect), debt, treasury, central bank, construction, military funds and the NPC engines are all kept. This file adds:
 *
 *  revenue    : tax capacity that follows the development (GDP per head) of the country, a business base that follows private investment, and
 *               «State Economic Revenue» (درآمد ارگان‌های دولتی از اقتصاد کشور) = GDP × state share × return × payout × efficiency. It is a payout of a real
 *               operating profit (the rest stays in the state companies: reinvestment); efficiency moves slowly with growth, investment, inflation, shortages, war;
 *               paying out more now lowers the efficiency later. Nothing is GDP × constant straight into the treasury.
 *  spending   : three policy levers of a government (general spending level, welfare level, military level), each with real, gradual consequences
 *               (growth, satisfaction, security) that ramp in and out slowly.
 *  debt cost  : the interest rate = base − (financial capacity advantage) + a risk premium that follows debt stress, treasury coverage, inflation and crisis.
 *  metrics    : Treasury Coverage (months of spending, thresholds scale with the country), financial capacity (a big, trusted economy tolerates more debt than a
 *               small one at the same Debt/GDP), Fiscal Health 0–100, fiscal crisis and recovery.
 *  NPC        : every 6 months each NPC government weighs the real consequences of each lever with the SAME formulas the economy uses (Economy.previewTax: revenue,
 *               growth, satisfaction, investment) against its fiscal need, its own character, its rivals and its security situation. It may decide badly (it
 *               misjudges effects, is slow, or over-reacts), but each step is small (1 tax point, 2 % of spending) and reversible, so mistakes hurt gradually.
 *               Surpluses are allocated by the situation (debt, reserves, investment, military, welfare, treasury); borrowing is a deliberate, bounded tool.
 *  No free money anywhere: the treasury only changes through revenue, spending, debt (a liability with interest) and the already existing central-bank actions.
 * ======================================================= */
const FISCAL = {
  stateR: 0.12,                 // operating return of state-owned activity (share of its output value)
  payout: 0.35,                 // share of that profit paid to the treasury (the rest is reinvested inside the state companies)
  otherShare: 0.004,            // «other sources», share of GDP per year
  stateMigrate: 0.006,          // old saves: state + other revenue together stay exactly the old 1 % of GDP
  review: 3,                    // an NPC reviews its fiscal policy every 3 steps (6 months)
  thr: [3, 6, 12],              // Treasury Coverage thresholds (months of spending) for a country of average vulnerability: pressure / caution / healthy
  tol: { base: 0.45, span: 1.15 },      // comfortable Debt/GDP = base + span × financial capacity (0…1)
  rate: { base: 0.04, cap: 0.012, premMax: 0.08, smooth: 0.3 },
  capExp: 0.2, capMin: 0.8, capMax: 1.3,
  taxBounds: { citizen: [-5, 15], corporate: [-8, 12] },       // NPC governments stay inside these (points relative to the starting rate)
  mul: { spend: [0.7, 1.25], welfare: [0.75, 1.15], mil: [0.6, 1.4], payout: [0.2, 0.6] },
  step: { spend: 0.02, welfare: 0.03, mil: 0.05, payout: 0.05 },
  fx: { growthSpend: 2.5, satSpend: 35, growthWelfare: 2, satWelfare: 35, ramp: 0.3 },       // consequences per unit of deviation from the own baseline (ramped in gradually)
  crisis: { start: 26, end: 46, growth: 0.9, sat: 6, prem: 0.03, steps: 6, cool: 8 },
  tbal: [-0.014, 0.012]         // range of the structural balance (share of GDP) a government aims at: some countries run structural surpluses and build reserves, some are spendthrift
};

const Fiscal = {
  cl: (v, a, z) => Math.max(a, Math.min(z, v)),
  h: (id, k) => hash01(id + ':fis:' + k),
  gdppc: c => (c.gdp > 0 && c.population > 0 ? c.gdp / c.population : 0),

  /* ---------- state ---------- */
  // fresh = new game: every country starts with its own structure (tax capacity, state sector, spending culture, character).
  // Old saves (fresh = false): a NEUTRAL start that reproduces the revenue and spending of the save exactly; the countries then diverge through policy.
  make(c, eco, fresh) {
    const id = c.id, pc = this.gdppc(c) || 1, ideo = eco.gov && eco.gov.ideology;
    const dev = this.cl(0.78 + 0.18 * Math.log2(1 + pc / 5), 0.8, 1.35);                     // richer countries collect more of their GDP
    const rent = eco.resources ? Object.values(eco.resources).reduce((s, r) => s + (r.exportRevenue || 0), 0) / Math.max(1e-9, c.gdp) : 0;
    const stIdeo = { CO: 0.10, SO: 0.04, AU: 0.05, NA: 0.03, TH: 0.02, LD: -0.03, MI: 0.03, TR: 0 }[ideo] || 0;
    const stateShare = fresh ? this.cl(0.07 + stIdeo + 0.35 * rent + 0.14 * this.h(id, 's'), 0.04, 0.30) : FISCAL.stateMigrate / (FISCAL.stateR * FISCAL.payout);
    const sm0 = fresh ? this.cl(0.84 + 0.2 * (dev - 0.8) / 0.55 + 0.10 * (this.h(id, 'm') - 0.5) + (ideo === 'SO' ? 0.04 : ideo === 'LD' ? -0.05 : 0), 0.78, 1.18) : 1;
    const trait = { prud: 0.7 + 0.7 * this.h(id, 'p') + (ideo === 'LD' ? 0.1 : 0), growth: 0.7 + 0.7 * this.h(id, 'g') + (ideo === 'LD' ? 0.15 : 0), welf: 0.7 + 0.7 * this.h(id, 'w') + (ideo === 'SO' ? 0.25 : 0),
      mil: 0.7 + 0.7 * this.h(id, 'k') + (ideo === 'MI' || ideo === 'AU' ? 0.25 : 0), perc: 0.65 + 0.7 * this.h(id, 'e'), inert: 0.6 + 0.8 * this.h(id, 'i'),
      tbal: FISCAL.tbal[0] + (FISCAL.tbal[1] - FISCAL.tbal[0]) * this.h(id, 'b') };
    return { v: 1, base: fresh ? dev : 1, pc0: pc, eff: 1, stateShare, stateEff: fresh ? 0.8 + 0.3 * this.h(id, 'f') : 1, payout: FISCAL.payout, sm0, spendMul: sm0, welfareMul: 1, milMul: 1,
      prem: 0, crisis: null, cool: 0, rv: 0, fx: { g: 0, s: 0 }, trait, pol: [], act: null };
  },
  ensure(eco, c) {
    if (!eco) return null;
    if (!eco.fis) { if (!c || c.gdp == null || !(c.population > 0)) return null; eco.fis = this.make(c, eco, false); }
    const f = eco.fis; if (!f.trait && c) f.trait = this.make(c, eco, false).trait;
    ['base', 'pc0', 'eff', 'stateShare', 'stateEff', 'payout', 'sm0', 'spendMul', 'welfareMul', 'milMul', 'prem', 'cool', 'rv'].forEach(k => { if (typeof f[k] !== 'number' || !isFinite(f[k])) f[k] = k === 'pc0' ? (this.gdppc(c) || 1) : (k === 'prem' || k === 'cool' || k === 'rv' ? 0 : 1); });
    f.fx = f.fx || { g: 0, s: 0 }; f.pol = f.pol || []; return f;
  },
  init(eco, c) { if (eco && eco.enabled && c && c.gdp != null && c.population > 0) eco.fis = this.make(c, eco, true); return eco; },

  /* ---------- the numbers the budget uses ---------- */
  cap(c, eco) { const f = eco.fis; return f.base * this.cl(Math.pow(this.gdppc(c) / f.pc0, FISCAL.capExp), FISCAL.capMin, FISCAL.capMax) * f.eff; },
  // base year capacity of the financial system of the country (0…1): size, currency strength, reserves, revenue strength
  capacity(c, eco) {
    const size = this.cl(Math.log10(Math.max(1, c.gdp)) / Math.log10(30000), 0, 1), cb = eco.cb, cur = cb ? this.cl((cb.score - 60) / 200, 0, 1) : 0.4, res = cb && c.gdp > 0 ? this.cl(cb.reserves / c.gdp / 0.15, 0, 1) : 0;
    const lb = eco.lastBudget, rev = lb && lb.months && c.gdp > 0 ? this.cl((lb.revenue * 12 / lb.months / c.gdp - 0.10) / 0.12, 0, 1) : 0.4;
    return this.cl(0.38 * size + 0.27 * cur + 0.15 * res + 0.20 * rev, 0, 1);
  },
  rate(c, eco) { const f = eco.fis; return Math.max(0.01, FISCAL.rate.base - FISCAL.rate.cap * (this.capacity(c, eco) - 0.5) * 2 + f.prem); },
  view(c, eco) {
    const f = eco && eco.fis; if (!f || !(c.gdp > 0) || !(c.population > 0)) return null;
    const cap = this.cap(c, eco), inv = this.cl((eco.investment || 100) / 100, 0.8, 1.2), R = eco.resources, short = R ? this.cl(0.5 * (R.electricity.shortage || 0) + 0.3 * (R.food.shortage || 0), 0, 0.6) : 0;
    return { taxMul: { citizen: cap, corporate: cap * inv, import: Math.sqrt(cap) }, state: c.gdp * f.stateShare * FISCAL.stateR * f.payout * f.stateEff * inv * (1 - short), other: c.gdp * FISCAL.otherShare,
      rate: this.rate(c, eco), spendMul: f.spendMul, welfareMul: f.welfareMul, milMul: f.milMul };
  },
  growthFx: eco => (eco && eco.fis ? eco.fis.fx.g : 0),
  satFx: eco => (eco && eco.fis ? eco.fis.fx.s : 0),

  /* ---------- metrics: coverage, tolerance, health ---------- */
  metrics(c, eco, t) {
    const lb = eco.lastBudget; if (!lb || !lb.months || !(c.gdp > 0)) return null;
    const y = 12 / lb.months, gdp = c.gdp, monthly = lb.spending / lb.months, cap = this.capacity(c, eco), f = eco.fis;
    const vul = this.cl(1.45 - 0.75 * cap + 0.015 * Math.max(0, (c.inflation ?? 3) - 8), 0.7, 1.6), thr = FISCAL.thr.map(x => x * vul);
    const cov = monthly > 0 ? t / monthly : 99, bal = lb.balance * y, balPct = bal / gdp, revPct = lb.revenue * y / gdp, spPct = lb.spending * y / gdp;
    const debt = eco.debt, debtPct = debt / gdp, tol = FISCAL.tol.base + FISCAL.tol.span * cap, stress = debtPct / tol, interest = lb.interest * y, burden = lb.revenue > 0 ? lb.interest / lb.revenue : 0;
    const growth = c.economicGrowth ?? 0, infl = c.inflation ?? 0, resv = eco.cb ? eco.cb.reserves : 0, resvPct = resv / gdp;
    const sc = {
      cov: this.cl((cov - thr[0] * 0.3) / (thr[2] - thr[0] * 0.3), 0, 1), bal: this.cl((balPct + 0.06) / 0.08, 0, 1), debt: this.cl(1 - (stress - 0.4) / 1.6, 0, 1), burden: this.cl(1 - (burden - 0.05) / 0.25, 0, 1),
      growth: this.cl((growth + 2) / 7, 0, 1), infl: this.cl(1 - (infl - 4) / 22, 0, 1), resv: this.cl(resvPct / 0.12, 0, 1), rev: this.cl((revPct - 0.10) / 0.14, 0, 1)
    };
    const health = Math.round(100 * (0.26 * sc.cov + 0.17 * sc.bal + 0.18 * sc.debt + 0.12 * sc.burden + 0.10 * sc.growth + 0.06 * sc.infl + 0.05 * sc.resv + 0.06 * sc.rev) * 10) / 10;
    const covState = cov < thr[0] ? 'pressure' : cov < thr[1] ? 'caution' : cov < thr[2] ? 'healthy' : 'strong';
    return { gdp, monthly, cov, thr, covState, bal, balPct, revPct, spPct, debt, debtPct, tol, stress, interest, burden, growth, infl, resv, resvPct, cap, vul, health, sc,
      label: f && f.crisis ? 'crisis' : health >= 70 ? 'strong' : health >= 52 ? 'healthy' : health >= 36 ? 'caution' : 'pressure' };
  },
  LABEL: { strong: 'قوی', healthy: 'سالم', caution: 'محتاط', pressure: 'تحت فشار', crisis: 'بحران مالی' },
  COV: { pressure: 'فشار مالی', caution: 'احتیاط', healthy: 'سالم', strong: 'خزانه قوی' },

  /* ---------- one step of the fiscal state (all countries, player included) ---------- */
  step(c, eco, t, months, out) {
    const f = this.ensure(eco, c); if (!f || !eco.enabled || !(c.gdp > 0)) return;
    const R = eco.resources, k = months / 12, growth = c.economicGrowth ?? 2.5, infl = c.inflation ?? 3, war = (eco.war && eco.war.growthPen) || 0, F = eco.dipFx;
    // state companies: efficiency follows the real conditions slowly (years); a larger payout now costs efficiency later
    const tgt = this.cl(0.78 + 0.07 * (growth - 2.5) + 0.3 * ((eco.investment || 100) / 100 - 1) - 0.01 * Math.min(20, Math.max(0, infl - 6)) - 0.4 * (R ? (R.electricity.shortage || 0) : 0) - 0.08 * war - (F ? 0.05 * (1 - (F.exportMul || 1)) * 4 : 0)
      - 0.9 * (f.payout - FISCAL.payout), 0.35, 1.3);
    f.stateEff += (tgt - f.stateEff) * (1 - Math.pow(0.93, months / 2));
    // collection efficiency drifts with the quality of the state (satisfaction) very slowly
    f.eff += (this.cl(0.94 + 0.0014 * ((eco.satisfaction ?? 60) - 40), 0.88, 1.08) - f.eff) * (1 - Math.pow(0.97, months / 2));
    const M = this.metrics(c, eco, t); if (!M) return;
    // crisis and recovery
    if (f.cool > 0) f.cool -= months / 2;
    if (!f.crisis && f.cool <= 0 && M.health < FISCAL.crisis.start && (M.stress > 1.15 || M.cov < M.thr[0] * 0.25)) {
      f.crisis = { sev: this.cl((FISCAL.crisis.end - M.health) / 40, 0.25, 1), left: FISCAL.crisis.steps };
      if (out) out.events.push(`${c.nameFa} وارد بحران مالی شد؛ بدهی و بهره سنگین و خزانه‌ی کم، دولت را تحت فشار گذاشته است.`);
    } else if (f.crisis) {
      f.crisis.left -= months / 2; f.crisis.sev = this.cl((FISCAL.crisis.end + 6 - M.health) / 40, 0.1, 1);
      if (M.health >= FISCAL.crisis.end || f.crisis.left <= -6) { f.crisis = null; f.cool = FISCAL.crisis.cool; if (out) out.events.push(`${c.nameFa} از بحران مالی خارج شد.`); }
    }
    const sev = f.crisis ? f.crisis.sev : 0;
    // risk premium on the debt: a smooth, reversible reading of debt stress, thin treasury, inflation and crisis
    const pt = this.cl(0.010 * Math.max(0, M.stress - 0.75) + 0.004 * Math.max(0, M.thr[0] - M.cov) / Math.max(1, M.thr[0]) + Math.min(0.02, 0.0015 * Math.max(0, infl - 6)) + FISCAL.crisis.prem * sev, 0, FISCAL.rate.premMax);
    f.prem += (pt - f.prem) * FISCAL.rate.smooth * Math.min(1, months / 2);
    // consequences of the policy levers + the crisis: they ramp in and out gradually (30 % of the gap per step)
    const FX = FISCAL.fx, dS = f.spendMul - f.sm0, dW = f.welfareMul - 1;
    const tg = FX.growthSpend * dS + FX.growthWelfare * dW - FISCAL.crisis.growth * sev, ts = FX.satSpend * dS + FX.satWelfare * dW - FISCAL.crisis.sat * sev;
    const rr = 1 - Math.pow(1 - FX.ramp, months / 2); f.fx.g += (tg - f.fx.g) * rr; f.fx.s += (ts - f.fx.s) * rr;
  },

  /* ---------- NPC fiscal decision engine ---------- */
  rivalGap(n) {
    const gs = typeof gameState !== 'undefined' ? gameState : null; if (!gs || typeof Rivals === 'undefined') return { g: 0, d: 0, n: 0 };
    const ids = (Rivals.of(n.c.id) || []).slice(0, 5); let g = 0, d = 0, m = 0;
    ids.forEach(id => { const x = Military.nodeOf(gs, id); if (x && x.eco && x.eco.enabled && x.c.gdp > 0) { g += x.c.economicGrowth ?? 0; d += x.eco.debt / x.c.gdp; m++; } });
    return m ? { g: (n.c.economicGrowth ?? 0) - g / m, d: n.eco.debt / n.c.gdp - d / m, n: m } : { g: 0, d: 0, n: 0 };
  },
  threat(n) { try { return typeof Dip !== 'undefined' ? this.cl(Dip.threatOf(n.c.id), 0, 1.5) : 0; } catch (e) { return 0; } },
  // the candidate moves; b = effect on the budget balance (% of GDP per year), g = growth (pp), s = satisfaction (points), sec = security cost (0…)
  actions(n, M) {
    const c = n.c, e = n.eco, f = e.fis, v = this.view(c, e), T = e.taxes, B = ECON.baseTax, A = [], gdp = c.gdp, B2 = FISCAL.taxBounds, tr = f.trait, FX = FISCAL.fx;
    const tax = (kind, d) => {
      const cur = T[kind], nw = cur + d, rel = nw - B[kind]; if (rel < B2[kind][0] - 1e-9 || rel > B2[kind][1] + 1e-9) return;
      const pv = Economy.previewTax(kind, nw, c, e), g = pv.growth + 0.03 * (pv.investment || 0);
      A.push({ id: `${kind}${d > 0 ? '+' : '-'}`, fa: `مالیات ${kind === 'citizen' ? 'شهروندان' : 'شرکت‌ها'} ${d > 0 ? 'بالا' : 'پایین'}`, b: pv.revenue * v.taxMul[kind] / gdp * 100, g, s: pv.satisfaction, sec: 0, pc: d > 0 ? 0.35 * Math.max(0, rel) / 4 : 0, apply: () => { T[kind] = nw; } });   // pc: political cost of raising a tax that is already far above the starting rate
    };
    ['citizen', 'corporate'].forEach(k => { tax(k, 1); tax(k, -1); });
    const nonInt = Math.max(0, M.spPct * 100 - M.interest / gdp * 100), regular = nonInt * 0.78;                       // % of GDP that the levers act on
    [[-1, 'کاهش'], [1, 'افزایش']].forEach(([d, w]) => { const nv = f.spendMul + d * FISCAL.step.spend; if (nv < FISCAL.mul.spend[0] || nv > FISCAL.mul.spend[1]) return;
      A.push({ id: 'spend' + (d > 0 ? '+' : '-'), fa: `${w} هزینه‌های عمومی`, b: -d * FISCAL.step.spend / f.spendMul * regular, g: FX.growthSpend * d * FISCAL.step.spend, s: FX.satSpend * d * FISCAL.step.spend, sec: 0, apply: () => { f.spendMul = nv; } }); });
    [[-1, 'کاهش'], [1, 'افزایش']].forEach(([d, w]) => { const nv = f.welfareMul + d * FISCAL.step.welfare; if (nv < FISCAL.mul.welfare[0] || nv > FISCAL.mul.welfare[1]) return;
      const wexp = (e.lastBudget.expenses.welfare || 0) * 12 / e.lastBudget.months / gdp * 100 / Math.max(0.5, f.welfareMul);
      A.push({ id: 'welf' + (d > 0 ? '+' : '-'), fa: `${w} رفاه و خدمات اجتماعی`, b: -d * FISCAL.step.welfare * wexp, g: FX.growthWelfare * d * FISCAL.step.welfare, s: FX.satWelfare * d * FISCAL.step.welfare * (tr.welf), sec: 0, apply: () => { f.welfareMul = nv; } }); });
    const thr = this.threat(n), atWar = typeof Dip !== 'undefined' && Dip.warsOf(n.c.id).length > 0;
    [[-1, 'کاهش'], [1, 'افزایش']].forEach(([d, w]) => { const nv = f.milMul + d * FISCAL.step.mil; if (nv < FISCAL.mul.mil[0] || nv > FISCAL.mul.mil[1]) return;
      const mexp = (e.lastBudget.expenses.military || 0) * 12 / e.lastBudget.months / gdp * 100 / Math.max(0.5, f.milMul);
      A.push({ id: 'mil' + (d > 0 ? '+' : '-'), fa: `${w} هزینه‌ی نظامی`, b: -d * FISCAL.step.mil * mexp, g: 0, s: 0, sec: (d < 0 ? 1 : -0.6) * (0.25 + 0.9 * thr + (atWar ? 0.8 : 0)) * tr.mil * Math.abs(FISCAL.step.mil) * 10, apply: () => { f.milMul = nv; } }); });
    [[1, 'افزایش'], [-1, 'کاهش']].forEach(([d, w]) => { const nv = f.payout + d * FISCAL.step.payout; if (nv < FISCAL.mul.payout[0] - 1e-9 || nv > FISCAL.mul.payout[1] + 1e-9) return;
      A.push({ id: 'payout' + (d > 0 ? '+' : '-'), fa: `${w} برداشت دولت از سود شرکت‌های دولتی`, b: d * FISCAL.step.payout * (gdp * f.stateShare * FISCAL.stateR * f.stateEff) / gdp * 100, g: -0.05 * d, s: 0, sec: 0, apply: () => { f.payout = nv; } }); });
    return A;
  },
  // One review of one NPC government. Returns the list of the decisions made (for the diagnostics and the news of big countries).
  review(n) {
    const e = n.eco, c = n.c, f = this.ensure(e, c), lb = e.lastBudget; if (!f || !lb || !(c.gdp > 0) || !e.enabled) return [];
    f.rv++; const crisis = !!f.crisis, due = crisis ? f.rv % 2 === 0 : f.rv % FISCAL.review === 0; if (!due) return [];
    const M = this.metrics(c, e, n.t); if (!M) return [];
    const tr = f.trait, rg = this.rivalGap(n), hd = (this.h(c.id, 'd' + f.rv) + this.h(c.id, 'D' + f.rv) + this.h(c.id, 'x' + f.rv)) / 3 - 0.5;      // deterministic judgement noise (≈ bell)
    // fiscal need (pp of GDP): positive = tighten, negative = room to relax
    const target = tr.tbal + 0.010 * this.cl(M.stress - 1, 0, 2) - 0.004 * this.cl(0.7 - M.stress, 0, 1) - (rg.d < -0.25 ? 0.004 : 0) + (rg.d > 0.3 ? 0.004 : 0);
    let N = (target - M.balPct) * 100;
    if (M.cov < M.thr[0]) N += (M.thr[0] - M.cov) * 0.45; else if (M.cov < M.thr[1]) N += (M.thr[1] - M.cov) * 0.12;
    if (M.cov > M.thr[2] * 1.4) N -= Math.min(1.5, (M.cov - M.thr[2] * 1.4) * 0.05);
    if (M.stress > 1.3) N += (M.stress - 1.3) * 1.2; if (crisis) N += 1.5 * f.crisis.sev;
    f.pers = (f.pers || 0) * 0.8 + N * 0.2; N += 0.6 * this.cl(f.pers, -2, 4);        // a deficit that lasts raises the urgency (the government reacts late, but it reacts)
    N = this.cl(N, -3, 6);
    const wP = tr.prud * (1 + this.cl(rg.d / 0.5, 0, 0.6) - this.cl(-rg.d / 0.8, 0, 0.25)), wG = 2.2 * tr.growth * (1 + this.cl(-rg.g / 3, 0, 0.8)), sat = e.satisfaction ?? 60, wS = 0.09 * (sat < 50 ? 1 + (50 - sat) / 25 : 1);
    const picks = [], A = this.actions(n, M).map(a => {
      const per = tr.perc, u = N * a.b * wP + a.g * per * wG + a.s * per * wS - a.sec * 0.8 - (a.pc || 0) * (0.6 + 0.6 * tr.inert) + 1.0 * tr.perc * hd * Math.abs(N > 0 ? 1 : 0.5) * 0.3;   // a misjudging government sees the harm too small / too large
      return { ...a, u };
    }).sort((a, b) => b.u - a.u);
    const th = 0.10 + 0.12 * tr.inert, n2 = 1 + (N > 1.5 ? 1 : 0) + (N > 3 ? 1 : 0) + (crisis ? 1 : 0);
    for (const a of A) { if (picks.length >= n2) break; if (a.u < th) break; if (picks.some(p => p.id.slice(0, -1) === a.id.slice(0, -1))) continue; a.apply(); picks.push(a); }
    const mo = typeof gameState !== 'undefined' && gameState.gameDate ? gameState.gameDate.getFullYear() * 12 + gameState.gameDate.getMonth() : 0;
    picks.forEach(a => { f.pol.unshift({ m: mo, a: a.id, fa: a.fa }); }); f.pol = f.pol.slice(0, 10);
    // liquidity: a thin treasury and room for debt → a bounded, deliberate borrowing (a real liability that costs interest)
    const need = M.thr[0] * 0.8 - M.cov;
    if (need > 0 && M.stress < 1.0 && !crisis && M.growth > 0.5 && M.health > 40) {
      const room = Math.max(0, (M.tol * 0.9 - M.debtPct) * c.gdp), amt = Math.min(need * M.monthly, 0.25 * room);
      if (amt > 1e-6) { e.debt += amt; n.t += amt; f.pol.unshift({ m: mo, a: 'borrow', fa: 'استقراض برای نقدینگی' }); f.pol = f.pol.slice(0, 10); picks.push({ id: 'borrow', fa: 'استقراض' }); }
    }
    return picks;
  },
  // Surplus management: cash above the country's own target coverage is allocated by its situation
  surplus(n) {
    const e = n.eco, c = n.c, f = e.fis, lb = e.lastBudget; if (!f || !lb || !(c.gdp > 0)) return n.t;
    const M = this.metrics(c, e, n.t); if (!M) return n.t;
    const tr = f.trait, target = M.thr[2] * (0.75 + 0.4 * tr.prud) * (M.stress > 1 ? 1.15 : 1), excess = n.t - target * M.monthly;
    if (excess <= 0 || M.balPct < -0.01) return n.t;
    const use = excess * 0.25, w = { debt: 0, build: 0, mil: 0, hold: 0.25 };
    w.debt = e.debt > 0 ? (0.15 + 0.9 * this.cl(M.stress - 0.5, 0, 1.5) + 0.2 * tr.prud) * (M.stress > 0.3 ? 1 : 0.4) : 0;
    w.build = (0.25 + 0.15 * this.cl(M.growth / 5, 0, 1) + 0.25 * this.cl(this.rivalGap(n).g / -3, 0, 1)) * tr.growth * this.cl(1.3 - M.stress, 0.2, 1.3);
    w.mil = 0.3 * tr.mil * (0.3 + this.threat(n)) * (f.milMul < 1 ? 1.4 : 0.6);
    const S = w.debt + w.build + w.mil + w.hold, alloc = k => use * w[k] / S;
    let t = n.t;
    const pay = Economy.payDebtAmount(e, t, alloc('debt')); if (pay.paid > 0) { t = pay.treasury; e.fin.debtPaid += pay.paid; lb.debtPaid = (lb.debtPaid || 0) + pay.paid; lb.debt = e.debt; }
    e.npcFund = (e.npcFund || 0) + alloc('build');
    if (e.mil && typeof Military !== 'undefined' && Military.ready(n)) e.mil.fund = Math.min((e.mil.fund || 0) + alloc('mil'), lb.revenue * 2);
    // welfare / spending relaxation comes from the review (it sees the room); here a rich treasury and a healthy debt let the levers return to their baseline
    if (M.cov > M.thr[2] && M.stress < 0.8 && M.balPct > 0 && f.welfareMul < 1) f.welfareMul = Math.min(1, f.welfareMul + 0.01);
    return t;
  },
  // Permission for a construction order of an NPC: keeps a minimal coverage, or borrows when the country is healthy and growing (debt as a tool)
  fund(n, cost) {
    const e = n.eco, c = n.c, f = e.fis; if (!f || !e.lastBudget) return n.t >= cost;
    const M = this.metrics(c, e, n.t); if (!M) return n.t >= cost;
    const keep = M.monthly * M.thr[0] * 0.6;
    if (n.t - cost >= keep) return true;
    if (M.health >= 55 && M.stress < 0.8 && M.growth > 2 && !f.crisis && M.burden < 0.12) {
      const room = Math.max(0, (M.tol * 0.8 - M.debtPct) * c.gdp), need = cost + keep - n.t;
      if (need <= 0.2 * room) { e.debt += need; n.t += need; return true; }
    }
    return false;
  },
  // Printing money is the last resort: only when the debt route is really exhausted (debt at/above what the economy tolerates, or a fiscal crisis)
  mayPrint(n) { const f = n.eco.fis, M = f ? this.metrics(n.c, n.eco, n.t) : null; return !M || M.stress >= 0.9 || !!f.crisis; },
  sound(n) { const f = n.eco.fis, M = f ? this.metrics(n.c, n.eco, n.t) : null; return !M || (M.stress < 1.4 && M.cov >= M.thr[0] * 0.5 && !f.crisis); },
  reserveOk(n) { const M = n.eco.fis ? this.metrics(n.c, n.eco, n.t) : null; return !M || (M.cov >= M.thr[1] && M.stress < 1.2); },
  // called by the world step of every NPC
  npcStep(n, months) {
    if (!n.eco.enabled || !n.eco.lastBudget) return n.t;
    const picks = this.review(n);
    if (picks.length && typeof Live !== 'undefined' && typeof gameState !== 'undefined' && gameState && gameState.live && (n.c.gdp || 0) > 800 && picks.some(p => /^tax/.test(p.id) || p.id === 'borrow')) { /* big countries only; kept quiet to avoid news spam */ }
    return n.t;
  }
};
if (typeof module !== 'undefined') module.exports = { Fiscal, FISCAL };
