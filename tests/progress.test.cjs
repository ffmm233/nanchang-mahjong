const {test}=require("node:test");
const assert=require("node:assert/strict");
const {readFileSync}=require("node:fs");
const {join}=require("node:path");
const read=n=>readFileSync(join(__dirname,"..",n),"utf8");
const html=read("dist/index.html");
const table=JSON.parse(/id="scoring-data">([^<]+)<\/script>/.exec(html)[1]);
const {M,P,D,G}=Function(["engine","scoring","match","match-play","match-review","academy","diagnosis","match-training","progress"]
  .map(n=>read("src/"+n+".js")).join("\n")+";return {M:Mahjong,P:MatchPlay,D:Diagnosis,G:Progress}")();
function finish(seed=3,dealer=0) {
  const s=P.createSeries({seed,dealer,scoringTable:table});
  const state=s.currentHand.state;
  assert.ok(P.runAutoMatch(state).ok);
  return P.finishSeriesHand(s,table,{review:D.review(state,{scoringTable:table})}).record;
}

test("实战与训练归档独立，同一把和同一道题当天重复计入被拒绝",()=>{
  const log={},r=finish();
  assert.ok(G.match(log,100,r));
  assert.ok(!G.match(log,100,r));
  assert.ok(!G.match(log,100,{handIndex:2,review:r.review}));
  assert.equal(log[100].games,1);
  assert.equal(log[100].deals,1);
  assert.equal(log[100].net,r.handTotals[0]);
  const counts=D.summarize(r.review.decisions);
  assert.equal(log[100].hits,counts.all[0]);
  assert.equal(log[100].split,counts.split[1]);
  assert.ok(G.attempt(log,100,"retry","A",true));
  assert.ok(!G.attempt(log,100,"retry","A",false));
  assert.ok(G.attempt(log,100,"variant","A",false));
  assert.equal(log[100].retries,1);
  assert.equal(log[100].retryHits,1);
  assert.equal(log[100].variantHits,0);
  assert.equal(log[100].games,1);
  assert.equal(log[100].hits,counts.all[0]);
});

test("7 天和 30 天按本地日历日取数，旧数据、异常值和未来时间不混入",()=>{
  const log={};
  for (const d of [70,71,93,94,100,101]) G.attempt(log,d,"defense","a",false);
  log[95]={hits:NaN};
  const old=JSON.stringify(log);
  const clean=G.restore(log,100);
  assert.equal(G.totals(clean,100,7).defense,2);
  assert.equal(G.totals(clean,100,30).defense,4);
  assert.equal(JSON.stringify(log),old);
  assert.equal(G.totals({},100,30).games,0);
  assert.deepEqual(Object.keys(clean),["71","93","94","100"]);
});

test("变式只换一张数牌，不改牌河副露和原档，不出现第五张或可胡手，重新计算并列最优",async()=>{
  const record=finish(4,null);
  const source=record.review.decisions.find(r=>!r.hit);
  const card={index:1,row:source};
  const before=JSON.stringify(card);
  const v=await G.generate(card,20000,table);
  assert.ok(v && v.from!==v.to);
  assert.ok(D.validPosition(v.row));
  assert.equal(M.evaluateWin(v.row.hand,v.row.melds[0],v.row.jing).canWin,false);
  assert.deepEqual(v.row.melds,source.melds);
  assert.deepEqual(v.row.rivers,source.rivers);
  assert.equal(v.row.hand.filter((t,i)=>source.hand[i]!==t).length,1);
  const all=[v.row.jing,v.row.lower,...v.row.hand,...v.row.rivers.flat(),...v.row.melds.flat().flatMap(m=>m.tiles)];
  assert.ok(M.countTiles(all).every(n=>n<=4));
  assert.deepEqual(v.best,D.replay(v.row,table).table.bestDiscards.map(o=>o.discard));
  assert.equal(await G.generate(card,20000,table,()=>false),null);
  assert.equal(G.variation(source,v.from,source.jing,table),null);
  assert.equal(JSON.stringify(card),before);
  assert.ok(html.includes(read("src/progress-ui.js")));
});
