// Headless loader: runs the game's logic files in one vm context with a tiny DOM stub
const vm = require('vm'), fs = require('fs'), path = require('path');
const ROOT = process.env.GAME_ROOT || require('path').resolve(__dirname, '../..');
function makeEl() {
  const el = new Proxy(function () {}, {
    get(t, k) {
      if (k === 'classList') return { add() {}, remove() {}, toggle() {}, contains() { return false; } };
      if (k === 'style') return {};
      if (k === 'dataset') return {};
      if (k === 'children' || k === 'childNodes') return [];
      if (k === 'querySelectorAll') return () => [];
      if (k === 'querySelector' || k === 'getElementById') return () => makeEl();
      if (k === Symbol.toPrimitive) return () => '';
      if (k === 'getContext') return () => makeEl();
      return makeEl();
    },
    set() { return true; }, apply() { return makeEl(); }
  });
  return el;
}
function createCtx(extraFiles) {
  const store = {};
  const sandbox = {
    console, Math, JSON, Date, Object, Array, Number, String, Boolean, Map, Set, Symbol, Error, parseInt, parseFloat, isFinite, isNaN, setTimeout, clearTimeout, setInterval, clearInterval, Intl, Promise, RegExp,
    document: { createTextNode: () => makeEl(), getElementById: () => makeEl(), querySelector: () => makeEl(), querySelectorAll: () => [], createElement: () => makeEl(), createDocumentFragment: () => makeEl(), addEventListener() {}, createDocumentFragment: () => makeEl(), body: makeEl(), documentElement: makeEl() },
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; }, _s: store },
    navigator: { userAgent: 'node' }, fetch: () => Promise.reject(new Error('no net')), requestAnimationFrame: () => 0, matchMedia: () => ({ matches: false, addEventListener() {} }),
    Audio: function () { return makeEl(); }, AudioContext: function () { return makeEl(); }, Image: function () { return makeEl(); }
  };
  sandbox.addEventListener = () => {}; sandbox.scrollTo = () => {}; sandbox.confirm = () => true; sandbox.location = { reload() {} }; sandbox.window = sandbox; sandbox.self = sandbox; sandbox.globalThis = sandbox;
  const ctx = vm.createContext(sandbox);
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  let order = [...html.matchAll(/<script src="([^"]+\.js)"><\/script>/g)].map(m => m[1]).filter(f => !/^https?:/.test(f) && f !== 'audio.js');
  if (extraFiles && extraFiles.extra) order = order.concat(extraFiles.extra);
  for (const f of order) {
    const p = path.join(ROOT, f); if (!fs.existsSync(p)) { console.error('missing', f); continue; }
    try { vm.runInContext(fs.readFileSync(p, 'utf8'), ctx, { filename: f }); } catch (e) { console.error('LOAD ERROR in', f, e.message.split('\n')[0], (e.stack || '').split('\n').slice(0, 3).join(' | ')); }
  }
  return ctx;
}
module.exports = { createCtx, vm };
