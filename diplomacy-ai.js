'use strict';
/* =========================================================
 * Diplomacy AI (v0.10.2): NPC interest profiles, NPC decisions, war logic, the time step and the influence index. Extends Dip.
 *
 * An NPC is only a DECISION MAKER. Everything it does goes through the same doors as the player (Dip.act, Dip.counter, Dip.startSpy, Military.launch ...)
 * and therefore costs real treasury money, uses real resources / missiles and needs real time. There is no free money, resource, building or missile.
 * Decisions are utility-based on profile, power, relations, economy and threats; the only "luck" is a deterministic throttle (hash of country + month)
 * that spreads decisions over time. Wars need tension + mobilisation + a clear military/economic edge (surprise attacks need a much larger edge).
 * ======================================================= */
const AIC = {
  actGate: 0.42,          // share of NPCs that may take a diplomatic decision in a step (deterministic throttle)
  maxActions: 2, utilMin: 0.28,
  warTension: 60, warRel: -45, warRatio: 1.3, warMaxActive: 5, warCooldown: 24, mobMonths: 12, mobCost: 0.01,
  surpriseRatio: 6, strikeFrac: 0.25, warCost: 0.03, warMax: 48,
  recent: 5
};

Object.assign(Dip, {
  /* ================= profile ================= */
  maxStrength() { if (this._cache.maxS) return this._cache.maxS; let m = 1; this.ids().forEach(i => { m = Math.max(m, this.strength(i)); }); return (this._cache.maxS = m); },
  profile(id) {
    const d = this.ensure(this.gs()), mo = this.month(this.gs()), rec = d.npc[id];
    if (rec && rec.pm != null && mo - rec.pm < 6 && this._cache['pf' + id] == null && rec.prio) { this._cache['pf' + id] = rec; return rec; }
    if (this._cache['pf' + id]) return this._cache['pf' + id];
    const n = this.node(id), e = n && n.eco, c = n && n.c; const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
    let threat = 0.2, open = 0.5, rich = 0, sat = 0.6, debtR = 0.4, pw = 0.2, milS = 0;
    if (e && c) {
      threat = this.threatOf(id); open = this.openness(id); sat = (e.satisfaction || 60) / 100; debtR = c.gdp > 0 ? (e.debt || 0) / c.gdp : 0.4; pw = Math.sqrt(this.strength(id) / this.maxStrength());
      if (e.resources) rich = clamp(['oil', 'gas', 'iron'].reduce((s, k) => { const r = e.resources[k]; return s + (r && r.d0 > 0 ? Math.max(0, r.production / r.d0 - 1) : 0); }, 0) / 3);
      milS = clamp(Math.sqrt(this.milOf(id)) / (6 + 0.35 * Math.sqrt(Math.max(1, c.gdp))));
    }
    const prio = {
      security: clamp(0.2 + 0.7 * threat + (this.warsOf(id).length ? 0.2 : 0)), economy: clamp(0.4 + 0.3 * (debtR > 0.6 ? 1 : 0) + 0.25 * (1 - sat)), resources: clamp(0.15 + 0.7 * rich + 0.15 * (open > 0.7 ? 1 : 0)),
      influence: clamp(0.1 + 0.9 * pw), military: clamp(0.2 + 0.5 * threat + 0.35 * milS), relations: 0.5, threats: threat, stability: clamp(1 - sat + 0.2), trade: clamp(0.15 + 0.85 * open),
      alliances: clamp(0.25 + 0.55 * threat + 0.3 * (1 - pw)), dependence: clamp(0.8 * open)
    };
    let style = 'مستقل و محتاط'; const top = Object.entries({ trade: prio.trade, sec: prio.security, inf: prio.influence * (pw > 0.35 ? 1 : 0.4), need: (1 - pw) * prio.economy }).sort((x, y) => y[1] - x[1])[0][0];
    style = { trade: 'تجارت‌محور', sec: 'امنیت‌محور', inf: 'قدرت منطقه‌ای', need: 'نیازمند حمایت' }[top];
    const out = { prio, style, threat, pm: mo, last: (rec && rec.last) || [], pw };
    d.npc[id] = out; return (this._cache['pf' + id] = out);
  },
  remember(id, text) { const r = this.ensure(this.gs()).npc[id]; if (r) { r.last = r.last || []; r.last.unshift({ m: this.month(this.gs()), text }); r.last.length = Math.min(r.last.length, AIC.recent); } },

  /* ================= time step ================= */
  expirePacts(d, mo) {
    const gone = d.pacts.filter(p => p.end != null && mo >= p.end); if (!gone.length) return;
    d.pacts = d.pacts.filter(p => !gone.includes(p)); this.touch();
    gone.forEach(p => this.say(`پیمان عدم تجاوز ${this.name(p.a)} و ${this.name(p.b)} به پایان رسید.`, '🕊️ پیمان', 2, [p.a, p.b]));
  },
  step(months) {
    const gs = this.gs(), d = this.ensure(gs), mo = this.month(gs); this._cache = {}; this._rc = {}; d.last = mo;
    this.decay(d); this.decayTension(d); this.decayCounters(d); this.expirePacts(d, mo); this.expireOffers();
    this.runContracts(months);       // 1. contracts (real units + real money), once per step
    this.runSpy();                   // 2. intelligence operations that are due
    this.warStep(months);            // 3. war: running costs, exhaustion, strikes, peace
    this.recomputeFx(months);        // 4. sanctions → modifiers read once by the next Economy.step
    this.npcStep(months);            // 5. new decisions (they take effect from the next step)
    this.settleNpcStrikes();
    this.flush();
  },

  /* ================= war ================= */
  activeWars() { return this.ensure(this.gs()).wars.filter(w => w.end == null); },
  participants(w) { return { A: [w.a, ...(w.sideA || [])], B: [w.b, ...(w.sideB || [])] }; },
  warCost(id, w) {
    const n = this.node(id); if (!n || !n.eco || !n.eco.enabled || n.t == null) return;
    const want = AIC.warCost * this.revenueOf(id), pay = Math.min(want, Math.max(0, n.t)); if (pay > 0) { n.t -= pay; n.eco.warSpend = (n.eco.warSpend || 0) + pay; Military.commit(this.gs(), n); }
  },
  warStep(months) {
    const gs = this.gs(), d = this.ensure(gs), mo = this.month(gs);
    this.activeWars().forEach(w => {
      const P = this.participants(w), all = [...P.A, ...P.B];
      all.forEach(id => { this.warCost(id, w); w.ex[id] = this.exhaustion(w, id); });
      // peace: the more exhausted side asks first; both exhausted / out of missiles / too long → ceasefire
      const noMissA = P.A.every(x => this.missilesOf(x) < 1), noMissB = P.B.every(x => this.missilesOf(x) < 1), age = mo - w.start;
      if ((noMissA && noMissB && age >= 2) || (age >= AIC.warMax) || (w.ex[w.a] > 0.7 && w.ex[w.b] > 0.7)) { this.endWar(w, 'exhaustion'); return; }
      [[w.a, w.b], [w.b, w.a]].forEach(([x, y]) => {
        if (w.end != null || this.isPlayer(x) || age < 2) return;
        if (typeof WarPlus !== 'undefined') { if (WarPlus.npcPeaceMove(x, y, w)) return; return; }      // v0.14: pride, goals, position and pressure decide (no fixed exhaustion number); the offer may carry reparations
        if (w.ex[x] > 0.45 || (this.strength(x) < this.strength(y) * 0.4 && age >= 3)) {
          if (hash01(`${x}>${y}:peace:${mo}`) < 0.6) { const r = this.act(x, y, 'peace'); this.remember(x, `پیشنهاد صلح به ${this.name(y)}`); if (r.accepted) return; }
        }
      });
      if (w.end != null) return;
      // allies of the sides (obligations were asked at the start): NPC combatants keep striking
      all.forEach(id => { if (!this.isPlayer(id)) this.npcWarStrike(id, w, P); });
    });
  },
  missilesOf(id) { const n = this.node(id); return n && n.eco && n.eco.mil ? Military.slotsUsed(n.eco) : 0; },
  npcWarStrike(id, w, P) {
    const gs = this.gs(), mo = this.month(gs), enemies = (P.A.includes(id) ? P.B : P.A).filter(x => x !== id); if (!enemies.length) return;
    if (w.lastStrike[id] != null && mo - w.lastStrike[id] < 2) return;
    const n = this.node(id); if (!n || !n.eco || !n.eco.mil) return; const prof = this.profile(id), cats = prof.prio.military > 0.5 ? ['base', 'econ', 'factory', 'energy'] : ['econ', 'factory', 'energy', 'base'];
    const k = (w.strikes && w.strikes[id]) || 0;
    for (const e of enemies) {
      const items = []; MISSILES.forEach(m => { const have = n.eco.mil.stock[m.key] || 0, tr = Military.trip(id, e, m.key); if (have >= 1 && tr && tr.inRange) { const q = Math.max(1, Math.floor(have * AIC.strikeFrac)); items.push({ type: m.key, qty: q }); } });
      if (!items.length) continue;
      const cat = cats[k % cats.length]; let r = Military.launch(gs, id, e, items, cat);
      if (!r.ok) { const small = items.map(it => ({ type: it.type, qty: Math.max(1, Math.floor(it.qty / 3)) })); r = Military.launch(gs, id, e, small, cat); }
      if (r.ok) { w.lastStrike[id] = mo; w.strikes = w.strikes || {}; w.strikes[id] = k + 1; this.say(`${this.name(id)} ${this.fnum(r.strike.qty)} موشک به سمت ${this.name(e)} شلیک کرد.`, '🚀 حمله موشکی', 4, [id, e]); this.remember(id, `حمله موشکی به ${this.name(e)}`); return; }
    }
  },
  // Strikes between two NPCs are resolved at once (no UI clock needed); strikes that involve the player stay in the air for the minute clock.
  settleNpcStrikes() {
    const gs = this.gs(), S = Military.gsEnsure(gs), me = gs.selectedCountry, npc = S.strikes.filter(o => o.att !== me && o.tgt !== me); if (!npc.length) return;
    const keep = S.strikes.filter(o => !npc.includes(o)), snd = Military.onEvent; Military.onEvent = null;
    try { S.strikes = npc; Military.pass(gs, 1e9, (t, title, meta) => this.say(t, title || '🚀 حمله موشکی', 3, meta && meta.parties ? meta.parties : [], meta)); } finally { Military.onEvent = snd; S.strikes = keep.concat(S.strikes.filter(o => !npc.includes(o) && !keep.includes(o))); }
  },
  // Called for every launch (also the player's): an attack without a state of war is a (surprise) declaration of war
  onLaunch(att, tgt) {
    const gs = this.gs(); if (!gs || att === tgt) return; this.ensure(gs);
    if (this.atWar(att, tgt)) return;
    const had = this.pactsBetween(att, tgt).length; const w = this.declareWar(att, tgt, { surprise: true }); if (w && had) w.breached = true;
  },
  onEvent(ev) { try { if (ev.type === 'launch' && ev.att && ev.tgt) this.onLaunch(ev.att, ev.tgt); } catch (e) { /* diplomacy must never break the military clock */ } },

  /* ================= NPC decisions ================= */
  tradeShare(a, b) { return (this.partnerShares(a)[b] || 0); },
  npcStep(months) {
    const gs = this.gs(), mo = this.month(gs), me = gs.selectedCountry; let budget = 90;
    const ids = this.ids().filter(id => id !== me).filter(id => { const n = this.node(id); return n && n.eco && n.eco.enabled; });
    // Decisions are taken every second step (4 months): enough for a living world, and cheap
    if (Math.floor(mo / ECON.stepMonths) % 2 === 1) { this.npcMaintenance(ids); return; }
    // war initiation (strict) first: it needs the world state before anything else changes
    ids.forEach(id => { const n = this.node(id); if (n.eco.mil && Military.slotsUsed(n.eco) >= 20 && n.t != null && n.t >= this.revenueOf(id) * 0.04) this.npcWarDecision(id); });
    ids.forEach(id => {
      if (budget <= 0) return; const gate = hash01(`${id}:${mo}:act`); if (gate > AIC.actGate && !this.sanctionsOn(id).length) return;
      const cands = this.candidates(id).filter(c => c.u >= AIC.utilMin).sort((x, y) => y.u - x.u); let done = 0;
      for (const c of cands) { if (done >= AIC.maxActions || budget <= 0) break; if (c.run()) { done++; budget--; } }
    });
    this.npcMaintenance(ids);
  },
  nearest(id) {   // static: the 4 geographically nearest countries (computed once)
    this._near = this._near || {}; if (this._near[id]) return this._near[id];
    return (this._near[id] = this.ids().filter(o => o !== id).map(o => [o, this.dist(id, o)]).filter(x => x[1] != null).sort((x, y) => x[1] - y[1]).slice(0, 4).map(x => x[0]));
  },
  partners(id) {
    const hit = this._cache['pt' + id]; if (hit) return hit;
    const set = new Set(), push = x => { if (x && x !== id) set.add(x); };
    (typeof Rivals !== 'undefined' ? Rivals.of(id) : []).forEach(push);
    this.alliesOf(id).forEach(push); this.sanctionsOn(id).forEach(s => { push(s.by); s.coalition.forEach(c => push(c.id)); });
    this.ensure(this.gs()).sanctions.forEach(s => { if (s.by === id) push(s.target); });
    const sh = this.partnerShares(id); Object.entries(sh).sort((x, y) => y[1] - x[1]).slice(0, 4).forEach(([o]) => push(o));
    this.nearest(id).forEach(push);
    this.ids().filter(o => o !== id && this.rel(id, o) < -35).sort((x, y) => this.rel(id, x) - this.rel(id, y)).slice(0, 3).forEach(push);
    return (this._cache['pt' + id] = [...set]);
  },
  affordable(id, cost) { const n = this.node(id); return n && n.t != null && n.t >= cost && cost <= Math.max(0.05, n.t * 0.5); },
  candidates(id) {
    const gs = this.gs(), out = [], P = this.profile(id), n = this.node(id), e = n.eco, mo = this.month(gs), peers = this.partners(id);
    const push = (u, run) => out.push({ u, run });
    const debtR = n.c.gdp > 0 ? (e.debt || 0) / n.c.gdp : 0.4, sound = debtR < 0.9 && (e.satisfaction || 60) > 35, myS = this.strength(id);
    // --- under sanctions: countermeasures, negotiation, retaliation
    const under = this.sanctionsOn(id);
    if (under.length) {
      const fx = e.dipFx || {}, cnt = this.counterOf(id);
      const best = [['bypass', (fx.E || 0) * (P.prio.trade) * (1 - cnt.bypass)], ['diversify', (fx.E || 0) * 0.8 * (1 - cnt.diversify)], ['domestic', (fx.growth || 0) / 3 * (1 - cnt.domestic)], ['import', (fx.shortage || 0) * 4 * (1 - cnt.import)], ['shield', (fx.infl || 0) / 8 * (cnt.shield > 0 ? 0 : 1)]].sort((x, y) => y[1] - x[1])[0];
      if (best && best[1] > 0.12 && sound) push(0.3 + best[1], () => { const r = this.counter(id, best[0]); if (r.ok) this.remember(id, SANC.counterFa[best[0]]); return r.ok; });
      under.forEach(s => {
        const r = this.rel(id, s.by), age = mo - s.start;
        if (r > -55 && age >= 6 && !this.atWar(id, s.by)) push(0.34 + 0.3 * (fx.E || 0), () => { const sweet = this.affordable(id, this.revenueOf(id) * 0.03) ? this.revenueOf(id) * 0.03 : 0; const x = this.negotiate(id, s.id, sweet); if (x.ok) this.remember(id, `مذاکره با ${this.name(s.by)} دربارهٔ تحریم`); return x.ok; });
        if (!under.length || s.retaliation) return;
        if (myS > this.strength(s.by) * 0.35 && r < -40 && !this.ensure(gs).sanctions.some(x => x.by === id && x.target === s.by)) push(0.4 + 0.2 * P.prio.influence, () => { const x = this.retaliate(id, s.by, 'limited'); if (x.ok) this.remember(id, `تحریم متقابل ${this.name(s.by)}`); return x.ok; });
      });
    }
    // --- imposers: lift sanctions that no longer serve them
    this.ensure(gs).sanctions.filter(s => s.by === id && !s.seed || (s.by === id && mo - s.start > 36)).forEach(s => {
      const r = this.rel(id, s.target), age = mo - s.start, cost = this.imposerCost(s);
      if (age >= 18 && (r > -25 || cost > 0.25 || this.tens(id, s.target) < 8)) push(0.3 + cost, () => { const x = s.level === 'limited' || r > -10 ? this.liftSanction(s.id) : (s.level = this.lowerLevel(s.level), this.touch(), this.say(`${this.name(id)} تحریم ${this.name(s.target)} را کاهش داد.`, '🚫 کاهش تحریم', 3, [id, s.target]), { ok: true }); return x.ok; });
    });
    peers.forEach(o => {
      const r = this.rel(id, o), tn = this.tens(id, o), oS = this.strength(o), ratio = myS / oS, nodeO = this.node(o); if (!nodeO || !nodeO.eco || this.atWar(id, o)) return;
      const share = this.tradeShare(id, o), played = this.isPlayer(o);
      // --- sanction: strong, hostile, tense, cheap for me
      if (r < -55 && tn >= 28 && ratio >= 1.4 && !this.sanctionsOn(o).some(s => s.by === id)) {
        const level = tn >= 70 && ratio >= 3 ? 'severe' : tn >= 48 ? 'broad' : 'limited', cost = SANC.level[level] * share * this.openness(id) * 8;
        if (cost < 0.18 && P.prio.influence + P.prio.security > 0.5) push(0.3 + 0.35 * tn / 100 + 0.2 * (ratio > 3 ? 1 : 0.4) - cost, () => { const x = this.act(id, o, 'sanction', { level, domains: level === 'limited' ? ['finance'] : level === 'broad' ? ['trade', 'finance'] : ['trade', 'finance', 'energy'] }); if (x.ok) this.remember(id, `تحریم ${this.name(o)}`); return x.ok; });
      }
      // --- non-aggression pact with a tense neighbour / rival I do not want to fight
      if (tn >= 12 && r > -45 && r < 45 && !this.pactsBetween(id, o).length && P.prio.security + P.prio.stability > 0.8 && (ratio < 2.2)) push(0.28 + 0.4 * P.prio.security + tn / 250, () => { const x = this.act(id, o, 'nonagg', { years: P.prio.security > 0.6 ? 5 : 3 }); if (x.ok && x.accepted) this.remember(id, `پیمان عدم تجاوز با ${this.name(o)}`); return !!x.ok && (x.accepted || x.pending); });
      // --- defence pact with a strong friend when feeling threatened
      if (r >= 35 && P.threat > 0.3 && oS > myS * 0.6 && !this.alliesOf(id).includes(o) && !this.atWar(id, o) && P.prio.alliances > 0.4) push(0.25 + 0.7 * P.threat * P.prio.alliances, () => { const x = this.act(id, o, 'defense'); if (x.ok && x.accepted) this.remember(id, `پیمان دفاعی با ${this.name(o)}`); return !!x.ok && (x.accepted || x.pending); });
      // --- alliance: join the alliance of a friend (or found one) when badly threatened
      if (r >= 45 && P.threat > 0.5 && !this.alliancesOf(id).length && P.prio.alliances > 0.5) { if (!this.alliancesOf(id).some(a => a.members.includes(o))) push(0.3 + 0.5 * P.threat, () => { const x = this.act(id, o, 'alliance', { name: `اتحاد ${this.name(id)}–${this.name(o)}` }); if (x.ok && x.accepted) this.remember(id, `اتحاد با ${this.name(o)}`); return !!x.ok && (x.accepted || x.pending); }); }
      // --- better relations with an important neutral partner (costs money)
      if (r > -30 && r < 50 && share > 0.02 && this.improveCount(id, o) < 2 && this.affordable(id, this.actionCost(id, o, 'improve'))) push(0.2 + 6 * share * P.prio.trade, () => { const x = this.act(id, o, 'improve'); return !!x.ok; });
      // --- resource contracts: I need it (buyer) or I have a surplus (seller)
      if (r > -20 && !this.sanctionBetween(id, o) && this.contractsOf(id).filter(k => k.status === 'active').length < 3 && this.contractsOf(o).filter(k => k.status === 'active').length < 4) {
        const lacks = CONTRACT_RES.map(k => [k, this.needOf(id, k), this.supplyOf(o, k)]).filter(x => x[1] > 0.05 * ((this.resInfo(id, x[0]) || {}).d0 || 1) && x[2] > 0.05).sort((x, y) => y[1] - x[1])[0];
        if (lacks && sound) { const [k, need, sup] = lacks, qty = Math.min(need, sup * 0.6), q = this.contractQuote(id, o, k, qty, 1); if (qty > 0.02 && q.perYear < 0.05 * this.revenueOf(id) * 4 && this.affordable(id, q.perStep * 3)) push(0.3 + Math.min(0.5, need / Math.max(0.1, (this.resInfo(id, k).d0)) * 3) + 0.1 * P.prio.trade, () => { const x = this.act(id, o, 'trade', { role: 'buy', res: k, qty, years: P.prio.dependence > 0.5 ? 3 : 1, need: Math.min(14, need * 40) }); if (x.ok && x.accepted) this.remember(id, `قرارداد ${k} با ${this.name(o)}`); return !!x.ok && (x.accepted || x.pending); }); }
      }
      // --- military threat: a clearly stronger, hostile, aggressive country against a weak hostile one
      if (r < -40 && ratio >= 2 && tn >= 20 && P.prio.military > 0.45 && !this.alliesOf(o).length) push(0.28 + 0.2 * (ratio > 4 ? 1 : 0.3), () => { const x = this.act(id, o, 'threat'); return !!x.ok; });
      // --- intelligence on a rival / hostile country
      if (r < -20 && tn >= 25 && (this.ensure(gs).ctr['spyAt|' + id + '>' + o] == null || mo - this.ensure(gs).ctr['spyAt|' + id + '>' + o] >= 18) && this.affordable(id, this.spyCost(id, o, 'eco') * 2)) { const kind = tn >= 35 ? 'mil' : 'eco'; push(0.26 + tn / 200, () => { const x = this.startSpy(id, o, kind); if (x.ok) this.ensure(gs).ctr['spyAt|' + id + '>' + o] = mo; if (x.ok) this.remember(id, `${this.spyKinds[kind].fa} علیه ${this.name(o)}`); return !!x.ok; }); }
      // --- financial aid between friends (the rich help the poor); requests by the poor
      if (r >= 55 && this.treasuryOf(id) > this.revenueOf(id) * 0.4 && this.treasuryOf(o) < this.revenueOf(o) * 0.02 && P.prio.relations > 0.3 && this.revenueOf(o) < this.revenueOf(id) * 0.5) { const amt = Math.min(this.treasuryOf(id) * 0.1, this.revenueOf(id) * 0.02); if (amt > 0.01) push(0.22 + r / 400, () => { const x = this.act(id, o, 'aid_give', { amount: amt }); if (x.ok && x.accepted) this.remember(id, `کمک مالی به ${this.name(o)}`); return !!x.ok && (x.accepted || x.pending); }); }
      if (r >= 50 && this.treasuryOf(id) < this.revenueOf(id) * 0.01 && debtR > 0.7 && this.treasuryOf(o) > this.revenueOf(id) * 0.5 && this.alliesOf(id).includes(o)) { const amt = this.revenueOf(id) * 0.05; push(0.24, () => { const x = this.act(id, o, 'aid_ask', { amount: amt }); return !!x.ok && (x.accepted || x.pending); }); }
    });
    return out;
  },
  // Slow upkeep: dissolve useless pacts, leave alliances that have turned against a member, cut ties with a hated neighbour
  npcMaintenance(ids) {
    const gs = this.gs(), d = this.ensure(gs), mo = this.month(gs);
    d.pacts.slice().forEach(p => { if (p.type !== 'defense' || this.isPlayer(p.a) || this.isPlayer(p.b)) return; if (this.rel(p.a, p.b) < -15 && hash01(`${p.id}:${mo}:cx`) < 0.5) this.cancelPact(p.id, p.a); });
    d.alliances.slice().forEach(al => al.members.slice().forEach(m => { if (this.isPlayer(m) || al.members.length < 3) return; const bad = al.members.filter(x => x !== m && this.rel(m, x) < -25).length; if (bad >= Math.ceil((al.members.length - 1) * 0.4) && hash01(`${al.id}:${m}:${mo}:lv`) < 0.5) this.leaveAlliance(al.id, m); }));
    ids.forEach(id => { this.partners(id).forEach(o => { if (this.atWar(id, o) || this.isPlayer(id) || this.isPlayer(o)) return; const k = this.key(id, o), tn = this.tens(id, o);
      if (tn >= 62 && this.rel(id, o) < -70 && d.cut[k] == null && id < o) { d.cut[k] = mo; this.say(`${this.name(id)} و ${this.name(o)} روابط دیپلماتیک خود را قطع کردند.`, '⛔ قطع روابط', 4, [id, o]); }
      if (d.cut[k] != null && tn < 30) delete d.cut[k]; }); });
  },
  npcWarDecision(id) {
    const gs = this.gs(), d = this.ensure(gs), mo = this.month(gs), me = gs.selectedCountry, n = this.node(id), e = n.eco; if (!e.mil) return;
    const active = this.activeWars(); if (active.length >= AIC.warMaxActive || this.warsOf(id).length) return;
    if (d.mob[id] && mo > d.mob[id].until) delete d.mob[id];
    const P = this.profile(id), myS = this.strength(id), mil = this.milOf(id); if (mil < 20 || P.prio.military < 0.35) return;
    const debtR = n.c.gdp > 0 ? e.debt / n.c.gdp : 1; if (debtR > 1.0 || (e.satisfaction || 60) < 35 || n.t == null || n.t < this.revenueOf(id) * 0.04) return;
    const enemies = this.partners(id).filter(o => this.rel(id, o) <= AIC.warRel && !this.atWar(id, o)); let best = null;
    enemies.forEach(o => {
      const tn0 = this.tens(id, o), nodeO = this.node(o); if (!nodeO || !nodeO.eco || !nodeO.eco.mil) return;
      const ext = Math.max(0, Math.min(1, (-this.rel(id, o) - 92) / 8)), tn = tn0 + 25 * ext * ext * ext;      // v0.14: −92 … −100 of the relation raises the effective tension (and, below, the willingness)
      const peaceAt = d.ctr['peaceAt|' + this.key(id, o)]; if (peaceAt != null && mo - peaceAt < AIC.warCooldown) return;
      if (this.pactsBetween(id, o).some(p => p.type === 'nonagg') && P.prio.influence < 0.7) return;     // an honest country does not break a treaty lightly
      const dist = this.dist(id, o) || 99999; if (!MISSILES.some(m => (n.eco.mil.stock[m.key] || 0) >= 1 && (m.key === 'icbm' || dist <= m.range))) return;
      const oMil = this.milOf(o), defO = 1 + 0.15 * (nodeO.eco.mil.def.systems || 0), mratio = (mil + 1) / (oMil * defO + 1), support = this.alliesOf(o).filter(x => x !== id && this.rel(x, o) > 25).reduce((s, x) => s + this.strength(x), 0);
      const edge = myS * 1.1 / (this.strength(o) + 0.5 * support);
      const surprise = tn < AIC.warTension && edge >= AIC.surpriseRatio && mratio >= 5 && this.rel(id, o) <= -85 && P.prio.influence > 0.6 && P.prio.military > 0.7 && (d.ctr.surpriseAt == null || mo - d.ctr.surpriseAt >= 36) && hash01(`${id}>${o}:sp:${mo}`) < 0.05;
      if (!surprise && (tn < AIC.warTension || mratio < AIC.warRatio || edge < 0.9)) return;
      const trade = this.tradeShare(id, o), u = 0.12 * ext + 0.35 * P.prio.military + 0.3 * P.prio.influence + 0.2 * tn / 100 + 0.15 * (-this.rel(id, o) / 100) - 0.5 * P.prio.trade * Math.min(1, trade * 12) - 0.25 * P.prio.stability + 0.1 * Math.min(1, mratio / 4);
      if (u > 0.5 && (!best || u > best.u) && this.warGo(id, o)) best = { u, o, surprise, tn };   // v0.11.3: the Decision Engine is the last gate of a war decision
    });
    if (!best) return;
    const { o, surprise } = best;
    if (!surprise) {   // path: tension → mobilisation → war (mobilisation costs money and takes time)
      if (!d.mob[id] || d.mob[id].target !== o) { const cost = AIC.mobCost * this.revenueOf(id); if (this.pay(id, cost)) { d.mob[id] = { target: o, since: mo, until: mo + AIC.mobMonths }; this.addTension(id, o, 8); this.say(`${this.name(id)} نیروهای خود را در برابر ${this.name(o)} بسیج کرد.`, '🪖 بسیج نظامی', 4, [id, o]); this.remember(id, `بسیج علیه ${this.name(o)}`); } return; }
      if (mo - d.mob[id].since < 2) return;
    }
    const extB = Math.max(0, Math.min(1, (-this.rel(id, o) - 92) / 8));
    if (hash01(`${id}>${o}:war:${mo}`) > 0.35 + 0.5 * extB * extB * extB) return;      // v0.14: at −99.8 … −100 the war probability is very high (still after every gate above)
    const w = this.declareWar(id, o, { surprise, reason: surprise ? 'حملهٔ ناگهانی' : 'تنش و بسیج' }); if (w) { if (surprise) d.ctr.surpriseAt = mo; this.remember(id, `جنگ با ${this.name(o)}`); delete d.mob[id]; }
  },

  /* ================= influence index (ranking) ================= */
  influenceMap() {
    const gs = this.gs(), mo = this.month(gs), c = this._inflCache;
    if (c && c.m === mo && c.rev === this._rev && c.n === this.ensure(gs).log.length) return c.map;
    const ids = this.ids(), g = {}, mS = {}; let maxG = 0, maxM = 0, totL = 0; ids.forEach(i => { g[i] = this.gdpOf(i); mS[i] = Math.sqrt(this.milOf(i)); maxG = Math.max(maxG, g[i]); maxM = Math.max(maxM, mS[i]); totL += Math.log(1 + g[i]); });
    const raw = {}; let maxT = 0;
    const d = this.ensure(gs);
    ids.forEach(i => {
      let ties = 0; ids.forEach(j => { if (j === i) return; const r = this.rel(i, j); if (r > 10) ties += (r - 10) / 90 * Math.log(1 + g[j]); else if (r < -40) ties -= 0.15 * (-r - 40) / 60 * Math.log(1 + g[j]); });
      this.alliesOf(i).forEach(a => { ties += 0.5 * Math.log(1 + g[a]); });
      let trade = 0; d.contracts.forEach(k => { if (k.status === 'active' && (k.buyer === i || k.seller === i)) trade += k.qty * k.price; });
      let clout = 0; d.sanctions.forEach(s => { if (s.by === i) clout += SANC.level[s.level] * (1 + s.coalition.reduce((a, m) => a + (SANC.mode[m.mode] || 0.4) * Math.sqrt(g[m.id] || 0), 0) / Math.max(1, Math.sqrt(g[i]))); });
      raw[i] = { ties: Math.max(0, ties) / Math.max(1, totL), trade: Math.log(1 + 40 * trade / Math.max(0.1, g[i])), clout: Math.log(1 + clout), econ: Math.log(1 + g[i]) / Math.log(1 + maxG), mil: mS[i] / (maxM || 1), pol: Object.entries(d.infl).reduce((a, [k, v]) => a + (k.split('|').includes(i) ? Math.abs(v) / 10 : 0), 0) };
      maxT = Math.max(maxT, raw[i].ties);
    });
    const mx = k => Math.max(1e-9, ...ids.map(i => raw[i][k])), mTr = mx('trade'), mCl = mx('clout'), mPo = mx('pol'), map = {};
    ids.forEach(i => { const r = raw[i]; map[i] = Math.round(1000 * (0.25 * r.econ + 0.2 * r.mil + 0.3 * (r.ties / (maxT || 1)) + 0.1 * (r.trade / mTr) + 0.1 * (r.clout / mCl) + 0.05 * (r.pol / mPo))) / 10; });
    this._inflCache = { m: mo, rev: this._rev, n: d.log.length, map }; return map;
  },
  influence(id) { return this.influenceMap()[id] || 0; },
  recent(n = 8) { return this.ensure(this.gs()).log.slice(0, n); },
  // Overview numbers for the diplomacy menu
  overview(id) {
    const gs = this.gs(), d = this.ensure(gs), rows = this.ids().filter(x => x !== id).map(x => ({ id: x, rel: this.rel(id, x) })); const cnt = f => rows.filter(f).length;
    const riv = typeof Rivals !== 'undefined' ? Rivals.of(id) : [];
    return { friends: rows.filter(r => r.rel >= 50 || this.alliesOf(id).includes(r.id)).sort((a, b) => b.rel - a.rel), allies: this.alliesOf(id), rivals: riv, enemies: rows.filter(r => r.rel <= -50).sort((a, b) => a.rel - b.rel), neutral: cnt(r => r.rel > -20 && r.rel < 20),
      pacts: d.pacts.filter(p => p.a === id || p.b === id), alliances: this.alliancesOf(id), sanctionsOut: d.sanctions.filter(s => s.by === id || s.coalition.some(c => c.id === id)), sanctionsIn: this.sanctionsOn(id), contracts: d.contracts.filter(c => c.status === 'active' && (c.buyer === id || c.seller === id)),
      offers: this.offersFor(id), spy: d.spy.filter(o => o.by === id && o.status === 'running'), wars: this.warsOf(id) };
  }
});
