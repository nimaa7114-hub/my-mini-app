'use strict';
/* =========================================================
 * Global market (v0.7): commodity market + stock exchange. Pure logic, no DOM.
 * It works on the SAME country state as everything else: every country has eco.resources (reserve, bought, unitValue),
 * eco.stocks (its portfolio) and eco.fin (financial ledger); the player's country and the 194 NPC countries use identical code.
 * Money is USD billion. Time: the engine always steps 2 months; 2 / 6 / 12 months are 1 / 3 / 6 steps, so every effect scales with the period.
 *
 * Money flows (each one is booked exactly once):
 *   commodity SELL V  → treasury +90 % of V (+100 % for units that were bought, not produced), GDP +10 % of V (only for own units, once, at the trade)
 *   commodity BUY  V  → treasury −V, GDP unchanged
 *   stock BUY      V  → treasury −V (cost basis V). Price rises by the market impact; the buyer pays the price AFTER the impact.
 *   stock SELL        → treasury +sale value (shares × price after the impact); realised gain = sale value − cost basis, booked separately
 *   capital gain      → only a change of asset value (unrealised) until sold; never touches the treasury or the GDP
 *   dividend          → treasury +shares × dividend per share, once a year per company; booked as government revenue of that period
 * ======================================================= */
const MARKET = {
  commodity: {
    stepVol: 0.03,                     // random move of a world price per 2-month step: −3 % … +3 % (supply/demand and mean reversion are inside this band)
    revert: 0.10,                      // pull back toward the anchor price (share of ln(price/anchor) per step)
    sdWeight: 0.25, sdCap: 0.01,       // world production/demand balance pushes the price by at most ±1 % per step
    impactA: 0.9, impactExp: 0.85, impactCap: 0.40,   // price impact of a trade = A × (trade value ÷ world market)^exp, capped
    sellTreasury: 0.90, sellGdp: 0.10, // sale of 100 → 90 treasury + 10 GDP
    newsShare: 0.004, newsBig: 0.012, newsOwn: 0.015, // trade news: ≥ 0.4 % of the world market (big: 1.2 %) or ≥ 1.5 % of the seller's GDP
    npcMin: 0.0004,                    // NPCs ignore trades smaller than this share of their GDP
    anchorBack: 0.08, min: 0.2, max: 5, hist: 24, log: 40
  },
  stock: {
    impactA: 0.46, impactExp: 0.85, impactCap: 0.35, permanent: 0.05, tmpDecay: 0.9,   // price impact of a trade: only 5 % stays in the fair value, the temporary rest fades by 90 % each step (so a buy→wait→sell loop earns about the normal drift)
    revert: 0.12,                      // price pulls toward the fair value (share of ln(P/F) per step)
    mktVol: 0.12, sentKeep: 0.3,       // market-wide yearly volatility, persistence of the market mood
    stepCap: [-0.22, 0.25],            // largest move of one share in one step
    maxOwn: 1,                         // a country may own up to 100 % of a company (limited by the shares still available)
    npc: { maxPortGdp: 0.25, surplusShare: 0.35, minTrade: 0.0003, maxDebt: 0.8, takeProfit: 1.30, distressSell: 0.25, trimSell: 0.10, concentration: 0.20 },
    hist: 24, log: 40, newsImpact: 0.04,
    // v0.8 fundamentals: the fair value follows the company's regime (earnings growth), its home economy, inflation/interest, size and crises – randomness is only the complement
    sizeShare: 0.05, sizeDrag: 0.05,   // a company worth more than 5 % of world GDP is braked by 5 %/yr per e-fold of extra size
    marketCap: { share: 0.55, drag: 0.06 },   // all listed companies together above 55 % of world GDP: extra drag on every company
    crisis: { base: 0.03, perWeak: 0.02, steps: [3, 6], sent: -0.05, mu: -0.12, hazard: 3 },   // yearly chance of a world financial crisis, its length (steps), effects
    bankrupt: { base: 0.002, distress: 0.03, slump: 0.008, loss: 0.04 },     // yearly bankruptcy chance by regime; price falls to 4 % of its value
    newsJump: { p: 0.04, sd: 0.05, report: 0.07 }
  }
};
// Company regimes: g = yearly growth of earnings / fair value (%), dur = typical length (years)
const REGIMES = {
  nova: { g: 30, dur: 1.2, fa: 'جهش استثنایی' }, boom: { g: 12, dur: 3, fa: 'رشد قوی' }, steady: { g: 6, dur: 5, fa: 'رشد تدریجی' },
  weak: { g: 1, dur: 2.5, fa: 'عملکرد ضعیف' }, slump: { g: -5, dur: 3, fa: 'رکود' }, distress: { g: -17, dur: 2, fa: 'بحران مالی' }
};
const STOCK_LEV = { chips: 0.3, hyper: 0.5, ev: 0.55, bigtech: 0.15, industrial: 0.5, finance: 0.7, pharma: 0.3, energy: 0.5, staples: 0.3 };

// Tradable world commodities (key = resource key in eco.resources). base = game starting price (units differ per commodity); electricity cannot be traded.
const COMMODITIES = [
  { key: 'oil', fa: 'نفت', icon: '🛢', unit: 'دلار / بشکه', base: 72, dec: 2 },
  { key: 'gas', fa: 'گاز', icon: '🔥', unit: 'دلار / MMBtu', base: 3.4, dec: 2 },
  { key: 'iron', fa: 'سنگ آهن', icon: '⛏', unit: 'دلار / تن', base: 105, dec: 1 },
  { key: 'food', fa: 'مواد غذایی', icon: '🌾', unit: 'دلار / تن', base: 260, dec: 1 },
  { key: 'petchem', fa: 'مواد پتروشیمی', icon: '⚗️', unit: 'دلار / تن', base: 950, dec: 0 }
];

// The four pages of the global market page. enabled:false = «به‌زودی»; the engine already has a slot for them (Market.modules, M.crypto, M.arms).
const MARKET_PAGES = [
  { key: 'commodity', icon: '🛢', fa: 'بازار کالا', desc: 'قیمت جهانی نفت، گاز، آهن، غذا و مواد پتروشیمی؛ خرید و فروش از ذخایر کشور', enabled: true },
  { key: 'stock', icon: '📈', fa: 'بورس', desc: '۵۰ شرکت بزرگ جهان؛ سهام، سود سهام و سود سرمایه‌ای', enabled: true },
  { key: 'crypto', icon: '₿', fa: 'کریپتو', desc: '۲۰ ارز دیجیتال با نوسان بالا؛ خرید و فروش با قیمت زنده', enabled: true },
  { key: 'arms', icon: '🛩', fa: 'بازار تجهیزات جنگی', desc: 'خرید و فروش موشک، پدافند و فناوری نظامی؛ هر معامله با رأی‌گیری جهانی', enabled: true }
];

const STOCK_TYPES = {   // g = expected yearly price growth (%, without dividends), sigma = yearly volatility, beta = sensitivity to the market and the world economy
  chips: { g: 10, sigma: 0.40, beta: 1.5, policy: 'رشد' },
  hyper: { g: 12, sigma: 0.50, beta: 1.7, policy: 'رشد' },
  ev: { g: 9, sigma: 0.55, beta: 1.8, policy: 'رشد' },
  bigtech: { g: 8, sigma: 0.28, beta: 1.15, policy: 'رشد و سود محدود' },
  industrial: { g: 6, sigma: 0.25, beta: 1.0, policy: 'متعادل' },
  finance: { g: 6, sigma: 0.23, beta: 1.05, policy: 'سود پایدار' },
  pharma: { g: 5.5, sigma: 0.22, beta: 0.65, policy: 'سود پایدار' },
  energy: { g: 3, sigma: 0.22, beta: 0.85, policy: 'سود بالا' },
  staples: { g: 4.5, sigma: 0.16, beta: 0.55, policy: 'سود پایدار' }
};

