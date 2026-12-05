'use strict';
/* «بازار جهانی» menu (v0.7): home with four cards, commodity market, stock exchange (+ company page). Reads/changes the live game state only
 * through market.js (Commodity, Stocks, Market), so the player and the NPCs use the very same trading code. */
const MarketUI = {
  view: 'home', sym: null, q: '', stockFilter: 'all',

  go(view, sym) { this.view = view; this.sym = sym || null; this.render(); window.scrollTo(0, 0); },
  node: () => Market.playerNode(gameState),
  usable() { const e = gameState.eco; return !!(e && e.enabled && gameState.market); },
  chg(v, d = 1) { const c = Math.abs(v) < 0.05 ? '' : v > 0 ? 'pos' : 'neg'; return `<span class="chg-pill ${c}">${Math.abs(v) < 0.05 ? '•' : v > 0 ? '▲' : '▼'} ${fa(Math.abs(v), d)}٪</span>`; },
  // chart points = history + the live price (a trade moves the price at once)
  series(h, now) { const a = (h || []).slice(); if (!a.length || Math.abs(a[a.length - 1] - now) > 1e-9) a.push(now); if (a.length < 2) a.push(now); return a; },
  usd: (v, d = 2) => '$' + fa(v, v >= 1000 ? 0 : d),
  back(title, to = 'home') { return `<div class="mk-head"><button class="icon-btn" data-view="${to}" aria-label="بازگشت">→</button><h2>${title}</h2></div>`; },

  render() {
    const box = document.getElementById('tab-market');
    if (!box || !gameState.selectedCountry) return;
    if (!this.usable()) {
      box.innerHTML = '<div class="note">اطلاعات اقتصادی این کشور کامل نیست؛ بازار جهانی برای آن فعال نیست.</div>';
      return;
    }
    const v = this.view;
    box.innerHTML = v === 'commodity' ? this.commodity() : v === 'stock' ? this.stock() : v === 'crypto' ? this.crypto() : v === 'arms' ? ArmsUI.render() : this.home();
    this.bind(box);
    if (v === 'arms') ArmsUI.bind(box);
  },

  bind(box) {
    box.querySelectorAll('[data-view]').forEach(b => b.onclick = () => this.go(b.dataset.view));
    box.querySelectorAll('[data-page]').forEach(b => b.onclick = () => { if (!b.classList.contains('soon')) this.go(b.dataset.page); });
    box.querySelectorAll('[data-cry]').forEach(b => b.onclick = () => this.openCrypto(b.dataset.cry, b.dataset.side));
    box.querySelectorAll('[data-stk]').forEach(b => b.onclick = () => this.openStock(b.dataset.stk, b.dataset.side));
    box.querySelectorAll('[data-trade]').forEach(b => b.onclick = () => this.openTrade(b.dataset.trade, b.dataset.k));
    const q = box.querySelector('#stk-q');
    if (q) { q.oninput = e => { this.q = e.target.value; const pos = q.selectionStart; this.render(); const n = document.getElementById('stk-q'); n.focus(); n.setSelectionRange(pos, pos); }; }
    box.querySelectorAll('[data-flt]').forEach(b => b.onclick = () => { this.stockFilter = b.dataset.flt; this.render(); });
  },

  /* ---------- home ---------- */
  home() {
    const M = gameState.market, oil = M.commodity, idx = M.stock;
    const cards = MARKET_PAGES.map(p => `<button class="mk-card ${p.enabled ? '' : 'soon'}" data-page="${p.key}" ${p.enabled ? '' : 'aria-disabled="true"'}>
      <i>${p.icon}</i><b>${p.fa}</b><small>${p.desc}</small><span class="mk-tag ${p.enabled ? 'on' : ''}">${p.enabled ? 'فعال' : 'به‌زودی'}</span></button>`).join('');
    return `<div class="mk-head"><h2>🌐 بازار جهانی</h2></div>
      <p class="muted eco-note">قیمت‌ها هر دوره تغییر می‌کنند و با خرید و فروش کشورها حرکت می‌کنند.</p>
      <div class="mk-grid">${cards}</div>
      <div class="card-box mk-sum"><h3>خلاصه‌ی بازار</h3>
        <div class="kv"><span>🛢 نفت</span><b>${this.usd(Commodity.priceUsd(M, 'oil'))} ${this.chg(Commodity.change(M, 'oil'))}</b></div>
        <div class="kv"><span>⚗️ مواد پتروشیمی</span><b>${this.usd(Commodity.priceUsd(M, 'petchem'), 0)} ${this.chg(Commodity.change(M, 'petchem'))}</b></div>
        <div class="kv"><span>📈 شاخص بورس</span><b>${fa(idx.index, 1)} ${this.chg(Stocks.indexChange(idx))}</b></div></div>`;
  },

  /* ---------- commodity market ---------- */
  commodity() {
    const M = gameState.market, n = this.node(), e = n.eco;
    const cards = COMMODITIES.map(d => {
      const k = d.key, s = e.resources[k], px = Commodity.priceUsd(M, k), ch = Commodity.change(M, k), free = Math.max(0, s.reserveCap - s.reserve);
      const fill = s.reserveCap > 0 ? s.reserve / s.reserveCap * 100 : 0, val = s.reserve * Commodity.unitPrice(e, M, k);
      return `<div class="card-box cm"><div class="tax-top"><h3>${d.icon} ${d.fa}</h3><span class="cm-px"><b>${this.usd(px, d.dec)}</b> <small>${d.unit}</small></span></div>
        <div class="cm-row"><span class="muted">تغییر دوره اخیر</span>${this.chg(ch)}</div>
        ${EcoUI.spark(this.series(M.commodity.hist[k], M.commodity.idx[k]))}
        <div class="kv"><span>ذخیره فعلی</span><b>${fa(Commodity.floor2(s.reserve), 2)} واحد · ${money(val)}</b></div>
        <div class="kv"><span>ظرفیت انبار</span><b>${fa(s.reserveCap, 2)} واحد</b></div>
        <div class="meter"><i style="width:${Math.min(100, fill)}%"></i></div>
        <div class="kv"><span>ظرفیت آزاد انبار</span><b>${fa(Commodity.floor2(free), 2)} واحد</b></div>
        <div class="cm-btns"><button class="btn primary" data-trade="buy" data-k="${k}">خرید</button><button class="btn" data-trade="sell" data-k="${k}">فروش</button></div></div>`;
    }).join('');
    const log = M.commodity.trades.slice(0, 8).map(t => {
      const c = COUNTRIES.find(x => x.id === t.id), d = Commodity.def(t.k);
      return `<div class="kv"><span>${t.me ? '⭐ ' : ''}${c ? c.nameFa : t.id} · ${t.kind === 'buy' ? 'خرید' : 'فروش'} ${d.fa}</span><b>${money(t.V)}</b></div>`;
    }).join('') || '<p class="muted">هنوز معامله‌ای ثبت نشده است.</p>';
    return `${this.back('🛢 بازار کالا')}
      <p class="muted eco-note">فروش از ذخایر انبار شما انجام می‌شود: ۹۰٪ مبلغ به خزانه می‌رود و ۱۰٪ یک‌بار به GDP اضافه می‌شود. خرید فقط از خزانه کم می‌کند. معاملات بزرگ قیمت جهانی را جابه‌جا می‌کنند.</p>
      ${cards}<div class="card-box"><h3>آخرین معاملات</h3>${log}</div>`;
  },

  // Trade sheet for a commodity. Everything is in UNITS with at most 2 decimals; the money is derived from the units.
  openTrade(kind, k) {
    const M = gameState.market, d = Commodity.def(k), buy = kind === 'buy';
    const box = $('trade-box'), modal = $('modal-trade');
    const max = () => { const n = this.node(); return buy ? Commodity.maxBuyUnits(n, M, k) : Commodity.maxSellUnits(n, M, k); };
    const r0 = this.node().eco.resources[k];
    box.innerHTML = `<h2>${d.icon} ${buy ? 'خرید' : 'فروش'} ${d.fa}</h2>
      <p class="muted">قیمت جهانی: <b>${this.usd(Commodity.priceUsd(M, k), d.dec)}</b> ${d.unit}</p>
      <div class="kv"><span>${buy ? 'حداکثر قابل خرید (خزانه و ظرفیت انبار)' : 'حداکثر قابل فروش (موجودی انبار)'}</span><b id="tr-max"></b></div>
      ${buy ? `<div class="kv"><span>ظرفیت آزاد انبار</span><b>${fa(Commodity.floor2(Math.max(0, r0.reserveCap - r0.reserve)), 2)} واحد</b></div>` : `<div class="kv"><span>موجودی انبار</span><b>${fa(Commodity.floor2(r0.reserve), 2)} واحد</b></div>`}
      <input type="range" id="tr-slider" min="0" max="1000" step="1" value="0" aria-label="مقدار">
      <div class="chips tr-chips">${[10, 25, 50, 100].map(p => `<button class="chip" data-p="${p}">${p === 100 ? 'حداکثر' : fa(p, 0) + '٪'}</button>`).join('')}</div>
      <label class="tr-in"><span>مقدار (واحد، حداکثر ۲ رقم اعشار)</span><input type="number" id="tr-amt" min="0" step="0.01" inputmode="decimal" placeholder="۰"></label>
      <div id="tr-prev" class="tr-prev"></div>
      <div class="row"><button class="btn" id="tr-cancel">انصراف</button><button class="btn primary" id="tr-go">${buy ? 'تأیید خرید' : 'تأیید فروش'}</button></div>`;
    const amt = $('tr-amt'), sl = $('tr-slider'), go = $('tr-go');
    let U = 0;
    const set = u => { U = Commodity.q2(Math.max(0, Math.min(u, max()))); amt.value = U > 0 ? U.toFixed(2).replace(/\.?0+$/, '') : ''; };     // one value for slider, field, preview and the trade
    const upd = () => {
      const n = this.node(), m = max(); $('tr-max').textContent = fa(m, 2) + ' واحد';
      sl.value = m > 0 ? Math.min(1000, Math.round(U / m * 1000)) : 0;
      if (!(U > 0)) { $('tr-prev').innerHTML = '<p class="muted">مقدار را انتخاب کن.</p>'; go.disabled = true; return; }
      const q = buy ? Commodity.quoteBuyUnits(n, M, k, U) : Commodity.quoteSellUnits(n, M, k, U);
      go.disabled = !q.ok;
      if (!q.ok) { $('tr-prev').innerHTML = `<div class="neg-hint">${q.msg}</div>`; return; }
      const row = (l, v, c = '') => `<div class="kv"><span>${l}</span><b class="${c}">${v}</b></div>`;
      $('tr-prev').innerHTML = row('مقدار', fa(q.units, 2) + ' واحد') + (buy
        ? row('کسر از خزانه', '−' + money(q.V), 'neg') + row('اثر روی GDP', 'بدون تغییر')
        : row('اضافه به خزانه', '+' + money(q.treasuryDelta), 'pos') + row('اضافه به GDP (یک‌بار)', q.gdpDelta > 0 ? '+' + money(q.gdpDelta) : '—', q.gdpDelta > 0 ? 'pos' : ''))
        + row('اثر روی قیمت جهانی', (buy ? '+' : '−') + fa(q.impact * 100, 2) + '٪', buy ? 'neg' : 'pos');
    };
    amt.oninput = () => { U = Commodity.q2(Number(amt.value) || 0); upd(); };           // typed values are rounded to hundredths, never above the maximum (checked by the quote)
    amt.onchange = () => { set(Number(amt.value) || 0); upd(); };
    sl.oninput = () => { set(Commodity.floor2(max() * Number(sl.value) / 1000)); upd(); };
    box.querySelectorAll('[data-p]').forEach(b => b.onclick = () => { set(Commodity.floor2(max() * Number(b.dataset.p) / 100)); upd(); });
    $('tr-cancel').onclick = () => modal.classList.add('hidden');
    go.onclick = () => {
      const n = this.node(), o = { me: true, date: gameState.gameDate.toISOString() };
      const r = buy ? Commodity.buyUnits(n, M, k, U, o) : Commodity.sellUnits(n, M, k, U, o);
      if (!r.ok) { EcoUI.toast(r.msg); return; }
      gameState.treasury = n.t;
      if (r.news) Sim.addNews(r.news);
      Store.save(); modal.classList.add('hidden');
      EcoUI.toast(buy ? `${fa(r.units, 2)} واحد ${d.fa} خریداری شد (${money(r.V)}).` : `${fa(r.units, 2)} واحد ${d.fa} فروخته شد: خزانه +${money(r.treasuryDelta)}${r.gdpDelta > 0 ? ` · GDP +${money(r.gdpDelta)}` : ''}`, buy ? '🛒 خرید انجام شد' : '💰 فروش انجام شد', 4200);
      UI.renderAll();
    };
    upd(); modal.classList.remove('hidden');
  },
  numStr: v => v <= 0 ? '' : String(Number(v.toPrecision(6))),

  /* ---------- stock exchange: one clean card per company ---------- */
  ICONS: { chips: '🔬', hyper: '🚀', ev: '🚗', bigtech: '💻', industrial: '🏭', finance: '🏦', pharma: '💊', energy: '⛽', staples: '🛒' },
  cap: b => RankUI.short(b),
  monthName: m => new Date(Date.UTC(2026, m, 1)).toLocaleDateString('fa-IR-u-ca-gregory', { month: 'long', timeZone: 'UTC' }),
  where(co) { const c = co.country && COUNTRIES.find(x => x.id === co.country); return c ? `${c.flagEmoji} ${c.nameFa}` : (co.country ? co.country : '🇹🇼 تایوان'); },

  stock() {
    const M = gameState.market, e = gameState.eco, sv = Stocks.value(e, M), S = M.stock;
    const qEn = normEn(this.q), qFa = normFa(this.q);
    let list = Stocks.sorted(M);
    if (this.stockFilter === 'mine') list = list.filter(c => e.stocks[c.sym]);
    if (this.q) list = list.filter(c => normEn(c.nameEn).includes(qEn) || normEn(c.sym).includes(qEn) || normFa(c.nameFa).includes(qFa));
    const cls = v => Math.abs(v) < 1e-9 ? '' : v > 0 ? 'pos' : 'neg';
    const cards = list.map(c => this.card(c, e, M)).join('') || '<p class="muted" style="text-align:center;padding:20px">شرکتی پیدا نشد.</p>';
    return `${this.back('📈 بورس')}
      <div class="card-box stk-sum"><div class="kv"><span>شاخص بازار</span><b>${fa(S.index, 1)} ${this.chg(Stocks.indexChange(S))}</b></div>
        <div class="kv"><span>ارزش سهام شما</span><b>${money(sv.value)} <span class="${cls(sv.gain)}">(${sg(sv.pct, 1, '٪')})</span></b></div></div>
      <div class="stk-tools"><input id="stk-q" type="search" placeholder="Search company or ticker…" value="${this.q.replace(/"/g, '')}" autocomplete="off">
        <button class="chip ${this.stockFilter === 'all' ? 'active' : ''}" data-flt="all">همه</button><button class="chip ${this.stockFilter === 'mine' ? 'active' : ''}" data-flt="mine">سهام من</button></div>
      <div class="stk-list">${cards}</div>`;
  },

  card(c, e, M) {
    const h = e.stocks[c.sym], ch = Stocks.change(c), pos = Stocks.position(h, c), value = pos.value, gain = pos.gain, gp = pos.pct;
    const free = h ? Stocks.sellable(h, M.epoch) : 0, locked = h && h.sh > 0 && (free <= 1e-15 || !!Stocks.dirBlock(e, c.sym, 'sell', M.epoch));
    const own = h ? `<div class="own"><small>You own ${fa(pos.stake * 100, pos.stake < 0.001 ? 3 : 2)}%</small><b class="${gain < 0 ? 'neg' : 'pos'}">${RankUI.short(value)} (${sg(gp, 1, '%')})</b></div>` : '<div class="own"></div>';
    const div = c.dps > 0 ? `Dividend ${fa(Stocks.divYield(c) * 100, 2)}% · ${this.monthName(c.payMonth)}` : '';
    return `<div class="stk-card ${h ? 'mine' : ''}" data-sym="${c.sym}">
      <div class="top"><span class="rk">#${fa(c.rank, 0)}</span><span class="ic">${this.ICONS[c.type] || '🏢'}</span>
        <div class="nm"><b>${c.nameEn} <small>${c.sym}</small></b><small>${c.industry} · ${this.where(c)}</small></div>
        <div class="px"><b class="pr">${this.usd(c.price)}</b><small>per share</small></div>
        <div class="mc"><b>${this.cap(Stocks.mcap(c))}</b><span class="${ch < -0.05 ? 'neg' : ch > 0.05 ? 'pos' : ''}">${sg(ch, 1, '%')}</span></div></div>
      <div class="bot">${own}<div class="acts"><button class="sbtn buy" data-stk="${c.sym}" data-side="buy">BUY</button>
        ${h ? `<button class="sbtn sell" data-stk="${c.sym}" data-side="sell" ${locked ? 'disabled' : ''}>SELL${locked ? ' 🔒' : ''}</button>` : ''}</div></div>
      ${div ? `<div class="dv">${div}</div>` : ''}</div>`;
  },

  openStock(sym, side) { side === 'sell' ? this.sellPanel(sym) : this.buyPanel(sym); },

  head(co) {
    const M = gameState.market, ch = Stocks.change(co);
    return `<div class="tp-head"><h2>${co.nameEn} <small>${co.sym}</small></h2><button class="icon-btn" id="tp-x" aria-label="بستن">✕</button></div>
      <div class="tp-line"><span>${this.usd(co.price)} <small class="muted">per share</small></span><span>Market Cap ${this.cap(Stocks.mcap(co))} ${this.chg(ch)}</span></div>
      ${EcoUI.spark(this.series(co.hist, co.price))}`;
  },

  buyPanel(sym) {
    const M = gameState.market, co = M.stock.cos[sym], modal = $('modal-trade'), box = $('trade-box');
    const n0 = this.node(), max = Stocks.maxBuy(n0, M, sym, M.epoch), blk = Stocks.dirBlock(n0.eco, sym, 'buy', M.epoch), h0 = n0.eco.stocks[sym], have = h0 ? h0.sh / co.sh : 0;
    box.innerHTML = `${this.head(co)}
      <div class="tp-small"><span>خزانه موجود: <b>${money(n0.t)}</b></span><span>مالکیت فعلی: <b>${fa(have * 100, 2)}٪</b></span></div>
      ${max > 0 ? `<input type="range" id="tp-sl" min="0" max="1000" step="1" value="0" aria-label="مبلغ خرید">
      <div class="tp-amt">مبلغ خرید: <b id="tp-v">${money(0)}</b></div><div class="tp-sub" id="tp-sub">با اسلایدر مبلغ را انتخاب کن.</div><div class="tp-new" id="tp-new"></div>`
      : `<div class="neg-hint">${blk || (n0.t <= 0 ? 'خزانه خالی است.' : 'سهم قابل خریدی از این شرکت باقی نمانده است.')}</div>`}
      <button class="btn primary wide" id="tp-go" disabled>تأیید خرید</button>`;
    $('tp-x').onclick = () => modal.classList.add('hidden');
    const sl = $('tp-sl'), go = $('tp-go'); let V = 0;
    if (sl) sl.oninput = () => {
      V = max * Number(sl.value) / 1000; $('tp-v').textContent = money(V);
      if (!(V > 0)) { $('tp-sub').textContent = 'با اسلایدر مبلغ را انتخاب کن.'; $('tp-new').textContent = ''; go.disabled = true; return; }
      const q = Stocks.quoteBuy(this.node(), M, sym, V, M.epoch); go.disabled = !q.ok;
      if (!q.ok) { $('tp-sub').innerHTML = `<span class="neg">${q.msg}</span>`; return; }
      $('tp-sub').textContent = `با این مبلغ ${fa(q.shares / co.sh * 100, 2)}٪ از سهام ${co.nameEn} را به قیمت ${this.usd(q.price0)} می‌خرید (قیمت پس از خرید: ${this.usd(q.price1)}).`;
      $('tp-new').innerHTML = `مالکیت جدید: <b>${fa(q.stake * 100, 2)}٪</b>`;
    };
    go.onclick = () => {
      const n = this.node(), r = Stocks.buy(n, M, sym, V, M.epoch, { me: true, date: gameState.gameDate.toISOString() });
      if (!r.ok) { EcoUI.toast(r.msg); return; }
      gameState.treasury = n.t; if (r.news) Sim.addNews(r.news); Store.save(); modal.classList.add('hidden');
      EcoUI.toast(`${money(V)} از ${co.nameEn} خریداری شد؛ قیمت ${sg(Stocks.change(co), 1, '٪')}`, '🛒 خرید انجام شد'); UI.renderAll();
    };
    modal.classList.remove('hidden');
  },

  sellPanel(sym) {
    const M = gameState.market, co = M.stock.cos[sym], modal = $('modal-trade'), box = $('trade-box'), n0 = this.node(), h = n0.eco.stocks[sym];
    if (!h) return;
    const free = Stocks.sellable(h, M.epoch), pos = Stocks.position(h, co), value = pos.value, gp = pos.pct, blk = Stocks.dirBlock(n0.eco, sym, 'sell', M.epoch);
    if (blk) { EcoUI.toast(blk); return; }
    if (free <= 1e-15) { EcoUI.toast('🔒 سهام این دوره خریداری شده و تا دوره بعد قابل فروش نیست.'); return; }
    box.innerHTML = `${this.head(co)}
      <div class="tp-small"><span>مالکیت فعلی: <b>${fa(pos.stake * 100, 2)}٪</b></span><span>ارزش فعلی: <b>${money(value)} (${sg(gp, 1, '%')})</b></span></div>
      <div class="tp-small"><span>بهای تمام‌شده: <b>${money(pos.cost)}</b></span><span>میانگین خرید: <b>${this.usd(pos.avg)}</b></span></div>
      <input type="range" id="tp-sl" min="0" max="1000" step="1" value="0" aria-label="مقدار فروش">
      <div class="tp-amt">فروش: <b id="tp-v">۰٪ از سهام شما</b></div><div class="tp-sub" id="tp-sub">با اسلایدر مقدار فروش را انتخاب کن.</div>
      <button class="btn primary wide" id="tp-go" disabled>تأیید فروش</button>`;
    $('tp-x').onclick = () => modal.classList.add('hidden');
    const sl = $('tp-sl'), go = $('tp-go'); let sh = 0;
    sl.oninput = () => {
      sh = free * Number(sl.value) / 1000; $('tp-v').textContent = `${fa(sh / h.sh * 100, 0)}٪ از سهام شما`;
      if (!(sh > 0)) { go.disabled = true; $('tp-sub').textContent = 'با اسلایدر مقدار فروش را انتخاب کن.'; return; }
      const q = Stocks.quoteSell(this.node(), M, sym, sh, M.epoch); go.disabled = !q.ok;
      $('tp-sub').innerHTML = q.ok ? `دریافتی خزانه (به قیمت ${this.usd(q.price0)}): <b class="pos">${money(q.proceeds)}</b> · سود/زیان این بخش: <b class="${q.gain < 0 ? 'neg' : 'pos'}">${q.gain < 0 ? '−' : '+'}${money(Math.abs(q.gain))}</b><br>قیمت پس از فروش: ${this.usd(q.price1)}` : `<span class="neg">${q.msg}</span>`;
    };
    go.onclick = () => {
      const n = this.node(), r = Stocks.sell(n, M, sym, sh, M.epoch, { me: true, date: gameState.gameDate.toISOString() });
      if (!r.ok) { EcoUI.toast(r.msg); return; }
      gameState.treasury = n.t; if (r.news) Sim.addNews(r.news); Store.save(); modal.classList.add('hidden');
      EcoUI.toast(`خزانه +${money(r.proceeds)} · قیمت ${sg(Stocks.change(co), 1, '٪')}`, '💰 فروش انجام شد', 4200); UI.renderAll();
    };
    modal.classList.remove('hidden');
  }
};

