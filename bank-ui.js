'use strict';
/* «بانک مرکزی 🏛» section of the Economy menu (v0.8): national currency, 0–300 index, foreign reserves card with inline buy / defend panels,
 * money printing, factor list and the currency table. All numbers come from CentralBank (bank.js); nothing is calculated here.
 * Rules shown in the UI: when buying / selling reserves only the amount and its cost are shown – never the change of the score before the deal. */
const BankUI = {
  panel: null,                       // 'buy' | 'sell' | 'print' | null (one panel open inside its own card)
  intv: null, lastIntv: null,        // v0.11.1: chosen intervention level; result of the last intervention
  node: () => ({ isPlayer: true, id: gameState.selectedCountry, c: currentCountry(), eco: gameState.eco, t: gameState.treasury }),
  scoreOf(id) { if (id === gameState.selectedCountry) return gameState.eco && gameState.eco.cb ? gameState.eco.cb.score : null; const n = gameState.world && gameState.world[id]; return n && n.eco && n.eco.cb ? n.eco.cb.score : null; },
  gdpOf(id) { if (id === gameState.selectedCountry) return currentCountry().gdp; const n = gameState.world && gameState.world[id]; return n && n.c ? n.c.gdp : 0; },
  pill(score) { const col = CentralBank.color(score); return `<span class="fx-pill" style="--c:${col.hex}">${CentralBank.state(score).text}</span>`; },
  num: v => v <= 0 ? '' : String(Number(v.toFixed(2))),

  html(c, eco) {
    const n = this.node(), b = eco.cb, info = CentralBank.info(n), cur = CentralBank.currency(c.id);
    const diff = b.score - (b.pp ?? b.score), F = CentralBank.factors(n), cover = CentralBank.coverOf(n);
    const bar = `<div class="fx-meter"><i style="width:${b.score / 3}%;background:${info.color}"></i><span style="left:50%"></span></div>`;
    const buyP = this.panel === 'buy' ? this.buyPanel(n) : '', sellP = this.panel === 'sell' ? this.sellPanel(n) : '', printP = this.panel === 'print' ? this.printPanel(n) : '';
    const maxPrint = CentralBank.maxPrint(n);
    const fl = F.filter(f => Math.abs(f.pts) >= 0.05 || f.key !== 'shocks').map(f => `<div class="kv"><span>${f.fa}</span><b class="${f.pts > 0.05 ? 'pos' : f.pts < -0.05 ? 'neg' : ''}">${f.pts > 0.05 ? '+' : f.pts < -0.05 ? '−' : ''}${fa(Math.abs(f.pts), 1)}</b></div>`).join('');
    return `<div class="card-box bank-top">
        <div class="tax-top"><h3>🏛 بانک مرکزی</h3><span class="fx-pill" style="--c:${info.color}">${info.text}</span></div>
        <div class="kv"><span>GDP کشور</span><b>${money(c.gdp)}</b></div>
        <div class="kv"><span>موجودی خزانه</span><b>${money(gameState.treasury)}</b></div>
        <div class="kv"><span>پول ملی</span><b>${cur.fa} <small class="muted">${cur.code}</small></b></div>
        <div class="kv"><span>ارزش پول ملی</span><b style="color:${info.color}">${fa(b.score, 0)} <small class="muted">از ۳۰۰</small> <small class="${diff > 0.5 ? 'pos' : diff < -0.5 ? 'neg' : 'muted'}">${Math.abs(diff) < 0.5 ? '' : sg(diff, 0, '')}</small></b></div>
        ${bar}
        <div class="kv"><span>ذخایر خارجی</span><b>${money(b.reserves)}</b></div>
        <p class="muted eco-note">ارزش پول ملی یک شاخص شبیه‌سازی‌شده‌ی بازی است، نه نرخ واقعی تبدیل ارز.</p>
      </div>
      <div class="card-box" id="bk-reserve"><h3>ذخایر خارجی</h3>
        <div class="bk-big">${money(b.reserves)}</div>
        <p class="muted eco-note">این ذخایر به‌صورت ارزهای پایدار ذخیره نگهداری می‌شوند و برای دفاع از پول ملی هنگام تضعیف آن قابل استفاده هستند.${cover > 0 ? ` (حدود ${fa(cover * 100, 1)}٪ از GDP)` : ''}</p>
        <div class="bk-btns"><button class="btn ${this.panel === 'buy' ? 'primary' : ''}" data-bk="buy">خرید ذخایر</button><button class="btn ${this.panel === 'sell' ? 'primary' : ''}" data-bk="sell">دفاع از نرخ ارز</button></div>
        ${buyP}${sellP}
      </div>
      ${this.intvCard(n, c, eco)}
      <div class="card-box" id="bk-print"><h3>چاپ پول</h3>
        <p class="muted eco-note">با چاپ پول، بخشی از بدهی دولت را به پول تبدیل کنید. این کار بدهی را کاهش می‌دهد اما باعث تضعیف دائمی ارزش پول ملی می‌شود.</p>
        <div class="kv"><span>بدهی فعلی دولت</span><b>${money(eco.debt)}</b></div>
        <div class="kv"><span>حداکثر مجاز در این دوره (۱۰٪ بدهی)</span><b>${money(maxPrint)}</b></div>
        <button class="btn ${this.panel === 'print' ? 'primary' : ''} wide" data-bk="print" ${maxPrint <= 0 ? 'disabled' : ''}>چاپ پول</button>
        ${printP}
      </div>
      <div class="card-box"><h3>عوامل مؤثر بر ارزش پول</h3>${fl}
        <div class="kv"><span>اثر ذخایر خارجی</span><b class="${cover > 0 ? 'pos' : ''}">${cover > 0 ? '+' : ''}${fa(CB.cover.max * (1 - Math.exp(-cover / CB.cover.scale)), 1)}</b></div>
        ${b.scar > 0.05 ? `<div class="kv"><span>اثر دائمی چاپ پول</span><b class="neg">−${fa(b.scar, 1)}</b></div>` : ''}
        <p class="muted eco-note">امتیاز به‌تدریج به سمت مقدار هدف حرکت می‌کند؛ هر عامل فقط یک بار شمرده می‌شود.</p></div>
      ${this.table(c)}`;
  },

  // v0.11.1: «مداخله ارزی برای کنترل تورم»: four fixed levels, the reserves that will be spent are shown BEFORE the confirmation
  intvCard(n, c, eco) {
    const b = eco.cb, lv = CB.intv, sel = this.intv || 'none', q = CentralBank.quoteIntervene(n, sel), infl = c.inflation ?? 0;
    const btn = L => { const qq = CentralBank.quoteIntervene(n, L.id); return `<button class="iv-lv ${sel === L.id ? 'active' : ''}" data-iv="${L.id}" ${L.share > 0 && b.reserves <= 0 ? 'disabled' : ''}><b>${L.fa}</b><small>${L.share > 0 ? (qq.ok ? 'حدود ' + money(qq.amount) : '—') : 'بدون هزینه'}</small></button>`; };
    let pre = '';
    if (sel !== 'none') {
      if (!q.ok) pre = `<p class="neg-hint">${q.msg}</p>`;
      else {
        const r = q.relief, lo = Math.max(0, r * 0.75), hi = r * 1.25;
        pre = `<p class="iv-pre">با این سطح مداخله، حدود <b>${money(q.amount)}</b> از ذخایر ارزی مصرف خواهد شد${q.short ? ' (ذخایر شما برای این سطح کامل کافی نیست)' : ''}. ذخایر ارزی پس از مداخله: حدود <b>${money(q.after)}</b>.</p>
          <p class="muted iv-eff">اثر تقریبی: کاهش موقت فشار تورمی حدود ${fa(lo, 1)} تا ${fa(hi, 1)} واحد درصد و تقویت محدود پول ملی. ${infl > 40 ? 'با تورم بسیار بالا فقط بخشی از فشار کنترل می‌شود. ' : ''}این اثر تدریجی محو می‌شود و ریشه‌ی تورم (چاپ پول، کسری بودجه، افت تولید) را حل نمی‌کند.</p>
          <button class="btn primary wide" id="iv-go">تأیید مداخله ارزی</button>`;
      }
    }
    const L = lv.find(x => x.id === sel), last = this.lastIntv ? `<p class="iv-last">${this.lastIntv}</p>` : '';
    return `<div class="card-box" id="bk-intv"><h3>مداخله ارزی برای کنترل تورم</h3>
      <p class="muted eco-note">با فروش بخشی از ذخایر ارزی از پول ملی حمایت کنید تا فشار ارزی و بخشی از فشار تورمی کم شود. این کار تورم را ریشه‌کن نمی‌کند و ذخایر را واقعاً کم می‌کند.</p>
      <div class="kv"><span>تورم فعلی</span><b>${fa(infl, 1)}٪</b></div><div class="kv"><span>ذخایر ارزی</span><b>${money(b.reserves)}</b></div>
      <div class="iv-levels">${lv.map(btn).join('')}</div><p class="muted iv-d">${L.d}</p>${pre}${last}</div>`;
  },
  table(c) {
    const me = CentralBank.currency(c.id), myScore = this.scoreOf(c.id) ?? CB.start, myF = CentralBank.importFactor(myScore);
    const codes = CB_TABLE.slice(); if (!codes.includes(me.code)) codes.unshift(me.code);
    const rows = codes.map(code => {
      const s = CentralBank.zoneScore(code, id => this.scoreOf(id), id => this.gdpOf(id)); if (s == null) return '';
      const col = CentralBank.color(s), name = (CURRENCIES.find(x => x[0] === code) || [0, code])[1], mine = code === me.code;
      return `<tr class="${mine ? 'me' : ''}"><td class="l">${name} <small class="muted">${code}</small>${mine ? ' ⭐' : ''}</td><td><b style="color:${col.hex}">${fa(s, 0)}</b></td>
        <td><span class="fx-pill sm" style="--c:${col.hex}">${CentralBank.state(s).text}</span></td><td>${mine ? '—' : '×' + fa(myF / CentralBank.importFactor(s), 2)}</td></tr>`;
    }).join('');
    return `<div class="card-box"><h3>وضعیت ارزهای جهان</h3>
      <div class="fx-scroll"><table class="fx-table"><thead><tr><th class="l">ارز</th><th>قدرت ارز</th><th>وضعیت</th><th>ضریب واردات</th></tr></thead><tbody>${rows}</tbody></table></div>
      <p class="muted eco-note">قدرت ارز: امتیاز از ۳۰۰ (یورو: میانگین وزنی کشورهای عضو). ضریب واردات: هزینه‌ی خرید کالا از آن منطقه نسبت به قدرت پول شما؛ بیشتر از ۱ یعنی گران‌تر.</p></div>`;
  },

  buyPanel(n) {
    const max = CentralBank.maxBuyReserve(n);
    return `<div class="bk-panel"><p class="muted">ارز خارجی پایدار (ترکیبی از دلار آمریکا، یورو و یوان چین) را برای نگهداری به‌عنوان ذخیره خریداری کنید. ذخایر، ارز شما را تقویت کرده و به‌عنوان ضربه‌گیر در برابر سقوط ارزش پول عمل می‌کنند. مبلغ خرید از خزانه‌داری کسر می‌شود.</p>
      ${max > 0 ? `<input type="range" id="bk-sl" min="0" max="1000" step="1" value="0" aria-label="مقدار خرید">
      <div class="tp-amt">خرید: <b id="bk-v">${money(0)}</b></div><div class="tp-sub" id="bk-sub">با اسلایدر مقدار را انتخاب کن.</div>
      <button class="btn primary wide" id="bk-go" disabled>تأیید خرید ذخایر</button>` : '<div class="neg-hint">خزانه برای خرید ذخایر کافی نیست.</div>'}</div>`;
  },
  sellPanel(n) {
    const max = CentralBank.maxSellReserve(n);
    return `<div class="bk-panel"><p class="muted">فروش ذخایر خارجی برای خرید مجدد پول ملی؛ با تزریق تقاضا به پول خود، از نرخ ارز دفاع کنید.</p>
      ${max > 0 ? `<input type="range" id="bk-sl" min="0" max="1000" step="1" value="0" aria-label="مقدار فروش">
      <div class="tp-amt">فروش: <b id="bk-v">${money(0)}</b></div><div class="tp-sub" id="bk-sub">با اسلایدر مقدار را انتخاب کن.</div>
      <button class="btn primary wide" id="bk-go" disabled>تأیید فروش ذخایر</button>` : '<div class="neg-hint">ذخیره‌ی خارجی برای فروش وجود ندارد.</div>'}</div>`;
  },
  printPanel(n) {
    const max = CentralBank.maxPrint(n);
    return `<div class="bk-panel">${max > 0 ? `<input type="range" id="bk-sl" min="0" max="1000" step="1" value="0" aria-label="مقدار چاپ پول">
      <div class="tp-amt">چاپ: <b id="bk-v">${money(0)}</b></div><div class="tp-sub" id="bk-sub">با اسلایدر مقدار را انتخاب کن.</div>
      <button class="btn primary wide" id="bk-go" disabled>تأیید چاپ پول</button>` : '<div class="neg-hint">سقف چاپ پول در این دوره مصرف شده است.</div>'}</div>`;
  },

  bind(box, c) {
    box.querySelectorAll('[data-iv]').forEach(b => b.onclick = () => { this.intv = b.dataset.iv; EcoUI.render(c); });
    const ivgo = box.querySelector('#iv-go'); if (ivgo) ivgo.onclick = () => {
      const n = this.node(), r = CentralBank.intervene(n, this.intv); if (!r.ok) { EcoUI.toast(r.msg); return; }
      gameState.treasury = n.t; const d = r.scoreAfter - r.before.score;
      this.lastIntv = `مداخله ارزی انجام شد. ${money(r.spent)} از ذخایر مصرف شد؛ ذخایر باقی‌مانده: ${money(r.left)}. ${d > 0.4 ? 'فشار ارزی کاهش یافت (قدرت پول ملی حدود ' + fa(d, 0) + ' امتیاز بهتر شد)' : 'فشار ارزی کمی کاهش یافت'} و روند تورم تا حدی کنترل شد؛ اثر تقریبی ${fa(r.relief * 0.75, 1)} تا ${fa(r.relief * 1.25, 1)} واحد درصد و موقت است.`;
      this.intv = null; Store.save(); EcoUI.toast(this.lastIntv, '💱 مداخله ارزی'); UI.renderAll();
    };
    box.querySelectorAll('[data-bk]').forEach(b => b.onclick = () => { this.panel = this.panel === b.dataset.bk ? null : b.dataset.bk; EcoUI.render(c); });
    const sl = box.querySelector('#bk-sl'); if (!sl) return;
    const kind = this.panel, go = box.querySelector('#bk-go'), v = box.querySelector('#bk-v'), sub = box.querySelector('#bk-sub');
    const maxOf = () => { const n = this.node(); return kind === 'buy' ? CentralBank.maxBuyReserve(n) : kind === 'sell' ? CentralBank.maxSellReserve(n) : CentralBank.maxPrint(n); };
    let amount = 0;
    sl.oninput = () => {
      const max = maxOf(); amount = Math.floor(max * Number(sl.value) / 1000 * 100 + 1e-7) / 100; if (Number(sl.value) >= 1000) amount = max;
      v.textContent = money(amount);
      if (!(amount > 0)) { sub.textContent = 'با اسلایدر مقدار را انتخاب کن.'; go.disabled = true; return; }
      const n = this.node();
      if (kind === 'buy') { const q = CentralBank.quoteBuyReserve(n, amount); go.disabled = !q.ok; sub.innerHTML = q.ok ? `ذخیره‌ی خریداری‌شده: <b>${money(q.amount)}</b> · هزینه از خزانه: <b class="neg">${money(q.cost)}</b> <small class="muted">(کارمزد ${fa(CB.fee * 100, 1)}٪ شامل است)</small>` : `<span class="neg">${q.msg}</span>`; }
      else if (kind === 'sell') { const q = CentralBank.quoteSellReserve(n, amount); go.disabled = !q.ok; sub.innerHTML = q.ok ? `ذخیره‌ی فروخته‌شده: <b>${money(q.amount)}</b> · دریافتی خزانه: <b class="pos">${money(q.proceeds)}</b> <small class="muted">(کارمزد ${fa(CB.fee * 100, 1)}٪ کسر شده)</small>` : `<span class="neg">${q.msg}</span>`; }
      else { const q = CentralBank.quotePrint(n, amount); go.disabled = !q.ok; sub.innerHTML = q.ok ? `بدهی ${money(q.amount)} کم و به خزانه اضافه می‌شود. جریمه‌ی دائمی: حدود <b class="neg">${fa(CentralBank.penaltyFor(n, q.amount), 1)}</b> امتیاز از ارزش پول.` : `<span class="neg">${q.msg}</span>`; }
    };
    go.onclick = () => {
      const n = this.node();
      const r = kind === 'buy' ? CentralBank.buyReserve(n, amount) : kind === 'sell' ? CentralBank.sellReserve(n, amount) : CentralBank.printMoney(n, amount);
      if (!r.ok) { EcoUI.toast(r.msg); return; }
      gameState.treasury = n.t;
      if (kind === 'print') Sim.addNews(`${n.c.nameFa} بخشی از بدهی دولت را با چاپ پول تسویه کرد و ارزش پول ملی تضعیف شد.`);
      this.panel = null; Store.save();
      EcoUI.toast(kind === 'buy' ? `${money(r.amount)} ذخیره‌ی خارجی خریداری شد.` : kind === 'sell' ? `${money(r.amount)} ذخیره فروخته شد؛ ${money(r.proceeds)} به خزانه اضافه شد.` : `${money(r.amount)} پول چاپ شد و از بدهی کم شد.`, kind === 'print' ? '🖨 چاپ پول' : '🏛 بانک مرکزی');
      UI.renderAll();
    };
  }
};
EcoUI.bank = function (c, eco) { return BankUI.html(c, eco); };
EcoUI.SECTIONS.push(['bank', '🏛 بانک مرکزی']);
