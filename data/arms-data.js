'use strict';
/* =========================================================
 * Arms data (v0.12.0): specialized air-defence systems, who really owns / can build them, the item catalogue of the global arms market,
 * deal sensitivity levels and the price model parameters.
 *
 * NOT a real order of battle: the numbers are relative GAME PARAMETERS (like data/military-data.js). The ownership tables follow public
 * open-source knowledge of who operates / builds each system and are reduced to game scale; a system whose ownership is not known with
 * reasonable confidence is NOT given to a country (the generic air defence of v0.11.3 stays for every country).
 *
 * Adding a new system = adding ONE entry to DEF_SYSTEMS (+ its rows in ADS_OWN and, if it can be sold, a tech price in ADS_TECH_PRICE).
 * Nothing else in the engine (interception, production, market, vote, UI) mentions a system by name.
 * ======================================================= */

// Threat classes the engine knows. The strike engine of v0.12 only fires missiles (rocket / cruise / ballistic / hypersonic / icbm),
// aircraft and drones are part of the data so the system profile (details panel, role) is complete and the engine can use them later.
const THREAT_CLASSES = [
  { key: 'aircraft', fa: 'هواپیما' }, { key: 'drone', fa: 'پهپاد' }, { key: 'rocket', fa: 'راکت و موشک کوتاه‌برد' }, { key: 'cruise', fa: 'موشک کروز' },
  { key: 'ballistic', fa: 'موشک بالستیک' }, { key: 'hypersonic', fa: 'موشک هایپرسونیک' }, { key: 'icbm', fa: 'موشک قاره‌پیما' }
];
// which threat class a missile type of military.js belongs to
const MISSILE_CLASS = { short: 'rocket', cruise: 'cruise', tomahawk: 'cruise', ballistic: 'ballistic', hypersonic: 'hypersonic', icbm: 'icbm' };

/* One entry per system. Fields (all used by the engine):
 *  pk        probability that ONE engagement stops ONE target of the class (before accuracy, speed, warning time, evasion, weather)
 *  acc       tracking / guidance accuracy · vmax = fastest target (km/h) it can still engage · react = seconds it needs to engage (needs warning time)
 *  range/alt effective range and highest engagement altitude (km); shown in details · layer = engagement order (1 = outermost / highest)
 *  simul     simultaneous engagements per unit in one wave · shots = interceptors fired per engagement (shoot-shoot) · ammoUse = shared interceptor ammo per shot
 *            (1 unit of the common ammo = 1 PAC-3-class interceptor; cheaper interceptors use a fraction)
 *  price     production cost of one unit (battery) in USD bn · upkeep = yearly operating cost as a share of the price · months = production time
 *  env       sensitivity to weather / environment (laser) · energy = electricity units drawn per shot (laser) · opShot = operating cost per shot (USD bn)
 *  sens      sensitivity of selling a unit (1…5) · techSens = sensitivity of selling its production technology
 *  makers    manufacturing countries · techPrice base price of the technology (USD bn)
 *  str       the 2–3 threat classes it is best at (for the short description) */
