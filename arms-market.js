'use strict';
/* =========================================================
 * Global arms market (v0.12.0). Pure logic, no DOM. The player and every NPC use the SAME functions.
 *
 *  catalogue  : missile units (military.js), specialized air-defence units (data/arms-data.js) and the production TECHNOLOGY of both. Equipment and technology are
 *               completely separate: buying units never gives the technology, buying the technology never gives units.
 *  price      : production cost × arms-trade margin × scarcity × sensitivity × market index (wars, open demand) × the seller's ask. No random price anywhere.
 *  deal       : listing (a seller offers) → request (a buyer asks) → the seller answers → the WORLD VOTES → settlement (real money + real inventory / technology).
 *  vote       : every country decides through the Decision Engine of v0.11.3 (npc-engine.js: weights, tally, deterministic judgement noise) on the factors of the spec
 *               (relations, sanctions, alliances, pacts, rivalry, threat, war, trade, dependence, character, balance of power, the maker's interest …).
 *               No country is named in any rule. Weights come from the live indices of the game (economy, military, influence, trade, size) and move with them.
 *  result     : approved → seller inventory −, buyer inventory +, buyer treasury −, seller treasury +, history, news, relations; rejected / declined / failed → nothing moves.
 *  NPCs       : keep their own supply (listings) and demand (war losses, damaged defences, rivals' strength, threats) and buy / sell through the same doors.
 * ======================================================= */
