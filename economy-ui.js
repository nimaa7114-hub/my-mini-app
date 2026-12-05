'use strict';
/* Economy menu UI (budget, taxes, industry, construction). Loaded before script.js; uses its helpers at call time. */
const EcoUI = {
  sec: 'budget', repayPct: 25,
  SECTIONS: [['budget', '💰 بودجه و خزانه'], ['tax', '🧾 مالیات'], ['industry', '🏭 صنایع و تولید'], ['build', '🏗 ساخت‌وساز']],
  TAX: {
    citizen: { fa: 'مالیات شهروندان', hint: 'درآمد دولت را بالا می‌برد، اما مصرف، رضایت و رشد را کم می‌کند.' },
    corporate: { fa: 'مالیات شرکت‌ها', hint: 'روی سرمایه‌گذاری، تولید و رشد GDP بیشترین اثر را دارد.' },
    import: { fa: 'مالیات واردات / گمرک', hint: 'واردات را کم و صنایع داخلی را قوی‌تر می‌کند، اما هزینه تولید و تورم را بالا می‌برد.' }
  },

  render(c) {
    const box = $('tab-economy');
    Economy.refresh(c, gameState.eco);
    const tabs = this.SECTIONS.map(([k, l]) => `<button class="chip ${k === this.sec ? 'active' : ''}" data-sec="${k}">${l}</button>`).join('');
    let body = '';
    if (gameState.eco) Economy.ensure(gameState.eco, c);
    if (!gameState.eco || !gameState.eco.enabled) {
      body = '<div class="note">اطلاعات اقتصادی این کشور کامل نیست؛ بخش اقتصاد برای آن فعال نیست.</div>';
    } else body = this[this.sec](c, gameState.eco);
    box.innerHTML = `<div class="chips eco-tabs">${tabs}</div>${body}${this.sec === 'budget' ? UI.indicatorsHtml(c) : ''}`;
    this.bind(box, c);
  },

  bind(box, c) {
    if (this.sec === 'bank' && typeof BankUI !== 'undefined') BankUI.bind(box, c);
    box.querySelectorAll('[data-sec]').forEach(b => b.onclick = () => { this.sec = b.dataset.sec; this.render(c); });
    box.querySelectorAll('.tax-card').forEach(card => {
      const kind = card.dataset.kind, slider = card.querySelector('input'), prev = card.querySelector('.tax-prev');
      const update = () => { card.querySelector('.tax-val').textContent = fa(slider.value, 0) + '٪'; prev.innerHTML = this.taxPreview(kind, Number(slider.value), c); };
      slider.oninput = update; update();
      card.querySelector('.apply').onclick = () => {
        gameState.eco.taxes[kind] = Number(slider.value);
        Economy.refresh(c, gameState.eco); Store.save(); this.toast('نرخ مالیات جدید اعمال شد.'); UI.renderAll();
      };
    });
    const slider = box.querySelector('#repay-pct');
    if (slider) {
      const eco = gameState.eco, upd = () => {
        this.repayPct = Number(slider.value);
        const amount = eco.debt * this.repayPct / 100;
        box.querySelector('#repay-pct-v').textContent = fa(this.repayPct, 0) + '%';
        box.querySelector('#repay-amt').textContent = money(amount);
        box.querySelector('#repay-hint').textContent = amount > gameState.treasury + 1e-9 ? 'خزانه کافی نیست.' : '';
      };
      slider.oninput = upd; upd();
      box.querySelector('#repay-go').onclick = () => {
        const r = Economy.repayDebt(eco, gameState.treasury, this.repayPct);
        this.toast(r.ok ? `${money(r.paid)} از بدهی پرداخت شد.` : r.msg);
        if (r.ok) { gameState.treasury = r.treasury; Store.save(); UI.renderAll(); }
      };
    }
    box.querySelectorAll('[data-go]').forEach(b => b.onclick = () => { UI.tab('market'); MarketUI.go(b.dataset.go); });
    box.querySelectorAll('.build').forEach(b => b.onclick = () => {
      const r = Economy.startProject(c, gameState.eco, gameState.treasury, b.dataset.type);
      if (r.reason === 'capacity') this.toast(`${ECON.maxProjects} پروژه در حال ساخت هستند. برای شروع پروژه جدید، ابتدا باید یکی از پروژه‌های فعلی تکمیل شود.`, '🏗️ ظرفیت ساخت تکمیل است', 5000);
      else this.toast(r.msg);
      if (r.ok) { gameState.treasury = r.treasury; Store.save(); UI.renderAll(); }
    });
  },

  toast(text, title, ms = 2600) {
    const t = h('div', 'toast');
    if (title) t.append(h('b', '', title), h('br'));
    t.append(text); document.body.appendChild(t);
    setTimeout(() => t.remove(), ms);
  },
  // Reserve adequacy in plain words
  years(y) { return y == null ? '—' : y < 1 ? 'کمتر از ۱ سال' : y >= 200 ? 'بیش از ۲۰۰ سال' : `حدود ${fa(Math.round(y), 0)} سال`; },
  // Effect lines of a building, computed from the numbers in PROJECT_TYPES
  effects(t) {
    const f = t.fx, L = [], res = k => RESOURCES.find(r => r.key === k).fa;
    if (f.storage) { const d0 = ECON.baseUnits * f.storage; L.push(`ظرفیت انبار هر منبع +${fa(d0, 2)} واحد (برای همه‌ی ${fa(RESOURCES.length, 0)} منبع)`); }
    if (f.cap) L.push(`ظرفیت ${res(f.cap.res)} +${fa(f.cap.units, 0)} واحد`);
    if (f.value) L.push(`ارزش صادرات ${res(f.value.res)} +${fa(f.value.pct, 0)}٪`);
    if (f.growth) L.push(`رشد GDP +${fa(f.growth, 2)}٪`);
    if (f.productivity) L.push(`بهره‌وری اقتصادی +${fa(f.productivity, 1)}٪`);
    if (f.jobs) L.push(`بیکاری −${fa(f.jobs, 2)}٪`);
    if (f.satOnce) L.push(`رضایت مردم +${fa(f.satOnce, 1)} (یک‌باره)`);
    if (f.oilUse) L.push(`مصرف نفت ${fa(f.oilUse, 1)} واحد / ۶ ماه`);
    if (f.note) L.push(f.note);
    return L;
  },

  /* ----- 1. Budget & treasury ----- */
  budget(c, eco) {
    const M = gameState.market, sv = M ? Stocks.value(eco, M) : null;
    const b = Economy.estimate(c, eco, ECON.budgetMonths, { dividends: sv ? sv.annualDividend * ECON.budgetMonths / 12 : 0 }), per = this.periodLabel(b.months);   // always live, and computed for exactly the period named in the labels
    const last = eco.lastAdvance || eco.lastBudget, before = last && last.treasuryBefore, change = before > 0 && last.treasuryAfter != null ? (last.treasuryAfter / before - 1) * 100 : null;
    const chgHtml = change == null ? '' : `<div class="chg ${Math.abs(change) < 0.05 ? '' : change > 0 ? 'pos' : 'neg'}">${sg(change, 1, '٪')} نسبت به دوره قبل</div>`;
    const bal = b.balance, deficit = bal < 0, x = b.expenses;
    const parts = [['citizen', 'شهروندان', '#3dd6c6'], ['corporate', 'شرکت‌ها', '#2aa6d9'], ['import', 'گمرک', '#8b7cf6'], ['export', 'منابع', '#f2b84b'], ['state', 'ارگان‌های دولتی', '#34d399'], ['dividend', 'سود سهام', '#e879f9'], ['other', 'سایر', '#8393ad']];
    const bar = parts.map(([k, , col]) => `<i style="width:${((b[k] || 0) / b.revenue * 100).toFixed(1)}%;background:${col}"></i>`).join('');
    const row = (l, v, cls = '') => `<div class="flow-row ${cls}"><span>${l}</span><b>${money(v)}</b></div>`;
    const income = row('درآمد مالیاتی', b.tax) + row('مالیات شهروندان', b.citizen, 'sub') + row('مالیات شرکت‌ها', b.corporate, 'sub') + row('گمرک و واردات', b.import, 'sub')
      + row('درآمد منابع', b.export) + (b.state > 0 ? row('درآمد ارگان‌های دولتی از اقتصاد کشور', b.state) : '') + (b.dividend > 0 ? row('سود سهام (Dividend)', b.dividend) : '') + row('درآمد سایر بخش‌ها', b.other) + row('مجموع درآمد دولت / ' + per, b.revenue, 'total up')
      + `<div class="flow-row"><span>سهم درآمد دولت از GDP</span><b>${pct(b.revenue / (c.gdp * b.months / 12) * 100, 1)}</b></div>`;
    const costs = row('زیرساخت', x.infrastructure) + row('خدمات عمومی', x.services) + row('سلامت عمومی', x.health ?? 0) + row('رفاه و خدمات اجتماعی', x.welfare)
      + row('نظامی', x.military) + row('بهره بدهی', x.interest) + row('سایر هزینه‌ها', x.other) + row('مجموع هزینه دولت / ' + per, b.spending, 'total down');
    const building = eco.pendingSpend > 0 ? `<p class="muted eco-note">ساخت‌وساز پرداخت‌شده تا این لحظه: ${money(eco.pendingSpend)} (یک‌بار، خارج از مجموع بالا)</p>` : '';
    const spent = (eco.milSpend || 0) + (eco.warSpend || 0), mil = spent > 0 ? `<p class="muted eco-note">هزینه نظامی و بازسازی جنگی پرداخت‌شده تا این لحظه: ${money(spent)} (یک‌بار، خارج از مجموع بالا)</p>` : '';
    const debtPct = this.repayPct, amount = eco.debt * debtPct / 100;
    return `<div class="card-box treasury-hero"><span class="muted">خزانه دولت</span><b>${money(gameState.treasury)}</b>${chgHtml}
        ${this.spark([...eco.history.map(v => v.treasury), gameState.treasury])}</div>
      <p class="muted eco-note">با نرخ‌ها و بدهی فعلی · ${per}</p>
      <div class="card-box flow"><h3>درآمد دولت</h3>${income}<div class="stackbar">${bar}</div></div>
      <div class="card-box flow"><h3>هزینه دولت</h3>${costs}</div>${building}${mil}
      <div class="stat wide ${deficit ? 'bad' : 'good'}"><span>${deficit ? 'کسری بودجه' : 'مازاد بودجه'} / ${per}</span><b>${deficit ? '−' : '+'}${money(Math.abs(bal))}</b></div>
      ${this.fiscalCard(c, eco, b)}${this.stockCard(sv)}
      <div class="card-box debt"><div class="tax-top"><h3>بدهی دولت / Debt</h3><b>${money(eco.debt)}</b></div>
        <p class="muted">${pct(eco.debt / c.gdp * 100, 0)} از GDP</p>
        <h4>بازپرداخت بدهی</h4>
        <div class="tax-top"><span class="muted">درصد</span><b id="repay-pct-v">${fa(debtPct, 0)}%</b></div>
        <input type="range" id="repay-pct" min="1" max="100" step="1" value="${debtPct}" aria-label="درصد بازپرداخت">
        <div class="kv"><span>مبلغ پرداخت</span><b id="repay-amt">${money(amount)}</b></div>
        <div id="repay-hint" class="neg-hint"></div>
        <button class="btn primary wide" id="repay-go">پرداخت بدهی</button></div>`;
  },

  // v0.13: fiscal indicators (same numbers the NPC governments decide on)
  fiscalCard(c, eco, b) {
    if (typeof Fiscal === 'undefined' || !eco.fis) return '';
    const t = gameState.treasury, M = Fiscal.metrics(c, eco, t), f = eco.fis; if (!M) return '';
    const monthly = b.spending / b.months, cov = monthly > 0 ? t / monthly : 99, st = cov < M.thr[0] ? 'pressure' : cov < M.thr[1] ? 'caution' : cov < M.thr[2] ? 'healthy' : 'strong';
    const cls = { pressure: 'neg', caution: '', healthy: 'pos', strong: 'pos' }, hc = { pressure: 'neg', caution: '', healthy: 'pos', strong: 'pos', crisis: 'neg' };
    const row = (l, v, c2 = '') => `<div class="kv"><span>${l}</span><b class="${c2}">${v}</b></div>`, y = b.months / 12, gdp = c.gdp * y;
    const resv = eco.cb ? eco.cb.reserves : 0;
    return `<div class="card-box"><div class="tax-top"><h3>شاخص‌های مالی</h3><span class="chipx ${hc[M.label]}">${Fiscal.LABEL[M.label]} · ${fa(M.health, 0)}</span></div>
      ${row('سهم درآمد دولت از GDP', pct(b.revenue / gdp * 100, 1))}${row('سهم هزینه دولت از GDP', pct(b.spending / gdp * 100, 1))}
      ${row('پوشش خزانه (Treasury Coverage)', `${fa(cov, 1)} ماه · ${Fiscal.COV[st]}`, cls[st])}
      ${row('بدهی به GDP', `${pct(eco.debt / c.gdp * 100, 0)} <small class="muted">(تحمل ≈ ${pct(M.tol * 100, 0)})</small>`, M.stress > 1 ? 'neg' : '')}
      ${row('بار بهره (سهم از درآمد)', pct(b.interest / b.revenue * 100, 1), M.burden > 0.2 ? 'neg' : '')}${row('نرخ بهره بدهی', pct(Fiscal.rate(c, eco) * 100, 1))}
      ${row('درآمد ارگان‌های دولتی', money(b.state || 0))}${row('ذخایر ارزی (Foreign Reserves)', money(resv))}
      ${f.crisis ? '<p class="neg-hint">دولت در بحران مالی است؛ بهره و فشار بر رشد و رضایت بالا رفته است.</p>' : ''}
      <p class="muted eco-note">پوشش خزانه یعنی خزانه چند ماه هزینه‌ی دولت را پوشش می‌دهد؛ آستانه‌ها با اندازه و توان مالی کشور تغییر می‌کنند.</p></div>`;
  },

  // Government share portfolio (v0.7): capital gain (unrealised, NOT in the treasury) is shown apart from dividends (real income)
  stockCard(sv) {
    if (!sv) return '';
    const eco = gameState.eco, cls = v => Math.abs(v) < 1e-9 ? '' : v > 0 ? 'pos' : 'neg', row = (l, v, c = '') => `<div class="kv"><span>${l}</span><b class="${c}">${v}</b></div>`;
    const items = sv.items.map(i => `<div class="stk-row"><div><b>${i.co.nameFa}</b><small>${i.co.sym} · ${fa(i.stake * 100, i.stake < 0.001 ? 3 : 2)}٪ از شرکت</small></div>
      <div><b>${money(i.value)}</b><small class="${cls(i.gain)}">${sg(i.pct, 1, '٪')} · ${i.gain < 0 ? '−' : '+'}${money(Math.abs(i.gain))}</small></div></div>`).join('');
    return `<div class="card-box stk"><div class="tax-top"><h3>📈 سرمایه‌گذاری در بورس</h3><button class="chip" data-go="stock">بورس ←</button></div>
      ${sv.count ? row('ارزش خرید سهام', money(sv.cost)) + row('ارزش فعلی سهام', money(sv.value)) + row('سود/زیان سرمایه‌ای (تحقق‌نیافته)', (sv.gain < 0 ? '−' : '+') + money(Math.abs(sv.gain)), cls(sv.gain))
        + row('رشد نسبت به خرید', sg(sv.pct, 1, '٪'), cls(sv.pct)) + row('مجموع دارایی سهامی', money(sv.value))
        + `<p class="muted eco-note">سود سرمایه‌ای تا فروش سهم وارد خزانه نمی‌شود.</p>` : '<p class="muted">هنوز سهامی در اختیار دولت نیست.</p>'}
      ${row('Dividend دریافتی (کل)', money(eco.fin.div), 'pos')}${row('سود/زیان تحقق‌یافته (فروش‌ها)', (eco.fin.realized < 0 ? '−' : '+') + money(Math.abs(eco.fin.realized)), cls(eco.fin.realized))}
      ${sv.count ? row('Dividend سالانه (تخمینی)', money(sv.annualDividend)) : ''}
      ${items ? `<div class="res-sec">سهام هر شرکت</div>${items}` : ''}</div>`;
  },

  // Label of a period length: 12 months = «سالانه»
  periodLabel: m => m === 12 ? 'سالانه' : `${fa(m, 0)} ماه`,

  spark(vals) {
    if (vals.length < 2) return '';
    const lo = Math.min(...vals), hi = Math.max(...vals), span = hi - lo || 1;
    const pts = vals.map((v, i) => `${(i / (vals.length - 1) * 200).toFixed(1)},${(36 - (v - lo) / span * 32).toFixed(1)}`).join(' ');
    return `<svg class="spark" viewBox="0 0 200 40" preserveAspectRatio="none"><polyline points="${pts}"/></svg>`;
  },

  /* ----- 2. Taxes ----- */
  tax(c, eco) {
    const sat = Math.round(eco.satisfaction), inv = Math.round(eco.investment);
    const cards = Object.keys(this.TAX).map(k => `<div class="card-box tax-card" data-kind="${k}">
      <div class="tax-top"><h3>${this.TAX[k].fa}</h3><span class="tax-val"></span></div>
      <p class="muted">${this.TAX[k].hint}</p>
      <input type="range" min="0" max="${ECON.taxMax[k]}" step="1" value="${eco.taxes[k]}" aria-label="${this.TAX[k].fa}">
      <div class="tax-prev"></div><button class="btn primary wide apply">اعمال نرخ</button></div>`).join('');
    return `<div class="stats"><div class="stat"><span>👥 رضایت مردم</span><b>${fa(sat, 0)} از ۱۰۰</b><div class="meter"><i style="width:${sat}%"></i></div></div>
      <div class="stat"><span>🏭 شاخص سرمایه‌گذاری</span><b>${fa(inv, 0)}</b><em>پایه: ۱۰۰</em></div></div>${cards}`;
  },

  taxPreview(kind, rate, c) {
    const eco = gameState.eco, p = Economy.previewTax(kind, rate, c, eco);
    if (rate === p.from) return `<div class="prev-head">نرخ فعلی: ${fa(p.from, 0)}٪ · تغییری انتخاب نشده</div>`;
    const sgn = (v, d, u) => Math.abs(v) < Math.pow(10, -d) / 2 ? null : sg(v, d, u);
    const rev = Math.abs(p.revenue) < 1e-9 ? null : (p.revenue > 0 ? '+' : '−') + money(Math.abs(p.revenue));
    const rows = [['💰 درآمد دولت (سالانه)', rev, p.revenue > 0], ['📈 رشد GDP', sgn(p.growth, 2, '٪'), p.growth > 0],
      ['👥 رضایت مردم', sgn(p.satisfaction, 1, ''), p.satisfaction > 0], ['👶 رشد جمعیت', sgn(p.pop, 2, '٪'), p.pop > 0],
      ['🏭 سرمایه‌گذاری شرکت‌ها', sgn(p.investment, 1, '٪'), p.investment > 0], ['🏷 فشار تورمی', sgn(p.inflation, 2, '٪'), p.inflation < 0]]
      .filter(r => r[1]).map(([l, v, good]) => `<li><span>${l}</span><b class="${good ? 'pos' : 'neg'}">${v}</b></li>`).join('');
    return `<div class="prev-head">نرخ فعلی: ${fa(p.from, 0)}٪ ← نرخ جدید: ${fa(rate, 0)}٪ (${sg(rate - p.from, 0, ' واحد درصد')})</div>
      <div class="prev-title">پیامدهای تغییر مالیات</div><ul class="prev">${rows}</ul>`;
  },

  /* ----- 3. Industry & production ----- */
  ORDER: ['oil', 'petchem', 'gas', 'iron', 'food', 'electricity'],
  industry(c, eco) {
    // v0.11.3: same numbers as before (production, consumption, export, stocks), laid out as ONE flow: produced → used → exported → stored.
    const u = v => fa(v, v >= 100 ? 0 : 1), per = ' / ۶ ماه';
    return this.ORDER.map(key => {
      const r = RESOURCES.find(x => x.key === key), s = eco.resources[key];
      const use = s.capacity > 0 ? Math.min(100, s.production / s.capacity * 100) : 0, free = Math.max(0, s.capacity - s.production);
      const critical = (key === 'electricity' || key === 'food') && s.shortage > 0.05;
      const chip = critical ? ['کمبود', 'bad'] : s.export > 0.05 ? ['مازاد صادراتی', 'good'] : s.imported > 0.05 ? ['وابسته به واردات', 'warn'] : ['متعادل', ''];
      const row = (l, v, cls = '', hint = '') => `<div class="kv ${cls}"><span>${l}</span><b>${v}</b></div>${hint ? `<div class="res-hint">${hint}</div>` : ''}`;
      const petro = s.petroUse > 0 ? s.petroUse : 0, home = Math.max(0, s.consumption - petro);          // the engine counts the plants' oil inside «consumption»: shown apart
      const stored = Math.max(0, s.production - s.consumption - s.export);                              // exactly what Economy.step moved into the stock (production − use − export)
      const storable = s.reserveCap > 0, sFree = Math.max(0, s.reserveCap - s.reserve), sUse = storable ? Math.min(100, s.reserve / s.reserveCap * 100) : 0;
      const flow = row('تولید فعلی', u(s.production) + ' واحد' + per) + `<div class="meter"><i style="width:${use}%"></i></div>`
        + row('ظرفیت تولید', u(s.capacity) + ' واحد' + per, '', `${fa(use, 0)}٪ از ظرفیت در حال استفاده است`)
        + row('مصرف داخلی', u(home) + ' واحد' + per)
        + (petro > 0 ? row(key === 'oil' ? 'مصرف پتروشیمی‌ها' : 'مصرف صنایع', u(petro) + ' واحد' + per) : '')
        + row('صادرات', u(s.export) + ' واحد' + per) + row('↳ درآمد صادرات', money(s.exportRevenue) + per, 'sub')
        + (s.imported > 0.05 ? row(critical ? 'کمبود' : 'واردات', u(s.imported) + ' واحد' + per, critical ? 'bad' : '') : '')
        + row('ظرفیت آزاد', u(free) + ' واحد' + per, '', 'ظرفیت تولیدی که هنوز استفاده نشده است.')
        + (stored > 0.005 || storable ? row('انتقال به ذخایر', u(stored) + ' واحد' + per, '', 'بخشی از مازاد تولید که برای دوره‌ی بعد ذخیره می‌شود.') : '');
      const extra = key === 'petchem' ? row('پتروشیمی‌های فعال', fa(eco.built.petchem || 0, 0)) + (eco.built.petchem ? row('تولید پتروشیمی‌ها', u(s.plantProd) + ' واحد' + per) : '') : '';
      const stock = row('ذخیره فعلی', u(s.reserve) + ' واحد')
        + (storable ? row('ظرفیت انبار', u(s.reserveCap) + ' واحد') + `<div class="meter"><i style="width:${sUse}%"></i></div>` + row('ظرفیت آزاد انبار', u(sFree) + ' واحد') : '')
        + (s.future == null ? row('منبع', 'تجدیدپذیر') : row('کفایت ذخیره', this.years(Economy.reserveYears(s))));
      return `<div class="card-box res"><div class="tax-top"><h3>${r.icon} ${r.fa}</h3><span class="chipx ${chip[1]}">${chip[0]}</span></div>
        <div class="res-sec">تولید ← مصرف ← صادرات</div>${flow}${extra}<div class="res-sec">ذخایر</div>${stock}</div>`;
    }).join('');
  },

  // Petrochemical plant: everything the player needs to decide (cost/time are shown by the common rows)
  petchemBox(c, eco) {
    const i = Economy.petchemInfo(c, eco), per = ' / ۶ ماه', row = (l, v, cls = '') => `<div class="kv"><span>${l}</span><b class="${cls}">${v}</b></div>`;
    return `<div class="petbox">${row('مصرف نفت', `${fa(i.oilUse, 1)} واحد${per} (≈ ${fa(i.oilUse / 3, 2)} در هر ۲ ماه)`)}
      ${row('ارزش نفت مصرفی', money(i.oilValue) + per)}
      ${row('تولید مواد پتروشیمی', `≈ ${fa(i.prodUnits, 1)} واحد${per}`)}
      ${row('درآمد تقریبی (ارزش تولید)', money(i.output) + per)}${row('سهم دولت از آن', money(i.govShare) + per, 'pos')}
      ${row('اثر GDP', `+${fa(i.gdpGrowth, 2)}٪ رشد سالانه ≈ ${money(i.gdpYear)} / سال`)}
      ${i.oilOk ? '' : '<div class="neg-hint">نفت مازاد کشور برای یک پتروشیمی دیگر کافی نیست؛ کارخانه بخشی از سال بیکار می‌ماند.</div>'}</div>`;
  },

  /* ----- 4. Construction ----- */
  build(c, eco) {
    const used = eco.projects.length, max = ECON.maxProjects, full = used >= max;
    const card = t => {
      const cost = Economy.projectCost(c, t, eco), poor = gameState.treasury < cost, built = eco.built[t.key] || 0;
      return `<div class="card-box proj"><div class="tax-top"><h3>${t.icon} ${t.fa}</h3></div>
        <div class="kv"><span>هزینه ساخت</span><b>${money(cost)}</b></div><div class="kv"><span>زمان ساخت</span><b>${fa(t.months, 0)} ماه</b></div>
        <div class="kv"><span>ساخته‌شده</span><b>${fa(built, 0)}</b></div>
        ${t.key === 'petchem' ? this.petchemBox(c, eco) : ''}
        ${t.fx.storage ? `<div class="kv"><span>افزایش ظرفیت تا امروز (هر منبع)</span><b>+${fa(built * ECON.baseUnits * t.fx.storage, 2)} واحد</b></div>` : ''}
        <div class="prev-title">اثر</div><ul class="fx">${this.effects(t).map(x => `<li>${x}</li>`).join('')}</ul>
        <button class="btn ${full || poor ? 'dim' : 'primary'} wide build" data-type="${t.key}">شروع ساخت</button></div>`;
    };
    const types = PROJECT_TYPES.filter(t => !t.war).map(card).join('');
    // v0.9 «ساختمان‌های جنگی»: missile silo and radar base (each can also be upgraded)
    const warCard = t => {
      const up = PROJECT_TYPES.find(x => x.upgrade === (t.key === 'radar' ? 'radar' : 'silo')), lvl = Military.upgradeLevel(eco, up.upgrade), maxed = lvl >= MIL.radar.maxLvl;
      const cost = Economy.projectCost(c, t, eco), upCost = Economy.projectCost(c, up, eco), s = Military.summary({ eco, c, id: gameState.selectedCountry, t: gameState.treasury });
      const info = t.key === 'radar' ? `<div class="kv"><span>برد شناسایی فعلی</span><b>${fa(s.radarRange, 0)} کیلومتر</b></div><div class="kv"><span>حداکثر تعداد</span><b>${fa(MIL.radar.maxBuilt, 0)}</b></div>`
        : `<div class="kv"><span>ظرفیت نگهداری</span><b>${fa(s.used, 0)} از ${fa(s.capacity, 0)} واحد</b></div><div class="kv"><span>ظرفیت هر سیلو</span><b>${fa(Military.capPerSilo(eco), 0)} واحد</b></div>`;
      return `<div class="card-box proj"><div class="tax-top"><h3>${t.icon} ${t.fa}</h3></div>
        <div class="kv"><span>هزینه ساخت</span><b>${money(cost)}</b></div><div class="kv"><span>زمان ساخت</span><b>${fa(t.months, 0)} ماه</b></div><div class="kv"><span>ساخته‌شده</span><b>${fa(eco.built[t.key] || 0, 0)}</b></div>${info}
        <div class="kv"><span>سطح ارتقا</span><b>${fa(lvl, 0)} از ${fa(MIL.radar.maxLvl, 0)}</b></div>
        <div class="prev-title">اثر</div><ul class="fx">${this.effects(t).map(x => `<li>${x}</li>`).join('')}</ul>
        <div class="bk-btns"><button class="btn ${full || poor(cost) ? 'dim' : 'primary'} build" data-type="${t.key}">شروع ساخت</button>
        <button class="btn ${full || maxed || poor(upCost) ? 'dim' : ''} build" data-type="${up.key}">${maxed ? 'حداکثر سطح' : 'ارتقا · ' + money(upCost)}</button></div></div>`;
    };
    const poor = cost => gameState.treasury < cost;
    const warTypes = `<h2>⚔️ ساختمان‌های جنگی</h2>` + PROJECT_TYPES.filter(t => t.war && !t.hidden).map(warCard).join('');
    const active = eco.projects.map(p => {
      const t = Economy.typeOf(p.type), done = (1 - p.left / p.total) * 100;
      return `<div class="card-box proj"><div class="tax-top"><h3>${t.icon} ${t.fa}</h3><span class="muted">در حال ساخت</span></div>
        <div class="meter"><i style="width:${done}%"></i></div><p class="muted">باقی‌مانده: ${fa(p.left, 0)} ماه</p></div>`;
    }).join('') || '<p class="muted eco-note">پروژه‌ی فعالی وجود ندارد.</p>';
    const slots = Array.from({ length: max }, (_, i) => `<i class="${i < used ? 'on' : ''}"></i>`).join('');
    return `<div class="stats"><div class="stat"><span>خزانه</span><b>${money(gameState.treasury)}</b></div>
      <div class="stat ${full ? 'bad' : ''}"><span>ظرفیت ساخت</span><b>${fa(used, 0)} از ${fa(max, 0)} پروژه</b></div></div>
      <div class="slots">${slots}</div>
      ${full ? `<div class="note">🏗️ ظرفیت ساخت تکمیل است. تمام ظرفیت مهندسان و نیروی کار ساخت‌وساز مشغول پروژه‌های دیگر هستند.</div>` : ''}
      <h2>پروژه‌های در حال ساخت</h2>${active}<h2>پروژه‌ی جدید</h2>${types}${warTypes}`;
  }
};
if (typeof module !== 'undefined') module.exports = { EcoUI };