// Real starting state (approximate market snapshot used ONLY as the initial state; the simulation takes over from the first period).
// [symbol, English name, Persian name, country id (null = not a game country), industry, price USD, market cap USD bn, dividend yield %, type]
const STOCK_DATA = [
  ['AAPL', 'Apple', 'اپل', 'us', 'فناوری و دستگاه‌های هوشمند', 342.37, 4980, 0.4, 'bigtech'],
  ['NVDA', 'NVIDIA', 'انویدیا', 'us', 'نیمه‌هادی و هوش مصنوعی', 186.64, 4500, 0.03, 'chips'],
  ['MSFT', 'Microsoft', 'مایکروسافت', 'us', 'نرم‌افزار و رایانش ابری', 530.61, 3940, 0.7, 'bigtech'],
  ['GOOGL', 'Alphabet', 'آلفابت (گوگل)', 'us', 'فناوری و تبلیغات', 284.78, 3480, 0.3, 'bigtech'],
  ['AMZN', 'Amazon', 'آمازون', 'us', 'تجارت الکترونیک و ابر', 259.30, 2800, 0, 'bigtech'],
  ['TSM', 'TSMC', 'تی‌اس‌ام‌سی', null, 'ساخت نیمه‌هادی', 375.44, 1690, 1.2, 'chips'],
  ['2222', 'Saudi Aramco', 'آرامکوی عربستان', 'sa', 'نفت و گاز', 6.85, 1650, 4.5, 'energy'],
  ['META', 'Meta', 'متا', 'us', 'شبکه‌های اجتماعی', 610.15, 1560, 0.3, 'bigtech'],
  ['TSLA', 'Tesla', 'تسلا', 'us', 'خودروی برقی', 358.22, 1420, 0, 'ev'],
  ['AVGO', 'Broadcom', 'برودکام', 'us', 'نیمه‌هادی', 293.69, 1400, 0.8, 'chips'],
  ['LLY', 'Eli Lilly', 'الی‌لیلی', 'us', 'دارو', 1354, 1270, 0.6, 'pharma'],
  ['BRK', 'Berkshire Hathaway', 'برکشایر هاثوی', 'us', 'هلدینگ مالی', 570.89, 1220, 0, 'finance'],
  ['WMT', 'Walmart', 'والمارت', 'us', 'خرده‌فروشی', 125.52, 996, 0.8, 'staples'],
  ['JPM', 'JPMorgan Chase', 'جی‌پی‌مورگان', 'us', 'بانک', 334.49, 888, 1.9, 'finance'],
  ['V', 'Visa', 'ویزا', 'us', 'پرداخت', 422.65, 785, 0.8, 'finance'],
  ['MU', 'Micron', 'میکرون', 'us', 'نیمه‌هادی حافظه', 690, 781, 0.15, 'chips'],
  ['AMD', 'AMD', 'ای‌ام‌دی', 'us', 'نیمه‌هادی', 449.04, 736, 0, 'chips'],
  ['XOM', 'Exxon Mobil', 'اکسون‌موبیل', 'us', 'نفت و گاز', 165.87, 677, 2.9, 'energy'],
  ['JNJ', 'Johnson & Johnson', 'جانسون‌اندجانسون', 'us', 'دارو و تجهیزات پزشکی', 276.22, 665, 2.2, 'pharma'],
  ['000660', 'SK Hynix', 'اس‌کی هاینیکس', 'kr', 'نیمه‌هادی حافظه', 127.34, 609, 0.5, 'chips'],
  ['005930', 'Samsung Electronics', 'سامسونگ الکترونیکس', 'kr', 'الکترونیک و نیمه‌هادی', 140, 850, 1.0, 'chips'],
  ['0700', 'Tencent', 'تنسنت', 'cn', 'فناوری و بازی', 75.6, 689, 0.8, 'bigtech'],
  ['MA', 'Mastercard', 'مسترکارت', 'us', 'پرداخت', 652.7, 569, 0.5, 'finance'],
  ['ASML', 'ASML', 'ای‌اس‌ام‌ال', 'nl', 'تجهیزات نیمه‌هادی', 1424.75, 547, 0.8, 'chips'],
  ['ABBV', 'AbbVie', 'ابوی', 'us', 'دارو', 291.31, 515, 2.9, 'pharma'],
  ['COST', 'Costco', 'کاستکو', 'us', 'خرده‌فروشی', 1053.56, 467, 0.5, 'staples'],
  ['CVX', 'Chevron', 'شورون', 'us', 'نفت و گاز', 212.61, 418, 3.6, 'energy'],
  ['KO', 'Coca-Cola', 'کوکاکولا', 'us', 'نوشیدنی', 95.67, 412, 2.6, 'staples'],
  ['PLTR', 'Palantir', 'پالانتیر', 'us', 'نرم‌افزار داده', 160.38, 386, 0, 'hyper'],
  ['PG', 'Procter & Gamble', 'پراکتر اند گمبل', 'us', 'کالای مصرفی', 165.4, 383, 2.7, 'staples'],
  ['CSCO', 'Cisco', 'سیسکو', 'us', 'تجهیزات شبکه', 93.85, 369, 2.0, 'industrial'],
  ['MRK', 'Merck', 'مرک', 'us', 'دارو', 146.73, 362, 2.5, 'pharma'],
  ['UNH', 'UnitedHealth', 'یونایتدهلث', 'us', 'بیمه و سلامت', 394.15, 353, 2.2, 'pharma'],
  ['ORCL', 'Oracle', 'اوراکل', 'us', 'نرم‌افزار و ابر', 116.10, 351, 1.4, 'bigtech'],
  ['HD', 'Home Depot', 'هوم دپو', 'us', 'خرده‌فروشی ساختمانی', 343.47, 343, 2.5, 'industrial'],
  ['BAC', 'Bank of America', 'بانک آو آمریکا', 'us', 'بانک', 49.42, 341, 2.0, 'finance'],
  ['GE', 'GE Aerospace', 'جی‌ئی ایروسپیس', 'us', 'هوافضا', 323.24, 334, 0.5, 'industrial'],
  ['PM', 'Philip Morris', 'فیلیپ موریس', 'us', 'دخانیات', 197.88, 308, 3.4, 'staples'],
  ['INTC', 'Intel', 'اینتل', 'us', 'نیمه‌هادی', 56.28, 299, 0, 'industrial'],
  ['HSBC', 'HSBC', 'اچ‌اس‌بی‌سی', 'gb', 'بانک', 87.06, 299, 3.5, 'finance'],
  ['NVS', 'Novartis', 'نوارتیس', 'ch', 'دارو', 162.55, 297, 3.0, 'pharma'],
  ['AZN', 'AstraZeneca', 'آسترازنکا', 'gb', 'دارو', 186.43, 289, 1.8, 'pharma'],
  ['TM', 'Toyota', 'تویوتا', 'jp', 'خودروسازی', 190, 290, 2.8, 'industrial'],
  ['MS', 'Morgan Stanley', 'مورگان استنلی', 'us', 'بانک سرمایه‌گذاری', 181.44, 284, 2.5, 'finance'],
  ['SHEL', 'Shell', 'شل', 'gb', 'نفت و گاز', 99.09, 282, 3.4, 'energy'],
  ['RY', 'Royal Bank of Canada', 'بانک سلطنتی کانادا', 'ca', 'بانک', 201.16, 279, 2.8, 'finance'],
  ['SAP', 'SAP', 'اس‌ای‌پی', 'de', 'نرم‌افزار', 233.45, 274, 1.1, 'bigtech'],
  ['BABA', 'Alibaba', 'علی‌بابا', 'cn', 'تجارت الکترونیک', 109.45, 266, 1.0, 'bigtech'],
  ['AMAT', 'Applied Materials', 'اپلاید متریالز', 'us', 'تجهیزات نیمه‌هادی', 332.72, 264, 0.5, 'chips'],
  ['NFLX', 'Netflix', 'نتفلیکس', 'us', 'رسانه و استریم', 63.41, 260, 0, 'bigtech']
];

