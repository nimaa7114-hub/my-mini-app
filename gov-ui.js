'use strict';
/* =========================================================
 * «مدیریت جامعه» (v0.11.1): ONE card of the Country page. It holds the support of the people, the protest situation and — behind four small tabs —
 * healthcare, welfare, ideology and the actions of the government (cash subsidy, media support, answers to protests). It is not part of the Economy menu.
 * Display and input only: all rules are in gov.js.
 * ========================================================= */
const GovUI = {
  open: null,                                   // 'health' | 'welfare' | 'ideology' | 'actions' | null
  sel: { health: null, welfare: null, ideo: null },
  node() { return { isPlayer: true, id: gameState.selectedCountry, c: currentCountry(), eco: gameState.eco, t: gameState.treasury }; },
  commit(n) { gameState.treasury = n.t; Store.save(); UI.renderAll(); },
  near(arr, v) { return arr.reduce((b, x, i) => Math.abs(x - v) < Math.abs(arr[b] - v) ? i : b, 0); },

  renderCard() {
    const box = $('gov-card'); if (!box) return;
    const eco = gameState.eco, c = currentCountry(), v = eco && eco.enabled && c ? Gov.view({ c, eco, isPlayer: true }) : null;
    if (!v) { box.hidden = true; return; }
    const g = eco.gov, tabs = [['health', '🩺', 'سلامت', gfa(g.health, 1) + '٪'], ['welfare', '🤝', 'رفاه', gfa(g.welfare, 1) + '٪'], ['ideology', '🏛', 'ایدئولوژی', ''], ['actions', '📢', 'اقدامات', g.stage >= 1 ? '●' : '']];
    box.hidden = false;
    box.innerHTML = `<div class="gv-head"><b class="gv-title">مدیریت جامعه</b><i class="gv-chip s${Math.min(v.stage, 6)}">${v.stageFa}</i></div>
      <div class="gv-main"><b class="gv-num ${v.band}">${gfa(v.support, 0)}٪</b><div><small class="muted">حمایت از دولت / افکار جامعه</small><p class="gv-text">${v.analysis}</p></div></div>
      ${v.stage >= 1 ? `<p class="gv-line">${v.protestLine}</p>` : ''}
      ${v.protesters ? `<div class="gv-row"><span>${v.protLabel}</span><b>${v.protesters} نفر</b></div>` : ''}
      ${v.risk ? `<p class="gv-risk">⚠️ ${v.risk}</p>` : ''}
      <div class="gv-tabs">${tabs.map(t => `<button class="gv-tab ${this.open === t[0] ? 'active' : ''}" data-gt="${t[0]}"><i>${t[1]}</i><span>${t[2]}</span>${t[3] ? `<small>${t[3]}</small>` : ''}</button>`).join('')}</div>
      <p class="gv-tabhint">برای مشاهده و مدیریت هر بخش، روی آن کلیک کنید.</p>
      ${this.open ? `<div class="gv-panel">${this.panel(c, eco, g)}</div>` : ''}`;
    this.bind(box, c);
  },
  panel(c, eco, g) {
    if (this.open === 'health' || this.open === 'welfare') return this.levels(this.open, c, g);
    if (this.open === 'ideology') return this.ideology(c, g);
    return this.actions(c, eco, g);
  },

  /* ---------- healthcare / welfare: six levels ---------- */
  levels(kind, c, g) {
    const arr = GOV[kind], names = GOV[kind + 'Name'], txt = GOV[kind + 'Txt'], cur = g[kind], curIdx = this.near(arr, cur), chosen = this.sel[kind] ?? curIdx, gdp = c.gdp;
    const rows = arr.map((l, i) => `<button class="lvrow ${i === chosen ? 'lv-sel' : ''} ${i === curIdx ? 'lv-cur' : ''}" data-lv="${kind}:${i}"><span class="lvdot"></span>
      <span class="lvtxt"><b>${names[i]}${i === curIdx ? ' <em class="lvnow">سطح فعلی</em>' : ''}</b><em>${gfa(l, l % 1 ? 1 : 0)}٪ GDP در سال</em><small>${txt[i]}</small></span>
      <span class="lvcost">${money(l / 100 * gdp)}<small>در سال</small></span></button>`).join('');
    const d = (arr[chosen] - cur) / 100 * gdp, same = Math.abs(arr[chosen] - cur) < 0.005, per = ECON.stepMonths;
    const foot = same ? `هزینه‌ی فعلی: ${gfa(cur, 2)}٪ GDP (${money(cur / 100 * gdp)} در سال)` : `${d > 0 ? 'هزینه‌ی اضافه' : 'صرفه‌جویی'}: ${money(Math.abs(d))} در سال؛ از خزانه به‌تدریج و متناسب با هر دوره پرداخت می‌شود (حدود ${money(Math.abs(d) * per / 12)} در هر ${gfa(per)} ماه).`;
    return `<div class="lvlist">${rows}</div><p class="muted gv-hint">${foot}</p><button class="btn primary wide" data-apply="${kind}" ${same ? 'disabled' : ''}>اعمال سطح انتخاب‌شده</button>
      <p class="muted gv-hint">هزینه‌ی واقعی از GDP همین کشور محاسبه می‌شود و از خزانه می‌رود؛ GDP مستقیم کم نمی‌شود. اثرها با گذر زمان ظاهر می‌شوند.</p>`;
  },

  /* ---------- ideology ---------- */
  ideology(c, g) {
    const I = GOV_IDEO[g.ideology], mo = Gov.mo(), wait = g.ideoAt != null ? Math.max(0, 24 - (mo - g.ideoAt)) : 0, cur = this.sel.ideo || g.ideology;
    const opts = Object.keys(GOV_IDEO).map(k => `<option value="${k}" ${k === cur ? 'selected' : ''}>${GOV_IDEO[k].fa}</option>`).join('');
    return `<div class="gv-top"><h4>ایدئولوژی حکومت</h4><b>${I.fa}</b></div><p class="muted gv-hint">${I.d}</p>
      <div class="gv-apply"><select id="gv-ideo" class="gv-select">${opts}</select><button class="btn small" id="gv-ideo-go">تغییر</button></div>
      <p class="muted gv-hint">تغییر ایدئولوژی ${money(0.004 * c.gdp)} هزینه دارد، ${gfa(6)} ماه دوره‌ی گذار ناپایدار می‌سازد و ${wait > 0 ? `تا ${gfa(wait)} ماه دیگر ممکن نیست` : 'هر ۲ سال یک‌بار ممکن است'}. ایدئولوژی فقط شیوه‌ی واکنش جامعه را تغییر می‌دهد؛ خوب یا بد بودن کشور را تعیین نمی‌کند.</p>`;
  },

  /* ---------- actions: public opinion + answers to protests (offered by severity) ---------- */
  actions(c, eco, g) {
    const n = this.node(), s = g.stage, rows = Gov.options(n), mo = Gov.mo(), a = g.act.payment, wait = a ? Math.max(0, 6 - (mo - a.at)) : 0;
    const pay = Object.keys(GOV.payments).map(k => { const P = GOV.payments[k], cost = P.share * c.gdp, bad = wait > 0 || gameState.treasury < cost || (g.support >= 62 && s < 1);
      return `<button class="btn small gv-pay" data-pay="${k}" ${bad ? 'disabled' : ''}>${P.fa}<br><small>${money(cost)}</small></button>`; }).join('');
    const payNote = wait > 0 ? `یارانه نقدی بعدی ${gfa(wait)} ماه دیگر ممکن است.` : (g.support >= 62 && s < 1 ? 'فعلاً حمایت عمومی بالاست و نیازی به یارانه نقدی نیست.' : 'یارانه‌های پیاپی اثر کمتری دارند.');
    const m = rows.find(o => o.id === 'media');
    const item = o => `<div class="gv-resp ${o.ok ? '' : 'off'}"><div><b>${o.fa}</b><p class="muted">${o.desc}</p><small class="muted">هزینه ${money(o.cost)}${o.ok ? '' : ' · ' + o.why}</small></div><button class="btn small" data-resp="${o.id}" ${o.ok ? '' : 'disabled'}>اجرا</button></div>`;
    const prot = rows.filter(o => o.show && o.id !== 'media');
    return `<div class="gv-top"><h4>💵 یارانه نقدی</h4></div><p class="muted gv-hint">${GOV.subsidyDesc}</p><div class="gv-pays">${pay}</div><p class="muted gv-hint">${payNote} هزینه از خزانه کم و در هزینه‌های دولت ثبت می‌شود.</p>
      <div class="gv-top gv-sep"><h4>📺 حمایت رسانه‌ای حکومت</h4></div>${item(m)}<p class="muted gv-hint">اثر آن کوچک و تدریجی است و مشکلات واقعی (تورم، بیکاری، فقر، جنگ) را پنهان نمی‌کند.</p>
      <div class="gv-top gv-sep"><h4>📢 پاسخ به اعتراضات</h4><b>${GOV.stageFa[s]}</b></div>
      ${s >= 1 ? prot.map(item).join('') + (s < 5 ? '<p class="muted gv-hint">با وخیم‌تر شدن اوضاع، گزینه‌های شدیدتر فعال می‌شوند.</p>' : '') : '<p class="muted gv-hint">فعلاً اعتراضی فعال نیست؛ گزینه‌های پاسخ در صورت نارضایتی یا اعتراض نمایش داده می‌شوند.</p>'}`;
  },

  bind(box, c) {
    box.querySelectorAll('[data-gt]').forEach(b => b.onclick = () => { this.open = this.open === b.dataset.gt ? null : b.dataset.gt; this.renderCard(); });
    box.querySelectorAll('[data-lv]').forEach(b => b.onclick = () => { const [k, i] = b.dataset.lv.split(':'); this.sel[k] = Number(i); this.renderCard(); });
    box.querySelectorAll('[data-apply]').forEach(b => b.onclick = () => { const k = b.dataset.apply, n = this.node(), v = GOV[k][this.sel[k] ?? this.near(GOV[k], n.eco.gov[k])]; const r = Gov.setLevel(n, k, v); this.sel[k] = null; EcoUI.toast(r.ok ? (k === 'health' ? 'سطح درمان تغییر کرد؛ هزینه از همین دوره از خزانه پرداخت می‌شود.' : 'سطح رفاه اجتماعی تغییر کرد؛ هزینه از همین دوره از خزانه پرداخت می‌شود.') : r.msg); this.commit(n); });
    const sel = box.querySelector('#gv-ideo'); if (sel) sel.onchange = () => { this.sel.ideo = sel.value; };
    const go = box.querySelector('#gv-ideo-go'); if (go) go.onclick = () => { const n = this.node(), r = Gov.changeIdeology(n, sel.value); this.sel.ideo = null; EcoUI.toast(r.msg); if (r.ok) this.commit(n); };
    box.querySelectorAll('[data-resp]').forEach(b => b.onclick = () => { const n = this.node(), r = Gov.act(n, b.dataset.resp); EcoUI.toast(r.msg); if (r.ok) this.commit(n); });
    box.querySelectorAll('[data-pay]').forEach(b => b.onclick = () => { const n = this.node(), r = Gov.act(n, 'payment', { size: b.dataset.pay }); EcoUI.toast(r.msg); if (r.ok) this.commit(n); });
  },

  /* ---------- end of the game ---------- */
  showOver() {
    const o = gameState.over; if (!o) return;
    $('report-title').textContent = 'سقوط حکومت';
    $('report-rows').innerHTML = `<p class="gv-over">حکومت ${currentCountry().nameFa} در ${dateText(new Date(o.date))} سقوط کرد؛ بحران سیاسی بدون پاسخ مؤثر ادامه یافت و کنترل نهادهای اصلی از دست رفت. بازی در این نقطه پایان یافته است.</p>
      <button class="btn wide" id="gv-new" style="margin-top:10px">شروع بازی جدید</button>`;
    $('modal-report').classList.remove('hidden');
    const b = $('gv-new'); if (b) b.onclick = () => { Store.clear(); location.reload(); };
  }
};
