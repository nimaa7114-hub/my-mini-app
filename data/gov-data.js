'use strict';
/* =========================================================
 * Government data (v0.11.0): ideology, public health and social welfare of every country.
 *
 *  - IDEOLOGY: an approximate political classification of each of the 195 countries (current political system, structure of the state,
 *    recent history, social structure). It is a starting point, not a verdict: an ideology only changes HOW a society reacts (see GOV_IDEO),
 *    it never decides whether a country is «good» or «bad».
 *  - HEALTH / WELFARE: public spending as % of GDP on the game's scale (health 0–5.5, welfare 0–5). The value of each country is an estimate:
 *    from income per head (log scale) + the tradition of its political system + a small stable country-specific variation, and a table of
 *    well-known cases (Nordic welfare states, Gulf states, fragile states …) overrides the estimate. No two countries are given the same values
 *    by default, and nothing is a constant for all.
 *  - SECURITY: the capacity of the state to keep order (0–100), from the system of government and income, lowered for fragile states.
 * ========================================================= */
const GOV_IDEO = {
  // legit: small baseline legitimacy that only counts while conditions are acceptable; tol: how hard hardship turns into social pressure (1 = average);
  // talk: effect of dialogue and concessions; repr: how much repression costs in public support; srep: how well repression controls protests;
  // wel: how much people of this tradition value social protection; mkt: tolerance of inequality / low welfare; rally: support gained when the country is under attack.
  LD: { fa: 'لیبرال‌دموکراسی', en: 'Liberal Democracy', d: 'رقابت سیاسی آزاد، حقوق مدنی و پاسخ‌گویی انتخاباتی؛ جامعه اعتراض را مشروع می‌داند و سرکوب را گران می‌پردازد.', legit: 1, tol: 1.10, talk: 1.30, repr: 1.60, srep: 0.80, wel: 1.00, mkt: 1.00, rally: 0.5 },
  SD: { fa: 'سوسیال‌دموکراسی', en: 'Social Democracy', d: 'دموکراسی همراه با دولت رفاه گسترده؛ مردم از دولت خدمات اجتماعی قوی انتظار دارند.', legit: 1, tol: 1.10, talk: 1.30, repr: 1.55, srep: 0.80, wel: 1.35, mkt: 0.7, rally: 0.5 },
  CO: { fa: 'محافظه‌کاری', en: 'Conservatism', d: 'تأکید بر ثبات، نهادهای سنتی و احتیاط مالی؛ تحمل متوسط در برابر فشار اقتصادی.', legit: 1, tol: 0.95, talk: 1.00, repr: 1.10, srep: 0.95, wel: 0.90, mkt: 1.10, rally: 0.8 },
  NA: { fa: 'ناسیونالیسم', en: 'Nationalism', d: 'هویت ملی و استقلال در مرکز سیاست است؛ در بحران خارجی انسجام اجتماعی بالا می‌رود.', legit: 2, tol: 0.90, talk: 0.90, repr: 0.90, srep: 1.00, wel: 1.00, mkt: 1.00, rally: 2.2 },
  SO: { fa: 'سوسیالیسم', en: 'Socialism', d: 'نقش پررنگ دولت در اقتصاد و توزیع؛ جامعه انتظار حمایت اجتماعی بالا دارد.', legit: 1, tol: 0.95, talk: 1.00, repr: 1.20, srep: 0.95, wel: 1.35, mkt: 0.7, rally: 0.8 },
  CM: { fa: 'کمونیسم', en: 'Communism', d: 'حزب واحد و اقتصاد برنامه‌ریزی‌شده؛ کنترل اجتماعی بالا و تحمل بیشتر فشارهای کوتاه‌مدت.', legit: 2, tol: 0.80, talk: 0.80, repr: 0.70, srep: 1.20, wel: 1.20, mkt: 0.8, rally: 1.2 },
  AU: { fa: 'اقتدارگرایی', en: 'Authoritarianism', d: 'تمرکز قدرت و کنترل شدید؛ ثبات ظاهری بیشتر، اما مشروعیت با ضعف عملکرد سریع فرسوده می‌شود.', legit: 1, tol: 0.80, talk: 0.70, repr: 0.60, srep: 1.20, wel: 0.90, mkt: 1.00, rally: 1.0 },
  MI: { fa: 'نظامی‌گری', en: 'Militarism', d: 'نیروهای مسلح نقش تعیین‌کننده در حکومت دارند؛ ابزار امنیتی قوی اما اعتماد عمومی شکننده.', legit: 0, tol: 0.85, talk: 0.65, repr: 0.60, srep: 1.30, wel: 0.80, mkt: 1.00, rally: 1.5 },
  TH: { fa: 'حکومت دینی', en: 'Theocracy', d: 'مشروعیت بر پایه نهادها و باورهای دینی؛ پایگاه اجتماعی وفادار، اما حساس به معیشت و آزادی‌های اجتماعی.', legit: 2, tol: 0.85, talk: 0.80, repr: 0.70, srep: 1.10, wel: 1.00, mkt: 0.9, rally: 1.3 },
  MO: { fa: 'سلطنت', en: 'Monarchy', d: 'مشروعیت سنتی و تداوم خاندان حاکم؛ ثبات بالا تا زمانی که رفاه و امنیت حفظ شود.', legit: 3, tol: 0.85, talk: 0.90, repr: 0.90, srep: 1.00, wel: 1.00, mkt: 1.00, rally: 1.0 },
  LB: { fa: 'لیبرالیسم بازار آزاد', en: 'Market Liberalism', d: 'اولویت با بازار، مالکیت خصوصی و دولت کوچک؛ مردم تفاوت درآمدی را بیشتر تحمل می‌کنند، اما به مالیات و تورم حساس‌اند.', legit: 0, tol: 1.05, talk: 1.10, repr: 1.40, srep: 0.85, wel: 0.70, mkt: 1.35, rally: 0.5 },
  TR: { fa: 'سنت‌گرایی ملی‌محافظه‌کار', en: 'National-Conservative / Traditionalist', d: 'ترکیب هویت ملی، ارزش‌های سنتی و دولت مقتدر؛ پایگاه اجتماعی منسجم و حساس به مسائل فرهنگی.', legit: 2, tol: 0.90, talk: 0.90, repr: 0.95, srep: 1.00, wel: 1.00, mkt: 1.00, rally: 1.4 }
};
const GOV_IDEO_ORDER = ['LD', 'SD', 'CO', 'NA', 'SO', 'CM', 'AU', 'MI', 'TH', 'MO', 'LB', 'TR'];

