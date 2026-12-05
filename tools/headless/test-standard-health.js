const { createCtx, vm } = require('./load.js');
const ctx = createCtx(); const run = s => vm.runInContext(s, ctx);
run("UI.startGame('br')"); run("UI.advance(2)");
const P=(l,c)=>{try{const r=run(c);console.log(l,typeof r==='string'?r:JSON.stringify(r))}catch(e){console.log(l,'ERR',e.stack.split('\n').slice(0,5).join('|'))}};
P('levels', "(()=>{const g=gameState.eco.gov;return {h0:g.h0,w0:g.w0,health:g.health,welfare:g.welfare,names:GOV&&GOV.health&&GOV.health.length}})()");
P('cost per level', "(()=>{const n=Military.nodeOf(gameState,'br'),g=n.eco.gov;const out=[];[0,1,2,3,4,5].forEach(l=>{Gov.setLevel(n,'health',l);const b=Economy.estimate(n.c,n.eco,12);out.push(l+':'+b.expenses.health.toFixed(1))});return out.join(' ')})()");
P('standard under good vs bad conditions', `(()=>{const res={};['good','bad'].forEach(mode=>{const n=Military.nodeOf(gameState,'br');n.isPlayer=false;const g=n.eco.gov,c=n.c,e=n.eco;Gov.setLevel(n,'health',3);Gov.setLevel(n,'welfare',3);g.support=45;g.pressure=40;g.stage=2;g.hist=[];g.nh=null;g.nh0=null;g.nw=null;g.nw0=null;const traj=[];
 for(let i=0;i<8;i++){ if(mode==='good'){c.inflation=3;c.unemployment=5;g.poverty=25;e.satisfaction=60}else{c.inflation=28;c.unemployment=19;g.poverty=62;e.satisfaction=60} Gov.step(n,2); traj.push([+g.support.toFixed(1),+g.pressure.toFixed(1),g.stage,+(g.nh||0).toFixed(2),+(g.satFx||0).toFixed(2)]) }
 res[mode]=traj.filter((x,i)=>i%2===1)});return res})()`);
P('standard alone does not riot (good economy 20 steps)', `(()=>{const n=Military.nodeOf(gameState,'br');n.isPlayer=false;const g=n.eco.gov,c=n.c,e=n.eco;Gov.setLevel(n,'health',3);Gov.setLevel(n,'welfare',3);g.support=55;g.pressure=20;g.stage=0;let maxStage=0;for(let i=0;i<20;i++){c.inflation=3;c.unemployment=6;g.poverty=30;e.satisfaction=60;Gov.step(n,2);maxStage=Math.max(maxStage,g.stage)}return {maxStage,support:+g.support.toFixed(1)}})()`);