const Arms = {
  ver: 1,
  gs: () => (typeof gameState !== 'undefined' ? gameState : null),
  S() { const gs = this.gs(); if (!gs || !gs.market) return null; const S = this.restore(gs.market); if (!S.seeded) { S.seeded = true; try { Dip.fresh(); this.npcList(S, 8, true); } catch (e) { console.error('Arms.seed', e); } } return S; },
  mo() { return Dip.month(this.gs()); },
  name: id => Dip.name(id),
  fnum: (n, d = 0) => Dip.fnum(n, d),
  money: b => Dip.fmoney(b),
  node: id => Military.nodeOf(Arms.gs(), id),
  isPlayer: id => !!Arms.gs() && Arms.gs().selectedCountry === id,

  /* ---------- state ---------- */
  init() { return { enabled: true, v: this.ver, seq: 1, listings: [], deals: [], idx: 1, cool: {}, ref: {}, stat: { done: 0, rejected: 0, value: 0 }, assets: [], price: {}, supply: {}, demand: {}, inventory: {}, trades: [] }; },
  restore(M) {
    let S = M.arms;
    if (!S || S.v !== this.ver) {       // v0.11.3 and older saves only have the empty module: it becomes the real market (nothing else is touched)
      const base = this.init(), old = S || {};
      S = M.arms = Object.assign(base, { seq: old.seq || 1, listings: old.listings || [], deals: old.deals || [] });
    }
    S.enabled = true; S.listings = S.listings || []; S.deals = S.deals || []; S.cool = S.cool || {}; S.ref = S.ref || {}; S.stat = S.stat || { done: 0, rejected: 0, value: 0 };
    if (!(S.idx > 0)) S.idx = 1; if (!(S.seq > 0)) S.seq = 1;
    return S;
  },
  // first start / first load of this version: some real supply is on the market from the beginning (NPC exporters, same rules as later)
  seed(M) { this.S(); },

  /* ---------- catalogue ---------- */
  d: (kind, key, tech) => ({ kind, key, tech: !!tech }),
  idOf: d => `${d.tech ? 'T' : 'U'}:${d.kind}:${d.key}`,
  fromId(id) { const [t, k, key] = String(id).split(':'); return this.d(k, key, t === 'T'); },
  valid: d => !!d && (d.kind === 'missile' ? !!MISSILE[d.key] : d.kind === 'ads' ? !!DEF[d.key] : false),
  meta(d) {
    if (d.kind === 'missile') { const m = MISSILE[d.key], a = MISSILE_ARMS[d.key]; return { fa: d.tech ? `فناوری تولید ${m.fa}` : m.fa, icon: m.icon, sens: d.tech ? a.techSens : a.sens, base: d.tech ? a.techPrice : m.price, makers: a.makers || null, slots: m.slots, noun: 'موشک' }; }
    const s = DEF[d.key]; return { fa: d.tech ? `فناوری ${s.fa}` : s.fa, icon: s.icon, sens: d.tech ? s.techSens : s.sens, base: d.tech ? s.techPrice : s.price, makers: s.makers, slots: 0, noun: 'واحد' };
  },
  makersOf(d, seller) { const m = this.meta(d).makers; return m && m.length ? m : [seller]; },
  senseOf: d => ARMS_SENS[Arms.meta(d).sens],
  all() {   // every item that exists in the catalogue (units, then technologies)
    const out = []; [false, true].forEach(tech => { MISSILES.forEach(m => out.push(this.d('missile', m.key, tech))); DEF_SYSTEMS.forEach(s => out.push(this.d('ads', s.key, tech))); }); return out;
  },
  // units the country owns / 1 when it has the technology
  have(node, d) {
    const e = node.eco; if (!e || !e.mil) return 0;
    if (d.kind === 'missile') return d.tech ? (Military.canMake(node.id, d.key) ? 1 : 0) : (e.mil.stock[d.key] || 0);
    return d.tech ? (Defense.hasTech(e, d.key) ? 1 : 0) : Defense.inv(e, d.key);
  },
  listed(seller, d) { const S = this.S(); return S.listings.reduce((a, l) => a + (l.status === 'open' && l.seller === seller && !l.tech && l.kind === d.kind && l.key === d.key ? l.left : 0), 0); },
  free(node, d) { return d.tech ? this.have(node, d) : Math.max(0, this.have(node, d) - this.listed(node.id, d)); },
  worldSupply(d) { const gs = this.gs(); let n = 0; COUNTRIES.forEach(c => { const x = Military.nodeOf(gs, c.id); if (x && x.eco && x.eco.mil) n += d.tech ? 0 : this.have(x, d); }); return n; },
  refOf(d) { const S = this.S(), k = this.idOf(d); if (!(S.ref[k] > 0)) S.ref[k] = Math.max(1, this.worldSupply(d)); return S.ref[k]; },

  /* ---------- price ---------- */
  mktIndex() { const S = this.S(); return S ? S.idx : 1; },
  updateIndex(S) {
    const wars = Dip.activeWars().length, share = Math.min(0.3, wars * 2 / Math.max(1, COUNTRIES.length)), open = S.listings.filter(l => l.status === 'open').length, req = S.deals.filter(x => x.status === 'awaiting_seller').length;
    const tens = typeof Strat !== 'undefined' && Strat.gs() ? (Strat.S().tension || 0) : 0;      // v0.14: global tension raises arms prices a little (bounded)
    S.idx = Math.round(Math.min(ARMS_PRICE.max, Math.max(ARMS_PRICE.min, 1 + 2 * share + 0.0015 * tens + ARMS_PRICE.imbalance * (req - open) / (req + open + 4))) * 1000) / 1000;
  },
  // Price of ONE unit (or of the technology) for the seller. `ask` is the seller's own premium / discount (ARMS_PRICE.askMin … askMax).
  unitPrice(sellerId, d, qty, ask) {
    const me = this.meta(d), A = ARMS_PRICE, node = this.node(sellerId);
    let scar = 1, share = 0;
    if (!d.tech) {
      const ref = this.refOf(d), sup = this.worldSupply(d), rare = 0.25 * Math.max(0, Math.min(1, 1 - Math.log10(1 + ref) / 3));
      scar = 1 + rare + A.scarcity * Math.max(0, Math.min(1, 1 - sup / ref));
      const have = node ? this.have(node, d) : 0; share = have > 0 ? A.sellerShare * Math.min(1, qty / have) : 0;
    }
    const a = Math.min(A.askMax, Math.max(A.askMin, ask || 1));
    return me.base * (1 + A.margin) * scar * (1 + share) * ARMS_SENS[me.sens].price * this.mktIndex() * a;
  },
  quote(sellerId, d, qty, ask) { qty = d.tech ? 1 : Math.max(1, Math.floor(qty)); const unit = this.unitPrice(sellerId, d, qty, ask); return { qty, unit, total: unit * qty }; },
  // the ask of an NPC seller: a stable character (small) + a bit more when it is itself in danger
  npcAsk(id) { const P = Dip.profile(id); return 0.95 + 0.2 * (hash01(id + ':ask') * 0.6 + 0.4 * P.prio.military); },

  /* ---------- vote weights ---------- */
  // Weight of every country: economy, military, influence, trade role, size. Recomputed from the live game state (cached per month / diplomacy revision).
  weights() {
    const gs = this.gs(), mo = this.mo(), c = this._wc;
    if (c && c.m === mo && c.rev === Dip._rev && c.t === gs.gameDate.getTime() && c.inv === this._invRev) return c.map;
    const ids = Dip.ids(), infl = Dip.influenceMap(), raw = {}; let mG = 1, mM = 1, mI = 1, mP = 1, mT = 1;
    ids.forEach(i => {
      const g = Dip.gdpOf(i), n = Dip.node(i), pop = n && n.c && n.c.population > 0 ? n.c.population : 0.5, r = { g: Math.log(1 + g), m: Math.sqrt(Dip.milOf(i)), f: infl[i] || 0, p: Math.log(1 + pop), t: Math.log(1 + g * (0.3 + Dip.openness(i))) };
      raw[i] = r; mG = Math.max(mG, r.g); mM = Math.max(mM, r.m); mI = Math.max(mI, r.f); mP = Math.max(mP, r.p); mT = Math.max(mT, r.t);
    });
    const map = {}; ids.forEach(i => { const r = raw[i], v = 0.30 * r.g / mG + 0.25 * r.m / mM + 0.25 * r.f / mI + 0.10 * r.t / mT + 0.10 * r.p / mP; map[i] = Math.round(56 * Math.pow(v, 3.3) * 10) / 10; });
    this._wc = { m: mo, rev: Dip._rev, t: gs.gameDate.getTime(), inv: this._invRev, map }; return map;
  },
  bump() { this._invRev = (this._invRev || 0) + 1; this._wc = null; },
  rankOf(w, id) { return Object.values(w).filter(v => v > w[id]).length + 1; },

  /* ---------- the vote ---------- */
  PHRASE: {
    rel: ['روابط نزدیک با طرف‌های معامله', 'روابط ضعیف یا تیره با خریدار'], ally: ['هم‌پیمانی با طرف‌های معامله', 'تعارض با متحدان و پیمان‌های دفاعی'], threat: ['نبود تهدید از سوی خریدار', 'افزایش تهدید منطقه‌ای'],
    mil: ['تقویت دوست و متحد', 'تغییر توازن قدرت به ضرر خود'], econ: ['منافع اقتصادی و منافع کشور سازنده', 'نبود منفعت اقتصادی'], trade: ['منافع تجاری', 'وابستگی تجاری به طرف مقابل'],
    public: ['حمایت افکار عمومی', 'فشار افکار عمومی و نگرانی امنیتی'], risk: ['ریسک پایین اشاعه و جنگ', 'ریسک اشاعه‌ی فناوری و کشیده‌شدن به جنگ'], dep: ['وابستگی به طرف‌های معامله', 'وابستگی به منابع و بازار طرف مقابل'],
    goal: ['هم‌راستایی با اهداف بلندمدت', 'تضاد با اهداف بلندمدت و منافع سازنده']
  },
  // How much the deal changes the balance of power of the BUYER (0…1.5): a new capability counts much more than more of what it already has
  impact(buyer, d, qty) {
    const me = this.meta(d), n = this.node(buyer); if (!n || !n.eco || !n.eco.mil) return 0.5;
    const has = this.have(n, d), sensW = 0.4 + 0.15 * me.sens;
    if (d.tech) return Math.min(1.5, (has ? 0.15 : 1.0) * sensW * 1.4);
    return Math.min(1.5, qty / (2 + has) * sensW * 1.4);
  },
  // factor values for country c about the deal (value > 0 = in favour). Same factor set as every other engine decision (ENG.dims).
  parts(c, deal) {
    const B = deal.buyer, S = deal.seller, d = deal, sens = this.meta(d).sens, SC = ARMS_SENS[sens].scrut, makers = this.makersOf(d, S), cl = Dip._cl;
    const rB = Dip.rel(c, B) / 100, rS = Dip.rel(c, S) / 100, sC = Dip.strength(c), sB = Dip.strength(B), imp = this.impact(B, d, d.qty), open = Dip.openness(c);
    const lvB = Dip.sanctionBetween(c, B), lvS = Dip.sanctionBetween(c, S), sancB = Dip.sanctionsOn(B).length ? 1 : 0, sancS = Dip.sanctionsOn(S).length ? 1 : 0;
    const isMaker = makers.includes(c), makerRel = makers.filter(x => x !== c).length ? makers.filter(x => x !== c).reduce((a, x) => a + Dip.rel(c, x), 0) / makers.filter(x => x !== c).length / 100 : 0;
    const warB = Dip.warsOf(B).reduce((a, w) => Math.max(a, w && w.a === B ? 1 : 0.35), 0), rival = typeof Rivals !== 'undefined' && (Rivals.of(c).includes(B) || Rivals.of(B).includes(c)) ? 1 : 0;
    const confl = Dip.conflict(c, B), allyB = Dip.alliedNow(c, B) ? 1 : 0, allyS = Dip.alliedNow(c, S) ? 1 : 0, pacts = Dip.pactsBetween(c, B).reduce((a, p) => a + (p.type === 'defense' ? 0.4 : 0.1), 0);
    const prolif = (sens >= 4 ? 1 : sens === 3 ? 0.5 : 0.1) * imp;
    const shB = Dip.partnerShares(c)[B] || 0, shS = Dip.partnerShares(c)[S] || 0, prox = Dip.prox(c, B), q = Dip.profile(c).prio, sat = Dip.satOf(c);
    const k = 1 + SC;      // sensitivity: the security factors weigh more (scrutiny)
    // salience: a small, ordinary deal does not move the whole world; a big or sensitive one does (the factor values scale with it)
    const sal = cl(0.3 + 0.35 * (sens - 1) + 0.6 * imp, 0.3, 1.3);
    const P = {
      rel: 0.6 * rB + 0.1 * rS - 0.22 * lvB - 0.05 * lvS - 0.2 * sancB - 0.03 * sancS,
      ally: 0.8 * allyB + 0.35 * allyS - 0.8 * confl + pacts,
      threat: k * (0.7 * Math.max(0, rB) * 0.3 - 0.9 * Math.max(0, -rB) * Math.min(1.5, sB / sC) * prox * (0.4 + imp) - 0.5 * rival * prox - 0.35 * Dip.tens(c, B) / 100 * (0.4 + imp) - 0.5 * warB * (1 - Math.max(0, rB))),
      mil: k * imp * (0.7 * rB - 0.6 * Math.max(0, -rB) * (0.6 + Math.max(0, Dip.pwr(B, c)))),
      econ: 0.35 * (isMaker && c === S ? 1 : 0) + 0.15 * cl(Dip.gdpR(S, c), -1, 1) * 0.5,
      trade: cl((shB + shS) * open * 8, 0, 1) * 0.7 - 0.2 * cl(Dip.depOn(c, B) * -1, -1, 0),
      public: 0.25 * rB - 0.1 * (sens - 1) - Math.max(0, 0.6 - sat) * 0.4 - 0.25 * warB * (1 - Math.max(0, rB)),
      risk: -k * (0.9 * prolif * (1 - 0.5 * Math.max(0, rB)) + 0.25 * warB * (1 - Math.max(0, rB))),
      dep: 0.5 * Dip.depOn(c, B) + 0.5 * Dip.depOn(c, S) + 0.3 * Dip.resDep(c, B) + 0.2 * Dip.resDep(c, S),
      goal: q.influence * (0.45 * rB * imp - 0.4 * Math.max(0, -rB) * imp) + (isMaker && c !== S ? -0.4 + 0.6 * Math.max(0, rB) : 0) + 0.1 * makerRel * (c !== S ? 1 : 0) + (isMaker && c === S ? 0.4 : 0) - 0.1 * SC * (1 - q.influence)
    };
    Object.keys(P).forEach(k => { P[k] *= sal; });
    return P;
  },
  // One country's vote: 'yes' | 'no' | 'abs' + the two strongest reasons (compact keys), score and weight multiplier. The seller and the buyer are the parties of the deal.
  voteOf(c, deal, W) {
    if (c === deal.seller) return { v: 'yes', role: 'seller', score: 9, rs: '' };
    if (c === deal.buyer) return { v: 'yes', role: 'buyer', score: 9, rs: '' };
    if (this.isPlayer(c) && !this.opt.autoPlayer) return { v: 'abs', score: 0, rs: '' };
    const T = Dip.tally(c, this.parts(c, deal), `${deal.id}:arms:${deal.created}`), sc = T.score, sgn = sc >= 0 ? 1 : -1;
    const band = 0.22; const v = sc >= band ? 'yes' : sc <= -band ? 'no' : 'abs';
    const pick = sg => T.rows.filter(r => Math.sign(r.x) === sg);
    const rs = (v === 'abs' ? [...pick(1).slice(0, 1), ...pick(-1).slice(0, 1)] : pick(v === 'yes' ? 1 : -1).slice(0, 2)).map(r => r.d + (r.x >= 0 ? '+' : '-')).join('|');
    return { v, score: Math.round(sc * 100) / 100, rs };
  },
  opt: { autoPlayer: true },
  reasonText(rs, v) {
    if (!rs) return ''; const out = [];
    rs.split('|').forEach(x => { const dim = x.slice(0, -1), pos = x.slice(-1) === '+', p = this.PHRASE[dim]; if (p && out.length < 2) out.push(p[pos ? 0 : 1]); });
    if (v === 'abs' && out.length === 2) return `${out[0]}، اما ${out[1]}`;
    return out.join(' و ') || (v === 'abs' ? 'منافع و نگرانی‌ها یکدیگر را متعادل کرده‌اند' : '');
  },
  // The whole vote. Everything is derived from the live state; the result decides the deal.
  runVote(deal) {
    Dip.fresh(); this.bump();
    const gs = this.gs(), W = this.weights(), sens = this.meta(deal).sens, SS = ARMS_SENS[sens], ids = Dip.ids(), makers = this.makersOf(deal, deal.seller);
    const ranked = ids.slice().sort((a, b) => W[b] - W[a]), top = new Set(ranked.slice(0, 8));
    const tot = { yes: 0, no: 0, abs: 0 }, rows = []; let wsum = 0;
    ids.forEach(c => {
      const v = this.voteOf(c, deal, W);
      let w = W[c] * (top.has(c) ? 1 + SS.major : 1) * (makers.includes(c) ? 1.5 + 0.1 * (sens - 1) : 1);   // the maker counts more (never alone: Manufacturer Weight ≠ Automatic Approval)
      w = Math.max(0.01, w); wsum += w; tot[v.v] += w; rows.push({ id: c, v: v.v, w, rs: v.rs, role: v.role || null, score: v.score, mk: makers.includes(c) });
    });
    const yes = tot.yes / wsum, no = tot.no / wsum, abs = tot.abs / wsum;
    const approved = yes >= SS.th.yes && yes >= SS.th.ratio * no;
    const pack = k => rows.filter(r => r.v === k).sort((a, b) => b.w - a.w);
    const keep = (k, n) => pack(k).slice(0, n).map(r => ({ id: r.id, w: Math.round(r.w * 10) / 10, rs: r.rs, role: r.role, mk: r.mk ? 1 : 0 }));
    return { yes, no, abs, approved, need: SS.th.yes, ratio: SS.th.ratio, sens, n: { yes: pack('yes').length, no: pack('no').length, abs: pack('abs').length },
      lists: { yes: keep('yes', 10), no: keep('no', 10), abs: keep('abs', 8) }, date: gs.gameDate.toISOString(),
      _rows: rows };
  },

  /* ---------- deals ---------- */
  listing(id) { return this.S().listings.find(l => l.id === id) || null; },
  dealById(id) { return this.S().deals.find(x => x.id === id) || null; },
  isOpenStatus: st => st === 'awaiting_seller' || st === 'awaiting_buyer',
  // seller puts equipment / technology on the market (price comes from the pricing system, only the ask can be chosen)
  list(sellerId, d, qty, opt) {
    opt = opt || {}; const S = this.S(), n = this.node(sellerId), fail = msg => ({ ok: false, msg });
    if (!this.valid(d) || !n || !n.eco || !n.eco.mil) return fail('این مورد قابل فروش نیست.');
    qty = d.tech ? 1 : Math.floor(Number(qty));
    if (!(qty >= 1)) return fail('تعداد معتبر نیست.');
    if (d.tech) { if (!this.have(n, d)) return fail('این کشور فناوری این مورد را ندارد.'); if (S.listings.some(l => l.status === 'open' && l.seller === sellerId && l.tech && l.kind === d.kind && l.key === d.key)) return fail('فناوری قبلاً برای فروش گذاشته شده است.'); }
    else if (qty > this.free(n, d)) return fail(`موجودی آزاد کافی نیست (${this.free(n, d)} واحد).`);
    if (S.listings.filter(l => l.status === 'open').length >= ARMS.maxListings) return fail('بازار پر است؛ بعداً دوباره تلاش کن.');
    const ask = opt.ask || (this.isPlayer(sellerId) ? 1 : this.npcAsk(sellerId)), q = this.quote(sellerId, d, qty, ask);
    const L = { id: S.seq++, seller: sellerId, kind: d.kind, key: d.key, tech: d.tech, qty, left: d.tech ? 1 : qty, ask, unit: q.unit, to: opt.to || null, status: 'open', created: this.mo() };
    S.listings.unshift(L); return { ok: true, listing: L };
  },
  cancelListing(id, by) {
    const L = this.listing(id); if (!L || L.status !== 'open') return { ok: false, msg: 'آگهی فعال نیست.' }; if (by && L.seller !== by) return { ok: false, msg: 'این آگهی مال شما نیست.' };
    L.status = 'cancelled'; this.S().deals.filter(x => x.listing === L.id && this.isOpenStatus(x.status)).forEach(x => this.finish(x, 'cancelled', 'آگهی لغو شد')); return { ok: true };
  },
  newDeal(seller, buyer, d, qty, origin, listing, ask) {
    const S = this.S(), q = this.quote(seller, d, qty, ask), me = this.meta(d);
    return { id: S.seq++, seller, buyer, kind: d.kind, key: d.key, tech: d.tech, qty: q.qty, unit: q.unit, total: q.total, ask: ask || 1, origin, listing: listing ? listing.id : null, status: origin === 'offer' ? 'awaiting_buyer' : 'awaiting_seller',
      sens: me.sens, created: this.mo(), res: null, vote: null, why: '' };
  },
  push(D) { const S = this.S(); S.deals.unshift(D); if (S.deals.length > ARMS.maxDeals) S.deals.length = ARMS.maxDeals; return D; },
  // common checks before a request / offer is created
  gate(seller, buyer, d, qty) {
    const fail = msg => ({ ok: false, msg }), sn = this.node(seller), bn = this.node(buyer);
    if (!sn || !bn || seller === buyer) return fail('طرف‌های معامله نامعتبر است.'); if (!this.valid(d)) return fail('مورد نامعتبر است.');
    if (!sn.eco || !sn.eco.enabled || !bn.eco || !bn.eco.enabled || sn.t == null || bn.t == null) return fail('اطلاعات اقتصادی یکی از کشورها کامل نیست.');
    if (Dip.atWar(seller, buyer)) return fail('دو کشور در جنگ‌اند و نمی‌توانند معامله کنند.');
    if (d.tech) { if (!this.have(sn, d)) return fail('فروشنده فناوری این مورد را ندارد.'); if (this.have(bn, d)) return fail('خریدار از قبل این فناوری را دارد.'); }
    return { ok: true, sn, bn };
  },
  // buyer asks a seller (from a listing, or openly). NPC sellers answer at once; a player seller finds it in his inbox.
  request(buyer, seller, d, qty, listingId) {
    const L = listingId ? this.listing(listingId) : null; qty = d.tech ? 1 : Math.floor(Number(qty));
    if (!(qty >= 1)) return { ok: false, msg: 'تعداد معتبر نیست.' };
    if (L && (L.status !== 'open' || L.seller !== seller)) return { ok: false, msg: 'آگهی دیگر فعال نیست.' };
    if (L && L.to && L.to !== buyer) return { ok: false, msg: 'این آگهی برای کشور دیگری است.' };
    if (L && !d.tech && qty > L.left) return { ok: false, msg: `فقط ${L.left} واحد باقی مانده است.` };
    const g = this.gate(seller, buyer, d, qty); if (!g.ok) return g;
    if (!d.tech && !L && qty > this.free(g.sn, d)) return { ok: false, msg: 'فروشنده این تعداد موجودی آزاد ندارد.' };
    const D = this.newDeal(seller, buyer, d, qty, 'request', L, L ? L.ask : (this.isPlayer(seller) ? 1 : this.npcAsk(seller)));
    if (L) { D.unit = L.unit; D.total = L.unit * D.qty; if (!d.tech) L.left -= qty; }
    if (g.bn.t < D.total - 1e-9) { if (L && !d.tech) L.left += qty; return { ok: false, msg: `خزانه‌ی خریدار برای ${money(D.total)} کافی نیست.` }; }
    this.push(D);
    if (this.isPlayer(seller)) { Dip.say(`${this.name(buyer)} درخواست خرید ${this.label(D)} را به ${this.name(seller)} داد.`, '🛡️ درخواست خرید تسلیحات', 2, [buyer, seller], { kind: 'arms_req' }); return { ok: true, deal: D, pending: true }; }
    return this.sellerAnswer(D);
  },
  // seller proposes a direct sale to one country
  offer(seller, buyer, d, qty, opt) {
    qty = d.tech ? 1 : Math.floor(Number(qty)); if (!(qty >= 1)) return { ok: false, msg: 'تعداد معتبر نیست.' };
    const g = this.gate(seller, buyer, d, qty); if (!g.ok) return g;
    if (!d.tech && qty > this.free(g.sn, d)) return { ok: false, msg: `موجودی آزاد کافی نیست (${this.free(g.sn, d)} واحد).` };
    const D = this.newDeal(seller, buyer, d, qty, 'offer', null, (opt && opt.ask) || (this.isPlayer(seller) ? 1 : this.npcAsk(seller)));
    this.push(D);
    if (this.isPlayer(buyer)) { Dip.say(`${this.name(seller)} پیشنهاد فروش ${this.label(D)} را به ${this.name(buyer)} داد.`, '🛡️ پیشنهاد فروش تسلیحات', 2, [seller, buyer], { kind: 'arms_req' }); return { ok: true, deal: D, pending: true }; }
    return this.buyerAnswer(D);
  },
  label(D) { const me = this.meta(D); return D.tech ? `«${me.fa}»` : `${Dip.fnum(D.qty)} ${me.fa}`; },
  // the seller's own decision (an NPC: Decision Engine; a player: approve()). Approval leads to the world vote.
  sellerAnswer(D) {
    const dec = this.isPlayer(D.seller) ? { accept: true, reason: '' } : this.sellerDecision(D);
    if (!dec.accept) return this.finish(D, 'declined', `${this.name(D.seller)} نپذیرفت${dec.reason ? ' (' + dec.reason + ')' : ''}`, true);
    return this.vote(D);
  },
  buyerAnswer(D) {
    const dec = this.isPlayer(D.buyer) ? { accept: true, reason: '' } : this.buyerDecision(D);
    if (!dec.accept) return this.finish(D, 'declined', `${this.name(D.buyer)} پیشنهاد را نپذیرفت${dec.reason ? ' (' + dec.reason + ')' : ''}`, true);
    return this.vote(D);
  },
  // player answers a pending deal
  respond(dealId, accept) {
    const D = this.dealById(dealId); if (!D || !this.isOpenStatus(D.status)) return { ok: false, msg: 'درخواست دیگر فعال نیست.' };
    const me = D.status === 'awaiting_seller' ? D.seller : D.buyer; if (!this.isPlayer(me)) return { ok: false, msg: 'این درخواست مال شما نیست.' };
    if (!accept) return this.finish(D, 'declined', 'رد شد', true);
    return D.status === 'awaiting_seller' ? this.sellerAnswer(D) : this.buyerAnswer(D);
  },
  cancelDeal(dealId, by) { const D = this.dealById(dealId); if (!D || !this.isOpenStatus(D.status)) return { ok: false }; if (by && D.buyer !== by && D.seller !== by) return { ok: false }; return this.finish(D, 'cancelled', 'لغو شد', true); },
  // the world votes; the result decides the deal
  vote(D) {
    const g = this.gate(D.seller, D.buyer, D, D.qty);
    if (!g.ok) return this.finish(D, 'failed', g.msg, true);
    const r = this.runVote(D), rows = r._rows; delete r._rows; D.vote = r; D.rows = null;
    if (!r.approved) { this.stat('rejected'); return this.finish(D, 'rejected', 'رأی‌گیری جهانی معامله را رد کرد', true); }
    return this.settle(D, rows);
  },
  // real transfer: money, units / technology; then history, news, relations. Anything missing at this moment = the deal fails and NOTHING moves.
  settle(D, rows) {
    const gs = this.gs(), S = this.node(D.seller), B = this.node(D.buyer), d = this.d(D.kind, D.key, D.tech), me = this.meta(d);
    const fail = msg => this.finish(D, 'failed', msg, true);
    if (!S || !B) return fail('کشور نامعتبر');
    const L = D.listing ? this.listing(D.listing) : null;
    if (!D.tech) { const avail = L ? this.have(S, d) : this.free(S, d); if (avail < D.qty) return fail('فروشنده دیگر موجودی کافی ندارد'); }
    else { if (!this.have(S, d)) return fail('فروشنده دیگر این فناوری را ندارد'); if (this.have(B, d)) return fail('خریدار این فناوری را قبلاً دارد'); }
    if (B.t == null || B.t < D.total - 1e-9) return fail('خزانه‌ی خریدار برای پرداخت کافی نیست');
    if (!D.tech) {
      if (d.kind === 'missile' && D.qty * me.slots > Military.freeSlots(B.eco)) return fail('ظرفیت سیلوی خریدار کافی نیست');
      if (d.kind === 'ads' && D.qty > Defense.infraFree(B.eco)) return fail('زیرساخت راداری خریدار برای استقرار کافی نیست');
    }
    // ---- money and goods move now ----
    B.t -= D.total; S.t += D.total; B.eco.milSpend = (B.eco.milSpend || 0) + D.total;
    if (d.kind === 'missile') {
      if (D.tech) B.eco.mil.ads.mtech[D.key] = true;
      else { S.eco.mil.stock[D.key] -= D.qty; B.eco.mil.stock[D.key] = (B.eco.mil.stock[D.key] || 0) + D.qty; }
    } else if (D.tech) B.eco.mil.ads.tech[D.key] = true;
    else { S.eco.mil.ads.inv[D.key] -= D.qty; B.eco.mil.ads.inv[D.key] = (B.eco.mil.ads.inv[D.key] || 0) + D.qty; const add = Math.round(0.75 * MIL.def.ammoPerSys * Defense.ammoMult(DEF[D.key]) * D.qty); if (add > 0) B.eco.mil.def.ammo = Math.min(Military.ammoCap(B.eco), B.eco.mil.def.ammo + add); }
    Military.commit(gs, S); Military.commit(gs, B);
    if (L && !D.tech && L.left <= 0) L.status = 'sold';
    this.bump(); Dip.fresh();
    this.stat('done', D.total);
    this.reactions(D, rows);
    return this.finish(D, 'completed', '', true);
  },
  stat(k, v) { const st = this.S().stat; if (k === 'done') { st.done++; st.value += v || 0; } else st[k] = (st[k] || 0) + 1; },
  // consequences for the diplomacy layer: the two parties come closer, the strongest opponents / supporters react (small, bounded, through the normal relation system)
  reactions(D, rows) {
    try {
      const scale = 0.5 + 0.5 * D.sens / 3, w = this.weights();
      Dip.shift(D.seller, D.buyer, Math.min(6, 2 + 0.6 * D.sens) * scale, 'arms');
      const big = (rows || []).filter(r => !r.role && (r.v === 'no' || r.v === 'yes')).sort((a, b) => b.w - a.w).slice(0, 8);
      big.forEach(r => {
        if (r.v === 'no') { Dip.shift(r.id, D.buyer, -Math.min(3, 0.8 + 0.4 * D.sens), 'armsopp'); if (D.sens >= 3 && Dip.rel(r.id, D.buyer) < -15) Dip.addTension(r.id, D.buyer, 2 + D.sens); }
        else Dip.shift(r.id, D.buyer, 0.4, 'arms');
      });
    } catch (e) { console.error('Arms.reactions', e); }
  },
  finish(D, status, why, announce) {
    const L = D.listing ? this.listing(D.listing) : null;
    if (L && !D.tech && status !== 'completed' && (D.status === 'awaiting_seller' || D.status === 'awaiting_buyer' || D.status === 'approved' || true)) { if (!D.released) { L.left += D.qty; D.released = true; } }
    D.status = status; D.why = why || ''; D.resolved = this.mo();
    if (L && L.status === 'open' && L.left <= 0 && !D.tech) L.status = 'sold';
    if (announce) this.news(D);
    return { ok: status === 'completed', deal: D, status, msg: why || '', vote: D.vote };
  },
  news(D) {
    const me = this.meta(D), a = this.name(D.seller), b = this.name(D.buyer), what = this.label(D), v = D.vote;
    const pc = x => Dip.fnum(Math.round(x * 100)) + '٪', big = D.sens >= 3 || this.isPlayer(D.seller) || this.isPlayer(D.buyer), meta = { kind: 'arms_deal', parties: [D.seller, D.buyer], lvl: D.sens >= 5 ? 3 : D.sens >= 3 ? 2 : 1, value: D.total };
    if (D.status === 'completed') { if (big || D.total >= 0.3) Dip.say(`${a} ${what} به ${b} فروخت (${v ? pc(v.yes) + ' موافق در رأی‌گیری جهانی' : 'تأیید شد'}؛ ارزش ${this.money(D.total)}).`, '🛡️ معامله تسلیحاتی', D.sens >= 3 ? 4 : 2, [D.seller, D.buyer], meta); }
    else if (D.status === 'rejected') { if (big) Dip.say(`رأی‌گیری جهانی فروش ${what} از ${a} به ${b} را رد کرد (${pc(v.yes)} موافق، ${pc(v.no)} مخالف).`, '🛡️ معامله تسلیحاتی رد شد', D.sens >= 3 ? 4 : 2, [D.seller, D.buyer], { ...meta, kind: 'arms_block' }); }
  },
  // the seller of an old open deal can no longer answer: it expires
  expire() {
    const S = this.S(), mo = this.mo();
    S.deals.filter(x => this.isOpenStatus(x.status) && mo - x.created >= ARMS.expireMonths).forEach(x => this.finish(x, 'expired', 'مهلت پاسخ تمام شد', false));
    S.listings.filter(l => l.status === 'open' && mo - l.created >= 12 && !this.isPlayer(l.seller)).forEach(l => { l.status = 'expired'; });
    S.listings = S.listings.filter(l => l.status === 'open' || mo - l.created < 18).slice(0, 120);
  },

  /* ---------- decisions of the parties (Decision Engine) ---------- */
  // How much a country would WANT to give this item away: its own need (war, stock), the buyer (relations, threat, sanctions), the price, its character
  sellerDecision(D) {
    try {
      const S = D.seller, B = D.buyer, n = this.node(S), cl = Dip._cl, rB = Dip.rel(S, B) / 100, me = this.meta(D), d = this.d(D.kind, D.key, D.tech);
      const own = this.have(n, d), left = d.tech ? 1 : (own - D.qty) / Math.max(1, own), war = Dip.warsOf(S).length ? 1 : 0, thr = Dip.threatOf(S), pw = Dip.profile(S).pw, sB = Dip.strength(B), sS = Dip.strength(S);
      const lvB = Dip.sanctionBetween(S, B), enemyOf = Dip.conflict(S, B), imp = this.impact(B, d, D.qty);
      const parts = {
        rel: 0.9 * rB - 0.3 * lvB, ally: 0.5 * (Dip.alliedNow(S, B) ? 1 : 0) - 0.9 * enemyOf, threat: -0.9 * Math.max(0, -rB) * Math.min(1.5, sB / sS) * Dip.prox(S, B) * (0.4 + imp) - 0.3 * Dip.tens(S, B) / 100,
        mil: -0.7 * (1 - left) * (0.4 + war + thr) * (d.tech ? 0 : 1), econ: 0.9 * cl(D.total / Math.max(0.05, Dip.revenueOf(S)) * 4, 0, 1.2) + 0.2 * (Dip.treasuryOf(S) < Dip.revenueOf(S) * 0.15 ? 1 : 0),
        trade: 0.4 * cl((Dip.partnerShares(S)[B] || 0) * Dip.openness(S) * 8, 0, 1), public: -0.05 * (me.sens - 1) - 0.25 * war, risk: -0.5 * imp * (me.sens >= 4 ? 1 : 0.4) * (1 - 0.6 * Math.max(0, rB)) - 0.4 * war, dep: 0.3 * Dip.depOn(S, B), goal: Dip.profile(S).prio.influence * 0.5 * Math.max(0, rB) - 0.15 * (me.sens - 2) * (1 - pw)
      };
      const need = D.listing ? -0.8 : 0.0;       // a seller that put the item on the market itself only refuses a buyer it really distrusts (enemy, sanctioned, at war); an open request is judged on its merits
      const T = Dip.tally(S, parts, `${D.id}:sell`); return { accept: T.score >= need && !(D.listing && (rB < -0.5 || lvB >= 3)), score: T.score, reason: Dip.reasonOf(T.rows, 2, T.score >= need ? 1 : -1) };
    } catch (e) { console.error('Arms.sellerDecision', e); return { accept: true, reason: '' }; }
  },
  buyerDecision(D) {
    try {
      const S = D.seller, B = D.buyer, n = this.node(B), cl = Dip._cl, rS = Dip.rel(B, S) / 100, d = this.d(D.kind, D.key, D.tech), q = Dip.profile(B).prio;
      const need = this.needOf(n, d), afford = this.budget(n) >= D.total ? 1 : 0, lvS = Dip.sanctionBetween(B, S);
      const parts = { rel: 0.8 * rS - 0.3 * lvS, ally: 0.4 * (Dip.alliedNow(B, S) ? 1 : 0), threat: 0.6 * Dip.threatOf(B) * need, mil: 0.8 * need, econ: 0.5 * afford - 0.7 * (1 - afford) - 0.6 * cl(D.total / Math.max(0.05, Dip.revenueOf(B)) * 1.5, 0, 1), trade: 0.3 * Dip.depOn(B, S), public: -0.1, risk: -0.1 * Dip.warsOf(B).length, dep: 0.4 * Dip.depOn(B, S), goal: q.military * 0.6 - 0.2 };
      const T = Dip.tally(B, parts, `${D.id}:buy`); return { accept: afford && T.score >= 0.1, score: T.score, reason: afford ? Dip.reasonOf(T.rows, 2, T.score >= 0.1 ? 1 : -1) : 'بودجه‌ی کافی ندارد' };
    } catch (e) { console.error('Arms.buyerDecision', e); return { accept: true, reason: '' }; }
  },

  /* ---------- NPC demand and supply ---------- */
  budget(n) {
    const e = n.eco, lb = e.lastBudget, floor = Economy.floor(e), rev = lb ? lb.revenue : (n.c.gdp || 0) * 0.2;
    return Math.max(0, Math.min(ARMS.npc.spendRev * rev, ARMS.npc.spendCash * Math.max(0, n.t - floor)));
  },
  // 0…1: how much this country needs the item now (war losses, shortage against its target, damaged defences)
  needOf(n, d) {
    const e = n.eco, m = e.mil; if (!m) return 0; const id = n.id, war = Dip.warsOf(id).length > 0, thr = Dip.threatOf(id);
    if (d.kind === 'missile') {
      if (d.tech) return Military.canMake(id, d.key) ? 0 : Math.min(1, (war ? 0.5 : 0) + 0.8 * thr);
      const target = Military.stockTarget(n, d.key), have = (m.stock[d.key] || 0) + m.queue.filter(o => o.type === d.key).reduce((a, o) => a + o.qty - o.delivered, 0);
      return target > 0 ? Math.max(0, Math.min(1, (target - have) / target)) * (war ? 1 : 0.5 + 0.5 * thr) : 0;
    }
    const A = Defense.A(e); if (!A) return 0;
    if (d.tech) return A.tech[d.key] ? 0 : Math.min(1, (war ? 0.4 : 0) + 0.6 * thr) * (Defense.total(e) > 0 ? 0.6 : 0.3);
    const base = A.base[d.key] || 0, lost = A.lost[d.key] || 0;
    return Math.min(1, (base > (A.inv[d.key] || 0) ? (base - A.inv[d.key]) / Math.max(1, base) : 0) * 0.8 + (lost > 0 ? 0.2 : 0) + (war || thr > 0.5 ? 0.15 * (A.inv[d.key] || 0 ? 0 : 1) : 0));
  },
  // What an NPC wants to buy now: [{ d, qty, urgency }], strongest need first (only when it is at war / threatened / short, and can pay)
  needs(n) {
    if (!Military.ready(n) || !n.eco.lastBudget) return [];
    const e = n.eco, m = e.mil, id = n.id, out = [], war = Dip.warsOf(id).length > 0, thr = Dip.threatOf(id);
    if (!war && thr < 0.35 && !(e.war && e.war.damage > 0)) return out;
    MISSILES.forEach(x => {
      if (!Military.canMake(id, x.key) && !(m.stock[x.key] > 0) && !Military.canMake(id, 'short')) return;
      const d = this.d('missile', x.key, false), u = this.needOf(n, d); if (u < 0.3) return;
      const target = Military.stockTarget(n, x.key), have = (m.stock[x.key] || 0); out.push({ d, qty: Math.max(1, Math.ceil((target - have) * 0.5)), urgency: u });
    });
    DEF_SYSTEMS.forEach(s => {
      const A = Defense.A(e), d = this.d('ads', s.key, false), u = this.needOf(n, d), base = A.base[s.key] || 0; if (u < 0.3 || base <= 0 || A.tech[s.key]) return;     // a country that can build it itself uses its own production
      out.push({ d, qty: Math.max(1, base - (A.inv[s.key] || 0)), urgency: u });
    });
    // technology: only a rich country in a real danger, one at a time
    if (war && n.t > Dip.revenueOf(id) * 3) ['icbm', 'hypersonic', 'ballistic', 'cruise'].forEach(k => { const d = this.d('missile', k, true), u = this.needOf(n, d); if (u >= 0.4 && Dip.profile(id).prio.military > 0.5) out.push({ d, qty: 1, urgency: u * 0.6 }); });
    return out.sort((a, b) => b.urgency - a.urgency);
  },
  npcBuy(S, n, ctx) {
    const id = n.id, mo = this.mo(); if (S.cool[id] != null && mo - S.cool[id] < ARMS.npc.minGap) return false;
    const budget = this.budget(n); if (!(budget > 0)) return false;
    const burnt = new Set(S.deals.filter(x => x.buyer === id && (x.status === 'rejected' || x.status === 'declined') && mo - (x.resolved || x.created) < 12).map(x => x.seller + '|' + x.key + '|' + (x.tech ? 1 : 0)));
    let best = null;
    this.needs(n).slice(0, 4).forEach(nd => {
      const d = nd.d;
      S.listings.forEach(L => {
        if (L.status !== 'open' || L.seller === id || L.tech !== d.tech || L.kind !== d.kind || L.key !== d.key || (L.to && L.to !== id)) return;
        const q = d.tech ? 1 : Math.min(L.left, nd.qty, Math.max(1, Math.floor(budget / Math.max(1e-9, L.unit)))); if (q < 1 || L.unit * q > budget) return;
        if (Dip.atWar(L.seller, id) || Dip.sanctionBetween(L.seller, id) >= 3) return;
        const u = nd.urgency + 0.8 * Dip.rel(id, L.seller) / 100 - 0.15 * Math.log(1 + L.unit * 100) + 0.01 * q - (burnt.has(L.seller + '|' + L.key + '|' + (L.tech ? 1 : 0)) ? 2 : 0);
        if (!best || u > best.u) best = { L, q, u, d };
      });
    });
    if (!best) return false;
    S.cool[id] = mo;
    const r = this.request(id, best.L.seller, best.d, best.q, best.L.id);
    if (r && (r.status === 'rejected' || r.status === 'declined')) S.cool[id] = mo - (ARMS.npc.minGap - 2);      // refused: it looks for another seller soon
    return true;
  },
  // NPC exporters: stock above what they keep (never at war) goes on the market, a quarter at a time; technology only rarely and only the less sensitive
  npcList(S, maxN, force) {
    const gs = this.gs(), mo = this.mo(); let n = 0, ids = Dip.ids().filter(id => !this.isPlayer(id));
    ids = ids.map(id => ({ id, h: hash01(`${id}:${mo}:arms:list`) })).sort((a, b) => a.h - b.h).map(x => x.id);
    for (const id of ids) {
      if (n >= maxN) break; const nd = this.node(id); if (!nd || !Military.ready(nd) || !nd.eco.lastBudget && !force) continue;
      if (Dip.warsOf(id).length || Dip.threatOf(id) > 0.55) continue; if (!force && hash01(`${id}:${mo}:arms:g`) > 0.25) continue;
      const tier = Military.tierOf(nd.c); if (tier > 3) continue;
      const opts = [];
      MISSILES.forEach(x => { const d = this.d('missile', x.key, false), have = this.free(nd, d), tgt = Military.stockTarget(nd, x.key); if (have >= 4 && have > tgt * 0.9) opts.push({ d, qty: Math.max(1, Math.floor(have * ARMS.npc.listShare)) }); });
      DEF_SYSTEMS.forEach(s => { const d = this.d('ads', s.key, false), have = this.free(nd, d), A = Defense.A(nd.eco); if (have >= 3 && A && have > (A.base[s.key] || 0) * 0.9) opts.push({ d, qty: Math.max(1, Math.floor(have * 0.2)) }); });
      if (hash01(`${id}:${mo}:arms:t`) < 0.04) { const tk = [...MISSILES.map(x => this.d('missile', x.key, true)), ...DEF_SYSTEMS.map(s => this.d('ads', s.key, true))].filter(d => this.meta(d).sens <= 4 && this.have(nd, d)); if (tk.length) opts.push({ d: tk[Math.floor(hash01(id + mo + 'tk') * tk.length)], qty: 1 }); }
      if (!opts.length) continue;
      const pick = opts[Math.floor(hash01(`${id}:${mo}:arms:p`) * opts.length)];
      if (S.listings.some(l => l.status === 'open' && l.seller === id && l.kind === pick.d.kind && l.key === pick.d.key && l.tech === pick.d.tech)) continue;
      if (this.list(id, pick.d, pick.qty).ok) n++;
    }
    return n;
  },
  // Market step (every 2 months): running costs, expiries, price index, NPC supply and demand
  step(M, nodes, ctx) {
    const S = this.restore(M); this.seed(M);
    try {
      (nodes || []).forEach(n => { if (n && n.eco && n.eco.mil && n.eco.mil.ads) Defense.payUpkeep(n, ctx.months || 2); });
      Dip.fresh(); this.expire(); this.updateIndex(S);
      this.npcList(S, ARMS.npc.listings);
      const gs = this.gs(), ids = Dip.ids().filter(id => !this.isPlayer(id)), mo = this.mo(); let budget = ARMS.npc.requests;
      const order = ids.map(id => ({ id, h: hash01(`${id}:${mo}:arms:buy`) })).sort((a, b) => a.h - b.h);
      for (const o of order) { if (budget <= 0) break; const n = this.node(o.id); if (!n || !n.eco || !n.eco.enabled) continue; if (this.npcBuy(S, n, ctx)) budget--; }
    } catch (e) { console.error('Arms.step', e); }
  }
};
Object.assign(Dip.WHY, { arms: 'معامله تسلیحاتی', armsopp: 'اعتراض به معامله تسلیحاتی' });
if (typeof Market !== 'undefined') Market.modules.arms = { step: (M, nodes, ctx) => Arms.step(M, nodes, ctx) };
if (typeof module !== 'undefined') module.exports = { Arms };
