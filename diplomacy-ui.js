'use strict';
/* =========================================================
 * Diplomacy UI (v0.10.2): menu "🤝 دیپلماسی" — the foreign-policy room of the country.
 * Shows only real system state (Dip.*) and calls the same Dip.act / Dip.respond / Dip.counter ... as the AI.
 * Hub: situation summary, alerts (offers, wars), 7 section cards. Section pages: relations (Country Diplomacy Cards), treaties, trade contracts
 * (active + history), sanctions (+ who imposes / joins / helps), intelligence, financial aid, threats and tensions.
 * Country page = «مدیریت روابط»: political decisions as cards. Dialogs: one modal; a sanction is always previewed before it is imposed.
 * ======================================================= */
const DipUI = {
  page: 'home', sec: null, id: null, back: null, q: '', open: {},
  me() { return gameState.selectedCountry; },
  fl(id, cls = '') { const c = Dip.cinfo(id); return c ? `<span class="dp-fl ${cls}">${flagEl(c).outerHTML}<b>${c.nameFa}</b></span>` : id; },
  relCls(r) { return r >= 50 ? 'pos' : r >= 20 ? 'pos2' : r > -20 ? 'neu' : r > -50 ? 'cold' : 'neg'; },
  chip(r) { const l = Dip.label(r); return `<span class="dp-rel ${this.relCls(r)}">${this.ltr(fa(r, 0))} · ${l.fa}</span>`; },
  ltr: x => `<bdi dir="ltr">${x}</bdi>`,   // signs and % keep their place inside right-to-left text
  signed(v) { return this.ltr((v > 0 ? '+' : v < 0 ? '−' : '') + fa(Math.abs(v), 0)); },
  sp(v, d = 1) { const a = Math.abs(v) < Math.pow(10, -d) / 2 ? 0 : v; return this.ltr((a > 0 ? '+' : a < 0 ? '−' : '') + fa(Math.abs(a), d) + '٪'); },
  ago(m) { const n = Dip.month(gameState) - m; return n <= 0 ? 'همین الان' : n < 12 ? `${fa(n, 0)} ماه پیش` : `${fa(Math.round(n / 12 * 10) / 10, 1)} سال پیش`; },
  until(m) { const n = m - Dip.month(gameState); return n <= 0 ? 'اکنون' : n < 12 ? `${fa(n, 0)} ماه دیگر` : `${fa(Math.round(n / 12 * 10) / 10, 1)} سال دیگر`; },
  mdate(m) { return dateText(new Date(Date.UTC(Math.floor(m / 12), m % 12, 1))); },
  rname(k) { return k === 'cash' ? 'کمک مالی' : (RESOURCES.find(r => r.key === k) || { fa: k }).fa; },

  /* ---------------- trade price vs market (v0.10.2) ---------------- */
  // «قیمت نسبت به بازار» spelled out: market price, contract price and the difference in words
  priceNote(price, market) {
    if (!(market > 0) || !(price > 0)) return '';
    const d = (price / market - 1) * 100, txt = Math.abs(d) < 0.05 ? 'برابر با قیمت بازار' : `${fa(Math.abs(d), 1)}٪ ${d < 0 ? 'ارزان‌تر' : 'گران‌تر'}`;
    return `<div class="dp-price"><div><span>قیمت بازار</span><b>${money(market)} / واحد</b></div><div><span>قیمت قرارداد</span><b>${money(price)} / واحد</b></div><div class="${d < -0.05 ? 'pos' : d > 0.05 ? 'neg' : ''}"><span>نسبت به بازار</span><b>${txt}</b></div></div>`;
  },
  totalValue: c => c.qty * c.price * 2 * c.years,

  /* ---------------- contract cards (active + history) ---------------- */
  contractCard(c, me, cancel) {
    const goods = c.res !== 'cash', mine = c.seller === me, other = c.buyer === me ? c.seller : c.buyer, st = CONTRACT_STATUS[c.status] || c.status;
    const title = goods ? `${mine ? '📤 فروش' : '📥 خرید'} ${this.rname(c.res)}` : (mine ? '💰 پرداخت کمک مالی' : '💰 دریافت کمک مالی');
    const cause = c.status === 'failed' ? (c.cause === 'war' ? 'بر اثر جنگ متوقف شد' : 'بر اثر تحریم متوقف شد') : c.status === 'cancelled' && c.cancelBy ? `لغو از سوی ${Dip.name(c.cancelBy)}` : c.status === 'expired' ? 'مدت تمام شد اما بخش بزرگی تحویل نشد' : '';
    const kv = (l, v) => `<div><span>${l}</span><b>${v}</b></div>`;
    return `<div class="dp-ct ${c.status}"><div class="dp-ct-h">${this.fl(other)}<em class="dp-st st-${c.status}">${st}</em></div><div class="dp-ct-t">${title}</div>
      <div class="dp-ct-g">${kv('مقدار', goods ? `${fa(c.qty, 1)} واحد در ۶ ماه` : `${money(c.qty)} در ۶ ماه`)}${goods ? kv('قیمت واحد', money(c.price)) : ''}${kv('ارزش کل', money(this.totalValue(c)))}${kv('مدت', `${fa(c.years, 0)} سال`)}
        ${kv('وضعیت', st)}${kv('تاریخ شروع', this.mdate(c.start))}${kv('تاریخ پایان', this.mdate(c.endedAt != null ? c.endedAt : c.end))}${c.status !== 'active' ? kv('تحویل / پرداخت', `${goods ? fa(c.delivered, 1) + ' واحد · ' : ''}${money(c.paid)}`) : ''}</div>
      ${goods && c.market ? this.priceNote(c.price, c.market) : ''}${cause ? `<p class="muted dp-cause">${cause}</p>` : ''}${cancel && c.status === 'active' ? `<button class="mini" data-cancelc="${c.id}">لغو قرارداد</button>` : ''}</div>`;
  },
  contractLists(me, filter) {
    const all = Dip.contractsOf(me).filter(c => !filter || c.buyer === filter || c.seller === filter);
    const act = all.filter(c => c.status === 'active').sort((a, b) => b.start - a.start), his = all.filter(c => c.status !== 'active').sort((a, b) => (b.endedAt || 0) - (a.endedAt || 0));
    return { act, his };
  },

  /* ---------------- rendering ---------------- */
  render() {
    const box = $('dip-root'); if (!box || !gameState.selectedCountry) return; Dip.ensure(gameState); Dip.fresh();
    box.innerHTML = this.page === 'country' && this.id ? this.countryHtml(this.id) : this.page === 'sec' ? this.secHtml(this.sec) : this.homeHtml();
    this.bind(box);
  },
  section(key, title, body, count, open) {
    const o = this.open[key] != null ? this.open[key] : open;
    return `<details class="dp-sec" data-k="${key}" ${o ? 'open' : ''}><summary>${title}${count != null ? `<em>${fa(count, 0)}</em>` : ''}</summary><div class="dp-body">${body || '<p class="muted">موردی نیست.</p>'}</div></details>`;
  },
  rowC(id, extra = '') { const r = Dip.rel(this.me(), id); return `<button class="dp-row" data-go="${id}">${this.fl(id)}<span class="dp-end">${extra}${this.chip(r)}</span></button>`; },
  // Country Diplomacy Card
  cdc(id) {
    const me = this.me(), r = Dip.rel(me, id), L = Dip.label(r), tn = Dip.tens(me, id), war = Dip.atWar(me, id);
    const ally = Dip.alliesOf(me).includes(id) || Dip.alliancesOf(me).some(a => a.members.includes(id)), sh = Dip.tradeShare(me, id), nc = Dip.contractsOf(me).filter(c => c.status === 'active' && (c.buyer === id || c.seller === id)).length;
    const trade = nc >= 2 || sh > 0.06 ? 'بالا' : nc === 1 || sh > 0.02 ? 'متوسط' : sh > 0.004 ? 'پایین' : 'ندارد', tens = war ? 'جنگ' : tn >= 40 ? 'بالا' : tn >= 12 ? 'متوسط' : 'پایین';
    const f = (k, v, c = '') => `<div><span>${k}</span><b class="${c}">${v}</b></div>`;
    return `<div class="dp-cdc ${this.relCls(r)}"><div class="dp-cdc-h">${this.fl(id)}</div><div class="dp-cdc-g">${f('روابط', this.signed(r), this.relCls(r))}${f('وضعیت', L.fa.replace('روابط ', ''))}${f('اتحاد', ally ? 'فعال' : 'ندارد', ally ? 'pos' : '')}${f('تجارت', trade)}${f('تنش', tens, tens === 'بالا' || tens === 'جنگ' ? 'neg' : '')}</div><button class="btn dp-manage" data-go="${id}">مدیریت روابط</button></div>`;
  },
  tensions(me) { return Dip.ids().filter(x => x !== me && (Dip.atWar(me, x) || Dip.tens(me, x) >= 40)); },
  homeHtml() {
    const me = this.me(), O = Dip.overview(me), d = Dip.ensure(gameState), cell = (n, t, k) => `<div class="dp-cell ${k || ''}"><b>${fa(n, 0)}</b><span>${t}</span></div>`;
    const nSanc = O.sanctionsIn.length + O.sanctionsOut.length, nTen = this.tensions(me).length, unseen = Dip.unseenSpy().length;
    const card = (k, ic, t, sub, n, cls) => `<button class="dp-sc ${cls || ''}" data-sec="${k}"><i>${ic}</i><span><b>${t}</b><small>${sub}</small></span>${n != null ? `<em>${fa(n, 0)}</em>` : ''}</button>`;
    const wars = O.wars.map(w => { const o = w.a === me || (w.sideA || []).includes(me) ? w.b : w.a; return `<div class="dp-line"><span>⚔️ جنگ با ${this.fl(o)}<small> · ${fa(Dip.monthsAt(w), 0)} ماه</small></span><button class="mini" data-peace="${o}">پیشنهاد صلح</button></div>`; }).join('');
    const nAid = d.contracts.filter(c => c.kind === 'aid' && c.status === 'active' && (c.buyer === me || c.seller === me)).length;
    return `<div class="dp-hero"><div class="dp-hero-t"><small>🌍 سیاست خارجی</small><h2>وضعیت روابط خارجی</h2></div><div class="dp-hero-c">${this.fl(me)}</div>
        <div class="dp-sum">${cell(O.allies.length, 'متحدان')}${cell(O.pacts.length + O.alliances.length, 'پیمان‌ها')}${cell(nSanc, 'تحریم‌های فعال')}${cell(O.contracts.length, 'قراردادهای فعال')}${cell(O.spy.length, 'عملیات اطلاعاتی')}${cell(nTen, 'تنش‌های مهم', nTen ? 'bad' : '')}</div></div>
      ${O.offers.length ? `<div class="dp-alert"><h3>📨 درخواست‌ها و پیشنهادها <em>${fa(O.offers.length, 0)}</em></h3>${O.offers.map(o => this.offerHtml(o)).join('')}</div>` : ''}
      ${O.wars.length ? `<div class="dp-alert bad"><h3>⚔️ جنگ‌ها</h3>${wars}</div>` : ''}
      <div class="dp-search"><input id="dip-q" type="search" placeholder="جست‌وجوی کشور برای مدیریت روابط (فارسی یا English)" value="${this.q.replace(/"/g, '&quot;')}" autocomplete="off"><div id="dip-res">${this.searchHtml()}</div></div>
      <div class="dp-secs">${card('rel', '🌐', 'روابط خارجی', `${fa(O.friends.length, 0)} دوست · ${fa(O.enemies.length, 0)} دشمن`, O.friends.length + O.enemies.length)}
        ${card('pact', '🛡️', 'اتحادها و پیمان‌ها', `${fa(O.allies.length, 0)} متحد`, O.pacts.length + O.alliances.length)}
        ${card('contr', '📦', 'قراردادهای تجاری', `${fa(O.contracts.length, 0)} فعال`, O.contracts.length)}
        ${card('sanc', '🚫', 'تحریم‌ها', `${fa(O.sanctionsIn.length, 0)} علیه ما · ${fa(O.sanctionsOut.length, 0)} از سوی ما`, nSanc)}
        ${card('spy', '🕵️', 'عملیات اطلاعاتی', unseen ? `${fa(unseen, 0)} نتیجهٔ تازه` : `${fa(O.spy.length, 0)} در حال اجرا`, O.spy.length, unseen ? 'hot' : '')}
        ${card('aid', '💰', 'کمک‌های مالی', `${fa(nAid, 0)} قرارداد فعال`, nAid)}
        ${card('threat', '⚠️', 'تهدیدها و تنش‌ها', nTen ? `${fa(nTen, 0)} مورد مهم` : 'وضعیت آرام', nTen, nTen ? 'warn' : '')}</div>
      ${this.section('log', '🕘 اقدامات اخیر', Dip.recent(8).map(l => `<div class="dp-line"><span>${l.text}</span><small>${this.ago(l.m)}</small></div>`).join(''), null, false)}
      ${this.section('infl', '🏛️ نفوذ دیپلماتیک جهان', this.influenceHtml(me), null, false)}`;
  },
  influenceHtml(me) {
    const inf = Dip.influenceMap(), rank = Object.entries(inf).sort((a, b) => b[1] - a[1]), mine = rank.findIndex(x => x[0] === me) + 1;
    return rank.slice(0, 5).map(([id, v], i) => `<div class="dp-line"><span>${fa(i + 1, 0)}. ${this.fl(id)}</span><b>${fa(v, 1)}</b></div>`).join('') + (mine > 5 ? `<div class="dp-line dp-me"><span>${fa(mine, 0)}. ${this.fl(me)}</span><b>${fa(inf[me], 1)}</b></div>` : '');
  },
  searchHtml() {
    const q = this.q.trim().toLowerCase(); if (!q) return '';
    const fix = s => String(s || '').replace(/ي/g, 'ی').replace(/ك/g, 'ک').toLowerCase(), qq = fix(q);
    const hit = COUNTRIES.filter(c => c.id !== this.me() && (fix(c.nameFa).includes(qq) || fix(c.nameEn).includes(qq))).slice(0, 8);
    return hit.length ? hit.map(c => this.cdc(c.id)).join('') : '<p class="muted">کشوری پیدا نشد.</p>';
  },

  /* ---------------- section pages ---------------- */
  SEC: { rel: ['🌐', 'روابط خارجی'], pact: ['🛡️', 'اتحادها و پیمان‌ها'], contr: ['📦', 'قراردادهای تجاری'], sanc: ['🚫', 'تحریم‌ها'], spy: ['🕵️', 'عملیات اطلاعاتی'], aid: ['💰', 'کمک‌های مالی'], threat: ['⚠️', 'تهدیدها و تنش‌ها'] },
  secHtml(k) {
    const me = this.me(), O = Dip.overview(me), d = Dip.ensure(gameState), S = this.SEC[k] || this.SEC.rel; let body = '';
    const cards = (arr, max) => arr.slice(0, max).map(x => this.cdc(x.id || x)).join('') || '<p class="muted">موردی نیست.</p>';
    if (k === 'rel') {
      const fr = O.friends.filter(x => !O.allies.includes(x.id));
      body = `<div class="dp-search"><input id="dip-q" type="search" placeholder="جست‌وجوی کشور" value="${this.q.replace(/"/g, '&quot;')}" autocomplete="off"><div id="dip-res">${this.searchHtml()}</div></div>`
        + this.section('r-al', '🟢 متحدان', cards(O.allies, 12), O.allies.length, true) + this.section('r-fr', '🤝 دوستان', cards(fr, 12), fr.length, false)
        + this.section('r-rv', '🟠 رقبا', cards(O.rivals, 10), O.rivals.length, false) + this.section('r-en', '🔴 دشمنان', cards(O.enemies, 12), O.enemies.length, false);
    } else if (k === 'pact') {
      const pr = O.pacts.map(p => { const o = p.a === me ? p.b : p.a; return `<div class="dp-line"><span>${p.type === 'defense' ? '🛡️ پیمان دفاعی' : '🕊️ عدم تجاوز'} · ${this.fl(o)}</span><small>${p.end != null ? 'تا ' + this.until(p.end) : 'بدون مدت'}</small><button class="mini" data-cancelp="${p.id}">لغو</button></div>`; }).join('');
      const al = O.alliances.map(a => { const others = a.members.filter(x => x !== me); return `<div class="dp-line"><span>🤝 ${a.name}<small> · ${others.slice(0, 4).map(x => Dip.name(x)).join('، ')}${others.length > 4 ? ' و ' + fa(others.length - 4, 0) + ' کشور دیگر' : ''}</small></span><button class="mini" data-leave="${a.id}">خروج</button></div>`; }).join('');
      body = `<div class="dp-card"><h3>🤝 اتحادها <em>${fa(O.alliances.length, 0)}</em></h3>${al || '<p class="muted">اتحادی نداری.</p>'}<p class="muted">اتحاد میان دو کشور مستقیم است: به‌محض پذیرش طرف مقابل، برای هر دو کشور فعال می‌شود.</p></div><div class="dp-card"><h3>📜 پیمان‌ها <em>${fa(O.pacts.length, 0)}</em></h3>${pr || '<p class="muted">پیمانی نداری.</p>'}</div>`;
    } else if (k === 'contr') {
      const L = this.contractLists(me);
      body = `<div class="dp-card"><h3>✅ قراردادهای فعال <em>${fa(L.act.length, 0)}</em></h3>${L.act.map(c => this.contractCard(c, me, true)).join('') || '<p class="muted">قرارداد فعالی نیست. برای ساخت قرارداد، وارد «مدیریت روابط» یک کشور شو.</p>'}</div>
        <div class="dp-card"><h3>🗂️ تاریخچهٔ قراردادها <em>${fa(L.his.length, 0)}</em></h3>${L.his.slice(0, 30).map(c => this.contractCard(c, me, false)).join('') || '<p class="muted">هنوز قراردادی تمام یا لغو نشده است.</p>'}</div>`;
    } else if (k === 'sanc') {
      const all = d.sanctions.filter(s => s.by === me || s.target === me || s.coalition.some(c => c.id === me));
      body = all.map(s => `<div class="dp-card"><h3>${s.target === me ? '🚫 علیه ما' : s.by === me ? '🚫 ما تحریم کرده‌ایم' : '🚫 به تحریم پیوسته‌ایم'}: ${this.fl(s.target === me ? s.by : s.target)}</h3><p class="muted">${SANC.levelFa[s.level]} · ${s.domains.map(x => SANC.domainFa[x]).join('، ')} · از ${this.mdate(s.start)}</p>${this.rolesHtml(s)}
        <div class="dp-btns">${s.by === me || s.coalition.some(c => c.id === me) ? `<button class="mini" data-lift="${s.id}">لغو</button>` : ''}${s.target === me ? `<button class="mini" data-neg="${s.id}">مذاکره</button>` : ''}</div></div>`).join('') || '<div class="dp-card"><p class="muted">تحریمی در کار نیست.</p></div>';
      body += this.counterHtml(me);
    } else if (k === 'spy') {
      const run = O.spy.map(o => `<div class="dp-line"><span>${Dip.spyKinds[o.kind].icon} ${Dip.spyKinds[o.kind].fa} · ${this.fl(o.target)}</span><small>پایان ${this.until(o.due)}</small></div>`).join('');
      body = `<div class="dp-card"><h3>⏳ در حال اجرا <em>${fa(O.spy.length, 0)}</em></h3>${run || '<p class="muted">عملیاتی در حال اجرا نیست. از «مدیریت روابط» یک کشور، عملیات اطلاعاتی را آغاز کن.</p>'}</div>
        <div class="dp-card"><h3>📋 نتایج عملیات</h3>${d.spyLog.map(x => this.spyReport(x, false)).join('') || '<p class="muted">هنوز نتیجه‌ای ثبت نشده.</p>'}</div>`;
    } else if (k === 'aid') {
      const ac = d.contracts.filter(c => c.kind === 'aid' && (c.buyer === me || c.seller === me)).sort((a, b) => (a.status === 'active' ? 0 : 1) - (b.status === 'active' ? 0 : 1) || b.start - a.start);
      const lg = d.log.filter(l => (l.type === 'aid_give' || l.type === 'aid_ask') && l.ok && (l.a === me || l.b === me)).slice(0, 8).map(l => `<div class="dp-line"><span>${l.text}</span><small>${this.ago(l.m)}</small></div>`).join('');
      body = `<div class="dp-card"><h3>💰 قراردادهای مالی</h3>${ac.map(c => this.contractCard(c, me, true)).join('') || '<p class="muted">قرارداد مالی نداریم.</p>'}</div><div class="dp-card"><h3>🕘 کمک‌های اخیر</h3>${lg || '<p class="muted">موردی ثبت نشده.</p>'}</div>
        <div class="dp-search"><input id="dip-q" type="search" placeholder="جست‌وجوی کشور برای کمک مالی" value="${this.q.replace(/"/g, '&quot;')}" autocomplete="off"><div id="dip-res">${this.searchHtml()}</div></div>`;
    } else if (k === 'threat') {
      const rows = Dip.ids().filter(x => x !== me).map(x => ({ id: x, t: Dip.tens(me, x), war: Dip.atWar(me, x) })).filter(x => x.war || x.t >= 12).sort((a, b) => (b.war - a.war) || b.t - a.t).slice(0, 14);
      const lg = d.log.filter(l => l.type === 'threat' && (l.a === me || l.b === me)).slice(0, 6).map(l => `<div class="dp-line"><span>${l.text}</span><small>${this.ago(l.m)}</small></div>`).join('');
      body = `<div class="dp-card"><h3>⚔️ جنگ‌ها</h3>${O.wars.map(w => { const o = w.a === me || (w.sideA || []).includes(me) ? w.b : w.a; return `<div class="dp-line"><span>⚔️ ${this.fl(o)}<small> · ${fa(Dip.monthsAt(w), 0)} ماه</small></span><button class="mini" data-peace="${o}">پیشنهاد صلح</button></div>`; }).join('') || '<p class="muted">در جنگ نیستیم.</p>'}</div>
        <div class="dp-card"><h3>🌡️ تنش با کشورها</h3>${rows.map(x => `<button class="dp-row" data-go="${x.id}">${this.fl(x.id)}<span class="dp-end"><span class="dp-tag ${x.war || x.t >= 40 ? 'bad' : ''}">${x.war ? 'در جنگ' : Dip.stage(x.t)} (${fa(x.t, 0)})</span></span></button>`).join('') || '<p class="muted">تنش قابل‌توجهی نیست.</p>'}</div>
        <div class="dp-card"><h3>🕘 تهدیدهای اخیر</h3>${lg || '<p class="muted">تهدیدی ثبت نشده.</p>'}</div>`;
    }
    return `<button class="mini back" data-back="1">← سیاست خارجی</button><div class="dp-head"><h2>${S[0]} ${S[1]}</h2><span class="muted">${this.fl(me)}</span></div>${body}`;
  },
  counterHtml(me) {
    const myS = Dip.sanctionsOn(me), fx = gameState.eco && gameState.eco.dipFx; if (!myS.length) return '';
    // v0.11.3: only two counter-measures are offered. «تغییر شرکای تجاری» is a real one-year policy: one payment, locked for a year.
    const st = Dip.shiftState(me), ts = Dip.shiftOf(me), cost = SANC.counterCost.diversify * SHIFT.costMul * Dip.revenueOf(me);
    const shiftBtn = !st.active ? `<button class="mini" data-counter="diversify">تغییر شرکای تجاری · ${money(cost)}</button>`
      : st.locked ? `<button class="mini" disabled>🔒 سیاست فعال است · تا ${this.until(st.lockEnd)}</button>`
      : `<button class="mini" data-shiftcancel="1">لغو سیاست تجاری</button><button class="mini" data-shiftagain="1">انتخاب مجدد · ${money(cost)}</button>`;
    const note = st.active ? '<p class="muted dp-shiftnote">روابط اقتصادی و همکاری با کشورهایی که در برابر تحریم‌ها با شما همکاری می‌کنند، به‌مرور تقویت می‌شود؛ در مقابل، روابط با کشورهای تحریم‌کننده به‌تدریج کاهش می‌یابد.</p>'
      : '<p class="muted dp-shiftnote">«تغییر شرکای تجاری» یک سیاست یک‌ساله است: هزینه فقط یک بار پرداخت می‌شود و تا یک سال قابل لغو یا تکرار نیست.</p>';
    return `<div class="dp-card"><h3>🛠️ مقابله با تحریم‌ها</h3><div class="dp-fx">${fx ? `اثر تحریم‌ها روی ما: صادرات ×${fa(fx.exportMul, 2)} · تورم +${fa(fx.infl, 1)} · رشد −${fa(fx.growth, 1)}` : 'اثر محسوسی هنوز ندارد.'}</div><div class="dp-btns wrap"><button class="mini" data-retal="1">تحریم متقابل</button>${shiftBtn}</div>${note}</div>`;
  },
  // Who imposes / joins / helps (from the real reactions stored in the sanction)
  rolesHtml(s) {
    const R = Dip.sanctionRoles(s), list = a => a.slice(0, 12).map(x => this.fl(x.id || x)).join(' ') + (a.length > 12 ? ` <small class="muted">و ${fa(a.length - 12, 0)} کشور دیگر</small>` : '');
    const blk = (t, body) => body ? `<div class="dp-role"><h4>${t}</h4>${body}</div>` : '';
    return blk('کشورهای اعمال‌کنندهٔ تحریم', R.imposers.length ? `<div class="dp-fls">${list(R.imposers)}</div>` : '') + blk('کشورهای همراه (محدود)', R.partners.length ? `<div class="dp-fls">${list(R.partners)}</div>` : '')
      + blk('کشورهای کمک‌کننده به کشور تحریم‌شده', R.helpers.map(x => `<div class="dp-line"><span>${this.fl(x.id)}</span><small>${x.types.join('، ')}</small></div>`).join('')) + blk('کشورهای مخالف تحریم', R.opposers.map(x => `<div class="dp-line"><span>${this.fl(x.id)}</span><small>${x.types.join('، ')}</small></div>`).join(''))
      || '<p class="muted">هنوز کشور دیگری موضع فعال نگرفته است.</p>';
  },
  offerHtml(o) {
    const A = { alliance: 'پیشنهاد اتحاد', defense: 'پیشنهاد پیمان دفاعی', nonagg: 'پیشنهاد پیمان عدم تجاوز', aid_give: 'پیشنهاد کمک مالی', aid_ask: 'درخواست کمک مالی', trade: 'پیشنهاد قرارداد تجاری', peace: 'پیشنهاد صلح', help: 'درخواست کمک نظامی/مالی در جنگ', joinsanc: 'دعوت به پیوستن به تحریم' }[o.type] || o.type, p = o.params || {};
    let det = '', extra = ''; if (o.type === 'aid_give' || o.type === 'aid_ask') det = ` · ${money(p.amount)}`; if (o.type === 'nonagg') det = ` · ${fa(p.years === 5 ? 5 : 3, 0)} ساله`;
    if (o.type === 'trade') {
      det = ` · ${this.rname(p.res)} ${p.res === 'cash' ? money(p.qty) : fa(p.qty, 1) + ' واحد'} در ۶ ماه · ${fa(p.years || 1, 0)} ساله`;
      if (p.res !== 'cash') { const seller = p.role === 'buy' ? o.to : o.from, s = Dip.resInfo(seller, p.res); if (s) extra = this.priceNote(s.price * (p.priceMul || 1), s.price); }
    }
    if (o.type === 'alliance') det = ' · اتحاد مستقیم میان دو کشور';
    if (o.type === 'help') det = ` · قربانی: ${Dip.name(p.victim)}، مهاجم: ${Dip.name(p.aggressor)}`;
    if (o.type === 'joinsanc') { const s = Dip.ensure(gameState).sanctions.find(x => x.id === p.sanction); det = s ? ` · هدف: ${Dip.name(s.target)} (${SANC.levelFa[s.level]})` : ''; }
    let btn = `<button class="mini ok" data-resp="${o.id}:1">قبول</button><button class="mini" data-resp="${o.id}:0">رد</button>`;
    if (o.type === 'help') btn = ['join:ورود به جنگ', 'arms:کمک نظامی', 'money:کمک مالی', 'intel:کمک اطلاعاتی', 'political:حمایت سیاسی', 'mediate:میانجی‌گری', 'refuse:بی‌طرفی'].map(x => { const [k, t] = x.split(':'); return `<button class="mini ${k === 'refuse' ? '' : 'ok'}" data-help="${o.id}:${k}">${t}</button>`; }).join('');
    if (o.type === 'joinsanc') btn = ['full:پیوستن کامل', 'limited:محدود', 'ignore:نادیده', 'oppose:مخالفت', 'aid:کمک به هدف'].map(x => { const [k, t] = x.split(':'); return `<button class="mini ${k === 'full' ? 'ok' : ''}" data-join="${o.id}:${k}">${t}</button>`; }).join('');
    return `<div class="dp-offer"><div><b>${A}</b>${det}<div>${this.fl(o.from)} <small>· مهلت پاسخ: ${this.until(o.due)}</small></div>${extra}</div><div class="dp-btns">${btn}</div></div>`;
  },

  /* ---------------- intelligence reports ---------------- */
  SPYFA: { eco: 'شناسایی اقتصادی', mil: 'شناسایی نظامی', pol: 'عملیات سیاسی' },
  // Full report of one finished operation (home screen: closable card; lists: compact)
  spyReport(x, home) {
    const kv = (l, v) => v == null || v === '' ? '' : `<div class="dp-sp-r"><span>${l}</span><b>${v}</b></div>`, d = x.data || {}, ap = v => v == null ? 'نامشخص' : '≈ ' + v;
    let rows = '';
    if (!x.success) rows = '<p class="dp-sp-fail">اطلاعاتی به دست نیامد؛ عملیات به نتیجه نرسید.</p>';
    else if (x.kind === 'eco') {
      const res = d.resources ? Object.entries(d.resources).map(([k, v]) => `${this.rname(k)} ${fa(v.reserve, 1)}`).join(' · ') : '';
      const cl = (d.contracts || []).map(k => `<div class="dp-sp-r"><span>${k.role === 'sell' ? 'فروش' : 'خرید'} ${this.rname(k.res)} · ${Dip.name(k.other)}</span><b>${k.res === 'cash' ? money(k.qty) : fa(k.qty, 1) + ' واحد'} / ۶ ماه · ${fa(k.years, 0)} ساله</b></div>`).join('');
      rows = kv('خزانه', ap(money(d.treasury))) + kv('درآمد دولت', d.revenue != null ? ap(money(d.revenue)) : '') + kv('هزینهٔ دولت', d.spending != null ? ap(money(d.spending)) : '') + kv('تولید نفت', d.oilProd != null ? ap(fa(d.oilProd, 1) + ' واحد در سال') : '') + kv('ذخایر انبار', res)
        + kv('GDP', ap(money(d.gdp))) + kv('رشد · تورم', `${fa(d.growth, 1)}٪ · ${fa(d.inflation, 1)}٪`) + kv('بدهی', ap(money(d.debt))) + kv('صادرات سالانه', d.exportRevenue != null ? ap(money(d.exportRevenue)) : '') + kv('تحریم‌های فعال علیه او', fa(d.sanctions, 0))
        + `<div class="dp-sp-h">قراردادهای مهم</div>${cl || '<p class="muted">قرارداد مهمی ثبت نشده.</p>'}`;
    } else if (x.kind === 'mil') {
      const bt = d.byType ? Object.entries(d.byType).filter(([, v]) => v > 0).map(([k, v]) => `${MISSILE[k] ? MISSILE[k].fa : k} ${fa(v, 0)}`).join(' · ') : '';
      rows = kv('موشک‌ها', ap(fa(d.missiles, 0))) + kv('به تفکیک نوع', bt) + kv('سیلوها', ap(fa(d.silos, 0))) + kv('رادارها', ap(fa(d.radar, 0))) + kv('برد راداری', fa(d.range, 0) + ' کیلومتر') + kv('سامانه‌های پدافندی', ap(fa(d.defense, 0))) + kv('مهمات پدافند', ap(fa(d.ammo, 0)));
    } else if (x.mode === 'reveal') {
      rows = kv('سبک', d.style) + kv('اولویت‌ها', d.prio ? `امنیت ${fa(d.prio.security * 100, 0)}٪ · اقتصاد ${fa(d.prio.economy * 100, 0)}٪ · نفوذ ${fa(d.prio.influence * 100, 0)}٪` : '') + kv('متحدان', (d.allies || []).join('، ') || '—') + kv('جنگ‌ها', fa(d.wars, 0)) + kv('اقدامات اخیر', (d.last || []).map(l => l.text).join('؛ ') || '—');
    } else rows = kv('نتیجهٔ سیاسی', d.done) + kv('روابط فعلی', d.rel != null ? this.chip(d.rel) : '');
    const kind = x.kind === 'pol' ? `${this.SPYFA.pol} · ${Dip.polModes[x.mode] || ''}` : this.SPYFA[x.kind];
    return `<div class="dp-sp ${home ? 'home' : ''} ${x.success ? 'ok' : 'bad'}"><div class="dp-sp-t">🕵️ عملیات اطلاعاتی تکمیل شد<small>${this.mdate(x.doneAt)}</small></div>
      ${kv('هدف', this.fl(x.target))}${kv('نوع عملیات', kind)}${kv('وضعیت', x.success ? '<span class="pos">موفق</span>' : '<span class="neg">ناموفق</span>')}${rows}
      ${kv('احتمال کشف', fa(x.pDet * 100, 0) + '٪')}${kv('نتیجهٔ کشف', x.detected ? '<span class="neg">کشف شد؛ روابط و تنش بدتر شد</span>' : 'نشد')}${kv('هزینهٔ عملیات', money(x.cost))}
      ${home ? `<button class="btn primary wide" data-spyseen="${x.id}">خواندم</button>` : ''}</div>`;
  },
  // Home page: every finished, unread operation of the player is shown here at once
  renderSpyHome() {
    const box = $('spy-home'); if (!box) return; if (!gameState.selectedCountry || !gameState.dip) { box.innerHTML = ''; return; }
    const list = Dip.unseenSpy(); box.innerHTML = list.map(x => this.spyReport(x, true)).join('');
    box.querySelectorAll('[data-spyseen]').forEach(b => b.onclick = () => { Dip.markSpySeen(+b.dataset.spyseen); Store.save(); this.renderSpyHome(); if ($('tab-diplomacy').classList.contains('active')) this.render(); });
  },

  /* ---------------- country page = «مدیریت روابط» ---------------- */
  DEC: [['alliance', '🤝', 'پیشنهاد اتحاد', 'تعهد دفاعی متقابل؛ با پذیرش، فوراً فعال می‌شود'], ['defense', '🛡️', 'پیمان دفاعی', 'کمک در صورت حمله'], ['nonagg', '🕊️', 'پیمان عدم تجاوز', 'امنیت و آرامش مرزها'],
    ['aid_give', '💰', 'کمک مالی', 'انتقال پول از خزانه برای جلب دوستی'], ['sanction', '🚫', 'تحریم', 'فشار اقتصادی؛ قبل از اعمال پیش‌نمایش می‌بینی'], ['trade', '📦', 'قرارداد تجاری', 'خرید و فروش منابع با قیمت بازار'],
    ['spy', '🕵️', 'عملیات اطلاعاتی', 'شناسایی اقتصادی، نظامی یا سیاسی'], ['threat', '⚔️', 'تهدید نظامی', 'فشار با قدرت نظامی'], ['aid_ask', '🙏', 'درخواست کمک مالی', 'از دوستان نزدیک'], ['improve', '🗣️', 'بهبود روابط', 'تلاش دیپلماتیک با هزینهٔ اندک'], ['peace', '🕊️', 'پیشنهاد صلح', 'پایان جنگ']],
  countryHtml(id) {
    const me = this.me(), c = Dip.cinfo(id), R = Dip.reasons(me, id), r = R.rel, tn = Math.round(Dip.tens(me, id)), nid = Dip.node(id), war = Dip.atWar(me, id);
    const pw = gdp => gdp == null ? 'نامشخص' : money(gdp), intel = Military.intel(gameState, me, id), last = Dip.ensure(gameState).intel;
    const mil = intel && intel.seen ? `${fa(intel.missiles, 0)} موشک · ${fa(intel.systems, 0)} پدافند · ${fa(intel.radar, 0)} رادار` : (last[`${me}>${id}:mil`] ? this.milIntel(last[`${me}>${id}:mil`]) : 'خارج از برد رادار؛ نیاز به شناسایی نظامی');
    const ratio = Dip.strength(me) / Dip.strength(id), cmp = ratio > 1.6 ? 'ما بسیار قوی‌تریم' : ratio > 1.1 ? 'ما کمی قوی‌تریم' : ratio > 0.9 ? 'قدرت‌ها نزدیک است' : ratio > 0.6 ? 'آن‌ها کمی قوی‌ترند' : 'آن‌ها بسیار قوی‌ترند';
    const reasons = R.rows.map(x => `<div class="dp-line"><span>${x.fa}</span><b class="${x.v >= 0 ? 'pos' : 'neg'}">${this.signed(x.v)}</b></div>`).join('') || '<p class="muted">عامل برجسته‌ای ثبت نشده.</p>';
    const tags = R.tags.map(t => `<span class="dp-tag">${t}</span>`).join('');
    const pacts = Dip.pactsBetween(me, id).map(p => `<div class="dp-line"><span>${p.type === 'defense' ? '🛡️ پیمان دفاعی' : '🕊️ عدم تجاوز'}</span><small>${p.end != null ? 'تا ' + this.until(p.end) : 'بدون مدت'}</small><button class="mini" data-cancelp="${p.id}">لغو</button></div>`).join('');
    const sh = Dip.alliancesOf(me).filter(a => a.members.includes(id)).map(a => `<div class="dp-line"><span>🤝 اتحاد فعال «${a.name}»</span><small>برای هر دو کشور</small><button class="mini" data-leave="${a.id}">خروج</button></div>`).join('');
    const sanc = Dip.ensure(gameState).sanctions.filter(s => (s.by === me && s.target === id) || (s.by === id && s.target === me) || (s.target === id && s.coalition.some(x => x.id === me)) || (s.target === me && s.coalition.some(x => x.id === id)));
    const sancH = sanc.map(s => `<div class="dp-sanc"><div class="dp-line"><span>🚫 ${s.by === me ? 'ما → ' : s.by === id ? 'آن‌ها → ما' : 'ائتلاف'} <small>${SANC.levelFa[s.level]} · ${s.domains.map(x => SANC.domainFa[x]).join('، ')}</small></span>${s.by === me ? `<button class="mini" data-lift="${s.id}">لغو</button>` : s.target === me ? `<button class="mini" data-neg="${s.id}">مذاکره</button>` : ''}</div>${this.rolesHtml(s)}</div>`).join('');
    const L = this.contractLists(me, id);
    const ops = Dip.ensure(gameState).spy.filter(o => o.by === me && o.target === id && o.status === 'running').map(o => `<div class="dp-line"><span>${Dip.spyKinds[o.kind].icon} ${Dip.spyKinds[o.kind].fa}</span><small>پایان ${this.until(o.due)}</small></div>`).join('');
    const logs = Dip.ensure(gameState).spyLog.filter(x => x.target === id).slice(0, 3).map(x => this.spyReport(x, false)).join('');
    const cut = Dip.ensure(gameState).cut[Dip.key(me, id)] != null;
    const allied = Dip.alliedNow(me, id), alName = (Dip.alliancesOf(me).find(a => a.members.includes(id)) || {}).name || '';
    const WAR_DEC = ['spy', 'peace', 'sanction'];   // v0.10.2: at war with this country only these three decisions exist
    const dec = (war ? WAR_DEC.map(k => this.DEC.find(a => a[0] === k)) : this.DEC.filter(a => a[0] !== 'peace')).map(a => (a[0] === 'alliance' && allied) ? `<div class="dp-dec on"><i>🤝</i><span><b>متحد هستیم</b><small>اتحاد فعال «${alName}»؛ درخواست دوباره ممکن نیست</small></span></div>` : `<button class="dp-dec" data-do="${a[0]}"><i>${a[1]}</i><span><b>${a[2]}</b><small>${a[3]}</small></span></button>`).join('')
      + (war ? '<p class="muted" style="grid-column:1/-1">⚔️ در جنگ مستقیم با این کشور قرارداد، اتحاد، پیمان و کمک مالی ممکن نیست؛ فقط عملیات اطلاعاتی، پیشنهاد صلح و تحریم.</p>' : '')
      + (war ? '' : `<button class="dp-dec" data-do="cut"><i>⛔</i><span><b>${cut ? 'وصل مجدد روابط' : 'قطع روابط'}</b><small>${cut ? 'بازگشت به روابط دیپلماتیک' : 'توقف پیشنهادها و قراردادها'}</small></span></button>`);
    return `<button class="mini back" data-back="1">← بازگشت</button>
      <div class="dp-hero cty"><div class="dp-cty"><div>${this.fl(id)}<div class="muted">${c.nameEn} · ${c.capital || ''}</div></div><div>${this.chip(r)}</div></div><div class="dp-meter"><i style="left:${(r + 100) / 2}%"></i></div>
        <div class="dp-tags">${tags}<span class="dp-tag ${tn >= 40 ? 'bad' : ''}">تنش: ${Dip.stage(tn)} (${fa(tn, 0)})</span>${war ? '<span class="dp-tag bad">در جنگ</span>' : ''}</div></div>
      <div class="dp-card"><h3>🎯 تصمیم‌های سیاسی</h3><div class="dp-decs">${dec}</div></div>
      <div class="dp-card"><h3>📊 وضعیت روابط</h3>${reasons}
        <div class="dp-stats"><div><span>GDP</span><b>${pw(nid && nid.c ? nid.c.gdp : c.gdp)}</b></div><div><span>خزانه</span><b>${last[`${me}>${id}:eco`] ? money(last[`${me}>${id}:eco`].data.treasury) : 'نامشخص'}</b></div><div class="wide"><span>قدرت نظامی / موشک و پدافند</span><b>${mil}</b></div><div class="wide"><span>مقایسه</span><b>${cmp}</b></div></div>
        <button class="mini" data-showmap="${id}">🗺️ نمایش روی نقشه</button></div>
      <div class="dp-card"><h3>📜 اتحادها و پیمان‌ها</h3>${sh + pacts || '<p class="muted">اتحاد یا پیمانی با این کشور نداریم.</p>'}</div>
      ${this.alliesBox(id)}
      <div class="dp-card"><h3>🚫 تحریم‌ها</h3>${sancH || '<p class="muted">تحریمی میان ما و این کشور نیست.</p>'}${this.counterHtml(me)}</div>
      <div class="dp-card"><h3>📦 قراردادهای تجاری <em>${fa(L.act.length, 0)} فعال</em></h3>${L.act.map(k => this.contractCard(k, me, true)).join('') || '<p class="muted">قرارداد فعالی نیست.</p>'}${L.his.length ? `<details class="dp-hist"><summary>تاریخچه (${fa(L.his.length, 0)})</summary>${L.his.map(k => this.contractCard(k, me, false)).join('')}</details>` : ''}</div>
      <div class="dp-card"><h3>🕵️ اطلاعات و جاسوسی</h3>${ops}${logs || '<p class="muted">گزارشی از این کشور ثبت نشده.</p>'}</div>`;
  },
  // v0.11.3: «پیمان‌ها و متحدان» of the country on screen. Built from the REAL pacts / alliances every time it is drawn (nothing is stored or hard-coded):
  // a new pact adds the country, a cancelled / expired / broken one removes it at once. Only the two kinds that exist: اتحاد (alliance) and پیمان دفاعی (defence pact).
  alliesBox(id) {
    const rows = Dip.partnersOf(id); if (!rows.length) return `<div class="dp-card dp-pa"><h3>🤝 پیمان‌ها و متحدان</h3><p class="muted">این کشور اتحاد یا پیمان دفاعی ندارد.</p></div>`;
    const item = r => `<button class="dp-pa-i" data-go="${r.id}"><span>${this.fl(r.id)}</span><small>${r.type === 'alliance' ? 'اتحاد' : 'پیمان دفاعی'}</small></button>`;
    const first = rows.slice(0, 8).map(item).join(''), rest = rows.slice(8);
    return `<div class="dp-card dp-pa"><h3>🤝 پیمان‌ها و متحدان <em>${fa(rows.length, 0)}</em></h3><div class="dp-pa-l">${first}</div>${rest.length ? `<details class="dp-hist"><summary>${fa(rest.length, 0)} کشور دیگر</summary><div class="dp-pa-l">${rest.map(item).join('')}</div></details>` : ''}</div>`;
  },
  milIntel(x) { const d = x.data; return `حدود ${fa(d.missiles, 0)} موشک · ${fa(d.defense, 0)} پدافند · ${fa(d.radar, 0)} رادار <small>(${this.ago(x.m)})</small>`; },

  /* ---------------- interaction ---------------- */
  bind(box) {
    const q = $('dip-q'); if (q) q.oninput = () => { this.q = q.value; $('dip-res').innerHTML = this.searchHtml(); this.bindRows($('dip-res')); };
    box.querySelectorAll('details.dp-sec').forEach(d => { d.ontoggle = () => { this.open[d.dataset.k] = d.open; }; });
    this.bindRows(box);
    box.querySelectorAll('[data-sec]').forEach(b => b.onclick = () => { this.page = 'sec'; this.sec = b.dataset.sec; this.render(); window.scrollTo(0, 0); });
    box.querySelectorAll('[data-back]').forEach(b => b.onclick = () => { const k = this.back; this.back = null; this.page = k && k.page ? k.page : 'home'; this.sec = k ? k.sec : null; this.render(); window.scrollTo(0, 0); });
    box.querySelectorAll('[data-do]').forEach(b => b.onclick = () => this.action(b.dataset.do));
    box.querySelectorAll('[data-showmap]').forEach(b => b.onclick = () => { MapView.pivot = b.dataset.showmap; UI.tab('map'); });
    box.querySelectorAll('[data-leave]').forEach(b => b.onclick = () => this.done(Dip.leaveAlliance(+b.dataset.leave, this.me())));
    box.querySelectorAll('[data-lift]').forEach(b => b.onclick = () => this.done(Dip.liftSanction(+b.dataset.lift, this.me())));
    box.querySelectorAll('[data-cancelp]').forEach(b => b.onclick = () => this.done(Dip.cancelPact(+b.dataset.cancelp, this.me())));
    box.querySelectorAll('[data-cancelc]').forEach(b => b.onclick = () => this.done(Dip.cancelContract(+b.dataset.cancelc, this.me())));
    box.querySelectorAll('[data-counter]').forEach(b => b.onclick = () => { if (b.disabled) return; b.disabled = true; this.done(Dip.counter(this.me(), b.dataset.counter)); });   // disabled at once: a double click can not pay twice
    box.querySelectorAll('[data-shiftcancel]').forEach(b => b.onclick = () => { b.disabled = true; this.done(Dip.cancelShift(this.me())); });
    box.querySelectorAll('[data-shiftagain]').forEach(b => b.onclick = () => { b.disabled = true; this.done(Dip.activateShift(this.me(), true)); });
    box.querySelectorAll('[data-retal]').forEach(b => b.onclick = () => { const s = Dip.sanctionsOn(this.me())[0]; this.done(s ? Dip.act(this.me(), s.by, 'sanction', { level: 'limited', domains: ['trade'], retaliation: true }) : { ok: false, msg: 'تحریمی علیه ما نیست.' }); });
    box.querySelectorAll('[data-neg]').forEach(b => b.onclick = () => this.negDialog(+b.dataset.neg));
    box.querySelectorAll('[data-peace]').forEach(b => b.onclick = () => this.done(Dip.act(this.me(), b.dataset.peace, 'peace')));
    box.querySelectorAll('[data-resp]').forEach(b => b.onclick = () => { const [id, a] = b.dataset.resp.split(':'); this.done(Dip.respond(+id, a === '1')); });
    box.querySelectorAll('[data-help]').forEach(b => b.onclick = () => { const [id, k] = b.dataset.help.split(':'); this.done(Dip.respond(+id, k !== 'refuse', { choice: k })); });
    box.querySelectorAll('[data-join]').forEach(b => b.onclick = () => { const [id, k] = b.dataset.join.split(':'); this.done(Dip.respond(+id, k !== 'ignore', { mode: k })); });
  },
  bindRows(root) { root.querySelectorAll('[data-go]').forEach(b => b.onclick = () => { this.back = { page: this.page, sec: this.sec }; this.page = 'country'; this.id = b.dataset.go; this.render(); window.scrollTo(0, 0); }); },
  modal(title, body, onOk, okText = 'اجرا', closeText = 'بستن') {
    const m = $('modal-dip'); m.querySelector('.modal-box').innerHTML = `<h2>${title}</h2><div class="dp-form">${body}</div><div id="dip-msg"></div><div class="dp-fbtn"><button class="btn primary" id="dip-ok">${okText}</button><button class="btn" id="dip-x">${closeText}</button></div>`;
    m.classList.remove('hidden'); $('dip-x').onclick = () => this.close(); $('dip-ok').onclick = () => { try { onOk(); } catch (e) { console.error(e); $('dip-msg').innerHTML = '<p class="note">خطا در اجرای اقدام.</p>'; } };
  },
  close() { $('modal-dip').classList.add('hidden'); },
  done(r) {   // result of any action: message (+ reasons if rejected, + who stands where after a sanction), refresh everything that shows state
    Store.save(); const msg = !r ? '' : r.msg || '', fac = r && r.factors && r.accepted === false ? `<div class="dp-why"><b>دلایل رد:</b>${r.factors.filter(f => f.v < 0).slice(0, 4).map(f => `<div class="dp-line"><span>${f.fa}</span><b class="neg">${this.signed(Math.round(f.v))}</b></div>`).join('')}</div>` : '';
    const roles = r && r.sanction ? `<div class="dp-why">${this.rolesHtml(r.sanction)}</div>` : '';
    const mm = $('modal-dip'), box = $('dip-msg');
    if (!mm.classList.contains('hidden') && box) { box.innerHTML = `<div class="dp-result ${r && r.ok && r.accepted !== false ? 'ok' : 'bad'}">${msg}${r && r.pending ? 'پیشنهاد برای پاسخ ارسال شد.' : ''}${fac}${roles}</div>`; $('dip-ok').style.display = 'none'; $('dip-x').textContent = 'باشه'; }
    else if (msg) EcoUI.toast(msg, '🤝 دیپلماسی');
    UI.renderAll(); MapView.paintRivals();
  },
  action(key) {
    const me = this.me(), id = this.id, n = Dip.name(id), fm = Dip.fmoney;
    if (key !== 'spy') { const blk = Dip.stateBlock(me, id, key); if (blk) { EcoUI.toast(blk, '🤝 دیپلماسی'); return; } }
    const cost = (type, p) => Dip.actionCost(me, id, type, p), info = t => `<p class="muted">${t}</p>`;
    if (key === 'spy') { this.modal('🕵️ عملیات اطلاعاتی علیه ' + n, Object.entries(Dip.spyKinds).map(([k, v]) => `<button class="dp-dec" data-sk="${k}"><i>${v.icon}</i><span><b>${v.fa}</b><small>${fa(v.months, 0)} ماه · هزینه ${fm(Dip.spyCost(me, id, k))}</small></span></button>`).join('') + info('هزینه از خزانه کم می‌شود و نتیجهٔ کامل پس از پایان مدت روی صفحهٔ اصلی نمایش داده می‌شود.'), () => {}, 'بستن'); $('dip-ok').style.display = 'none'; $('modal-dip').querySelectorAll('[data-sk]').forEach(b => b.onclick = () => this.spyDialog(b.dataset.sk)); return; }
    if (key === 'improve') { const c = cost('improve'), k = Dip.improveCount(me, id); return this.modal('🤝 بهبود روابط با ' + n, info(`هزینه: ${fm(c)}. اثر محدود است و با تکرار پیاپی کم می‌شود (${fa(k, 1)} بار اخیر). بین هر دو تلاش حداقل ${fa(DIPC.improve.cooldown, 0)} ماه فاصله لازم است.`), () => this.done(Dip.act(me, id, 'improve'))); }
    if (key === 'threat') return this.modal('⚔️ تهدید نظامی ' + n, info('نتیجه به قدرت نظامی، موشک و پدافند، فاصله، متحدان هدف و روابط بستگی دارد. ممکن است رابطه بدتر شود، تنش بالا برود، بی‌اثر بماند یا طرف مقابل تهدید متقابل کند.'), () => this.done(Dip.act(me, id, 'threat')), 'تهدید کن');
    if (key === 'peace') return this.modal('🕊️ پیشنهاد صلح به ' + n, info('کشور مقابل بر اساس فرسودگی جنگ، توان و فشار داخلی تصمیم می‌گیرد.'), () => this.done(Dip.act(me, id, 'peace')), 'ارسال');
    if (key === 'cut') { const cut = Dip.ensure(gameState).cut[Dip.key(me, id)] != null; return this.modal(cut ? 'وصل مجدد روابط' : '⛔ قطع روابط با ' + n, info(cut ? 'روابط دیپلماتیک دوباره برقرار می‌شود (تنش باید کم باشد).' : 'با قطع روابط، پیشنهادهای دیپلماتیک و قرارداد ممکن نیست و رابطه کاهش می‌یابد. تنش بالا می‌رود.'), () => { const d = Dip.ensure(gameState), k = Dip.key(me, id); if (cut) { if (Dip.tens(me, id) > 35) return this.done({ ok: false, msg: 'تنش هنوز زیاد است؛ ابتدا باید کم شود.' }); delete d.cut[k]; Dip.touch(); this.done({ ok: true, msg: 'روابط دیپلماتیک برقرار شد.' }); } else { d.cut[k] = Dip.month(gameState); Dip.addTension(me, id, 12); Dip.touch(); Dip.say(`${Dip.name(me)} روابط دیپلماتیک خود را با ${n} قطع کرد.`, '⛔ قطع روابط', 4, [me, id]); this.done({ ok: true, msg: 'روابط قطع شد.' }); } }); }
    if (key === 'nonagg') return this.modal('🕊️ پیمان عدم تجاوز با ' + n, `<label>مدت</label><select id="f-years"><option value="3">۳ ساله</option><option value="5">۵ ساله</option></select>` + info(`هزینهٔ دیپلماتیک: ${fm(cost('nonagg'))}. حمله به طرف پیمان آن را نقض می‌کند و اعتبار دیپلماتیک را به‌شدت کاهش می‌دهد.`), () => this.done(Dip.act(me, id, 'nonagg', { years: +$('f-years').value })), 'ارسال پیشنهاد');
    if (key === 'defense') return this.modal('🛡️ پیمان دفاعی با ' + n, info(`هزینهٔ دیپلماتیک: ${fm(cost('defense'))}. بدون مدت مشخص؛ در صورت حمله می‌توان از متحد کمک خواست و او می‌تواند کمک مالی، تجهیزات یا ورود به جنگ را انتخاب کند یا رد کند.`), () => this.done(Dip.act(me, id, 'defense')), 'ارسال پیشنهاد');
    if (key === 'alliance') {   // v0.10.2: a direct alliance between the two countries; no member vote
      return this.modal('🤝 اتحاد با ' + n, info(`اتحاد مستقیم میان ${Dip.name(me)} و ${n} است. اگر ${n} بپذیرد، اتحاد همان لحظه برای هر دو کشور فعال می‌شود؛ رأی‌گیری یا نظرخواهی از کشورهای دیگر وجود ندارد. هزینهٔ دیپلماتیک: ${fm(cost('alliance'))}. اتحاد یک تعهد دفاعی متقابل است.`), () => this.done(Dip.act(me, id, 'alliance', { name: `اتحاد ${Dip.name(me)}–${n}` })), 'ارسال پیشنهاد');
    }
    if (key === 'aid_give' || key === 'aid_ask') {
      const give = key === 'aid_give'; return this.modal((give ? '💰 کمک مالی به ' : '💰 درخواست کمک مالی از ') + n, `<label>مبلغ (میلیارد دلار)</label><input id="f-amt" type="number" min="0" step="0.01" value="0.1">` + info(give ? `از خزانهٔ ما به خزانهٔ ${n} منتقل می‌شود. اثر بر رابطه به نسبت مبلغ و درآمد آن‌هاست. خزانهٔ ما: ${fm(gameState.treasury)}` : `کشور مقابل فقط در صورت داشتن خزانه، رابطه و منافع کافی می‌پذیرد.`), () => this.done(Dip.act(me, id, key, { amount: +$('f-amt').value })), 'ارسال');
    }
    if (key === 'sanction') return this.sanctionForm(id);
    if (key === 'trade') return this.tradeForm(id);
  },
  /* ----- sanction: choose → PREVIEW (real numbers of both economies) → impose or cancel ----- */
  sanctionForm(id, keep) {
    const me = this.me(), n = Dip.name(id), k = keep || { level: 'limited', domains: ['finance', 'trade'] };
    const dom = Object.keys(SANC.domainFa).filter(x => x !== 'broad').map(x => `<label class="dp-ck"><input type="checkbox" value="${x}" ${k.domains.includes(x) ? 'checked' : ''}> ${SANC.domainFa[x]}</label>`).join('');
    const sh = Dip.partnerShares(id)[me] || 0, own = Dip.partnerShares(me)[id] || 0;
    this.modal('🚫 تحریم ' + n, `<label>شدت</label><select id="f-lv">${Object.entries(SANC.levelFa).map(([x, v]) => `<option value="${x}" ${x === k.level ? 'selected' : ''}>${v}</option>`).join('')}</select><label>حوزه‌ها</label><div class="dp-cks">${dom}</div>`
      + `<p class="muted">سهم ما از تجارت ${n} حدود ${fa(sh * 100, 1)}٪ و سهم ${n} از تجارت ما حدود ${fa(own * 100, 1)}٪ است. در مرحلهٔ بعد، اثر احتمالی تحریم روی هر دو کشور را می‌بینی؛ هنوز چیزی اعمال نشده است.</p>`,
      () => { const lv = $('f-lv').value, doms = [...document.querySelectorAll('.dp-cks input:checked')].map(x => x.value); this.sanctionPreview(id, lv, doms); }, 'پیش‌نمایش اثر');
  },
  sanctionPreview(id, level, domains) {
    const me = this.me(), n = Dip.name(id), V = Dip.validate(me, id, 'sanction', { level, domains });
    if (V && V.ok === false) { this.modal('🚫 تحریم ' + n, `<p class="note">${V.msg}</p>`, () => {}, 'باشه', 'بستن'); $('dip-ok').style.display = 'none'; return; }
    const P = Dip.previewSanction(me, id, level, domains);
    if (!P) return this.done({ ok: false, msg: 'اطلاعات اقتصادی یکی از دو کشور در دسترس نیست.' });
    const row = (l, v, bad) => `<div class="dp-line"><span>${l}</span><b class="${bad ? 'neg' : ''}">${v}</b></div>`, T = P.target, S = P.self, W = P.world;
    const infl = v => this.ltr((v >= 0 ? '+' : '−') + fa(Math.abs(v), 1) + '٪'), nm = a => a.length ? a.map(x => Dip.name(x)).join('، ') : '';
    const body = `<div class="dp-pv"><div class="dp-pv-h">هدف: ${this.fl(id)}<small>${SANC.levelFa[P.level]} · ${P.domains.map(x => SANC.domainFa[x]).join('، ')}</small></div>
      <h4>اثر احتمالی روی کشور هدف</h4>${row('تورم (در سال)', infl(T.infl), T.infl > 0.05)}${row('GDP', `${this.sp(T.gdp1)} (۱ سال) · ${this.sp(T.gdp3)} (۳ سال)`, T.gdp1 < -0.005)}${row('صادرات', this.sp(T.exports), T.exports < -0.05)}${row('درآمد دولت', this.sp(T.revenue), T.revenue < -0.05)}${row('ارزش/قدرت ارز', `${this.sp(T.fxPct)} (${T.fxPts > 0.05 ? '−' : ''}${fa(Math.abs(T.fxPts), 1)} امتیاز در سال)`, T.fxPts > 0.05)}
      <h4>اثر احتمالی روی کشور شما</h4>${row('تورم (در سال)', infl(S.infl), S.infl > 0.05)}${row('GDP', `${this.sp(S.gdp1)} (۱ سال) · ${this.sp(S.gdp3)} (۳ سال)`, S.gdp1 < -0.005)}${row('صادرات', this.sp(S.exports), S.exports < -0.05)}${row('درآمد دولت', this.sp(S.revenue), S.revenue < -0.05)}
      <h4>واکنش احتمالی جهان</h4>${row('احتمال همراهی', `${fa(W.join, 0)} کشور${W.full.length ? ' <small>(' + nm(W.full.slice(0, 3)) + ')</small>' : ''}`)}${row('احتمال مخالفت', `${fa(W.oppose, 0)} کشور${W.opposeList.length ? ' <small>(' + nm(W.opposeList.slice(0, 3)) + ')</small>' : ''}`)}${row('احتمال کمک به کشور هدف', `${fa(W.aid, 0)} کشور${W.aidList.length ? ' <small>(' + nm(W.aidList.slice(0, 3)) + ')</small>' : ''}`)}
      <p class="muted">⚠️ این‌ها برآورد اثر مستقیم تصمیم فعلی بر پایهٔ وضعیت واقعی اقتصاد و روابط دو کشور است؛ واکنش بعدی کشورهای ثالث ممکن است متفاوت باشد.</p></div>`;
    this.modal('⚠️ پیش‌بینی تحریم', body, () => this.done(Dip.act(me, id, 'sanction', { level, domains })), 'اعمال تحریم', 'لغو');
    $('dip-x').onclick = () => this.close();
  },
  /* ----- trade contract dialog with an explicit «price vs market» box ----- */
  tradeForm(id) {
    const me = this.me(), n = Dip.name(id);
    const resOpt = CONTRACT_RES.map(k => `<option value="${k}">${this.rname(k)}</option>`).join('') + '<option value="cash">کمک اقتصادی / قرارداد مالی</option>';
    this.modal('📦 قرارداد تجاری با ' + n, `<label>نقش ما</label><select id="f-role"><option value="buy">خریدار</option><option value="sell">فروشنده</option></select><label>کالا</label><select id="f-res">${resOpt}</select>
      <label>مقدار در ۶ ماه (واحد؛ برای مالی: میلیارد دلار)</label><input id="f-qty" type="number" min="0" step="0.1" value="1"><label>مدت</label><select id="f-yrs"><option value="1">۱ سال</option><option value="3">۳ سال</option><option value="5">۵ سال</option></select>
      <div id="f-pw"><label>قیمت نسبت به بازار (٪ تفاوت با قیمت فعلی بازار؛ منفی = ارزان‌تر، مثبت = گران‌تر)</label><input id="f-pm" type="number" min="-20" max="30" step="1" value="0"></div><div id="f-quote"></div>`, () => {
      const role = $('f-role').value, res = $('f-res').value; this.done(Dip.act(me, id, 'trade', { role, res, qty: +$('f-qty').value, years: +$('f-yrs').value, priceMul: 1 + (Math.max(-20, Math.min(30, +$('f-pm').value || 0))) / 100, need: role === 'sell' ? 10 : 6 }));
    }, 'ارسال پیشنهاد');
    const upd = () => {
      const role = $('f-role').value, res = $('f-res').value, qty = +$('f-qty').value || 0, yrs = +$('f-yrs').value, pc = Math.max(-20, Math.min(30, +$('f-pm').value || 0)), seller = role === 'buy' ? id : me, box = $('f-quote');
      $('f-pw').style.display = res === 'cash' ? 'none' : '';
      if (res === 'cash') { box.innerHTML = `<p class="muted">مجموع پرداخت‌ها در ${fa(yrs, 0)} سال: <b>${money(qty * 2 * yrs)}</b></p>`; return; }
      const s = Dip.resInfo(seller, res); if (!s) { box.innerHTML = '<p class="muted">قیمت بازار این کالا برای فروشنده نامشخص است.</p>'; return; }
      const price = s.price * (1 + pc / 100);
      box.innerHTML = this.priceNote(price, s.price) + `<div class="dp-line"><span>ارزش هر ۶ ماه</span><b>${money(qty * price)}</b></div><div class="dp-line"><span>ارزش کل قرارداد (${fa(yrs, 0)} سال)</span><b>${money(qty * price * 2 * yrs)}</b></div>`;
    };
    ['f-role', 'f-res', 'f-qty', 'f-yrs', 'f-pm'].forEach(x => { $(x).oninput = upd; $(x).onchange = upd; }); upd();
  },
  spyDialog(kind) {
    const me = this.me(), id = this.id, K = Dip.spyKinds[kind], o = Dip.spyOdds(me, id, kind), cost = Dip.spyCost(me, id, kind);
    let extra = ''; if (kind === 'pol') extra = `<label>نوع نفوذ</label><select id="f-mode">${Object.entries(Dip.polModes).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select><div id="f-third-w"><label>کشور سوم (برای کاهش روابط)</label><select id="f-third">${COUNTRIES.filter(c => c.id !== me && c.id !== id).sort((a, b) => a.nameFa.localeCompare(b.nameFa, 'fa')).map(c => `<option value="${c.id}">${c.nameFa}</option>`).join('')}</select></div>`;
    this.modal(`${K.icon} ${K.fa} علیه ${Dip.name(id)}`, extra + `<p class="muted">هزینه: ${Dip.fmoney(cost)} (از خزانه) · مدت: ${fa(K.months, 0)} ماه · احتمال موفقیت ${fa(o.pS * 100, 0)}٪ · احتمال شکست ${fa((1 - o.pS) * 100, 0)}٪ · احتمال شناسایی ${fa(o.pD * 100, 0)}٪ (در صورت شکست ${fa(o.pDetFail * 100, 0)}٪). در صورت شناسایی روابط و تنش بدتر می‌شود. پس از پایان مدت، نتیجهٔ کامل بلافاصله روی صفحهٔ اصلی بازی نمایش داده می‌شود.</p>`,
      () => this.done(Dip.startSpy(me, id, kind, kind === 'pol' ? { mode: $('f-mode').value, third: $('f-third') ? $('f-third').value : null } : {})), 'آغاز عملیات');
    if (kind === 'pol') { const t = () => { $('f-third-w').style.display = $('f-mode').value === 'damage' ? '' : 'none'; }; $('f-mode').onchange = t; t(); }
  },
  negDialog(sid) {
    const me = this.me(); this.modal('🕊️ مذاکره برای کاهش تحریم', `<label>امتیاز مالی به تحریم‌کننده (میلیارد دلار، اختیاری)</label><input id="f-sw" type="number" min="0" step="0.01" value="0"><p class="muted">امتیاز در صورت پذیرش از خزانه کم و به تحریم‌کننده پرداخت می‌شود و شانس موفقیت را بالا می‌برد. فقط در صورت پذیرش پرداخت می‌شود.</p>`, () => this.done(Dip.negotiate(me, sid, +$('f-sw').value || 0)), 'مذاکره');
  }
};
