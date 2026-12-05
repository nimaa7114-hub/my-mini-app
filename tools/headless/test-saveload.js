const { createCtx, vm } = require('./load.js');
const fs=require('fs');
// ---- A: v0.12.0 save into v0.14 ----
{ const ctx = createCtx(); const run = s => vm.runInContext(s, ctx); ctx.__old = fs.readFileSync('/tmp/old12_save.json','utf8'); run("localStorage.setItem(STORAGE_KEY, __old)");
  const pre = JSON.parse(ctx.__old); const sil0 = pre.eco.mil ? 0 : 0;
  console.log('A load v0.12 ->', run("Store.load()"), 'ver in save', pre.ver);
  console.log(' strat defaults', run("JSON.stringify({v:gameState.strat&&gameState.strat.v,tension:gameState.strat.tension,straits:Object.values(gameState.strat.straits).every(s=>s.status==='open')})"));
  console.log(' kp/va migrated', run("['kp','va'].map(i=>{const n=Military.nodeOf(gameState,i);return i+' enabled='+n.eco.enabled+' gdp='+n.c.gdp+' t='+(n.t&&n.t.toFixed(3))}).join(' ')"));
  console.log(' silo capacity (slots/silo) & stock kept', run("(()=>{const e=gameState.eco;return 'slots='+MIL.silo.slots+' cap='+Military.capacity(e)+' used='+Military.slotsUsed(e)+' free='+Military.freeSlots(e)})()"));
  console.log(' advance 3y', run("(()=>{for(let i=0;i<3;i++){gameState.over=false;UI.advance(12)}Store.save();const s=localStorage.getItem(STORAGE_KEY);return 'NaN/undefined in save: '+/NaN|undefined/.test(s)+' ver '+JSON.parse(s).ver+' size '+(s.length/1024|0)+'KB'})()"));
}
// ---- B: full new-state roundtrip ----
{ const ctx = createCtx(); const run = s => vm.runInContext(s, ctx); run("UI.startGame('ir')"); run("UI.advance(2)");
  run("Straits.setStatus('ir','hormuz','unsafe'); Straits.setExempt('ir','hormuz',['cn','ru','qa','iq'])");
  run("for(let i=0;i<3;i++){gameState.over=false;UI.advance(2)}");
  run("(()=>{for(let i=0;i<4;i++)Dip.shift('ir','iq',40,'aid');Dip.fresh();const h=hash01;hash01=(k)=>/:draw:/.test(k)?0.0001:h(k);try{WarPlus.persuade('ir','iq','il',{money:1,missiles:{short:10}})}finally{hash01=h}})()");
  run("Dip.declareWar('in','pk',{reason:'t'});for(let i=0;i<7;i++){gameState.over=false;UI.advance(2)}");
  run("Dip.act('in','pk','peace',{rep:'pay',amount:0.05})");
  run("WarPlus.askHelp('iq','ru',{})");
  const sig = () => run("JSON.stringify({strat:gameState.strat,straitsKeys:Object.keys(gameState.strat.straits).length,ir:{stock:gameState.eco.mil.stock,t:+gameState.treasury.toFixed(4)},iq:Military.nodeOf(gameState,'iq').eco.mil.stock,rel:['ir|iq','in|pk','ir|us'].map(k=>k+':'+Dip.rel(...k.split('|'))),wars:Dip.activeWars().length,oil:gameState.market.commodity.idx.oil,dipfx:Military.nodeOf(gameState,'kw').eco.dipFx&&Military.nodeOf(gameState,'kw').eco.dipFx.infl})");
  const a = sig(); run("Store.save()"); console.log('B load', run("Store.load()")); const b = sig();
  console.log(' roundtrip identical:', a === b, ' | strat tx', run("Strat.S().tx.length"), 'prestige', run("JSON.stringify(Strat.S().prestige)"), 'status', run("Strat.S().straits.hormuz.status+' exempt='+Strat.S().straits.hormuz.exempt.join(',')"));
  if (a !== b) { const A = JSON.parse(a), B = JSON.parse(b); Object.keys(A).forEach(k => { if (JSON.stringify(A[k]) !== JSON.stringify(B[k])) console.log('  DIFF', k, JSON.stringify(A[k]).slice(0, 200), '|', JSON.stringify(B[k]).slice(0, 200)); }); }
  console.log(' continue after load', run("(()=>{for(let i=0;i<3;i++){gameState.over=false;UI.advance(2)}return 'ok pct='+Strat.S().straits.hormuz.pct})()"));
}
