const {test}=require("node:test");
const assert=require("node:assert/strict");
const {readFileSync}=require("node:fs");
const {join}=require("node:path");
const read=name=>readFileSync(join(__dirname,"..",name),"utf8");
const html=read("dist/index.html");
const table=JSON.parse(/id="scoring-data">([^<]+)<\/script>/.exec(html)[1]);
const {P,M,O}=Function(["engine","scoring","match","match-play","odds"]
  .map(n=>read("src/"+n+".js")).join("\n")+";return {P:MatchPlay,M:Match,O:MatchOdds}")();

function find(seed,type) {
  const {state}=P.createMatch({seed,scoringTable:table});
  while (state.phase!=="ended") {
    const view=M.viewForSeat(state,P.nextResponderSeat(state));
    if (view.seat===0 && O.actions(view).some(a=>a.type===type)) return view;
    assert.ok(M.applyAction(state,P.chooseAction(view)).ok);
  }
  throw Error("无相应窗口 "+type);
}

test("小牌池穷举、已知牌扣除与实际抽样一致，待核分不当零分",()=>{
  const view=find(0,"discard");
  const pool=[0,0,1,2];
  const points=[12,0,18];
  const result=O.nextDraw([{tile:0,copies:2,score:12},{tile:2,copies:1,score:18}],pool.length);
  assert.equal(result.chance,pool.filter(t=>points[t]).length/pool.length);
  assert.equal(result.points,pool.reduce((a,t)=>a+points[t],0)/pool.length);
  assert.equal(O.nextDraw([],0),null);
  assert.equal(O.nextDraw([{copies:1,score:null,scorePending:true}],4).points,null);
  // Synthetic four-position urn. Only sample the wall, never play the synthetic position.
  const all=Array.from({length:136},(_,i)=>Math.floor(i/4));
  for (const kind of pool) all.splice(all.indexOf(kind),1);
  view.flips={upper:all.pop(),lower:all.pop()};
  view.hand=all.splice(0,14).map(tile=>({tile}));
  view.handCounts=[14,0,0,0];
  view.discards=[all.map(tile=>({tile})),[],[],[]];
  view.liveWallCount=4;
  view.deadWallCount=0;
  view.legalActions=[{type:"discard",tile:0}];
  const rng=P.createRng(6);
  let hits=0,score=0;
  for (let i=0;i<3000;i++) {
    const wall=O.sample(view,table,rng).liveWall;
    const gain=points[wall[0].tile];
    hits+=Number(gain>0);
    score+=gain;
  }
  assert.ok(Math.abs(hits/3000-result.chance)<.03);
  assert.ok(Math.abs(score/3000-result.points)<.4);
});

test("吃碰明杠及过牌复现当前响应，暗杠、补杠及舍牌可独立推演到结算",()=>{
  for (const [seed,type] of [[0,"chi"],[4,"pong"],[40,"ming_kong"],[107,"an_kong"],[57,"bu_kong"],[0,"discard"]]) {
    const view=find(seed,type);
    const snapshot=JSON.stringify(view);
    const rng=P.createRng(12);
    let pos;
    for (let i=0;i<40 && !pos;i++) pos=O.sample(view,table,rng);
    assert.ok(pos,type);
    assert.ok(M.auditTiles(pos).ok);
    assert.equal(P.nextResponderSeat(pos),0);
    assert.equal(pos.phase,view.phase);
    const legal=M.legalActions(pos,0);
    const next=legal.find(a=>a.type===type);
    assert.ok(next);
    const before=JSON.stringify(pos);
    for (const choice of [next,legal.at(-1)]) {
      const result=O.finish(pos,choice);
      assert.ok(Number.isFinite(result.net) || result.net===null);
      assert.equal(typeof result.win,"boolean");
      assert.equal(JSON.stringify(pos),before);
    }
    assert.equal(JSON.stringify(view),snapshot);
  }
});

test("同种子交换两种打法只交换结果，真实牌的编号和模拟外信息不影响样本",()=>{
  const view=find(4,"pong");
  const params={view,scoringTable:table,choices:O.actions(view),count:3,seed:20};
  const stats=O.run(params,()=>{});
  assert.equal(stats.n,3);
  const second=structuredClone(view);
  second.hand.forEach(t=>t.id+=500);
  second.seed=614; second.hands=[[],[],[],[]]; second.liveWall=[1,2,3];
  const inv=O.run({...params,view:second,choices:params.choices.slice().reverse()},()=>{});
  assert.deepEqual(inv.sides,stats.sides.slice().reverse());
  assert.ok(inv.diff===-stats.diff);
  assert.equal(inv.se,stats.se);
});

test("分差按配对样本计算，放炮与被抢杠分开，单侧待核时整组剔出均分",()=>{
  const s=O.summarize([[{net:2,win:true},{net:0}],[{net:6},{net:0}],[{net:-5,deal:true},{net:null,robbed:true}]]);
  assert.equal(s.diff,4);
  assert.equal(s.se,2);
  assert.equal(s.m,2);
  assert.equal(s.n,3);
  assert.equal(s.sides[1].robbed,1);
  assert.equal(s.sides[1].deals,0);
  assert.equal(s.sides[0].deals,1);
});
