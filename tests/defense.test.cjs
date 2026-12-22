const {test}=require("node:test");
const assert=require("node:assert/strict");
const {readFileSync}=require("node:fs");
const {join}=require("node:path");
const read=name=>readFileSync(join(__dirname,"..",name),"utf8");
const html=read("dist/index.html");
const table=JSON.parse(/id="scoring-data">([^<]+)<\/script>/.exec(html)[1]);
const model=JSON.parse(read("src/defense-model.json"));
const {P,M,D,F,A}=Function(["engine","scoring","match","match-play","match-review","academy","diagnosis","match-training","defense-features","defense"]
  .map(n=>read("src/"+n+".js")).join("\n")+";return {P:MatchPlay,M:Match,D:Defense,F:DefenseFeatures,A:Diagnosis}")();

test("防守查表只看本家可见信息，替换对手暗手、余牌、种子与终局标签不影响推断",()=>{
  const {state}=P.createMatch({seed:1});
  const view=M.viewForSeat(state,0);
  const r=D.position(view);
  const result=D.assess(r,model);
  const other={...state,hands:[state.hands[0],[],[],[]],liveWall:state.liveWall.slice().reverse(),deadWall:[],seed:100};
  const hidden=D.position(M.viewForSeat(other,0));
  assert.deepEqual(D.assess({...hidden,winner:1,actual:3,verified:{1:[1]}},model),result);
  assert.deepEqual(result.opponents.map(o=>o.seat),[1,2,3]);
  assert.deepEqual(result.options.map(o=>o.tile).sort(),r.legal.slice().sort());
  const plan=D.compare(r,result);
  assert.ok(plan.low.rate<=plan.attack.rate);
  assert.ok(plan.options.every(o=>o.n>=900 && o.rate>=0 && o.rate<=1));
  assert.ok(plan.opponents.every(o=>o.n>=420 && o.rate>=0 && o.rate<=1));
  assert.doesNotMatch(JSON.stringify(r),/liveWall|deadWall|hands|seed|pending|endResult/);
});

test("同筋、四张壁、熟张与精牌解释保留反例，字牌考虑风牌顺子",()=>{
  const r={seat:0,jing:5,lower:13,left:24,hand:[3,5,27,31],legal:[3,5,27,31],
    melds:[[],[],[],[]],rivers:[[],[0,3],[2,2],[2,2]]};
  const scan=D.assess(r,model);
  const notes=t=>D.evidence(r,scan,scan.options.find(o=>o.tile===t)).join("");
  assert.match(notes(3),/同筋的1万/);
  assert.match(notes(3),/四张/);
  assert.match(notes(3),/5万6万/);
  assert.match(notes(3),/弃胡/);
  assert.match(notes(27),/风牌/);
  assert.match(notes(31),/中、发、白/);
  assert.match(notes(5),/精牌/);
  assert.equal(scan.known[2],4);
  assert.match(D.tradeoff({tile:3,shanten:2,rate:.11},{tile:4,shanten:3,rate:.04},"降向听"),/不能直接相减/);
});

test("真实接炮以最后一打为准，结算核对移除赢家胡牌，不改终局和牌效，不误收抢杠",()=>{
  const s=P.createSeries({seed:3,dealer:0,scoringTable:table});
  const state=s.currentHand.state;
  assert.ok(P.runAutoMatch(state).ok);
  const review=A.review(state,{scoringTable:table});
  const {record}=P.finishSeriesHand(s,table,{review});
  const before=JSON.stringify(s);
  const item=D.caseFor(record,state);
  assert.equal(item.row.seq,state.events.findLast(e=>e.action?.type==="discard").seq);
  assert.ok(item.verified[item.winner].includes(item.row.actual));
  assert.ok(item.verified[3].length>0);
  assert.equal(JSON.stringify(s),before);
  assert.equal(D.caseFor(record,{...state,phase:"turn"})?.verified ?? null,null);
  for (const method of ["draw","rob_kong"]) assert.equal(D.caseFor({...record,winSummary:{...record.winSummary,method}},state),null);
  const stored=D.merge([null,item],[{...item,verified:null}]);
  assert.equal(stored.length,1);
  assert.deepEqual(stored[0].verified,item.verified);
  assert.equal(D.merge([],Array.from({length:65},(_,i)=>({...item,index:i+1}))).length,60);
  record.review.defense=item.row;
  record.review.defenseChecks=item.verified;
  const restored=P.deserializeSeries(P.serializeSeries(s),table);
  assert.deepEqual(D.caseFor(restored.history[0]).verified,item.verified);
});

test("模型验证组按整把留出，两个指标均优于常数基线，单页内联无用户数据",()=>{
  assert.equal(model.validation,300);
  for (const m of [model.risk.validation,model.ready.validation,model.risk.played]) {
    assert.ok(m.brier<m.baseline && m.ece<.03 && m.n>5000);
    assert.ok(m.miss>0 && m.miss<m.warn);
  }
  assert.equal(F.predict([1,5],[0]).rate,.2);
  assert.deepEqual(JSON.parse(/id="defense-model">([^<]+)<\/script>/.exec(html)[1]),model);
  for(const src of ["defense-features","defense","defense-ui"])assert.ok(html.includes(read("src/"+src+".js")));
});
