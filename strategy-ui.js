'use strict';
/* =========================================================
 * Strategy UI (v0.14). Deep System, Simple UI: compact cards, details only on tap.
 *   Military → «🚢 اتاق کنترل تنگه»  (only for countries that really lie on a strait AND have the capability)
 *   Diplomacy → country page: «⚔️ ترغیب به جنگ» (relation ≥ 90) · «🛡️ درخواست کمک در جنگ» (at war) · peace with 3 variants
 * Nothing is decided here: every number comes from Straits / WarPlus / Dip; every action goes through their functions.
 * ======================================================= */
const StratUI = {
  det: {}, me: () => gameState.selectedCountry,
  DIM: { rel: 'روابط با ما و دشمن', ally: 'اتحاد و پیمان‌ها', threat: 'تهدید و نزدیکی دشمن', mil: 'توان نظامی و تجهیزات پیشنهادی', econ: 'اقتصاد و کمک مالی', trade: 'وابستگی تجاری', public: 'افکار عمومی', risk: 'خطر شکست', dep: 'نفوذ دیپلماتیک ما', goal: 'اهداف بلندمدت' },
  flag(id) { const c = Dip.cinfo(id); return c ? (c.flagEmoji || '') : ''; },
  nm(id) { return `${this.flag(id)} ${Dip.name(id)}`.trim(); },
  pct: x => fa(Math.round(x), 0) + '٪',
  arrow(h) { return (h || []).map(v => fa(Math.round(v), 0)).join(' ← '); },

  /* ---------- Military: strait control room ---------- */
  strait(n) {
    const me = this.me(), keys = Straits.eligible(me); if (!keys.length) return '<h2>🚢 اتاق کنترل تنگه</h2><p class="muted">این کشور از نظر جغرافیا و توان نظامی گزینه‌ی کنترل تنگه ندارد.</p>';
    return `<h2>🚢 اتاق کنترل تنگه</h2><p class="muted eco-note">بستن یا ناامن کردن تنگه هر دور هزینه‌ی واقعی دارد (پول، موشک، مهمات) و درصد کنترل از منابع و آمادگی واقعی محاسبه می‌شود. تنش جهانی: <b>${fa(Math.round(Strat.S().tension || 0), 0)}</b></p>` + keys.map(k => this.stCard(k, n)).join('');
  },
  stCard(key, n) {
    const me = this.me(), st = STRAIT[key], o = Straits.state(key), mine = o.status === 'open' || o.by === me, S = STR_STATE[o.status];
    const cost = o.status === 'open' ? null : Straits.roundCost(key, me, o.status, o.rounds), open = this.det[key];
    const msl = Military.slotsUsed(n.eco), c = Straits.control(key, me, o.status === 'open' ? 'unsafe' : o.status);
    const exempt = (o.exempt || []).map(x => Dip.name(x)).slice(0, 4).join('، ') + ((o.exempt || []).length > 4 ? ` و ${fa(o.exempt.length - 4, 0)} کشور دیگر` : '');
    const pc = o.status === 'open' ? null : o.pct, hint = c.weakest ? ((o.hist || []).length > 1 && o.hist[o.hist.length - 1] < o.hist[o.hist.length - 2] ? c.weakest.low : c.weakest.tip) : '';
    const fx = Straits.priceTarget('oil');
    const preview = o.status === 'open' ? `<div class="kv"><span>توان کنترل در صورت اقدام</span><b>${this.pct(c.pct)}</b></div><div class="kv"><span>هزینه‌ی دور اول (ناامن / بسته)</span><b>${money(Straits.roundCost(key, me, 'unsafe', 0).money)} / ${money(Straits.roundCost(key, me, 'closed', 0).money)}</b></div>` : '';
    return `<div class="card-box ar-card st-card"><div class="tax-top"><h3>${st.icon} ${st.fa}</h3><span class="chipx">${S.icon} ${S.fa}</span></div>
      ${mine ? '' : `<p class="muted">این تنگه هم‌اکنون توسط ${this.nm(o.by)} کنترل می‌شود.</p>`}
      ${pc != null ? `<div class="kv"><span>کنترل تردد</span><b>${this.pct(pc)}</b></div>${(o.hist || []).length > 1 ? `<p class="muted st-hist">${this.arrow(o.hist)}</p>` : ''}` : ''}
      ${cost ? `<div class="kv"><span>هزینه‌ی این دور</span><b>${money(cost.money)} · ${fa(Math.round(cost.missiles), 0)} موشک-معادل</b></div>` : preview}
      <div class="kv"><span>ذخیره‌ی موشک</span><b>${fa(msl, 0)}</b></div>
      ${o.status !== 'open' ? `<div class="kv"><span>کشورهای مجاز</span><b>${exempt || 'هیچ'}</b></div>` : ''}
      ${hint ? `<p class="st-hint">${hint}</p>` : ''}
      ${open ? this.stDetail(key, n, c, o) : ''}
      <div class="ar-btns"><button class="btn sm" data-stdet="${key}">${open ? 'بستن جزئیات' : 'جزئیات'}</button>
        ${mine ? `<button class="btn sm" data-stset="${key}:unsafe" ${o.status === 'unsafe' ? 'disabled' : ''}>🟠 ناامن کردن</button><button class="btn sm" data-stset="${key}:closed" ${o.status === 'closed' ? 'disabled' : ''}>🔴 بستن کامل</button>
        ${o.status !== 'open' ? `<button class="btn sm primary" data-stset="${key}:open">🟢 باز کردن</button><button class="btn sm" data-stex="${key}">کشورهای مجاز</button>` : ''}` : ''}</div></div>`;
  },
  stDetail(key, n, c, o) {
    const S = Strat.S(), worst = Dip.ids().map(id => ({ id, I: Straits.impactOf(id) })).filter(x => x.I.harm > 0.02).sort((a, b) => b.I.harm - a.I.harm).slice(0, 5);
    const bars = c.factors.map(f => `<div class="ar-pr"><span>${f.fa}</span><div class="meter"><i style="width:${Math.round(f.v * 100)}%"></i></div><b>${fa(Math.round(f.v * 100), 0)}</b></div>`).join('');
    const ps = ['oil', 'gas', 'petchem'].map(r => `${{ oil: 'نفت', gas: 'گاز', petchem: 'پتروشیمی' }[r]} ×${fa(S.overlay[r] || 1, 2)}`).join(' · ');
    return `<div class="ar-det">${bars}<p class="muted">قیمت جهانی (اثر تنگه‌ها): ${ps}</p>
      ${o.last ? `<div class="kv"><span>مصرف دور گذشته</span><b>${money(o.last.money)} · ${fa(o.last.missiles, 0)} موشک · ${fa(o.last.ammo, 0)} مهمات</b></div>` : ''}
      ${worst.length ? `<p class="muted">بیشترین آسیب: ${worst.map(x => `${this.nm(x.id)} (تورم +${fa(x.I.infl, 1)})`).join('، ')}</p>` : ''}</div>`;
  },
  exemptDialog(key) {
    const me = this.me(), o = Straits.state(key), sel = new Set(o.exempt || []), impacted = Dip.ids().filter(x => x !== me).map(x => ({ id: x, w: Straits.impactOf(x).harm * 10 + Math.sqrt(Dip.gdpOf(x)) * 0.05 + (sel.has(x) ? 99 : 0) })).sort((a, b) => b.w - a.w).slice(0, 28).map(x => x.id);
    const chips = () => `<div class="ar-pick" id="ex-chips">${[...new Set([...sel, ...impacted])].map(id => `<button type="button" class="chip ${sel.has(id) ? 'active' : ''}" data-ex="${id}">${this.nm(id)}</button>`).join('')}</div>`;
    DipUI.modal(`کشورهای مجاز عبور — ${STRAIT[key].fa}`, `<p class="muted">کشورهای انتخاب‌شده تقریباً بدون محدودیت عبور می‌کنند و اثر اقتصادی بسیار کمتری می‌بینند. این انتخاب بر روابط سایر کشورها هم اثر می‌گذارد (حداکثر ${fa(STRAT.maxExempt, 0)} کشور).</p><input id="ex-q" type="search" placeholder="جست‌وجوی کشور…" autocomplete="off"><div id="ex-res" class="ar-pick"></div>${chips()}`, () => {
      const r = Straits.setExempt(me, key, [...sel]); Store.save(); DipUI.close(); EcoUI.toast(r.msg, '🚢 تنگه'); UI.renderAll();
    }, 'ذخیره');
    const bindChips = root => root.querySelectorAll('[data-ex]').forEach(b => b.onclick = () => { const id = b.dataset.ex; if (sel.has(id)) sel.delete(id); else if (sel.size < STRAT.maxExempt) sel.add(id); b.classList.toggle('active', sel.has(id)); });
    bindChips($('modal-dip'));
    $('ex-q').oninput = () => { const hits = MilUI.search($('ex-q').value); $('ex-res').innerHTML = hits.map(c => `<button type="button" class="chip" data-add="${c.id}">${c.flagEmoji || ''} ${c.nameFa}</button>`).join(''); $('ex-res').querySelectorAll('[data-add]').forEach(b => b.onclick = () => { if (sel.size < STRAT.maxExempt) sel.add(b.dataset.add); $('ex-chips').outerHTML = chips(); bindChips($('modal-dip')); $('ex-res').innerHTML = ''; $('ex-q').value = ''; }); };
  },
  setDialog(key, status) {
    const me = this.me(), st = STRAIT[key], S = STR_STATE[status];
    if (status === 'open') { const r = Straits.setStatus(me, key, 'open'); Store.save(); EcoUI.toast(r.msg, '🚢 تنگه'); UI.renderAll(); return; }
    const c = Straits.control(key, me, status), cost = Straits.roundCost(key, me, status, 0);
    DipUI.modal(`${S.icon} ${S.fa} کردن ${st.fa}`, `<p>توان کنترل: <b>${this.pct(c.pct)}</b> (هیچ‌وقت ۱۰۰٪ قطعی نیست)</p><div class="kv"><span>هزینه‌ی هر دور</span><b>${money(cost.money)} · ${fa(Math.round(cost.missiles), 0)} موشک-معادل · ${fa(cost.ammo, 0)} مهمات</b></div>
      <p class="muted">اولین دور همین حالا پرداخت می‌شود. اگر پول یا موشک تمام شود کنترل ضعیف و سپس متوقف می‌شود. بعد از ثبت می‌توانی کشورهای مجاز عبور را تعیین کنی.</p><p class="muted">${c.weakest ? c.weakest.tip : ''}</p>`, () => {
      const r = Straits.setStatus(me, key, status); Store.save(); if (!r.ok) { $('dip-msg').innerHTML = `<div class="dp-result bad">${r.msg}</div>`; return; } DipUI.close(); EcoUI.toast(r.msg, '🚢 تنگه'); UI.renderAll(); this.exemptDialog(key);
    }, 'اجرا');
  },

  /* ---------- Diplomacy: persuade to war ---------- */
  enemiesFor(to) { const me = this.me(); return Dip.ids().filter(x => x !== me && x !== to && (Dip.atWar(me, x) || Dip.rel(me, x) <= -40)).sort((a, b) => Number(Dip.atWar(me, b)) - Number(Dip.atWar(me, a)) || Dip.strength(b) - Dip.strength(a)).slice(0, 14); },
  persuadeDialog(to) {
    const me = this.me(), A = Military.nodeOf(gameState, me), en = this.enemiesFor(to); if (!en.length) { EcoUI.toast('دشمن مشترکی برای ترغیب وجود ندارد.', '⚔️'); return; }
    const mk = MISSILES.filter(m => (A.eco.mil.stock[m.key] || 0) > 0), ads = DEF_SYSTEMS.filter(s => Defense.inv(A.eco, s.key) > 0);
    DipUI.modal('⚔️ ترغیب ' + Dip.name(to) + ' به جنگ', `<label>جنگ علیه</label><select id="pw-en">${en.map(x => `<option value="${x}">${Dip.name(x)}${Dip.atWar(me, x) ? ' (در جنگ با ما)' : ''}</option>`).join('')}</select>
      <label>کمک مالی (میلیارد دلار)</label><input id="pw-m" type="number" min="0" step="0.1" value="0">
      <label>موشک</label><div class="qty-row"><select id="pw-mk"><option value="">—</option>${mk.map(m => `<option value="${m.key}">${m.fa} (موجود ${fa(A.eco.mil.stock[m.key], 0)})</option>`).join('')}</select><input id="pw-mq" type="text" inputmode="numeric" class="qty" placeholder="تعداد"></div>
      <label>پدافند</label><div class="qty-row"><select id="pw-ad"><option value="">—</option>${ads.map(s => `<option value="${s.key}">${s.fa} (موجود ${fa(Defense.inv(A.eco, s.key), 0)})</option>`).join('')}</select><input id="pw-aq" type="text" inputmode="numeric" class="qty" placeholder="تعداد"></div>
      <div id="pw-pv" class="dp-why"></div><p class="muted">با پذیرش، پول و تجهیزات واقعاً از تو کم و به آن‌ها منتقل می‌شود (فناوری منتقل نمی‌شود). با رد شدن هیچ چیز منتقل نمی‌شود. احتمال پذیرش خطی و تضمین‌شده نیست.</p>`, () => {
      const r = WarPlus.persuade(me, to, $('pw-en').value, readOffer()); Store.save(); DipUI.done(r.ok ? { ...r, ok: true, accepted: r.accepted } : r);
    }, 'ارسال پیشنهاد');
    const q = id => MilUI.parseQty($(id).value), readOffer = () => { const o = { money: Math.max(0, +$('pw-m').value || 0), missiles: {}, ads: {} }; if ($('pw-mk').value && q('pw-mq') > 0) o.missiles[$('pw-mk').value] = q('pw-mq'); if ($('pw-ad').value && q('pw-aq') > 0) o.ads[$('pw-ad').value] = q('pw-aq'); return o; };
    const upd = () => { const o = readOffer(), g = WarPlus.gate(me, to, $('pw-en').value, o); if (!g.ok) { $('pw-pv').innerHTML = `<div class="dp-line"><span class="neg">${g.msg}</span></div>`; return; }
      const od = WarPlus.odds(me, to, $('pw-en').value, o); $('pw-pv').innerHTML = `<div class="dp-line"><span>احتمال پذیرش</span><b>${this.pct(od.p * 100)}</b></div><div class="dp-line"><span>ارزش پیشنهاد</span><b>${money(WarPlus.value(o))}</b></div>` + od.rows.slice(0, 4).map(r => `<div class="dp-line"><span>${this.DIM[r.d] || r.fa || r.d}</span><b class="${r.x >= 0 ? 'pos' : 'neg'}">${DipUI.ltr((r.x >= 0 ? '+' : '−') + fa(Math.abs(r.x), 1))}</b></div>`).join(''); };
    ['pw-en', 'pw-m', 'pw-mk', 'pw-mq', 'pw-ad', 'pw-aq'].forEach(i => { $(i).oninput = upd; $(i).onchange = upd; }); upd();
  },
  /* ---------- Diplomacy: help in war ---------- */
  helpDialog(helper) {
    const me = this.me(), ws = Dip.warsOf(me); if (!ws.length) { EcoUI.toast('در جنگ نیستی.', '🛡️'); return; }
    DipUI.modal('🛡️ درخواست کمک از ' + Dip.name(helper), `${ws.length > 1 ? `<label>جنگ</label><select id="hp-w">${ws.map(w => { const o = w.a === me || (w.sideA || []).includes(me) ? w.b : w.a; return `<option value="${w.id}">جنگ با ${Dip.name(o)}</option>`; }).join('')}</select>` : ''}
      <p class="muted">${Dip.name(helper)} با Decision Engine تصمیم می‌گیرد: ورود مستقیم به جنگ، کمک نظامی، کمک مالی، اطلاعات، حمایت سیاسی، میانجی‌گری یا بی‌طرفی. پیمان دفاعی و اتحاد احتمال را بسیار بالا می‌برد، ولی تصمیم کورکورانه نیست.</p>`, () => {
      const r = WarPlus.askHelp(me, helper, { war: $('hp-w') ? +$('hp-w').value : undefined }); Store.save(); DipUI.done(r.ok ? { ok: true, accepted: undefined, msg: r.msg || 'پاسخ داده شد.', pending: r.pending } : r);
    }, 'ارسال درخواست');
  },
  /* ---------- Diplomacy: peace (3 variants) ---------- */
  peaceDialog(id) {
    const me = this.me(), n = Dip.name(id), rev = Math.max(0.05, Dip.revenueOf(id)), w = Dip.warBetween(me, id); if (!w) { EcoUI.toast('جنگی نیست.', '🕊️'); return; }
    DipUI.modal('🕊️ پیشنهاد صلح به ' + n, `<label>نوع پیشنهاد</label><select id="pc-m"><option value="none">🕊 بدون غرامت</option><option value="pay">💰 صلح با پرداخت غرامت (ما می‌پردازیم)</option><option value="receive">💵 صلح با دریافت غرامت (ما می‌گیریم)</option></select>
      <div id="pc-a" hidden><label>مبلغ غرامت (میلیارد دلار)</label><input id="pc-amt" type="number" min="0" step="0.01" value="${(Math.round(rev * 0.2 * 100) / 100) || 0.1}"><p class="muted">خزانه‌ی ما: ${money(gameState.treasury)} · درآمد ${n}: ${money(rev)}</p></div>
      <div id="pc-pv" class="dp-why"></div><p class="muted">آن‌ها بر اساس مدت جنگ، فرسودگی، خزانه، فشار داخلی، موقعیت در جنگ، غرور و اهداف خود، و مبلغ غرامت تصمیم می‌گیرند.</p>`, () => {
      const rep = $('pc-m').value, amt = rep === 'none' ? 0 : +$('pc-amt').value || 0; DipUI.done(Dip.act(me, id, 'peace', { rep, amount: amt }));
    }, 'ارسال');
    const upd = () => { const rep = $('pc-m').value; $('pc-a').hidden = rep === 'none'; const amt = rep === 'none' ? 0 : +$('pc-amt').value || 0; if (rep !== 'none' && !(amt > 0)) { $('pc-pv').innerHTML = ''; return; }
      const ev = Dip.evaluate(me, id, 'peace', { rep, amount: amt }), m = ev.score - ev.need, lab = ev.hard ? 'غیرممکن' : m > 12 ? 'بالا' : m > 0 ? 'متوسط' : m > -12 ? 'پایین' : 'بسیار پایین';
      $('pc-pv').innerHTML = `<div class="dp-line"><span>برآورد پذیرش</span><b class="${m > 0 ? 'pos' : 'neg'}">${lab}</b></div>` + ev.factors.slice(0, 3).map(f => `<div class="dp-line"><span>${f.fa}</span><b class="${f.v >= 0 ? 'pos' : 'neg'}">${DipUI.signed(Math.round(f.v))}</b></div>`).join(''); };
    ['pc-m', 'pc-amt'].forEach(i => { $(i).onchange = upd; $(i).oninput = upd; }); upd();
  }
};