const DEF_SYSTEMS = [
  { key: 'patriot', fa: 'Patriot', icon: '🇺🇸', makers: ['us'], makerFa: 'آمریکا', role: 'دفاع هوایی چندمنظوره', layer: 4,
    desc: 'دفاع هوایی چندمنظوره برای هواپیما، موشک کروز و موشک‌های بالستیک تاکتیکی. در بیشتر درگیری‌های هوایی عملکرد بسیار خوبی دارد، اما هزینه‌ی هر رهگیری بالاست.',
    pk: { aircraft: 0.86, drone: 0.55, rocket: 0.55, cruise: 0.80, ballistic: 0.72, hypersonic: 0.18, icbm: 0.02 }, acc: 0.92, vmax: 9500, react: 9, range: 160, alt: 35,
    simul: 4, shots: 1, ammoUse: 1.0, price: 1.0, upkeep: 0.05, months: 12, iron: 3.4, oil: 0.6, env: 0, sens: 3, techSens: 4, techPrice: 6.0, str: ['aircraft', 'cruise', 'ballistic'] },
  { key: 's400', fa: 'S-400', icon: '🇷🇺', makers: ['ru'], makerFa: 'روسیه', role: 'دفاع دوربرد چندلایه', layer: 3,
    desc: 'سامانه‌ی دوربرد و چندلایه؛ در درگیری‌های هوایی و برابر موشک کروز بسیار قدرتمند است، اما در برابر بالستیک‌های دوربرد و فراجوی محدودتر عمل می‌کند.',
    pk: { aircraft: 0.92, drone: 0.45, rocket: 0.35, cruise: 0.82, ballistic: 0.60, hypersonic: 0.12, icbm: 0.03 }, acc: 0.90, vmax: 17000, react: 10, range: 400, alt: 30,
    simul: 4, shots: 1, ammoUse: 0.5, price: 0.65, upkeep: 0.05, months: 12, iron: 2.2, oil: 0.4, env: 0, sens: 3, techSens: 4, techPrice: 5.0, str: ['aircraft', 'cruise'] },
  { key: 'thaad', fa: 'THAAD', icon: '🇺🇸', makers: ['us'], makerFa: 'آمریکا', role: 'ضدبالستیک ارتفاع بالا', layer: 2,
    desc: 'سامانه‌ای تخصصی برای مقابله با موشک‌های بالستیک در ارتفاعات بالا. در برابر تهدیدهای بالستیک عملکرد بسیار بالایی دارد، اما برای تمام انواع اهداف هوایی بهترین گزینه نیست.',
    pk: { aircraft: 0, drone: 0, rocket: 0.04, cruise: 0.05, ballistic: 0.93, hypersonic: 0.30, icbm: 0.10 }, acc: 0.95, vmax: 10000, react: 15, range: 200, alt: 150,
    simul: 3, shots: 1, ammoUse: 3.0, price: 1.9, upkeep: 0.05, months: 18, iron: 6.5, oil: 1.1, env: 0, sens: 3, techSens: 5, techPrice: 9.0, str: ['ballistic', 'hypersonic'] },
  { key: 'irondome', fa: 'Iron Dome', icon: '🇮🇱', makers: ['il'], makerFa: 'اسرائیل', role: 'دفاع نقطه‌ای کوتاه‌برد', layer: 5,
    desc: 'سامانه‌ای تخصصی برای مقابله با راکت‌ها و تهدیدهای کوتاه‌برد که برای دفاع نقطه‌ای بسیار مناسب است. هزینه‌ی هر رهگیری بسیار پایین است، اما در برابر بالستیک و تهدیدهای سریع‌تر کارایی ندارد.',
    pk: { aircraft: 0.20, drone: 0.70, rocket: 0.92, cruise: 0.55, ballistic: 0.10, hypersonic: 0, icbm: 0 }, acc: 0.90, vmax: 4000, react: 5, range: 70, alt: 10,
    simul: 10, shots: 1, ammoUse: 0.05, price: 0.12, upkeep: 0.06, months: 6, iron: 0.4, oil: 0.07, env: 0, sens: 2, techSens: 3, techPrice: 2.5, str: ['rocket', 'drone'] },
  { key: 'sampt', fa: 'SAMP/T', icon: '🇫🇷🇮🇹', makers: ['fr', 'it'], makerFa: 'فرانسه / ایتالیا', role: 'دفاع چندمنظوره اروپایی', layer: 4,
    desc: 'سامانه‌ی چندمنظوره‌ی اروپایی با رادار پیشرفته؛ در برابر هواپیما و موشک کروز قوی است و در رهگیری بالستیک عملکرد متوسط تا خوبی دارد.',
    pk: { aircraft: 0.86, drone: 0.50, rocket: 0.40, cruise: 0.82, ballistic: 0.62, hypersonic: 0.10, icbm: 0.02 }, acc: 0.90, vmax: 11000, react: 8, range: 120, alt: 30,
    simul: 5, shots: 1, ammoUse: 0.6, price: 0.85, upkeep: 0.05, months: 12, iron: 2.9, oil: 0.5, env: 0, sens: 3, techSens: 4, techPrice: 5.0, str: ['aircraft', 'cruise'] },
  { key: 'hq9', fa: 'HQ-9', icon: '🇨🇳', makers: ['cn'], makerFa: 'چین', role: 'دفاع دوربرد هوایی', layer: 3,
    desc: 'سامانه‌ی دوربرد چینی با تمرکز بر هواپیما و موشک کروز؛ توان بالستیکی محدودتر دارد و هزینه‌ی آن نسبتاً پایین است.',
    pk: { aircraft: 0.88, drone: 0.40, rocket: 0.30, cruise: 0.75, ballistic: 0.45, hypersonic: 0.08, icbm: 0.02 }, acc: 0.87, vmax: 9000, react: 10, range: 200, alt: 27,
    simul: 4, shots: 1, ammoUse: 0.35, price: 0.5, upkeep: 0.04, months: 10, iron: 1.7, oil: 0.3, env: 0, sens: 3, techSens: 4, techPrice: 3.5, str: ['aircraft', 'cruise'] },
  { key: 'bavar373', fa: 'Bavar-373', icon: '🇮🇷', makers: ['ir'], makerFa: 'ایران', role: 'دفاع دوربرد بومی', layer: 3,
    desc: 'سامانه‌ی دوربرد بومی ایران برای هواپیما و موشک کروز؛ در برابر بالستیک توان متوسط دارد و ظرفیت تولید و آمادگی آن محدودتر است.',
    pk: { aircraft: 0.80, drone: 0.40, rocket: 0.30, cruise: 0.70, ballistic: 0.42, hypersonic: 0.06, icbm: 0.01 }, acc: 0.84, vmax: 8000, react: 11, range: 200, alt: 27,
    simul: 3, shots: 1, ammoUse: 0.3, price: 0.35, upkeep: 0.05, months: 10, iron: 1.2, oil: 0.2, env: 0, sens: 3, techSens: 4, techPrice: 3.0, str: ['aircraft', 'cruise'], ready: 0.85 },
  { key: 'laser', fa: 'Laser Air Defense', icon: '🛡️', makers: ['il', 'us'], makerFa: 'اسرائیل / آمریکا', role: 'دفاع لیزری کم‌هزینه', layer: 6,
    desc: 'مناسب برای مقابله با پهپادها و اهداف کم‌هزینه؛ هزینه‌ی درگیری پایین است، اما عملکرد آن به شرایط محیطی و توان انرژی وابسته است.',
    pk: { aircraft: 0.05, drone: 0.88, rocket: 0.55, cruise: 0.30, ballistic: 0.02, hypersonic: 0, icbm: 0 }, acc: 0.90, vmax: 4000, react: 3, range: 8, alt: 3,
    simul: 3, shots: 1, ammoUse: 0, price: 0.25, upkeep: 0.06, months: 8, iron: 0.9, oil: 0, env: 0.75, energy: 0.04, opShot: 0.000002, sens: 3, techSens: 4, techPrice: 4.0, str: ['drone', 'rocket'] },
  // The ninth system (allowed by the spec «if real data needs it»): Arrow 3 fills the real gap between THAAD and the missile classes of the game
  // (exo-atmospheric interception of long-range ballistic missiles; blind against low-flying targets).
  { key: 'arrow3', fa: 'Arrow 3', icon: '🇮🇱', makers: ['il'], makerFa: 'اسرائیل', role: 'ضدبالستیک فراجوی دوربرد', layer: 1,
    desc: 'رهگیر فراجوی تخصصی برای بالستیک‌های دوربرد؛ در بیرون جو عمل می‌کند و در برابر اهداف پایین‌پرواز (کروز، راکت، پهپاد) بی‌اثر است.',
    pk: { aircraft: 0, drone: 0, rocket: 0, cruise: 0, ballistic: 0.90, hypersonic: 0.22, icbm: 0.25 }, acc: 0.93, vmax: 36000, react: 20, range: 2400, alt: 100,
    simul: 2, shots: 1, ammoUse: 2.0, price: 1.6, upkeep: 0.05, months: 18, iron: 5.5, oil: 0.9, env: 0, sens: 3, techSens: 5, techPrice: 8.0, str: ['ballistic', 'icbm'] }
];
const DEF = Object.fromEntries(DEF_SYSTEMS.map(s => [s.key, s]));

