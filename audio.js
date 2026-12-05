'use strict';
/* =========================================================
 * Audio Manager (v0.9.2). One place controls every sound; the files live in assets/audio/ (see assets/audio/README.txt).
 *  - Nothing plays before the first user gesture (browser autoplay rules). The first tap creates / resumes the AudioContext.
 *  - SFX: click, slider tick, radar ping, launch, impact, report ready, alert. Music: ONE dark ambient loop, quiet, can be switched off.
 *  - Never annoying: every sound has a minimum gap, the number of voices at once is limited, and many missiles = ONE layered sound
 *    (launch: 1–3 layers by missile count; impacts of the same moment are merged into one blast with up to 3 layers).
 *  - Settings (master / music / sfx volume, music on/off, mute) are saved in localStorage ('countrysim.audio.v1').
 *  - It only LISTENS to the game (Military.onEvent, DOM clicks); it never changes game logic, and a failure here never stops the game.
 * ======================================================= */
const Sound = {
  KEY: 'countrysim.audio.v1', DIR: 'assets/audio/',
  FILES: { click: 'click.mp3', slider: 'slider.mp3', radar: 'radar.mp3', launch: 'launch.mp3', impact: 'impact.mp3', report: 'report.mp3', alert: 'alert.mp3', music: 'music.mp3' },
  GAP: { click: 45, slider: 110, radar: 1200, launch: 500, impact: 200, report: 800, alert: 2500 },          // minimum ms between two plays of the same sound
  LEVEL: { click: 0.55, slider: 0.30, radar: 0.70, launch: 0.80, impact: 0.90, report: 0.45, alert: 0.60 },     // relative loudness of each sound
  MAX_VOICES: 6, MUSIC_FADE: 3, SLIDER_NOTCHES: 20,
  st: { master: 0.8, music: 0.3, sfx: 0.8, musicOn: true, mute: false },
  ctx: null, buses: null, bufs: {}, last: {}, voices: 0, unlocked: false, failed: false, loading: null,
  stats: { played: {}, dropped: {}, sources: 0 },
  mus: { on: false, timer: null, nodes: [] },

  /* ---------- settings ---------- */
  load() {
    try { const s = JSON.parse(localStorage.getItem(this.KEY) || 'null'); if (s) ['master', 'music', 'sfx'].forEach(k => { if (typeof s[k] === 'number' && s[k] >= 0 && s[k] <= 1) this.st[k] = s[k]; }); if (s) { if (typeof s.musicOn === 'boolean') this.st.musicOn = s.musicOn; if (typeof s.mute === 'boolean') this.st.mute = s.mute; } } catch (e) { /* private mode: defaults */ }
  },
  save() { try { localStorage.setItem(this.KEY, JSON.stringify(this.st)); } catch (e) { /* ignore */ } },
  set(k, v) {
    if (['master', 'music', 'sfx'].includes(k)) this.st[k] = Math.min(1, Math.max(0, Number(v) || 0)); else this.st[k] = !!v;
    this.save(); this.apply(); if (k === 'musicOn' || k === 'mute') this.syncMusic(); this.refreshButton();
  },
  apply() {
    if (!this.buses) return; const t = this.ctx.currentTime, m = this.st.mute ? 0 : this.st.master;
    const to = (g, v, k) => { g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.setTargetAtTime(v, t, k); };       // one clean ramp, no stacked events while a slider is dragged
    to(this.buses.master.gain, m, 0.03); to(this.buses.sfx.gain, this.st.sfx, 0.03); to(this.buses.music.gain, this.st.music * 0.7, 0.08);
  },

  /* ---------- start (first user gesture) ---------- */
  unlock() {
    if (this.failed) return;
    try {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext; if (!AC) { this.failed = true; return; }
        this.ctx = new AC();
        const c = this.ctx, master = c.createGain(), sfx = c.createGain(), music = c.createGain(), comp = c.createDynamicsCompressor();
        comp.threshold.value = -14; comp.ratio.value = 6; comp.attack.value = 0.003; comp.release.value = 0.2;     // overlapping sounds can never clip
        sfx.connect(master); music.connect(master); master.connect(comp); comp.connect(c.destination); this.buses = { master, sfx, music };
        master.gain.value = this.st.mute ? 0 : this.st.master; sfx.gain.value = this.st.sfx; music.gain.value = this.st.music * 0.7;
      }
      if (this.ctx.state === 'suspended') this.ctx.resume();
      this.unlocked = true;
      if (!this.loading) this.loading = this.preload().then(() => this.syncMusic());
    } catch (e) { this.failed = true; }
  },
  // Loads every file once (about 165 KB in total). A failure (for example a page opened from file://) simply leaves the game silent.
  preload() {
    const get = url => fetch(url).then(r => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); });
    return Promise.all(Object.entries(this.FILES).map(([k, f]) => get(this.DIR + f).then(ab => new Promise((ok, no) => { const p = this.ctx.decodeAudioData(ab, ok, no); if (p && p.then) p.then(ok, no); }))
      .then(buf => { this.bufs[k] = buf; }).catch(() => { this.stats.dropped.load = (this.stats.dropped.load || 0) + 1; })));
  },
  ready() { return !!(this.ctx && this.ctx.state === 'running' && this.buses); },

  /* ---------- playing ---------- */
  // opts: gain (0–1, on top of the sound's own level), rate (pitch / speed), delay (s), force (skip the per-sound gap: used by the layers of one event)
  play(name, o = {}) {
    try {
      const buf = this.bufs[name]; if (!this.ready() || !buf || this.st.mute || this.st.master <= 0 || this.st.sfx <= 0) return this.drop(name, 'off');
      const now = performance.now(), gap = this.GAP[name] || 0; if (!o.force && now - (this.last[name] || -1e9) < gap) return this.drop(name, 'gap');
      if (this.voices >= this.MAX_VOICES) return this.drop(name, 'voices');
      this.last[name] = now; this.voices++; this.stats.sources++; this.stats.played[name] = (this.stats.played[name] || 0) + 1;
      const c = this.ctx, src = c.createBufferSource(), g = c.createGain();
      src.buffer = buf; src.playbackRate.value = o.rate || 1; g.gain.value = (this.LEVEL[name] || 0.6) * (o.gain == null ? 1 : o.gain);
      src.connect(g); g.connect(this.buses.sfx); src.onended = () => { this.voices = Math.max(0, this.voices - 1); try { g.disconnect(); } catch (e) { /* gone */ } };
      src.start(c.currentTime + (o.delay || 0)); return true;
    } catch (e) { return false; }
  },
  drop(name, why) { const k = name + ':' + why; this.stats.dropped[k] = (this.stats.dropped[k] || 0) + 1; return false; },
  click() { return this.play('click'); },
  slider() { return this.play('slider'); },
  radar() { return this.play('radar'); },
  alert() { return this.play('alert'); },
  report() { return this.play('report'); },
  // 200 missiles are NOT 200 sounds: 1 layer up to 5 missiles, 2 layers up to 40, otherwise 3 layers (each lower and later), louder with log(count)
  layers(name, n) {
    const L = n <= 5 ? 1 : n <= 40 ? 2 : 3, g = 0.6 + 0.4 * Math.min(1, Math.log10(Math.max(1, n)) / 2.5);
    if (!this.ready() || this.st.mute) return this.drop(name, 'off');
    const now = performance.now(); if (now - (this.last[name + '#'] || -1e9) < this.GAP[name]) return this.drop(name, 'gap'); this.last[name + '#'] = now;
    [[1, 0, 1], [0.88, 0.12, 0.6], [0.78, 0.26, 0.45]].slice(0, L).forEach(([rate, delay, lv]) => this.play(name, { rate, delay, gain: g * lv, force: true }));
    return true;
  },
  launch(n) { return this.layers('launch', n); },
  // Impacts of the same moment (several waves landing in one time step) are merged into ONE blast
  impact(hits) {
    this._ih = (this._ih || 0) + (hits || 1);
    if (!this._it) this._it = setTimeout(() => { const n = this._ih; this._ih = 0; this._it = null; this.layers('impact', n); }, 80);
  },
  // What the military engine tells us: launch, radar detection, an operation about to land, an impact
  onMilitary(ev) {
    if (!this.unlocked) return;
    if (ev.type === 'launch') this.launch(ev.qty);
    else if (ev.type === 'radar') setTimeout(() => this.radar(), 900);
    else if (ev.type === 'alert') this.alert();
    else if (ev.type === 'impact') this.impact(ev.hits);
  },

  /* ---------- music: one quiet dark loop, cross-faded so there is never a gap ---------- */
  syncMusic() { if (this.st.musicOn && !this.st.mute && this.ready() && this.bufs.music && !document.hidden) this.startMusic(); else this.stopMusic(); },
  startMusic() {
    const M = this.mus; if (M.on) return; M.on = true;
    const c = this.ctx, buf = this.bufs.music, fade = this.MUSIC_FADE, step = Math.max(1, buf.duration - fade);
    const one = when => {
      const src = c.createBufferSource(), g = c.createGain(); src.buffer = buf; src.connect(g); g.connect(this.buses.music);
      g.gain.setValueAtTime(0, when); g.gain.linearRampToValueAtTime(1, when + fade); g.gain.setValueAtTime(1, when + buf.duration - fade); g.gain.linearRampToValueAtTime(0, when + buf.duration);
      src.start(when); src.stop(when + buf.duration + 0.1); M.nodes.push({ src, g }); src.onended = () => { M.nodes = M.nodes.filter(n => n.src !== src); try { g.disconnect(); } catch (e) { /* gone */ } };
    };
    let next = c.currentTime + 0.05; one(next);
    const tick = () => { if (!M.on) return; next += step; one(next); M.timer = setTimeout(tick, Math.max(500, (next + step - c.currentTime - 1) * 1000)); };
    M.timer = setTimeout(tick, Math.max(500, (next + step - c.currentTime - 1) * 1000));
  },
  stopMusic() {
    const M = this.mus; if (!M.on) return; M.on = false; clearTimeout(M.timer); M.timer = null;
    const c = this.ctx; M.nodes.forEach(n => { try { n.g.gain.cancelScheduledValues(c.currentTime); n.g.gain.setTargetAtTime(0, c.currentTime, 0.25); n.src.stop(c.currentTime + 1.2); } catch (e) { /* already stopped */ } });
  },

  /* ---------- UI: gestures, buttons, sliders, settings sheet ---------- */
  CLICKABLE: 'button, .btn, .chip, .time-btn, .mil-card, .mk-card, .stk-item, .wr-opt, .card, summary, [role=button], a[href], th.sortable',
  init() {
    this.load();
    if (typeof Military !== 'undefined') Military.onEvent = ev => this.onMilitary(ev);
    const first = () => this.unlock();
    ['pointerdown', 'touchend', 'keydown', 'click'].forEach(e => document.addEventListener(e, first, { capture: true, passive: true }));
    document.addEventListener('click', e => {
      const t = e.target && e.target.closest && e.target.closest(this.CLICKABLE); if (!t || t.disabled || t.getAttribute('aria-disabled') === 'true' || t.dataset.noclick != null) return;
      if (this.unlocked) this.click();
    }, true);
    // Sliders: one very soft tick only when the value crosses one of 20 notches (every 5 % of the range) AND at least 110 ms after the last tick.
    // A fast drag from start to end therefore gives a handful of ticks at most, never one per pixel.
    document.addEventListener('input', e => {
      const t = e.target; if (!t || t.type !== 'range' || !this.unlocked) return;
      const mn = Number(t.min || 0), mx = Number(t.max || 100), frac = mx > mn ? (Number(t.value) - mn) / (mx - mn) : 0, notch = Math.floor(frac * this.SLIDER_NOTCHES + 1e-9);
      if (t._notch === undefined) { t._notch = notch; return; }          // first touch: remember where we are
      if (notch !== t._notch) { t._notch = notch; this.slider(); }
    }, true);
    document.addEventListener('visibilitychange', () => {
      if (!this.ctx) return;
      if (document.hidden) { this.stopMusic(); this.ctx.suspend(); } else { this.ctx.resume().then(() => this.syncMusic()); }
    });
    const b = $('btn-sound'); if (b) b.onclick = () => this.openSettings();
    this.refreshButton();
  },
  refreshButton() { const b = $('btn-sound'); if (b) b.textContent = this.st.mute ? '🔇' : '🔊'; },
  openSettings() {
    const m = $('modal-audio'), pct = v => Math.round(v * 100);
    const row = (k, label) => `<div class="snd-row"><span>${label}</span><input type="range" min="0" max="100" step="5" value="${pct(this.st[k])}" data-snd="${k}" aria-label="${label}"><b>${pct(this.st[k])}٪</b></div>`;
    const warn = this.failed || (this.unlocked && this.loading && !Object.keys(this.bufs).length) ? '<p class="muted snd-note">فایل‌های صدا بارگذاری نشد؛ برای شنیدن صدا بازی را از طریق لینک وب (نه فایل محلی) باز کن.</p>' : '';
    $('audio-box').innerHTML = `<h2>🔊 تنظیمات صدا</h2>${row('master', 'صدای کلی')}${row('music', 'موسیقی')}${row('sfx', 'افکت‌ها')}
      <label class="snd-chk"><input type="checkbox" data-snd="musicOn" ${this.st.musicOn ? 'checked' : ''}> موسیقی پس‌زمینه</label>
      <label class="snd-chk"><input type="checkbox" data-snd="mute" ${this.st.mute ? 'checked' : ''}> بی‌صدا (خاموش کردن کامل)</label>${warn}
      <button class="btn primary wide" id="audio-close">بستن</button>`;
    m.classList.remove('hidden'); this.unlock();
    $('audio-box').querySelectorAll('input[data-snd]').forEach(inp => inp.oninput = inp.onchange = () => {
      const k = inp.dataset.snd; if (inp.type === 'checkbox') this.set(k, inp.checked); else { this.set(k, Number(inp.value) / 100); inp.parentNode.querySelector('b').textContent = inp.value + '٪'; }
    });
    $('audio-close').onclick = () => m.classList.add('hidden');
    m.onclick = e => { if (e.target === m) m.classList.add('hidden'); };
  }
};
if (typeof document !== 'undefined') Sound.init();
