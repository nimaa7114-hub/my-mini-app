'use strict';
/* =========================================================
 * Arms UI (v0.12.0): «بازار تجهیزات جنگی» page of the global market, the «🛡️ پدافند هوایی» page of the military tab and the production cards of the
 * specialized systems. Principle: Deep System, Simple UI: small cards; the numbers only in the «جزئیات» panels. Nothing is decided here: every number comes from
 * Arms / Defense / Military, every action goes through their functions.
 * ======================================================= */
const ArmsUI = {
  tab: 'list', filt: 'all', det: {},
  me: () => gameState.selectedCountry,
  flag(id) { const c = COUNTRIES.find(x => x.id === id); return c ? (c.flagEmoji || '') : ''; },
  nm(id) { return `${this.flag(id)} ${Dip.name(id)}`.trim(); },
  pc: x => fa(Math.round(x * 1000) / 10, 1) + '٪',
  usd: b => money(b),
  STATUS: { awaiting_seller: ['در انتظار فروشنده', 'wait'], awaiting_buyer: ['در انتظار خریدار', 'wait'], completed: ['Approved — انجام شد', 'ok'], rejected: ['Rejected — رد شد (رأی‌گیری)', 'bad'], declined: ['رد شد (طرف معامله)', 'bad'], failed: ['Failed — ناموفق', 'bad'], expired: ['منقضی شد', 'mute'], cancelled: ['لغو شد', 'mute'] },
  itemLine(d, qty) { const me = Arms.meta(d); return `${me.icon} ${me.fa}${d.tech || qty == null ? '' : ' ×' + fa(qty, 0)}`; },
  makerText(d, seller) { return Arms.makersOf(d, seller).map(x => this.nm(x)).join(' / '); },
  role(d) { if (d.kind === 'ads') return DEF[d.key].role; return d.tech ? 'فناوری تولید موشک' : 'موشک'; },

  /* ---------- the market page ---------- */
  render() {
    const head = `<div class="mk-head"><button class="icon-btn" data-view="home" aria-label="بازگشت">→</button><h2>🛩 بازار تجهیزات جنگی</h2></div>`;
    const S = Arms.S(); if (!S) return head + '<p class="note">بازار آماده نیست.</p>';
    const me = this.me(), inbox = S.deals.filter(x => (x.status === 'awaiting_seller' && x.seller === me) || (x.status === 'awaiting_buyer' && x.buyer === me));
    const tabs = [['list', 'آگهی‌ها'], ['inbox', 'درخواست‌ها' + (inbox.length ? ` (${fa(inbox.length, 0)})` : '')], ['mine', 'فروش من'], ['hist', 'معاملات']];
    const body = this.tab === 'inbox' ? this.inbox(inbox) : this.tab === 'mine' ? this.mine(S) : this.tab === 'hist' ? this.hist(S) : this.list(S);
    return `${head}<p class="muted eco-note">هر معامله: درخواست ← پاسخ فروشنده ← رأی‌گیری وزنی جهانی ← پرداخت و انتقال واقعی. تجهیزات و فناوری جدا از هم خرید و فروش می‌شوند. شاخص قیمت بازار: <b>${fa(S.idx, 2)}</b></p>
      <div class="ar-tabs">${tabs.map(([k, t]) => `<button class="chip ${this.tab === k ? 'active' : ''}" data-atab="${k}">${t}</button>`).join('')}</div>${body}`;
  },
  list(S) {
    const f = this.filt, me = this.me();
    const chips = [['all', 'همه'], ['missile', '🚀 موشک'], ['ads', '🛡️ پدافند'], ['tech', '🧪 فناوری']].map(([k, t]) => `<button class="chip ${f === k ? 'active' : ''}" data-aflt="${k}">${t}</button>`).join('');
    const ls = S.listings.filter(l => l.status === 'open' && (!l.to || l.to === me) && (f === 'all' || (f === 'tech' ? l.tech : f === 'missile' ? l.kind === 'missile' && !l.tech : l.kind === 'ads' && !l.tech))).slice(0, 40);
    const cards = ls.map(l => this.listCard(l)).join('') || '<p class="muted">آگهی فعالی وجود ندارد.</p>';
    return `<div class="ar-tabs">${chips}</div>${cards}<button class="btn wide" data-areq-open>＋ درخواست خرید از یک کشور مشخص</button>`;
  },
  listCard(l) {
    const d = Arms.d(l.kind, l.key, l.tech), mine = l.seller === this.me(), total = l.unit * (l.tech ? 1 : l.left), sens = Arms.senseOf(d), open = this.det['L' + l.id];
    return `<div class="card-box ar-card"><div class="tax-top"><h3>${this.nm(l.seller)}</h3><span class="chipx">${sens.fa}</span></div>
      <p class="ar-item">${this.itemLine(d, l.left)}</p>
      <div class="kv"><span>قیمت${l.tech ? '' : ' کل'}</span><b>${this.usd(total)}</b></div><div class="kv"><span>وضعیت</span><b class="pos">موجود · Available</b></div>
      ${open ? this.detailHtml(d, l) : ''}
      <div class="ar-btns"><button class="btn sm" data-adet="L${l.id}">${open ? 'بستن جزئیات' : 'جزئیات'}</button>${mine ? `<button class="btn sm" data-acancel="${l.id}">لغو آگهی</button>` : `<button class="btn sm primary" data-abuy="${l.id}">درخواست خرید</button>`}</div></div>`;
  },
  detailHtml(d, l) {
    const me = Arms.meta(d), S = l ? l.seller : null; let h = `<div class="ar-det"><div class="kv"><span>سازنده</span><b>${this.makerText(d, S)}</b></div><div class="kv"><span>نقش</span><b>${this.role(d)}</b></div>
      <div class="kv"><span>حساسیت معامله</span><b>${ARMS_SENS[me.sens].fa}</b></div><div class="kv"><span>آستانه‌ی تصویب</span><b>${this.pc(ARMS_SENS[me.sens].th.yes)} موافق</b></div>
      <div class="kv"><span>قیمت هر واحد</span><b>${l ? this.usd(l.unit) : '—'}</b></div>`;
    if (d.kind === 'ads') h += `<p class="muted">${DEF[d.key].desc}</p>`;
    h += d.tech ? '<p class="muted">فقط فناوری ساخت منتقل می‌شود؛ موجودی (Inventory) تغییر نمی‌کند و ساخت از «تولیدات تسلیحات جنگی» با هزینه‌ی واقعی انجام می‌شود.</p>' : '<p class="muted">فقط واحدها منتقل می‌شوند؛ فناوری ساخت منتقل نمی‌شود.</p>';
    return h + '</div>';
  },
  inbox(list) {
    if (!list.length) return '<p class="muted">درخواستی برای پاسخ شما وجود ندارد.</p>';
    return list.map(x => { const d = Arms.d(x.kind, x.key, x.tech), asSeller = x.status === 'awaiting_seller';
      return `<div class="card-box ar-card"><div class="tax-top"><h3>${asSeller ? this.nm(x.buyer) + ' می‌خواهد بخرد' : this.nm(x.seller) + ' می‌خواهد بفروشد'}</h3><span class="chipx">${ARMS_SENS[x.sens].fa}</span></div>
        <p class="ar-item">${this.itemLine(d, x.qty)}</p><div class="kv"><span>قیمت</span><b>${this.usd(x.total)}</b></div>
        <p class="muted">${asSeller ? 'اگر تأیید کنی، معامله به رأی‌گیری جهانی می‌رود.' : 'اگر بپذیری، معامله به رأی‌گیری جهانی می‌رود و مبلغ از خزانه‌ی تو پرداخت می‌شود.'}</p>
        <div class="ar-btns"><button class="btn sm primary" data-aresp="${x.id}" data-yes="1">تأیید</button><button class="btn sm" data-aresp="${x.id}" data-yes="0">رد</button></div></div>`; }).join('');
  },
  mine(S) {
    const me = this.me(), list = S.listings.filter(l => l.seller === me && l.status === 'open').map(l => this.listCard(l)).join('') || '<p class="muted">آگهی فعالی نداری.</p>';
    return `<button class="btn primary wide" data-asell>＋ ثبت تجهیزات یا فناوری برای فروش</button>${list}`;
  },
  hist(S) {
    const me = this.me(), st = S.stat;
    const rows = S.deals.filter(x => !Arms.isOpenStatus(x.status)).slice(0, 25).map(x => { const d = Arms.d(x.kind, x.key, x.tech), s = this.STATUS[x.status] || [x.status, 'mute'], mine = x.seller === me || x.buyer === me;
      return `<button class="card-box ar-card ar-hist ${mine ? 'mine' : ''}" data-adeal="${x.id}"><div class="tax-top"><h3>${this.nm(x.seller)} ← ${this.nm(x.buyer)}</h3><span class="ar-badge ${s[1]}">${s[0]}</span></div>
        <p class="ar-item">${this.itemLine(d, x.qty)} · ${this.usd(x.total)}</p>${x.vote ? `<p class="muted">موافق ${this.pc(x.vote.yes)} · مخالف ${this.pc(x.vote.no)} · ممتنع ${this.pc(x.vote.abs)}</p>` : `<p class="muted">${x.why || ''}</p>`}</button>`; }).join('') || '<p class="muted">هنوز معامله‌ای ثبت نشده است.</p>';
    return `<div class="card-box"><div class="kv"><span>معاملات انجام‌شده</span><b>${fa(st.done || 0, 0)}</b></div><div class="kv"><span>ردشده در رأی‌گیری</span><b>${fa(st.rejected || 0, 0)}</b></div><div class="kv"><span>ارزش کل معاملات</span><b>${this.usd(st.value || 0)}</b></div></div>${rows}`;
  },

  /* ---------- modals ---------- */
  modal(title, html, buttons) {
    const m = $('modal-dip'); m.querySelector('.modal-box').innerHTML = `<h2>${title}</h2><div class="dp-form ar-modal">${html}</div><div id="dip-msg"></div><div class="dp-fbtn">${buttons || ''}<button class="btn" id="dip-x">بستن</button></div>`;
    m.classList.remove('hidden'); $('dip-x').onclick = () => { DipUI.close(); this.refresh(); };
  },
  refresh() { Store.save(); UI.renderAll(); if (typeof MarketUI !== 'undefined' && MarketUI.view === 'arms') MarketUI.render(); },
  voteHtml(D) {
    const v = D.vote; if (!v) return `<p>${D.why || ''}</p>`;
    const grp = (k, t, cls) => `<div class="ar-grp ${cls}"><h4>${t} · ${fa(v.n[k], 0)} کشور</h4>${v.lists[k].map(x => `<div class="ar-vrow"><b>${this.nm(x.id)}</b><small>${x.role ? (x.role === 'seller' ? 'فروشنده' : 'خریدار') : Arms.reasonText(x.rs, k)}</small></div>`).join('') || '<small class="muted">—</small>'}${v.n[k] > v.lists[k].length ? `<small class="muted">و ${fa(v.n[k] - v.lists[k].length, 0)} کشور دیگر با وزن کمتر</small>` : ''}</div>`;
    return `<div class="ar-res ${v.approved ? 'ok' : 'bad'}"><b>${v.approved ? 'Approved — تأیید شد' : 'Rejected — رد شد'}</b>
      <div class="ar-bar"><i class="y" style="width:${v.yes * 100}%"></i><i class="a" style="width:${v.abs * 100}%"></i><i class="n" style="width:${v.no * 100}%"></i></div>
      <div class="ar-pcs"><span class="pos">موافق: ${this.pc(v.yes)}</span><span class="neg">مخالف: ${this.pc(v.no)}</span><span>ممتنع: ${this.pc(v.abs)}</span></div>
      <p class="muted">${ARMS_SENS[v.sens].fa} · آستانه: ${this.pc(v.need)} موافق و دست‌کم ${fa(v.ratio, 2)} برابر مخالفان</p></div>
      ${grp('yes', 'موافقان', 'y')}${grp('no', 'مخالفان', 'n')}${grp('abs', 'ممتنع', 'a')}`;
  },
  showDeal(D) {
    const d = Arms.d(D.kind, D.key, D.tech), s = this.STATUS[D.status] || [D.status, 'mute'], moved = D.status === 'completed';
    this.modal(this.itemLine(d, D.qty), `<p>${this.nm(D.seller)} ← ${this.nm(D.buyer)} · ${this.usd(D.total)}</p><p><span class="ar-badge ${s[1]}">${s[0]}</span> ${moved ? 'پول، موجودی و فناوری منتقل شد.' : ['rejected', 'declined', 'failed'].includes(D.status) ? 'هیچ پول یا تجهیزاتی منتقل نشد.' : ''}</p>${D.why && !moved ? `<p class="muted">${D.why}</p>` : ''}${this.voteHtml(D)}`);
  },
  result(r) {
    if (r && r.pending) { EcoUI.toast('درخواست برای پاسخ ارسال شد.', '🛩 بازار تجهیزات'); this.refresh(); return; }
    if (!r || !r.deal) { EcoUI.toast((r && r.msg) || 'انجام نشد.'); return; }
    Dip.flush(); Store.save(); this.showDeal(r.deal);
  },

  /* ---------- binding ---------- */
  bind(box) {
    box.querySelectorAll('[data-atab]').forEach(b => b.onclick = () => { this.tab = b.dataset.atab; MarketUI.render(); });
    box.querySelectorAll('[data-aflt]').forEach(b => b.onclick = () => { this.filt = b.dataset.aflt; MarketUI.render(); });
    box.querySelectorAll('[data-adet]').forEach(b => b.onclick = () => { this.det[b.dataset.adet] = !this.det[b.dataset.adet]; MarketUI.render(); });
    box.querySelectorAll('[data-acancel]').forEach(b => b.onclick = () => { const r = Arms.cancelListing(Number(b.dataset.acancel), this.me()); EcoUI.toast(r.ok ? 'آگهی لغو شد.' : r.msg); this.refresh(); });
    box.querySelectorAll('[data-abuy]').forEach(b => b.onclick = () => this.buyDialog(Arms.listing(Number(b.dataset.abuy))));
    box.querySelectorAll('[data-aresp]').forEach(b => b.onclick = () => { const r = Arms.respond(Number(b.dataset.aresp), b.dataset.yes === '1'); Store.save(); if (b.dataset.yes === '1') this.result(r); else { EcoUI.toast('رد شد.'); this.refresh(); } });
    box.querySelectorAll('[data-adeal]').forEach(b => b.onclick = () => { const D = Arms.dealById(Number(b.dataset.adeal)); if (D) this.showDeal(D); });
    const rq = box.querySelector('[data-areq-open]'); if (rq) rq.onclick = () => this.openRequest();
    const sl = box.querySelector('[data-asell]'); if (sl) sl.onclick = () => this.sellDialog();
  },
  qtyOf: el => MilUI.parseQty(el.value),
  buyDialog(L) {
    if (!L || L.status !== 'open') { EcoUI.toast('آگهی دیگر فعال نیست.'); return; }
    const d = Arms.d(L.kind, L.key, L.tech), me = Arms.meta(d);
    this.modal('درخواست خرید', `<p><b>${this.nm(L.seller)}</b> · ${this.itemLine(d, L.left)}</p>${L.tech ? '' : `<label>تعداد (حداکثر ${fa(L.left, 0)})<input id="ar-q" type="text" inputmode="numeric" class="qty" value="${L.left}"></label>`}
      <p id="ar-sum" class="muted"></p><p class="muted">خزانه‌ی تو: ${this.usd(gameState.treasury)} · ${ARMS_SENS[me.sens].fa}</p>`, '<button class="btn primary" id="ar-go">ارسال درخواست</button>');
    const inp = $('ar-q'), upd = () => { const q = L.tech ? 1 : Math.min(L.left, this.qtyOf(inp)); $('ar-sum').innerHTML = q ? `مبلغ کل: <b>${this.usd(L.unit * q)}</b>` : ''; };
    if (inp) inp.oninput = upd; upd();
    $('ar-go').onclick = () => { const q = L.tech ? 1 : this.qtyOf(inp); if (!(q >= 1)) { $('dip-msg').innerHTML = '<p class="note">تعداد معتبر نیست.</p>'; return; }
      const r = Arms.request(this.me(), L.seller, d, q, L.id); Store.save(); if (!r.deal) { $('dip-msg').innerHTML = `<div class="dp-result bad">${r.msg || 'انجام نشد.'}</div>`; return; } DipUI.close(); this.result(r); };
  },
  picker(id) { return `<label>کشور<input id="${id}" type="search" placeholder="نام کشور…" autocomplete="off"></label><div id="${id}-res" class="ar-pick"></div><input type="hidden" id="${id}-val">`; },
  bindPicker(id) {
    const inp = $(id), res = $(id + '-res'), val = $(id + '-val');
    inp.oninput = () => { val.value = ''; const hits = MilUI.search(inp.value); res.innerHTML = hits.map(c => `<button type="button" class="chip" data-pk="${c.id}">${c.flagEmoji || ''} ${c.nameFa}</button>`).join('');
      res.querySelectorAll('[data-pk]').forEach(b => b.onclick = () => { val.value = b.dataset.pk; inp.value = Dip.name(b.dataset.pk); res.innerHTML = ''; if (inp.onchange) inp.onchange(); }); };
  },
  itemOptions: items => items.map(d => `<option value="${Arms.idOf(d)}">${Arms.meta(d).icon} ${Arms.meta(d).fa}</option>`).join(''),
  openRequest() {
    this.modal('درخواست خرید از یک کشور', `${this.picker('ar-seller')}<label>مورد<select id="ar-item">${this.itemOptions(Arms.all())}</select></label><label>تعداد<input id="ar-q" type="text" inputmode="numeric" class="qty" value="1"></label><p id="ar-sum" class="muted"></p>`, '<button class="btn primary" id="ar-go">ارسال درخواست</button>');
    this.bindPicker('ar-seller');
    const upd = () => { const sid = $('ar-seller-val').value, d = Arms.fromId($('ar-item').value); if (!sid) { $('ar-sum').textContent = 'فروشنده را انتخاب کن.'; return; } const q = d.tech ? 1 : Math.max(1, this.qtyOf($('ar-q'))), qq = Arms.quote(sid, d, q, null);
      $('ar-sum').innerHTML = `قیمت پیشنهادی: <b>${this.usd(qq.total)}</b> (${this.usd(qq.unit)} برای هر واحد)؛ از سیستم قیمت‌گذاری بازار محاسبه می‌شود.`; };
    $('ar-item').onchange = upd; $('ar-q').oninput = upd; $('ar-seller').onchange = upd;
    $('ar-go').onclick = () => { const sid = $('ar-seller-val').value, d = Arms.fromId($('ar-item').value); if (!sid) { $('dip-msg').innerHTML = '<p class="note">فروشنده را انتخاب کن.</p>'; return; }
      const r = Arms.request(this.me(), sid, d, d.tech ? 1 : this.qtyOf($('ar-q')), null); Store.save(); if (!r.deal) { $('dip-msg').innerHTML = `<div class="dp-result bad">${r.msg || 'انجام نشد.'}</div>`; return; } DipUI.close(); this.result(r); };
  },
  sellDialog() {
    const n = Military.nodeOf(gameState, this.me()), items = Arms.all().filter(d => d.tech ? Arms.have(n, d) : Arms.free(n, d) > 0);
    if (!items.length) { EcoUI.toast('تجهیزات یا فناوری قابل فروش نداری.'); return; }
    this.modal('ثبت برای فروش', `<label>مورد<select id="ar-item">${this.itemOptions(items)}</select></label><label>تعداد<input id="ar-q" type="text" inputmode="numeric" class="qty" value="1"></label>
      <label>قیمت درخواستی<select id="ar-ask"><option value="0.9">۱۰٪ زیر قیمت بازار</option><option value="1" selected>قیمت بازار</option><option value="1.1">۱۰٪ بالاتر</option><option value="1.25">۲۵٪ بالاتر</option></select></label>
      <label>خریدار<select id="ar-to"><option value="all">همه‌ی کشورها (آگهی عمومی)</option><option value="one">یک کشور مشخص (پیشنهاد مستقیم)</option></select></label><div id="ar-pk" hidden>${this.picker('ar-buyer')}</div><p id="ar-sum" class="muted"></p>`, '<button class="btn primary" id="ar-go">ثبت</button>');
    this.bindPicker('ar-buyer');
    const upd = () => { const d = Arms.fromId($('ar-item').value), q = d.tech ? 1 : Math.min(Arms.free(n, d), Math.max(1, this.qtyOf($('ar-q')))), qq = Arms.quote(this.me(), d, q, Number($('ar-ask').value));
      $('ar-sum').innerHTML = `موجودی آزاد: ${d.tech ? '—' : fa(Arms.free(n, d), 0)} · قیمت: <b>${this.usd(qq.total)}</b>`; $('ar-pk').hidden = $('ar-to').value !== 'one'; };
    ['ar-item', 'ar-ask', 'ar-to'].forEach(i => { $(i).onchange = upd; }); $('ar-q').oninput = upd; upd();
    $('ar-go').onclick = () => { const d = Arms.fromId($('ar-item').value), q = d.tech ? 1 : this.qtyOf($('ar-q')), ask = Number($('ar-ask').value);
      if ($('ar-to').value === 'one') { const b = $('ar-buyer-val').value; if (!b) { $('dip-msg').innerHTML = '<p class="note">خریدار را انتخاب کن.</p>'; return; }
        const r = Arms.offer(this.me(), b, d, q, { ask }); Store.save(); if (!r.deal) { $('dip-msg').innerHTML = `<div class="dp-result bad">${r.msg || 'انجام نشد.'}</div>`; return; } DipUI.close(); this.result(r); return; }
      const r = Arms.list(this.me(), d, q, { ask }); Store.save(); if (!r.ok) { $('dip-msg').innerHTML = `<div class="dp-result bad">${r.msg}</div>`; return; }
      DipUI.close(); EcoUI.toast('آگهی ثبت شد.', '🛩 بازار تجهیزات'); this.tab = 'mine'; this.refresh(); };
  },

  /* ---------- military tab: «🛡️ پدافند هوایی» ---------- */
  profileBars: s => Defense.profile(s).map(p => `<div class="ar-pr"><span>${p.fa}</span><div class="meter"><i style="width:${p.pct}%"></i></div><b>${fa(p.pct, 0)}</b></div>`).join(''),
  sysCard(s, n) {
    const A = Defense.A(n.eco) || { tech: {}, inv: {} }, tech = !!A.tech[s.key], inv = A.inv[s.key] || 0, q = Defense.queued(n.eco, s.key), open = this.det['S' + s.key];
    return `<div class="card-box ar-card ar-sys"><div class="tax-top"><h3>${s.fa} ${s.icon}</h3><span class="chipx">${fa(inv, 0)} واحد</span></div>
      <p class="muted">ساخت ${s.makerFa} · نقش: ${s.role}</p>
      <div class="kv"><span>Technology</span><b class="${tech ? 'pos' : ''}">${tech ? 'Unlocked' : '🔒 Locked'}</b></div><div class="kv"><span>Inventory</span><b>${fa(inv, 0)}${q ? ` <small class="muted">(+${fa(q, 0)} در تولید)</small>` : ''}</b></div>
      <p>${s.desc}</p>${open ? `<div class="ar-det">${this.profileBars(s)}
        <div class="kv"><span>برد مؤثر / ارتفاع</span><b>${fa(s.range, 0)} / ${fa(s.alt, 0)} کیلومتر</b></div><div class="kv"><span>زمان واکنش</span><b>${fa(s.react, 0)} ثانیه</b></div>
        <div class="kv"><span>درگیری همزمان هر واحد</span><b>${fa(s.simul, 0)}</b></div><div class="kv"><span>هزینه‌ی ساخت</span><b>${money(s.price)}</b></div><div class="kv"><span>هزینه‌ی نگهداری سالانه</span><b>${money(s.price * s.upkeep)}</b></div>
        <div class="kv"><span>زمان ساخت</span><b>${fa(s.months, 0)} ماه</b></div><div class="kv"><span>مصرف مهمات مشترک هر رهگیری</span><b>${s.energy ? 'انرژی (برق)' : fa(s.ammoUse, 2)}</b></div>${s.env ? `<div class="kv"><span>وابستگی به شرایط محیطی</span><b>${fa(Math.round(s.env * 100), 0)}٪</b></div>` : ''}</div>` : ''}
      <div class="ar-btns"><button class="btn sm" data-adet="S${s.key}">${open ? 'بستن جزئیات' : 'جزئیات'}</button></div></div>`;
  },
  adsPage(n) {
    const e = n.eco, m = e.mil, list = DEF_SYSTEMS.slice().sort((a, b) => (Defense.inv(e, b.key) - Defense.inv(e, a.key)) || (Number(Defense.hasTech(e, b.key)) - Number(Defense.hasTech(e, a.key))));
    const cov = [['rocket', 'راکت'], ['cruise', 'کروز'], ['ballistic', 'بالستیک'], ['hypersonic', 'هایپرسونیک']].map(([k, t]) => `<div class="kv"><span>پوشش تخصصی در برابر ${t}</span><b>${Defense.total(e) ? this.pc(Defense.coverage(e, k)) : '—'}</b></div>`).join('');
    return `<h2>🛡️ پدافند هوایی</h2><div class="card-box"><div class="tax-top"><h3>پدافند عمومی</h3><span class="chipx">${fa(m.def.systems, 0)} سامانه</span></div>
      <p class="muted">سامانه‌ی پایه‌ی بازی؛ برای همه‌ی کشورها هست، به فناوری خاصی نیاز ندارد و همان مهمات مشترک را مصرف می‌کند. سامانه‌های تخصصی پیش از آن وارد درگیری می‌شوند و باقی‌مانده را پدافند عمومی می‌گیرد.</p>
      <div class="kv"><span>مهمات مشترک پدافند</span><b>${fa(m.def.ammo, 0)} از ${fa(Military.ammoCap(e), 0)}</b></div>${cov}</div>
      ${list.map(s => this.sysCard(s, n)).join('')}
      <p class="muted eco-note">سامانه‌ی تخصصی را از «تولیدات تسلیحات جنگی» بساز (نیازمند فناوری) یا از «بازار جهانی ← بازار تجهیزات جنگی» بخر. خرید واحد، فناوری ساخت نمی‌دهد.</p>`;
  },
  // production cards: same markup / classes as the missile cards, so MilUI.bind drives them
  prodCards(n) {
    const e = n.eco;
    const cards = DEF_SYSTEMS.map(s => {
      const id = 'ads:' + s.key, tech = Defense.hasTech(e, s.key), inv = Defense.inv(e, s.key);
      if (!tech) return `<div class="card-box prod-item off"><div class="tax-top"><h3>🛡️ ${s.fa} ${s.icon}</h3><span class="chipx">${fa(inv, 0)} موجود</span></div><p class="muted">ساخت ${s.makerFa}</p><button class="btn wide" disabled>🔒 Technology Required</button></div>`;
      const u = Military.unit('ads', s.key), info = Military.maxInfo(n, 'ads', s.key);
      const lim = info.max <= 0 ? `محدودکننده: ${MilUI.LIMIT[info.limit] || ''}` : (info.limit === 'money' ? '' : `محدودکننده: ${MilUI.LIMIT[info.limit]}`);
      return `<div class="card-box prod-item" data-pid="${id}"><div class="tax-top"><h3>🛡️ ${s.fa} ${s.icon}</h3><span class="chipx">${fa(inv, 0)} موجود</span></div>
        <p class="muted prod-sub">${s.role} · ساخت ${s.makerFa}</p>${MilUI.row('هزینه', money(u.price))}${MilUI.row('آهن', fa(u.iron, 2))}${MilUI.row('نفت', fa(u.oil, 2))}
        <p class="muted prod-sub">زمان تولید ${fa(u.months, 0)} ماه · خط تولید آزاد ${fa(Defense.lineFree(e), 0)} از ${fa(Defense.lineCap(e), 0)} · ظرفیت استقرار آزاد ${fa(Defense.infraFree(e), 0)}</p>
        <p class="prod-max">حداکثر ساخت با منابع فعلی: <b>${fa(info.max, 0)} واحد</b></p>${lim ? `<p class="muted prod-sub">${lim}</p>` : ''}
        <div class="qty-row"><input type="text" inputmode="numeric" class="qty" placeholder="تعداد" aria-label="تعداد ${s.fa}"><button class="btn" data-pmax="${id}" ${info.max > 0 ? '' : 'disabled'}>حداکثر</button><button class="btn primary" data-pgo="${id}" ${info.max > 0 ? '' : 'disabled'}>Produce ${s.fa}</button></div><div class="tp-sub pq"></div></div>`;
    }).join('');
    return `<h3 class="ar-sec">🛡️ سامانه‌های پدافندی تخصصی</h3>${cards}`;
  }
};

