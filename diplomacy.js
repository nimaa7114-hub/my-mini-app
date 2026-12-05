'use strict';
/* =========================================================
 * Diplomacy core (v0.10.2): relations, tension, pacts / alliances, offers (with real acceptance logic), actions, wars.
 *
 *  - Relations are SYMMETRIC: one number per unordered pair {a,b}. Stored internally in a "raw" scale and squashed with
 *    rel = 100·tanh(raw / 80), so mid-range moves easily and ±100 is almost out of reach. Only the DEVIATION from the start-up value is saved
 *    (gameState.dip.dev), start-up values are rebuilt from data/diplomacy-data.js (+ Rivals), so old saves and reloads stay consistent.
 *  - rel = baseline + remembered events (decaying) + LIVE terms of treaties / sanctions / war / contracts / tension (never stored twice).
 *  - Everything a country pays goes through its treasury (Dip.pay); nothing here creates money, resources, buildings or missiles.
 *  - The player and every NPC use the same functions (Dip.act / Dip.respond); NPCs are driven by diplomacy-ai.js.
 *  Extended by diplomacy-econ.js (sanctions, trade contracts, intelligence) and diplomacy-ai.js (NPC decisions, time step).
 * ======================================================= */
const DIPC = {
  scale: 80, cap: 100,
  devDecay: 0.94,          // per step (2 months): remembered events fade (treaties / sanctions / war are live terms and do not fade)
  tensionDecay: 0.92,
  maxShift: 30,            // largest single raw shift
  live: { defense: 16, alliance: 10, nonagg: 5, sanction: { limited: -14, broad: -24, severe: -34 }, war: -70, contract: 3, contractMax: 9, tension: 0.3, cut: -12, intel: 0 },
  credStart: 70,
  offerMonths: 6, helpMonths: 3,
  improve: { gain: 4, cooldown: 4, costGdp: 0.0006, minCost: 0.02 },
  stages: [[75, 'آستانهٔ جنگ'], [60, 'بسیج و قطع روابط'], [40, 'بحران و تهدید'], [20, 'تنش'], [0, 'آرام']]
};
const REL_LABELS = [[80, 'روابط بسیار نزدیک', 'vclose'], [50, 'روابط دوستانه', 'friend'], [20, 'روابط مثبت', 'pos'], [-19, 'روابط خنثی', 'neutral'], [-49, 'روابط سرد', 'cold'], [-79, 'روابط خصمانه', 'hostile'], [-101, 'دشمنی شدید', 'enemy']];
const DIP_ACTIONS = [
  { key: 'alliance', icon: '🤝', fa: 'پیشنهاد اتحاد' }, { key: 'defense', icon: '🛡️', fa: 'پیشنهاد پیمان دفاعی' }, { key: 'nonagg', icon: '🕊️', fa: 'پیشنهاد پیمان عدم تجاوز' },
  { key: 'aid_give', icon: '💰', fa: 'پیشنهاد کمک مالی' }, { key: 'aid_ask', icon: '💰', fa: 'درخواست کمک مالی' }, { key: 'threat', icon: '⚔️', fa: 'تهدید نظامی' },
  { key: 'sanction', icon: '🚫', fa: 'اعمال تحریم' }, { key: 'trade', icon: '📦', fa: 'پیشنهاد قرارداد تجاری' }, { key: 'peace', icon: '🕊️', fa: 'پیشنهاد صلح' },
  { key: 'improve', icon: '🤝', fa: 'تلاش برای بهبود روابط' }
];

