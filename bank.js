'use strict';
/* =========================================================
 * Central bank (v0.8). Pure logic, no DOM. Every country (player and 194 NPCs) uses the SAME functions on its own state `eco.cb`.
 *
 * "ارزش پول ملی" is a GAME INDEX from 0 to 300 (it is NOT an exchange rate). Every country starts at 150.
 *   score moves gradually toward a target made of independent factors (each factor is counted ONCE):
 *     inflation · government debt · GDP growth · trade balance (resources) · budget balance · stability/welfare (without its price factors)
 *     + reserve cover (foreign reserves / GDP) + active shocks (war, sanctions: hook) − permanent scar of money printing
 *   foreign reserves protect: they soften the negative factors; a net SALE of reserves (defence) or a net PURCHASE both give a one-time impulse,
 *   measured on the NET change since the start of the period (so buy+sell inside one period cancels out), and the exchange fee is paid on both.
 *   money printing: ≤ 10 % of the debt at the start of the period per period (all uses together), debt −X, treasury +X, no GDP or income;
 *   score −(15…25)·X/limit immediately, and the same amount is remembered as a scar that heals only slowly and only in good conditions.
 * Money = USD billion. Time: the engine steps 2 months; nothing here depends on the length of the period except the speed of the change.
 * ======================================================= */
const CB = {
  start: 150, min: 0, max: 300,
  speed: 0.08,                       // share of the gap to the target closed per step (gradual: ~40 % per year)
  fee: 0.005,                        // transaction cost of buying / selling reserves (shown to the player)
  printMax: 0.10,                    // max printing per period = 10 % of the debt at the start of the period
  printPen: [15, 25],                // score loss for printing the full limit (inside: by severity of inflation / debt / weak currency)
  healRate: 0.02,                    // share of the scar that heals per step when conditions are good
  impulse: { sell: 320, buy: 150 },  // points per 1.00 of (net reserve change / GDP): defence (net sale) and net purchase
  cover: { max: 40, scale: 0.06 },   // reserve cover points: 40·(1 − exp(−reserves/GDP / 0.06))
  protectAt: 0.15,                   // cover (reserves / GDP) at which the protection of the negative factors is at its full 45 %
  // v0.11.1 foreign-reserve intervention against inflation (four fixed levels, no free amount). share = of GDP; the reserves really leave the country.
  intv: [
    { id: 'none', fa: 'بدون مداخله', share: 0, d: 'هیچ ذخیره‌ای مصرف نمی‌شود.' },
    { id: 'low', fa: 'مداخله کم', share: 0.008, d: 'استفاده محدود از ذخایر برای آرام کردن بازار ارز.' },
    { id: 'mid', fa: 'مداخله متوسط', share: 0.02, d: 'استفاده قابل‌توجه از ذخایر برای حمایت از پول ملی.' },
    { id: 'high', fa: 'مداخله شدید', share: 0.04, d: 'استفاده سنگین از ذخایر برای مقابله با فشار تورمی.' }
  ],
  intvRelief: 2.4, intvReliefMax: 5, intvDecay: 0.55, intvDecayBad: 0.30,
  npc: { targetCover: 0.03, buyStep: 0.003, buyShare: 0.25, defendBelow: 125, defendStep: 0.01, defendShare: 0.15, printDeficit: 0.08, printScore: 90, minTreasuryYears: 0.15 }
};

// 15 states from the worst to the best: [lower bound of the score, text]
const CB_STATES = [
  [0, 'فروپاشی پولی'], [20, 'بحران ارزی شدید'], [40, 'بی‌ثباتی بحرانی'], [61, 'کاهش شدید ارزش پول'], [81, 'ضعف بسیار زیاد'],
  [101, 'پول ضعیف'], [116, 'فشار ارزی'], [131, 'وضعیت نامناسب'], [146, 'ثبات شکننده'], [161, 'وضعیت نسبتاً پایدار'],
  [171, 'ثبات قابل‌قبول'], [191, 'پول نسبتاً قدرتمند'], [216, 'پول قدرتمند'], [246, 'پول بسیار قدرتمند'], [295, 'ثبات پولی ممتاز']
];
const CB_COLORS = [   // [upper bound, key, hex, Persian name]
  [60, 'red', '#f2707a', 'قرمز'], [100, 'orange', '#f59e42', 'نارنجی'], [170, 'yellow', '#f2d24b', 'زرد'],
  [230, 'green', '#4fd18b', 'سبز'], [294, 'dgreen', '#1f9d5a', 'سبز تیره'], [300, 'blue', '#4aa8ff', 'آبی']
];