// ---- hooks into the military tab (home card, page, overview lines) ----
(function () {
  if (typeof MilUI === 'undefined') return;
  const home = MilUI.home;
  MilUI.home = function (n) {
    const h = home.call(this, n), inv = Defense.total(n.eco);
    const card = `<button class="mil-card" data-mview="ads"><span class="mil-ic">🛡️</span><span class="mil-tx"><b>پدافند هوایی</b><small>پدافند عمومی و سامانه‌های تخصصی</small><em>${fa(n.eco.mil.def.systems, 0)} عمومی · ${fa(inv, 0)} تخصصی</em></span><span class="mil-ar">‹</span></button>`;
    return h.replace(/<\/div>$/, card + '</div>');
  };
  MilUI.ads = function (n) { return ArmsUI.adsPage(n); };
  const inv = MilUI.inv;
  MilUI.inv = function (n) {
    const h = inv.call(this, n), e = n.eco, rows = DEF_SYSTEMS.filter(s => Defense.inv(e, s.key) > 0).map(s => `<div class="kv"><span>🛡️ ${s.fa} ${s.icon}</span><b>${fa(Defense.inv(e, s.key), 0)} واحد</b></div>`).join('');
    return rows ? h + `<div class="card-box"><h3>🛡️ پدافند تخصصی</h3>${rows}</div>` : h;
  };
  const bind = MilUI.bind;
  MilUI.bind = function (box, n) {
    bind.call(this, box, n);
    box.querySelectorAll('[data-adet]').forEach(b => b.onclick = () => { ArmsUI.det[b.dataset.adet] = !ArmsUI.det[b.dataset.adet]; this.render(); });
  };
})();
