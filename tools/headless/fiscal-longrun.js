// long-run fiscal simulation: node sim.js <years> [seed-country]
const { createCtx, vm } = require('./load.js');
const years = Number(process.argv[2] || 10), sel = process.argv[3] || 'ir';
const ctx = createCtx(); const run = s => vm.runInContext(s, ctx);
run(`UI.startGame('${sel}')`);
run(`window.snap = () => { const out=[]; COUNTRIES.forEach(c=>{ const n=Military.nodeOf(gameState,c.id); if(!n||!n.eco||!n.eco.enabled||!n.eco.lastBudget||!(n.c.gdp>0)) return; const lb=n.eco.lastBudget, y=12/lb.months, monthly=lb.spending/lb.months;
  out.push({id:c.id, gdp:n.c.gdp, t:n.t, cov:monthly>0?n.t/monthly:99, debt:n.eco.debt/n.c.gdp, rev:lb.revenue*y/n.c.gdp, sp:lb.spending*y/n.c.gdp, bal:lb.balance*y/n.c.gdp, g:n.c.economicGrowth, infl:n.c.inflation, sat:n.eco.satisfaction, h:n.eco.fis&&Fiscal.metrics(n.c,n.eco,n.t)?Fiscal.metrics(n.c,n.eco,n.t).health:null, crisis:!!(n.eco.fis&&n.eco.fis.crisis), tax:[n.eco.taxes.citizen,n.eco.taxes.corporate], gdp0: n.eco.gdp0}); }); return JSON.stringify(out); }`);
const q = a => { a = a.filter(x => x != null && isFinite(x)).sort((x, y) => x - y); const p = f => a[Math.min(a.length - 1, Math.floor(f * a.length))]; if (!a.length) return 'n/a'; return [p(0.05), p(0.25), p(0.5), p(0.75), p(0.95)].map(v => +v.toFixed(2)).join(' / '); };
const report = (label) => { const S = JSON.parse(run('snap()')); console.log(`--- ${label}  (n=${S.length}) quantiles 5/25/50/75/95`);
  console.log(' coverage(months):', q(S.map(x => x.cov))); console.log(' debt/GDP        :', q(S.map(x => x.debt))); console.log(' revenue/GDP     :', q(S.map(x => x.rev))); console.log(' spending/GDP    :', q(S.map(x => x.sp))); console.log(' balance/GDP     :', q(S.map(x => x.bal)));
  console.log(' growth%         :', q(S.map(x => x.g))); console.log(' health          :', q(S.map(x => x.h))); console.log(' GDP x start     :', q(S.map(x => x.gdp / x.gdp0)));
  console.log(' zero treasury (<0.5mo):', S.filter(x => x.cov < 0.5).length, ' crisis:', S.filter(x => x.crisis).length, ' debt>120%:', S.filter(x => x.debt > 1.2).length, ' debt>200%:', S.filter(x => x.debt > 2).length, ' deficit>3%:', S.filter(x => x.bal < -0.03).length, ' surplus>1%:', S.filter(x => x.bal > 0.01).length);
  console.log(' tax citizen/corp quantiles:', q(S.map(x => x.tax[0])), '|', q(S.map(x => x.tax[1]))); return S; };
const t0 = Date.now(); run('UI.advance(2)'); report('year 0');
for (let y = 1; y <= years; y++) { run('gameState.over=false; UI.advance(12)'); if ([1, 5, 10, 20, 30, 40, 50].includes(y)) { report('year ' + y + '  (' + ((Date.now() - t0) / 1000).toFixed(0) + 's)'); } }
require('fs').writeFileSync('/tmp/sim_last.json', run('snap()'));