// Approximate classification of the 195 countries (current system of government, structure of the state, recent history)
const GOV_IDEO_OF = {
  ar: 'LB', al: 'SD', de: 'LD', ag: 'LD', ad: 'MO', ao: 'AU', at: 'CO', et: 'NA', jo: 'MO', am: 'LD', uy: 'SD', er: 'AU', uz: 'AU', es: 'SD', au: 'LD', ee: 'LB', il: 'NA', sk: 'NA', si: 'LD', sz: 'MO',
  za: 'SD', af: 'TH', ec: 'LD', dz: 'MI', sv: 'AU', ae: 'MO', id: 'NA', ua: 'NA', ug: 'AU', us: 'LD', it: 'CO', ir: 'TH', ie: 'LD', is: 'SD', bb: 'LD', bs: 'LD', bh: 'MO', br: 'SD', bn: 'MO', gb: 'LD',
  by: 'AU', be: 'LD', bg: 'LD', bz: 'LD', bd: 'LD', bj: 'AU', bt: 'MO', bw: 'LD', bf: 'MI', bi: 'AU', ba: 'NA', bo: 'SO', pg: 'LD', py: 'CO', pk: 'MI', pw: 'LD', pa: 'LD', pt: 'SD', pe: 'LD', tj: 'AU',
  tz: 'SO', th: 'MO', tm: 'AU', tr: 'NA', tt: 'LD', tg: 'AU', tn: 'AU', to: 'MO', tv: 'LD', tl: 'LD', jm: 'LD', sb: 'LD', mh: 'LD', az: 'AU', cf: 'AU', do: 'LD', dj: 'AU', td: 'MI', cz: 'CO', cn: 'CM',
  dk: 'SD', dm: 'LD', rw: 'AU', ru: 'AU', ro: 'LD', zm: 'LD', zw: 'AU', jp: 'CO', st: 'LD', ci: 'CO', ws: 'LD', lk: 'SO', kn: 'LD', lc: 'LD', vc: 'LD', sg: 'LB', sn: 'LD', se: 'SD', ch: 'LB', sd: 'MI',
  ss: 'MI', sr: 'LD', sy: 'AU', so: 'NA', sl: 'LD', sc: 'LD', cl: 'LD', rs: 'NA', iq: 'LD', sa: 'MO', om: 'MO', gh: 'LD', fr: 'LD', ps: 'NA', fi: 'SD', fj: 'LD', ph: 'LD', cy: 'LD', kg: 'AU', kz: 'AU',
  cr: 'LD', kh: 'AU', cm: 'AU', ca: 'LD', hr: 'CO', kr: 'LD', kp: 'CM', co: 'SD', cg: 'AU', cd: 'AU', ke: 'LD', cu: 'CM', km: 'AU', kw: 'MO', cv: 'LD', ki: 'LD', ga: 'MI', gm: 'LD', ge: 'TR', gd: 'LD',
  gt: 'CO', gy: 'LD', gn: 'MI', gq: 'AU', gw: 'MI', la: 'CM', lb: 'LD', lv: 'LD', ls: 'MO', lu: 'LD', pl: 'TR', lr: 'LD', ly: 'MI', lt: 'LD', mg: 'LD', mw: 'LD', mt: 'LD', mv: 'LD', my: 'CO', ml: 'MI',
  hu: 'TR', ma: 'MO', eg: 'MI', mn: 'LD', mk: 'NA', mx: 'SO', mr: 'AU', mu: 'LD', mz: 'SO', md: 'LD', mc: 'MO', me: 'LD', mm: 'MI', fm: 'LD', nr: 'LD', na: 'LD', np: 'SO', no: 'SD', ne: 'MI', ng: 'LD',
  ni: 'AU', nz: 'LD', va: 'TH', sm: 'LD', qa: 'MO', li: 'MO', vu: 'LD', ve: 'AU', vn: 'CM', ht: 'MI', nl: 'LD', in: 'NA', hn: 'LD', ye: 'MI', gr: 'CO'
};

