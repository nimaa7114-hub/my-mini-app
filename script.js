'use strict';

/* =========================================================
 * Helpers
 * ======================================================= */
const $ = id => document.getElementById(id);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const round = (v, d) => +v.toFixed(d);
const fa = (n, d = 1) => n == null ? '—' : Number(n).toLocaleString('fa-IR', { maximumFractionDigits: d });
const pct = (n, d = 1) => n == null ? 'نامشخص' : fa(n, d) + '٪';
const sg = (n, d, unit) => (n >= 0 ? '+' : '−') + fa(Math.abs(n), d) + unit;
const money = b => b == null ? 'نامشخص' : b < 0 ? '−' + money(-b) : b >= 1000 ? fa(b / 1000, 2) + ' تریلیون $' : b < 0.1 ? fa(b * 1000, b < 0.01 ? 1 : 0) + ' میلیون $' : fa(b, b < 10 ? 2 : 1) + ' میلیارد $';
const people = m => m == null ? 'نامشخص' : m >= 1000 ? fa(m / 1000, 2) + ' میلیارد' : m >= 1 ? fa(m, 1) + ' میلیون' : m >= 0.001 ? fa(m * 1000, 0) + ' هزار' : fa(m * 1e6, 0) + ' نفر';
const dateText = d => d.toLocaleDateString('fa-IR-u-ca-gregory', { year: 'numeric', month: 'long', timeZone: 'UTC' });
const normFa = s => s.toLowerCase().replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/[\u200c\s]/g, '');
const normEn = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

function h(tag, cls, text) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text != null) el.textContent = text;
  return el;
}
// Flag: SVG image, emoji if the image cannot load
function flagEl(c) {
  const img = new Image();
  img.className = 'flag'; img.alt = ''; img.loading = 'lazy'; img.src = c.flag;
  img.onerror = () => img.replaceWith(h('span', 'flag-emoji', c.flagEmoji));
  return img;
}

/* =========================================================
 * Game state & rules (no DOM access in this section)
 * Treasury = game variable. GDP = real-world data.
 * ======================================================= */
const START_DATE = '2026-01-01';
const STORAGE_KEY = 'countrysim.v0.2';
const RULES = {
  treasuryGdpShare: 0.10,      // starting treasury = 10% of GDP (game variable, not real data)
  longRunGrowth: 2.5, growthReversion: 0.20,      // growth moves 20%/yr toward 2.5%
  okun: 0.2,                                      // unemployment −0.2 pt per 1 pt of growth above long-run, per year
  // Inflation (pp per year): demand pull + tight labour market + self-reinforcing high inflation; no free decline.
  potentialGrowth: 3, demandEffect: 0.25,         // growth above 3 % raises inflation, below lowers it
  naturalUnemployment: 5.5, laborEffect: 0.30,    // unemployment below 5.5 % raises inflation
  spiralFloor: 10, spiralEffect: 0.04,            // above 10 % inflation feeds itself
  anchorBelow: 2, anchorEffect: 0.30              // very low inflation drifts back toward 2 %
};

const gameState = {
  selectedCountry: null,
  gameDate: new Date(START_DATE + 'T00:00:00Z'),
  treasury: null,
  countries: {},   // working copies of countries the player has touched: { id: countryData }
  news: [],
  dip: null,       // v0.10 diplomacy state (relations deviations, pacts, sanctions, contracts, spy, offers, wars)
  world: null,     // the other 194 countries: { id: { c, eco, t, gt } } — same state shape as the player's country
  prevRanks: null, // ranks before the last time step
  rank: { sort: 'gdp', dir: 'desc', weights: { gdp: 40, gdppc: 20, pop: 10, treasury: 20, buildings: 10 } },   // dir 'desc' = largest first
  strat: null,     // v0.14 strategic layer (straits, war influence, help requests, tension, prestige) — see strategy.js
  market: null,    // global market (commodity prices, stock exchange) — see market.js
  eco: null,       // economy system state (budget, taxes, industry, projects) — see economy.js
  prev: null       // snapshot taken before the last time step (for «change vs previous period»)
};
const currentCountry = () => gameState.countries[gameState.selectedCountry];

