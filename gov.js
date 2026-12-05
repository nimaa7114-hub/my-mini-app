'use strict';
/* =========================================================
 * Government, society, ideology & unrest (v0.11.0)
 *
 * One module for every country (the player and the 194 NPCs use exactly the same code). The state lives in eco.gov, next to the economy it belongs to:
 *   ideology, health / welfare (policy, % of GDP), security, support (public opinion), social pressure, protest stage, protesters, riot damage,
 *   collapse risk. The economy reads three things from it (Economy.budgetOf: spending; Economy.step: growth / population; Economy.satisfactionTarget /
 *   investmentTarget): so everything is paid from the Treasury and recorded in Government Spending, and nothing is taken from GDP directly.
 *
 * The support formula and its weights are internal and are never shown. They are NOT equal: every term has its own scale and cap.
 * A factor is counted once: the existing satisfaction already holds growth, inflation, unemployment, taxes, shortages, war damage and the currency,
 * so Support starts from that satisfaction (without the part that comes from this module) and adds only what satisfaction does not know:
 * the level of welfare and health, income per head, poverty, debt, ideology, security, repression and the duration of protests.
 * ========================================================= */
const GOV = {
  health: [0, 0.5, 1.5, 3, 4, 5.5], welfare: [0, 0.3, 1.2, 2.5, 4, 5],       // six levels (% of GDP per year) offered to the player
  healthName: ['هیچ خدمات درمانی', 'درمان حداقلی', 'درمان پایه', 'درمان استاندارد', 'درمان پیشرفته', 'درمان در سطح جهانی'],
  healthTxt: ['خدمات درمانی عمومی وجود ندارد و سلامت عمومی و امید به زندگی به‌شدت آسیب می‌بیند.', 'خدمات اورژانسی محدود در دسترس است، اما بیماری‌های مزمن و مشکلات درمانی همچنان گسترده‌اند.', 'بیمارستان‌ها و مراکز درمانی فعال هستند و خدمات پایه درمانی در دسترس بخش بزرگی از مردم قرار دارد.', 'بیمارستان‌های مناسب و پزشکان آموزش‌دیده وجود دارند و بیشتر درمان‌های اصلی قابل ارائه هستند.', 'پوشش درمانی گسترده، تجهیزات مناسب و دسترسی بهتر به درمان‌های تخصصی فراهم است.', 'خدمات درمانی پیشرفته و فراگیر، امید به زندگی بالاتر و نیروی کار سالم‌تر ایجاد می‌کند.'],
  welfareName: ['بدون حمایت اجتماعی', 'معیشت حداقلی', 'حمایت پایه', 'حمایت مناسب', 'رفاه گسترده', 'رفاه فوق‌العاده سخاوتمندانه 👑'],
  welfareTxt: ['شبکه حمایت اجتماعی وجود ندارد و بیکاری می‌تواند خانوارها را به‌سرعت وارد فقر کند.', 'حمایت بسیار محدود برای تأمین نیازهای پایه ارائه می‌شود و فشار اقتصادی همچنان بالاست.', 'کمک‌های بیکاری و حمایت‌های پایه از بازنشستگان و خانوارهای آسیب‌پذیر فراهم می‌شود.', 'حمایت‌های اجتماعی گسترده‌تر، مستمری بهتر و کمک‌های معیشتی و مسکن ارائه می‌شود.', 'پوشش اجتماعی گسترده است و دولت بخش قابل‌توجهی از ریسک‌های اقتصادی خانوارها را پوشش می‌دهد.', 'شبکه رفاه اجتماعی بسیار گسترده است و حمایت قوی از خانوارها، بازنشستگان و افراد بیکار فراهم می‌شود.'],
  stageFa: ['پایدار', 'نارضایتی رو به رشد', 'اعتراضات محلی', 'اعتراضات گسترده', 'ناآرامی', 'شورش — سطح ۱', 'شورش — سطح ۲ / جنبش سازمان‌یافته', 'سقوط حکومت'],
  thr: [0, 22, 38, 52, 66, 78, 88],          // social pressure needed to enter stage i …
  supMax: [101, 62, 55, 48, 40, 32, 24],     // … and the support that must be below this (the pressure alone never decides)
  riskFa: [[90, 'ریسک سقوط بسیار بالا'], [75, 'ثبات رژیم در وضعیت بحرانی'], [55, 'حکومت در حال از دست دادن کنترل'], [35, 'بحران سیاسی شدید']],
  ease: 0.14, supportRate: 0.30, pressUp: 0.22, pressDown: 0.15,
  collapseNpc: 0.6,                           // collapse risk of NPCs grows slower: a bad stretch does not empty the world of governments
  respDef: {                                   // government responses: share of GDP, cooldown (months), first stage in which it is offered (max: last stage)
    talk: { fa: 'گفت‌وگو با معترضان', cost: 0.00015, cd: 0, min: 1 }, demands: { fa: 'رسیدگی به مطالبات', cost: 0.0035, cd: 3, min: 2 }, package: { fa: 'پاسخ اقتصادی', cost: 0.007, cd: 6, min: 3 },
    supporters: { fa: 'حمایت از هواداران دولت', cost: 0.0012, cd: 3, min: 2 }, deploy: { fa: 'اعزام نیرو', cost: 0.0012, cd: 2, min: 2, max: 4 }, emergency: { fa: 'اقدامات اضطراری', cost: 0.001, cd: 2, min: 3 },
    limit: { fa: 'کنترل ناآرامی', cost: 0.0018, cd: 2, min: 3 }, martial: { fa: 'حکومت نظامی', cost: 0.004, cd: 12, min: 5 }, armed: { fa: 'سرکوب مسلحانه', cost: 0.003, cd: 12, min: 5 },
    media: { fa: 'حمایت رسانه‌ای حکومت', cost: 0.0015, cd: 2, min: 0 }
  },
  // the name of a response changes with the severity of the protest
  label(id, s) { const d = this.respDef[id]; if (id === 'deploy' && s >= 3) return 'اعزام نیروهای بیشتر'; if (id === 'emergency' && s >= 5) return 'اقدامات اضطراری گسترده'; if (id === 'limit' && s >= 5) return 'کنترل شدید ناآرامی'; return d.fa; },
  payments: { small: { fa: 'کوچک', share: 0.003, gain: 1.6 }, medium: { fa: 'متوسط', share: 0.008, gain: 2.8 }, large: { fa: 'بزرگ', share: 0.016, gain: 4.0 } },     // «یارانه نقدی»
  subsidyDesc: 'پرداخت مستقیم به خانوارها برای کاهش فشار اقتصادی و افزایش حمایت عمومی.',
  mediaDesc: 'دولت با صرف منابع، تلاش می‌کند حمایت عمومی و اعتماد به سیاست‌های خود را افزایش دهد.'
};
const gclamp = (v, a, b) => Math.max(a, Math.min(b, v));
const gfa = (v, d = 0) => typeof fa === 'function' ? fa(v, d) : String(Number(v).toFixed(d));