// Official currency of every country: [code, Persian name, [country ids]]
const CURRENCIES = [
  ['USD', 'دلار آمریکا', ['us', 'ec', 'sv', 'pw', 'mh', 'fm', 'tl']],
  ['EUR', 'یورو', ['de', 'fr', 'it', 'es', 'pt', 'nl', 'be', 'lu', 'ie', 'at', 'fi', 'gr', 'sk', 'si', 'ee', 'lv', 'lt', 'cy', 'mt', 'hr', 'bg', 'mc', 'sm', 'va', 'ad', 'me']],
  ['AUD', 'دلار استرالیا', ['au', 'ki', 'nr', 'tv']], ['NZD', 'دلار نیوزیلند', ['nz']], ['CAD', 'دلار کانادا', ['ca']], ['GBP', 'پوند استرلینگ', ['gb']],
  ['CHF', 'فرانک سوئیس', ['ch', 'li']], ['JPY', 'ین ژاپن', ['jp']], ['CNY', 'یوان چین', ['cn']], ['INR', 'روپیه هند', ['in']], ['RUB', 'روبل روسیه', ['ru']],
  ['IRR', 'ریال ایران', ['ir']], ['KRW', 'وون کره جنوبی', ['kr']], ['KPW', 'وون کره شمالی', ['kp']],
  ['BRL', 'رئال برزیل', ['br']], ['MXN', 'پزوی مکزیک', ['mx']], ['ARS', 'پزوی آرژانتین', ['ar']], ['CLP', 'پزوی شیلی', ['cl']], ['COP', 'پزوی کلمبیا', ['co']],
  ['UYU', 'پزوی اروگوئه', ['uy']], ['DOP', 'پزوی دومینیکن', ['do']], ['CUP', 'پزوی کوبا', ['cu']], ['PEN', 'سول پرو', ['pe']], ['BOB', 'بولیویانوی بولیوی', ['bo']],
  ['PYG', 'گوارانی پاراگوئه', ['py']], ['VES', 'بولیوار ونزوئلا', ['ve']], ['GYD', 'دلار گویان', ['gy']], ['SRD', 'دلار سورینام', ['sr']], ['TTD', 'دلار ترینیداد و توباگو', ['tt']],
  ['JMD', 'دلار جامائیکا', ['jm']], ['BBD', 'دلار باربادوس', ['bb']], ['BSD', 'دلار باهاما', ['bs']], ['BZD', 'دلار بلیز', ['bz']],
  ['XCD', 'دلار کارائیب شرقی', ['ag', 'dm', 'gd', 'kn', 'lc', 'vc']], ['HTG', 'گورد هائیتی', ['ht']], ['GTQ', 'کتسال گواتمالا', ['gt']], ['HNL', 'لمپیرای هندوراس', ['hn']],
  ['NIO', 'کوردوبای نیکاراگوئه', ['ni']], ['CRC', 'کولون کاستاریکا', ['cr']], ['PAB', 'بالبوآی پاناما', ['pa']],
  ['SEK', 'کرون سوئد', ['se']], ['NOK', 'کرون نروژ', ['no']], ['DKK', 'کرون دانمارک', ['dk']], ['ISK', 'کرون ایسلند', ['is']], ['CZK', 'کرون چک', ['cz']],
  ['PLN', 'زلوتی لهستان', ['pl']], ['HUF', 'فورینت مجارستان', ['hu']], ['RON', 'لئوی رومانی', ['ro']], ['RSD', 'دینار صربستان', ['rs']],
  ['BAM', 'مارک تبدیل‌پذیر بوسنی', ['ba']], ['MKD', 'دینار مقدونیه شمالی', ['mk']], ['ALL', 'لک آلبانی', ['al']], ['MDL', 'لئوی مولداوی', ['md']],
  ['UAH', 'گریونای اوکراین', ['ua']], ['BYN', 'روبل بلاروس', ['by']], ['TRY', 'لیر ترکیه', ['tr']], ['GEL', 'لاری گرجستان', ['ge']], ['AMD', 'درام ارمنستان', ['am']],
  ['AZN', 'منات آذربایجان', ['az']], ['KZT', 'تنگه قزاقستان', ['kz']], ['UZS', 'سوم ازبکستان', ['uz']], ['KGS', 'سوم قرقیزستان', ['kg']], ['TJS', 'سامانی تاجیکستان', ['tj']],
  ['TMT', 'منات ترکمنستان', ['tm']], ['MNT', 'توگریک مغولستان', ['mn']],
  ['ILS', 'شکل جدید اسرائیل', ['il', 'ps']], ['JOD', 'دینار اردن', ['jo']], ['LBP', 'لیره لبنان', ['lb']], ['SYP', 'لیره سوریه', ['sy']], ['IQD', 'دینار عراق', ['iq']],
  ['SAR', 'ریال عربستان', ['sa']], ['AED', 'درهم امارات', ['ae']], ['QAR', 'ریال قطر', ['qa']], ['KWD', 'دینار کویت', ['kw']], ['BHD', 'دینار بحرین', ['bh']],
  ['OMR', 'ریال عمان', ['om']], ['YER', 'ریال یمن', ['ye']], ['EGP', 'پوند مصر', ['eg']], ['AFN', 'افغانی افغانستان', ['af']],
  ['PKR', 'روپیه پاکستان', ['pk']], ['BDT', 'تاکای بنگلادش', ['bd']], ['LKR', 'روپیه سریلانکا', ['lk']], ['NPR', 'روپیه نپال', ['np']], ['BTN', 'انگولتروم بوتان', ['bt']],
  ['MVR', 'روفیای مالدیو', ['mv']], ['MMK', 'کیات میانمار', ['mm']], ['THB', 'بات تایلند', ['th']], ['VND', 'دونگ ویتنام', ['vn']], ['LAK', 'کیپ لائوس', ['la']],
  ['KHR', 'ریل کامبوج', ['kh']], ['MYR', 'رینگیت مالزی', ['my']], ['SGD', 'دلار سنگاپور', ['sg']], ['BND', 'دلار برونئی', ['bn']], ['IDR', 'روپیه اندونزی', ['id']],
  ['PHP', 'پزوی فیلیپین', ['ph']], ['PGK', 'کینای پاپوآ گینه نو', ['pg']], ['FJD', 'دلار فیجی', ['fj']], ['SBD', 'دلار جزایر سلیمان', ['sb']], ['VUV', 'واتوی وانواتو', ['vu']],
  ['WST', 'تالای ساموآ', ['ws']], ['TOP', 'پاآنگای تونگا', ['to']],
  ['ZAR', 'رند آفریقای جنوبی', ['za']], ['NAD', 'دلار نامیبیا', ['na']], ['LSL', 'لوتی لسوتو', ['ls']], ['SZL', 'لیلانگنی اسواتینی', ['sz']], ['BWP', 'پولای بوتسوانا', ['bw']],
  ['ZMW', 'کواچای زامبیا', ['zm']], ['ZWG', 'زیمبابوه گلد (ZiG)', ['zw']], ['MZN', 'متیکال موزامبیک', ['mz']], ['MWK', 'کواچای مالاوی', ['mw']], ['AOA', 'کوانزای آنگولا', ['ao']],
  ['TZS', 'شیلینگ تانزانیا', ['tz']], ['KES', 'شیلینگ کنیا', ['ke']], ['UGX', 'شیلینگ اوگاندا', ['ug']], ['RWF', 'فرانک رواندا', ['rw']], ['BIF', 'فرانک بوروندی', ['bi']],
  ['CDF', 'فرانک کنگو', ['cd']], ['ETB', 'بیر اتیوپی', ['et']], ['ERN', 'ناکفای اریتره', ['er']], ['DJF', 'فرانک جیبوتی', ['dj']], ['SOS', 'شیلینگ سومالی', ['so']],
  ['SSP', 'پوند سودان جنوبی', ['ss']], ['SDG', 'پوند سودان', ['sd']], ['LYD', 'دینار لیبی', ['ly']], ['TND', 'دینار تونس', ['tn']], ['DZD', 'دینار الجزایر', ['dz']],
  ['MAD', 'درهم مراکش', ['ma']], ['MRU', 'اوگیه موریتانی', ['mr']], ['NGN', 'نایرای نیجریه', ['ng']], ['GHS', 'سدی غنا', ['gh']], ['GMD', 'دالاسی گامبیا', ['gm']],
  ['GNF', 'فرانک گینه', ['gn']], ['LRD', 'دلار لیبریا', ['lr']], ['SLE', 'لئون سیرالئون', ['sl']], ['CVE', 'اسکودوی کیپ‌ورد', ['cv']], ['STN', 'دوبرای سائوتومه و پرنسیپ', ['st']],
  ['SCR', 'روپیه سیشل', ['sc']], ['MUR', 'روپیه موریس', ['mu']], ['MGA', 'آریاری ماداگاسکار', ['mg']], ['KMF', 'فرانک کومور', ['km']],
  ['XOF', 'فرانک سیافای غرب آفریقا', ['sn', 'ci', 'bj', 'bf', 'ml', 'ne', 'tg', 'gw']], ['XAF', 'فرانک سیافای مرکز آفریقا', ['cm', 'cf', 'td', 'cg', 'ga', 'gq']]
];
const CURRENCY_OF = {}; CURRENCIES.forEach(([code, fa, ids]) => ids.forEach(id => { CURRENCY_OF[id] = { code, fa }; }));
// currencies shown in the table of the central bank page: [code, issuing country (or the euro members)]
const CB_TABLE = ['USD', 'EUR', 'CNY', 'JPY', 'GBP', 'CHF', 'RUB', 'INR', 'CAD', 'AUD', 'KRW', 'BRL', 'MXN', 'TRY', 'SAR'];