const Sim = {
  initialTreasury: c => c.gdp == null ? null : round(c.gdp * RULES.treasuryGdpShare, 1),

  // Deterministic: the same input always gives the same output.
  // policy.inflationAdjust (pp/yr) is a hook for future monetary policy; 0 for now.
  advance(c, treasury, months, policy = {}) {
    const y = months / 12, a = { ...c };
    const LR = policy.growthTarget ?? RULES.longRunGrowth;   // NPC countries pass their own long-run growth; the player keeps the global one
    const f = r => 1 - Math.pow(1 - r, y);
    let avgGrowth = null;
    if (c.economicGrowth != null) {
      a.economicGrowth = round(c.economicGrowth + (LR + (policy.growthAdjust || 0) - c.economicGrowth) * f(RULES.growthReversion), 2);
      avgGrowth = (c.economicGrowth + a.economicGrowth) / 2;
    }
    if (c.gdp != null && avgGrowth != null) a.gdp = c.gdp * (1 + avgGrowth / 100 * y);
    if (c.population != null) a.population = c.population * Math.pow(1 + ((c.popGrowth || 0) + (policy.popGrowthAdjust || 0)) / 100, y);
    if (a.gdp != null && a.population != null) a.gdpPerCapita = Math.round(a.gdp / a.population * 1000);
    if (c.inflation != null) {
      const i = c.inflation, g = avgGrowth == null ? RULES.potentialGrowth : avgGrowth;
      const u = c.unemployment == null ? RULES.naturalUnemployment : c.unemployment;
      const rate = RULES.demandEffect * (g - RULES.potentialGrowth)
        + RULES.laborEffect * (RULES.naturalUnemployment - u)
        + (i > RULES.spiralFloor ? RULES.spiralEffect * (i - RULES.spiralFloor) : 0)
        + (i < RULES.anchorBelow ? RULES.anchorEffect * (RULES.anchorBelow - i) : 0)
        + (policy.inflationAdjust || 0);
      a.inflation = round(clamp(i + rate * y, -2, 1000), 2);
    }
    if (c.unemployment != null && avgGrowth != null)
      a.unemployment = round(clamp(c.unemployment - RULES.okun * (avgGrowth - LR) * y + (policy.unemploymentAdjust || 0) * y, 1, 40), 2);
    return { after: a, treasury };   // the treasury is handled by Economy.step
  },

  status(c) {
    if (c.economicGrowth == null) return ['داده تکمیل نشده', 'warn'];
    if ((c.inflation != null && c.inflation >= 20) || (c.unemployment != null && c.unemployment >= 15)) return ['اقتصاد تحت فشار', 'bad'];
    if (c.economicGrowth < 0) return ['رکود اقتصادی', 'bad'];
    if (c.economicGrowth >= 3 && (c.inflation == null || c.inflation <= 6)) return ['اقتصاد پویا', ''];
    return ['اقتصاد باثبات', ''];
  },

  report(b, a, tBefore, tAfter) {
    const rows = [];
    const row = (label, x, y, fmt, dfn, upGood) => {
      if (x == null || y == null) return;
      const d = y - x;
      rows.push({ label, from: fmt(x), to: fmt(y), delta: dfn(x, y),
        cls: Math.abs(d) < 1e-9 ? '' : ((d > 0) === upGood ? 'pos' : 'neg') });
    };
    const dPop = (x, y) => Math.abs(y - x) >= 1 ? sg(y - x, 1, ' میلیون') : sg((y - x) * 1000, 0, ' هزار');
    row('جمعیت', b.population, a.population, people, dPop, true);
    row('GDP', b.gdp, a.gdp, money, (x, y) => sg((y / x - 1) * 100, 1, '٪'), true);
    row('GDP سرانه', b.gdpPerCapita, a.gdpPerCapita, v => '$' + fa(v, 0), (x, y) => sg((y / x - 1) * 100, 1, '٪'), true);
    row('رشد اقتصادی', b.economicGrowth, a.economicGrowth, pct, (x, y) => sg(y - x, 1, '٪'), true);
    row('تورم', b.inflation, a.inflation, pct, (x, y) => sg(y - x, 1, '٪'), false);
    row('بیکاری', b.unemployment, a.unemployment, pct, (x, y) => sg(y - x, 1, '٪'), false);
    row('خزانه', tBefore, tAfter, money, (x, y) => sg(y - x, 1, ' میلیارد $'), true);
    return rows;
  },

  headlines(b, a, tBefore, tAfter) {
    const n = a.nameFa, out = [];
    // v0.10.4: a headline needs a change that is worth a headline, measured against the country's own size (a rounding-level change is not news)
    const cmp = (x, y, min, up, down) => { if (x != null && y != null && Math.abs(y - x) >= min) out.push(y > x ? up : down); };
    cmp(b.economicGrowth, a.economicGrowth, 0.3, `رشد اقتصادی ${n} افزایش یافت.`, `رشد اقتصادی ${n} کاهش یافت.`);
    cmp(b.inflation, a.inflation, 0.3, `تورم در ${n} بالا رفت.`, `تورم در ${n} کاهش پیدا کرد.`);
    cmp(b.unemployment, a.unemployment, 0.2, `بیکاری در ${n} افزایش یافت.`, `بیکاری در ${n} کم شد.`);
    if (b.population > 0 && a.population != null) cmp(1, a.population / b.population, 0.0025, `جمعیت ${n} افزایش یافت.`, `جمعیت ${n} کاهش یافت.`);
    if (tBefore != null && tAfter != null && a.gdp > 0) cmp(tBefore, tAfter, 0.01 * a.gdp, `خزانه ${n} پرتر شد.`, `خزانه ${n} کم شد.`);   // 1 % of the country's GDP
    if (!out.length && (a.gdp == null || b.gdp == null)) out.push(`زمان جلو رفت؛ داده‌ی اقتصادی ${n} هنوز تکمیل نشده است.`);
    return out;
  },

  addNews(text, title, meta) {
    const iso = gameState.gameDate.toISOString();
    if (gameState.news.slice(0, 30).some(n => n.text === text && n.date === iso)) return;      // the same text in the same step is the same event (one entry, never two)
    let lvl = 0, lvlInfo = null;
    try { if (typeof Live !== 'undefined' && gameState.selectedCountry) { lvlInfo = Live.feed(gameState, text, title, meta); lvl = lvlInfo.lvl; } } catch (e) { /* the live layer must never break the news */ }
    const r = lvlInfo;
    gameState.news.unshift({ date: gameState.gameDate.toISOString(), text, title, lvl, kind: r && r.kind || null, cat: r && r.cats && r.cats.length ? r.cats : null });
    gameState.news = gameState.news.slice(0, LIVE_NEWS_MAX);
  }
};