/* ---------- helpers ---------- */
const clampM = (v, a, b) => Math.min(b, Math.max(a, v));
// Seeded random numbers: the generator state lives in the save (M.rng), so a reloaded game continues the same sequence.
const Rng = {
  next(M) {
    M.rng = (M.rng + 0x6D2B79F5) | 0;
    let t = Math.imul(M.rng ^ (M.rng >>> 15), 1 | M.rng);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  },
  gauss(M) { const u = Math.max(this.next(M), 1e-12), v = this.next(M); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
};
const setGdp = (c, gdp) => { c.gdp = gdp; if (c.population) c.gdpPerCapita = Math.round(c.gdp / c.population * 1000); };
const bn = (v, d = 1) => Number(v).toLocaleString('fa-IR', { maximumFractionDigits: d });
const moneyWords = b => b >= 1000 ? bn(b / 1000, 2) + ' تریلیون دلار' : b >= 1 ? bn(b, b < 10 ? 2 : 1) + ' میلیارد دلار' : b >= 0.001 ? bn(b * 1000, b < 0.01 ? 1 : 0) + ' میلیون دلار' : bn(b * 1e6, 0) + ' دلار';

/* =========================================================
 * Commodity market
 * ======================================================= */
const Commodity = {
  def: key => COMMODITIES.find(d => d.key === key),
  idx: (M, k) => M.commodity.idx[k] ?? 1,
  // ONE rule for every displayed change: current price vs the price at the start of the current period (pp). Trades move the price, so it is always live.
  change(M, k) { const pp = M.commodity.pp[k] || 1; return (this.idx(M, k) / pp - 1) * 100; },
  priceUsd(M, k) { return this.def(k).base * this.idx(M, k); },
  unitPrice(eco, M, k) { return eco.resources[k].unitValue * this.idx(M, k); },         // value of one unit of the country's own scale
  size: (M, k) => Math.max(M.commodity.size[k] || 0, 1e-9),                              // world demand value per 6 months
  impact(M, k, V) { const c = MARKET.commodity; return Math.min(c.impactCap, c.impactA * Math.pow(Math.max(V, 0) / this.size(M, k), c.impactExp)); },
  ready: (node, k) => !!(node.eco && node.eco.enabled && node.eco.resources && node.eco.resources[k] && node.c && node.c.gdp != null && node.t != null),

  // ---- quantities are kept in hundredths of a unit (max 2 decimals). Money is always derived from the units, never the other way round. ----
  q2: x => Math.round(x * 100 + 1e-9) / 100,
  floor2: x => Math.floor(x * 100 + 1e-7) / 100,        // never more than the real amount
  // Money for `u` units, with the price impact of the trade itself (fixed point: impact depends on the value traded)
  valueOf(node, M, k, kind, u) {
    const P = this.unitPrice(node.eco, M, k), sg = kind === 'buy' ? 1 : -1;
    let V = u * P;
    for (let i = 0; i < 40; i++) { const n = u * P * (1 + sg * this.impact(M, k, V)); if (Math.abs(n - V) < 1e-13 * Math.max(1, n)) { V = n; break; } V = n; }
    return V;
  },
  // Largest purchase in units: limited by the treasury and by the free warehouse space
  maxBuyUnits(node, M, k) {
    if (!this.ready(node, k)) return 0;
    const s = node.eco.resources[k], room = this.floor2(Math.max(0, s.reserveCap - s.reserve)), P = this.unitPrice(node.eco, M, k);
    if (room <= 0 || node.t <= 0 || P <= 0) return 0;
    if (this.valueOf(node, M, k, 'buy', room) <= node.t) return room;
    let lo = 0, hi = room;
    for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; if (this.valueOf(node, M, k, 'buy', mid) <= node.t) lo = mid; else hi = mid; }
    let u = this.floor2(lo); while (u > 0 && this.valueOf(node, M, k, 'buy', u) > node.t) u = this.q2(u - 0.01);
    return Math.max(0, u);
  },
  maxSellUnits(node, M, k) { return this.ready(node, k) ? this.floor2(Math.max(0, node.eco.resources[k].reserve)) : 0; },
  maxBuy(node, M, k) { const u = this.maxBuyUnits(node, M, k); return u > 0 ? this.valueOf(node, M, k, 'buy', u) : 0; },     // value form (used by NPCs)
  maxSell(node, M, k) { const u = this.maxSellUnits(node, M, k); return u > 0 ? this.valueOf(node, M, k, 'sell', u) : 0; },

  quoteBuyUnits(node, M, k, u) {
    const fail = msg => ({ ok: false, msg });
    if (!this.ready(node, k)) return fail('بازار کالا برای این کشور فعال نیست.');
    u = this.q2(u);
    if (!(u > 0) || !isFinite(u)) return fail('مقدار معتبر نیست.');
    const s = node.eco.resources[k];
    if (u > this.floor2(Math.max(0, s.reserveCap - s.reserve))) return fail('ظرفیت انبار برای این مقدار کافی نیست.');
    const V = this.valueOf(node, M, k, 'buy', u), impact = this.impact(M, k, V);
    if (V > node.t * (1 + 1e-12) + 1e-9) return fail('خزانه کافی نیست.');
    return { ok: true, V, units: u, impact, treasuryDelta: -V, gdpDelta: 0, priceFrom: this.idx(M, k), priceTo: this.idx(M, k) * (1 + impact) };
  },
  quoteSellUnits(node, M, k, u) {
    const fail = msg => ({ ok: false, msg });
    if (!this.ready(node, k)) return fail('بازار کالا برای این کشور فعال نیست.');
    u = this.q2(u);
    if (!(u > 0) || !isFinite(u)) return fail('مقدار معتبر نیست.');
    const s = node.eco.resources[k];
    if (u > this.floor2(Math.max(0, s.reserve))) return fail('موجودی انبار برای فروش این مقدار کافی نیست.');
    const V = this.valueOf(node, M, k, 'sell', u), impact = this.impact(M, k, V);
    const fromBought = Math.min(s.bought || 0, u), own = u - fromBought;
    const vOwn = V * own / u, vBought = V - vOwn;        // only the country's own production counts as domestic output (no GDP from re-selling imports)
    const gdpDelta = vOwn * MARKET.commodity.sellGdp, treasuryDelta = vOwn * MARKET.commodity.sellTreasury + vBought;
    return { ok: true, V, units: u, impact, fromBought, treasuryDelta, gdpDelta, priceFrom: this.idx(M, k), priceTo: this.idx(M, k) * (1 - impact) };
  },
  // Money-based entry points (NPCs): the money is converted to whole hundredths of a unit first, so the stock never gets fractions
  quoteBuy(node, M, k, V) {
    if (!this.ready(node, k)) return { ok: false, msg: 'بازار کالا برای این کشور فعال نیست.' };
    if (!(V > 0) || !isFinite(V)) return { ok: false, msg: 'مبلغ معتبر نیست.' };
    const P = this.unitPrice(node.eco, M, k); let u = this.floor2(V / (P * (1 + this.impact(M, k, V))));
    while (u > 0 && this.valueOf(node, M, k, 'buy', u) > V) u = this.q2(u - 0.01);
    return u > 0 ? this.quoteBuyUnits(node, M, k, u) : { ok: false, msg: 'مبلغ معتبر نیست.' };
  },
  quoteSell(node, M, k, V) {
    if (!this.ready(node, k)) return { ok: false, msg: 'بازار کالا برای این کشور فعال نیست.' };
    if (!(V > 0) || !isFinite(V)) return { ok: false, msg: 'مبلغ معتبر نیست.' };
    const P = this.unitPrice(node.eco, M, k); let u = this.floor2(V / (P * (1 - this.impact(M, k, V))));
    if (u > this.maxSellUnits(node, M, k)) return { ok: false, msg: 'موجودی انبار برای فروش این مقدار کافی نیست.' };
    return u > 0 ? this.quoteSellUnits(node, M, k, u) : { ok: false, msg: 'موجودی انبار برای فروش این مقدار کافی نیست.' };
  },

  buy(node, M, k, V, o = {}) { const q = this.quoteBuy(node, M, k, V); return q.ok ? this.apply(node, M, k, 'buy', q, o) : q; },
  sell(node, M, k, V, o = {}) { const q = this.quoteSell(node, M, k, V); return q.ok ? this.apply(node, M, k, 'sell', q, o) : q; },
  buyUnits(node, M, k, u, o = {}) { const q = this.quoteBuyUnits(node, M, k, u); return q.ok ? this.apply(node, M, k, 'buy', q, o) : q; },
  sellUnits(node, M, k, u, o = {}) { const q = this.quoteSellUnits(node, M, k, u); return q.ok ? this.apply(node, M, k, 'sell', q, o) : q; },
  // Executes a trade ONCE: stock, treasury, one-off GDP effect, ledger, world price, trade log. Returns the quote plus a news text (or null).
  apply(node, M, k, kind, q, o) {
    const e = node.eco, s = e.resources[k], C = M.commodity, V = q.V;
    if (kind === 'buy') {
      s.reserve = this.q2(s.reserve + q.units); s.bought = this.q2((s.bought || 0) + q.units); node.t -= V; e.fin.cBuy += V;
      C.idx[k] = clampM(C.idx[k] * (1 + q.impact), MARKET.commodity.min, MARKET.commodity.max);
    } else {
      s.reserve = Math.max(0, this.q2(s.reserve - q.units)); s.bought = Math.max(0, this.q2((s.bought || 0) - q.fromBought));
      node.t += q.treasuryDelta; e.fin.cSell += V;
      if (q.gdpDelta) { setGdp(node.c, node.c.gdp + q.gdpDelta); e.fin.gdpTrade += q.gdpDelta; }   // one time, here and nowhere else
      C.idx[k] = clampM(C.idx[k] * (1 - q.impact), MARKET.commodity.min, MARKET.commodity.max);
    }
    C.vol[k] = (C.vol[k] || 0) + V;
    C.trades.unshift({ date: o.date || M.date || null, id: node.c.id, k, kind, V, units: q.units, impact: q.impact, me: !!o.me });
    C.trades.length = Math.min(C.trades.length, MARKET.commodity.log);
    q.news = this.tradeNews(node, M, k, kind, V);
    return q;
  },
  // A short story only for meaningful trades (share of the world market, or big for the country itself)
  tradeNews(node, M, k, kind, V) {
    const share = V / this.size(M, k), d = this.def(k), n = node.c.nameFa, mc = MARKET.commodity;
    if (share < mc.newsShare && V < mc.newsOwn * node.c.gdp) return null;
    const big = share >= mc.newsBig || V >= 3 * mc.newsOwn * node.c.gdp;
    if (kind === 'buy') return big ? `${n} خرید بزرگی از ${d.fa} در بازار جهانی انجام داد.` : `${n} مقدار قابل توجهی ${d.fa} در بازار جهانی خرید.`;
    return big ? `${n} بخش قابل توجهی از ذخایر ${d.fa} خود را در بازار جهانی فروخت.` : `${n} بخشی از ذخایر ${d.fa} خود را در بازار جهانی فروخت.`;
  },

  init(nodes) {
    const C = { idx: {}, anchor: {}, ch: {}, start: {}, pp: {}, size: {}, sd0: {}, vol: {}, shocks: [], trades: [], hist: {} };
    COMMODITIES.forEach(d => { C.idx[d.key] = 1; C.anchor[d.key] = 1; C.ch[d.key] = 0; C.start[d.key] = 1; C.pp[d.key] = 1; C.vol[d.key] = 0; C.hist[d.key] = [1]; });
    this.measure(C, nodes);
    return C;
  },
  // World production/demand balance and market size from the live country states
  measure(C, nodes) {
    COMMODITIES.forEach(d => {
      let P = 0, D = 0;
      nodes.forEach(n => { const s = n.eco && n.eco.enabled && n.eco.resources && n.eco.resources[d.key]; if (s) { P += s.production * s.unitValue; D += s.consumption * s.unitValue; } });
      if (D > 0) { C.size[d.key] = D; const r = P / D; if (!C.sd0[d.key]) C.sd0[d.key] = r; C.ratio = C.ratio || {}; C.ratio[d.key] = r; }
    });
  },
  // Hook for big events (war, Hormuz closure, sanctions, shortages, output changes): shock = { res, pct, steps, reason }
  // The price moves by pct over `steps` steps and the anchor moves with it, then both drift back.
  addShock(M, sh) { M.commodity.shocks.push({ res: sh.res, pct: sh.pct, steps: Math.max(1, sh.steps || 1), left: Math.max(1, sh.steps || 1), reason: sh.reason || '' }); },

  // One 2-month step: NPC trades, then the world price of every commodity
  step(M, nodes, events) {
    const C = M.commodity, cfg = MARKET.commodity;
    this.npcTrades(M, nodes, events);
    this.measure(C, nodes);
    COMMODITIES.forEach(d => {
      const k = d.key, r = (C.ratio && C.ratio[k]) || 1;
      const sd = clampM(-cfg.sdWeight * (r / (C.sd0[k] || r) - 1), -cfg.sdCap, cfg.sdCap);
      const rand = (Rng.next(M) + Rng.next(M) - 1) * cfg.stepVol;
      const rev = -cfg.revert * Math.log(C.idx[k] / C.anchor[k]);
      const move = clampM(rand + sd + rev, -cfg.stepVol, cfg.stepVol);
      let f = 1, active = false;
      C.shocks.forEach(sh => { if (sh.res === k && sh.left > 0) { const per = Math.pow(1 + sh.pct / 100, 1 / sh.steps); f *= per; C.anchor[k] *= per; sh.left--; active = true; } });
      if (!active) C.anchor[k] = Math.exp(Math.log(C.anchor[k]) * (1 - cfg.anchorBack));
      C.idx[k] = clampM(C.idx[k] * (1 + move) * f, cfg.min, cfg.max);
      C.hist[k] = [...(C.hist[k] || []), +C.idx[k].toFixed(4)].slice(-cfg.hist);
    });
    C.shocks = C.shocks.filter(s => s.left > 0);
    this.publish(M, nodes);
  },
  // The world price becomes the price every country sells at (eco.market is the existing hook of Economy.exportPrice)
  publish(M, nodes) { nodes.forEach(n => { if (n.eco && n.eco.enabled) COMMODITIES.forEach(d => { n.eco.market[d.key] = M.commodity.idx[d.key]; }); }); },

  // NPC countries sell a surplus that fills their warehouse and buy to fix a shortage when their budget allows it
  npcTrades(M, nodes, events) {
    const cfg = MARKET.commodity;
    let newsLeft = 2;
    const net = {};   // price pressure NPCs have already put on each commodity this step: once it reaches ±1.5 % the market is "full" and they wait
    nodes.forEach(n => {
      if (n.isPlayer || !n.eco || !n.eco.enabled || !n.eco.lastBudget || n.c.gdp == null) return;
      const e = n.eco, b = e.lastBudget, floor = Economy.floor(e);
      COMMODITIES.forEach(d => {
        const s = e.resources[d.key]; if (!s) return;
        const P = this.unitPrice(e, M, d.key);
        let r = null;
        if (s.reserve > 0.8 * s.reserveCap) {
          const V = Math.min((s.reserve - 0.6 * s.reserveCap) * P * 0.9, 0.0015 * this.size(M, d.key), this.maxSell(n, M, d.key));   // NPC sales stay small next to the world market
          if (V >= cfg.npcMin * n.c.gdp && (net[d.key] || 0) > -0.015) r = this.sell(n, M, d.key, V);
        } else if (s.shortage > 0.02 && s.reserve < 0.5 * s.d0 && b.balance >= 0 && n.t > floor * 1.5) {
          const wanted = s.d0 * 0.5 * P, V = Math.min(wanted, 0.03 * n.t, this.maxBuy(n, M, d.key));
          if (V >= cfg.npcMin * n.c.gdp && (net[d.key] || 0) < 0.015) r = this.buy(n, M, d.key, V);
        }
        if (r && r.ok) net[d.key] = (net[d.key] || 0) + (r.impact || 0) * (r.treasuryDelta > 0 ? -1 : 1);
        if (r && r.ok && r.news && newsLeft > 0 && events) { events.push(r.news); newsLeft--; }
      });
    });
  }
};