const Dip = {
  _rev: 0, _idx: null, _pairs: null, _cache: {}, _rc: {}, _dist: {}, buf: [],
  // _rc: relation / tension memo (cleared whenever treaties, sanctions or wars change); _cache: per-step caches (strength, trade weights, profiles) cleared by step() / fresh()
  touch() { this._rev++; this._idx = null; this._rc = {}; },
  fresh() { this._cache = {}; this._rc = {}; this._idx = null; },
  dist(a, b) { const k = this.key(a, b); if (this._dist[k] === undefined) { const v = typeof Military !== 'undefined' ? Military.distance(a, b) : null; this._dist[k] = v == null ? null : v; } return this._dist[k]; },
  gs() { return typeof gameState !== 'undefined' ? gameState : null; },
  month(gs) { gs = gs || this.gs(); return gs.gameDate.getUTCFullYear() * 12 + gs.gameDate.getUTCMonth(); },
  key: (a, b) => a < b ? a + '|' + b : b + '|' + a,
  name(id) { const c = COUNTRIES.find(x => x.id === id); return c ? c.nameFa : id; },
  cinfo(id) { return COUNTRIES.find(x => x.id === id) || null; },
  ids() { return COUNTRIES.map(c => c.id); },
  node(id) { const gs = this.gs(); return gs ? Military.nodeOf(gs, id) : null; },
  isPlayer(id) { const gs = this.gs(); return !!gs && gs.selectedCountry === id; },
  fnum: (n, d = 0) => (typeof fa === 'function' ? fa(n, d) : String(Math.round(n))),
  fmoney: b => (typeof money === 'function' ? money(b) : '$' + b.toFixed(2) + 'B'),

  /* ---------------- state ---------------- */
  ensure(gs) {
    gs = gs || this.gs(); let d = gs.dip;
    if (!d || typeof d !== 'object') d = gs.dip = {};
    if (this._dipRef !== d) { this._dipRef = d; this._rev++; this.fresh(); }
    d.v = 1; ['dev', 'tension', 'cut', 'npc', 'intel', 'cred', 'counter', 'mob', 'ctr', 'infl', 'tshift'].forEach(k => { if (!d[k] || typeof d[k] !== 'object' || Array.isArray(d[k])) d[k] = {}; });
    ['pacts', 'alliances', 'sanctions', 'contracts', 'spy', 'offers', 'wars', 'log', 'spyLog'].forEach(k => { if (!Array.isArray(d[k])) d[k] = []; });
    d.nextId = d.nextId || 1; d.last = d.last || null;
    if (!d.seeded) { d.seeded = true; this.seed(gs, d); }
    return d;
  },
  seed(gs, d) {
    const m = this.month(gs), valid = new Set(this.ids());
    Object.entries(DIP_BLOCS).forEach(([k, b]) => { if (!b.alliance) return; d.alliances.push({ id: d.nextId++, name: b.fa, bloc: k, defense: true, members: b.members.filter(x => valid.has(x)), founder: b.members[0], created: m }); });
    DIP_DEFENSE_PACTS.forEach(([a, b]) => { if (valid.has(a) && valid.has(b)) d.pacts.push({ id: d.nextId++, type: 'defense', a, b, start: m, end: null, breaches: 0 }); });
    DIP_SANCTIONS.forEach(s => {
      if (!valid.has(s.by) || !valid.has(s.target)) return;
      d.sanctions.push({ id: d.nextId++, by: s.by, target: s.target, level: s.level, domains: s.domains.slice(), start: m, coalition: s.coalition.filter(x => valid.has(x[0])).map(x => ({ id: x[0], mode: x[1] })), reactions: {}, retaliation: false, seed: true });
    });
    this.touch();
  },

  /* ---------------- cached structure ---------------- */
  index(gs) {
    if (this._idx && this._idx.d === gs.dip && this._idx.rev === this._rev) return this._idx;
    const d = this.ensure(gs), I = { d, rev: this._rev, anyWar: false, pact: {}, member: {}, sanc: {}, war: {}, warOf: {}, contr: {}, allies: {} };
    const add = (o, k, v) => { (o[k] = o[k] || []).push(v); };
    d.pacts.forEach(p => { add(I.pact, this.key(p.a, p.b), p); if (p.type === 'defense') { add(I.allies, p.a, p.b); add(I.allies, p.b, p.a); } });
    d.alliances.forEach(al => al.members.forEach(m => { (I.member[m] = I.member[m] || new Set()).add(al.id); if (al.defense) al.members.forEach(x => { if (x !== m) add(I.allies, m, x); }); }));
    d.sanctions.forEach(s => { add(I.sanc, s.by + '>' + s.target, s); s.coalition.forEach(c => { if (c.mode !== 'ignore') add(I.sanc, c.id + '>' + s.target, { ...s, by: c.id, joined: true, level: c.mode === 'limited' ? this.lowerLevel(s.level) : s.level }); }); });
    d.wars.forEach(w => { if (w.end != null) return; I.anyWar = true; I.war[this.key(w.a, w.b)] = w; [w.a, w.b].forEach(x => add(I.warOf, x, w)); (w.sideA || []).forEach(x => add(I.warOf, x, w)); (w.sideB || []).forEach(x => add(I.warOf, x, w)); });
    d.contracts.forEach(c => { if (c.status === 'active') add(I.contr, this.key(c.buyer, c.seller), c); });
    this._idx = I; return I;
  },
  lowerLevel: l => l === 'severe' ? 'broad' : 'limited',
  atWar(a, b) { const gs = this.gs(); return !!this.index(gs).war[this.key(a, b)] || this.fightsAgainst(a, b); },
  fightsAgainst(a, b) {
    const I = this.index(this.gs()); return (I.warOf[a] || []).some(w => { const A = new Set([w.a, ...(w.sideA || [])]), B = new Set([w.b, ...(w.sideB || [])]); return (A.has(a) && B.has(b)) || (B.has(a) && A.has(b)); });
  },
  warsOf(id) { const I = this.index(this.gs()); return (I.warOf[id] || []).filter((w, i, arr) => arr.indexOf(w) === i); },
  alliesOf(id) { return [...new Set(this.index(this.gs()).allies[id] || [])]; },
  alliancesOf(id) { const gs = this.gs(), d = this.ensure(gs); return d.alliances.filter(al => al.members.includes(id)); },
  // v0.11.3: every country that has an alliance (member of the same alliance) or a defence pact with `id` right now, from the live data; alliance wins over a pact
  partnersOf(id) {
    const d = this.ensure(this.gs()), out = {};
    d.pacts.forEach(p => { if (p.type !== 'defense' || (p.a !== id && p.b !== id)) return; const o = p.a === id ? p.b : p.a; out[o] = out[o] || 'defense'; });
    d.alliances.forEach(al => { if (!al.defense || !al.members.includes(id)) return; al.members.forEach(m => { if (m !== id) out[m] = 'alliance'; }); });
    return Object.keys(out).map(c => ({ id: c, type: out[c] })).sort((a, b) => (a.type === b.type ? 0 : a.type === 'alliance' ? -1 : 1) || this.gdpOf(b.id) - this.gdpOf(a.id));
  },
  pactsBetween(a, b) { return this.index(this.gs()).pact[this.key(a, b)] || []; },
  sanctionsOn(target) { return this.ensure(this.gs()).sanctions.filter(s => s.target === target); },
  sanctionBetween(a, b) {   // strongest effective sanction level between the pair, either direction
    const I = this.index(this.gs()), R = this.SLV; let m = 0; const x = I.sanc[a + '>' + b], y = I.sanc[b + '>' + a];
    if (x) x.forEach(s => { m = Math.max(m, R[s.level] || 0); }); if (y) y.forEach(s => { m = Math.max(m, R[s.level] || 0); }); return m;
  },
  SLV: { limited: 1, broad: 2, severe: 3 },

  /* ---------------- baseline ---------------- */
  pairMap() {
    if (this._pairs) return this._pairs;
    const sum = {}, cnt = {};
    DIP_PAIRS.forEach(([a, b, v]) => { const k = this.key(a, b); sum[k] = (sum[k] || 0) + v; cnt[k] = (cnt[k] || 0) + 1; });
    const m = {}; Object.keys(sum).forEach(k => { m[k] = sum[k] / cnt[k]; });
    this.camp = {}; Object.entries(DIP_CAMPS).forEach(([n, c]) => c.ids.forEach(id => { if (!this.camp[id]) this.camp[id] = { side: (n === 'west' || n === 'westSoft') ? 1 : -1, w: c.w }; }));
    this.blocOf = {}; Object.entries(DIP_BLOCS).forEach(([k, b]) => b.members.forEach(id => { (this.blocOf[id] = this.blocOf[id] || []).push(k); }));
    return (this._pairs = m);
  },
  toRaw: v => DIPC.scale * Math.atanh(Math.max(-97, Math.min(97, v)) / 100),
  squash: raw => Math.max(-DIPC.cap, Math.min(DIPC.cap, 100 * Math.tanh(raw / DIPC.scale))),
  // Start-up relation of a pair (raw scale) + tags that explain it. Pure function of the data files: nothing of it is saved.
  baseline(a, b) {
    const pm = this.pairMap(), k = this.key(a, b); this._base = this._base || {};
    const hit = this._base[k]; if (hit) return hit;
    const tags = [], ca = this.cinfo(a), cb = this.cinfo(b); let raw, parts = [];
    const shared = (this.blocOf[a] || []).filter(x => (this.blocOf[b] || []).includes(x));
    shared.forEach(x => tags.push('هم‌بلوک: ' + DIP_BLOCS[x].fa));
    const riv = typeof Rivals !== 'undefined' && (Rivals.of(a).includes(b) || Rivals.of(b).includes(a));
    if (riv) tags.push('رقیب');
    if (pm[k] != null) { raw = this.toRaw(pm[k]); parts.push({ fa: 'پیشینه و منافع شناخته‌شدهٔ دو کشور', v: raw }); }
    else {
      raw = 0;
      const A = this.camp[a], B = this.camp[b];
      if (A && B) { const v = A.side * B.side * A.w * B.w * 12; raw += v; parts.push({ fa: v >= 0 ? 'قرابت سیاسی (اردوگاه مشترک)' : 'تقابل اردوگاه‌ها', v }); }
      let tie = 0; shared.forEach(x => { tie += DIP_BLOCS[x].tie; }); if (tie) { raw += tie; parts.push({ fa: 'عضویت در بلوک مشترک', v: tie }); }
      if (riv) { raw -= 26; parts.push({ fa: 'رقابت (فهرست رقبا)', v: -26 }); }
      if (ca && cb && ca.continent && ca.continent === cb.continent) { raw += 3; parts.push({ fa: 'همسایگی قاره‌ای', v: 3 }); }
      const d = this.dist(a, b);
      if (d != null && d > 12000) { raw -= 2; parts.push({ fa: 'فاصلهٔ زیاد', v: -2 }); }
    }
    if (pm[k] != null && riv) parts.push({ fa: 'رقابت (در پیشینه لحاظ شده)', v: 0 });
    return (this._base[k] = { raw, parts, tags });
  },

  /* ---------------- live terms ---------------- */
  live(a, b, gs) {
    gs = gs || this.gs(); const I = this.index(gs), d = gs.dip, L = DIPC.live, k = this.key(a, b), out = []; let sum = 0;
    const put = (fa, v) => { if (!v) return; out.push({ fa, v }); sum += v; };
    const pk = I.pact[k]; if (pk) pk.forEach(p => put(p.type === 'defense' ? 'پیمان دفاعی' : 'پیمان عدم تجاوز', p.type === 'defense' ? L.defense : L.nonagg));
    const ma = I.member[a], mb = I.member[b]; if (ma && mb) { let n = 0; ma.forEach(x => { if (mb.has(x)) n++; }); if (n) put('عضویت در اتحاد مشترک', L.alliance); }
    const sl = this.sanctionBetween(a, b); if (sl) put('تحریم فعال', [0, L.sanction.limited, L.sanction.broad, L.sanction.severe][sl]);
    if (I.war[k] || (I.anyWar && this.fightsAgainst(a, b))) put('وضعیت جنگ', L.war);
    const nc = I.contr[k] ? I.contr[k].length : 0; if (nc) put('قراردادهای تجاری فعال', Math.min(L.contractMax, nc * L.contract));
    const t = this.tens(a, b); if (t > 10) put('تنش', -(t - 10) * L.tension);
    if (d.cut[k] != null) put('قطع روابط دیپلماتیک', L.cut);
    const inf = d.infl[k]; if (inf) put('نفوذ سیاسی', inf);
    return { sum, items: out };
  },
  devOf(a, b) { return this.gs().dip.dev[this.key(a, b)] || null; },
  raw(a, b, gs) {
    if (a === b) return 0;
    const dv = this.devOf(a, b);
    return this.baseline(a, b).raw + (dv ? dv.d : 0) + this.live(a, b, gs).sum;
  },
  rel(a, b) {
    if (a === b) return 100; const k = this.key(a, b), m = this._rc.r || (this._rc.r = {}); if (m[k] !== undefined) return m[k];
    return (m[k] = Math.round(this.squash(this.raw(a, b))));
  },
  label(r) { const x = REL_LABELS.find(l => r >= l[0]) || REL_LABELS[REL_LABELS.length - 1]; return { fa: x[1], key: x[2] }; },
  // Why the relation is what it is: every term in relation points (scaled to the current relation so they add up), largest first
  reasons(a, b) {
    const gs = this.gs(), B = this.baseline(a, b), dv = this.devOf(a, b), lv = this.live(a, b, gs), rawAll = this.raw(a, b, gs), rel = this.squash(rawAll);
    const f = rawAll ? rel / rawAll : 1, rows = [];
    B.parts.forEach(p => { if (p.v) rows.push({ fa: p.fa, v: p.v * f }); });
    lv.items.forEach(p => rows.push({ fa: p.fa, v: p.v * f }));
    if (dv) Object.entries(dv.why || {}).forEach(([k, v]) => { if (Math.abs(v) >= 0.4) rows.push({ fa: this.WHY[k] || k, v: v * f }); });
    return { rel: Math.round(rel), rows: rows.filter(r => Math.abs(r.v) >= 0.5).sort((x, y) => Math.abs(y.v) - Math.abs(x.v)).slice(0, 7).map(r => ({ fa: r.fa, v: Math.round(r.v) })), tags: B.tags };
  },
  // Move a relation by `delta` RELATION POINTS (as seen by the players). Near ±100 the same event moves less (nonlinear), never more than maxShift raw.
  shift(a, b, delta, why) {
    if (a === b || !delta) return 0;
    const gs = this.gs(), d = this.ensure(gs), k = this.key(a, b), r = this.rel(a, b);
    const slope = 1.25 * (1 - Math.pow(r / 100, 2)); let raw = delta / Math.max(0.06, slope);
    raw = Math.max(-DIPC.maxShift, Math.min(DIPC.maxShift, raw));
    const e = d.dev[k] || (d.dev[k] = { d: 0, why: {} }); this.dropMemo(k); e.d += raw; { const b0 = this.baseline(a, b).raw; const lim = why === 'drift' ? 330 : 150; e.d = Math.max(-lim - b0, Math.min(lim - b0, e.d)); }      // v0.14: the persistent hostility drift may go beyond the old ±150 raw limit (it is the only way to the −99.8 … −100 band) e.why[why || 'event'] = (e.why[why || 'event'] || 0) + raw;
    return Math.round(this.rel(a, b)) - r;
  },
  WHY: { improve: 'تلاش‌های دیپلماتیک', aid: 'کمک مالی', threat: 'تهدید نظامی', spy: 'عملیات اطلاعاتی کشف‌شده', breach: 'نقض پیمان', war: 'جنگ و حمله', reject: 'رد پیشنهاد', accept: 'همکاری و پذیرش پیشنهاد',
    sanction: 'تحریم و تقابل اقتصادی', trade: 'همکاری تجاری', help: 'پاسخ به درخواست کمک', refuse: 'رد کمک در شرایط تعهد', condemn: 'محکوم‌کردن حمله', support: 'حمایت از مهاجم', peace: 'صلح و آتش‌بس', leave: 'خروج از اتحاد',
    tradeshift: 'تغییر شرکای تجاری', contractBreach: 'نقض قرارداد', influence: 'نفوذ سیاسی', cancel: 'لغو پیمان', mutual: 'دوستان و دشمنان مشترک', event: 'رویدادهای دیپلماتیک' },
  decay(d) {
    Object.keys(d.dev).forEach(k => { const e = d.dev[k]; e.d *= DIPC.devDecay; Object.keys(e.why).forEach(w => { e.why[w] *= DIPC.devDecay; if (Math.abs(e.why[w]) < 0.2) delete e.why[w]; }); if (Math.abs(e.d) < 0.2 && !Object.keys(e.why).length) delete d.dev[k]; });
    Object.keys(d.infl).forEach(k => { d.infl[k] *= 0.97; if (Math.abs(d.infl[k]) < 0.3) delete d.infl[k]; });
  },

  /* ---------------- tension ---------------- */
  tens(a, b) {
    const k0 = this.key(a, b), mt = this._rc.t || (this._rc.t = {}); if (mt[k0] !== undefined) return mt[k0];
    const gs = this.gs(), d = this.ensure(gs), k = k0; let fl = 0;
    const I = this.index(gs); if (I.war[k] || this.fightsAgainst(a, b)) fl = 85;
    else { const dv = this.devOf(a, b), r = this.squash(this.baseline(a, b).raw + (dv ? dv.d : 0)); if (r < -50) fl = (-r - 40) * 0.5; if (typeof Rivals !== 'undefined' && (Rivals.of(a).includes(b) || Rivals.of(b).includes(a))) fl = Math.max(fl, 6); }
    return (mt[k0] = Math.max(d.tension[k] || 0, fl));
  },
  dropMemo(k) { if (this._rc.r) delete this._rc.r[k]; if (this._rc.t) delete this._rc.t[k]; },
  addTension(a, b, v) { const d = this.ensure(this.gs()), k = this.key(a, b); d.tension[k] = Math.max(0, Math.min(100, (d.tension[k] || 0) + v)); this.dropMemo(k); },
  stage(t) { return (DIPC.stages.find(s => t >= s[0]) || DIPC.stages[DIPC.stages.length - 1])[1]; },
  decayTension(d) { Object.keys(d.tension).forEach(k => { d.tension[k] *= DIPC.tensionDecay; if (d.tension[k] < 1) delete d.tension[k]; }); },

  /* ---------------- strength ---------------- */
  milOf(id) { const n = this.node(id); if (!n || !n.eco || !n.eco.mil) return 0; const m = n.eco.mil; return Military.slotsUsed(n.eco) + 4 * (m.def.systems || 0) + 2 * Military.radarCount(n.eco) + (typeof Defense !== 'undefined' ? Defense.milPts(n.eco) : 0); },
  gdpOf(id) { const n = this.node(id); return n && n.c && n.c.gdp > 0 ? n.c.gdp : 0.2; },
  strength(id) { const k = 'st' + id; if (this._cache[k] != null) return this._cache[k]; return (this._cache[k] = Math.sqrt(this.gdpOf(id)) + 1.5 * Math.sqrt(this.milOf(id))); },
  treasuryOf(id) { const n = this.node(id); return n && n.t != null ? n.t : 0; },
  revenueOf(id) { const n = this.node(id); const b = n && n.eco && n.eco.lastBudget; return b ? b.revenue : (n && n.c && n.c.gdp ? n.c.gdp * 0.2 : 0.2); },
  pay(id, amount) {   // the ONLY way a diplomatic cost leaves a treasury
    const gs = this.gs(), n = this.node(id); if (!n || n.t == null || !(amount >= 0)) return false;
    if (n.t < amount - 1e-9) return false; n.t -= amount; Military.commit(gs, n); return true;
  },
  receive(id, amount) { const gs = this.gs(), n = this.node(id); if (!n || n.t == null) return false; n.t += amount; Military.commit(gs, n); return true; },
  cred(id) { const d = this.ensure(this.gs()); return d.cred[id] == null ? DIPC.credStart : d.cred[id]; },
  addCred(id, v) { const d = this.ensure(this.gs()); d.cred[id] = Math.max(0, Math.min(100, this.cred(id) + v)); },

  /* ---------------- news / log ---------------- */
  say(text, title, imp = 1, involve = null, meta = null) {
    const gs = this.gs(), d = this.ensure(gs), m = this.month(gs);
    this.buf.push({ text, title, imp, involve, meta }); d.log.unshift({ m, text, imp }); if (d.log.length > 60) d.log.length = 60;
  },
  flush(max = 10) {
    const gs = this.gs(); const me = gs.selectedCountry;
    const L = typeof Live !== 'undefined' ? Live : null;   // v0.10.3: the importance of the event (real weight of the countries, real size of the contract) comes first, so small NPC events never push out a big one
    const pri = this.buf.map((x, i) => ({ ...x, i, lvl: L ? L.rate(gs, x.text, x.title, { ...(x.meta || {}), involve: x.involve }).lvl : 0, minor: L ? !!L.rate(gs, x.text, x.title, { ...(x.meta || {}), involve: x.involve }).minor : false, s: 0 })).map(x => ({ ...x, s: x.lvl * 10 + x.imp + (x.involve && x.involve.includes(me) ? 5 : 0) })).sort((p, q) => q.s - p.s || p.i - q.i), seen = new Set(), out = [];
    let n1 = 0;     // normal-level events (level 0-1): at most 3 per step, the most important first
    pri.forEach(x => { const mine = x.involve && x.involve.includes(me); if (x.minor && !mine) return; if (x.lvl <= 1 && n1 >= 3) return; if ((out.length >= max && x.lvl < 3) || seen.has(x.text)) return; if (x.lvl <= 1) n1++; seen.add(x.text); out.push(x); });   // a very important event is never dropped by the per-step limit
    out.sort((p, q) => p.i - q.i).forEach(x => { if (typeof Sim !== 'undefined') Sim.addNews(x.text, x.title, { ...(x.meta || {}), involve: x.involve, imp: x.imp }); });
    this.buf = [];
  },
  id(d) { return d.nextId++; },

  /* ---------------- acceptance ---------------- */
  commonEnemies(a, b) {
    let s = 0, w = 0; this.ids().forEach(c => {
      if (c === a || c === b) return; const ra = this.rel(a, c), rb = this.rel(b, c), g = Math.log(1 + this.gdpOf(c)); w += g;
      if (ra < -30 && rb < -30) s += g * Math.min(-ra, -rb) / 100;
    }); return w ? Math.min(1, 6 * s / w) : 0;
  },
  conflict(a, b) {   // how much a's (defence) partners are hostile to b, and vice versa → 0…1
    const hostile = (x, y) => { let s = 0; this.alliesOf(x).forEach(z => { if (z !== y) { const r = this.rel(z, y); if (r < -35) s += Math.min(1, -r / 90); } }); return Math.min(1, s); };
    return Math.min(1, hostile(a, b) + hostile(b, a));
  },
  threatOf(id) {   // 0…1: how threatened a country feels (hostile, powerful, near, at war)
    const k = 'th' + id; if (this._cache[k] != null) return this._cache[k];
    const me = this.strength(id); let t = 0;
    this.ids().forEach(o => { if (o === id) return; const r = this.rel(id, o); if (r > -35) return; const ds = this.dist(id, o) || 8000; const prox = ds < 2500 ? 1 : ds < 6000 ? 0.6 : 0.3; t += Math.min(1.5, this.strength(o) / me) * (-r / 100) * prox; });
    if (this.warsOf(id).length) t += 0.6;
    return (this._cache[k] = Math.min(1, t / 1.6));
  },
  evaluate(from, to, type, p = {}) {
    const gs = this.gs(), m = this.month(gs), r = this.rel(from, to), F = [], add = (fa, v) => { if (Math.abs(v) >= 0.5) F.push({ fa, v: Math.round(v * 10) / 10 }); };
    const prof = this.profile(to), sf = this.strength(from), st = this.strength(to), ratio = Math.log(Math.max(0.05, sf / st));
    const tn = this.tens(from, to), hard = msg => ({ accept: false, score: -99, need: 0, factors: [{ fa: msg, v: -99 }], hard: true });
    if (this.atWar(from, to) && type !== 'peace') return hard('دو کشور در جنگ‌اند');
    if (this.ensure(gs).cut[this.key(from, to)] != null && type !== 'peace' && type !== 'improve') return hard('روابط دیپلماتیک قطع است');
    const E = type === 'nonagg' || type === 'peace' ? 0 : this.commonEnemies(from, to), C = this.conflict(from, to);
    let need = 0, s = 0;
    if (type === 'alliance' || type === 'defense' || type === 'nonagg') {
      add('میزان روابط', r * 0.5); add('دشمنان مشترک', 24 * E); add('تضاد با متحدان فعلی', -34 * C); add('تنش', -0.35 * tn);
      if (type !== 'nonagg') { add('احساس تهدید خارجی', 16 * this.threatOf(to) * (ratio > -0.3 ? 1 : 0.5)); add('قدرت طرف پیشنهاددهنده', 7 * Math.max(-1, Math.min(1.5, ratio))); add('اولویت اتحاد‌سازی', (prof.prio.alliances - 0.4) * 22); }
      else add('اولویت امنیت/ثبات', (prof.prio.stability + prof.prio.security - 0.7) * 10);
      add('اعتبار دیپلماتیک', (this.cred(from) - 60) * 0.18);
      const sl = this.sanctionBetween(from, to); if (sl) add('تحریم فعال', -12 * sl);
      const a2 = this.alliesOf(to).includes(from) ? -20 : 0; if (a2 && type !== 'alliance') add('پیمان دفاعی از قبل برقرار است', a2);
      need = { alliance: 28, defense: 22, nonagg: 2 }[type];
    } else if (type === 'aid_give') {
      add('میزان روابط', r * 0.45); add('نیاز به منابع', Math.max(0, 8 - this.treasuryOf(to) / Math.max(0.05, this.revenueOf(to)) * 20)); add('غرور و استقلال', -(prof.prio.influence - 0.4) * 10);
      add('تحریم فعال', -12 * this.sanctionBetween(from, to)); need = -8;
    } else if (type === 'aid_ask') {
      const amt = p.amount || 0, cap = Math.max(0.01, this.revenueOf(to) * 0.25), burden = amt / cap;
      add('میزان روابط', r * 0.5); add('هم‌پیمانی', this.alliesOf(to).includes(from) ? 18 : 0); add('دشمنان مشترک', 14 * this.commonEnemies(from, to)); add('بار مالی نسبت به درآمد', -45 * burden);
      add('منافع اقتصادی خود کشور', -(prof.prio.economy - 0.4) * 14); need = 22;
      if (this.treasuryOf(to) < amt * 1.2) return { accept: false, score: -50, need, factors: [{ fa: 'خزانهٔ کشور مقابل توان این کمک را ندارد', v: -50 }], hard: true };
    } else if (type === 'trade') {
      add('میزان روابط', r * 0.45); add('تضاد با متحدان فعلی', -18 * C); add('تحریم فعال', -30 * this.sanctionBetween(from, to));
      add('اولویت تجارت', (prof.prio.trade - 0.4) * 24); add('نیاز / سود قرارداد', p.need != null ? p.need : 8); add('تنش', -0.3 * tn); need = 4;
    } else if (type === 'peace') {
      const w = this.warBetween(from, to); const exTo = w ? this.exhaustion(w, to) : 0.5, exFrom = w ? this.exhaustion(w, from) : 0.5;
      add('فرسودگی جنگ (کشور مقابل)', 55 * exTo - 12); add('فشار اقتصادی و ثبات داخلی', 10 * (1 - prof.prio.stability) * 2);
      add('رابطه', r * 0.1); add('فرسودگی پیشنهاددهنده', 8 * exFrom); if (w && Dip.monthsAt(w) < 2) add('جنگ هنوز تازه است', -22); need = 14;
    } else if (type === 'help') {
      add('تعهد پیمان', p.obligation ? 22 : 0); add('رابطه با مورد حمله', this.rel(to, p.victim) * 0.35); add('رابطه با مهاجم', -this.rel(to, p.aggressor) * 0.25);
      const pa = this.strength(p.aggressor), pt = this.strength(to); add('قدرت مهاجم نسبت به ما', -14 * Math.max(0, Math.min(2, Math.log(pa / pt)))); add('ثبات و خزانه', (1 - prof.prio.stability) * -6); need = 18;
    }
    s = F.reduce((x, f) => x + f.v, 0);
    const noise = (hash01(`${from}>${to}:${type}:${m}`) - 0.5) * 8; add('ملاحظات داخلی دیگر', noise); s += noise;
    return { accept: s >= need, score: Math.round(s * 10) / 10, need, factors: F.sort((x, y) => Math.abs(y.v) - Math.abs(x.v)).slice(0, 7) };
  },
  monthsAt(w) { return this.month(this.gs()) - w.start; },
  warBetween(a, b) { return this.index(this.gs()).war[this.key(a, b)] || this.ensure(this.gs()).wars.find(w => w.end == null && this.fightsAgainst(a, b) && [w.a, w.b, ...(w.sideA || []), ...(w.sideB || [])].includes(a)) || null; },

  /* ---------------- pacts and alliances ---------------- */
  addPact(type, a, b, years) {
    const gs = this.gs(), d = this.ensure(gs), m = this.month(gs);
    d.pacts = d.pacts.filter(p => !(this.key(p.a, p.b) === this.key(a, b) && p.type === type));
    const p = { id: this.id(d), type, a, b, start: m, end: type === 'nonagg' ? m + years * 12 : null, breaches: 0 }; d.pacts.push(p); this.touch(); return p;
  },
  cancelPact(id, by) {
    const d = this.ensure(this.gs()), p = d.pacts.find(x => x.id === id); if (!p || (by && p.a !== by && p.b !== by)) return { ok: false, msg: 'پیمان یافت نشد.' };
    d.pacts = d.pacts.filter(x => x.id !== id); this.touch(); const other = p.a === by ? p.b : p.a;
    if (by) { this.shift(by, other, -8, 'cancel'); this.addCred(by, p.type === 'defense' ? -6 : -3); this.say(`${this.name(by)} پیمان ${p.type === 'defense' ? 'دفاعی' : 'عدم تجاوز'} با ${this.name(other)} را لغو کرد.`, '🤝 دیپلماسی', 2, [by, other]); }
    return { ok: true };
  },
  breakPacts(a, b, why) {   // an attack by `a` on `b` breaks every pact between them (breach)
    const d = this.ensure(this.gs()), gone = this.pactsBetween(a, b).slice(); if (!gone.length) return 0;
    d.pacts = d.pacts.filter(p => !gone.includes(p)); this.touch();
    this.shift(a, b, -20, 'breach'); this.addCred(a, -25); this.say(`${this.name(a)} با حمله به ${this.name(b)} پیمان میان دو کشور را نقض کرد؛ اعتبار دیپلماتیک ${this.name(a)} به‌شدت کاهش یافت.`, '⚠️ نقض پیمان', 4, [a, b]);
    return gone.length;
  },
  leaveAlliance(alId, id) {
    const d = this.ensure(this.gs()), al = d.alliances.find(x => x.id === alId); if (!al || !al.members.includes(id)) return { ok: false, msg: 'عضو این اتحاد نیستی.' };
    al.members = al.members.filter(x => x !== id); al.members.forEach(x => this.shift(id, x, -3, 'leave')); this.addCred(id, -4);
    if (al.members.length < 2) d.alliances = d.alliances.filter(x => x !== al); this.touch();
    this.say(`${this.name(id)} از «${al.name}» خارج شد.`, '🤝 دیپلماسی', 3, [id]); return { ok: true };
  },
  cancelAlliance(alId, by) {
    const d = this.ensure(this.gs()), al = d.alliances.find(x => x.id === alId); if (!al || al.founder !== by) return { ok: false, msg: 'فقط بنیان‌گذار می‌تواند اتحاد را لغو کند.' };
    d.alliances = d.alliances.filter(x => x !== al); this.touch(); this.say(`اتحاد «${al.name}» از سوی ${this.name(by)} لغو شد.`, '🤝 دیپلماسی', 3, al.members); return { ok: true };
  },
  addToAlliance(alId, id) { const d = this.ensure(this.gs()), al = d.alliances.find(x => x.id === alId); if (!al || al.members.includes(id)) return false; al.members.push(id); this.touch(); return true; },

  /* ---------------- actions ---------------- */
  actionCost(from, to, type, p = {}) {
    const g = Math.min(this.gdpOf(from), this.gdpOf(to) * 3);
    if (type === 'improve') { const n = this.improveCount(from, to); return Math.max(DIPC.improve.minCost, DIPC.improve.costGdp * g) * (1 + 0.6 * n); }
    if (type === 'alliance' || type === 'defense') return Math.max(0.02, 0.0004 * g);
    if (type === 'nonagg') return Math.max(0.01, 0.0002 * g);
    if (type === 'aid_give') return Math.max(0, p.amount || 0);
    if (type === 'trade') return Math.max(0.01, 0.0002 * g);
    if (type === 'threat' || type === 'sanction' || type === 'peace' || type === 'aid_ask') return 0;
    return 0;
  },
  improveCount(a, b) { const d = this.ensure(this.gs()); return d.ctr['imp|' + this.key(a, b)] || 0; },
  // v0.10.2: while two countries fight each other only these three things exist (spy goes through startSpy, which checks nothing about war)
  WAR_OK: ['peace', 'sanction'],
  alliedNow(a, b) { return this.alliancesOf(a).some(al => al.members.includes(b)); },
  // single gate used by every door: act(), respond() (old offers) and applyAccepted(); returns an error text or null
  stateBlock(from, to, type, p = {}) {
    if (!from || !to || from === to) return null;
    if (type === 'help' || type === 'joinsanc' || type === 'spy') return null;
    if (this.atWar(from, to) && !this.WAR_OK.includes(type)) return 'با این کشور در جنگ هستی؛ فقط عملیات اطلاعاتی، پیشنهاد صلح و تحریم ممکن است.';
    if (type === 'alliance' && this.alliedNow(from, to)) return 'این دو کشور هم‌اکنون متحد هستند.';
    return null;
  },
  validate(from, to, type, p = {}) {
    const gs = this.gs(), bad = msg => ({ ok: false, msg });
    if (!from || !to || from === to) return bad('کشور نامعتبر است.');
    if (!this.cinfo(from) || !this.cinfo(to)) return bad('کشور نامعتبر است.');
    const nf = this.node(from), nt = this.node(to); if (!nf || !nt || !nf.eco || !nt.eco) return bad('اطلاعات این کشور در دسترس نیست.');
    const war = this.atWar(from, to), cut = this.ensure(gs).cut[this.key(from, to)] != null;
    if (war && !this.WAR_OK.includes(type)) return bad('با این کشور در جنگ هستی؛ فقط عملیات اطلاعاتی، پیشنهاد صلح و تحریم ممکن است.');
    if (type === 'peace' && !war) return bad('با این کشور در جنگ نیستی.');
    if (cut && type !== 'improve' && type !== 'peace' && !(war && type === 'sanction')) return bad('روابط دیپلماتیک قطع است؛ ابتدا باید روابط بهبود پیدا کند.');
    const has = t => this.pactsBetween(from, to).some(x => x.type === t);
    if (type === 'defense' && has('defense')) return bad('پیمان دفاعی میان دو کشور برقرار است.');
    if (type === 'nonagg' && has('nonagg')) return bad('پیمان عدم تجاوز فعال است.');
    if (type === 'alliance' && this.alliedNow(from, to)) return bad('این دو کشور هم‌اکنون متحد هستند؛ درخواست اتحاد دوباره ممکن نیست و هزینه‌ای پرداخت نمی‌شود.');
    if (type === 'alliance') { const mine = this.alliancesOf(from); if (p.alliance != null && !mine.some(x => x.id === p.alliance) && !this.alliancesOf(to).some(x => x.id === p.alliance)) return bad('اتحاد نامعتبر است.'); }
    if ((type === 'aid_give') && !(p.amount > 0)) return bad('مبلغ کمک را وارد کن.');
    if ((type === 'aid_ask') && !(p.amount > 0)) return bad('مبلغ درخواست را وارد کن.');
    if (type === 'sanction' && (this.sanctionsOn(to).some(s => s.by === from))) return bad('این کشور از قبل توسط تو تحریم شده است.');
    if (type === 'improve') { const dd = this.ensure(gs), last = dd.ctr['impAt|' + this.key(from, to)]; if (last != null && this.month(gs) - last < DIPC.improve.cooldown) return bad(`برای تکرار این اقدام باید ${this.fnum(DIPC.improve.cooldown - (this.month(gs) - last))} ماه صبر کنی.`); }
    const cost = this.actionCost(from, to, type, p);
    if (cost > 0 && (nf.t == null || nf.t < cost - 1e-9)) return bad(`خزانه برای این اقدام کافی نیست (هزینه: ${this.fmoney(cost)}).`);
    return { ok: true, cost };
  },
  record(from, to, type, ok, fa) { this.ensure(this.gs()).log.unshift({ m: this.month(this.gs()), a: from, b: to, type, ok, text: fa, imp: 1 }); const d = this.ensure(this.gs()); if (d.log.length > 60) d.log.length = 60; },
  // Main entry for everything a country does to another one. Returns { ok, msg, accepted?, pending?, factors? }
  act(from, to, type, p = {}) {
    const gs = this.gs(), d = this.ensure(gs), v = this.validate(from, to, type, p); if (!v.ok) return v;
    const nameF = this.name(from), nameT = this.name(to), A = DIP_ACTIONS.find(x => x.key === type);
    const toIsPlayer = this.isPlayer(to), fromIsPlayer = this.isPlayer(from);
    if (type === 'improve') return this.doImprove(from, to, v.cost);
    if (type === 'threat') return this.doThreat(from, to);
    if (type === 'sanction') return this.imposeSanction(from, to, p);
    // proposals: the NPC target decides now; a proposal from an NPC to the player waits for the player (with a deadline)
    if (toIsPlayer && !fromIsPlayer) {
      const o = { id: this.id(d), type, from, to, params: { ...p }, created: this.month(gs), due: this.month(gs) + (type === 'help' ? DIPC.helpMonths : DIPC.offerMonths), status: 'pending' }; d.offers.push(o);
      this.say(`${nameF} به ${nameT} ${A ? A.fa.replace('پیشنهاد ', 'پیشنهاد ') : type} فرستاد.`, '📨 پیشنهاد جدید', 3, [to]); return { ok: true, pending: true, offer: o };
    }
    const ev = this.evaluate(from, to, type, p);
    if (!ev.accept) { this.afterReject(from, to, type, ev, p); return { ok: true, accepted: false, reason: ev.reason || '', msg: `${nameT} ${A ? A.fa : ''} را رد کرد${ev.reason ? ' (' + ev.reason + ')' : ''}.`, factors: ev.factors, score: ev.score, need: ev.need }; }
    if (v.cost > 0 && type !== 'aid_give') { if (!this.pay(from, v.cost)) return { ok: false, msg: 'خزانه کافی نیست.' }; }
    const r = this.applyAccepted(from, to, type, p, v.cost);
    return { ok: !!r.ok, accepted: !!r.ok, msg: r.msg, factors: ev.factors, score: ev.score, need: ev.need, ...r };
  },
  afterReject(from, to, type, ev, p) {
    this.shift(from, to, -1, 'reject'); this.record(from, to, type, false, `${this.name(to)} پیشنهاد ${this.name(from)} را رد کرد`);
    const A = DIP_ACTIONS.find(x => x.key === type);
    this.say(`${this.name(to)} ${A ? A.fa.replace('پیشنهاد ', 'پیشنهاد ') : type} ${this.name(from)} را رد کرد${ev && ev.reason ? ' (' + ev.reason + ')' : ''}.`, '🤝 دیپلماسی', type === 'alliance' || type === 'defense' ? 2 : 1, [from, to]);
  },
  applyAccepted(from, to, type, p, cost) {
    { const blk = this.stateBlock(from, to, type, p); if (blk) return { ok: false, msg: blk }; }
    const gs = this.gs(), d = this.ensure(gs), nf = this.name(from), nt = this.name(to);
    if (type === 'nonagg') {
      const yrs = p.years === 5 ? 5 : 3; this.addPact('nonagg', from, to, yrs); this.shift(from, to, 3, 'accept'); this.addCred(from, 1); this.addCred(to, 1);
      this.say(`${nf} و ${nt} پیمان عدم تجاوز ${this.fnum(yrs)}ساله امضا کردند.`, '🕊️ پیمان', 3, [from, to]); this.record(from, to, type, true, `پیمان عدم تجاوز ${yrs} ساله`); return { ok: true, msg: `پیمان عدم تجاوز ${this.fnum(yrs)}ساله امضا شد.` };
    }
    if (type === 'defense') {
      this.addPact('defense', from, to); this.shift(from, to, 4, 'accept'); this.addCred(from, 1); this.addCred(to, 1);
      this.say(`${nf} و ${nt} پیمان دفاعی امضا کردند.`, '🛡️ پیمان', 4, [from, to]); this.record(from, to, type, true, 'پیمان دفاعی'); return { ok: true, msg: 'پیمان دفاعی امضا شد.' };
    }
    if (type === 'alliance') {
      let al = p.alliance != null ? d.alliances.find(x => x.id === p.alliance) : null;
      if (al) { // invite (from is a member) or join request (to is a member)
        const joiner = al.members.includes(from) ? to : from, host = joiner === from ? to : from;
        // v0.10.2: no member vote. The request is decided by the country that receives it (bilateral); the alliance exists the moment it accepts.
        this.addToAlliance(al.id, joiner); al.members.forEach(x => { if (x !== joiner) this.shift(joiner, x, 3, 'accept'); });
        this.say(`${this.name(joiner)} به «${al.name}» پیوست.`, '🤝 اتحاد', 4, [joiner, host]); this.record(from, to, type, true, `عضویت در ${al.name}`); return { ok: true, msg: `${this.name(joiner)} عضو «${al.name}» شد.` };
      }
      al = { id: this.id(d), name: p.name || `اتحاد ${nf}–${nt}`, defense: true, members: [from, to], founder: from, created: this.month(gs) }; d.alliances.push(al); this.touch(); this.shift(from, to, 6, 'accept');
      this.say(`${nf} و ${nt} «${al.name}» را تشکیل دادند.`, '🤝 اتحاد', 4, [from, to]); this.record(from, to, type, true, `تشکیل ${al.name}`); return { ok: true, msg: `«${al.name}» تشکیل شد.` };
    }
    if (type === 'aid_give') {
      if (!this.pay(from, p.amount)) return { ok: false, msg: 'خزانه کافی نیست.' };
      this.receive(to, p.amount); const gain = Math.min(14, 18 * p.amount / Math.max(0.05, this.revenueOf(to) * 0.5)); this.shift(from, to, gain, 'aid');
      this.say(`${nf} ${this.fmoney(p.amount)} کمک مالی به ${nt} داد.`, '💰 کمک مالی', 2, [from, to]); this.record(from, to, type, true, `کمک مالی ${this.fmoney(p.amount)}`); return { ok: true, msg: `${this.fmoney(p.amount)} به ${nt} منتقل شد.` };
    }
    if (type === 'aid_ask') {
      if (!this.pay(to, p.amount)) return { ok: false, msg: 'خزانهٔ کشور مقابل کافی نیست.' };
      this.receive(from, p.amount); this.shift(from, to, 2, 'accept'); this.say(`${nt} ${this.fmoney(p.amount)} کمک مالی به ${nf} داد.`, '💰 کمک مالی', 2, [from, to]); this.record(from, to, type, true, `دریافت کمک ${this.fmoney(p.amount)}`);
      return { ok: true, msg: `${nt} ${this.fmoney(p.amount)} کمک کرد.` };
    }
    if (type === 'trade') return this.createContract(from, to, p);
    if (type === 'peace') { const w = this.warBetween(from, to); if (!w) return { ok: false, msg: 'جنگی نیست.' }; this.endWar(w, 'peace'); return { ok: true, msg: 'آتش‌بس و صلح برقرار شد.' }; }
    if (type === 'help') return this.applyHelp(from, to, p);
    return { ok: false, msg: 'اقدام ناشناخته.' };
  },
  doImprove(from, to, cost) {
    const gs = this.gs(), d = this.ensure(gs), k = this.key(from, to), n = this.improveCount(from, to);
    if (!this.pay(from, cost)) return { ok: false, msg: 'خزانه کافی نیست.' };
    const r = this.rel(from, to), ceiling = r >= 85 ? 0 : 1, gain = DIPC.improve.gain * Math.pow(0.7, n) * (r < -40 ? 0.75 : 1) * ceiling;
    const got = this.shift(from, to, gain, 'improve'); d.ctr['imp|' + k] = n + 1; d.ctr['impAt|' + k] = this.month(gs);
    this.record(from, to, 'improve', true, `بهبود روابط با ${this.name(to)}: ${got >= 0 ? '+' : ''}${this.fnum(got)}`);
    this.say(`${this.name(from)} برای بهبود روابط با ${this.name(to)} تلاش دیپلماتیک انجام داد.`, '🤝 دیپلماسی', 1, [from, to]);
    return { ok: true, msg: got > 0 ? `روابط ${this.fnum(got)} واحد بهتر شد (هزینه ${this.fmoney(cost)}).` : `اثر محسوسی نداشت (هزینه ${this.fmoney(cost)}). تکرار پیاپی اثر را کم می‌کند.`, gain: got, cost };
  },
  decayCounters(d) { Object.keys(d.ctr).forEach(k => { if (k.startsWith('imp|')) { d.ctr[k] = d.ctr[k] * 0.9; if (d.ctr[k] < 0.15) delete d.ctr[k]; } }); },
  // Military threat. Outcome from power, missiles / defence, distance, allies, history; never automatic.
  doThreat(from, to) {
    const gs = this.gs(), m = this.month(gs), sf = this.strength(from), st = this.strength(to), dist = Military.distance(from, to) || 9000;
    const allyShield = this.alliesOf(to).reduce((a, x) => a + Math.min(1, this.strength(x) / st) * (this.rel(x, from) < 0 ? 1 : 0.4), 0) * 0.25;
    const reach = this.milOf(from) > 0 ? (dist < 3500 ? 0.3 : dist < 9000 ? 0.1 : -0.2) : -0.6;
    const defense = (Military.nodeOf(gs, to).eco.mil ? Math.min(0.5, 0.05 * (Military.nodeOf(gs, to).eco.mil.def.systems || 0)) : 0);
    const s = Math.log(Math.max(0.05, sf / st)) + reach - defense - allyShield - (this.rel(from, to) > 20 ? 0.3 : 0) + (hash01(`${from}>${to}:threat:${m}`) - 0.5) * 0.4;
    let kind, msg;
    if (s > 1.2) { kind = 'retreat'; this.shift(from, to, -3, 'threat'); this.addTension(from, to, 8); msg = `${this.name(to)} عقب‌نشینی کرد و امتیاز دیپلماتیک داد، اما ناخشنود است.`; if (!this.isPlayer(to)) this.shift(to, from, 0, 'threat'); }
    else if (s > 0.4) { kind = 'worse'; this.shift(from, to, -9, 'threat'); this.addTension(from, to, 14); msg = 'تهدید رابطه را بدتر و تنش را بیشتر کرد.'; }
    else if (s > -0.3) { kind = 'none'; this.addTension(from, to, 5); this.shift(from, to, -2, 'threat'); msg = 'تهدید تقریباً بی‌اثر ماند.'; }
    else { kind = 'counter'; this.shift(from, to, -11, 'threat'); this.addTension(from, to, 18); msg = `${this.name(to)} با تهدید متقابل پاسخ داد.`; if (s < -1.0) { this.addTension(from, to, 12); msg += ' احتمال درگیری بالا رفت.'; } }
    this.record(from, to, 'threat', true, `تهدید ${this.name(to)}: ${msg}`);
    this.say(`${this.name(from)} ${this.name(to)} را تهدید کرد؛ ${msg}`, '⚔️ تهدید نظامی', 3, [from, to]);
    return { ok: true, accepted: true, kind, msg, score: Math.round(s * 100) / 100 };
  },

  /* ---------------- player response to offers ---------------- */
  offersFor(id) { return this.ensure(this.gs()).offers.filter(o => o.to === id && o.status === 'pending'); },
  respond(offerId, accept, extra = {}) {
    const gs = this.gs(), d = this.ensure(gs), o = d.offers.find(x => x.id === offerId && x.status === 'pending'); if (!o) return { ok: false, msg: 'پیشنهاد یافت نشد.' };
    const me = o.to, who = o.from, A = DIP_ACTIONS.find(x => x.key === o.type);
    if (o.type === 'help') return this.respondHelp(o, extra);
    if (o.type === 'joinsanc') return this.respondJoin(o, accept, extra);
    { const blk = this.stateBlock(o.from, o.to, o.type, o.params || {}); if (blk) { o.status = 'expired'; this.touch(); return { ok: false, msg: blk + ' پیشنهاد باطل شد.' }; } }
    if (!accept) { o.status = 'declined'; this.shift(me, who, -1, 'reject'); this.say(`${this.name(me)} پیشنهاد ${this.name(who)} را رد کرد.`, '🤝 دیپلماسی', 1, [me, who]); return { ok: true, msg: 'پیشنهاد رد شد.' }; }
    const p = { ...o.params };
    if (o.type === 'aid_ask') { if (this.treasuryOf(me) < p.amount) return { ok: false, msg: 'خزانه برای این کمک کافی نیست.' }; }
    const nodeCost = o.type === 'nonagg' || o.type === 'defense' || o.type === 'alliance' ? 0 : 0;
    o.status = 'accepted'; const r = this.applyAccepted(who, me, o.type, p, nodeCost);
    if (!r.ok) { o.status = 'pending'; return r; }
    return { ok: true, msg: r.msg };
  },
  expireOffers() {
    const gs = this.gs(), d = this.ensure(gs), m = this.month(gs);
    d.offers.forEach(o => {
      if (o.status !== 'pending' || m < o.due) return;
      o.status = 'expired';
      if (o.type === 'help') { this.helpRefused(o.to, o.params, true); }
      else this.say(`پیشنهاد ${this.name(o.from)} به ${this.name(o.to)} بدون پاسخ ماند و منقضی شد.`, '📨 پیشنهاد', 1, [o.from, o.to]);
    });
    d.offers = d.offers.filter(o => o.status === 'pending' || m - o.due < 12);
  },

  /* ---------------- war ---------------- */
  declareWar(a, b, opt = {}) {
    const gs = this.gs(), d = this.ensure(gs); if (this.atWar(a, b)) return null;
    const w = { id: this.id(d), a, b, start: this.month(gs), end: null, surprise: !!opt.surprise, reason: opt.reason || '', sideA: [], sideB: [], stock0: {}, sat0: {}, ex: {}, peaceTries: 0, lastStrike: {} };
    [a, b].forEach(x => { const n = this.node(x); w.stock0[x] = n && n.eco && n.eco.mil ? Math.max(1, Military.slotsUsed(n.eco)) : 1; w.sat0[x] = n && n.eco ? (n.eco.satisfaction || 60) : 60; });
    d.wars.push(w); this.touch();
    this.breakPacts(a, b); this.shift(a, b, -25, 'war'); this.addTension(a, b, 100);
    d.cut[this.key(a, b)] = this.month(gs);
    this.say(`${this.name(a)} ${opt.surprise ? 'با حملهٔ ناگهانی' : 'رسماً'} به ${this.name(b)} اعلام جنگ کرد.`, '⚔️ جنگ', 6, [a, b], { kind: 'war_start', parties: [a, b], warId: w.id, surprise: !!opt.surprise });
    this.worldReaction(a, b, w); this.requestHelp(w);
    return w;
  },
  endWar(w, how) {
    const gs = this.gs(), d = this.ensure(gs); if (w.end != null) return; w.end = this.month(gs); w.how = how; this.touch();
    const all = [w.a, ...w.sideA], bl = [w.b, ...w.sideB];
    all.forEach(x => bl.forEach(y => { delete d.cut[this.key(x, y)]; d.tension[this.key(x, y)] = Math.min(d.tension[this.key(x, y)] || 0, 45); }));
    this.shift(w.a, w.b, 8, 'peace'); d.ctr['peaceAt|' + this.key(w.a, w.b)] = this.month(gs);
    this.say(`${this.name(w.a)} و ${this.name(w.b)} ${how === 'peace' ? 'پس از مذاکره آتش‌بس و صلح امضا کردند' : 'به جنگ پایان دادند'}.`, '🕊️ صلح', 5, [w.a, w.b], { kind: 'war_end', parties: [w.a, w.b], warId: w.id, how });
    this.touch();
  },
  exhaustion(w, id) {
    const n = this.node(id); if (!n || !n.eco) return 0.5;
    const stock = n.eco.mil ? Military.slotsUsed(n.eco) : 0, s0 = w.stock0[id] || stock || 1, sat = n.eco.satisfaction || 60, sat0 = w.sat0[id] != null ? w.sat0[id] : 60;
    const mo = Math.min(1, (this.month(this.gs()) - w.start) / 24), cashLow = n.t != null && n.t < this.revenueOf(id) * 0.05 ? 1 : 0;
    return Math.max(0, Math.min(1, 0.4 * Math.max(0, 1 - stock / s0) + 0.25 * Math.max(0, Math.min(1, (sat0 - sat) / 30)) + 0.2 * mo + 0.15 * cashLow));
  },
  // How the other countries react to an attack. Not uniform: relations to both sides, power of the attacker, dependence and fear decide.
  worldReaction(att, tgt, w) {
    const gs = this.gs(); const sa = this.strength(att); const res = { condemn: 0, silent: 0, support: 0 }; const breached = w && w.breached ? 1.3 : 1;
    this.ids().forEach(c => {
      if (c === att || c === tgt) return;
      const rt = this.rel(c, tgt), ra = this.rel(c, att), z = rt - ra, fear = Math.log(Math.max(0.1, sa / this.strength(c))), dep = this.alliesOf(att).includes(c) ? 1 : 0;
      if (z > 22 && fear < 1.6 && !dep) { this.shift(c, att, -Math.min(14, z / 6) * breached, 'condemn'); res.condemn++; }
      else if (z > 10 && fear < 2.2 && !dep) { this.shift(c, att, -3, 'condemn'); res.condemn++; }
      else if (z < -22 || dep) { this.shift(c, att, 3, 'support'); this.shift(c, tgt, -3, 'support'); res.support++; }
      else res.silent++;
    });
    this.say(`واکنش جهانی به حمله ${this.name(att)} به ${this.name(tgt)}: ${this.fnum(res.condemn)} کشور محکوم کردند، ${this.fnum(res.silent)} کشور سکوت کردند و ${this.fnum(res.support)} کشور از مهاجم دفاع کردند یا حمایت نشان دادند.`, '🌍 واکنش جهانی', 5, [att, tgt]);
    return res;
  },
  // Called when the attacked side (or the attacker) has defence partners: they are asked for help, once per war
  requestHelp(w) {
    const gs = this.gs(), d = this.ensure(gs);
    [[w.b, w.a]].forEach(([victim, enemy]) => this.alliesOf(victim).forEach(ally => {
      if (ally === enemy || ally === w.a || ally === w.b) return;
      if (this.atWar(ally, victim) || this.sanctionBetween(ally, victim) >= 3) return;
      const p = { victim, aggressor: enemy, war: w.id, obligation: true };
      if (this.isPlayer(ally)) { d.offers.push({ id: this.id(d), type: 'help', from: victim, to: ally, params: p, created: this.month(gs), due: this.month(gs) + DIPC.helpMonths, status: 'pending' }); this.say(`${this.name(victim)} از ${this.name(ally)} درخواست کمک کرد (تعهد پیمان دفاعی).`, '🛡️ درخواست کمک', 5, [ally, victim]); }
      else this.npcHelp(ally, p, w);
    }));
  },
  npcHelp(ally, p, w) {
    const ev = this.evaluate(p.victim, ally, 'help', p), choice = this.chooseHelp(ally, p, ev);
    this.respondHelpFor(ally, p, choice, true);
  },
  chooseHelp(ally, p, ev) {
    if (!ev.accept) return 'refuse';
    const s = ev.score - ev.need, st = this.strength(ally), sa = this.strength(p.aggressor), prof = this.profile(ally);
    if (s > 14 && st > sa * 0.5 && prof.prio.military > 0.35 && this.milOf(ally) > 0) return 'join';
    if (s > 6 && this.milOf(ally) > 30) return 'arms';
    return 'money';
  },
  respondHelp(o, extra) {
    const choice = extra.choice || 'refuse'; o.status = choice === 'refuse' ? 'declined' : 'accepted';
    const r = this.respondHelpFor(o.to, o.params, choice, false, extra.amount);
    return r;
  },
  respondHelpFor(ally, p, choice, isNpc, amount) {
    const w = this.ensure(this.gs()).wars.find(x => x.id === p.war); if (!w || w.end != null) return { ok: false, msg: 'جنگ پایان یافته است.' };
    if (choice === 'refuse') { this.helpRefused(ally, p, false); return { ok: true, msg: 'درخواست رد شد.' }; }
    const victim = p.victim, enemy = p.aggressor, me = this.name(ally);
    if (choice === 'money') {
      const amt = amount || Math.min(this.treasuryOf(ally) * 0.5, Math.max(0, this.revenueOf(ally) * 0.08));
      if (!(amt > 0.001) || !this.pay(ally, amt)) { if (isNpc) { this.helpRefused(ally, p, false, 'خزانه توان کمک ندارد'); return { ok: true, msg: 'کمک ممکن نشد.' }; } return { ok: false, msg: 'خزانه کافی نیست.' }; }
      this.receive(victim, amt); this.shift(ally, victim, 6, 'help'); this.say(`${me} ${this.fmoney(amt)} کمک مالی برای ${this.name(victim)} در جنگ فرستاد.`, '💰 کمک در جنگ', 3, [ally, victim]); return { ok: true, msg: `${this.fmoney(amt)} فرستاده شد.` };
    }
    if (choice === 'arms') {
      const A = this.node(ally), V = this.node(victim); if (!A.eco.mil || !V.eco.mil) return { ok: false, msg: 'سیستم نظامی فعال نیست.' };
      let moved = 0; const room = Military.freeSlots(V.eco);
      const t = MISSILES.filter(m => m.key !== 'icbm' && (A.eco.mil.stock[m.key] || 0) > 5).sort((x, y) => x.slots - y.slots)[0];
      if (t) { const q = Math.min(Math.floor((A.eco.mil.stock[t.key]) * 0.15), Math.floor(room / t.slots)); if (q >= 1) { A.eco.mil.stock[t.key] -= q; V.eco.mil.stock[t.key] = (V.eco.mil.stock[t.key] || 0) + q; moved = q; } }
      if (!moved) return isNpc ? this.respondHelpFor(ally, p, 'money', true) : { ok: false, msg: 'موشک قابل انتقال یا ظرفیت سیلوی کشور مقابل وجود ندارد.' };
      this.shift(ally, victim, 6, 'help'); this.say(`${me} ${this.fnum(moved)} ${MISSILE[t.key].fa} از ذخیرهٔ خود به ${this.name(victim)} منتقل کرد.`, '🚀 کمک نظامی', 4, [ally, victim]); return { ok: true, msg: `${this.fnum(moved)} ${MISSILE[t.key].fa} منتقل شد.` };
    }
    if (choice === 'join') {
      const side = (w.a === victim || (w.sideA || []).includes(victim)) ? 'sideA' : 'sideB'; if (!w[side].includes(ally)) w[side].push(ally); this.touch();
      this.breakPacts(ally, enemy); this.shift(ally, enemy, -18, 'war'); this.addTension(ally, enemy, 80); this.shift(ally, victim, 6, 'help');
      this.say(`${me} برای دفاع از ${this.name(victim)} وارد جنگ علیه ${this.name(enemy)} شد.`, '⚔️ ورود به جنگ', 6, [ally, victim, enemy]); this.worldReaction(ally, enemy, null); return { ok: true, msg: 'وارد جنگ شدی.' };
    }
    return { ok: false, msg: 'گزینهٔ نامعتبر.' };
  },
  helpRefused(ally, p, expired, reason) {
    this.shift(ally, p.victim, -10, 'refuse'); this.addCred(ally, -8); const pacts = this.pactsBetween(ally, p.victim); pacts.forEach(x => { x.breaches = (x.breaches || 0) + 1; });
    const cancelled = pacts.filter(x => x.breaches >= 3); if (cancelled.length) { const d = this.ensure(this.gs()); d.pacts = d.pacts.filter(x => !cancelled.includes(x)); this.touch(); this.say(`پیمان ${this.name(ally)} و ${this.name(p.victim)} بر اثر نقض مکرر تعهد لغو شد.`, '⚠️ لغو پیمان', 4, [ally, p.victim]); }
    this.say(`${this.name(ally)} ${expired ? 'به درخواست کمک' : 'درخواست کمک'} ${this.name(p.victim)} ${reason ? '(' + reason + ') ' : ''}پاسخ مثبت نداد؛ روابط و اعتبار پیمان کاهش یافت.`, '🛡️ تعهد دفاعی', 4, [ally, p.victim]);
  }
};

if (typeof module !== 'undefined') module.exports = { Dip, DIPC, REL_LABELS, DIP_ACTIONS };