// Well-known cases: [public health % GDP, social welfare % GDP] on the game's scale. Everything else is estimated by GovData.initial().
const GOV_KNOWN = {
  se: [5.3, 4.8], no: [5.2, 4.6], dk: [5.1, 4.7], fi: [5.0, 4.6], is: [4.8, 3.9], de: [5.0, 4.3], fr: [5.4, 4.6], at: [5.0, 4.4], be: [5.0, 4.4], nl: [5.2, 3.9], lu: [4.4, 3.7], ch: [4.3, 3.0], it: [4.2, 3.6],
  es: [4.0, 3.1], pt: [3.8, 3.0], gr: [3.2, 3.0], gb: [4.6, 3.1], ie: [3.8, 2.2], ca: [4.6, 2.6], au: [4.3, 2.3], nz: [4.4, 2.5], jp: [5.0, 3.4], kr: [3.4, 1.9], us: [4.2, 2.0], il: [3.4, 2.1], sg: [1.8, 0.6],
  cn: [2.6, 1.4], ru: [2.8, 2.6], cu: [4.9, 2.0], br: [3.2, 2.4], ar: [3.4, 2.7], uy: [3.6, 3.0], cl: [3.0, 1.8], mx: [2.2, 1.2], co: [2.8, 1.4], ve: [0.9, 0.5], in: [1.0, 0.5], pk: [0.6, 0.2], bd: [0.5, 0.2],
  ng: [0.5, 0.2], et: [0.6, 0.2], eg: [1.4, 1.0], tr: [3.4, 2.2], ir: [2.4, 1.0], sa: [3.2, 1.0], ae: [1.8, 0.6], qa: [2.2, 0.5], kw: [2.6, 1.0], za: [3.4, 1.8], ke: [1.1, 0.4], af: [0.2, 0.0], so: [0.1, 0.0],
  ss: [0.2, 0.0], ye: [0.2, 0.0], sy: [0.4, 0.2], ua: [3.0, 2.7], by: [3.2, 2.8], pl: [4.0, 3.4], hu: [3.8, 3.0], cz: [4.8, 3.2], si: [4.7, 3.2], hr: [4.0, 3.0], sk: [4.2, 3.0], ee: [3.6, 2.6], lv: [3.2, 2.5],
  lt: [3.4, 2.5], kz: [2.0, 1.2], vn: [1.8, 0.9], th: [2.6, 1.0], id: [1.2, 0.5], ph: [1.2, 0.5], my: [2.2, 0.9], lk: [1.6, 0.7], np: [1.0, 0.3], mn: [2.4, 1.4], cr: [4.2, 1.6], pa: [3.4, 1.1]
};
const GOV_FRAGILE = new Set(['af', 'so', 'ss', 'ye', 'ly', 'sd', 'ht', 'sy', 'ml', 'bf', 'ne', 'td', 'cf', 'cd', 'mm', 'er']);
const GOV_IDEO_SEC = { AU: 14, MI: 16, CM: 14, TH: 10, MO: 6, NA: 6, TR: 4, CO: 2, LD: -2, SD: -3, SO: 3, LB: -2 };
const GOV_IDEO_HEALTH = { SD: 1.1, LD: 0.5, CO: 0.2, NA: 0, SO: 0.8, CM: 0.9, AU: -0.3, MI: -0.5, TH: -0.2, MO: 0.2, LB: -0.1, TR: 0.1 };
const GOV_IDEO_WELFARE = { SD: 2.0, LD: 0.4, CO: 0.2, NA: 0.1, SO: 0.9, CM: 0.8, AU: -0.2, MI: -0.4, TH: -0.1, MO: 0.0, LB: -0.4, TR: 0.1 };

