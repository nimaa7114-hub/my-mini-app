'use strict';
/* «نظامی» tab (v0.9.1). The first page has only three big cards; each opens its own page:
 *   🏛️ اتاق جنگ (target search, mixed-missile operations, flights, results)   🏭 تولیدات تسلیحات جنگی (resources + orders)   🪖 تجهیزات نظامی (overview)
 * All numbers come from Military (military.js); nothing is decided here. The «cinematic» result is only a presentation of a report that is already final. */
const MilUI = {
  view: 'home', target: null, cat: 'factory', sel: {}, q: '', idx: null, queue: [],
  node: () => Military.nodeOf(gameState, gameState.selectedCountry),
  row: (l, v, cls = '') => `<div class="kv"><span>${l}</span><b class="${cls}">${v}</b></div>`,
  name: id => { const c = COUNTRIES.find(x => x.id === id); return c ? c.nameFa : id; },
  // Persian / Arabic digits and separators -> a plain integer (0 when empty)
  parseQty(v) { const t = String(v || '').replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[^\d]/g, ''); return t ? Math.min(1e9, parseInt(t, 10)) : 0; },
  norm: s => String(s || '').toLowerCase().replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/[‌ً-ٟ]/g, '').replace(/\s+/g, ' ').trim(),
  search(q) {
    if (!this.idx) this.idx = COUNTRIES.map(c => ({ id: c.id, fa: this.norm(c.nameFa), en: this.norm(c.nameEn), c }));
    const k = this.norm(q); if (!k) return [];
    const hit = this.idx.filter(x => x.id !== gameState.selectedCountry && (x.fa.includes(k) || x.en.includes(k)));
    hit.sort((a, b) => (b.fa.startsWith(k) || b.en.startsWith(k)) - (a.fa.startsWith(k) || a.en.startsWith(k)) || a.fa.localeCompare(b.fa, 'fa'));
    return hit.slice(0, 8).map(x => x.c);
  },

  render() {
    const box = $('tab-war'); if (!box) return;
    const n = this.node();
    if (!n || !gameState.eco) { box.innerHTML = ''; return; }
    Economy.ensure(gameState.eco, n.c); Military.gsEnsure(gameState);
    if (!gameState.eco.enabled) { box.innerHTML = '<div class="note">اطلاعات اقتصادی این کشور کامل نیست؛ بخش نظامی برای آن فعال نیست.</div>'; return; }
    const v = this.view;
    box.innerHTML = v === 'home' ? this.home(n) : `<button class="chip mil-back" data-mview="home">← نظامی</button>` + this[v](n);
    this.bind(box, n);
  },

  /* ----- home: three cards ----- */
  home(n) {
    const s = Military.summary(n), fly = gameState.mil.strikes.length;
    const card = (k, i, t, sub, st) => `<button class="mil-card" data-mview="${k}"><span class="mil-ic">${i}</span><span class="mil-tx"><b>${t}</b><small>${sub}</small><em>${st}</em></span><span class="mil-ar">‹</span></button>`;
    return `<div class="war-head"><span class="war-dot on"></span><div><h3>نظامی</h3><p>${n.c.nameFa}</p></div></div><div class="mil-home">`
      + card('war', '🏛️', 'اتاق جنگ', 'حمله، انتخاب هدف و نتایج عملیات', fly ? `${fa(fly, 0)} عملیات در پرواز` : 'عملیاتی در پرواز نیست')
      + card('prod', '🏭', 'تولیدات تسلیحات جنگی', 'موشک، پدافند و مهمات', `خزانه ${money(n.t)}`)
      + card('inv', '🪖', 'تجهیزات نظامی', 'نمای کلی دارایی‌های نظامی', `${fa(s.total, 0)} موشک · ${fa(s.systems, 0)} پدافند`) + '</div>';
  },

  /* ----- 3. equipment (overview only) ----- */
  inv(n) {
    const s = Military.summary(n), F = this.row;
    const stock = MISSILES.map(m => { const can = Military.canMake(n.id, m.key), c = s.stock[m.key] || 0; return can || c ? F(`${m.icon} ${m.fa}`, fa(c, 0)) : ''; }).join('');
    const q = s.queue.reduce((a, o) => a + o.qty - o.delivered, 0);
    return `<h2>🪖 تجهیزات نظامی</h2><div class="card-box"><h3>موشک‌ها</h3>${stock}${F('جمع موشک‌ها', fa(s.total, 0))}</div>
      <div class="card-box"><h3>سیلو، رادار و پدافند</h3>${F('🏗️ سیلوهای موشکی', fa(s.silos, 0))}${F('ظرفیت نگهداری', `${fa(s.used, 0)} از ${fa(s.capacity, 0)} واحد`)}
      ${F('📡 رادارها', fa(s.radar, 0))}${F('برد شناسایی', fa(s.radarRange, 0) + ' کیلومتر')}${F('سطح کیفیت رادار', `${fa(s.radarLvl, 0)} از ${fa(MIL.radar.maxLvl, 0)}`)}
      ${F('🛡️ سامانه‌های پدافندی', fa(s.systems, 0))}${F('مهمات پدافند', `${fa(s.ammo, 0)} از ${fa(s.ammoCap, 0)}`, s.ammo <= 0 && s.systems > 0 ? 'neg' : '')}</div>
      ${q ? `<div class="card-box"><h3>در حال تولید</h3>${F('تعداد سفارش‌ها', fa(s.queue.length, 0))}${F('جمع واحدهای در حال تولید', fa(q, 0))}</div>` : ''}
      <p class="muted eco-note">ساخت رادار و سیلو از اقتصاد ← ساخت‌وساز ← «ساختمان‌های جنگی» انجام می‌شود.</p>`;
  },

  /* ----- 2. production ----- */
  prodItems() {
    return [...MISSILES.map(m => ({ id: 'missile:' + m.key, kind: 'missile', type: m.key, m, icon: m.icon, fa: m.fa, noun: 'موشک' })),
      { id: 'defsys', kind: 'defsys', type: null, icon: '🛡️', fa: 'سامانه پدافندی', noun: 'سامانه پدافندی' }, { id: 'ammo', kind: 'ammo', type: null, icon: '🎯', fa: 'مهمات پدافند', noun: 'واحد مهمات' },
      ...DEF_SYSTEMS.map(s => ({ id: 'ads:' + s.key, kind: 'ads', type: s.key, icon: '🛡️', fa: s.fa, noun: 'واحد ' + s.fa, ads: s }))];
  },
  LIMIT: { money: 'پول', iron: 'آهن', oil: 'نفت', silo: 'ظرفیت سیلو', ammoStore: 'ظرفیت انبار مهمات', line: 'ظرفیت خط تولید', infra: 'زیرساخت راداری', tech: 'فناوری' },
  prod(n) {
    const R = n.eco.resources, s = Military.summary(n);
    const res = `<div class="res-bar"><div><span>خزانه</span><b>${money(n.t)}</b></div><div><span>آهن</span><b>${fa(R.iron.reserve, 1)}</b></div><div><span>نفت</span><b>${fa(R.oil.reserve, 1)}</b></div></div>`;
    const cards = this.prodItems().filter(it => it.kind !== 'ads').map(it => {
      const u = Military.unit(it.kind, it.type), info = Military.maxInfo(n, it.kind, it.type), own = it.kind === 'missile' ? (s.stock[it.type] || 0) : it.kind === 'defsys' ? s.systems : s.ammo;
      if (it.kind === 'missile' && !Military.canMake(n.id, it.type)) return `<div class="card-box prod-item off"><div class="tax-top"><h3>${it.icon} ${it.fa}</h3></div><p class="muted">این کشور توانایی تولید این نوع موشک را ندارد.</p></div>`;
      const lim = info.max <= 0 ? (info.limit === 'nosys' ? 'ابتدا یک سامانه پدافندی لازم است.' : `محدودکننده: ${this.LIMIT[info.limit] || ''}`) : (info.limit === 'money' ? '' : `محدودکننده: ${this.LIMIT[info.limit]}`);
      const extra = it.kind === 'missile' ? ` · ${fa(it.m.slots, 0)} واحد سیلو` : '';
      return `<div class="card-box prod-item" data-pid="${it.id}"><div class="tax-top"><h3>${it.icon} ${it.fa}</h3><span class="chipx">${fa(own, 0)} موجود</span></div>
        ${this.row('هزینه', money(u.price))}${this.row('آهن', fa(u.iron, 2))}${this.row('نفت', fa(u.oil, 2))}
        <p class="muted prod-sub">زمان تولید ${fa(u.months, 0)} ماه${extra}</p>
        <p class="prod-max">حداکثر ساخت با منابع فعلی: <b>${fa(info.max, 0)} ${it.noun}</b></p>${lim ? `<p class="muted prod-sub">${lim}</p>` : ''}
        <div class="qty-row"><input type="text" inputmode="numeric" class="qty" placeholder="تعداد" aria-label="تعداد ${it.fa}"><button class="btn" data-pmax="${it.id}" ${info.max > 0 ? '' : 'disabled'}>حداکثر</button><button class="btn primary" data-pgo="${it.id}" ${info.max > 0 ? '' : 'disabled'}>ساخت</button></div>
        <div class="tp-sub pq"></div></div>`;
    }).join('');
    const queue = s.queue.length ? `<div class="card-box"><h3>در حال تولید</h3>${s.queue.map(o => `<div class="kv"><span>${o.kind === 'missile' ? MISSILE[o.type].fa : Military.unit(o.kind, o.type).fa} × ${fa(o.qty - o.delivered, 0)}</span><b>${o.left > 0 ? fa(o.left, 0) + ' ماه مانده' : 'منتظر جا در انبار'}</b></div>`).join('')}</div>` : '';
    return `<h2>🏭 تولیدات تسلیحات جنگی</h2>${res}${cards}${typeof ArmsUI !== 'undefined' ? ArmsUI.prodCards(n) : ''}${queue}<p class="muted eco-note">هزینه از خزانه و آهن و نفت از انبار منابع کسر می‌شود؛ برای تأمین منابع به «بازار جهانی» برو.</p>`;
  },

  /* ----- operations in flight (v0.9.2): minutes-level clock — 3 / 5 / 15 minutes or until the impact ----- */
  opsHtml() {
    const S = Military.gsEnsure(gameState); if (!S.strikes.length) return '';
    return S.strikes.map(o => {
      const el = Military.elapsed(o), qty = o.groups.reduce((a, x) => a + x.qty, 0), next = Military.nextArrival(o), left = o.groups.filter(g => !g.done).length;
      const eta = `<p class="op-eta"><b>${Military.hours(next)}</b> ${left > 1 ? 'تا رسیدن نخستین موشک به کشور هدف' : 'تا رسیدن موشک به کشور هدف'}</p>`;
      const gr = o.groups.slice().sort((x, y) => x.etaH - y.etaH).map(g => { const m = MISSILE[g.type];
        return `<div class="op-gr ${g.done ? 'done' : ''}"><span>${m.icon} ${fa(g.qty, 0)} ${m.fa}</span>` + (g.done
          ? `<em>✓ رسید · ${fa(g.res.hits, 0)} اصابت · ${fa(g.res.intercepted, 0)} رهگیری</em>`
          : `<em class="ph-${Military.phase(g.etaH - el).key}">${Military.phase(g.etaH - el).fa} · ${Military.hours(Math.max(0, g.etaH - el))}</em>`) + '</div>'; }).join('');
      return `<div class="card-box proj op-card" data-opid="${o.id}"><div class="tax-top"><h3>${o.att !== gameState.selectedCountry ? '⚠️ حملهٔ ' + this.name(o.att) + ': ' : ''}${fa(qty, 0)} موشک ← ${this.name(o.tgt)}</h3><span class="chipx ph-${Military.phaseOf(o).key}">${Military.phaseOf(o).fa}</span></div>
      <p class="muted">${STRIKE_TARGETS.find(x => x.key === o.cat).fa} · فاصله ${fa(o.dist, 0)} کم</p>${eta}<div class="op-grs">${gr}</div>
      <div class="meter"><i style="width:${Math.min(100, el / o.etaH * 100)}%"></i></div>
      <div class="op-times" role="group" aria-label="گذر زمان عملیات"><button class="btn sm" data-min="3" data-id="${o.id}">۳ دقیقه</button><button class="btn sm" data-min="5" data-id="${o.id}">۵ دقیقه</button><button class="btn sm" data-min="15" data-id="${o.id}">۱۵ دقیقه</button><button class="btn sm primary" data-min="all" data-id="${o.id}">تا اصابت</button></div></div>`;
    }).join('');
  },
  bindOps(root) {
    root.querySelectorAll('[data-min]').forEach(b => b.onclick = () => this.passTime(Number(b.dataset.id), b.dataset.min));
  },
  // One time step of the military clock. `min` = minutes or 'all' (the real remaining time of THIS operation). Shared by every screen that shows an operation.
  passTime(id, min) {
    const s = gameState.mil.strikes.find(x => x.id === id); if (!s) return;
    const h = min === 'all' ? s.remainH : Math.min(Number(min) / 60, s.remainH);
    const reps = Military.pass(gameState, h, (t, title, meta) => Sim.addNews(t, title, meta));
    Store.save(); UI.renderAll();
    if (reps.length) this.showReports(reps);
    else (Military.waves || []).forEach(w => EcoUI.toast(`${fa(w.qty, 0)} ${MISSILE[w.type].fa} رسید: ${fa(w.hits, 0)} اصابت، ${fa(w.intercepted, 0)} رهگیری`, '🎯 موج رسید'));
  },
  // Home page «گذر زمان»: while an operation is in the air the months are replaced by the minute options
  renderTime() {
    const act = !!(gameState.mil && gameState.mil.strikes && gameState.mil.strikes.length), g = $('time-grid'), box = $('op-time'); if (!g || !box) return;
    g.hidden = act; box.hidden = !act; $('time-title').textContent = act ? 'عملیات موشکی فعال' : 'گذر زمان';
    if (act) { box.innerHTML = this.opsHtml(); this.bindOps(box); } else box.innerHTML = '';
  },

  /* ----- 1. war room ----- */
  war(n) {
    const S = Military.gsEnsure(gameState), s = Military.summary(n), me = n.id;
    const T = this.target && this.target !== me ? Military.nodeOf(gameState, this.target) : null;
    const owned = MISSILES.filter(m => (s.stock[m.key] || 0) > 0);
    owned.forEach(m => { if (this.sel[m.key] > s.stock[m.key]) this.sel[m.key] = s.stock[m.key]; });
    const rows = owned.map(m => `<div class="sel-row" data-mkey="${m.key}"><span class="sr-n">${m.icon} ${m.fa}<small>${fa(s.stock[m.key], 0)} موجود · ${m.key === 'icbm' ? 'برد جهانی' : 'برد ' + fa(m.range, 0) + ' کم'}</small></span>
      <input type="text" inputmode="numeric" class="qty sm" value="${this.sel[m.key] ? this.sel[m.key] : ''}" placeholder="۰" aria-label="تعداد ${m.fa}"><button class="btn sm" data-all="${m.key}">همه</button></div>`).join('');
    const cats = STRIKE_TARGETS.map(t => `<button class="chip ${t.key === this.cat ? 'active' : ''}" data-cat="${t.key}">${t.icon} ${t.fa}</button>`).join('');
    const flying = this.opsHtml();
    const reps = S.reports.slice(0, 8).map(r => `<div class="rep-row"><span><b>${this.name(r.att)} ← ${this.name(r.tgt)}</b><small>${fa(r.fired, 0)} شلیک · ${fa(r.intercepted, 0)} رهگیری · ${fa(r.hits, 0)} اصابت</small></span><button class="btn sm" data-rep="${r.id}">نمایش</button></div>`).join('');
    const tsel = T ? `<div class="tsel"><span>🎯</span><b>${T.c.nameFa}</b><small>${T.c.nameEn} · ${fa(Military.distance(me, T.id), 0)} کم</small><button class="btn sm" data-clear="1">تغییر</button></div>` : '';
    return `<h2>🏛️ اتاق جنگ</h2>
      <div class="card-box"><h3>کشور هدف</h3>${tsel}<input type="search" id="wr-q" class="sel" placeholder="جست‌وجو: روسیه یا Russia" value="${this.q.replace(/"/g, '')}" autocomplete="off"><div id="wr-res" class="wr-res"></div></div>
      <div class="card-box"><h3>موشک‌های عملیات</h3>${rows || '<p class="neg-hint">موشکی در انبار نیست. از «تولیدات تسلیحات جنگی» موشک بساز.</p>'}
      <div class="res-sec">هدف حمله</div><div class="chips mil-cats">${cats}</div></div>
      <div class="card-box" id="wr-info"></div>
      <button class="btn primary wide" id="wr-go">🚀 پرتاب</button>
      <div class="card-box"><h3>🛡️ پدافند و مهمات شما</h3>${this.row('سامانه‌های پدافندی', fa(s.systems, 0))}${this.row('مهمات پدافند', `${fa(s.ammo, 0)} از ${fa(s.ammoCap, 0)}`, s.ammo <= 0 && s.systems > 0 ? 'neg' : '')}<p class="muted eco-note">خرید سامانه و مهمات از «تولیدات تسلیحات جنگی».</p></div>
      ${flying ? `<h2>عملیات در پرواز</h2>${flying}` : ''}${reps ? `<h2>نتایج عملیات</h2><div class="card-box">${reps}</div>` : ''}`;
  },
  items() { return Object.entries(this.sel).map(([type, qty]) => ({ type, qty })).filter(x => x.qty > 0); },
  // live summary of the operation (does not rebuild the page, so typing is not interrupted)
  refreshInfo(n) {
    const box = $('wr-info'), go = $('wr-go'); if (!box || !go) return;
    const me = n.id, T = this.target && this.target !== me ? Military.nodeOf(gameState, this.target) : null, items = Military.normItems(this.items());
    if (!T) { box.innerHTML = '<p class="muted">یک کشور هدف انتخاب کن.</p>'; go.disabled = true; go.textContent = '🚀 پرتاب'; return; }
    if (!items.length) { box.innerHTML = '<p class="muted">تعداد موشک‌های عملیات را وارد کن؛ می‌توانی چند نوع موشک را با هم بفرستی.</p>'; go.disabled = true; go.textContent = '🚀 پرتاب'; return; }
    const q = Military.quoteLaunch(gameState, me, T.id, items), intel = Military.intel(gameState, me, T.id), seen = intel && intel.seen;
    let total = 0, cost = 0, last = 0;
    const lines = items.map(it => { const m = MISSILE[it.type], tr = Military.trip(me, T.id, it.type), det = Military.detection(T.eco, m, tr.dist); total += it.qty; cost += it.qty * m.price * MIL.opShare; last = Math.max(last, tr.hours);
      const p = seen ? (T.eco.mil.def.systems > 0 && T.eco.mil.def.ammo > 0 ? fa(Military.interceptProb(m, det.warnMin) * 100, 0) + '٪' : 'بدون پدافند فعال') : 'نامشخص';
      return `<div class="kv"><span>${m.icon} ${fa(it.qty, 0)} ${m.fa}${tr.inRange ? '' : ' <em class="neg">خارج از برد</em>'}</span><b>${tr.inRange ? Military.hours(tr.hours) : '—'} · رهگیری ${p}</b></div>`; }).join('');
    box.innerHTML = `<h3>اطلاعات عملیات</h3>${this.row('جمع موشک‌ها', fa(total, 0))}${this.row('هزینه‌ی عملیات', money(cost))}${this.row('رسیدن آخرین موشک', Military.hours(last))}${lines}
      <div class="res-sec">اطلاعات شناسایی از ${T.c.nameFa}</div>${seen ? this.row('رادارها', fa(intel.radar, 0)) + this.row('سامانه‌های پدافندی', fa(intel.systems, 0)) + this.row('مهمات پدافند', fa(intel.ammo, 0)) + this.row('موجودی موشک', fa(intel.missiles, 0))
      : `<p class="muted">خارج از برد رادار شما (${fa(intel.range, 0)} کم) است؛ اطلاعات دقیق و احتمال رهگیری نامشخص است.</p>`}${q.ok ? '' : `<div class="neg-hint">${q.msg}</div>`}`;
    go.disabled = !q.ok; go.textContent = `🚀 پرتاب ${fa(total, 0)} موشک`;
  },
  refreshResults() {
    const r = $('wr-res'); if (!r) return; const list = this.search(this.q);
    r.innerHTML = this.q.trim() ? (list.length ? list.map(c => `<button class="wr-opt" data-pick="${c.id}"><b>${c.nameFa}</b><small>${c.nameEn}</small></button>`).join('') : '<p class="muted">کشوری پیدا نشد.</p>') : '';
  },

  /* ----- operation result: a short staged presentation of the final report ----- */
  showReports(list) { if (!list || !list.length) return; this.queue.push(...list); if (!$('op-ov')) this.nextReport(); },
  nextReport(instant) {
    const r = this.queue.shift(); if (!r) { const o = $('op-ov'); if (o) o.remove(); return; }
    Military.upgradeReport(r);
    let ov = $('op-ov'); if (ov) ov.remove();
    ov = document.createElement('div'); ov.id = 'op-ov'; ov.className = 'op-ov';
    const reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches, skip = instant || reduce;
    ov.innerHTML = `<div class="op-box"><div class="op-stage ${skip ? 'hidden' : ''}" id="op-stage"><small>عملیات موشکی</small><p>در حال ورود به مرحله نهایی…</p><div class="op-scan"><i></i></div><em>برای رد کردن لمس کن</em></div>
      <div class="op-rep ${skip ? 'in' : 'hidden'}" id="op-rep">${this.reportHtml(r)}</div><button class="btn primary wide op-next ${skip ? '' : 'hidden'}" id="op-next">${this.queue.length ? 'گزارش بعدی' : 'ادامه'}</button></div>`;
    document.body.appendChild(ov);
    const show = () => { const st = $('op-stage'), rp = $('op-rep'); if (!st || st.classList.contains('hidden')) return; st.classList.add('hidden'); rp.classList.remove('hidden'); rp.classList.add('in'); $('op-next').classList.remove('hidden'); this.countUp(rp); };
    if (skip) this.countUp($('op-rep')); else { const t = setTimeout(show, 1700); ov.querySelector('#op-stage').onclick = () => { clearTimeout(t); show(); }; }
    $('op-next').onclick = () => this.nextReport(true);
  },
  countUp(root) {
    if (typeof Sound !== 'undefined') Sound.report();          // «report ready» tone (quiet)
    root.querySelectorAll('[data-count]').forEach(el => { const to = Number(el.dataset.count), t0 = performance.now(), dur = 900;
      const f = t => { const k = Math.min(1, (t - t0) / dur), v = Math.round(to * (1 - Math.pow(1 - k, 3))); el.textContent = fa(v, 0); if (k < 1) requestAnimationFrame(f); };
      el.textContent = fa(0, 0); requestAnimationFrame(f); });
  },
  // damage rows: ONLY things that really happened in this operation (read from the report's fx)
  // v0.10.1: one explicit «قبل ← بعد» line (the player never has to guess which number is the old one)
  baLine(l) {
    const f = v => l.m ? money(v) : l.p ? people(v) : fa(v, l.d ? 1 : 0);
    if (l.n != null) return `<div class="op-d neg"><span>${l.k}</span><b>${fa(l.n, 0)} ${l.noun}</b></div>`;
    if (l.v != null) return `<div class="op-d neg"><span>${l.k}</span><b>${fa(l.v, l.d ? 1 : 0)}</b></div>`;
    return `<div class="op-d"><span>${l.k}</span><b class="ba"><em>قبل:</em> ${f(l.b)} <i>←</i> <em>بعد:</em> ${f(l.a)}</b></div>`;
  },
  baHtml(ba) { return ba.map(sec => `<div class="op-ba"><h5>${sec.t}</h5>${sec.lines.map(l => this.baLine(l)).join('')}</div>`).join(''); },
  damageRows(r) {
    const x = r.fx || {}, out = [], d = (t, v, cls) => out.push([t, v, cls || 'neg']);
    if (x.ba && x.ba.length) {   // v0.10.1 reports: the before → after sections above already list buildings, capacities, GDP and population
      if (x.growthHit > 0.01) d('اثر اقتصادی', `رشد موقت ${fa(x.growthHit, 1)} واحد کمتر`);
      if (x.satHit > 0.05) d('کاهش رضایت', `${fa(x.satHit, 1)} امتیاز (موقت)`);
      if (x.recon > 0) d('هزینه‌ی بازسازی برای کشور هدف', money(x.recon));
      if (x.cbPts > 0) d('اثر روی ارزش پول', `−${fa(x.cbPts, 1)} امتیاز قدرت ارز (تا ۳ دوره)`);
      if (x.delayMonths) d('تأخیر تولید نظامی', `${fa(x.delayMonths, 0)} ماه`);
      return out;
    }
    const b = x.buildings ? Object.entries(x.buildings).map(([k, v]) => `${fa(v, 0)} ${Military.nameOf(k)}`).join(' و ') : '';
    if (x.cat === 'gov' && x.govLoss > 0) d('خسارت زیرساختی', `ساختمان‌های دولتی · ${money(x.govLoss)}`);
    if (x.cat === 'energy' && (b || x.elecPct)) d('خسارت انرژی', [b, x.elecPct ? `ظرفیت برق ${fa(x.elecPct * 100, 1)}٪ کمتر` : ''].filter(Boolean).join(' · '));
    if (x.cat === 'factory' && (b || x.capPct)) d('خسارت تولید', [b, x.capPct ? `ظرفیت صنعتی ${fa(x.capPct * 100, 1)}٪ کمتر` : ''].filter(Boolean).join(' · '));
    if (x.defSystems || x.ammoLost || x.delayMonths) d('خسارت نظامی', [x.defSystems ? `${fa(x.defSystems, 0)} سامانه پدافندی` : '', x.ammoLost ? `${fa(x.ammoLost, 0)} مهمات` : '', x.delayMonths ? `${fa(x.delayMonths, 0)} ماه تأخیر در تولید` : ''].filter(Boolean).join(' · '));
    if (x.radarLost) d('خسارت راداری', `${fa(x.radarLost, 0)} رادار نابود شد`);
    if (x.siloLost || x.missilesLost) d('خسارت سیلو', [x.siloLost ? `${fa(x.siloLost, 0)} سیلو` : '', x.missilesLost ? `${fa(x.missilesLost, 0)} موشک از بین رفت` : ''].filter(Boolean).join(' · '));
    if (x.gdpLoss > 0) { d('اثر اقتصادی', `فعالیت اقتصادی کاهش یافت${x.growthHit > 0.01 ? ' · رشد موقت ' + fa(x.growthHit, 1) + ' واحد کمتر' : ''}`); d('کاهش GDP', money(x.gdpLoss)); }
    if (x.popLost > 0) d('کاهش جمعیت', people(x.popLost));
    if (x.satHit > 0.05) d('کاهش رضایت', `${fa(x.satHit, 1)} امتیاز (موقت)`);
    if (x.recon > 0) d('هزینه‌ی بازسازی برای کشور هدف', money(x.recon));
    if (x.cbPts > 0) d('اثر روی ارزش پول', `−${fa(x.cbPts, 1)} امتیاز قدرت ارز (تا ۳ دوره)`);
    return out;
  },
  reportHtml(r) {
    let step = 0; const rv = () => `style="--d:${(step++ * 0.12).toFixed(2)}s"`;
    const cat = STRIKE_TARGETS.find(x => x.key === r.cat) || { fa: '', icon: '' }, groups = r.groups || [], hit = r.hits > 0;
    const pct = r.fired ? r.intercepted / r.fired * 100 : 0;
    const per = groups.map(g => { const m = MISSILE[g.type]; return `<div class="op-g"><b>${m.icon} ${m.fa}</b><span>شلیک ${fa(g.qty, 0)} · رهگیری ${fa(g.intercepted, 0)} · اصابت ${fa(g.hits, 0)}</span><small>احتمال رهگیری ${r.systems > 0 ? fa(g.prob * 100, 0) + '٪' : 'بدون پدافند'}${g.noAmmo ? ' · ' + fa(g.noAmmo, 0) + ' بدون مهمات' : ''}${g.saturated ? ' · ' + fa(g.saturated, 0) + ' فراتر از توان درگیری' : ''}</small></div>`; }).join('');
    const dm = this.damageRows(r), fallback = !dm.length && hit && r.lines && r.lines.length && !(r.fx && Object.keys(r.fx).length > 1);
    const baSec = hit && r.fx && r.fx.ba && r.fx.ba.length ? this.baHtml(r.fx.ba) : '';
    const dmg = hit ? baSec + (dm.length ? dm.map(([t, v, c]) => `<div class="op-d ${c}"><span>${t}</span><b>${v}</b></div>`).join('') : fallback ? r.lines.map(l => `<div class="op-d"><span></span><b>${l}</b></div>`).join('') : baSec ? '' : '<p class="muted">موشک‌های رسیده خسارت قابل‌ثبت ایجاد نکردند.</p>')
      : '<p class="op-verdict good">هیچ موشکی به هدف نرسید؛ هیچ خسارتی وارد نشد.</p>';
    const g0 = groups[0] || {};
    return `<div class="op-head rv" ${rv()}><small>عملیات موشکی</small><h2>پایان یافت</h2><div class="op-sides"><span>مهاجم <b>${this.name(r.att)}</b></span><span>هدف <b>${this.name(r.tgt)}</b></span></div><p class="muted">${cat.icon} ${cat.fa} · ${fa(r.dist, 0)} کیلومتر</p></div>
      <div class="op-trio rv" ${rv()}><div><b data-count="${r.fired}">${fa(r.fired, 0)}</b><span>موشک شلیک‌شده</span></div><div class="ic"><b data-count="${r.intercepted}">${fa(r.intercepted, 0)}</b><span>رهگیری‌شده</span></div><div class="hit"><b data-count="${r.hits}">${fa(r.hits, 0)}</b><span>اصابت موفق</span></div></div>
      <div class="op-bar rv" ${rv()}><i style="--w:${pct}%"></i></div><p class="op-verdict rv" ${rv()}>${r.result}</p>
      <h4 class="rv" ${rv()}>به تفکیک نوع موشک</h4><div class="rv" ${rv()}>${per}</div>
      <h4 class="rv" ${rv()}>خسارت‌ها</h4><div class="rv" ${rv()}>${dmg}</div>
      <details class="op-more rv" ${rv()}><summary>جزئیات شناسایی و پدافند</summary>${this.row('زمان شناسایی', g0.covered ? 'هنگام پرتاب' : fa((g0.detectedAfterH || 0) * 60, 0) + ' دقیقه پس از پرتاب')}${this.row('فاصله‌ی باقی‌مانده هنگام شناسایی', fa(g0.remainKm || 0, 0) + ' کیلومتر')}
      ${this.row('هشدار راداری', `${g0.warn || '—'}${g0.warnMin != null ? ' (' + fa(g0.warnMin, 1) + ' دقیقه)' : ''}`)}${Dip.isPlayer(r.tgt) ? this.row('مهمات پدافند', `${fa(r.ammoBefore || 0, 0)} ← ${fa(r.ammoAfter || 0, 0)}`) : ''}${this.row('هزینه‌ی عملیات مهاجم', money(r.opCost || 0))}</details>`;
  },

  /* ----- events ----- */
  bind(box, n) {
    box.querySelectorAll('[data-mview]').forEach(b => b.onclick = () => { this.view = b.dataset.mview; this.render(); window.scrollTo && window.scrollTo(0, 0); });
    const done = (msg, title) => { Store.save(); EcoUI.toast(msg, title); UI.renderAll(); };
    // production
    const pitem = id => this.prodItems().find(x => x.id === id);
    box.querySelectorAll('[data-pid]').forEach(card => {
      const it = pitem(card.dataset.pid), inp = card.querySelector('.qty'), sub = card.querySelector('.pq'); if (!inp) return;
      const upd = () => { const qy = this.parseQty(inp.value); if (!qy) { sub.innerHTML = ''; return; } const q = Military.quoteOrder(this.node(), it.kind, it.type, qy);
        sub.innerHTML = q.ok ? `هزینه کل: <b class="neg">${money(q.cost)}</b> · آهن ${fa(q.iron, 2)} · نفت ${fa(q.oil, 2)} · ${fa(q.months, 0)} ماه` : `<span class="neg">${q.msg}</span>`; };
      inp.oninput = upd;
      const mx = card.querySelector('[data-pmax]'); if (mx) mx.onclick = () => { inp.value = Military.maxOrder(this.node(), it.kind, it.type); upd(); };
      const go = card.querySelector('[data-pgo]'); if (go) go.onclick = () => { const nn = this.node(), r = Military.order(nn, it.kind, it.type, this.parseQty(inp.value)); if (!r.ok) { EcoUI.toast(r.msg); return; }
        Military.commit(gameState, nn); done(`${fa(r.qty, 0)} ${it.noun} سفارش داده شد؛ ${money(r.cost)} از خزانه پرداخت شد.`, '🏭 تولید تسلیحات'); };
    });
    // war room
    const q = box.querySelector('#wr-q');
    if (q) { q.oninput = () => { this.q = q.value; this.refreshResults(); }; this.refreshResults(); this.refreshInfo(n); }
    box.querySelectorAll('.wr-res').forEach(el => el.onclick = e => { const b = e.target.closest('[data-pick]'); if (b) { this.target = b.dataset.pick; this.q = ''; this.render(); } });
    box.querySelectorAll('[data-clear]').forEach(b => b.onclick = () => { this.target = null; this.render(); });
    box.querySelectorAll('[data-cat]').forEach(b => b.onclick = () => { this.cat = b.dataset.cat; this.render(); });
    box.querySelectorAll('.sel-row').forEach(row => { const k = row.dataset.mkey, inp = row.querySelector('.qty');
      inp.oninput = () => { const have = Military.nodeOf(gameState, n.id).eco.mil.stock[k] || 0; this.sel[k] = Math.min(have, this.parseQty(inp.value)); this.refreshInfo(n); };
      row.querySelector('[data-all]').onclick = () => { const have = Military.nodeOf(gameState, n.id).eco.mil.stock[k] || 0; this.sel[k] = this.sel[k] === have ? 0 : have; inp.value = this.sel[k] || ''; this.refreshInfo(n); }; });
    const go = box.querySelector('#wr-go');
    if (go) go.onclick = () => {
      const items = this.items(), total = items.reduce((a, x) => a + x.qty, 0), r = Military.launch(gameState, n.id, this.target, items, this.cat);
      if (!r.ok) { EcoUI.toast(r.msg); return; }
      this.sel = {}; done(`${fa(total, 0)} موشک پرتاب شد. آخرین موشک ${Military.hours(r.strike.etaH)} دیگر می‌رسد.`, '🚀 عملیات آغاز شد');
    };
    this.bindOps(box);
    box.querySelectorAll('[data-rep]').forEach(b => b.onclick = () => { const r = gameState.mil.reports.find(x => x.id === Number(b.dataset.rep)); if (r) { this.queue = [r]; this.nextReport(true); } });
  }
};
