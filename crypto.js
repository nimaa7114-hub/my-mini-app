'use strict';
/* =========================================================
 * Crypto market (v0.8): 20 coins. Pure logic, no DOM. Plugs into Market (Market.modules.crypto, state in M.crypto).
 * Start state = real prices of 2025-12-31 (the game starts on 2026-01-01); after that ONLY the simulation moves prices.
 *   price  = driven by the market regime (bull / chop / bear), the coin's beta, its own volatility, news, regulation,
 *            adoption (the "anchor" value the price is pulled back to) and the size of the whole crypto market vs world GDP.
 *   trades = same rules as the stock exchange: units fixed at the pre-trade price, price impact AFTER the trade (from trade size / market cap),
 *            transparent exchange fee, buy lock until the next period, no buy-after-sell / sell-after-buy loop inside one period.
 *   money  = unrealised gain never touches the treasury; a sale adds the proceeds, the realised gain is booked once in eco.fin.
 * Units of a coin are decimal-safe: quantities are normalised to 12 significant digits and "sell all" sells exactly what is held.
 * ======================================================= */
const CRYPTO = {
  fee: 0.002,                        // exchange fee on every buy and sell (shown in the preview)
  impactA: 0.5, impactExp: 0.85, impactCap: 0.35, permanent: 0.05, tmpDecay: 0.9,
  revert: 0.07,                      // pull of the price toward the anchor (share of ln(P/anchor) per step)
  stepCap: [-0.5, 0.7],
  sizeShare: 0.05, sizeDrag: 0.12,   // one coin above 5 % of world GDP is braked
  totalShare: 0.10, totalDrag: 0.12, // the whole crypto market above 10 % of world GDP is braked
  reg: { bull: { mu: 0.7, sig: 0.55, dur: 1.5, fa: 'بازار صعودی' }, chop: { mu: 0.05, sig: 0.5, dur: 1.0, fa: 'بازار خنثی' }, bear: { mu: -0.55, sig: 0.6, dur: 1.1, fa: 'بازار نزولی' } },
  news: { p: 0.06, sd: 0.12, report: 0.12 }, regulation: { yearly: 0.25 }, disaster: { yearly: 0.006, loss: 0.2 },
  hist: 24, log: 40, newsImpact: 0.03
};

// [symbol, name, kind, price USD at 2025-12-31, circulating supply, yearly volatility, beta to the crypto market, yearly adoption growth, verified price]
const CRYPTO_DATA = [
  ['BTC', 'Bitcoin', 'ذخیره ارزش', 87400, 19.98e6, 0.50, 1.00, 0.10, true],
  ['ETH', 'Ethereum', 'قراردادهای هوشمند', 2931.03, 120.7e6, 0.70, 1.25, 0.09, true],
  ['BNB', 'BNB', 'اکوسیستم صرافی', 860, 138e6, 0.65, 1.10, 0.06, false],
  ['XRP', 'XRP', 'پرداخت و تسویه', 1.84, 60.3e9, 0.85, 1.30, 0.05, true],
  ['SOL', 'Solana', 'قراردادهای هوشمند', 125, 560e6, 0.85, 1.45, 0.08, false],
  ['TRX', 'TRON', 'پرداخت و تتر', 0.28, 94.8e9, 0.60, 0.80, 0.04, true],
  ['DOGE', 'Dogecoin', 'میم‌کوین', 0.12, 151e9, 1.00, 1.50, 0.00, true],
  ['ADA', 'Cardano', 'قراردادهای هوشمند', 0.35, 36.4e9, 0.85, 1.30, 0.03, true],
  ['BCH', 'Bitcoin Cash', 'پرداخت', 600, 19.98e6, 0.70, 1.10, 0.01, false],
  ['LINK', 'Chainlink', 'اوراکل داده', 12.4, 628e6, 0.85, 1.35, 0.05, false],
  ['XLM', 'Stellar', 'پرداخت و تسویه', 0.22, 32.5e9, 0.85, 1.30, 0.03, false],
  ['AVAX', 'Avalanche', 'قراردادهای هوشمند', 12.3, 422e6, 0.90, 1.45, 0.03, false],
  ['SUI', 'Sui', 'قراردادهای هوشمند', 1.45, 3.7e9, 1.00, 1.60, 0.06, false],
  ['TON', 'Toncoin', 'پرداخت و پیام‌رسان', 1.55, 2.5e9, 0.80, 1.20, 0.04, false],
  ['LTC', 'Litecoin', 'پرداخت', 75, 76.6e6, 0.70, 1.10, 0.01, false],
  ['DOT', 'Polkadot', 'زیرساخت بین‌زنجیره‌ای', 2.0, 1.66e9, 0.85, 1.35, 0.02, false],
  ['SHIB', 'Shiba Inu', 'میم‌کوین', 0.0000078, 589.2e12, 1.10, 1.50, 0.00, false],
  ['HBAR', 'Hedera', 'شبکه سازمانی', 0.118, 42.5e9, 0.90, 1.35, 0.03, false],
  ['UNI', 'Uniswap', 'امور مالی غیرمتمرکز', 5.4, 600e6, 0.90, 1.40, 0.03, false],
  ['XMR', 'Monero', 'حریم خصوصی', 459, 18.45e6, 0.75, 0.90, 0.03, false]
];

