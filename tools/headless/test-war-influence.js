const { createCtx, vm } = require('./load.js');
const ctx = createCtx(); const run = s => vm.runInContext(s, ctx);
run("UI.startGame('ir')"); run("UI.advance(2)");
const P=(l,c)=>{try{const r=run(c);console.log(l,typeof r==='string'?r:JSON.stringify(r))}catch(e){console.log(l,'ERR',e.stack.split('\n').slice(0,6).join('|'))}};
P('boost', "(()=>{for(let i=0;i<4;i++)Dip.shift('ir','iq',40,'aid');Dip.fresh();return Dip.rel('ir','iq')})()");
// force the (deterministic) draw to a low value ONLY to exercise the accepted branch; the odds themselves come from the engine
P('accepted branch', `(()=>{const h=hash01; hash01=(k)=>/:draw:/.test(k)?0.0001:h(k); try{ const A=Military.nodeOf(gameState,'ir'),B=Military.nodeOf(gameState,'iq'); const a={t:A.t,s:A.eco.mil.stock.short},b={t:B.t,s:B.eco.mil.stock.short||0,war:Dip.atWar('iq','il')};
 const r=WarPlus.persuade('ir','iq','il',{money:2,missiles:{short:20}}); const A2=Military.nodeOf(gameState,'ir'),B2=Military.nodeOf(gameState,'iq');
 return {accepted:r.accepted,msg:r.msg,p:Math.round(r.od.p*100),dIranT:+(A2.t-a.t).toFixed(3),dIranShort:A2.eco.mil.stock.short-a.s,dIqT:+(B2.t-b.t).toFixed(3),dIqShort:(B2.eco.mil.stock.short||0)-b.s,warBefore:b.war,warAfter:Dip.atWar('iq','il'),techMoved:false} } finally { hash01=h } })()`);
P('news', "gameState.news.slice(0,2).map(n=>(n.title||'')+': '+(n.text||'')).join(' || ')");
// Test 8: war help request: Iraq at war with Israel now; Iraq asks friends
P('war help', `(()=>{ const ws=Dip.warsOf('iq'); const out=[]; ['ir','sy','ru','cn','tr'].forEach(h=>{const r=WarPlus.askHelp('iq',h,{}); out.push(h+':'+(r.ok?(r.choice||'pending'):r.msg))}); return {wars:ws.length,out} })()`);
P('help choices distribution over countries', `(()=>{const res={};const ws=Dip.warsOf('iq');if(!ws.length)return 'no war';const cands=Dip.ids().filter(x=>Dip.rel(x,'iq')>=30&&!Dip.atWar(x,'iq')).slice(0,40);cands.forEach(h=>{try{const w=ws[0];const p={victim:'iq',aggressor:'il',war:w.id,obligation:Dip.pactsBetween(h,'iq').some(x=>x.type==='defense'),attackerSide:true,requested:true};const D=Dip.helpDecision(h,p);res[D.choice]=(res[D.choice]||0)+1}catch(e){res.err=e.message}});return res})()`);
