'use strict';
/* =========================================================
 * Live UI (v0.10.3): the «وضعیت کشور» text and the live-news ticker of the Country page. Display only – all logic is in live.js.
 * ========================================================= */
const LiveUI = {
  sig: null,
  render() { try { this.watchResize(); this.renderStatus(); this.renderTicker(); } catch (e) { console.error('LiveUI', e); } },
  renderStatus() {
    const el = $('hero-situation'); if (!el) return;
    const s = Live.status(gameState);
    el.hidden = !s.text; el.className = 'situation ' + (s.tone || '');
    el.innerHTML = '<span class="sit-label">وضعیت کشور</span>';
    el.appendChild(h('p', '', s.text));
  },
  // Sheet of one country from the Ranking: public values now, and how they moved in the last period (read from the live world state)
  openCountry(id) {
    const gs = gameState, own = id === gs.selectedCountry, node = Live.nodeOf(gs, id); if (!node) return;
    const I = Live.MI, cur = Live.metrics(node), pr = gs.live && gs.live.pr, a = pr && pr.a[id], mo = Live.prMonths(gs), F = (v, d) => Live.F(v, d);
    const sgn = d => (d > 0 ? '+' : d < 0 ? '−' : ''), rel = (x, y) => x > 0 && y != null ? (y / x - 1) * 100 : null;
    const spec = [['gdp', 'GDP', v => Live.money(v), 'rel', true], ['pop', 'جمعیت', v => typeof people === 'function' ? people(v) : F(v, 2), 'rel', true], ['treas', 'خزانه دولت', v => Live.money(v), 'abs', true],
      ['debt', 'بدهی', v => Live.money(v), 'rel', false], ['built', 'ساختمان‌ها', v => F(v, 0), 'abs', true], ['fx', 'ارزش پول ملی (از ۳۰۰)', v => F(v, 0), 'abs', true]];
    const rows = spec.map(([k, label, fmt, kind, upGood]) => {
      const now = cur[I[k]], was = a ? a[I[k]] : null; let delta = 'بدون تغییر', cls = '', sub = 'مقدار فعلی: ' + (now == null ? 'نامشخص' : fmt(now));
      if (now != null && was != null) {
        const d = kind === 'rel' ? rel(was, now) : now - was, tiny = d == null || Math.abs(d) < (kind === 'rel' ? 0.05 : (k === 'treas' ? 1e-9 : 0.5));
        if (!tiny) { delta = sgn(d) + (kind === 'rel' ? F(Math.abs(d), 1) + '٪' : (k === 'treas' ? Live.money(Math.abs(d)) : F(Math.abs(d), k === 'fx' ? 0 : 0))); cls = (d > 0) === upGood ? 'pos' : 'neg'; sub = `${fmt(was)} ← ${fmt(now)}`; }
      }
      return `<div class="rrow"><div><span>${label}</span><b class="d ${cls}">${delta}</b></div><small>${sub}</small></div>`;
    }).join('');
    $('report-title').textContent = `${node.c.nameFa}${mo ? ' · تغییرات ' + Live.monthsFa(mo) : ''}`;
    $('report-rows').innerHTML = rows + `<p class="muted" style="text-align:center;margin-top:8px;font-size:12px">${a ? 'مقادیر عمومی کشور، از وضعیت زنده‌ی جهان.' : 'هنوز دوره‌ای برای مقایسه ثبت نشده است؛ زمان را جلو ببرید.'}</p>`;
    $('modal-report').classList.remove('hidden');
  },
  // News page: three category cards on top (filter), then the news list. Every entry is ONE event; the card only filters by its category label.
  initNews() {
    if (this._nn) return; this._nn = true;
    $('news-cats').addEventListener('click', e => {
      const b = e.target.closest && e.target.closest('button[data-cat]'); if (!b) return;
      const L = Live.ensure(gameState); L.cat = L.cat === b.dataset.cat ? null : b.dataset.cat;     // tap again = show all
      this.renderNews(); if (typeof Store !== 'undefined') Store.save();
    });
    $('news-filter').addEventListener('click', () => { Live.ensure(gameState).cat = null; this.renderNews(); });
  },
  renderNews() {
    this.initNews();
    const L = Live.ensure(gameState), all = gameState.news, sel = L.cat && LIVE_CATS[L.cat] ? L.cat : null, cnt = { dip: 0, war: 0, eco: 0 };
    all.forEach(n => Live.catsOfNews(n).forEach(c => { if (cnt[c] != null) cnt[c]++; }));
    const box = $('news-cats'); box.innerHTML = '';
    ['dip', 'war', 'eco'].forEach(k => {
      const b = h('button', 'ncat ' + k + (sel === k ? ' active' : '')); b.dataset.cat = k; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', sel === k ? 'true' : 'false');
      b.append(h('i', '', LIVE_CATS[k].icon), h('span', '', LIVE_CATS[k].fa), h('small', '', cnt[k] ? fa(cnt[k], 0) + ' خبر' : 'بدون خبر')); box.appendChild(b);
    });
    const f = $('news-filter'); f.hidden = !sel; if (sel) f.textContent = `نمایش فقط «${LIVE_CATS[sel].fa}» · لمس برای نمایش همه`;
    const ul = $('news-list'); ul.innerHTML = '';
    const list = sel ? all.filter(n => Live.catsOfNews(n).includes(sel)) : all;
    if (!list.length) { ul.appendChild(h('li', 'muted', sel ? 'هنوز خبری در این دسته ثبت نشده است.' : 'هنوز خبری ثبت نشده است.')); return; }
    list.slice(0, 150).forEach(n => {
      const li = h('li', n.lvl >= 3 ? 'lv3' : n.lvl === 2 ? 'lv2' : ''); li.append(h('small', '', dateText(new Date(n.date))));
      if (n.title) li.append(h('b', '', n.title), h('br'));
      li.append(n.text); ul.appendChild(li);
    });
  },
  renderTicker() {
    const box = $('live-news'); if (!box) return;
    const items = Live.visible(gameState), sig = items.map(x => x.id + ':' + x.lvl).join('|');
    if (sig === this.sig && $('live-track').childNodes.length) return;          // same items: do not restart the animation
    this.sig = sig;
    const track = $('live-track'); track.innerHTML = ''; track.style.animationDuration = '';
    box.classList.toggle('live-none', !items.length);
    if (!items.length) { track.appendChild(h('span', 'live-empty', 'هنوز خبر مهمی در جهان ثبت نشده است.')); track.classList.remove('run'); return; }
    const viewW = track.parentElement ? track.parentElement.clientWidth : 0;
    const copy = aria => {
      const g = h('div', 'live-set'); if (aria) g.setAttribute('aria-hidden', 'true');
      if (viewW) g.style.minWidth = viewW + 'px';                           // a short list still fills the strip, so the loop is seamless
      items.forEach(x => { const it = h('span', 'live-item lv' + x.lvl); it.append(h('i', '', x.icon || '📰'), document.createTextNode(' ' + x.text)); g.appendChild(it); });
      return g;
    };
    track.append(copy(false), copy(true));
    track.classList.add('run');
    requestAnimationFrame(() => {                                              // slow, readable speed: about 45 px per second
      const w = track.firstChild ? track.firstChild.getBoundingClientRect().width : 0;
      const D = Math.min(240, Math.max(24, Math.round(w / 45))); track.dataset.dur = D; track.style.animationDuration = D + 's';
    });
    this.initDrag();
  },
  // v0.11: the strip can be pulled by hand (touch swipe or mouse drag). While it is held the automatic scroll stops; on release it continues from where the hand left it.
  initDrag() {
    if (this._dr) return; const view = document.querySelector('#live-news .live-view'), track = $('live-track'); if (!view || !track) return; this._dr = true;
    let st = null;
    const tx = () => { const m = /matrix\(([^)]+)\)/.exec(getComputedStyle(track).transform || ''); return m ? parseFloat(m[1].split(',')[4]) || 0 : 0; };
    view.addEventListener('pointerdown', e => {
      if ((e.button && e.button > 0) || !track.classList.contains('run') || !track.firstChild) return;
      const W = track.firstChild.getBoundingClientRect().width; if (!(W > 0)) return;
      st = { x: e.clientX, off: tx(), W, moved: 0, id: e.pointerId, cur: null };
      try { view.setPointerCapture(e.pointerId); } catch (x) { /* older browsers */ }
      track.style.animation = 'none'; track.style.transform = `translateX(${st.off}px)`; view.classList.add('drag');
    });
    view.addEventListener('pointermove', e => {
      if (!st || e.pointerId !== st.id) return;
      const dx = e.clientX - st.x; st.moved = Math.max(st.moved, Math.abs(dx));
      st.cur = (((st.off + dx) % st.W) + st.W) % st.W;                       // the set is repeated twice, so the strip wraps without a jump
      track.style.transform = `translateX(${st.cur}px)`;
    });
    const end = () => {
      if (!st) return; const off = st.cur == null ? st.off : st.cur, D = parseFloat(track.dataset.dur) || 40;
      track.style.transform = ''; track.style.animation = ''; track.style.animationDuration = D + 's'; track.style.animationDelay = `-${(off / st.W) * D}s`;     // auto scroll resumes from here
      this.dragged = st.moved > 6; st = null; view.classList.remove('drag'); setTimeout(() => { this.dragged = false; }, 60);
    };
    view.addEventListener('pointerup', end); view.addEventListener('pointercancel', end);
  },
  watchResize() { if (this._rs || typeof window === 'undefined' || !window.addEventListener) return; this._rs = true; let t = null; window.addEventListener('resize', () => { clearTimeout(t); t = setTimeout(() => { this.sig = null; this.render(); }, 200); }); }
};
if (typeof module !== 'undefined') module.exports = { LiveUI };