const Gov = {
  /* ---------------- state ---------------- */
  mo() { const d = (typeof gameState !== 'undefined' && gameState && gameState.gameDate) || new Date(); return d.getUTCFullYear() * 12 + d.getUTCMonth(); },
  hash(id, salt = 0) { return GovData.jitter(id, salt) * 0.5 + 0.5; },                           // stable value in [0, 1]
  hashM(id, salt = 0) { return GovData.jitter(id, salt + this.mo() * 7) * 0.5 + 0.5; },         // changes with the month, deterministic
  gdppc: c => GovData.gdppc(c),
  shortage(eco) { const R = eco.resources; return R && R.food && R.electricity ? Math.max(R.food.shortage || 0, R.electricity.shortage || 0) : 0; },
  // creates the state of a country the first time it is needed (new games, NPCs, saves of older versions). Values come from the dataset, never one number for all.
  ensure(c, eco) {
    if (!eco || !eco.enabled || !c || c.gdp == null || !eco.resources || !eco.taxes) return null;
    let g = eco.gov;
    if (g && g.v === 1) { if (g.media == null) g.media = 0; return g; }
    const d = GovData.initial(c), svcBase = ECON.base.spendRatio * 100 * (ECON.spendShares.services + ECON.spendShares.welfare);
    g = eco.gov = Object.assign({ v: 1, ideology: d.ideology, health: d.health, welfare: d.welfare, h0: d.health, w0: d.welfare, hEff: d.health, wEff: d.welfare, security: d.security, sec0: d.security,
      support: 55, pressure: 0, stage: 0, stageSteps: 0, pSteps: 0, spread: 0, repr: 0, polar: 0, off: 0, damp: 0, rebound: 0, poverty: 40, media: 0, collapse: 0, c6: 0, protesters: 0, trans: 0, risk: 0,
      fx: { growth: 0, growthBonus: 0, income: 0, invest: 0, pop: 0 }, satFx: 0, act: {}, sh: [], lost: 0, terms: {}, cool: 0, ideoAt: null, nCol: 0 }, g || {});
    // spending split: the health and welfare of the start are carved out of the regular budget, so the total spending of the start does not change
    const hw = g.h0 + g.w0, rest = svcBase - hw;
    g.svcPct = Math.max(0.5, rest); g.otherCut = Math.max(0, 0.5 - rest);
    g.poverty = this.povertyTarget(c, eco, g);
    const s = this.supportTarget(c, eco, g); g.support = s.v; g.terms = s.t;
    const P = this.pressureTarget(c, eco, g, g.support); g.pressure = 0.55 * P;
    g.stage = Math.min(2, this.stageFor(g, g.support, 0)); g.stageSteps = 1; g.sh = [g.support];
    return g;
  },

  /* ---------------- the hidden formulas ---------------- */
  povertyTarget(c, eco, g) {
    const pc = this.gdppc(c) || 3000, u = c.unemployment ?? 6, infl = c.inflation ?? 3;
    return gclamp(75 - 27 * Math.log10(Math.max(pc, 150) / 500) - 3 * (g.wEff - 1.2) + 1.2 * (u - 6) + 0.5 * Math.max(0, infl - 5) + 10 * this.shortage(eco), 3, 95);
  },
  // v0.14: what the society needs from public health / welfare (the real conditions move the reference). A level of spending is neither good nor bad in itself:
  // «Standard» is balanced for an average economy, falls short when poverty, unemployment, inflation or shortages are high, and is more than enough when they are low.
  needs(c, eco, g) {
    const u = c.unemployment ?? 6, infl = c.inflation ?? 3, pov = g.poverty ?? 40, sh = this.shortage(eco);
    return { h: gclamp(2.2 + 0.025 * (pov - 40) + 0.05 * Math.max(0, infl - 4) + 0.07 * Math.max(0, u - 6) + 1.0 * sh, 1.0, 4.4), w: gclamp(1.9 + 0.03 * (pov - 40) + 0.05 * Math.max(0, u - 6) + 0.04 * Math.max(0, infl - 4), 0.8, 4.0) };
  },
  atWar(id) { try { return typeof Dip !== 'undefined' && gameState && gameState.dip && Dip.warsOf(id).length > 0; } catch (e) { return false; } },
  supportTarget(c, eco, g) {
    const I = GOV_IDEO[g.ideology] || GOV_IDEO.LD, pc = this.gdppc(c) || 3000, sat = (eco.satisfaction ?? 60) - (g.satFx || 0), t = {};
    t.mood = 22 + 0.48 * sat;                                                                                   // everything the satisfaction already knows
    const nd = this.needs(c, eco, g);        // v0.14: the reference level moves with the needs of the society (for an average economy it is the old 1.5 / 1.8)
    t.welfare = gclamp((g.wEff - 1.5 * nd.w / 1.9) * 2.4 * I.wel, -4.5, 9.5);
    t.health = gclamp((g.hEff - 1.8 * nd.h / 2.2) * 2.2 * (0.85 + 0.15 * I.wel), -4.5, 8.5);
    t.income = gclamp(4.2 * Math.log10(Math.max(pc, 150) / 8000), -7, 7);
    t.poverty = -gclamp(0.16 * Math.max(0, g.poverty - 25) * (1.35 - 0.35 * I.mkt), 0, 10);
    t.debt = -gclamp(9 * Math.max(0, eco.debt / c.gdp - 1.0), 0, 5);
    t.legit = I.legit * gclamp((sat - 45) / 30, 0, 1) * (g.trans > 0 ? 0.3 : 1);                                  // tradition counts only while conditions are acceptable
    t.order = gclamp((g.security - 50) * 0.05, -2.5, 2.5);
    t.rally = this.atWar(c.id) ? I.rally * gclamp(1 - ((eco.war && eco.war.sat) || 0) / 8, 0, 1) : 0;            // a country under attack closes ranks, until the damage is felt
    t.repr = -gclamp(g.repr, 0, 14);
    t.protest = -gclamp(0.45 * g.pSteps, 0, 9) * (0.6 + 0.4 * g.spread);
    t.media = gclamp(g.media, 0, 3);                                                                       // media support: a small, fading term that cannot hide real problems
    t.offset = gclamp(g.off, -14, 9);
    t.trans = g.trans > 0 ? -5 : 0;
    let v = 0; for (const k in t) v += t[k];
    return { v: gclamp(v, 0, 100), t };
  },
  pressureTarget(c, eco, g, support) {
    const I = GOV_IDEO[g.ideology] || GOV_IDEO.LD;
    let P = 1.45 * Math.max(0, 62 - support) * I.tol;
    P += 0.10 * Math.max(0, g.poverty - 35) + 6 * this.shortage(eco) + (eco.cb && eco.cb.score < 61 ? 6 : 0) + 0.5 * Math.max(0, (eco.war && eco.war.sat) || 0) + 0.8 * Math.max(0, -(c.economicGrowth || 0));
    P += 0.25 * g.polar - 0.12 * (g.security - 50);
    return gclamp(P, 0, 100);
  },
  stageFor(g, support, cur) {                                  // highest stage the numbers allow (used for the start only)
    let s = 0; for (let i = 1; i <= 6; i++) if (g.pressure >= GOV.thr[i] && support < GOV.supMax[i]) s = i; return s;
  },

  /* ---------------- one step of a country (the player and the NPCs) ---------------- */
  step(n, months) {
    const c = n.c, eco = n.eco, g = this.ensure(c, eco); if (!g) return;
    const k = Math.max(1, months / ECON.stepMonths), id = c.id, I = GOV_IDEO[g.ideology] || GOV_IDEO.LD, isP = !!n.isPlayer;
    // 1. health / welfare effects arrive gradually
    g.hEff += (g.health - g.hEff) * (1 - Math.pow(1 - GOV.ease, k)); g.wEff += (g.welfare - g.wEff) * (1 - Math.pow(1 - GOV.ease, k));
    const dh = g.hEff - g.h0, dw = g.wEff - g.w0;
    g.fx.growthBonus = gclamp(0.09 * dh + 0.07 * dw, -0.7, 0.9);                        // productivity of a healthier, better protected workforce (points of growth / yr)
    g.fx.pop = gclamp(0.05 * dh + 0.02 * dw, -0.4, 0.4);                                // life expectancy → population growth (points / yr)
    const nd = this.needs(c, eco, g); if (g.nh0 == null) { g.nh0 = nd.h; g.nw0 = nd.w; }
    g.nh = (g.nh == null ? nd.h : g.nh + (nd.h - g.nh) * 0.3); g.nw = (g.nw == null ? nd.w : g.nw + (nd.w - g.nw) * 0.3);
    const polSat = gclamp(2.2 * dw + 1.8 * dh - 1.6 * (g.nh - g.nh0) - 1.4 * (g.nw - g.nw0), -9, 8);      // v0.14: services that stay the same while the needs grow (or shrink) matter
    // 2. decay of the temporary things
    g.off *= Math.pow(0.7, k); g.media *= Math.pow(0.8, k); g.repr *= Math.pow(0.88, k); g.damp *= Math.pow(0.7, k); g.polar *= Math.pow(0.93, k); g.rebound *= Math.pow(0.6, k);
    if (g.trans > 0) g.trans = Math.max(0, g.trans - k);
    // 3. poverty, support, pressure
    g.poverty += (this.povertyTarget(c, eco, g) - g.poverty) * 0.25;
    const S = this.supportTarget(c, eco, g); g.terms = S.t;
    g.support += (S.v - g.support) * (1 - Math.pow(1 - GOV.supportRate, k));
    g.sh = [...(g.sh || []), g.support].slice(-4);
    const P = this.pressureTarget(c, eco, g, g.support) + g.rebound * 0.35 * 3;
    g.pressure += (P - g.pressure) * (P > g.pressure ? GOV.pressUp : GOV.pressDown);
    g.pressure = gclamp(g.pressure, 0, 100);
    // 4. stage: one step at a time, only when the pressure AND the support agree; leaving a stage needs the pressure to fall clearly below it
    const old = g.stage; let s = g.stage;
    if (s < 6 && g.pressure >= GOV.thr[s + 1] && g.support < GOV.supMax[s + 1] && g.stageSteps >= (s + 1 >= 5 ? 2 : 1)) s++;
    else if (s > 0 && g.pressure < GOV.thr[s] - 8) s--;
    g.stageSteps = s === g.stage ? g.stageSteps + 1 : 1; g.stage = s;
    g.pSteps = s >= 2 ? g.pSteps + 1 : Math.max(0, g.pSteps - 1);
    // 5. protest population and what it does to the country
    const spreadT = [0, 0, 0.28, 0.55, 0.8, 0.95, 1][s]; g.spread += (spreadT - g.spread) * 0.35;
    const share = s >= 2 ? gclamp(0.00025 * Math.exp((g.pressure - 30) / 9.5), 0, 0.08) : 0;
    g.protesters = c.population * share * (0.35 + 0.65 * g.spread) * (1 - gclamp(g.damp, 0, 0.8));                  // millions
    const w = [0, 0.02, 0.12, 0.38, 0.75, 1.25, 1.9][s], dur = Math.pow(Math.min(1, g.pSteps / 5), 0.8);
    const eff = w * (0.25 + 0.75 * dur) * (0.4 + 0.6 * g.spread) * (1 - 0.5 * gclamp(g.damp, 0, 0.8));                 // short protests barely touch the economy; long ones do
    g.fx.growth = gclamp((s >= 5 ? 1.8 : 0.9) * eff, 0, 3.4); /* riots hit growth about twice as hard as ordinary protests */ g.fx.income = gclamp(0.03 * eff, 0, 0.06); g.fx.invest = gclamp(7 * eff + (g.fxTemp || 0), 0, 30); g.fxTemp = (g.fxTemp || 0) * 0.6;
    g.satFx = polSat - 4.2 * eff;
    if (s >= 2) g.security = Math.max(5, g.security - 1.6 * eff); else g.security = Math.min(g.sec0, g.security + 1.2 * k);
    if (eff > 0.25 && eco.cb && typeof CentralBank !== 'undefined') CentralBank.addShock(eco, { pts: -(0.8 + 2.6 * eff), steps: 2, reason: 'ناآرامی داخلی' });
    if (s >= 4 && eco.projects && eco.projects.length) eco.projects.slice(0, 2).forEach(p => { p.left += Math.min(1, eff); });      // construction is disrupted
    if (s >= 5) { c.gdp *= 1 - gclamp(0.006 * eff, 0, 0.012); this.riotDamage(n, eff); }       // severe riots damage the economy itself (up to about 1 % of GDP per step)
    // 6. v0.14: collapse risk follows the TREND of the real situation (economy, inflation, unemployment, welfare, support, protests, treasury, results of the government's measures).
    // Reaching the last stage never topples a government by itself: the risk meter rises while things get worse and falls while they improve; the fall itself is a probabilistic outcome.
    const scale = isP ? 1 : GOV.collapseNpc;
    const tr = this.trend(n, g); g.trendNow = tr;
    if (s >= 5) {
      const up = 1.2 + (s === 6 ? 1.5 : 0) + 8 * Math.max(0, tr) + 0.04 * Math.max(0, 60 - g.security) + ((c.economicGrowth || 0) < -3 ? 1.5 : 0) + 0.05 * Math.max(0, 25 - g.support), down = 10 * Math.max(0, -tr);
      g.collapse = gclamp(g.collapse + up * scale - down, 0, 100);
    } else if (s >= 3) g.collapse = gclamp(g.collapse - 1.5 + 3 * tr, 0, 100); else g.collapse = Math.max(0, g.collapse - 8);
    g.c6 = s === 6 ? g.c6 + 1 : 0;
    // 7. NPC governments try to save themselves
    if (!isP) this.npcDecide(n, I);
    // 8. news
    this.news(n, old, s);
    if (s === 6 && g.c6 >= 1 && g.collapse > 60) { const p = 0.30 * Math.pow(gclamp((g.collapse - 60) / 40, 0, 1), 1.3) * scale; g.pCol = p; if (this.hashM(id, 9) < p) this.collapseNow(n); } else g.pCol = 0;       // probability per step, deterministic by month
  },

  // −1 … +1: > 0 = the situation is getting worse (the collapse risk rises), < 0 = it is improving (the risk falls). History: the last 5 steps of this government.
  trend(n, g) {
    const c = n.c, eco = n.eco, lb = eco.lastBudget, mon = lb && lb.months ? lb.spending / lb.months : 0, cov = mon > 0 && n.t != null ? n.t / mon : 3;
    const h = g.hist = g.hist || [];
    const r1 = v => Math.round(v * 10) / 10; h.push({ s: r1(g.support), p: r1(g.pressure), gr: r1(c.economicGrowth ?? 0), inf: r1(c.inflation ?? 0), u: r1(c.unemployment ?? 5.5), w: r1(g.wEff + g.hEff), pr: Math.round(g.protesters || 0) }); if (h.length > 5) h.shift();
    if (h.length < 3) return 0;
    const cur = h[h.length - 1], ref = h[0], cl = (v) => gclamp(v, -1, 1);
    const dPr = ref.pr > 0 ? cl((cur.pr - ref.pr) / ref.pr / 0.5) : 0;
    const sc = -0.28 * cl((cur.s - ref.s) / 6) + 0.28 * cl((cur.p - ref.p) / 8) - 0.14 * cl((cur.gr - ref.gr) / 2) + 0.10 * cl((cur.inf - ref.inf) / 4) + 0.10 * cl((cur.u - ref.u) / 2)
      - 0.08 * cl((cur.w - ref.w) / 1.2) + 0.08 * dPr + (cov < 1 ? 0.12 : cov > 4 ? -0.06 : 0) + 0.12 * gclamp((25 - cur.s) / 25, -0.5, 1);
    return gclamp(sc, -1, 1);
  },
  // Severe riots can damage buildings and military equipment — rarely, and more often when the riots are strong and long
  riotDamage(n, eff) {
    const c = n.c, eco = n.eco, g = eco.gov, id = c.id;
    if (this.hashM(id, 3) >= gclamp(0.10 * eff, 0, 0.25)) return;
    const pick = Math.floor(this.hashM(id, 4) * 4); let what = null;
    if (pick === 0) { const ks = Object.keys(eco.built || {}).filter(k => eco.built[k] > 1 && !['radar', 'missilesilo'].includes(k)); if (ks.length) { const kk = ks[Math.floor(this.hashM(id, 5) * ks.length)]; eco.built[kk]--; what = 'بخشی از زیرساخت و ساختمان‌ها'; } }
    else if (pick === 1 && eco.mil && eco.mil.stock) { let any = false; Object.keys(eco.mil.stock).forEach(kk => { const v = eco.mil.stock[kk]; if (v > 1) { eco.mil.stock[kk] = Math.floor(v * 0.96); any = true; } }); if (any) what = 'بخشی از ذخایر موشکی'; }
    else if (pick === 2 && eco.mil && eco.mil.def && eco.mil.def.systems > 1) { eco.mil.def.systems--; what = 'یک سامانه پدافندی'; }
    else if (eco.mil && eco.built && eco.built.radar > 1) { eco.built.radar--; what = 'یک تأسیسات نظامی'; }
    if (what) { g.lost = (g.lost || 0) + 1; g.lastLoss = what; }
  },

  /* ---------------- actions (the player's menu and the NPC's decisions use the same code) ---------------- */
  recent(g, id) { const a = g.act[id]; if (!a) return 0; return a.n * Math.pow(0.5, (this.mo() - a.at) / 6); },
  ctxEff(id, stage) {          // how well a response fits the situation
    const T = { talk: [1, 1, 1, 0.7, 0.45, 0.15, 0.1], demands: [1, 1, 1, 0.85, 0.6, 0.3, 0.2], package: [1, 1, 1, 0.9, 0.7, 0.4, 0.3], supporters: [1, 1, 1, 0.9, 0.8, 0.5, 0.4], emergency: [1, 1, 0.8, 1, 1, 0.9, 0.8], limit: [1, 1, 0.8, 0.9, 1, 0.9, 0.7], deploy: [0, 0.8, 1, 0.8, 0.55, 0.3, 0.2], media: [1, 1, 0.9, 0.7, 0.5, 0.3, 0.2], martial: [0, 0, 0, 0.6, 0.8, 1, 1], armed: [0, 0, 0, 0, 0.5, 0.9, 1] };
    return (T[id] || [1])[Math.min(stage, 6)] ?? 1;
  },
  // The menu: text and availability depend on the situation
  options(n) {
    const g = this.ensure(n.c, n.eco); if (!g) return [];
    const I = GOV_IDEO[g.ideology], s = g.stage, gdp = n.c.gdp, out = [];
    const D = {
      talk: [s <= 2 ? 'گفت‌وگو با نمایندگان معترضان و پذیرفتن بخشی از مطالبات؛ تنش را کم می‌کند و هزینه‌ی اقتصادی ناچیز دارد.' : s <= 4 ? 'گفت‌وگو با معترضان هنوز ممکن است، اما با گسترش اعتراضات اثر آن کم شده است.' : 'در شرایط فعلی، مذاکره به‌تنهایی برای بازگرداندن کنترل کافی نیست.'],
      demands: [s <= 3 ? 'اجرای بخشی از خواسته‌های اقتصادی و اجتماعی معترضان؛ هزینه از خزانه، فشار را کم و حمایت را بیشتر می‌کند.' : 'بخشی از مطالبات اجرا می‌شود، اما در این سطح از ناآرامی اثر آن محدودتر است.'],
      package: ['کمک مالی و اقتصادی به خانوارها؛ فشار کوتاه‌مدت را کم می‌کند، اما تکرار آن اثر کمتری دارد.'],
      supporters: ['تقویت پایگاه اجتماعی حکومت برای جلوگیری از گسترش اعتراضات؛ ممکن است قطبی‌سازی را بیشتر کند.'],
      emergency: ['افزایش آماده‌باش و کنترل برای جلوگیری از گسترش ناآرامی؛ هزینه اقتصادی دارد و استفاده‌ی مکرر از حمایت می‌کاهد.'],
      limit: ['استفاده از ابزارهای امنیتی برای کنترل فعالیت اعتراضی؛ هزینه امنیتی دارد و افراط در آن به حمایت و ثبات آسیب می‌زند.'],
      martial: ['اعمال محدودیت گسترده برای بازگرداندن کنترل در بحران شدید؛ فعالیت اعتراضی را سریع کم می‌کند، اما هزینه اقتصادی و سیاسی بالایی دارد.'],
      armed: ['آخرین و شدیدترین گزینه امنیتی در شورش‌های شدید؛ هزینه بسیار بالا، حمایت و ثبات را به‌شدت کاهش می‌دهد و نارضایتی بلندمدت می‌سازد.'],
      deploy: [s <= 2 ? 'اعزام محدود نیروهای امنیتی به مناطق درگیر برای کنترل اعتراضات و جلوگیری از گسترش آن‌ها.' : 'اعزام نیروهای بیشتر به مناطق درگیر برای مهار گسترش اعتراضات؛ استفاده‌ی بیش از حد از حمایت عمومی می‌کاهد.'],
      media: [GOV.mediaDesc]
    };
    Object.keys(GOV.respDef).forEach(id => {
      const d = GOV.respDef[id], mo = this.mo(), a = g.act[id], left = a && d.cd ? Math.max(0, d.cd - (mo - a.at)) : 0;
      let why = null;
      const show = s >= d.min && (d.max == null || s <= d.max) && !(id === 'armed' && s < 5);       // only what fits the severity is offered
      if (s < d.min || (d.max != null && s > d.max)) why = 'در شرایط فعلی لازم نیست';
      else if (id === 'media' && g.support >= 85) why = 'حمایت عمومی بسیار بالاست';
      else if (left > 0) why = `در دوره‌ی انتظار (${gfa(left)} ماه)`;
      else if (n.t < d.cost * gdp) why = 'خزانه کافی نیست';
      out.push({ id, fa: GOV.label(id, s), show, desc: D[id][0], cost: d.cost * gdp, ok: !why, why, eff: this.ctxEff(id, s) * 1 / (1 + 0.7 * this.recent(g, id)) });
    });
    return out;
  },
  act(n, id, opt = {}) {
    const c = n.c, eco = n.eco, g = this.ensure(c, eco); if (!g) return { ok: false, msg: 'داده‌ی اقتصادی کشور کامل نیست.' };
    const I = GOV_IDEO[g.ideology], s = g.stage, mo = this.mo(), gdp = c.gdp;
    let cost, gain = 0;
    if (id === 'payment') {
      const P = GOV.payments[opt.size || 'small']; if (!P) return { ok: false, msg: 'گزینه نامعتبر است.' };
      const a = g.act.payment; if (a && mo - a.at < 6) return { ok: false, msg: `یارانه نقدی بعدی ${gfa(6 - (mo - a.at))} ماه دیگر ممکن است.` };
      cost = P.share * gdp; gain = P.gain;
      if (n.t < cost) return { ok: false, msg: 'خزانه برای این یارانه نقدی کافی نیست.' };
      const m = 1 / (1 + 0.8 * this.recent(g, 'payment'));
      n.t -= cost; eco.crisisSpend = (eco.crisisSpend || 0) + cost;
      g.off = gclamp(g.off + gain * m, -14, 9); g.pressure = gclamp(g.pressure - gain * 2.2 * m, 0, 100);
      this.mark(g, 'payment'); this.announce(n, 'payment', cost, P.share);
      return { ok: true, cost, msg: `یارانه نقدی ${P.fa} پرداخت شد (${money(cost)}).` };
    }
    const d = GOV.respDef[id]; if (!d) return { ok: false, msg: 'گزینه نامعتبر است.' };
    const o = this.options(n).find(x => x.id === id);
    if (!o.ok) return { ok: false, msg: o.why + '.' };
    cost = d.cost * gdp; const m = o.eff;
    n.t -= cost; eco.crisisSpend = (eco.crisisSpend || 0) + cost;
    const T = I.talk, R = I.repr, S = I.srep;
    if (id === 'talk') { g.pressure -= 5 * m * T; g.off += 1.2 * m * T; }
    else if (id === 'demands') { g.pressure -= 11 * m; g.off += 2.8 * m; g.security = Math.min(100, g.security + 0.5); }
    else if (id === 'package') { g.pressure -= 10 * m; g.off += 1.8 * m; g.rebound += 4; }
    else if (id === 'supporters') { g.spread = Math.max(0, g.spread - 0.12); g.polar += 4; g.pressure -= 3; g.off += 0.6; }
    else if (id === 'deploy') { g.damp += 0.12 * S * m; g.pressure -= 3.5 * S * m; g.repr += 1.2 * R * (1 + this.recent(g, id)); g.off -= 0.35 * R * (1 + this.recent(g, id)); g.security = Math.min(100, g.security + 1); }
    else if (id === 'media') {            // small, gradual and weaker when real conditions are bad: it cannot hide inflation, unemployment, poverty, war or a falling GDP
      const bad = this.drivers(c, eco, g).neg.filter(x => x.m >= 1.2).length, f = Math.max(0.15, 1 - 0.25 * bad - (s >= 4 ? 0.3 : 0) - (g.support < 25 ? 0.2 : 0));
      g.media = Math.min(3, g.media + 2.4 * m * f); g.pressure -= 1.5 * m * f;
    }
    else if (id === 'emergency') { g.security = Math.min(100, g.security + 6); g.pressure -= 4; g.off -= 0.4 * (1 + this.recent(g, id)) * R; }
    else if (id === 'limit') { g.damp += 0.2 * S * m; g.pressure -= 6 * S * m; g.repr += 3 * R; g.off -= 0.8 * R; }
    else if (id === 'martial') { g.damp += 0.5 * S; g.pressure -= 16 * S; g.repr += 10 * R; g.off -= 5 * R; g.fxTemp = (g.fxTemp || 0) + 6; g.polar += 6; g.rebound += 8; }
    else if (id === 'armed') {
      const ov = this.recent(g, 'armed'), e1 = 1 / (1 + 0.9 * ov);       // repeated use works less and less …
      g.damp += 0.55 * S * e1; g.pressure -= 22 * S * e1; g.repr += 18 * R * (1 + ov); g.off -= 10 * R * (1 + ov); g.polar += 10 * (1 + ov); g.security = Math.max(5, g.security - 5); g.rebound += 14 * (1 + ov); c.gdp *= 0.997;
      if (ov > 0.55) g.pressure += 7 * ov;                                        // … and past a point it makes the crisis worse
      g.cas = (g.cas || 0) + c.population * 0.0004 * (0.5 + g.spread) * (1 + ov);       // casualties (millions): they feed the long-term resentment through «repr»
      eco.milSpend = (eco.milSpend || 0) + 0.5 * cost; eco.crisisSpend = Math.max(0, (eco.crisisSpend || 0) - 0.5 * cost);      // half of the cost is a military (ammunition, deployment) cost
      if (eco.mil && eco.mil.def) eco.mil.def.ammo = Math.max(0, Math.round(eco.mil.def.ammo * 0.97));
    }
    g.pressure = gclamp(g.pressure, 0, 100); g.off = gclamp(g.off, -14, 9);
    this.mark(g, id); this.announce(n, id, cost, d.cost);
    return { ok: true, cost, msg: `«${GOV.label(id, s)}» اجرا شد (${money(cost)}).` };
  },
  mark(g, id) { const mo = this.mo(), a = g.act[id]; g.act[id] = { at: mo, n: (a ? a.n * Math.pow(0.5, (mo - a.at) / 6) : 0) + 1 }; },
  setLevel(n, kind, level) {          // health / welfare policy: spending changes at once (Treasury), the effects arrive over the following periods
    const g = this.ensure(n.c, n.eco); if (!g) return { ok: false, msg: 'داده‌ی اقتصادی کشور کامل نیست.' };
    const before = g[kind]; g[kind] = level;
    if (!n.isPlayer && Math.abs(level - before) >= 0.5) this.announce(n, kind, 0, level - before);
    return { ok: true, before };
  },
  changeIdeology(n, code) {
    const g = this.ensure(n.c, n.eco); if (!g) return { ok: false, msg: 'داده‌ی اقتصادی کشور کامل نیست.' };
    if (!GOV_IDEO[code] || code === g.ideology) return { ok: false, msg: 'ایدئولوژی انتخاب‌شده با وضعیت فعلی یکی است.' };
    const mo = this.mo(); if (g.ideoAt != null && mo - g.ideoAt < 24) return { ok: false, msg: `تغییر بعدی ایدئولوژی ${gfa(24 - (mo - g.ideoAt))} ماه دیگر ممکن است.` };
    const cost = 0.004 * n.c.gdp; if (n.t < cost) return { ok: false, msg: 'خزانه برای هزینه‌ی گذار سیاسی کافی نیست.' };
    n.t -= cost; n.eco.crisisSpend = (n.eco.crisisSpend || 0) + cost;
    g.ideology = code; g.ideoAt = mo; g.trans = 6; g.pressure = gclamp(g.pressure + 8, 0, 100); g.off = gclamp(g.off - 4, -14, 9);
    this.announce(n, 'ideology', cost, code);
    return { ok: true, cost, msg: `ایدئولوژی حکومت به «${GOV_IDEO[code].fa}» تغییر کرد؛ دوره‌ی گذار ${gfa(6)} ماه اثر موقت بر حمایت و ثبات دارد.` };
  },

  /* ---------------- NPC decisions: from the situation, not from dice ---------------- */
  npcDecide(n, I) {
    const c = n.c, eco = n.eco, g = eco.gov, s = g.stage, gdp = c.gdp;
    if (g.cool > 0) { g.cool--; return; }
    if (!(s >= 1 || g.support < 46)) return;
    const lb = eco.lastBudget, afford = a => n.t - a >= 0.4 * Economy.floor(eco), debtOK = eco.debt / gdp < WORLD.maxDebtRatio, deficitOK = !lb || lb.balance > -0.12 * lb.revenue;
    const need = Math.max(0, 55 - g.support), cand = [];
    const ok = id => this.options(n).find(x => x.id === id).ok;
    cand.push(['welfare', (g.welfare < 4.5 && debtOK && deficitOK ? (0.030 * need + 0.008 * Math.max(0, g.poverty - 40) + 0.3 * (I.wel - 1) + (s >= 2 ? 0.25 : 0)) * (g.welfare < 1.2 ? 1.25 : 0.8) : 0)]);
    cand.push(['health', (g.health < 5 && debtOK && deficitOK ? (0.026 * need + 0.006 * Math.max(0, g.poverty - 40) + (s >= 2 ? 0.2 : 0)) * (g.health < 1.5 ? 1.25 : 0.8) : 0)]);
    cand.push(['payment', s >= 2 && g.support < 46 && afford(GOV.payments.small.share * gdp * 2) ? 0.35 + 0.02 * need + 0.1 * (s - 2) : 0]);
    cand.push(['talk', s >= 1 && s <= 3 && ok('talk') ? 0.30 + 0.25 * (I.talk - 1) : 0]);
    cand.push(['demands', s >= 2 && s <= 4 && ok('demands') ? 0.40 + 0.2 * (I.talk - 1) + 0.01 * (g.pressure - 40) : 0]);
    cand.push(['package', s >= 3 && ok('package') ? 0.38 : 0]);
    cand.push(['supporters', s >= 2 && (I.srep > 1.05 || I.repr < 0.8) && ok('supporters') ? 0.34 : 0]);
    cand.push(['deploy', s >= 2 && s <= 4 && (I.srep > 1.05 || I.repr < 1.0) && ok('deploy') ? 0.38 + 0.01 * (g.pressure - 40) : 0]);
    cand.push(['media', I.srep >= 1.0 && g.support < 52 && s <= 3 && ok('media') ? 0.30 : 0]);
    cand.push(['emergency', s >= 3 && I.repr < 1.0 && ok('emergency') ? 0.36 : 0]);
    cand.push(['limit', s >= 4 && I.repr < 1.2 && ok('limit') ? 0.40 + 0.2 * (1 - I.repr) : 0]);
    cand.push(['martial', s >= 5 && I.srep >= 1.1 && g.collapse > 55 && ok('martial') ? 0.55 : 0]);
    cand.push(['armed', s >= 5 && I.srep >= 1.2 && g.collapse > 62 && ok('armed') ? 0.5 : 0]);
    cand.push(['tax', g.support < 46 && (c.inflation ?? 0) < 12 && eco.taxes.citizen > ECON.baseTax.citizen - 4 && deficitOK && debtOK ? 0.22 + 0.01 * need : 0]);
    cand.sort((a, b) => (b[1] + 0.05 * this.hashM(c.id, b[0].length) ) - (a[1] + 0.05 * this.hashM(c.id, a[0].length)));
    const [id, sc] = cand[0]; if (!(sc >= 0.35)) return;
    if (id === 'welfare') { const up = GOV.welfare.find(l => l > g.welfare + 0.05) ?? g.welfare; if (up > g.welfare) this.setLevel(n, 'welfare', Math.min(up, g.welfare + 1.3)); }
    else if (id === 'health') { const up = GOV.health.find(l => l > g.health + 0.05) ?? g.health; if (up > g.health) this.setLevel(n, 'health', Math.min(up, g.health + 1.6)); }
    else if (id === 'payment') this.act(n, 'payment', { size: need > 18 ? 'medium' : 'small' });
    else if (id === 'tax') { eco.taxes.citizen = Math.max(ECON.baseTax.citizen - 4, eco.taxes.citizen - 2); this.announce(n, 'tax', 0, -2); }
    else this.act(n, id);
    g.cool = 1;
  },

  /* ---------------- collapse ---------------- */
  collapseNow(n) {
    const c = n.c, eco = n.eco, g = eco.gov, id = c.id, nm = c.nameFa;
    g.nCol = (g.nCol || 0) + 1;
    if (n.isPlayer) {
      gameState.over = { type: 'collapse', date: gameState.gameDate.toISOString(), country: id };
      this.say(n, 'gov_collapse', `حکومت ${nm} سقوط کرد؛ کنترل نهادهای اصلی از دست رفت و ساختار سیاسی کشور فروپاشید.`, 3, `حکومت ${nm} سقوط کرد`);
      return;
    }
    // an NPC regime is replaced: new ideology (from the plausible ones), the crisis is reset, a hard transition follows
    const opts = ['LD', 'AU', 'MI', 'NA', 'SO', 'CO', 'TR', 'TH'], old = g.ideology, pick = opts.filter(o => o !== old)[Math.floor(this.hashM(id, 11) * (opts.length - 1))];
    g.ideology = pick; g.ideoAt = this.mo(); g.trans = 8; g.support = 40; g.pressure = 32; g.stage = 1; g.stageSteps = 1; g.pSteps = 0; g.collapse = 0; g.c6 = 0; g.repr = 0; g.damp = 0; g.off = -3; g.spread = 0.2; g.security = Math.max(g.security, 40);
    c.gdp *= 0.97;
    this.say(n, 'gov_collapse', `حکومت ${nm} سقوط کرد و قدرت به ساختار سیاسی جدید با گرایش «${GOV_IDEO[pick].fa}» منتقل شد؛ دوره‌ی گذار ناپایدار آغاز شده است.`, 3, `حکومت ${nm} سقوط کرد`);
  },

  /* ---------------- news (only for events that matter) ---------------- */
  say(n, kind, text, lvl, ticker) {
    if (typeof Live === 'undefined' || typeof Sim === 'undefined' || !gameState || !gameState.live) return;
    const id = n.c.id; Live.say(gameState, text, '🏛 داخلی', { kind, lvl, parties: [id], key: `${kind}:${id}:${Live.mo(gameState)}`, ticker: ticker || text });
  },
  rankLvl(n, base) { const rk = typeof Live !== 'undefined' ? Live.rankOf(gameState, n.c.id) : 999, p = n.isPlayer; return p ? Math.max(base, 2) : rk <= LIVE.major ? base : rk <= LIVE.mid ? Math.max(1, base - 1) : Math.max(1, base - 2); },
  cause(n) { const x = this.drivers(n.c, n.eco, n.eco.gov).neg[0]; return x ? ` علت اصلی: ${x.t}.` : ''; },
  news(n, old, s) {
    const c = n.c, g = n.eco.gov, nm = c.nameFa, L = typeof Live !== 'undefined' ? Live : null; if (!L || !gameState.live) return;
    const cool = (k, m) => L.cooled(gameState, `gov:${k}:${c.id}`, m);
    if (s > old) {
      if (s === 3 && cool('wide', 12)) this.say(n, 'protest', `اعتراضات در ${nm} به بیشتر مناطق کشور گسترش یافته است؛ شمار معترضان حدود ${this.fmtPeople(g.protesters)} برآورد می‌شود.${this.cause(n)}`, this.rankLvl(n, 2), `اعتراضات گسترده در ${nm}`);
      else if (s === 4 && cool('unrest', 12)) this.say(n, 'protest', `ناآرامی در ${nm} ادامه دارد و کنترل محلی در چند شهر دشوار شده است.${this.cause(n)}`, this.rankLvl(n, 2), `ناآرامی در ${nm} ادامه دارد`);
      else if (s === 5 && cool('riot', 12)) this.say(n, 'riot', `اعتراضات در ${nm} به شورش تبدیل شد؛ فعالیت اعتراضی حدود ${this.fmtPeople(g.protesters)} نفر برآورد می‌شود و کنترل دولت تضعیف شده است.${this.cause(n)}`, this.rankLvl(n, 3), `شورش در ${nm}`);
      else if (s === 6 && cool('org', 12)) this.say(n, 'riot', `شورش‌ها در ${nm} سازمان‌یافته‌تر شده و کنترل دولت به‌شدت تضعیف شده است.`, this.rankLvl(n, 3), `بحران سیاسی شدید در ${nm}`);
    }
    // collapse warnings: several stages before the end
    const prev = g.warnLevel || 0; let cur = 0;
    GOV.riskFa.slice().reverse().forEach((r, i) => { if (g.collapse >= r[0] - 0) cur = i + 1; });
    if (cur > prev && (n.isPlayer || cur >= 3) && cool('warn' + cur, 6)) { const label = GOV.riskFa.slice().reverse()[cur - 1][1]; this.say(n, 'gov_warning', `${label} در ${nm}؛ ${g.stage >= 5 ? 'شورش‌ها ادامه دارد و ' : ''}حمایت عمومی بسیار پایین است.`, this.rankLvl(n, cur >= 3 ? 3 : 2), `${label}: ${nm}`); }
    g.warnLevel = cur;
  },
  // government decisions that are worth a headline
  announce(n, id, cost, v) {
    const c = n.c, nm = c.nameFa, rk = typeof Live !== 'undefined' ? Live.rankOf(gameState, c.id) : 999;
    if (!gameState.live) return;
    const cool = (k, m) => Live.cooled(gameState, `gov:${k}:${c.id}`, m);
    // headlines only for decisions that matter to the world: the player, the 40 largest economies, or the hardest measures; at most 2 minor ones per step in the whole world
    const hard = id === 'martial' || id === 'armed' || id === 'ideology', mo = Live.mo(gameState);
    if (!n.isPlayer && !hard && rk > LIVE.mid) return;
    if (!hard) { if (this._am !== mo) { this._am = mo; this._an = 0; } if (this._an >= 2) return; this._an++; }
    if (id === 'payment' && v >= GOV.payments.medium.share && cool('pay', 12)) this.say(n, 'gov_response', `دولت ${nm} یارانه نقدی به ارزش ${money(cost)} را برای کاهش فشار بر خانوارها اعلام کرد.`, this.rankLvl(n, 2));
    else if (id === 'package' && cool('pkg', 12)) this.say(n, 'gov_response', `دولت ${nm} بسته‌ی اقتصادی اضطراری برای کاهش فشار اجتماعی اعلام کرد.`, this.rankLvl(n, 1));
    else if (id === 'martial' && cool('martial', 12)) this.say(n, 'gov_response', `دولت ${nm} در پی گسترش ناآرامی‌ها حکومت نظامی اعلام کرد.`, this.rankLvl(n, 3));
    else if (id === 'armed' && cool('armed', 12)) this.say(n, 'gov_response', `دولت ${nm} برای مهار شورش‌ها به شدیدترین ابزارهای امنیتی متوسل شد.`, this.rankLvl(n, 3));
    else if (id === 'emergency' && cool('emg', 12)) this.say(n, 'gov_response', `دولت ${nm} سطح آماده‌باش و کنترل را برای جلوگیری از گسترش ناآرامی بالا برد.`, this.rankLvl(n, 1));
    else if ((id === 'welfare' || id === 'health') && v >= 0.5 && rk <= LIVE.mid && cool('reform' + id, 24)) this.say(n, 'gov_reform', `${nm} ${id === 'welfare' ? 'بودجه‌ی رفاه اجتماعی' : 'بودجه‌ی بهداشت و درمان'} را افزایش داد؛ دولت از این اصلاحات برای کاهش نارضایتی استفاده می‌کند.`, this.rankLvl(n, 1));
    else if (id === 'ideology' && cool('ideo', 24)) this.say(n, 'gov_reform', `دولت ${nm} جهت‌گیری سیاسی خود را به «${GOV_IDEO[v].fa}» تغییر داد.`, this.rankLvl(n, 2));
    else if (id === 'tax' && rk <= LIVE.mid && cool('tax', 24)) this.say(n, 'gov_reform', `دولت ${nm} برای کاهش فشار بر خانوارها مالیات شهروندان را کاهش داد.`, this.rankLvl(n, 1));
  },

  /* ---------------- texts made from the REAL causes in the country's data ---------------- */
  fmtPeople(m) { return m >= 1 ? `${gfa(m, m < 10 ? 1 : 0)} میلیون` : `${gfa(Math.max(1, Math.round(m * 1000)), 0)} هزار`; },
  // Real drivers (only what is true in this country's data), strongest first
  drivers(c, eco, g) {
    const pc = this.gdppc(c) || 3000, infl = c.inflation ?? 0, u = c.unemployment ?? 6, gr = c.economicGrowth ?? 0, neg = [], pos = [], sh = this.shortage(eco);
    const N = (id, m, t) => neg.push({ id, m, t }), P = (id, m, t) => pos.push({ id, m, t });
    if (infl >= 7) N('inflation', 0.7 + Math.min(1, (infl - 4) / 16), infl >= 15 ? 'تورم شدید' : 'تورم بالا');
    if (u >= 8) N('unemployment', 0.5 + Math.min(1, (u - 6) / 10), 'بیکاری بالا');
    if (g.poverty >= 50) N('poverty', 0.6 + (g.poverty - 50) / 60, pc < 3500 ? 'پایین بودن درآمد خانوارها' : 'گسترش فقر');
    if (g.welfare < 0.9) N('welfare', 0.5 + (0.9 - g.welfare) / 1.2, 'ضعف حمایت‌های اجتماعی');
    if (g.health < 1.0) N('health', 0.45 + (1.0 - g.health) / 1.5, 'ضعف خدمات درمانی');
    if (eco.debt / c.gdp >= 1.1) N('debt', 0.4 + Math.min(0.6, eco.debt / c.gdp - 1.1), 'فشار بدهی دولت');
    if (sh > 0.05) N('shortage', 0.8 + sh, 'کمبود کالاها و خدمات اساسی');
    if ((eco.war && eco.war.sat) >= 3) N('war', 0.7 + eco.war.sat / 10, 'خسارت‌ها و فشار جنگ');
    if (eco.cb && eco.cb.score < 61) N('fx', 0.6, 'ضعف ارزش پول ملی');
    if (gr < -1) N('gdp', 0.5 + Math.min(1, -gr / 6), 'کاهش GDP');
    if (eco.taxes.citizen >= ECON.baseTax.citizen + 8) N('tax', 0.4, 'سنگینی مالیات‌ها');
    if (g.repr >= 4) N('repr', 0.6 + g.repr / 20, 'اثر اقدامات سخت‌گیرانه دولت');
    if (g.stage >= 2) N('protest', 0.5 + g.stage / 8, 'تداوم اعتراضات');
    if (gr >= 3) P('growth', 0.6 + gr / 10, 'رشد اقتصادی');
    if (g.welfare >= 2.5) P('welfare', 0.5 + (g.welfare - 2.5) / 5, 'خدمات اجتماعی مناسب');
    if (g.health >= 3.5) P('health', 0.5 + (g.health - 3.5) / 4, 'خدمات درمانی گسترده');
    if (infl <= 3) P('prices', 0.5, 'ثبات قیمت‌ها');
    if (u <= 5) P('jobs', 0.45, 'بازار کار پایدار');
    if (pc >= 25000) P('income', 0.5 + Math.min(0.4, pc / 200000), 'درآمد سرانه بالا');
    if (eco.cb && eco.cb.score >= 135) P('fx', 0.35, 'ثبات ارزش پول ملی');
    if (g.security >= 70 && g.stage <= 1) P('order', 0.3, 'امنیت و نظم عمومی');
    neg.sort((a, b) => b.m - a.m); pos.sort((a, b) => b.m - a.m);
    return { neg, pos };
  },
  band(s) { return s >= 65 ? 'high' : s >= 45 ? 'mid' : 'low'; },
  pick(id, key, arr) { return arr[Math.floor(this.hash(id, key.length * 13 + key.charCodeAt(0)) * arr.length) % arr.length]; },
  // The short analysis under the support figure. At least five base forms for every band, combined with the real drivers.
  analysis(c, eco, g) {
    const D = this.drivers(c, eco, g), p = D.pos, q = D.neg, p0 = p[0] && p[0].t, p1 = p[1] && p[1].t, q0 = q[0] && q[0].t, q1 = q[1] && q[1].t, id = c.id;
    const join = (a, b) => b ? `${a} و ${b}` : a, band = this.band(g.support), sh = g.sh || [], trend = sh.length >= 3 ? g.support - sh[0] : 0, gr = c.economicGrowth ?? 0;
    const tail = (arr, f) => arr.length ? f(arr[0]) : '';
    let t;
    if (g.stage >= 5) t = this.pick(id, 'sev', [`حمایت عمومی به‌شدت فرو ریخته است؛ ${join(q0 || 'تداوم بحران', q1)} نارضایتی را به شورش رسانده‌اند.`, `دولت با بحران مشروعیت روبه‌روست؛ ${q0 ? q0 + ' و ' : ''}فرسایش اعتماد عمومی کنترل اوضاع را دشوار کرده است.`, `اعتماد به دولت بسیار پایین است و ${q0 || 'فشار اجتماعی'} همچنان عامل اصلی نارضایتی به شمار می‌رود.`]);
    else if (trend <= -1.5 && band !== 'high') t = this.pick(id, 'fall', [`حمایت عمومی در حال کاهش است؛ ${q0 ? join(q0, q1) + ' فشار بر خانوارها را بیشتر کرده‌اند' : 'شاخص‌های معیشتی تضعیف شده‌اند'}.`, `روند حمایت از دولت نزولی است؛ ${q0 ? q0 : 'فشار اقتصادی'} مهم‌ترین عامل این کاهش است${p0 ? `، هرچند ${p0} تا حدی اثر آن را کم کرده` : ''}.`, `نارضایتی در حال افزایش است؛ ${q0 ? q0 : 'هزینه زندگی'} و کاهش قدرت خرید فشار اجتماعی را بالا برده است.`, `افکار عمومی نسبت به دوره قبل منفی‌تر شده است؛ ${join(q0 || 'فشار معیشتی', q1)} در این روند نقش دارند.`, `حمایت عمومی کاهش یافته است؛ ${q0 ? q0 : 'شرایط اقتصادی'} اعتماد خانوارها را تضعیف کرده است.`]);
    else if (band === 'low') t = this.pick(id, 'low', [`حمایت عمومی پایین است؛ ${q0 ? join(q0, q1) + ' فشار اقتصادی بر خانوارها ایجاد کرده‌اند' : 'شرایط زندگی فشار زیادی بر خانوارها وارد می‌کند'}.`, `دولت با حمایت ضعیف روبه‌روست؛ ${q0 || 'فشار معیشتی'} مهم‌ترین عامل نارضایتی است.`, `اعتماد عمومی پایین است؛ ${q0 ? join(q0, q1) : 'فشار اقتصادی'} به‌همراه ضعف خدمات، رضایت را محدود کرده است.`, `نارضایتی گسترده است؛ ${q0 ? q0 : 'وضعیت معیشتی'} بیشترین اثر را بر افکار عمومی دارد${p0 ? `، هرچند ${p0} تا حدی از فشار کاسته` : ''}.`, `حمایت از دولت ضعیف است و ${q0 ? q0 : 'فشار اجتماعی'} هنوز بدون پاسخ مؤثر مانده است.`]);
    else if (band === 'high') {
      t = this.pick(id, 'high', [`حمایت عمومی نسبتاً بالاست؛ ${p0 ? join(p0, p1) + ' فشار بر خانوارها را کاهش داده‌اند' : 'فشار مهمی در شرایط زندگی دیده نمی‌شود'}.`, `دولت از پایگاه حمایتی قوی برخوردار است${p0 ? `؛ ${p0} نقش اصلی را در رضایت مردم دارد` : ''}.`, `حمایت از دولت بالا و باثبات است${p0 ? `؛ ${join(p0, p1)} شرایط زندگی را پشتیبانی می‌کنند` : ''}.`, `افکار عمومی نسبت به دولت مثبت است${p0 ? `؛ ${p0} مهم‌ترین عامل این وضعیت است` : ''}.`, `اعتماد عمومی در سطح مطلوب است${p0 ? ` و ${join(p0, p1)} آن را حفظ کرده‌اند` : ''}.`]);
      if (q0) t += ` با این حال ${q0} همچنان فشار ایجاد می‌کند.`;
    } else {
      if (gr >= 3 && g.support < 52 && q0) t = `نارضایتی با وجود رشد اقتصادی ادامه دارد؛ ${join(q0, q1)} فشار اجتماعی را بالا نگه داشته است.`;
      else t = this.pick(id, 'mid', [p0 && q0 ? `حمایت عمومی متوسط است؛ ${p0} از فشار کاسته، اما ${q0} همچنان نگرانی ایجاد می‌کند.` : null, q0 && q1 ? `افکار عمومی نسبتاً متعادل است؛ ${q0} و ${q1} مانع افزایش حمایت شده‌اند.` : null, p0 && q0 ? `حمایت از دولت در سطح متوسط مانده است؛ ${p0} آن را حفظ کرده، اما اثر ${q0} محسوس است.` : null, p0 ? `حمایت عمومی متوسط ولی باثبات است؛ ${p0} مهم‌ترین عامل حفظ آن است.` : null, q0 ? `حمایت عمومی متوسط است؛ ${q0} مانع بهبود اعتماد عمومی شده است.` : null, 'حمایت عمومی متوسط است و عامل برجسته‌ای آن را به‌سرعت تغییر نمی‌دهد.'].filter(Boolean));
      if (trend >= 1.5 && p0) t = `حمایت عمومی در حال بهبود است؛ ${join(p0, p1)} شرایط زندگی را بهتر کرده‌اند.`;
    }
    return t;
  },
  protestLine(c, eco, g) {
    const s = g.stage, id = c.id, q = this.drivers(c, eco, g).neg.filter(x => x.id !== 'protest')[0], why = q ? ` عامل اصلی: ${q.t}.` : '';
    const V = {
      1: ['نارضایتی در جامعه افزایش یافته، اما هنوز به اعتراض سازمان‌یافته نرسیده است.', 'نشانه‌های نارضایتی دیده می‌شود؛ وضعیت زیر نظر است.'],
      2: ['فعالیت اعتراضی در چند منطقه متمرکز است.', 'اعتراضات محدود به چند شهر است و هنوز سراسری نشده است.'],
      3: ['اعتراضات در بیشتر مناطق کشور گسترش یافته است.', 'اعتراضات از چند منطقه به سراسر کشور سرایت کرده است.'],
      4: ['ناآرامی در شهرهای بزرگ ادامه دارد و کنترل محلی دشوار شده است.', 'ناآرامی گسترده است و اعتماد به نهادهای محلی کاهش یافته است.'],
      5: ['شورش در چند منطقه فعال است؛ کنترل دولت رو به تضعیف است.', 'شورش‌ها زیرساخت‌ها و خدمات را مختل کرده و کنترل دولت رو به زوال است.'],
      6: ['جنبش اعتراضی سازمان‌یافته شده و کنترل دولت به‌شدت تضعیف شده است.', 'شورش‌ها هماهنگ و سازمان‌یافته‌اند و کنترل دولت در بحران جدی است.']
    };
    return (V[s] ? this.pick(id, 'p' + s, V[s]) : '') + (s >= 2 ? why : '');
  },
  riskLabel(g) { const r = GOV.riskFa.find(x => g.collapse >= x[0]); return r ? r[1] : null; },
  // Everything the Country card needs, built from the live state
  view(n) {
    const c = n.c, eco = n.eco, g = this.ensure(c, eco); if (!g) return null;
    const act = g.stage >= 2, label = g.stage >= 5 ? 'شورش' : g.stage >= 2 ? 'اعتراض' : null;
    return { support: Math.round(g.support), band: this.band(g.support), analysis: this.analysis(c, eco, g), stage: g.stage, stageFa: GOV.stageFa[g.stage], protestLine: this.protestLine(c, eco, g),
      protesters: act ? this.fmtPeople(g.protesters) : null, protLabel: g.stage >= 5 ? 'شورش' : 'فعالیت اعتراضی', risk: this.riskLabel(g), ideology: GOV_IDEO[g.ideology].fa };
  }
};
if (typeof module !== 'undefined') module.exports = { GOV, Gov };