// ---- hooks: Military tab ----
(function () {
  if (typeof MilUI !== 'undefined') {
    const home = MilUI.home;
    MilUI.home = function (n) {
      const h = home.call(this, n); if (!Straits.eligible(gameState.selectedCountry).length) return h;
      const act = STRAITS.filter(s => Straits.state(s.key).status !== 'open' && Straits.state(s.key).by === gameState.selectedCountry).length, keys = Straits.eligible(gameState.selectedCountry);
      const card = `<button class="mil-card" data-mview="strait"><span class="mil-ic">🚢</span><span class="mil-tx"><b>اتاق کنترل تنگه</b><small>ناامن کردن یا بستن تنگه‌ی استراتژیک</small><em>${keys.map(k => STRAIT[k].fa).join('، ')}${act ? ` · ${fa(act, 0)} فعال` : ''}</em></span><span class="mil-ar">‹</span></button>`;
      return h.replace(/<\/div>$/, card + '</div>');
    };
    MilUI.strait = function (n) { return StratUI.strait(n); };
    const bind = MilUI.bind;
    MilUI.bind = function (box, n) {
      bind.call(this, box, n);
      box.querySelectorAll('[data-stdet]').forEach(b => b.onclick = () => { StratUI.det[b.dataset.stdet] = !StratUI.det[b.dataset.stdet]; this.render(); });
      box.querySelectorAll('[data-stset]').forEach(b => b.onclick = () => { const [k, s] = b.dataset.stset.split(':'); StratUI.setDialog(k, s); });
      box.querySelectorAll('[data-stex]').forEach(b => b.onclick = () => StratUI.exemptDialog(b.dataset.stex));
    };
  }
  // ---- hooks: Diplomacy country page ----
  if (typeof DipUI !== 'undefined') {
    const ch = DipUI.countryHtml;
    DipUI.countryHtml = function (id) {
      let h = ch.call(this, id); const me = this.me(), war = Dip.atWar(me, id), extra = [];
      if (!war && Dip.rel(me, id) >= STRAT.persuade.minRel) extra.push(`<button class="dp-dec" data-do="persuade"><i>⚔️</i><span><b>ترغیب به جنگ</b><small>پول و تجهیزات برای وارد کردن او به جنگ علیه دشمن مشترک</small></span></button>`);
      if (!war && Dip.warsOf(me).length && !Dip.warsOf(me).some(w => Dip.participants(w).A.includes(id) || Dip.participants(w).B.includes(id))) extra.push(`<button class="dp-dec" data-do="askhelp"><i>🛡️</i><span><b>درخواست کمک در جنگ</b><small>ورود به جنگ، کمک نظامی یا مالی، میانجی‌گری</small></span></button>`);
      if (extra.length) h = h.replace('<button class="dp-dec" data-do="cut">', extra.join('') + '<button class="dp-dec" data-do="cut">');
      return h;
    };
    const action = DipUI.action;
    DipUI.action = function (key) {
      if (key === 'persuade') return StratUI.persuadeDialog(this.id);
      if (key === 'askhelp') return StratUI.helpDialog(this.id);
      if (key === 'peace') return StratUI.peaceDialog(this.id);
      return action.call(this, key);
    };
    const bind = DipUI.bind;
    DipUI.bind = function (box) { bind.call(this, box); box.querySelectorAll('[data-peace]').forEach(b => b.onclick = () => StratUI.peaceDialog(b.dataset.peace)); };
  }
})();