// Who can build (tech) and how many units (inv) a country really starts with. Game scale; unknown ownership = not listed = none.
const ADS_OWN = {
  patriot: { tech: ['us'], inv: { us: 24, de: 10, jp: 12, kr: 8, nl: 3, es: 3, pl: 4, gr: 3, sa: 8, ae: 3, kw: 3, qa: 3, bh: 1, ro: 2, se: 2, ua: 4 } },
  s400: { tech: ['ru'], inv: { ru: 22, cn: 6, in: 3, tr: 2, by: 1 } },
  thaad: { tech: ['us'], inv: { us: 6, ae: 2, sa: 1 } },
  irondome: { tech: ['il'], inv: { il: 10, us: 2 } },
  sampt: { tech: ['fr', 'it'], inv: { fr: 5, it: 3, ua: 2 } },
  hq9: { tech: ['cn'], inv: { cn: 30, pk: 4, tm: 2, uz: 2, ma: 2 } },
  bavar373: { tech: ['ir'], inv: { ir: 4 } },
  laser: { tech: ['us', 'il', 'cn', 'ru'], inv: { il: 3, us: 2, cn: 2, ru: 1 } },
  arrow3: { tech: ['il'], inv: { il: 3, de: 1 } }
};

/* ---------- global arms market catalogue ---------- */
// Deal sensitivity (1…5): decides the approval threshold, how hard the security factors weigh, and how much the votes of the great powers count.
const ARMS_SENS = [
  null,
  { lvl: 1, fa: 'تجهیزات معمولی', th: { yes: 0.06, ratio: 0.35 }, scrut: 0.0, major: 0.00, price: 1.00 },
  { lvl: 2, fa: 'تجهیزات نظامی مهم', th: { yes: 0.14, ratio: 0.6 }, scrut: 0.25, major: 0.10, price: 1.10 },
  { lvl: 3, fa: 'سامانه پیشرفته / موشک استراتژیک', th: { yes: 0.30, ratio: 0.9 }, scrut: 0.55, major: 0.22, price: 1.25 },
  { lvl: 4, fa: 'فناوری استراتژیک', th: { yes: 0.46, ratio: 1.5 }, scrut: 0.85, major: 0.38, price: 1.45 },
  { lvl: 5, fa: 'فناوری فوق‌حساس', th: { yes: 0.58, ratio: 2.0 }, scrut: 1.15, major: 0.55, price: 1.75 }
];
// sens of a missile unit / its production technology, base technology price (USD bn). Special missile types have no «maker» list: the seller is the maker (self-made),
// except Tomahawk (US design).
const MISSILE_ARMS = {
  short: { sens: 1, techSens: 2, techPrice: 0.5 }, cruise: { sens: 2, techSens: 3, techPrice: 1.2 }, tomahawk: { sens: 2, techSens: 4, techPrice: 3.0, makers: ['us'] },
  ballistic: { sens: 3, techSens: 4, techPrice: 3.0 }, hypersonic: { sens: 3, techSens: 4, techPrice: 7.0 }, icbm: { sens: 4, techSens: 5, techPrice: 6.0 }
};
const ARMS_PRICE = {
  margin: 0.35,               // arms trade premium over the production cost
  scarcity: 0.35, sellerShare: 0.30,   // up to +35 % when the item is rare in the world; up to +30 % when the seller gives away a large share of its own stock
  war: 0.30, imbalance: 0.12, min: 0.8, max: 1.6,    // market index: wars in the world and open demand raise it
  askMin: 0.9, askMax: 1.25
};
const ARMS = {
  maxListings: 60, maxDeals: 80, maxReq: 80, expireMonths: 6,
  npc: { budget: 4, requests: 3, listings: 3, minGap: 6, spendRev: 0.5, spendCash: 0.30, surplus: 1.3, listShare: 0.25 }
};
if (typeof module !== 'undefined') module.exports = { DEF_SYSTEMS, DEF, ADS_OWN, ARMS_SENS, MISSILE_ARMS, ARMS_PRICE, ARMS, THREAT_CLASSES, MISSILE_CLASS };