/* =========================================================
 * Stock exchange
 * ======================================================= */
const Stocks = {
  type: co => STOCK_TYPES[co.type] || STOCK_TYPES.industrial,
  co: (M, sym) => M.stock.cos[sym],
  mcap: co => co.price * co.sh,
  change: co => co.pp > 0 ? (co.price / co.pp - 1) * 100 : 0,   // same base for price and market cap (shares are constant)
  indexChange: S => S.ipp > 0 ? (S.index / S.ipp - 1) * 100 : 0,
  avail: co => Math.max(0, 1 - co.own),
  divYield: co => co.price > 0 ? co.dps / co.price : 0,
  sellable: (h, clock) => h ? Math.max(0, h.sh - (h.lc === clock ? h.lk : 0)) : 0,   // shares bought in the current period are locked
  ready: node => !!(node.eco && node.eco.enabled && node.eco.stocks && node.c && node.c.gdp != null && node.t != null),

  initCompany(d, i) {
    const [sym, nameEn, nameFa, country, industry, price, mcap, yieldPct, type] = d, T = STOCK_TYPES[type];
    return { sym, nameEn, nameFa, country, industry, type, price, price0: price, F: price, sh: mcap / price, own: 0, dps: price * yieldPct / 100, dps0: price * yieldPct / 100, Fp: price,
      payMonth: Math.floor(hash01('div' + sym) * 12), g: T.g, sigma: T.sigma, beta: T.beta, mom: 0, mc0: mcap, vol: 0, ch: 0, start: price, pp: price, hist: [price], rank: 0, rank0: 0, ...this.fundamentals(sym, type, T) };
  },
  // Start state of a company's fundamentals: quality, leverage, regime (deterministic from the symbol, never random)
  fundamentals(sym, type, T) {
    const q = clampM(0.5 + (T.g - 6) / 16 + (hash01('q' + sym) - 0.5) * 0.5, 0.05, 0.95), lev = clampM((STOCK_LEV[type] ?? 0.4) + (hash01('l' + sym) - 0.5) * 0.2, 0.05, 0.9);
    const rg = q > 0.78 ? 'boom' : q < 0.3 ? 'weak' : 'steady', d = REGIMES[rg].dur;
    return { q, lev, rg, rgLeft: d * (0.5 + hash01('r' + sym)), dead: false };
  },
  init() {
    const cos = {};
    STOCK_DATA.forEach((d, i) => { cos[d[0]] = this.initCompany(d, i); });
    const S = { cos, sent: 0, seq: 0, index: 100, ipp: 100, mc0: 0, hist: [100], trades: [] };
    this.rank(S); Object.values(cos).forEach(c => { c.rank0 = c.rank; });
    S.mc0 = Object.values(cos).reduce((a, c) => a + this.mcap(c), 0);
    return S;
  },
  reindex(M) { const S = M.stock; S.index = 100 * Object.values(S.cos).reduce((a, c) => a + this.mcap(c), 0) / S.mc0; },
  rank(S) { Object.values(S.cos).sort((a, b) => this.mcap(b) - this.mcap(a)).forEach((c, i) => { c.rank = i + 1; }); },
  sorted: M => Object.values(M.stock.cos).sort((a, b) => a.rank - b.rank),

  // Holdings of one country: cost basis, current value, unrealised gain (capital gain), dividends
  value(eco, M) {
    const items = []; let cost = 0, value = 0;
    for (const sym in eco.stocks) {
      const h = eco.stocks[sym], co = M.stock.cos[sym];
      if (!co || !(h.sh > 0)) continue;
      const v = h.sh * co.price;
      items.push({ sym, co, h, cost: h.cost, value: v, gain: v - h.cost, pct: h.cost > 0 ? (v / h.cost - 1) * 100 : 0, stake: h.sh / co.sh });
      cost += h.cost; value += v;
    }
    items.sort((a, b) => b.value - a.value);
    return { items, cost, value, gain: value - cost, pct: cost > 0 ? (value / cost - 1) * 100 : 0, div: eco.fin.div, realized: eco.fin.realized, count: items.length,
      annualDividend: items.reduce((a, i) => a + i.h.sh * i.co.dps, 0) };
  },
  revalue(eco, M) { for (const sym in eco.stocks) { const h = eco.stocks[sym], co = M.stock.cos[sym]; if (co) h.v = h.sh * co.price; } },

  // Price impact of a trade of value V: grows with V relative to the company's market cap, with its volatility and the market mood.
  // The small "noise" factor is a fixed function of the trade counter, so the preview shows exactly what the trade will do.
  impact(M, co, V, side) {
    const c = MARKET.stock, x = Math.max(V, 0) / this.mcap(co);
    const liq = 0.8 + 0.5 * co.sigma / 0.3, mood = 1 + side * clampM(M.stock.sent, -0.15, 0.15), noise = 0.88 + 0.24 * hash01(co.sym + '|' + M.stock.seq);
    return Math.min(c.impactCap, c.impactA * Math.pow(x, c.impactExp) * liq * mood * noise);
  },

  // ONE pricing rule for every trade (player and NPCs):
  //   • the deal is struck at the price shown BEFORE the trade (shares = money / price, money = shares × price) – no hidden slippage;
  //   • only afterwards does the trade move the price (demand/supply impact), which is shown in the preview and applies to later valuation.
  // A country may not trade the same company in both directions within one period (stops sell-then-rebuy and pump-then-dump loops).
  position(h, co) {
    const sh = h ? h.sh : 0, value = sh * co.price, cost = h ? h.cost : 0;
    return { sh, value, cost, avg: sh > 0 ? cost / sh : 0, gain: value - cost, pct: cost > 0 ? (value / cost - 1) * 100 : 0, stake: sh / co.sh };
  },
  dirBlock(eco, sym, side, clock) {
    const d = eco.stkDir && eco.stkDir[sym];
    if (!d || d.c !== clock || d.s === side) return null;
    return side === 'buy' ? 'در همین دوره از این شرکت سهام فروخته‌اید؛ خرید مجدد تا دوره بعد ممکن نیست.' : 'در همین دوره از این شرکت سهام خریده‌اید؛ فروش تا دوره بعد ممکن نیست.';
  },
  markDir(eco, sym, side, clock) { (eco.stkDir || (eco.stkDir = {}))[sym] = { c: clock, s: side }; },

  maxBuy(node, M, sym, clock) {
    if (!this.ready(node)) return 0;
    const co = M.stock.cos[sym], h = node.eco.stocks[sym], have = h ? h.sh : 0;
    if (clock != null && this.dirBlock(node.eco, sym, 'buy', clock)) return 0;
    const shMax = Math.max(0, Math.min(MARKET.stock.maxOwn * co.sh - have, this.avail(co) * co.sh));
    if (shMax <= 0 || node.t <= 0) return 0;
    return Math.min(node.t, shMax * co.price);            // money limit (treasury) or share limit (remaining supply, 100 % cap)
  },
  quoteBuy(node, M, sym, V, clock) {
    const fail = msg => ({ ok: false, msg });
    const co = M.stock.cos[sym];
    if (!co) return fail('شرکت پیدا نشد.');
    if (!this.ready(node)) return fail('بورس برای این کشور فعال نیست.');
    if (!(V > 0) || !isFinite(V)) return fail('مبلغ معتبر نیست.');
    if (V > node.t * (1 + 1e-12) + 1e-9) return fail('خزانه کافی نیست.');
    const blk = clock != null && this.dirBlock(node.eco, sym, 'buy', clock); if (blk) return fail(blk);
    const h = node.eco.stocks[sym], have = h ? h.sh : 0;
    const price0 = co.price, shares = V / price0;                     // shares fixed at the pre-trade price
    const room = Math.min(this.avail(co) * co.sh, MARKET.stock.maxOwn * co.sh - have);
    if (shares > room * (1 + 1e-9) + 1e-12) return fail(room <= 1e-12 ? 'سهام کافی برای عرضه در بازار نیست.' : `حداکثر ${bn(room * price0, 2)} میلیارد دلار از این سهم قابل خرید است.`);
    const impact = this.impact(M, co, V, 1), price1 = price0 * (1 + impact);       // price AFTER the trade
    return { ok: true, V, shares, impact, price0, price1, avg: price0, stake: (have + shares) / co.sh };
  },
  // clock = what the buy lock is compared with: the player's period counter (M.epoch), NPCs use the step counter (M.tick)
  buy(node, M, sym, V, clock, o = {}) {
    const q = this.quoteBuy(node, M, sym, V, clock);
    if (!q.ok) return q;
    const e = node.eco, co = M.stock.cos[sym];
    const h = e.stocks[sym] || (e.stocks[sym] = { sh: 0, cost: 0, div: 0, lk: 0, lc: -1, v: 0, t0: o.date || null });
    h.sh += q.shares; h.cost += V; h.lk = h.lc === clock ? h.lk + q.shares : q.shares; h.lc = clock;      // cost basis = the money actually paid
    node.t -= V; e.fin.stockBuy += V; this.markDir(e, sym, 'buy', clock);
    co.price = q.price1; co.F *= 1 + MARKET.stock.permanent * q.impact; co.tmp = (co.tmp || 0) + Math.log(1 + q.impact) * (1 - MARKET.stock.permanent); co.own = Math.min(1, co.own + q.shares / co.sh); co.vol += V;
    M.stock.seq++; this.revalue(e, M); this.rank(M.stock); this.reindex(M);
    M.stock.trades.unshift({ date: o.date || M.date || null, id: node.c.id, sym, kind: 'buy', V, sh: q.shares, px: q.price0, impact: q.impact, me: !!o.me }); M.stock.trades.length = Math.min(M.stock.trades.length, MARKET.stock.log);
    q.news = this.tradeNews(node, co, 'buy', q.impact);
    return q;
  },
  quoteSell(node, M, sym, shares, clock) {
    const fail = msg => ({ ok: false, msg });
    const co = M.stock.cos[sym];
    if (!co) return fail('شرکت پیدا نشد.');
    if (!this.ready(node)) return fail('بورس برای این کشور فعال نیست.');
    const h = node.eco.stocks[sym];
    if (!h || !(h.sh > 0)) return fail('سهمی از این شرکت در اختیار نیست.');
    const free = this.sellable(h, clock);
    if (free <= 1e-15) return fail('🔒 سهام این دوره خریداری شده و تا دوره بعد قابل فروش نیست.');
    const blk = this.dirBlock(node.eco, sym, 'sell', clock); if (blk) return fail(blk);
    if (!(shares > 0) || !isFinite(shares)) return fail('مقدار معتبر نیست.');
    if (shares > free * (1 + 1e-9)) return fail('مقدار بیشتر از سهام قابل فروش است.');
    shares = Math.min(shares, free);
    const price0 = co.price, proceeds = shares * price0, costPart = h.cost * shares / h.sh;      // paid out at the pre-trade price: = current value of the sold part
    const impact = this.impact(M, co, proceeds, -1), price1 = price0 * (1 - impact);            // price AFTER the trade
    return { ok: true, shares, impact, price0, price1, proceeds, costPart, gain: proceeds - costPart, all: shares >= h.sh * (1 - 1e-12) };
  },
  sell(node, M, sym, shares, clock, o = {}) {
    const q = this.quoteSell(node, M, sym, shares, clock);
    if (!q.ok) return q;
    const e = node.eco, co = M.stock.cos[sym], h = e.stocks[sym];
    node.t += q.proceeds; e.fin.stockSell += q.proceeds; e.fin.realized += q.gain; this.markDir(e, sym, 'sell', clock);
    h.sh -= q.shares; h.cost -= q.costPart;                                  // only the sold part's cost leaves the portfolio
    if (q.all || h.sh < 1e-12) delete e.stocks[sym];
    co.price = q.price1; co.F *= 1 - MARKET.stock.permanent * q.impact; co.tmp = (co.tmp || 0) + Math.log(1 - q.impact) * (1 - MARKET.stock.permanent); co.own = Math.max(0, co.own - q.shares / co.sh); co.vol += q.proceeds;
    M.stock.seq++; this.revalue(e, M); this.rank(M.stock); this.reindex(M);
    M.stock.trades.unshift({ date: o.date || M.date || null, id: node.c.id, sym, kind: 'sell', V: q.proceeds, sh: q.shares, px: q.price0, impact: q.impact, me: !!o.me }); M.stock.trades.length = Math.min(M.stock.trades.length, MARKET.stock.log);
    q.news = this.tradeNews(node, co, 'sell', q.impact);
    return q;
  },
  tradeNews(node, co, kind, impact) {
    if (impact < MARKET.stock.newsImpact) return null;
    const n = node.c.nameFa;
    return kind === 'buy' ? `${n} سهام قابل توجهی از ${co.nameFa} خرید؛ قیمت سهم بالا رفت.` : `${n} بخش مهمی از سهام ${co.nameFa} را فروخت؛ قیمت سهم افت کرد.`;
  },

  // Ownership of every company, summed from the portfolios (the single source of truth; trades only update it incrementally in between)
  recount(M, nodes) {
    const sum = {};
    nodes.forEach(n => { const st = n.eco && n.eco.stocks; if (st) for (const sym in st) sum[sym] = (sum[sym] || 0) + st[sym].sh; });
    Object.values(M.stock.cos).forEach(co => { co.own = Math.min(1, (sum[co.sym] || 0) / co.sh); });
  },

  // One 2-month step: NPC decisions → prices → dividends → asset values → ranks
  // average inflation of the world (GDP weighted, each country capped so a hyperinflation does not dominate)
  worldInflation(nodes) { let a = 0, w = 0; nodes.forEach(n => { if (n.c && n.c.gdp != null && n.c.inflation != null) { a += clampM(n.c.inflation, -2, 30) * n.c.gdp; w += n.c.gdp; } }); return w > 0 ? a / w : 3; },
  // Regime of one company: lasts a while, then changes according to its quality, leverage and the economic situation; bankruptcy is rare but possible
  regime(M, co, dt, m, crisis, events) {
    const cfg = MARKET.stock;
    if (co.dead) return;
    const bk = cfg.bankrupt, hz = (bk.base + (co.rg === 'distress' ? bk.distress : co.rg === 'slump' ? bk.slump : 0)) * (0.5 + co.lev) * (1 + (crisis ? cfg.crisis.hazard * crisis : 0));
    if (Rng.next(M) < 1 - Math.exp(-hz * dt)) {
      co.dead = true; co.rg = 'distress'; co.dps = 0; co.dps0 = 0; co.price = Math.max(0.01, co.price * bk.loss); co.F = Math.max(0.01, co.F * bk.loss);
      if (events) events.push(`شرکت ${co.nameEn} دچار ورشکستگی شد و ارزش سهام آن سقوط کرد.`);
      return;
    }
    co.rgLeft -= dt;
    if (co.rgLeft > 0) return;
    const q = co.q, T = STOCK_TYPES[co.type] || STOCK_TYPES.industrial;
    const w = { boom: 0.10 + 0.30 * q + 0.12 * m, steady: 0.38, weak: 0.22 - 0.10 * q - 0.05 * m, slump: 0.14 - 0.10 * q - 0.08 * m + 0.05 * co.lev,
      distress: 0.02 + 0.03 * co.lev * (1 - q) + (crisis ? 0.04 : 0), nova: 0.012 * q * (T.sigma / 0.3) };
    if (co.rg === 'boom') w.boom *= 0.5;
    if (co.rg === 'nova') { w.nova = 0; w.boom *= 0.5; }
    if (co.rg === 'distress') { w.distress *= 0.3; w.slump += 0.1; }
    let tot = 0; Object.keys(w).forEach(k => { w[k] = Math.max(w[k], 0.004); tot += w[k]; });
    let r = Rng.next(M) * tot, pick = 'steady'; for (const k of Object.keys(w)) { r -= w[k]; if (r <= 0) { pick = k; break; } }
    co.rg = pick; co.rgLeft = REGIMES[pick].dur * (0.6 + 0.8 * Rng.next(M));
  },
  // Hook for war / sanctions / industry events: Stocks.addShock(M, { sector: type|null, country: id|null, pct: yearly growth change, steps })
  addShock(M, sh) { (M.stock.shocks = M.stock.shocks || []).push({ type: sh.sector || null, country: sh.country || null, pct: sh.pct, left: Math.max(1, sh.steps || 1) }); },
  shockOf(M, co) { let g = 0; (M.stock.shocks || []).forEach(sh => { if (sh.left > 0 && (!sh.type || sh.type === co.type) && (!sh.country || sh.country === co.country)) g += sh.pct / 100; }); return g; },
  step(M, nodes, ctx, events) {
    // the temporary part of earlier trades' price impact fades first (before this step's trades and price move)
    Object.values(M.stock.cos).forEach(co => { if (co.tmp) { const d = co.tmp * MARKET.stock.tmpDecay; co.price *= Math.exp(-d); co.tmp -= d; } });
    const S = M.stock, cfg = MARKET.stock, dt = ctx.months / 12;
    this.npcTrades(M, nodes, events);
    // --- prices (the real data was only the starting point; from here on the game simulation moves everything) ---
    let gw = 0, gs = 0; const home = {};
    nodes.forEach(n => { if (n.c && n.c.gdp != null && n.c.economicGrowth != null) { gw += n.c.gdp * n.c.economicGrowth; gs += n.c.gdp; home[n.c.id] = n.c.economicGrowth; } });
    const worldG = gs > 0 ? gw / gs : 2.5;
    const gdpW = gs, infl = this.worldInflation(nodes), rate = clampM(1 + 0.9 * infl, 0.5, 12), cr = S.crisis || (S.crisis = { left: 0, sev: 0 });
    // world financial crisis: random, more likely when the world economy is weak; lasts a few steps
    if (cr.left > 0) { cr.left--; if (cr.left === 0 && events) events.push('بحران مالی جهانی فروکش کرد و بازارهای سهام به‌تدریج آرام شدند.'); }
    else if (Rng.next(M) < 1 - Math.exp(-dt * (cfg.crisis.base + cfg.crisis.perWeak * Math.max(0, 2.5 - worldG)))) {
      cr.left = cfg.crisis.steps[0] + Math.floor(Rng.next(M) * (cfg.crisis.steps[1] - cfg.crisis.steps[0] + 1)); cr.sev = 0.5 + 0.5 * Rng.next(M);
      if (events) events.push('بحران مالی جهانی بازارهای سهام را با افت شدید روبه‌رو کرد.');
    }
    const crisis = cr.left > 0 ? cr.sev : 0;
    S.sent = cfg.sentKeep * S.sent + cfg.mktVol * Math.sqrt(dt) * Rng.gauss(M) + (crisis ? cfg.crisis.sent * crisis : 0);
    let mcTotal = 0; Object.values(S.cos).forEach(c => { mcTotal += this.mcap(c); });
    const mcRatio = gdpW > 0 ? mcTotal / gdpW : 0, mktDrag = cfg.marketCap.drag * Math.max(0, Math.log(Math.max(mcRatio, 1e-9) / cfg.marketCap.share));
    Object.values(S.cos).forEach(co => {
      const z = Rng.gauss(M), hm = co.country && nodes.find(n => n.c && n.c.id === co.country), hInfl = hm ? clampM(hm.c.inflation ?? infl, -2, 60) : infl;
      const local = co.country && home[co.country] != null ? (home[co.country] - worldG) : 0;
      const macroScore = clampM((worldG - 2.8) / 3 + local / 6 - (hInfl - 4) / 25 - (rate - 3.5) / 12 - crisis * 0.7, -1, 1);
      this.regime(M, co, dt, macroScore, crisis, events);
      const R = REGIMES[co.rg], mcapNow = this.mcap(co);
      const sizeDrag = gdpW > 0 ? cfg.sizeDrag * Math.max(0, Math.log(mcapNow / (cfg.sizeShare * gdpW))) : 0;
      const macro = (worldG - 2.8) * 0.4 * co.beta / 100 + local * 0.2 / 100, rateT = -0.004 * (rate - 3.5) * (0.4 + co.lev), inflT = -0.003 * Math.max(0, hInfl - 5);
      const g = co.dead ? -0.25 : R.g / 100 + macro + rateT + inflT - sizeDrag - mktDrag + (crisis ? cfg.crisis.mu * crisis * co.beta : 0) + this.shockOf(M, co);
      // news item: a one-off change of the company's value
      if (!co.dead && Rng.next(M) < cfg.newsJump.p * dt * 6) { const j = cfg.newsJump.sd * Rng.gauss(M); co.F *= Math.exp(j); if (events && Math.abs(j) >= cfg.newsJump.report && co.rank <= 25) events.push(j > 0 ? `خبرهای مثبت اقتصادی ارزش ${co.nameEn} را بالا برد.` : `خبرهای منفی اقتصادی ارزش ${co.nameEn} را پایین آورد.`); }
      const mu = g + (co.dead ? 0 : this.divYield(co));          // yearly drift of the fair value; the dividend is paid out (and leaves the price) once a year
      co.F *= Math.exp(mu * dt);
      co.mom = 0.6 * co.mom + 0.4 * co.sigma * Math.sqrt(dt) * z;
      const idio = co.sigma * Math.sqrt(dt) * 0.75 * Rng.gauss(M) + 0.25 * co.mom;
      const rev = -cfg.revert * Math.log(co.price / co.F);
      const drag = 0.5 * (Math.pow(0.75 * co.sigma, 2) + Math.pow(co.beta * cfg.mktVol, 2)) * dt;   // keeps the AVERAGE price growth at the stated g (no volatility bonus)
      const r = clampM(mu * dt - drag + co.beta * S.sent + idio + rev, cfg.stepCap[0], cfg.stepCap[1]);
      co.price = Math.max(0.01, co.price * Math.exp(r));
    });
    // --- dividends: once a year per company, in its payment month ---
    const m0 = ctx.date.getUTCMonth(), months = []; for (let i = 0; i < ctx.months; i++) months.push((m0 + i) % 12);
    const paid = [];
    Object.values(S.cos).forEach(co => {
      if (!months.includes(co.payMonth) || co.dps <= 0) return;
      nodes.forEach(n => {
        const e = n.eco, h = e && e.stocks && e.stocks[co.sym];
        if (!h || !(h.sh > 0)) return;
        const amount = h.sh * co.dps;
        n.t += amount; h.div = (h.div || 0) + amount; e.fin.div += amount; e.fin.divBy[co.sym] = (e.fin.divBy[co.sym] || 0) + amount;
        const b = e.lastBudget;
        if (b) { b.dividend = (b.dividend || 0) + amount; b.revenue += amount; b.balance += amount; b.treasuryAfter = n.t; if (e.history && e.history.length) e.history[e.history.length - 1].revenue += amount; }
        paid.push({ node: n, co, amount });
      });
      // ex-dividend: the price leaves the paid amount; the next dividend follows how the company has developed since the last one
      co.price = Math.max(0.01, co.price - Math.min(co.dps, co.price * 0.5)); co.F = Math.max(0.01, co.F - Math.min(co.dps, co.F * 0.5));
      co.dps *= Math.pow(clampM(co.F / co.Fp, 0.85, 1.15), 0.7); co.Fp = co.F;
    });
    if (events) paid.forEach(p => { if (p.node.isPlayer) events.push(`دولت از سهام شرکت ${p.co.nameEn} مبلغ ${moneyWords(p.amount)} سود سهام دریافت کرد.`); });
    ctx.dividends = paid.filter(p => p.node.isPlayer).reduce((a, p) => a + p.amount, 0);
    // --- asset values, ownership, ranks, index ---
    Object.values(S.cos).forEach(co => { co.hist = [...co.hist, +co.price.toFixed(co.price < 10 ? 4 : 2)].slice(-cfg.hist); });
    this.recount(M, nodes);
    nodes.forEach(n => { if (n.eco && n.eco.stocks) this.revalue(n.eco, M); });
    this.rank(S);
    this.reindex(M);
    (S.shocks || []).forEach(sh => { sh.left--; }); S.shocks = (S.shocks || []).filter(sh => sh.left > 0);
    S.hist = [...S.hist, +S.index.toFixed(2)].slice(-cfg.hist);
  },

  /* ----- NPC investors: only countries with a healthy budget buy; countries in distress, overvalued or oversized positions sell ----- */
  npcTrades(M, nodes, events) {
    const cfg = MARKET.stock.npc, clock = M.tick;
    let newsLeft = 2;
    nodes.forEach(n => {
      if (n.isPlayer || !this.ready(n) || !n.eco.lastBudget) return;
      const e = n.eco, c = n.c, b = e.lastBudget, floor = Economy.floor(e), dr = e.debt / c.gdp;
      let pv = this.value(e, M);
      // sell
      const distress = n.t < floor * 0.6 && b.balance < 0 && dr > 0.9;
      let sold = 0;
      for (const it of pv.items) {
        if (sold >= 2) break;
        const free = this.sellable(it.h, clock); if (free <= 0) continue;
        let frac = 0;
        if (distress) frac = cfg.distressSell;
        else if (it.co.price > it.co.F * cfg.takeProfit) frac = 0.2;
        else if (pv.value > cfg.maxPortGdp * c.gdp * 1.1 && it === pv.items[0]) frac = cfg.trimSell;
        if (frac <= 0) continue;
        const r = this.sell(n, M, it.sym, Math.min(free, it.h.sh * frac), clock);
        if (r.ok) { sold++; if (r.news && newsLeft > 0 && events) { events.push(r.news); newsLeft--; } }
      }
      // buy: stable economy, moderate debt, budget surplus; a part of this step's surplus goes into shares
      const stable = (c.economicGrowth ?? 0) >= 0.5 && (c.inflation ?? 0) < 25 && (c.unemployment ?? 5) < 25 && (e.satisfaction ?? 60) >= 35;
      if (!(stable && dr < cfg.maxDebt && b.balance > 0 && n.t > floor)) return;
      pv = this.value(e, M);
      const room = Math.max(0, cfg.maxPortGdp * c.gdp - pv.value);
      const budget = Math.min(room, cfg.surplusShare * b.balance, n.t - floor);
      if (budget < Math.max(cfg.minTrade * c.gdp, 1e-6)) return;
      let best = null, bestScore = -Infinity;
      Object.values(M.stock.cos).forEach(co => {
        const it = pv.items.find(x => x.sym === co.sym);
        if (it && pv.value > 0 && it.value / pv.value > cfg.concentration) return;
        const score = (REGIMES[co.rg || 'steady'].g / 100 + this.divYield(co)) * (co.dead ? 0 : 1) - (co.dead ? 1 : 0) - Math.max(0, Math.log(co.price / co.F)) * 0.6 - co.own * 0.3 + (co.country === c.id ? 0.02 : 0) + hash01(c.id + co.sym) * 0.015;
        if (score > bestScore && this.avail(co) > 0.02) { bestScore = score; best = co; }
      });
      if (!best) return;
      const V = Math.min(budget, this.maxBuy(n, M, best.sym, clock));
      if (V < Math.max(cfg.minTrade * c.gdp, 1e-6)) return;
      const r = this.buy(n, M, best.sym, V, clock);
      if (r.ok && r.news && newsLeft > 0 && events) { events.push(r.news); newsLeft--; }
    });
  }
};