const CentralBank = {
  news: [],                                  // headlines created by the step (the game drains them after each advance)
  currency: id => CURRENCY_OF[id] || { code: '—', fa: 'ارز رسمی' },
  state(score) { let i = 0; for (let k = 0; k < CB_STATES.length; k++) if (score >= CB_STATES[k][0]) i = k; return { index: i, text: CB_STATES[i][1] }; },
  color(score) { const s = Math.round(score), c = CB_COLORS.find(x => s <= x[0]) || CB_COLORS[CB_COLORS.length - 1]; return { key: c[1], hex: c[2], name: c[3] }; },
  // cost of imports relative to the neutral currency (score 150 → 1.00; weak currency → dearer, strong → cheaper)
  importFactor: score => 1.30 - 0.60 * clampE(score, 0, 300) / 300,
  // imported price pressure on inflation (pp per year), used by Economy.step: only the part of the currency that differs from neutral
  importInflation(eco) { return eco && eco.cb ? 4 * (this.importFactor(eco.cb.score) - 1) - (eco.cb.relief || 0) : 0; },       // v0.11.1: minus the temporary relief of a reserve intervention

  blank: () => ({ score: CB.start, scar: 0, reserves: 0, base: 0, debt0: null, printed: 0, printedTotal: 0, shocks: [], inflPts: 0, targetPts: 0, last: null, hist: [CB.start], pp: CB.start, bought: 0, sold: 0, fees: 0, impApplied: 0, ref: CB.start }),
  ensure(eco, c) {
    const b = eco.cb = eco.cb || this.blank();
    ['score', 'scar', 'reserves', 'base', 'printed', 'printedTotal', 'inflPts', 'targetPts', 'bought', 'sold', 'fees', 'impApplied', 'relief', 'intvN', 'intvDebt'].forEach(k => { if (typeof b[k] !== 'number' || !isFinite(b[k])) b[k] = k === 'score' ? CB.start : 0; });
    b.score = clampE(b.score, CB.min, CB.max); b.shocks = b.shocks || []; b.hist = b.hist || [b.score]; if (!(b.pp > 0)) b.pp = b.score; if (!(b.ref >= 0)) b.ref = b.score;
    if (b.debt0 == null && eco.debt != null) b.debt0 = eco.debt;
    return b;
  },
  ready: node => !!(node && node.eco && node.eco.enabled && node.eco.cb && node.c && node.c.gdp != null && node.t != null),
  info(node) { const b = node.eco.cb, s = this.state(b.score), c = this.color(b.score); return { score: b.score, text: s.text, index: s.index, color: c.hex, colorKey: c.key, colorName: c.name }; },

  /* ---------- the target of the score: every factor once ---------- */
  factors(node) {
    const c = node.c, e = node.eco, b = e.cb, gdp = c.gdp, F = [];
    const infl = c.inflation ?? 3, debtRatio = gdp > 0 ? (e.debt || 0) / gdp : 0, g = c.economicGrowth ?? 2.5;
    // 1 inflation: 4 % is neutral; deflation is also a (small) minus
    const inflPts = infl >= 4 ? -Math.min(75, 3.2 * (infl - 4)) : -Math.min(6, 2 * (4 - infl) * (infl < 0 ? 1 : 0.25));
    F.push({ key: 'inflation', fa: 'نرخ تورم', pts: inflPts });
    // 2 government debt (share of GDP)
    F.push({ key: 'debt', fa: 'بدهی دولت', pts: -35 * clampE((debtRatio - 0.6) / 1.4, -0.3, 1.2) });
    // 3 growth
    F.push({ key: 'growth', fa: 'رشد اقتصادی', pts: clampE(4 * (g - 2.5), -24, 24) });
    // 4 trade balance of the resources: exports − imports (valued with the import factor of the currency), per half year
    let X = 0, I = 0; Object.values(e.resources || {}).forEach(r => { X += r.exportRevenue || 0; I += (r.imported || 0) * (r.unitValue || 0); });
    const tb = gdp > 0 ? (X - I * this.importFactor(b.score)) / (0.5 * gdp) : 0;
    F.push({ key: 'trade', fa: 'تراز تجاری', pts: clampE(120 * tb, -20, 20) });
    // 5 budget balance (annualised)
    const lb = e.lastBudget, bal = lb && lb.months && gdp > 0 ? (lb.balance + (lb.construction || 0) + (lb.mil || 0) + (lb.war || 0)) * (12 / lb.months) / gdp : 0;   // building projects are investment, not a deficit
    F.push({ key: 'budget', fa: 'درآمد و هزینه دولت', pts: clampE(200 * bal, -20, 12) });
    // 6 stability and welfare: the welfare factors WITHOUT the price factors (inflation is already counted above)
    let st = 0;
    try { const w = Economy.welfare(c, e, node.t).factors.filter(f => f.key !== 'inflation' && f.key !== 'pressure'), tw = w.reduce((a, f) => a + f.weight, 0); st = tw > 0 ? w.reduce((a, f) => a + f.score * f.weight, 0) / tw : 60; } catch (err) { st = 60; }
    F.push({ key: 'stability', fa: 'ثبات، رفاه و امنیت', pts: clampE(0.35 * (st - 60), -14, 14) });
    // 7 active shocks (war, sanctions…): hook, see addShock
    F.push({ key: 'shocks', fa: 'جنگ و تحریم', pts: b.shocks.reduce((a, s) => a + (s.left > 0 ? s.pts : 0), 0) });
    return F;
  },
  coverOf: node => node.c.gdp > 0 ? Math.max(0, node.eco.cb.reserves) / node.c.gdp : 0,
  target(node) {
    const b = node.eco.cb, F = this.factors(node), cover = this.coverOf(node);
    const protect = 0.45 * Math.min(1, cover / CB.protectAt);                       // reserves soften every negative factor, never the positive ones
    let sum = 0; F.forEach(f => { sum += f.pts < 0 ? f.pts * (1 - protect) : f.pts; });
    const res = CB.cover.max * (1 - Math.exp(-cover / CB.cover.scale));
    b.inflPts = F[0].pts; b.targetPts = sum + res;
    return { target: clampE(CB.start + sum + res - b.scar, CB.min, CB.max), factors: F, cover: res, protect };
  },

  /* ---------- actions (player and NPC use exactly these) ---------- */
  q2: x => Math.round(x * 100 + 1e-9) / 100,
  maxBuyReserve(node) { return this.ready(node) ? Math.max(0, Math.floor(node.t / (1 + CB.fee) * 100 + 1e-7) / 100) : 0; },        // amount whose price (fee included) the treasury can pay
  maxSellReserve(node) { return this.ready(node) ? Math.max(0, Math.floor(node.eco.cb.reserves * 100 + 1e-7) / 100) : 0; },
  // v0.9: the impulse of the NET reserve change of this period (buy and sell cancel out) is applied THE MOMENT a deal is made. `impApplied` is the
  // impulse already booked in this period, so only the difference is added (never counted twice); the step no longer adds it again.
  // It depends only on the net change and on the score at the start of the period (`ref`), so repeated buy / sell inside one period cannot be abused.
  impulseOf(b, net, gdp) {
    const x = gdp > 0 ? net / gdp : 0;
    if (x < 0) return CB.impulse.sell * -x * (0.5 + clampE((170 - b.ref) / 120, 0, 1.5));
    return x > 0 ? CB.impulse.buy * x : 0;
  },
  applyImpulse(node) {
    const b = node.eco.cb, want = this.impulseOf(b, b.reserves - b.base, node.c.gdp), d = want - (b.impApplied || 0);
    b.score = clampE(b.score + d, CB.min, CB.max); b.impApplied = want;
  },
  // The amount is what is bought / sold (USD billion, 2 decimals). Buying also costs the fee, selling gets the fee deducted.
  quoteBuyReserve(node, amount) {
    if (!this.ready(node)) return { ok: false, msg: 'بانک مرکزی برای این کشور فعال نیست.' };
    amount = this.q2(amount);
    if (!(amount > 0)) return { ok: false, msg: 'مقدار معتبر نیست.' };
    const cost = amount + amount * CB.fee;
    if (cost > node.t + 1e-9) return { ok: false, msg: 'خزانه کافی نیست.' };
    return { ok: true, amount, fee: amount * CB.fee, cost };
  },
  buyReserve(node, amount) {
    const q = this.quoteBuyReserve(node, amount); if (!q.ok) return q;
    const b = node.eco.cb; node.t -= q.cost; b.reserves += q.amount; b.bought += q.amount; b.fees += q.fee;
    this.applyImpulse(node);
    return q;
  },
  quoteSellReserve(node, amount) {
    if (!this.ready(node)) return { ok: false, msg: 'بانک مرکزی برای این کشور فعال نیست.' };
    const b = node.eco.cb; amount = this.q2(amount);
    if (!(amount > 0)) return { ok: false, msg: 'مقدار معتبر نیست.' };
    if (amount > b.reserves + 1e-9) return { ok: false, msg: 'موجودی ذخایر کافی نیست.' };
    const fee = amount * CB.fee;
    return { ok: true, amount, fee, proceeds: amount - fee };
  },
  sellReserve(node, amount) {
    const q = this.quoteSellReserve(node, amount); if (!q.ok) return q;
    const b = node.eco.cb; b.reserves = Math.max(0, b.reserves - q.amount); node.t += q.proceeds; b.sold += q.amount; b.fees += q.fee;
    if (b.reserves < 1e-9) b.reserves = 0;
    this.applyImpulse(node);
    return q;
  },
  // Printing allowance of this period: 10 % of the debt at the start of the period, minus what was already printed in it
  printLimit(node) { const b = node.eco.cb, d0 = b.debt0 != null ? Math.min(b.debt0, node.eco.debt) : node.eco.debt; return Math.max(0, Math.min(this.q2(d0 * CB.printMax) - b.printed, node.eco.debt)); },
  maxPrint(node) { return this.ready(node) ? Math.floor(Math.max(0, this.printLimit(node)) * 100 + 1e-7) / 100 : 0; },
  // Severity 0…1 (higher inflation, heavier debt or an already weak currency make printing hurt more)
  severity(node) { const c = node.c, e = node.eco, b = e.cb, d = c.gdp > 0 ? e.debt / c.gdp : 0; return clampE(0.4 * clampE(((c.inflation ?? 3) - 3) / 20, 0, 1) + 0.3 * clampE((d - 1) / 1, 0, 1) + 0.3 * clampE((130 - b.score) / 130, 0, 1), 0, 1); },
  penaltyFor(node, amount) { const lim = this.q2((node.eco.cb.debt0 != null ? Math.min(node.eco.cb.debt0, node.eco.debt + node.eco.cb.printed) : node.eco.debt) * CB.printMax) || amount; const s = this.severity(node); return (CB.printPen[0] + (CB.printPen[1] - CB.printPen[0]) * s) * Math.min(1, amount / Math.max(lim, 1e-9)); },
  quotePrint(node, amount) {
    if (!this.ready(node)) return { ok: false, msg: 'بانک مرکزی برای این کشور فعال نیست.' };
    amount = this.q2(amount);
    if (!(node.eco.debt > 0)) return { ok: false, msg: 'دولت بدهی ندارد؛ چاپ پول ممکن نیست.' };
    if (!(amount > 0)) return { ok: false, msg: 'مقدار معتبر نیست.' };
    const max = this.maxPrint(node);
    if (max <= 0) return { ok: false, msg: 'سقف چاپ پول در این دوره مصرف شده است.' };
    if (amount > max + 1e-9) return { ok: false, msg: 'مقدار از سقف مجاز چاپ پول بیشتر است.' };
    return { ok: true, amount, max };
  },
  // treasury +X, debt −X, NOT income and NOT GDP; the score falls at once and the same loss is remembered as a scar
  printMoney(node, amount) {
    const q = this.quotePrint(node, amount); if (!q.ok) return q;
    const b = node.eco.cb, pen = this.penaltyFor(node, q.amount);
    node.t += q.amount; node.eco.debt = Math.max(0, node.eco.debt - q.amount); b.printed += q.amount; b.printedTotal += q.amount;
    b.score = clampE(b.score - pen, CB.min, CB.max); b.scar += pen;
    return { ...q, penalty: pen };
  },
  // Hook for war / sanctions / crises: CentralBank.addShock(eco, { pts: −20, steps: 6, reason })
  addShock(eco, sh) { const b = this.ensure(eco); b.shocks.push({ pts: sh.pts, left: Math.max(1, sh.steps || 1), reason: sh.reason || '' }); },

  /* ---------- v0.11.1: intervention with the foreign reserves (inflation control). The reserves are really spent (no money goes to the treasury); they
   * lift the currency through the existing «defence» impulse and give a TEMPORARY relief of the price pressure that fades quickly, and faster when
   * the roots are still there (printing, a deep deficit, a collapsing currency). Less reserves also means a lower reserve-cover term later. ---------- */
  intvWho(node) {                                       // how well an intervention works in this country right now (0…1) and why
    const c = node.c, e = node.eco, b = e.cb, F = this.factors(node), infl = c.inflation ?? 3, cover = this.coverOf(node);
    const f = { cover: 0.45 + 0.55 * clampE(cover / 0.06, 0, 1), infl: infl <= 15 ? 1 : 1 / (1 + (infl - 15) / 50), scar: b.scar > 15 ? 0.75 : 1, budget: (F.find(x => x.key === 'budget') || { pts: 0 }).pts < -10 ? 0.8 : 1, weak: b.score < 60 ? 0.7 : 1, trade: (F.find(x => x.key === 'trade') || { pts: 0 }).pts < -10 ? 0.85 : 1, recent: 1 / (1 + 0.9 * (b.intvN || 0)) };
    return { f, eff: f.cover * f.infl * f.scar * f.budget * f.weak * f.trade * f.recent };
  },
  quoteIntervene(node, levelId) {
    if (!this.ready(node)) return { ok: false, msg: 'بانک مرکزی برای این کشور فعال نیست.' };
    const L = CB.intv.find(x => x.id === levelId); if (!L) return { ok: false, msg: 'سطح مداخله نامعتبر است.' };
    const b = node.eco.cb, gdp = node.c.gdp, want = L.share * gdp, amount = this.q2(Math.min(want, b.reserves)), W = this.intvWho(node);
    if (L.share === 0) return { ok: true, level: L, amount: 0, after: b.reserves, relief: 0, none: true };
    if (b.intvDone) return { ok: false, msg: 'در این دوره قبلاً مداخله انجام شده است؛ اثر مداخله‌های پیاپی کم می‌شود.' };
    if (!(amount > 0)) return { ok: false, msg: 'ذخیره‌ی ارزی برای مداخله وجود ندارد.' };
    const power = clampE(amount / (0.03 * gdp), 0, 1.8), relief = clampE(CB.intvRelief * power * W.eff, 0, CB.intvReliefMax);
    const gain = this.impulseOf(b, (b.reserves - amount) - b.base, gdp) - (b.impApplied || 0);
    return { ok: true, level: L, amount, short: amount < want - 1e-9, after: Math.max(0, b.reserves - amount), relief, gain, eff: W.eff, factors: W.f };
  },
  intervene(node, levelId) {
    const q = this.quoteIntervene(node, levelId); if (!q.ok || q.none) return q;
    const b = node.eco.cb, before = { score: b.score, reserves: b.reserves, infl: node.c.inflation ?? 0 };
    b.reserves = Math.max(0, b.reserves - q.amount); b.sold += q.amount; if (b.reserves < 1e-9) b.reserves = 0;
    this.applyImpulse(node);                                                  // the existing «defence» impulse (net of the period), never counted twice
    b.relief = Math.min(CB.intvReliefMax + 1, (b.relief || 0) + q.relief); b.intvN = (b.intvN || 0) + 1; b.intvDone = true;
    b.intvDebt = (b.intvDebt || 0) + 1.6 * q.relief;              // borrowed time: the relief is paid back later as renewed price pressure
    return { ...q, before, scoreAfter: b.score, spent: q.amount, left: b.reserves };
  },
  /* ---------- NPC central bank: decides with the same actions ---------- */
  npcDecide(n) {
    const c = n.c, e = n.eco, b = e.cb, gdp = c.gdp, N = CB.npc, lb = e.lastBudget;
    const annual = lb && lb.months && gdp > 0 ? (lb.balance + (lb.construction || 0) + (lb.mil || 0) + (lb.war || 0)) * (12 / lb.months) / gdp : 0, floor = Economy.floor(e), infl = c.inflation ?? 3;
    // 1 emergency financing: empty treasury or a severe deficit → print a part of what is allowed; high inflation / a very weak currency make countries cautious
    const broke = (n.t <= 0.0005 * gdp && annual < -0.03) || (annual < -N.printDeficit && n.t < 0.5 * floor);   // really empty with a deficit, or a severe deficit with a thin treasury
    if (broke && e.debt > 0 && (typeof Fiscal === 'undefined' || Fiscal.mayPrint(n))) {
      const need = Math.max(0, floor - n.t, -annual * gdp / 6), cautious = infl > 40 || b.score < N.printScore ? (n.t <= 0 ? 0.6 : 0.2) : 1;
      const amt = Math.floor(Math.min(this.maxPrint(n), need * cautious) * 100) / 100;
      if (amt >= 0.01) { const r = this.printMoney(n, amt); if (r.ok && amt > 0.01 * gdp) this.news.push(`${c.nameFa} برای تأمین کسری بودجه مقدار زیادی پول چاپ کرد و ارزش پول ملی‌اش تضعیف شد.`); }
    }
    // 2 defence: a weak currency and reserves in hand → sell a slice of the reserves (bounded; limits the future defence)
    if (b.score < N.defendBelow && b.reserves > 0.0005 * gdp) {
      const amt = Math.floor(Math.min(b.reserves * N.defendShare, N.defendStep * gdp, b.reserves) * 100) / 100;
      if (amt >= 0.01) this.sellReserve(n, amt);
    } else if (b.score >= 150 && annual > 0 && infl < 15 && e.debt / gdp < 1.2 && (typeof Fiscal === 'undefined' || Fiscal.reserveOk(n))) {
      // 3 build reserves: only a healthy state (surplus, calm prices, strong enough currency) and only up to a target that grows with trade strength
      const trade = this.factors(n).find(f => f.key === 'trade').pts, target = N.targetCover + 0.002 * Math.max(0, trade), cover = b.reserves / gdp;
      if (cover < target && n.t > floor * 1.5) {
        const room = (target - cover) * gdp, amt = Math.floor(Math.min(N.buyStep * gdp, room, (n.t - floor * 1.5) * N.buyShare, annual * gdp / 6) / (1 + CB.fee) * 100) / 100;
        if (amt >= 0.01) this.buyReserve(n, amt);
      }
    }
  },

  /* ---------- one step of one country ---------- */
  step(node, months = 2) {
    if (!this.ready(node)) return;
    const e = node.eco, b = e.cb, c = node.c, gdp = c.gdp;
    if (!node.isPlayer) this.npcDecide(node);
    // v0.9: the impulse of reserve deals was already applied at the moment of each deal (applyImpulse); here it is only recorded
    const net = b.reserves - b.base, imp = b.impApplied || 0;
    const T = this.target(node);
    // v0.11.1: the relief of a reserve intervention fades; it fades faster while the roots of inflation are still there, and then it leaves a small aftershock
    { const bad = (b.printed || 0) > 0 || b.scar > 15 || b.score < 60 || (T.factors.find(f => f.key === 'budget') || { pts: 0 }).pts < -10;
      b.relief = (b.relief || 0) * (bad ? CB.intvDecayBad : CB.intvDecay);
      const reb = 0.2 * (b.intvDebt || 0); b.intvDebt = (b.intvDebt || 0) - reb; b.relief = Math.max(-3, b.relief - 0.9 * reb);      // the stability that was bought is paid back: it does not cure the roots
      if (Math.abs(b.relief) < 0.03) b.relief = 0; if (b.intvDebt < 0.02) b.intvDebt = 0; b.intvN = (b.intvN || 0) * 0.6; b.intvDone = false; }
    b.score = clampE(b.score + CB.speed * (T.target - b.score), CB.min, CB.max);
    // the scar heals slowly and only when conditions are good (the target without the scar is above neutral)
    const health = clampE(b.targetPts / 60, 0, 1);
    if (b.scar > 0) b.scar = Math.max(0, b.scar - b.scar * CB.healRate * health);
    b.shocks.forEach(s => { s.left--; }); b.shocks = b.shocks.filter(s => s.left > 0);
    // the new period starts here
    const before = b.hist[b.hist.length - 1];
    b.base = b.reserves; b.impApplied = 0; b.ref = b.score; b.printed = 0; b.debt0 = e.debt; b.hist = [...b.hist, +b.score.toFixed(1)].slice(-24);
    b.last = { net, impulse: imp, target: T.target };
    const s0 = this.state(before).index, s1 = this.state(b.score).index;
    if (s1 !== s0 && (node.isPlayer || (s1 === 0 && s0 > 0))) {
      if (node.isPlayer) this.news.push(s1 > s0 ? `ارزش پول ملی ${c.nameFa} بهبود یافت: ${CB_STATES[s1][1]}.` : `ارزش پول ملی ${c.nameFa} تضعیف شد: ${CB_STATES[s1][1]}.`);
      else this.news.push(`پول ملی ${c.nameFa} دچار فروپاشی شد.`);
    }
  },
  // A new time advance begins: remembers the score the "change of the recent period" is measured from
  begin(eco) { if (eco && eco.cb) eco.cb.pp = eco.cb.score; },
  drain() { const n = this.news; this.news = []; return n; },

  /* ---------- player-facing numbers ---------- */
  // GDP-weighted score of a currency zone (the euro: all members) or of the issuing country
  zoneScore(code, scoreOf, gdpOf) {
    const ids = (CURRENCIES.find(x => x[0] === code) || [0, 0, []])[2]; let a = 0, w = 0;
    ids.forEach(id => { const s = scoreOf(id), g = gdpOf(id); if (s != null && g > 0) { a += s * g; w += g; } });
    return w > 0 ? a / w : null;
  }
};
if (typeof module !== 'undefined') module.exports = { CB, CB_STATES, CurrenciesCheck: CURRENCY_OF, CentralBank };
