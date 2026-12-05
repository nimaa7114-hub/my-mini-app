'use strict';
/* =========================================================
 * NPC Decision Engine (v0.11.3). A shared decision layer that sits ON TOP of the existing diplomacy systems (diplomacy.js / -econ / -ai).
 * It never creates money, units or relations out of nothing: it only answers «what would THIS country decide NOW?» and the existing doors
 * (Dip.applyJoin, Dip.respondHelpFor, Dip.act …) carry the decision out.
 *
 *   national interest = Σ weight(country, factor) × value(factor, situation)  + a small, deterministic «judgement» noise
 *   factors : relations · alliances/pacts · threat · military balance · economy · trade · domestic stability/opinion · war risk · dependence · long-term goals
 *   weights : built from the country's own data (profile priorities, power, openness, stability) + a stable personality jitter, so no two countries weigh alike
 *   noise   : deterministic (hash of country + case + month): a country is reasonable, not perfectly optimal, and may decide differently later
 *
 * Decisions that use it:  sanction stance (impose / help the target / oppose / neutral)  ·  pact acceptance  ·  help to an ally in a war
 *                         (join / arms / money / intelligence / political support / mediation / neutrality)  ·  entering a war.
 * Every decision returns short, readable reasons. If anything throws, the previous (legacy) logic answers: the engine can never break a turn.
 * ======================================================= */
const ENG = {
  dims: ['rel', 'ally', 'threat', 'mil', 'econ', 'trade', 'public', 'risk', 'dep', 'goal'],
  noise: 0.5,                                  // amplitude of the judgement noise (score units); smaller for strong, well-informed countries
  sanc: { full: 1.6, limited: 0.8, aid: 2.0, oppose: 0.95, neutralHi: 0.8, review: 0.12, hyst: 0.3, maxNews: 2 },
  help: { join: 1.9, arms: 1.25, money: 0.8, intel: 0.45, politic: 0.15, mediate: -0.35 },
  pact: { gain: 7, cap: 28 },
  war: { need: 0.15 },
  phrase: {   // [reason when the factor pushes towards «yes», reason when it pushes towards «no»]
    rel: ['روابط نزدیک با این طرف', 'روابط ضعیف یا تیره'], ally: ['هم‌پیمانان مشترک', 'تعارض با متحدان و پیمان‌های فعلی'], threat: ['تهدید مشترک', 'نبود تهدید یا تهدید از سوی این طرف'],
    mil: ['توازن نظامی مناسب', 'توان نظامی ناکافی و هزینهٔ دفاعی'], econ: ['قدرت اقتصادی کافی', 'فشار بر اقتصاد داخلی'], trade: ['منافع تجاری', 'وابستگی تجاری به طرف مقابل'],
    public: ['حمایت افکار عمومی', 'ثبات و افکار عمومی داخلی'], risk: ['ریسک جنگ پایین', 'ریسک کشیده‌شدن به جنگ'], dep: ['وابستگی به این طرف', 'وابستگی به منابع و بازار طرف مقابل'], goal: ['هم‌راستایی با اهداف بلندمدت', 'تضاد با اهداف بلندمدت']
  }
};

// the previous logic stays reachable: it is the fallback of every engine decision
Dip.decideJoinBase = Dip.decideJoin; Dip.evaluateBase = Dip.evaluate; Dip.chooseHelpBase = Dip.chooseHelp;
Dip.respondHelpForBase = Dip.respondHelpFor; Dip.helpRefusedBase = Dip.helpRefused; Dip.npcStepBase = Dip.npcStep;