const LIVE_NEWS_MAX = typeof LIVE !== 'undefined' ? LIVE.newsMax : 50;
const Store = {
  save() {
    // v0.11.2: a broken treasury is never written over the last valid save (NaN / Infinity would be stored as null)
    if (gameState.treasury != null && !Number.isFinite(gameState.treasury)) { console.error('Store.save skipped: invalid treasury', gameState.treasury); return; }
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        v: 7, ver: '0.14.0', selectedCountry: gameState.selectedCountry, gameDate: gameState.gameDate.toISOString(),
        treasury: gameState.treasury, countries: gameState.countries, news: gameState.news, prev: gameState.prev, eco: gameState.eco,
        world: gameState.world ? World.pack(gameState.world) : null, prevRanks: gameState.prevRanks, rank: gameState.rank, market: gameState.market, mil: gameState.mil, dip: gameState.dip || null, strat: gameState.strat || null, live: gameState.live || null, over: gameState.over || null
      }));
    } catch (e) { /* storage unavailable: game still works */ }
  },
  load() {
    try {
      const s = JSON.parse(localStorage.getItem(STORAGE_KEY));
      if (!s || (s.v !== 2 && s.v !== 3 && s.v !== 4 && s.v !== 5 && s.v !== 6 && s.v !== 7) || !s.countries || !s.countries[s.selectedCountry]) return false;
      const base = COUNTRIES.find(c => c.id === s.selectedCountry);
      if (!base) return false;
      // v0.11.2: a save whose treasury was already destroyed by the old crypto bug (NaN is stored as null) is reported, not silently «repaired»
      if (s.treasury == null ? Sim.initialTreasury(base) != null : !Number.isFinite(Number(s.treasury))) { Store.corrupt = 'treasury'; return false; }
      Object.assign(gameState, {
        selectedCountry: s.selectedCountry, gameDate: new Date(s.gameDate), treasury: s.treasury,
        countries: { [s.selectedCountry]: Store.merge(base, s.countries[s.selectedCountry]) }, news: s.news || [], prev: s.prev || null, eco: s.eco || null
      });
      if (!gameState.eco) gameState.eco = Economy.init(currentCountry());   // saves from before v0.5
      gameState.rank = { ...gameState.rank, ...(s.rank || {}) }; gameState.prevRanks = s.prevRanks || null;
      // The other countries: restored from the save, or (older saves) created and fast-forwarded to the current date
      gameState.world = World.unpack(s.world, s.selectedCountry, World.monthsBetween(new Date(START_DATE + 'T00:00:00Z'), gameState.gameDate));
      Economy.ensure(gameState.eco, currentCountry());                       // v0.7 migration of the player's economy (petrochemicals, portfolio, ledger)
      gameState.mil = s.mil || null; Military.gsEnsure(gameState);              // v0.9: strikes in flight and military reports (old saves: empty)
      gameState.dip = s.dip || null; Dip.ensure(gameState);                    // v0.10: old saves get start-up relations / treaties / sanctions from the data files
      gameState.market = Market.restore(gameState, s.market);               // saves before v0.7 start a fresh market from its initial state
      gameState.over = s.over || null;                                      // v0.11: a fallen government stays fallen after a reload
      gameState.strat = s.strat || null; if (typeof Strat !== 'undefined') Strat.ensure(gameState);      // v0.14: old saves get the default (all straits open, tension 0 …)
      gameState.live = s.live || null; Live.ensure(gameState);              // v0.10.3: live-news ticker and the «new damage» baseline (old saves: empty, baseline = today)
      return !isNaN(gameState.gameDate);
    } catch (e) { return false; }
  },
  // Older saves may hold null inflation/unemployment: fall back to the current defaults
  merge(base, saved) {
    const m = { ...base, ...saved };
    ['inflation', 'unemployment'].forEach(k => { if (m[k] == null) m[k] = base[k]; });
    m.meta = base.meta;
    return m;
  },
  clear() { try { localStorage.removeItem(STORAGE_KEY); } catch (e) { /* ignore */ } }
};

/* =========================================================
 * Telegram (optional)
 * ======================================================= */
(function initTelegram() {
  const tg = window.Telegram && window.Telegram.WebApp;
  if (!tg) return;
  try {
    tg.ready(); tg.expand();
    tg.setHeaderColor('#0a0f1a'); tg.setBackgroundColor('#0a0f1a');
    const setH = () => document.documentElement.style.setProperty('--app-h', (tg.viewportStableHeight || window.innerHeight) + 'px');
    setH(); tg.onEvent('viewportChanged', setH);
    if (tg.themeParams && tg.themeParams.button_color) document.documentElement.style.setProperty('--accent', tg.themeParams.button_color);
  } catch (e) { /* outside Telegram or old client */ }
})();

/* =========================================================
 * Map (world-atlas TopoJSON, own SVG renderer)
 * ======================================================= */
const TOPO_URL = 'https://cdn.jsdelivr.net/npm/world-atlas@2/countries-50m.json';

function decodeArcs(topo) {
  const [sx, sy] = topo.transform.scale, [tx, ty] = topo.transform.translate;
  return topo.arcs.map(arc => {
    let x = 0, y = 0;
    return arc.map(([dx, dy]) => { x += dx; y += dy; return [x * sx + tx, y * sy + ty]; });
  });
}
function ringPoints(arcs, idx) {
  const pts = [];
  idx.forEach(i => {
    let a = i < 0 ? arcs[~i].slice().reverse() : arcs[i];
    if (pts.length) a = a.slice(1);
    pts.push(...a);
  });
  return pts;
}

