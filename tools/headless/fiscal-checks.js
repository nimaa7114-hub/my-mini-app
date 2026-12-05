const { createCtx, vm } = require('./load.js');
const ctx = createCtx(); const run = s => vm.runInContext(s, ctx);
run("UI.startGame('de')"); run("UI.advance(2)");
const P = (l, c) => { try { console.log(l, run(c)); } catch (e) { console.log(l, 'ERR', e.stack.split('\n').slice(0, 4).join(' | ')); } };
// 1. GDP up -> revenue up, GDP down -> revenue down (same policy)
P('GDP x2 / x0.5 revenue', "(()=>{const n=Military.nodeOf(gameState,'de'),c=n.c,e=n.eco;const r0=Economy.estimate(c,e,12);const g=c.gdp;c.gdp=g*2;const r1=Economy.estimate(c,e,12);c.gdp=g*0.5;const r2=Economy.estimate(c,e,12);c.gdp=g;return JSON.stringify({rev:[r0.revenue,r1.revenue,r2.revenue].map(x=>+x.toFixed(1)),revPct:[r0.revenue/g,r1.revenue/(g*2),r2.revenue/(g*.5)].map(x=>+(x*100).toFixed(1)),state:[r0.state,r1.state,r2.state].map(x=>+x.toFixed(1))})})()");
// 2. corporate tax +5pp: revenue up, growth/investment down; -5pp opposite
P('corp tax +5/-5', "(()=>{const n=Military.nodeOf(gameState,'de'),c=n.c,e=n.eco;const cur=e.taxes.corporate;const up=Economy.previewTax('corporate',cur+5,c,e),dn=Economy.previewTax('corporate',cur-5,c,e);return JSON.stringify({up:{rev:+up.revenue.toFixed(1),growth:+up.growth.toFixed(3),inv:+up.investment.toFixed(2),sat:+up.satisfaction.toFixed(2)},down:{rev:+dn.revenue.toFixed(1),growth:+dn.growth.toFixed(3),inv:+dn.investment.toFixed(2)}})})()");
// 3. state revenue is a payout of profit with efficiency; heavier payout lowers efficiency later
P('state payout effect', "(()=>{const n=Military.nodeOf(gameState,'de'),e=n.eco,f=e.fis;const eff0=f.stateEff;f.payout=0.6;for(let i=0;i<12;i++)Fiscal.step(n.c,e,n.t,2,null);const eff1=f.stateEff;f.payout=0.35;return JSON.stringify({eff0:+eff0.toFixed(3),effAfterHighPayout:+eff1.toFixed(3),stateRev:+Fiscal.view(n.c,e).state.toFixed(1)})})()");
// 4. welfare cut: saves money now, costs growth & satisfaction gradually
P('welfare cut consequences', "(()=>{const n=Military.nodeOf(gameState,'de'),e=n.eco,f=e.fis;const b0=Economy.estimate(n.c,e,12).expenses.welfare;f.welfareMul=0.8;const b1=Economy.estimate(n.c,e,12).expenses.welfare;const log=[];for(let i=0;i<6;i++){Fiscal.step(n.c,e,n.t,2,null);log.push([+f.fx.g.toFixed(3),+f.fx.s.toFixed(2)])}f.welfareMul=1;return JSON.stringify({saving:+(b0-b1).toFixed(1),fxGrowthSat_each2mo:log})})()");
// 5. coverage thresholds scale with country capacity
P('coverage thresholds', "['us','de','ke','ht','sg'].map(i=>{const n=Military.nodeOf(gameState,i);const M=Fiscal.metrics(n.c,n.eco,n.t);return M?i+' cap '+M.cap.toFixed(2)+' thr '+M.thr.map(x=>x.toFixed(1)).join('/')+' tol '+M.tol.toFixed(2):i+' none'}).join(' | ')");
// 6. big vs small country at same debt ratio: stress
P('US vs small, same debt/GDP 1.0', "['us','ht'].map(i=>{const n=Military.nodeOf(gameState,i);const eco=n.eco;const d=eco.debt;eco.debt=n.c.gdp*1.0;const M=Fiscal.metrics(n.c,eco,n.t);const r=Fiscal.rate(n.c,eco);eco.debt=d;return i+' stress '+M.stress.toFixed(2)+' rate '+(r*100).toFixed(2)+'%'}).join(' | ')");