/* ---------- crypto market (v0.8) ---------- */
Object.assign(MarketUI, {
  cp: v => '$' + fa(v, v >= 1000 ? 0 : v >= 1 ? 2 : v >= 0.01 ? 4 : 8),
  qty: u => u >= 1e12 ? fa(u / 1e12, 2) + 'T' : u >= 1e9 ? fa(u / 1e9, 2) + 'B' : u >= 1e6 ? fa(u / 1e6, 2) + 'M' : fa(u, u >= 100 ? 2 : u >= 1 ? 4 : 6),
  crypto() {
    const M = gameState.market, e = gameState.eco, C = M.crypto, cv = Crypto.value(e, M), R = CRYPTO.reg[C.reg];
    const cls = v => Math.abs(v) < 1e-9 ? '' : v > 0 ? 'pos' : 'neg';
    const cards = Crypto.sorted(M).map(co => this.cCard(co, e, M)).join('');
    return `${this.back('₿ کریپتو')}
      <div class="card-box stk-sum"><div class="kv"><span>شاخص بازار کریپتو</span><b>${fa(C.index, 1)} ${this.chg(Crypto.indexChange(C))}</b></div>
        <div class="kv"><span>وضعیت بازار</span><b>${R.fa}</b></div>
        <div class="kv"><span>ارزش دارایی دیجیتال شما</span><b>${money(cv.value)} <span class="${cls(cv.gain)}">(${sg(cv.pct, 1, '٪')})</span></b></div>
        ${cv.realized ? `<div class="kv"><span>سود/زیان تحقق‌یافته</span><b class="${cls(cv.realized)}">${cv.realized < 0 ? '−' : '+'}${money(Math.abs(cv.realized))}</b></div>` : ''}</div>
      <div class="stk-list">${cards}</div>
      <p class="muted eco-note">قیمت اولیه‌ی ارزها بر اساس قیمت پایان ۲۰۲۵ است؛ بعد از شروع بازی، فقط شبیه‌سازی قیمت‌ها را تعیین می‌کند. سود تحقق‌نیافته وارد خزانه نمی‌شود و فقط پس از فروش، مبلغ دریافتی به خزانه اضافه می‌شود.</p>`;
  },
  cCard(co, e, M) {
    const h = e.crypto[co.sym], ch = Crypto.change(co), p = Crypto.position(h, co), free = h ? Crypto.sellable(h, M.epoch) : 0, locked = h && h.u > 0 && free <= 0;
    const own = h ? `<div class="own"><small>You own ${this.qty(h.u)} ${co.sym}</small><b class="${p.gain < 0 ? 'neg' : 'pos'}">${RankUI.short(p.value)} (${sg(p.pct, 1, '%')})</b></div>` : '<div class="own"></div>';
    return `<div class="stk-card ${h ? 'mine' : ''}"><div class="top"><span class="rk">#${fa(co.rank, 0)}</span><span class="ic">🪙</span>
        <div class="nm"><b>${co.name} <small>${co.sym}</small></b><small>${co.kind}</small></div>
        <div class="px"><b class="pr">${this.cp(co.price)}</b><small>per coin</small></div>
        <div class="mc"><b>${RankUI.short(Crypto.mcap(co))}</b><span class="${ch < -0.05 ? 'neg' : ch > 0.05 ? 'pos' : ''}">${sg(ch, 1, '%')}</span></div></div>
      <div class="bot">${own}<div class="acts"><button class="sbtn buy" data-cry="${co.sym}" data-side="buy">BUY</button>
        ${h ? `<button class="sbtn sell" data-cry="${co.sym}" data-side="sell" ${locked ? 'disabled' : ''}>SELL${locked ? ' 🔒' : ''}</button>` : ''}</div></div></div>`;
  },
  cHead(co) {
    return `<div class="tp-head"><h2>${co.name} <small>${co.sym}</small></h2><button class="icon-btn" id="tp-x" aria-label="بستن">✕</button></div>
      <div class="tp-line"><span>${this.cp(co.price)} <small class="muted">per coin</small></span><span>Market Cap ${RankUI.short(Crypto.mcap(co))} ${this.chg(Crypto.change(co))}</span></div>${EcoUI.spark(this.series(co.hist, co.price))}`;
  },
  openCrypto(sym, side) {
    const M = gameState.market, co = M.crypto.coins[sym], modal = $('modal-trade'), box = $('trade-box'), n0 = this.node(), buy = side !== 'sell';
    const h0 = n0.eco.crypto[sym], free = h0 ? Crypto.sellable(h0, M.epoch) : 0, max = buy ? Crypto.maxBuy(n0, M, sym, M.epoch) : free;
    if (!buy && free <= 0) { EcoUI.toast('🔒 این ارز در همین دوره خریداری شده و تا دوره بعد قابل فروش نیست.'); return; }
    const blk = Crypto.dirBlock(n0.eco, sym, buy ? 'buy' : 'sell', M.epoch);
    box.innerHTML = `${this.cHead(co)}
      <div class="tp-small"><span>خزانه موجود: <b>${money(n0.t)}</b></span><span>موجودی: <b>${h0 ? this.qty(h0.u) + ' ' + sym : '—'}</b></span></div>
      ${max > 0 && !blk ? `<input type="range" id="tp-sl" min="0" max="1000" step="1" value="0" aria-label="مقدار">
      <div class="tp-amt">${buy ? 'مبلغ خرید' : 'فروش'}: <b id="tp-v">${buy ? money(0) : '۰٪ از موجودی'}</b></div><div class="tp-sub" id="tp-sub">با اسلایدر مقدار را انتخاب کن.</div>`
      : `<div class="neg-hint">${blk || (n0.t <= 0 ? 'خزانه خالی است.' : 'مقداری برای معامله وجود ندارد.')}</div>`}
      <button class="btn primary wide" id="tp-go" disabled>${buy ? 'تأیید خرید' : 'تأیید فروش'}</button>`;
    $('tp-x').onclick = () => modal.classList.add('hidden');
    const sl = $('tp-sl'), go = $('tp-go'); let V = 0, U = 0;
    if (sl) sl.oninput = () => {
      const n = this.node(), t = Number(sl.value) / 1000;
      if (buy) { V = Number(sl.value) >= 1000 ? Math.floor(max * 1e6) / 1e6 : Math.floor(max * t * 1e6) / 1e6; $('tp-v').textContent = money(V); }
      else { U = t >= 1 ? free : Crypto.q12(free * t); $('tp-v').textContent = `${fa(t * 100, 0)}٪ از موجودی`; }
      const q = buy ? (V > 0 ? Crypto.quoteBuy(n, M, sym, V, M.epoch) : null) : (U > 0 ? Crypto.quoteSell(n, M, sym, U, M.epoch) : null);
      if (!q) { go.disabled = true; $('tp-sub').textContent = 'با اسلایدر مقدار را انتخاب کن.'; return; }
      go.disabled = !q.ok;
      $('tp-sub').innerHTML = !q.ok ? `<span class="neg">${q.msg}</span>` : buy
        ? `با این مبلغ ${this.qty(q.units)} ${sym} دریافت می‌کنید. <small class="muted">(کارمزد ${fa(CRYPTO.fee * 100, 1)}٪ شامل است)</small>`
        : `دریافتی خزانه: <b class="pos">${money(q.proceeds)}</b> · سود/زیان: <b class="${q.gain < 0 ? 'neg' : 'pos'}">${q.gain < 0 ? '−' : '+'}${money(Math.abs(q.gain))}</b> <small class="muted">(کارمزد کسر شده)</small>`;
    };
    go.onclick = () => {
      const n = this.node(), o = { me: true, date: gameState.gameDate.toISOString() };
      const r = buy ? Crypto.buy(n, M, sym, V, M.epoch, o) : Crypto.sell(n, M, sym, U, M.epoch, o);
      if (!r.ok) { EcoUI.toast(r.msg); return; }
      gameState.treasury = n.t; if (r.news) Sim.addNews(r.news); Store.save(); modal.classList.add('hidden');
      EcoUI.toast(buy ? `${this.qty(r.units)} ${sym} خریداری شد.` : `خزانه +${money(r.proceeds)} · سود/زیان تحقق‌یافته ${r.gain < 0 ? '−' : '+'}${money(Math.abs(r.gain))}`, buy ? '🛒 خرید انجام شد' : '💰 فروش انجام شد', 4200);
      UI.renderAll();
    };
    modal.classList.remove('hidden');
  }
});