const MapView = {
  svg: null, ready: false, loading: false, paths: new Map(), centers: new Map(), labels: [],
  view: { k: 1, x: 0, y: 0 },

  async load() {
    if (this.ready || this.loading) return;
    this.loading = true;
    const box = $('map');
    box.innerHTML = '<p class="map-msg">در حال بارگذاری نقشه…</p>';
    try {
      const res = await fetch(TOPO_URL);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      this.build(await res.json());
    } catch (e) {
      box.innerHTML = '<p class="map-msg">نقشه بارگذاری نشد. اتصال اینترنت را بررسی کن.<br><br><button id="map-retry" class="btn">تلاش دوباره</button></p>';
      $('map-retry').onclick = () => this.load();
    } finally { this.loading = false; }
  },

  build(topo) {
    const ns = 'http://www.w3.org/2000/svg', arcs = decodeArcs(topo);
    const byKey = new Map();
    COUNTRIES.forEach(c => c.mapNames.forEach(n => byKey.set(normEn(n), c)));
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    const landG = document.createElementNS(ns, 'g'), labelG = document.createElementNS(ns, 'g');
    this.paths.clear(); this.centers.clear(); this.labels = [];

    topo.objects.countries.geometries.forEach(geo => {
      if (geo.properties.name === 'Antarctica') return;
      const polys = geo.type === 'Polygon' ? [geo.arcs] : geo.arcs;
      let d = '', biggest = [];
      polys.forEach(poly => poly.forEach((ring, i) => {
        const pts = ringPoints(arcs, ring);
        d += 'M' + pts.map(([x, y]) => (x + 180).toFixed(2) + ' ' + (90 - y).toFixed(2)).join('L') + 'Z';
        if (i === 0 && pts.length > biggest.length) biggest = pts;
      }));
      const path = document.createElementNS(ns, 'path');
      path.setAttribute('d', d); path.setAttribute('class', 'land');
      landG.appendChild(path);

      const c = byKey.get(normEn(geo.properties.name || ''));
      if (!c || this.paths.has(c.id)) return;
      path.classList.add('playable');
      this.paths.set(c.id, path);
      const xs = biggest.map(p => p[0] + 180), ys = biggest.map(p => 90 - p[1]);
      const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
      this.centers.set(c.id, [cx, cy]);
      const t = document.createElementNS(ns, 'text');
      t.setAttribute('x', cx); t.setAttribute('y', cy); t.setAttribute('class', 'label');
      t.textContent = c.nameFa; t.dataset.id = c.id;
      labelG.appendChild(t); this.labels.push(t);
    });

    svg.append(landG, labelG);
    this.svg = svg; this.landG = landG;
    $('map').innerHTML = ''; $('map').appendChild(svg);
    this.bindGestures();
    this.ready = true;
    this.select(gameState.selectedCountry);
  },

  // v0.9.2: the rivals of the PLAYER's country are orange (same list as the country page: Rivals.of); the player's own country keeps the selected colour
  // v0.10: relation colours relative to the PIVOT country (the player's country, or the one shown from the diplomacy menu).
  // war > enemy (relation <= -50) > rival (orange, from RIVALS) > ally > friend. The class "rival" always marks the rivals of the pivot.
  pivot: null,
  paintRivals() {
    if (!this.ready || typeof gameState === 'undefined' || !gameState.selectedCountry) return;
    const me = this.pivot || gameState.selectedCountry, set = new Set(Rivals.of(me)), ok = typeof Dip !== 'undefined' && gameState.dip;
    const allies = ok ? new Set(Dip.alliesOf(me)) : new Set();
    this.paths.forEach((p, cid) => {
      const self = cid === me; let cls = '';
      if (!self && ok) { const r = Dip.rel(me, cid); cls = Dip.atWar(me, cid) ? 'war' : r <= -50 ? 'enemy' : set.has(cid) ? '' : allies.has(cid) || r >= 80 ? 'ally' : r >= 50 ? 'friend' : ''; }
      p.classList.toggle('rival', set.has(cid) && !self);
      ['war', 'enemy', 'ally', 'friend'].forEach(k => p.classList.toggle('rel-' + k, cls === k));
    });
    const lg = document.getElementById('map-legend');
    if (lg) lg.innerHTML = [['ally', 'متحد'], ['friend', 'دوست'], ['neutral', 'خنثی'], ['rival', 'رقیب'], ['enemy', 'دشمن'], ['war', 'در جنگ']].map(x => `<span class="lg lg-${x[0]}"><i></i>${x[1]}</span>`).join('') + (this.pivot && this.pivot !== gameState.selectedCountry ? `<span class="lg-pv">نسبت به ${Dip.name(this.pivot)}</span>` : '');
  },
  select(id) {
    if (!this.ready) return;
    this.paintRivals();
    this.paths.forEach((p, cid) => p.classList.toggle('selected', cid === id));
    const p = this.paths.get(id);
    if (p) this.landG.appendChild(p);
    const c = this.centers.get(id);
    this.view = c ? { k: 3, x: c[0] - 60, y: c[1] - 30 } : { k: 1, x: 0, y: 0 };
    this.clamp(); this.apply();
  },

  clamp() {
    const v = this.view, w = 360 / v.k, hh = 180 / v.k;
    v.x = clamp(v.x, -w / 2, 360 - w / 2);
    v.y = clamp(v.y, -hh / 2, 180 - hh / 2);
  },

  apply() {
    if (!this.svg) return;
    const v = this.view;
    this.svg.setAttribute('viewBox', `${v.x} ${v.y} ${360 / v.k} ${180 / v.k}`);
    const ctm = this.svg.getScreenCTM(), s = ctm && ctm.a ? ctm.a : 1;
    this.labels.forEach(t => {
      const sel = t.dataset.id === gameState.selectedCountry;
      t.style.fontSize = (sel ? 13 : 10) / s + 'px';
      t.style.strokeWidth = 3 / s + 'px';
      t.style.display = sel || v.k >= 4 ? '' : 'none';
    });
  },

  zoomAt(factor, cx, cy) {
    const ctm = this.svg && this.svg.getScreenCTM();
    if (!ctm) return;
    const pt = this.svg.createSVGPoint(); pt.x = cx; pt.y = cy;
    const p = pt.matrixTransform(ctm.inverse());
    const v = this.view, k = clamp(v.k * factor, 1, 16), r = v.k / k;
    v.x = p.x - (p.x - v.x) * r; v.y = p.y - (p.y - v.y) * r; v.k = k;
    this.clamp(); this.apply();
  },
  zoomCenter(factor) {
    if (!this.ready) return;
    const r = this.svg.getBoundingClientRect();
    this.zoomAt(factor, r.left + r.width / 2, r.top + r.height / 2);
  },

  bindGestures() {
    const svg = this.svg, ptrs = new Map();
    let last = 1;
    const spread = () => { const [a, b] = [...ptrs.values()]; return Math.hypot(a.x - b.x, a.y - b.y) || 1; };
    svg.addEventListener('pointerdown', e => {
      svg.setPointerCapture(e.pointerId);
      ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (ptrs.size === 2) last = spread();
    });
    svg.addEventListener('pointermove', e => {
      const prev = ptrs.get(e.pointerId);
      if (!prev) return;
      const cur = { x: e.clientX, y: e.clientY };
      if (ptrs.size === 1) {
        const s = svg.getScreenCTM().a;
        this.view.x -= (cur.x - prev.x) / s; this.view.y -= (cur.y - prev.y) / s;
        this.clamp(); this.apply(); ptrs.set(e.pointerId, cur);
      } else if (ptrs.size === 2) {
        ptrs.set(e.pointerId, cur);
        const d = spread(), [a, b] = [...ptrs.values()];
        this.zoomAt(d / last, (a.x + b.x) / 2, (a.y + b.y) / 2); last = d;
      }
    });
    const end = e => ptrs.delete(e.pointerId);
    svg.addEventListener('pointerup', end); svg.addEventListener('pointercancel', end);
    svg.addEventListener('wheel', e => { e.preventDefault(); this.zoomAt(e.deltaY < 0 ? 1.2 : 1 / 1.2, e.clientX, e.clientY); }, { passive: false });
  }
};

/* =========================================================
 * UI
 * ======================================================= */
