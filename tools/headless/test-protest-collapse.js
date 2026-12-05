const { createCtx, vm } = require('./load.js');
const ctx = createCtx(); const run = s => vm.runInContext(s, ctx);
run("UI.startGame('us')"); run("UI.advance(2)");
const P=(l,c)=>{try{console.log(l,run(c))}catch(e){console.log(l,'ERR',e.stack.split('\n').slice(0,3).join('|'))}};
run(`window.scen=(mode,steps)=>{ const n=Military.nodeOf(gameState,'ir'); n.isPlayer=false; const g=n.eco.gov, c=n.c, e=n.eco; g.stage=6; g.stageSteps=5; g.pSteps=8; g.pressure=92; g.support=14; g.collapse=0; g.c6=0; g.hist=[]; g.spread=1; const out=[]; let fell=false;
 const gdp0=c.gdp; for(let i=0;i<steps;i++){ if(mode==='better'){ c.economicGrowth=3+i*0.1; c.inflation=Math.max(2,18-i*1.2); c.unemployment=Math.max(5,15-i*0.6); e.satisfaction=Math.min(80,30+i*3); g.welfare=Math.min(4,g.welfare+0.1); g.off=Math.min(9,g.off+1.2);} else if(mode==='worse'){ c.economicGrowth=-4-i*0.2; c.inflation=22+i*2; c.unemployment=16+i; e.satisfaction=Math.max(5,25-i*2); } else { c.economicGrowth=0; c.inflation=12; c.unemployment=11; e.satisfaction=30; }
   if(mode!=='better'){ g.pressure=92; g.support=Math.min(g.support,14); g.stage=6; } const hadCol=g.nCol||0; Gov.step(n,2); n.c.gdp=gdp0; if((g.nCol||0)>hadCol){ fell=i; break; } if(i%3===0)out.push([i,g.stage,+g.collapse.toFixed(0),+(g.trendNow||0).toFixed(2),+(g.pCol||0).toFixed(2),+g.support.toFixed(0)]); }
 return JSON.stringify({fellAtStep:fell,traj:out}); }`);
P('neutral 12 steps', "scen('neutral',40)");
P('better 12 steps', "scen('better',12)");
P('worse 12 steps', "scen('worse',40)");