Object.assign(Dip, {
  /* ---------- building blocks ---------- */
  _cl: (v, a, b) => Math.max(a, Math.min(b, v)),
  // Weight of each factor for this country (mean = 1): built from its own priorities and data + a stable jitter (its «character»)
  weights(id) {
    const k = 'ew' + id; if (this._cache[k]) return this._cache[k];
    const P = this.profile(id), q = P.prio, pw = P.pw, raw = {
      rel: 0.8, ally: 0.5 + 0.7 * q.alliances, threat: 0.4 + 0.9 * q.security, mil: 0.3 + 0.8 * q.military, econ: 0.4 + 0.9 * q.economy,
      trade: 0.4 + 1.0 * q.trade, public: 0.3 + 0.9 * q.stability, risk: 0.5 + 0.9 * (1 - pw) + 0.4 * q.security, dep: 0.3 + 1.1 * q.dependence, goal: 0.2 + 1.2 * q.influence
    };
    let sum = 0; ENG.dims.forEach(d => { raw[d] *= 0.85 + 0.3 * hash01(id + ':w:' + d); sum += raw[d]; });
    ENG.dims.forEach(d => { raw[d] /= sum / ENG.dims.length; });
    return (this._cache[k] = raw);
  },
  satOf(id) { const n = this.node(id); return n && n.eco ? (n.eco.satisfaction || 60) / 100 : 0.6; },
  debtOf(id) { const n = this.node(id); return n && n.eco && n.c && n.c.gdp > 0 ? (n.eco.debt || 0) / n.c.gdp : 0.4; },
  prox(a, b) { const ds = this.dist(a, b) || 8000; return ds < 2500 ? 1 : ds < 6000 ? 0.6 : 0.3; },
  pwr(a, b) { return this._cl(Math.log(Math.max(0.05, this.strength(a) / Math.max(0.05, this.strength(b)))) / 2.5, -1, 1); },
  gdpR(a, b) { return this._cl(Math.log(Math.max(0.01, this.gdpOf(a) / Math.max(0.01, this.gdpOf(b)))) / 2.5, -1, 1); },
  depOn(c, x) { return Math.min(1, (this.partnerShares(c)[x] || 0) * this.openness(c) * 8); },      // how much of c's economy hangs on x (share of trade × openness)
  worldExports() {
    if (this._cache.wexp) return this._cache.wexp; const o = {};
    ['oil', 'gas', 'iron', 'food'].forEach(k => { o[k] = this.ids().reduce((a, id) => { const s = this.resInfo(id, k); return a + (s && s.export > 0 ? s.export * s.unitValue : 0); }, 0); });
    return (this._cache.wexp = o);
  },
  // How much c needs the resources that t exports (imports of c × share of t in the world exports of that resource)
  resDep(c, t) {
    const nc = this.node(c); if (!nc || !nc.eco || !nc.eco.resources || !(nc.c.gdp > 0)) return 0; const we = this.worldExports(); let dep = 0;
    ['oil', 'gas', 'iron', 'food'].forEach(k => {
      const sc = this.resInfo(c, k), st = this.resInfo(t, k); if (!sc || !st || !(we[k] > 0)) return;
      dep += Math.min(1, ((sc.imported || 0) * (sc.unitValue || 0) * 2 / nc.c.gdp) * 25) * Math.min(1, ((st.export || 0) * (st.unitValue || 0) / we[k]) * 4);
    });
    return Math.min(1, dep);
  },
  // Weighted total of a factor set + deterministic judgement noise (smaller for powerful countries). parts = { dim: value in about −1…+1 }
  tally(id, parts, seed) {
    const W = this.weights(id), P = this.profile(id); let s = 0; const rows = [];
    ENG.dims.forEach(d => { const v = parts[d] || 0, x = W[d] * v; s += x; if (Math.abs(x) >= 0.05) rows.push({ d, x }); });
    const noise = (hash01(`${id}:${seed}:eng`) - 0.5) * 2 * ENG.noise * (1.25 - 0.5 * P.pw);
    rows.sort((a, b) => Math.abs(b.x) - Math.abs(a.x));
    return { score: s + noise, base: s, noise, rows };
  },
  reasonOf(rows, n = 2, sign = 0) {
    const out = []; rows.forEach(r => { if (out.length >= n) return; if (sign && Math.sign(r.x) !== sign) return; const p = ENG.phrase[r.d]; if (p) out.push(r.x >= 0 ? p[0] : p[1]); });
    return out.join('، ');
  },

  /* ================= 1. sanctions: impose / help the target / oppose / stay neutral ================= */
  // value > 0 = in favour of joining the imposer, < 0 = in favour of the target
  sanctionParts(c, s) {
    const by = s.by, t = s.target, lvl = SANC.level[s.level], rBy = this.rel(c, by) / 100, rT = this.rel(c, t) / 100, sC = this.strength(c), sBy = this.strength(by), sT = this.strength(t);
    const al = this.alliesOf(c), n = Math.max(1, al.length), sat = this.satOf(c), cl = this._cl, inf = this.profile(c).prio.influence;
    const hasBy = al.includes(by), hasT = al.includes(t);
    const joined = al.filter(x => x === by || s.coalition.some(m => m.id === x)).length / n, backT = al.filter(x => ['aid', 'oppose'].includes((s.reactions || {})[x])).length / n;
    const onMe = this.sanctionsOn(c), sancByOnMe = onMe.some(x => x.by === by || x.coalition.some(m => m.id === by)), sancTOnMe = onMe.some(x => x.by === t || x.coalition.some(m => m.id === t)), iSanctionT = this.sanctionBetween(c, t) > 0 && !sancTOnMe;
    const shT = this.partnerShares(c)[t] || 0, shBy = this.partnerShares(c)[by] || 0, open = this.openness(c), depT = this.depOn(c, t), depBy = this.depOn(c, by), rd = this.resDep(c, t);
    return {
      rel: 0.7 * rBy - 0.6 * Math.max(0, rT) + 0.3 * Math.max(0, -rT) + (sancTOnMe ? 0.4 : 0) - (sancByOnMe ? 0.8 : 0) + (iSanctionT ? 0.3 : 0),
      ally: (hasBy ? 0.7 : 0) - (hasT ? 0.9 : 0) + 0.5 * joined - 0.4 * backT,
      threat: 0.9 * Math.max(0, -rT) * Math.min(1.5, sT / sC) * this.prox(c, t) - 0.9 * Math.max(0, -rBy) * Math.min(1.5, sBy / sC) * this.prox(c, by) + 0.3 * this.tens(c, t) / 100 - 0.3 * this.tens(c, by) / 100,
      mil: 0.5 * this.pwr(c, t) - 0.3 * this.pwr(c, by),                                 // strong against the target → can afford it; the imposer much stronger than me → bandwagon
      econ: 0.4 * this.gdpR(c, t) - 0.3 * this.gdpR(c, by) - 0.25 * cl(this.debtOf(c) - 0.6, 0, 1) * (rBy < 0 ? 1 : 0),
      trade: -lvl * Math.min(1.5, shT * open * 8) + 0.5 * Math.min(1, shBy * open * 6),
      public: 0.35 * (rBy - rT) - Math.max(0, 0.6 - sat) * lvl * 1.2,
      // the war risk of each side is a pure COST (of provoking the target when joining, of provoking the imposer when helping): kept apart from the direction of sympathy
      riskJoin: -lvl * Math.min(1.2, sT / sC) * this.prox(c, t) * (rT > -0.3 ? 1 : 0.4) + (this.atWar(by, t) ? 0.2 : 0),
      riskAid: -lvl * Math.min(1.2, sBy / sC) * this.prox(c, by) * (rBy > -0.3 ? 1 : 0.4),
      dep: depBy - depT - 0.8 * rd,
      goal: inf * (0.7 * Math.max(0, -rT) - 0.7 * Math.max(0, -rBy)) + (1 - inf) * 0.4 * rBy * Math.min(1, sBy / (sBy + sC))
    };
  },
  sanctionStance(c, s) {
    const parts = this.sanctionParts(c, s), rkJ = parts.riskJoin, rkA = parts.riskAid; delete parts.riskJoin; delete parts.riskAid;
    const T = this.tally(c, parts, `${s.id}`), W = this.weights(c), E = ENG.sanc, share = this.partnerShares(c)[s.target] || 0, rBy = this.rel(c, s.by), rT = this.rel(c, s.target);
    const Sj = T.base + W.risk * rkJ + T.noise, St = -T.base + W.risk * rkA - T.noise;        // desire to join the imposer / desire to stand with the target
    let mode = 'ignore';
    if (Sj >= E.full) mode = 'full'; else if (Sj >= E.limited) mode = 'limited';
    else if (St >= E.aid && rT > 30 && this.treasuryOf(c) > 0) mode = 'aid';
    else if (St >= E.oppose) mode = 'oppose';
    else if (share > 0.012 && Sj < E.neutralHi && rBy < 25 && rT > -30) mode = 'profit';
    const S = Sj >= -St ? Sj : -St;                                                              // signed: > 0 towards the imposer, < 0 towards the target
    return { mode, score: S, rows: T.rows, reason: this.reasonOf(T.rows, 2, mode === 'full' || mode === 'limited' ? 1 : mode === 'aid' || mode === 'oppose' ? -1 : 0) };
  },
  decideJoin(c, s) {
    try { const r = this.sanctionStance(c, s); s.scores = s.scores || {}; s.scores[c] = Math.round(r.score * 100) / 100; if (r.reason) (s.why = s.why || {})[c] = r.reason; return r.mode; }
    catch (e) { console.error('Engine sanction stance', e); return this.decideJoinBase(c, s); }
  },
  // Time changes decisions: now and then a country looks at the situation again (relations, trade, war risk have moved) and may change its mind
  reviewSanctions() {
    const gs = this.gs(), d = this.ensure(gs), mo = this.month(gs); let news = 0; const E = ENG.sanc, rank = { full: 3, limited: 2, ignore: 1, profit: 1, oppose: 0, aid: -1 };
    d.sanctions.slice().forEach(s => {
      s.scores = s.scores || {};
      this.ids().forEach(c => {
        if (c === s.by || c === s.target || this.isPlayer(c)) return;
        if (hash01(`${c}:${s.id}:rev:${mo}`) >= E.review) return;
        const old = s.reactions[c], member = s.coalition.find(x => x.id === c), was = old || (member ? member.mode : 'ignore');
        const r = this.sanctionStance(c, s), prev = s.scores[c];
        if (r.mode === was) { s.scores[c] = Math.round(r.score * 100) / 100; return; }
        if (prev != null && Math.abs(r.score - prev) < E.hyst) return;                      // no flip-flopping on small changes
        if (member && r.mode !== 'full' && r.mode !== 'limited') s.coalition = s.coalition.filter(x => x.id !== c);   // leaving the coalition
        this.applyJoin(c, s, r.mode, true); s.scores[c] = Math.round(r.score * 100) / 100; if (r.reason) (s.why = s.why || {})[c] = r.reason;
        const joinedNow = (rank[r.mode] >= 2) && rank[was] < 2, helpNow = r.mode === 'aid' && was !== 'aid';
        if (news < E.maxNews && (joinedNow || helpNow)) { news++; this.say(`${this.name(c)} ${helpNow ? 'به‌مرور به کشور تحریم‌شده ' + this.name(s.target) + ' کمک می‌کند' : 'به تحریم ' + this.name(s.target) + ' پیوست'}${r.reason ? ' (' + r.reason + ')' : ''}.`, '🚫 تغییر موضع', 3, [c, s.target]); }
      });
    });
  },

  /* ================= 2. pacts: accept / refuse ================= */
  // c is asked by `from` for an alliance / defence pact. value > 0 = in favour of accepting
  pactParts(c, from, type) {
    const rF = this.rel(c, from) / 100, sat = this.satOf(c), q = this.profile(c).prio, cl = this._cl, E = type === 'nonagg' ? 0 : this.commonEnemies(from, c), C = this.conflict(from, c);
    let drag = 0, tradeEn = 0;
    this.ids().forEach(e => {
      if (e === c || e === from) return; const rfe = this.rel(from, e), rce = this.rel(c, e);
      if (rfe < -40 && rce > -25) { drag += Math.min(1, this.strength(e) / this.strength(c) * 0.6) * this.prox(c, e) * (-rfe / 100); tradeEn += this.depOn(c, e); }
    });
    const atWar = this.warsOf(from).length > 0;
    return {
      rel: rF + 0.4 * E, ally: -1.2 * C + (type === 'alliance' ? 0.2 : 0), threat: this.threatOf(c) * (this.strength(from) >= this.strength(c) * 0.6 ? 1 : 0.4) + 0.5 * E,
      mil: 0.5 * this.pwr(from, c) - 0.1, econ: 0.3 * this.gdpR(from, c) - 0.1 * cl(this.debtOf(c) - 0.6, 0, 1), trade: 0.8 * this.depOn(c, from) - 0.8 * Math.min(1, tradeEn),
      public: 0.3 * rF - Math.max(0, 0.6 - sat) * 0.6, risk: -Math.min(1.2, drag) - (atWar ? 0.8 : 0) - 0.3 * this.warsOf(c).length,
      dep: 0.4 * this.depOn(c, from) + 0.3 * this.resDep(c, from), goal: (q.alliances - 0.4) * 1.2 + q.influence * 0.3 * this.pwr(from, c)
    };
  },
  pactDecision(c, from, type) {
    const T = this.tally(c, this.pactParts(c, from, type), `${from}:${type}:${this.month(this.gs())}`);
    return { total: this._cl(ENG.pact.gain * T.score, -ENG.pact.cap, ENG.pact.cap), rows: T.rows, reason: this.reasonOf(T.rows, 2, Math.sign(T.score)) };
  },
  // The old evaluation (relations, common enemies, threat, credibility …) stays; the engine adds the country's own weighing on top of it
  evaluate(from, to, type, p = {}) {
    const ev = this.evaluateBase(from, to, type, p);
    try {
      if (ev.hard) return ev;
      if (type === 'alliance' || type === 'defense') {
        const D = this.pactDecision(to, from, type), score = Math.round((ev.score + D.total) * 10) / 10, rows = D.rows.slice(0, 3).map(r => ({ fa: 'ارزیابی منافع: ' + ENG.phrase[r.d][r.x >= 0 ? 0 : 1], v: Math.round(r.x * ENG.pact.gain * 10) / 10 }));
        return { ...ev, accept: score >= ev.need, score, factors: ev.factors.concat(rows).sort((a, b) => Math.abs(b.v) - Math.abs(a.v)).slice(0, 8), reason: score >= ev.need ? D.reason : (this.reasonOf(D.rows, 2, -1) || 'منافع کافی در این پیمان نمی‌بیند') };
      }
      if (type === 'peace') { const w = this.warBetween(from, to), mediators = w && w.med ? w.med : 0; if (mediators) { const v = Math.min(8, 4 * mediators), score = Math.round((ev.score + v) * 10) / 10; return { ...ev, accept: score >= ev.need, score, factors: ev.factors.concat([{ fa: 'میانجی‌گری کشورهای ثالث', v }]) }; } }
    } catch (e) { console.error('Engine pact evaluation', e); }
    return ev;
  },

  /* ================= 3. war: help an ally / enter a war ================= */
  // value > 0 = in favour of helping the beneficiary `v` against `e`
  helpParts(c, p) {
    const v = p.victim, e = p.aggressor, rV = this.rel(c, v) / 100, rE = this.rel(c, e) / 100, sC = this.strength(c), sE = this.strength(e), sV = this.strength(v), sat = this.satOf(c), q = this.profile(c).prio, cl = this._cl;
    const eAllies = this.alliesOf(e).filter(x => x !== v && x !== c).length, myWars = this.warsOf(c).length, imp = Math.sqrt(sV / this.maxStrength());
    return {
      rel: 0.6 * rV - 0.4 * rE + (p.obligation ? 0.8 : 0),
      ally: 0.3 * Math.min(1, this.alliancesOf(c).filter(a => a.members.includes(v)).length) - 0.3 * Math.min(1, eAllies / 4),
      threat: Math.min(1.2, sE / Math.max(sV, 0.1)) * 0.5 + 0.5 * Math.max(0, -rE) * this.prox(c, e),            // danger for the ally and for me
      mil: 0.6 * this.pwr(c, e) + 0.2 * (this.milOf(c) > 20 ? 1 : -1),
      econ: -0.4 * cl(this.debtOf(c) - 0.6, 0, 1) - (this.treasuryOf(c) < this.revenueOf(c) * 0.05 ? 0.5 : 0),
      trade: 0.5 * this.depOn(c, v) - 0.9 * this.depOn(c, e),
      public: -Math.max(0, 0.65 - sat) * 0.9 - 0.2,
      risk: -Math.min(1.2, sE / sC) * 0.6 * this.prox(c, e) - 0.5 * Math.min(1, myWars) - 0.3 * Math.min(1, eAllies / 3),
      dep: 0.4 * imp + 0.3 * this.depOn(c, v),                                                                   // importance of the ally
      goal: q.influence * (0.4 * imp + 0.3 * Math.max(0, -rE)) - 0.1
    };
  },
  helpDecision(c, p) {
    const T = this.tally(c, this.helpParts(c, p), `${p.war}:${p.victim}:help`), S = T.score, H = ENG.help, pw = this.profile(c).pw, e = p.aggressor, v = p.victim;
    const can = { join: this.milOf(c) > 0 && this.strength(c) > this.strength(e) * 0.5 && this.profile(c).prio.military > 0.35, arms: this.milOf(c) > 30 };
    let choice = 'neutral';
    if (S >= H.join && can.join) choice = 'join'; else if (S >= H.arms && can.arms) choice = 'arms'; else if (S >= H.money) choice = 'money'; else if (S >= H.intel) choice = 'intel'; else if (S >= H.politic) choice = 'political';
    else if (S >= H.mediate && pw > 0.3 && Math.abs(this.rel(c, e)) < 55 && this.rel(c, v) > -40 && this.rel(c, v) < 70) choice = 'mediate';
    return { choice, score: S, rows: T.rows, reason: choice === 'mediate' ? 'توان و اعتبار دیپلماتیک برای میانجی‌گری' : this.reasonOf(T.rows, 2, S >= 0 ? 1 : -1) };
  },
  chooseHelp(ally, p, ev) {
    try { const D = this.helpDecision(ally, p); p.reason = D.reason; return D.choice === 'neutral' ? 'refuse' : D.choice; }
    catch (e) { console.error('Engine help decision', e); return this.chooseHelpBase(ally, p, ev); }
  },
  // The decision of `id` to ATTACK o (the last gate of the existing war logic: the old conditions still decide who may even be considered)
  warParts(id, o) {
    const rO = this.rel(id, o) / 100, sI = this.strength(id), sO = this.strength(o), sat = this.satOf(id), q = this.profile(id).prio, cl = this._cl, tn = this.tens(id, o) / 100;
    const oAl = this.alliesOf(o).filter(x => x !== id && this.rel(x, o) > 20).reduce((a, x) => a + this.strength(x), 0), myAl = this.alliesOf(id).filter(x => this.rel(x, o) < 0).reduce((a, x) => a + this.strength(x), 0);
    return {
      rel: -rO * 0.8, ally: 0.5 * cl((myAl - oAl) / (sI + sO), -1, 1), threat: 0.6 * tn + 0.3 * this.threatOf(id),
      mil: 0.7 * this.pwr(id, o) + 0.3 * cl((this.milOf(id) - this.milOf(o)) / (1 + this.milOf(id) + this.milOf(o)), -1, 1),
      econ: -0.7 * cl(this.debtOf(id) - 0.5, 0, 1) - (this.treasuryOf(id) < this.revenueOf(id) * 0.1 ? 0.5 : 0), trade: -1.0 * this.depOn(id, o) - 0.4 * this.resDep(id, o),
      public: -Math.max(0, 0.65 - sat) * 1.4 - 0.25, risk: -0.5 * Math.min(1.5, (sO + oAl * 0.5) / sI) - 0.5 * Math.min(1, this.warsOf(id).length) - (this.sanctionsOn(id).length ? 0.2 : 0),
      dep: -0.5 * this.resDep(id, o), goal: q.influence * 0.5 + q.security * 0.2 - 0.3
    };
  },
  warGo(id, o) {
    try {
      const mo = this.month(this.gs()), T = this.tally(id, this.warParts(id, o), `${o}:war:${mo}`);
      this.ensure(this.gs()).ctr['wgo|' + id + '>' + o] = Math.round(T.score * 100) / 100;
      return T.score >= ENG.war.need;
    } catch (e) { console.error('Engine war gate', e); return true; }
  },

  /* ---- who is asked for help: the allies of BOTH sides (the old code asked only the victim's allies, and always obliged them) ---- */
  requestHelp(w) {
    const gs = this.gs(), d = this.ensure(gs);
    [[w.b, w.a, true], [w.a, w.b, false]].forEach(([side, enemy, defending]) => this.alliesOf(side).forEach(ally => {
      if (ally === enemy || ally === w.a || ally === w.b) return;
      if (this.atWar(ally, side) || this.sanctionBetween(ally, side) >= 3) return;
      const p = { victim: side, aggressor: enemy, war: w.id, obligation: defending, attackerSide: !defending };
      if (this.isPlayer(ally)) { if (defending) { d.offers.push({ id: this.id(d), type: 'help', from: side, to: ally, params: p, created: this.month(gs), due: this.month(gs) + DIPC.helpMonths, status: 'pending' }); this.say(`${this.name(side)} از ${this.name(ally)} درخواست کمک کرد (تعهد پیمان دفاعی).`, '🛡️ درخواست کمک', 5, [ally, side]); } return; }
      this.npcHelp(ally, p, w);
    }));
  },
  // Quiet forms of help and neutrality. Everything else (money / arms / join) is carried out by the existing code.
  respondHelpFor(ally, p, choice, isNpc, amount) {
    if (!['intel', 'political', 'mediate'].includes(choice)) return this.respondHelpForBase(ally, p, choice, isNpc, amount);
    const w = this.ensure(this.gs()).wars.find(x => x.id === p.war); if (!w || w.end != null) return { ok: false, msg: 'جنگ پایان یافته است.' };
    const v = p.victim, e = p.aggressor, me = this.name(ally), why = p.reason ? ` (${p.reason})` : '';
    if (choice === 'intel') { this.shift(ally, v, 4, 'help'); this.shift(ally, e, -4, 'support'); this.say(`${me} به ${this.name(v)} در جنگ علیه ${this.name(e)} کمک اطلاعاتی می‌دهد${why}.`, '🛰️ کمک اطلاعاتی', 3, [ally, v, e]); return { ok: true, msg: 'کمک اطلاعاتی' }; }
    if (choice === 'political') { this.shift(ally, v, 3, 'help'); this.shift(ally, e, -3, 'condemn'); this.say(`${me} در جنگ ${this.name(e)} و ${this.name(v)} از ${this.name(v)} حمایت سیاسی کرد${why}.`, '🗣️ حمایت سیاسی', 3, [ally, v, e]); return { ok: true, msg: 'حمایت سیاسی' }; }
    w.med = (w.med || 0) + 1; w.meds = (w.meds || []); if (!w.meds.includes(ally)) w.meds.push(ally); this.shift(ally, v, 1, 'peace'); this.shift(ally, e, 1, 'peace');
    this.say(`${me} برای پایان جنگ ${this.name(e)} و ${this.name(v)} میانجی‌گری می‌کند${why}.`, '🕊️ میانجی‌گری', 3, [ally, v, e]); return { ok: true, msg: 'میانجی‌گری' };
  },
  helpRefused(ally, p, expired, reason) {
    if (p && p.attackerSide) { this.shift(ally, p.victim, -2, 'refuse'); this.say(`${this.name(ally)} در جنگ ${this.name(p.victim)} بی‌طرف ماند${p.reason ? ' (' + p.reason + ')' : ''}.`, '🛡️ بی‌طرفی', 2, [ally, p.victim]); return; }     // no obligation on the aggressor's side: neutrality is not a breach
    return this.helpRefusedBase(ally, p, expired, reason ? reason : p && p.reason ? p.reason : undefined);
  },
  npcStep(months) {
    this.npcStepBase(months);
    try { this.reviewSanctions(); } catch (e) { console.error('Dip.reviewSanctions', e); }
  }
});
if (typeof module !== 'undefined') module.exports = { ENG };