/* =========================================================
 * Coordinator
 * ======================================================= */
const Market = {
  version: 1,
  modules: {},       // future crypto / war-equipment systems register { step(M, nodes, ctx) } here (M.crypto / M.arms already exist, disabled)

  emptyModule: () => ({ enabled: false, assets: [], price: {}, supply: {}, demand: {}, inventory: {}, trades: [] }),

  // Player as a node (same shape as an NPC node); write node.t back to gameState.treasury after use
  playerNode(gs) { return { isPlayer: true, id: gs.selectedCountry, c: gs.countries[gs.selectedCountry], eco: gs.eco, t: gs.treasury }; },
  nodes(gs) {
    const list = Object.values(gs.world || {}).map(n => { n.id = n.c.id; return n; });
    if (gs.selectedCountry) list.unshift(this.playerNode(gs));
    return list;
  },

  create(gs, seed) {
    const nodes = this.nodes(gs);
    const M = { v: this.version, rng: (seed ?? ((Math.random() * 4294967296) >>> 0)) | 0, epoch: 0, tick: 0, date: gs.gameDate ? gs.gameDate.toISOString() : null,
      commodity: Commodity.init(nodes), stock: Stocks.init(), crypto: typeof Crypto !== 'undefined' ? Crypto.init() : this.emptyModule(), arms: typeof Arms !== 'undefined' ? Arms.init() : this.emptyModule() };
    Commodity.publish(M, nodes);
    return M;
  },
  // Makes a loaded market consistent (defaults for missing parts, ownership recount, world price published to every country)
  restore(gs, saved) {
    if (!saved || !saved.commodity || !saved.stock || !saved.stock.cos) return this.create(gs);
    const M = saved, base = this.create(gs, M.rng);
    M.v = this.version; M.epoch = M.epoch || 0; M.tick = M.tick || 0; M.rng = (M.rng ?? base.rng) | 0;
    M.arms = M.arms || base.arms; if (typeof Arms !== 'undefined') Arms.restore(M);
    if (typeof Crypto !== 'undefined') Crypto.restore(M); else M.crypto = M.crypto || base.crypto;
    COMMODITIES.forEach(d => {   // a commodity added in a later version starts neutral
      ['idx', 'anchor', 'ch', 'start', 'vol'].forEach(f => { if (!isFinite(M.commodity[f][d.key])) M.commodity[f][d.key] = f === 'ch' || f === 'vol' ? 0 : 1; });
      M.commodity.hist[d.key] = M.commodity.hist[d.key] || [M.commodity.idx[d.key]];
      M.commodity.pp = M.commodity.pp || {}; if (!(M.commodity.pp[d.key] > 0)) M.commodity.pp[d.key] = M.commodity.idx[d.key];
    });
    M.commodity.shocks = M.commodity.shocks || []; M.commodity.trades = M.commodity.trades || [];
    M.commodity.size = M.commodity.size || {}; M.commodity.sd0 = M.commodity.sd0 || {};
    STOCK_DATA.forEach(d => { if (!M.stock.cos[d[0]]) M.stock.cos[d[0]] = base.stock.cos[d[0]]; });
    Object.values(M.stock.cos).forEach(c => { if (!(c.pp > 0)) c.pp = c.price; if (!c.rg) Object.assign(c, Stocks.fundamentals(c.sym, c.type, STOCK_TYPES[c.type] || STOCK_TYPES.industrial)); });
    M.stock.shocks = M.stock.shocks || []; M.stock.crisis = M.stock.crisis || { left: 0, sev: 0 };
    if (!(M.stock.ipp > 0)) M.stock.ipp = M.stock.index;
    M.stock.trades = M.stock.trades || []; M.stock.seq = M.stock.seq || 0; M.stock.sent = M.stock.sent || 0;
    M.stock.mc0 = M.stock.mc0 || base.stock.mc0; M.stock.hist = M.stock.hist || [100];
    const nodes = this.nodes(gs);
    Commodity.measure(M.commodity, nodes);
    Stocks.recount(M, nodes); Stocks.rank(M.stock); Commodity.publish(M, nodes);
    return M;
  },

  // Called once when a time advance starts: remembers the prices the "change of the recent period" is measured from
  begin(M) {
    COMMODITIES.forEach(d => { M.commodity.start[d.key] = M.commodity.pp[d.key] = M.commodity.idx[d.key]; M.commodity.vol[d.key] = 0; });
    Object.values(M.stock.cos).forEach(c => { c.start = c.pp = c.price; c.vol = 0; });
    M.stock.indexStart = M.stock.ipp = M.stock.index;
    if (typeof Crypto !== 'undefined') Crypto.begin(M);
  },
  // One 2-month step. ctx = { months, date (start of the step) }; returns { events, dividends (paid to the player) }.
  // The player's node must carry the treasury of this moment; its treasury is changed by dividends (read node.t afterwards).
  step(M, nodes, ctx) {
    const events = [];
    M.date = ctx.date.toISOString();
    Commodity.step(M, nodes, events);
    Stocks.step(M, nodes, ctx, events);
    if (typeof Crypto !== 'undefined') Crypto.step(M, nodes, ctx, events);
    ['arms'].forEach(k => { if (M[k].enabled && this.modules[k]) this.modules[k].step(M, nodes, ctx); });
    M.tick++;
    return { events, dividends: ctx.dividends || 0 };
  },
  // Called once when the advance ends: the recent change of each price, and a new period starts (buy locks of the player run out)
  end(M) {
    COMMODITIES.forEach(d => { M.commodity.ch[d.key] = (M.commodity.idx[d.key] / (M.commodity.start[d.key] || 1) - 1) * 100; });
    Object.values(M.stock.cos).forEach(c => { c.ch = (c.price / (c.start || c.price) - 1) * 100; });
    if (typeof Crypto !== 'undefined') Crypto.end(M);
    M.stock.chIndex = (M.stock.index / (M.stock.indexStart || M.stock.index) - 1) * 100;
    M.epoch++;
  }
};
if (typeof module !== 'undefined') module.exports = { MARKET, COMMODITIES, STOCK_DATA, Commodity, Stocks, Market, Rng };