const CONTINENTS = [['all', 'همه کشورها'], ['AS', 'آسیا'], ['EU', 'اروپا'], ['AF', 'آفریقا'],
  ['NA', 'آمریکای شمالی'], ['SA', 'آمریکای جنوبی'], ['OC', 'اقیانوسیه']];

const UI = {
  filter: { q: '', cont: 'all' }, picked: null, cards: new Map(),

  init() {
    this.buildSelect();
    $('btn-start').onclick = () => this.show('screen-select');
    $('search').oninput = e => { this.filter.q = e.target.value; this.applyFilter(); };
    $('btn-pick').onclick = () => this.openConfirm();
    $('confirm-no').onclick = () => $('modal-confirm').classList.add('hidden');
    $('confirm-yes').onclick = () => { $('modal-confirm').classList.add('hidden'); this.startGame(this.picked); };
    $('report-close').onclick = () => $('modal-report').classList.add('hidden');
    $('btn-reset').onclick = () => {
      if (!confirm('بازی فعلی پاک شود و دوباره کشور انتخاب کنی؟')) return;
      Store.clear(); location.reload();
    };
    $('zoom-in').onclick = () => MapView.zoomCenter(1.5);
    $('zoom-out').onclick = () => MapView.zoomCenter(1 / 1.5);
    $('nav').addEventListener('click', e => { const b = e.target.closest('button'); if (b) this.tab(b.dataset.tab); });
    document.querySelectorAll('.time-btn').forEach(b => b.onclick = () => this.advance(Number(b.dataset.months)));
    const lv = $('live-news'); if (lv) lv.onclick = () => { if (typeof LiveUI !== 'undefined' && LiveUI.dragged) return; this.tab('news'); };
    window.addEventListener('resize', () => MapView.apply());
    RankUI.init();

    if (Store.load()) this.enterGame(); // restore saved game
    else if (Store.corrupt) EcoUI.toast('خزانه‌ی این Save به‌خاطر باگ نسخه‌ی قبل خراب شده (مقدار نامعتبر) و مقدار قبلی آن قابل بازیابی مطمئن نیست؛ برای جلوگیری از بازنویسی اشتباه، بارگذاری نشد.', '⚠️ Save خراب', 9000);
  },

  show(id) {
    document.querySelectorAll('.screen').forEach(s => s.classList.toggle('active', s.id === id));
    window.scrollTo(0, 0);
  },

  /* ----- selection screen ----- */
  buildSelect() {
    const chips = $('chips');
    CONTINENTS.forEach(([key, label]) => {
      const b = h('button', 'chip' + (key === 'all' ? ' active' : ''), label);
      b.dataset.cont = key;
      b.onclick = () => {
        this.filter.cont = key;
        chips.querySelectorAll('.chip').forEach(x => x.classList.toggle('active', x === b));
        this.applyFilter();
      };
      chips.appendChild(b);
    });
    const grid = $('grid'), frag = document.createDocumentFragment();
    COUNTRIES.forEach(c => {
      const card = h('article', 'card');
      card.tabIndex = 0;
      card.append(flagEl(c), h('b', '', c.nameFa), h('small', '', c.nameEn),
        h('div', 'meta', c.hasData ? `👥 ${people(c.population)} · 💹 ${money(c.gdp)}${c.estimated ? ' (تخمینی)' : ''}` : 'داده اقتصادی تکمیل نشده'));
      card._search = normFa(c.nameFa) + '|' + normEn(c.nameEn) + '|' + c.id + '|' + normFa(c.nameEn);
      card.onclick = () => this.pick(c.id);
      card.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.pick(c.id); } };
      this.cards.set(c.id, card); frag.appendChild(card);
    });
    grid.appendChild(frag);
    this.applyFilter();
  },

  applyFilter() {
    const qFa = normFa(this.filter.q), qEn = normEn(this.filter.q);
    let n = 0;
    COUNTRIES.forEach(c => {
      const card = this.cards.get(c.id);
      const okCont = this.filter.cont === 'all' || c.continent === this.filter.cont;
      const okQ = !qFa || card._search.includes(qFa) || (qEn && card._search.includes(qEn));
      card.hidden = !(okCont && okQ);
      if (!card.hidden) n++;
    });
    $('shown-count').textContent = fa(n, 0);
    $('empty').hidden = n > 0;
  },

  pick(id) {
    this.picked = id;
    this.cards.forEach((card, cid) => card.classList.toggle('selected', cid === id));
    const c = COUNTRIES.find(x => x.id === id), info = $('pick-info');
    info.innerHTML = '';
    info.append(flagEl(c), h('span', '', c.nameFa));
    $('pick-bar').hidden = false;
  },

  openConfirm() {
    const c = COUNTRIES.find(x => x.id === this.picked);
    if (!c) return;
    const f = $('confirm-flag'); f.innerHTML = ''; f.appendChild(flagEl(c));
    $('confirm-title').textContent = `مدیریت ${c.nameFa} را قبول می‌کنی؟`;
    $('confirm-text').textContent = c.hasData
      ? `پایتخت: ${c.capital} · جمعیت ${people(c.population)} · GDP ${money(c.gdp)}`
      : `پایتخت: ${c.capital} · داده‌های اقتصادی این کشور هنوز تکمیل نشده است.`;
    $('modal-confirm').classList.remove('hidden');
  },

  /* ----- game ----- */
  startGame(id) {
    const base = COUNTRIES.find(c => c.id === id);
    Object.assign(gameState, {
      selectedCountry: id, gameDate: new Date(START_DATE + 'T00:00:00Z'),
      countries: { [id]: { ...base } }, treasury: Sim.initialTreasury(base), news: [], prev: null, eco: Economy.init(base), world: World.init(id), prevRanks: null, market: null, mil: null, dip: null, strat: null, live: null
    });
    Military.gsEnsure(gameState); Dip.ensure(gameState);
    gameState.market = Market.create(gameState);
    Live.ensure(gameState);
    Sim.addNews(`${base.nameFa} وارد دوره‌ی جدیدی از مدیریت شد.`);
    if (base.hasData) Sim.addNews(`اقتصاد ${base.nameFa} سال را با رشد ${pct(base.economicGrowth)} آغاز می‌کند.`);
    Store.save();
    this.enterGame();
  },

  enterGame() {
    this.show('screen-game');
    this.tab('home');
    this.renderAll();
  },

  tab(name) {
    document.querySelectorAll('.panel').forEach(p => p.classList.toggle('active', p.id === 'tab-' + name));
    document.querySelectorAll('#nav button').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
    window.scrollTo(0, 0);
    if (name === 'war' && typeof MilUI !== 'undefined') MilUI.render();
    if (name === 'home' && typeof MilUI !== 'undefined') MilUI.renderTime();
    if (name === 'market' && typeof MarketUI !== 'undefined') MarketUI.render();
    if (name === 'diplomacy' && typeof DipUI !== 'undefined') DipUI.render();
    if (name === 'map') { MapView.load(); MapView.select(MapView.pivot || gameState.selectedCountry); }
    if (name !== 'map' && name !== 'diplomacy') MapView.pivot = null;
  },

  renderAll() {
    const c = currentCountry();
    $('top-date').textContent = dateText(gameState.gameDate);
    $('time-date').textContent = 'تاریخ فعلی بازی: ' + dateText(gameState.gameDate);
    const f = $('hero-flag'); f.innerHTML = ''; f.appendChild(flagEl(c));
    $('hero-name').textContent = c.nameFa;
    $('hero-capital').textContent = 'پایتخت: ' + c.capital;
    const [txt, cls] = Sim.status(c), st = $('hero-status');
    st.textContent = txt; st.className = 'status ' + cls;
    $('data-note').hidden = c.hasData;

    const eco = gameState.eco && gameState.eco.enabled ? Economy.refresh(c, Economy.ensure(gameState.eco, c)) : null;   // derived values always recomputed from the current state
    const stat = (icon, label, value, extra, cls) =>
      `<div class="stat ${cls || ''}"><i>${icon}</i><span>${label}</span><b>${value}</b>${extra ? `<em>${extra}</em>` : ''}</div>`;
    $('stats').innerHTML =
      stat('👥', 'جمعیت', people(c.population)) +
      stat('🏭', 'GDP', money(c.gdp), 'داده واقعی') +
      stat('💵', 'GDP سرانه', c.gdpPerCapita == null ? 'نامشخص' : '$' + fa(c.gdpPerCapita, 0)) +
      stat('📈', 'رشد اقتصادی', pct(c.economicGrowth)) +
      stat('🔥', 'تورم', pct(c.inflation)) +
      stat('🧑‍💼', 'بیکاری', pct(c.unemployment)) +
      stat('🏛️', 'خزانه دولت', money(gameState.treasury), '', 'gold') +
      stat('🙂', 'رضایت مردم', eco ? fa(eco.satisfaction, 0) + ' از ۱۰۰' : 'نامشخص') +
      (eco && eco.cb ? (i => stat('💱', 'ارزش پول ملی', `<span style="color:${i.color}">${fa(i.score, 0)}</span> از ۳۰۰`, i.text, 'fx-' + i.colorKey))(CentralBank.info({ eco, c, t: gameState.treasury })) : '') +
      this.welfareCard(c, eco);
    this.renderBuildings(eco);

    this.renderEconomy(c);
    if (typeof MarketUI !== 'undefined') MarketUI.render();
    if (typeof MilUI !== 'undefined') { MilUI.render(); MilUI.renderTime(); }
    if (typeof RankUI !== 'undefined') RankUI.refresh();
    this.renderNews();
    if (typeof LiveUI !== 'undefined') LiveUI.render();   // status text, changes of the period, live news: all read the live state
    if (typeof GovUI !== 'undefined') GovUI.renderCard();   // v0.11: support / social state (one card)
    this.renderMapInfo(c);
    this.renderRivals(c);
    if (typeof DipUI !== 'undefined') { DipUI.renderSpyHome(); if ($('tab-diplomacy') && $('tab-diplomacy').classList.contains('active')) DipUI.render(); }
  },

  // v0.9.2: rivals of the player's country, from RIVALS (data/rivals-data.js): [flag] name … GDP. No rival → a plain sentence, no empty card.
  renderRivals(c) {
    const box = $('rivals'); if (!box) return;
    const ids = Rivals.of(c.id).filter(id => COUNTRIES.some(x => x.id === id));
    box.innerHTML = '<h3>⚔️ رقبا</h3>';
    if (!ids.length) { box.append(h('p', 'muted', 'رقیب مشخصی وجود ندارد')); return; }
    ids.forEach(id => {
      const rc = COUNTRIES.find(x => x.id === id), n = Rivals.node(id), gdp = n && n.c ? n.c.gdp : rc.gdp;
      const row = h('div', 'riv-row'), left = h('span', 'riv-n'); left.append(flagEl(rc), h('b', '', rc.nameFa));
      row.append(left, h('b', 'riv-gdp', gdp == null ? 'نامشخص' : money(gdp))); box.append(row);
    });
  },

  renderEconomy(c) { EcoUI.render(c); },

  indicatorsHtml(c) {
    const kv = (label, val, sub, chg = '') => `<div class="kv"><span>${label}${sub ? `<small>${sub}</small>` : ''}</span><b>${val}</b>${chg}</div>`;
    const sub = () => '';   // sources are not shown to the player
    // Change vs the last recorded period. kind 'rel' = relative %, 'pp' = percentage points. Nothing is shown if it cannot be computed.
    const chg = (key, kind, upGood, dig = 1) => {
      const p = gameState.prev;
      if (!p) return '';
      const now = key === 'treasury' ? gameState.treasury : c[key], old = p[key];
      if (now == null || old == null || (kind === 'rel' && !old)) return '';
      const d = kind === 'rel' ? (now / old - 1) * 100 : now - old;
      if (!isFinite(d)) return '';
      const flat = Math.abs(d) < Math.pow(10, -dig) / 2;
      const cls = flat ? '' : ((d > 0) === upGood ? 'pos' : 'neg');
      return `<div class="chg ${cls}">${flat ? fa(0, dig) + '٪' : sg(d, dig, '٪')} نسبت به دوره قبل</div>`;
    };
    return `<div class="card-box"><h3>شاخص‌های اقتصادی</h3>
        ${kv('جمعیت', people(c.population), sub('population'), chg('population', 'rel', true, 2))}${kv('GDP', money(c.gdp), sub('gdp'), chg('gdp', 'rel', true))}
        ${kv('GDP سرانه', c.gdpPerCapita == null ? 'نامشخص' : '$' + fa(c.gdpPerCapita, 0), '', chg('gdpPerCapita', 'rel', true))}
        ${kv('رشد اقتصادی', pct(c.economicGrowth), sub('economicGrowth'), chg('economicGrowth', 'pp', true))}${kv('تورم', pct(c.inflation), sub('inflation'), chg('inflation', 'pp', false))}
        ${kv('بیکاری', pct(c.unemployment), sub('unemployment'), chg('unemployment', 'pp', false))}
        ${kv('رشد سالانه جمعیت', pct(c.popGrowth, 2))}</div>`;
  },

  renderMapInfo(c) {
    const chip = $('map-chip'); chip.innerHTML = '';
    chip.append(flagEl(c), h('span', '', c.nameFa));
    MapView.paintRivals();
    const rn = Rivals.of(c.id).map(id => (COUNTRIES.find(x => x.id === id) || {}).nameFa).filter(Boolean);
    $('map-info').innerHTML = `<h3>${c.nameFa}</h3><p class="muted">پایتخت: ${c.capital} · جمعیت: ${people(c.population)} · GDP: ${money(c.gdp)}</p>` +
      (rn.length ? `<p class="riv-leg"><i></i> رقبا: ${rn.join('، ')}</p>` : '') +
      (MapView.ready && !MapView.paths.has(c.id) ? '<p class="note" style="margin-top:8px">این کشور روی نقشه‌ی فعلی شکل مستقل ندارد.</p>' : '');
  },

  WELFARE_LEVELS: [['وضعیت بسیار بحرانی', 'lv0'], ['وضعیت ضعیف و نگران‌کننده', 'lv1'], ['وضعیت متوسط رو به نامطلوب', 'lv2'], ['وضعیت خوب', 'lv3'], ['وضعیت بسیار خوب', 'lv4']],
  welfareCard(c, eco) {
    if (!eco) return '<div class="stat wide welfare"><i>🛡️</i><span>رفاه و امنیت مردم</span><b>نامشخص</b></div>';
    const w = Economy.welfare(c, eco, gameState.treasury).score, [label, cls] = this.WELFARE_LEVELS[SocietyNews.level(w)];
    return `<div class="stat wide welfare ${cls}"><i>🛡️</i><span>رفاه و امنیت مردم</span><b>${fa(w, 0)} از ۱۰۰</b>
      <div class="meter"><i style="width:${w}%"></i></div><em class="wlabel">${label}</em></div>`;
  },

  renderBuildings(eco) {
    const box = $('buildings');
    if (!eco) { box.innerHTML = ''; return; }
    const row = t => `<div class="kv"><span>${t.icon} ${t.fa}</span><b>${fa(eco.built[t.key] || 0, 0)}</b></div>`;
    box.innerHTML = '<h3>ساختمان‌های کشور</h3>' + PROJECT_TYPES.filter(t => !t.war).map(row).join('')
      + '<div class="res-sec">ساختمان‌های جنگی</div>' + PROJECT_TYPES.filter(t => t.war && !t.hidden).map(row).join('');
  },

  // One story about everyday life per time step, chosen from the change in welfare (numbers never appear in the text)
  societyNews(c, cur, t, start, months) {
    const eco = gameState.eco;
    if (!eco.enabled || !start) return;
    const prev = eco.previousWelfare ?? start.score, now = Economy.welfare(cur, eco, t);
    const prevFactors = eco.factorSnap || Object.fromEntries(start.factors.map(f => [f.key, f.score]));
    const cls = SocietyNews.classify(prev, now.score, months);
    const story = SocietyNews.pick(prev, now.score, { months, topic: SocietyNews.topic(prevFactors, now.factors, cls.direction), counter: eco.newsCounter, lastId: eco.lastNewsId });
    Sim.addNews(story.text, story.title);
    eco.previousWelfare = now.score; eco.factorSnap = Object.fromEntries(now.factors.map(f => [f.key, f.score]));
    eco.newsCounter++; eco.lastNewsId = story.id;
    Store.save();
  },

  renderNews() {
    if (typeof LiveUI !== 'undefined') return LiveUI.renderNews();   // v0.10.5: category cards + filtered list
    const ul = $('news-list'); ul.innerHTML = '';
    gameState.news.forEach(n => {
      const li = h('li', n.lvl >= 3 ? 'lv3' : n.lvl === 2 ? 'lv2' : ''); li.append(h('small', '', dateText(new Date(n.date))));
      if (n.title) li.append(h('b', '', n.title), h('br'));
      li.append(n.text);
      ul.appendChild(li);
    });
  },

  advance(months) {
    if (!ECON.timeOptions.includes(months)) return;
    if (gameState.over) { if (typeof GovUI !== 'undefined') GovUI.showOver(); return; }     // v0.11: the government has fallen; the game is over
    if (gameState.mil && gameState.mil.strikes && gameState.mil.strikes.length) { EcoUI.toast('تا پایان عملیات موشکی، فقط گذر زمان عملیات (دقیقه‌ای) ممکن است.', '🚀 عملیات فعال'); return; }
    const landed = Military.pass(gameState, 1e9, (t, title, meta) => Sim.addNews(t, title, meta));   // missiles in flight reach their targets before the economy moves on
    const c = currentCountry(), tBefore = gameState.treasury;
    Live.ensure(gameState); Live.periodStart(gameState);          // v0.10.4: state of all 195 countries before this Time Advance (for «what changed»)
    const eco = Economy.ensure(gameState.eco || (gameState.eco = Economy.init(c)), c), debtBefore = eco.debt;
    if (!gameState.market) gameState.market = Market.create(gameState);
    const M = gameState.market, stockBefore = eco.enabled ? Stocks.value(eco, M).value : 0;
    Market.begin(M); CentralBank.begin(eco); const fxBefore = eco.cb ? eco.cb.score : CB.start;
    const startWelfare = eco.enabled ? Economy.welfare(c, eco, tBefore) : null;   // before the time step
    const prevRanks = Ranking.snapshot();                                          // ranks before this time step
    const treasuryStart = tBefore == null ? null : tBefore + eco.pendingSpend;    // before the construction paid since the last step
    // The engine always runs in steps of ECON.stepMonths, so 2 / 6 / 12 months share exactly the same logic
    const events = [];
    let cur = c, t = tBefore, dividends = 0;
    const marketNews = [];
    for (let i = 0; i < months / ECON.stepMonths; i++) {
      const st = Economy.step(cur, eco, t, ECON.stepMonths);
      cur = Sim.advance(cur, st.treasury, ECON.stepMonths, st.policy).after;
      t = st.treasury;
      const cbn = { isPlayer: true, id: gameState.selectedCountry, c: cur, eco, t };      // v0.8 central bank of the player: after the budget, before the markets
      CentralBank.step(cbn, ECON.stepMonths); t = cbn.t;
      if (eco.enabled && typeof Gov !== 'undefined') { const gn = { isPlayer: true, id: gameState.selectedCountry, c: cur, eco, t }; Gov.step(gn, ECON.stepMonths); t = gn.t; cur = gn.c; }   // v0.11: after the economy and the budget of the step
      World.stepAll(gameState.world, ECON.stepMonths);          // the other 194 countries live the same months (NPC building, petrochemicals, debt repayment)
      // Global market of this step: NPC trades → commodity prices → share prices → dividends (the player's dividends enter the treasury here)
      const pn = { isPlayer: true, id: gameState.selectedCountry, c: cur, eco, t };
      const mk = Market.step(M, [pn, ...Object.values(gameState.world)], { months: ECON.stepMonths, date: new Date(gameState.gameDate) });
      if (!Number.isFinite(pn.t)) { console.error('Market.step produced an invalid treasury; step value kept', pn.t); pn.t = t; }   // v0.11.2 safety net: never let a market value into the treasury
      t = pn.t; mk.events.forEach(e => marketNews.push(e)); dividends += mk.dividends;
      gameState.gameDate.setUTCMonth(gameState.gameDate.getUTCMonth() + ECON.stepMonths);
      // v0.10 diplomacy of this step (contracts, intelligence, war, sanction effects, NPC decisions): the player's live values are synced in and out
      gameState.treasury = t; gameState.countries[gameState.selectedCountry] = cur;
      try { Dip.step(ECON.stepMonths); } catch (err) { console.error('Dip.step', err); }
      t = gameState.treasury; cur = gameState.countries[gameState.selectedCountry];
      Live.afterStep(gameState, M);                                 // v0.10.3: war damage → markets, market / economy crises → news (reads the finished step, never changes it)
      st.events.forEach(e => { if (!events.includes(e)) events.push(e); });   // one headline per event, not one per step
    }
    CentralBank.drain().forEach(e => events.push(e));
    events.forEach(e => Sim.addNews(e));
    marketNews.forEach(e => Sim.addNews(e));
    Market.end(M);
    const rows = Sim.report(c, cur, tBefore, t);
    if (eco.enabled && debtBefore > 0) rows.push({ label: 'بدهی', from: money(debtBefore), to: money(eco.debt),
      delta: sg((eco.debt / debtBefore - 1) * 100, 1, '٪'), cls: eco.debt > debtBefore + 1e-9 ? 'neg' : eco.debt < debtBefore - 1e-9 ? 'pos' : '' });
    if (eco.enabled && eco.cb) rows.push({ label: 'ارزش پول ملی (از ۳۰۰)', from: fa(fxBefore, 0), to: fa(eco.cb.score, 0), delta: sg(eco.cb.score - fxBefore, 0, ''), cls: eco.cb.score > fxBefore + 0.5 ? 'pos' : eco.cb.score < fxBefore - 0.5 ? 'neg' : '' });
    if (eco.enabled) {
      const sv = Stocks.value(eco, M);
      if (stockBefore > 0 || sv.value > 0) rows.push({ label: 'ارزش دارایی سهامی', from: money(stockBefore), to: money(sv.value), delta: sg(stockBefore > 0 ? (sv.value / stockBefore - 1) * 100 : 0, 1, '٪'), cls: sv.value > stockBefore + 1e-9 ? 'pos' : sv.value < stockBefore - 1e-9 ? 'neg' : '' });
      if (dividends > 0) rows.push({ label: 'سود سهام دریافتی', from: '—', to: money(dividends), delta: '+' + money(dividends), cls: 'pos' });
    }
    gameState.prev = { ...c, treasury: tBefore };
    gameState.countries[gameState.selectedCountry] = cur;
    gameState.treasury = t;
    eco.lastAdvance = { months, treasuryBefore: treasuryStart, treasuryAfter: t };
    Sim.headlines(c, cur, tBefore, t).forEach(e => Sim.addNews(e));
    this.societyNews(c, cur, t, startWelfare, months);
    Economy.refresh(cur, eco);
    Stocks.revalue(eco, M);
    Live.periodEnd(gameState);                                    // v0.10.4: ...and after it: World.stepAll, markets, diplomacy and the player are all finished here
    gameState.prevRanks = prevRanks;
    Store.save();
    this.renderAll();
    if (gameState.over && typeof GovUI !== 'undefined') { GovUI.showOver(); return; }
    RankUI.refresh();
    this.showReport(months, rows);
    if (landed.length && typeof MilUI !== 'undefined') MilUI.showReports(landed);
  },

  showReport(months, rows) {
    const label = { 2: 'دو ماه', 6: 'شش ماه', 12: 'یک سال' }[months];
    $('report-title').textContent = `گزارش ${label} گذشته`;
    $('report-rows').innerHTML = rows.length
      ? rows.map(r => `<div class="rrow"><div><span>${r.label}</span><b class="d ${r.cls}">${r.delta}</b></div><small>${r.from} ← ${r.to}</small></div>`).join('')
      : '<p class="muted" style="text-align:center">داده‌ای برای محاسبه تغییرات وجود ندارد.</p>';
    $('modal-report').classList.remove('hidden');
  }
};

if (typeof document !== 'undefined') UI.init();