const GovData = {
  // stable per-country variation in [-1, 1] (no randomness: the same country always gets the same value)
  jitter(id, salt = 0) { let h = 2166136261 ^ salt; for (let i = 0; i < id.length; i++) { h ^= id.charCodeAt(i); h = Math.imul(h, 16777619); } return ((h >>> 0) % 2001) / 1000 - 1; },
  ideologyOf(c) { return GOV_IDEO_OF[c.id] || 'LD'; },
  gdppc(c) { return c.gdp > 0 && c.population > 0 ? c.gdp * 1000 / c.population : null; },   // USD per person (GDP in $ bn, population in millions)
  // health, welfare (% of GDP) and security (0–100) of one country
  initial(c) {
    const id = c.id, ideo = this.ideologyOf(c), pc = this.gdppc(c) || 3000, L = Math.log10(Math.max(pc, 150) / 800), k = GOV_KNOWN[id];
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    let health = k ? k[0] : clamp(0.35 + 1.55 * L + GOV_IDEO_HEALTH[ideo] + 0.28 * this.jitter(id, 1), 0.1, 5.5);
    let welfare = k ? k[1] : clamp(0.1 + 0.9 * L * (pc > 2500 ? 1 : 0.7) + GOV_IDEO_WELFARE[ideo] * (pc > 6000 ? 1 : 0.5) + 0.25 * this.jitter(id, 2), 0, 5);
    if (k) { health = clamp(health + 0.08 * this.jitter(id, 3), 0, 5.5); welfare = clamp(welfare + 0.06 * this.jitter(id, 4), 0, 5); }   // known values are also not copied verbatim
    let security = 48 + (GOV_IDEO_SEC[ideo] || 0) + 3 * Math.min(2, L) + 5 * this.jitter(id, 5) - (GOV_FRAGILE.has(id) ? 18 : 0);
    return { ideology: ideo, health: Math.round(health * 100) / 100, welfare: Math.round(welfare * 100) / 100, security: clamp(Math.round(security), 12, 92) };
  }
};