const Crypto = {
  q12: x => Number(Number(x).toPrecision(12)),                                   // decimal-safe quantity
  mcap: c => c.price * c.sup / 1e9,                                              // USD billion
  change: c => c.pp > 0 ? (c.price / c.pp - 1) * 100 : 0,                          // same base for price and market cap
  indexChange: C => C.ipp > 0 ? (C.index / C.ipp - 1) * 100 : 0,
  sorted: M => Object.values(M.crypto.coins).sort((a, b) => a.rank - b.rank),
  ready: node => !!(node.eco && node.eco.enabled && node.eco.crypto && node.c && node.c.gdp != null && node.t != null),

  initCoin(d) {
    const [sym, name, kind, price, sup, sigma, beta, adopt, verified] = d;
    return { sym, name, kind, price, price0: price, sup, F: price, sigma, beta, adopt, verified, mc0: price * sup / 1e9, tmp: 0, vol: 0, ch: 0, start: price, pp: price, hist: [price], rank: 0, rank0: 0, dead: false };
  },
  init() {
    const coins = {}; CRYPTO_DATA.forEach(d => { coins[d[0]] = this.initCoin(d); });
    const C = { enabled: true, v: 1, coins, reg: 'chop', regLeft: 0.8, seq: 0, index: 100, ipp: 100, mc0: 0, hist: [100], trades: [], shocks: [], mood: 0 };
    C.mc0 = Object.values(coins).reduce((a, c) => a + this.mcap(c), 0);
    this.rank(C); Object.values(coins).forEach(c => { c.rank0 = c.rank; });
    return C;
  },
  rank(C) { Object.values(C.coins).sort((a, b) => this.mcap(b) - this.mcap(a)).forEach((c, i) => { c.rank = i + 1; }); },
  reindex(M) { const C = M.crypto; C.index = 100 * Object.values(C.coins).reduce((a, c) => a + this.mcap(c), 0) / C.mc0; },
  // Called by Market.restore / Market.create: fills what an older save does not have
  restore(M) {
    const base = this.init();
    if (!M.crypto || !M.crypto.coins) { M.crypto = base; return M.crypto; }
    const C = M.crypto; C.enabled = true;
    CRYPTO_DATA.forEach(d => { if (!C.coins[d[0]]) C.coins[d[0]] = base.coins[d[0]]; });
    Object.values(C.coins).forEach(c => { c.hist = c.hist || [c.price]; });
    this.saneAll(M);                                  // v0.11.2: repairs a coin price / anchor already broken by the old shock bug
    ['trades', 'shocks'].forEach(k => { C[k] = C[k] || []; });
    C.reg = C.reg || 'chop'; C.regLeft = C.regLeft ?? 0.8; C.seq = C.seq || 0; C.mc0 = C.mc0 || base.mc0; C.hist = C.hist || [100]; if (!(C.ipp > 0)) C.ipp = C.index || 100;
    this.rank(C); this.reindex(M); this.saneAll(M);
    return C;
  },
  begin(M) { const C = M.crypto; Object.values(C.coins).forEach(c => { c.start = c.pp = c.price; c.vol = 0; }); C.ipp = C.index; },
  end(M) { const C = M.crypto; Object.values(C.coins).forEach(c => { c.ch = (c.price / (c.start || c.price) - 1) * 100; }); },

  /* ---------- holdings: ONE calculation for every screen ---------- */
  position(h, co) {
    const u = h ? h.u : 0, value = u * co.price / 1e9, cost = h ? h.cost : 0;
    return { u, value, cost, avg: u > 0 ? cost * 1e9 / u : 0, gain: value - cost, pct: cost > 0 ? (value / cost - 1) * 100 : 0 };
  },
  value(eco, M) {      // v0.11.2: a holding broken by the old bug is skipped, not summed into the portfolio
    const items = []; let cost = 0, value = 0;
    Object.keys(eco.crypto || {}).forEach(sym => { const co = M.crypto.coins[sym], h = eco.crypto[sym]; if (!co || !h) return; const p = this.position(h, co); if (!this.okN(p.value) || !this.okN(p.cost)) return; items.push({ sym, co, h, ...p }); cost += p.cost; value += p.value; });
    return { items, cost, value, gain: value - cost, pct: cost > 0 ? (value / cost - 1) * 100 : 0, realized: eco.fin ? eco.fin.crRealized || 0 : 0 };
  },
  sellable: (h, clock) => h ? Math.max(0, h.u - (h.lc === clock ? h.lk : 0)) : 0,
  dirBlock(eco, sym, side, clock) {
    const d = eco.crDir && eco.crDir[sym];
    if (!d || d.c !== clock || d.s === side) return null;
    return side === 'buy' ? 'در همین دوره از این ارز فروخته‌اید؛ خرید مجدد تا دوره بعد ممکن نیست.' : 'در همین دوره از این ارز خریده‌اید؛ فروش تا دوره بعد ممکن نیست.';
  },
  markDir(eco, sym, side, clock) { (eco.crDir || (eco.crDir = {}))[sym] = { c: clock, s: side }; },
  impact(M, co, V, side) {
    const x = Math.max(V, 0) / this.mcap(co), liq = 1 + 0.5 * (co.sigma - 0.5), mood = 1 + side * Math.max(-0.15, Math.min(0.15, M.crypto.mood || 0)), noise = 0.88 + 0.24 * hash01(co.sym + '|c' + M.crypto.seq);
    return Math.min(CRYPTO.impactCap, CRYPTO.impactA * Math.pow(x, CRYPTO.impactExp) * liq * mood * noise);
  },

  maxBuy(node, M, sym, clock) {
    if (!this.ready(node) || !M.crypto.coins[sym] || node.t <= 0) return 0;
    if (clock != null && this.dirBlock(node.eco, sym, 'buy', clock)) return 0;
    return node.t;
  },
  quoteBuy(node, M, sym, V, clock) {
    const fail = msg => ({ ok: false, msg }), co = M.crypto.coins[sym];
    if (!co) return fail('ارز پیدا نشد.');
    if (!this.ready(node)) return fail('بازار کریپتو برای این کشور فعال نیست.');
    if (!this.okP(co.price) || !this.okN(node.t)) return fail('داده‌ی بازار یا خزانه نامعتبر است؛ معامله انجام نشد.');
    if (!(V > 0) || !isFinite(V)) return fail('مبلغ معتبر نیست.');
    if (V > node.t * (1 + 1e-12) + 1e-9) return fail('خزانه کافی نیست.');
    const blk = clock != null && this.dirBlock(node.eco, sym, 'buy', clock); if (blk) return fail(blk);
    const fee = V * CRYPTO.fee, price0 = co.price, units = this.q12((V - fee) * 1e9 / price0);      // units fixed at the pre-trade price
    const impact = this.impact(M, co, V, 1), price1 = price0 * (1 + impact);
    if (![fee, units, impact, price1].every(this.okN) || !(units > 0) || !(price1 > 0)) return fail('محاسبه‌ی معامله نامعتبر است؛ معامله انجام نشد.');
    return { ok: true, V, fee, units, impact, price0, price1 };
  },
  buy(node, M, sym, V, clock, o = {}) {
    const q = this.quoteBuy(node, M, sym, V, clock); if (!q.ok) return q;
    const e = node.eco, co = M.crypto.coins[sym], t0 = node.t;
    if (!this.okN(e.fin.crBuy)) e.fin.crBuy = 0; if (!this.okN(e.fin.crFee)) e.fin.crFee = 0;
    const h = e.crypto[sym] || (e.crypto[sym] = { u: 0, cost: 0, lk: 0, lc: -1 });
    if (!this.okN(h.u)) h.u = 0; if (!this.okN(h.cost)) h.cost = 0; if (!this.okN(h.lk)) h.lk = 0;
    h.u = this.q12(h.u + q.units); h.cost += V; h.lk = h.lc === clock ? this.q12(h.lk + q.units) : q.units; h.lc = clock;     // cost basis = everything paid, fee included
    node.t = t0 - V; if (!this.okN(node.t)) { node.t = t0; return { ok: false, msg: 'تراکنش نامعتبر بود؛ خزانه تغییر نکرد.' }; }
    e.fin.crBuy += V; e.fin.crFee += q.fee; this.markDir(e, sym, 'buy', clock);
    co.price = q.price1; co.F *= 1 + CRYPTO.permanent * q.impact; co.tmp = (co.tmp || 0) + Math.log(1 + q.impact) * (1 - CRYPTO.permanent); co.vol += V;
    M.crypto.seq++; this.rank(M.crypto); this.reindex(M);
    M.crypto.trades.unshift({ date: o.date || M.date || null, id: node.c.id, sym, kind: 'buy', V, u: q.units, px: q.price0, me: !!o.me }); M.crypto.trades.length = Math.min(M.crypto.trades.length, CRYPTO.log);
    q.news = q.impact >= CRYPTO.newsImpact ? `${node.c.nameFa} خرید بزرگی از ${co.name} انجام داد؛ قیمت ارز بالا رفت.` : null;
    return q;
  },
  quoteSell(node, M, sym, units, clock) {
    const fail = msg => ({ ok: false, msg }), co = M.crypto.coins[sym];
    if (!co) return fail('ارز پیدا نشد.');
    if (!this.ready(node)) return fail('بازار کریپتو برای این کشور فعال نیست.');
    const h = node.eco.crypto[sym];
    if (!h || !(h.u > 0)) return fail('موجودی از این ارز ندارید.');
    const free = this.sellable(h, clock);
    if (free <= 0) return fail('🔒 این ارز در همین دوره خریداری شده و تا دوره بعد قابل فروش نیست.');
    const blk = this.dirBlock(node.eco, sym, 'sell', clock); if (blk) return fail(blk);
    if (!this.okP(co.price) || !this.okN(node.t) || !this.okP(h.u) || !this.okN(h.cost)) return fail('داده‌ی بازار یا موجودی نامعتبر است؛ معامله انجام نشد.');
    if (!(units > 0) || !isFinite(units)) return fail('مقدار معتبر نیست.');
    if (units > free * (1 + 1e-9)) return fail('مقدار بیشتر از موجودی قابل فروش است.');
    const all = units >= free * (1 - 1e-9) && free >= h.u * (1 - 1e-12);
    units = units >= free * (1 - 1e-9) ? free : this.q12(units);           // asking for "everything" sells exactly what is held (no rounding leftovers)
    const price0 = co.price, gross = units * price0 / 1e9, fee = gross * CRYPTO.fee, proceeds = gross - fee, costPart = all ? h.cost : h.cost * units / h.u;
    const impact = this.impact(M, co, gross, -1), price1 = price0 * (1 - impact);
    const gain = proceeds - costPart;
    if (![units, impact, price1, gross, fee, proceeds, costPart, gain].every(this.okN) || !(price1 > 0) || proceeds < 0) return fail('محاسبه‌ی معامله نامعتبر است؛ معامله انجام نشد.');
    return { ok: true, units, impact, price0, price1, gross, fee, proceeds, costPart, gain, all };
  },
  sell(node, M, sym, units, clock, o = {}) {
    const q = this.quoteSell(node, M, sym, units, clock); if (!q.ok) return q;
    const e = node.eco, co = M.crypto.coins[sym], h = e.crypto[sym], t0 = node.t;
    ['crSell', 'crFee', 'crRealized'].forEach(k => { if (!this.okN(e.fin[k])) e.fin[k] = 0; });
    node.t = t0 + q.proceeds; if (!this.okN(node.t)) { node.t = t0; return { ok: false, msg: 'تراکنش نامعتبر بود؛ خزانه تغییر نکرد.' }; }
    e.fin.crSell += q.proceeds; e.fin.crFee += q.fee; e.fin.crRealized += q.gain; this.markDir(e, sym, 'sell', clock);
    h.u = this.q12(h.u - q.units); h.cost -= q.costPart;
    if (q.all || h.u <= 0) delete e.crypto[sym];
    co.price = q.price1; co.F *= 1 - CRYPTO.permanent * q.impact; co.tmp = (co.tmp || 0) + Math.log(1 - q.impact) * (1 - CRYPTO.permanent); co.vol += q.gross;
    M.crypto.seq++; this.rank(M.crypto); this.reindex(M);
    M.crypto.trades.unshift({ date: o.date || M.date || null, id: node.c.id, sym, kind: 'sell', V: q.proceeds, u: q.units, px: q.price0, me: !!o.me }); M.crypto.trades.length = Math.min(M.crypto.trades.length, CRYPTO.log);
    q.news = q.impact >= CRYPTO.newsImpact ? `${node.c.nameFa} بخش مهمی از ${co.name} را فروخت؛ قیمت ارز افت کرد.` : null;
    return q;
  },

  /* ---------- one 2-month step ---------- */
  // Hook for events (bans, hacks, boom of adoption): Crypto.addShock(M, { sym|null, pct: change of the anchor in %, steps })
  addShock(M, sh) {
    const n = Math.max(1, Math.round(Number(sh.steps)) || 1), pct = Number(sh.pct);
    if (!isFinite(pct)) return;                                                         // a shock without a valid size is ignored, never stored
    M.crypto.shocks.push({ sym: sh.sym || null, pct, steps: n, left: n });             // v0.11.2: `steps` was missing → pct / undefined = NaN (root cause of the NaN price / treasury bug)
  },
  // v0.11.2: a price / anchor that is not a finite positive number is rebuilt from the last valid value (coin market only; never touches the treasury)
  okN: x => typeof x === 'number' && isFinite(x),
  okP: x => typeof x === 'number' && isFinite(x) && x > 0,
  sane(co) {
    let fixed = false;
    if (!this.okP(co.price)) { const h = (Array.isArray(co.hist) ? co.hist : []).filter(this.okP).pop(); co.price = h || (this.okP(co.start) ? co.start : co.price0); fixed = true; }
    if (!this.okP(co.F)) { co.F = co.price; fixed = true; }
    if (!this.okN(co.tmp)) { co.tmp = 0; fixed = true; }
    if (!this.okN(co.vol)) { co.vol = 0; fixed = true; }
    if (!this.okP(co.pp)) { co.pp = co.price; fixed = true; }
    if (!this.okP(co.start)) { co.start = co.price; fixed = true; }
    if (!this.okN(co.ch)) { co.ch = 0; fixed = true; }
    if (!Array.isArray(co.hist) || !co.hist.every(this.okP)) { co.hist = (co.hist || []).filter(this.okP); if (!co.hist.length) co.hist = [co.price]; fixed = true; }
    return fixed;
  },
  saneAll(M) {
    const C = M.crypto; let any = false;
    Object.values(C.coins).forEach(co => { if (this.sane(co)) any = true; });
    if (!this.okN(C.mood)) { C.mood = 0; any = true; }
    C.shocks = (C.shocks || []).filter(sh => this.okN(sh.pct)).map(sh => { if (!(sh.steps > 0)) sh.steps = Math.max(1, sh.left || 1); return sh; });   // old saves: shocks stored without `steps`
    if (any) { this.rank(C); this.reindex(M); if (!(C.index > 0) || !isFinite(C.index)) C.index = 100; if (!(C.ipp > 0)) C.ipp = C.index; }
    return any;
  },
  step(M, nodes, ctx, events) {
    const C = M.crypto, dt = ctx.months / 12, R = CRYPTO.reg;
    // temporary part of earlier trades' impact fades first
    Object.values(C.coins).forEach(co => { if (co.tmp) { const d = co.tmp * CRYPTO.tmpDecay; co.price *= Math.exp(-d); co.tmp -= d; } });
    let gdpW = 0; nodes.forEach(n => { if (n.c && n.c.gdp != null) gdpW += n.c.gdp; });
    // market regime: lasts a while; a world financial crisis (stock market) pushes it toward bear
    const crisis = M.stock && M.stock.crisis && M.stock.crisis.left > 0 ? M.stock.crisis.sev : 0;
    C.regLeft -= dt;
    if (C.regLeft <= 0 || (crisis && C.reg !== 'bear' && Rng.next(M) < 0.5 * crisis)) {
      const r = Rng.next(M), prev = C.reg;
      C.reg = prev === 'bull' ? (r < 0.55 ? 'chop' : 'bear') : prev === 'bear' ? (r < 0.5 ? 'chop' : 'bull') : (r < 0.5 ? 'bull' : 'bear');
      if (crisis && C.reg === 'bull') C.reg = 'bear';
      C.regLeft = R[C.reg].dur * (0.6 + 0.8 * Rng.next(M));
      if (events && C.reg !== prev && C.reg !== 'chop') events.push(C.reg === 'bull' ? 'بازار ارزهای دیجیتال وارد دوره‌ی صعودی شد.' : 'بازار ارزهای دیجیتال دچار ریزش گسترده شد.');
    }
    const rg = R[C.reg], z = Rng.gauss(M);
    const mret = (rg.mu - 0.5 * rg.sig * rg.sig) * dt + rg.sig * Math.sqrt(dt) * z - 0.08 * crisis;
    C.mood = 0.3 * C.mood + Math.max(-0.5, Math.min(0.5, mret));
    // regulation (global): restrictive more often than supportive
    let reg = 0;
    if (Rng.next(M) < 1 - Math.exp(-dt * CRYPTO.regulation.yearly)) {
      reg = Rng.next(M) < 0.6 ? -(0.08 + 0.12 * Rng.next(M)) : (0.04 + 0.08 * Rng.next(M));
      if (events) events.push(reg < 0 ? 'محدودیت‌های جدید دولتی بازار ارزهای دیجیتال را تحت فشار گذاشت.' : 'مقررات روشن‌تر برای ارزهای دیجیتال اعتماد بازار را بالا برد.');
    }
    const total = Object.values(C.coins).reduce((a, c) => a + this.mcap(c), 0), totDrag = gdpW > 0 ? CRYPTO.totalDrag * Math.max(0, Math.log(total / (CRYPTO.totalShare * gdpW))) : 0;
    Object.values(C.coins).forEach(co => {
      const top2 = co.sym === 'BTC' || co.sym === 'ETH';
      let jump = reg * (0.6 + 0.4 * co.beta);
      if (Rng.next(M) < CRYPTO.news.p * dt * 6) { const j = CRYPTO.news.sd * co.sigma / 0.7 * Rng.gauss(M); jump += j; if (events && co.rank <= 8 && Math.abs(j) >= CRYPTO.news.report) events.push(j > 0 ? `خبرهای مثبت درباره‌ی ${co.name} قیمت آن را بالا برد.` : `خبرهای منفی درباره‌ی ${co.name} قیمت آن را پایین آورد.`); }
      if (!top2 && !co.dead && Rng.next(M) < 1 - Math.exp(-dt * CRYPTO.disaster.yearly)) { jump += Math.log(CRYPTO.disaster.loss); if (events) events.push(`حمله‌ی سایبری و بحران اعتماد، ارزش ${co.name} را سقوط داد.`); }
      C.shocks.forEach(sh => { if (sh.left > 0 && (!sh.sym || sh.sym === co.sym)) jump += sh.pct / (100 * Math.max(1, sh.steps || sh.left || 1)); });
      const sizeDrag = gdpW > 0 ? CRYPTO.sizeDrag * Math.max(0, Math.log(this.mcap(co) / (CRYPTO.sizeShare * gdpW))) : 0;
      const nF = co.F * Math.exp((co.adopt - sizeDrag - totDrag) * dt + jump); co.F = this.okP(nF) ? Math.max(1e-12, nF) : (this.okP(co.F) ? co.F : co.price);            // adoption / technology: the anchor the price is pulled toward
      const idio = co.sigma * Math.sqrt(dt) * 0.8 * Rng.gauss(M), rev = -CRYPTO.revert * Math.log(co.price / co.F), drag = 0.5 * Math.pow(0.8 * co.sigma, 2) * dt;
      const r = Math.max(CRYPTO.stepCap[0], Math.min(CRYPTO.stepCap[1], co.beta * mret - drag + idio + rev + jump * 0.5));
      const np = co.price * Math.exp(r);
      if (this.okP(np) && this.okP(co.F)) co.price = Math.max(1e-12, np); else { console.error('Crypto.step: invalid value for', co.sym, np, co.F); this.sane(co); }   // an unexpected invalid value stays inside this coin
      co.hist = [...co.hist, +Number(co.price.toPrecision(5))].slice(-CRYPTO.hist);
    });
    C.shocks.forEach(sh => { sh.left--; }); C.shocks = C.shocks.filter(sh => sh.left > 0);
    this.saneAll(M);
    this.rank(C); this.reindex(M); C.hist = [...C.hist, +C.index.toFixed(2)].slice(-CRYPTO.hist);
  }
};
if (typeof Market !== 'undefined') Market.modules.crypto = Crypto;
if (typeof module !== 'undefined') module.exports = { CRYPTO, CRYPTO_DATA, Crypto };
