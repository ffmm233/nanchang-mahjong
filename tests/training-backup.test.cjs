const {test}=require("node:test");
const assert=require("node:assert/strict");
const {readFileSync}=require("node:fs");
const {join}=require("node:path");
const read=n=>readFileSync(join(__dirname,"..",n),"utf8");
const table=JSON.parse(/id="scoring-data">([^<]+)<\/script>/.exec(read("dist/index.html"))[1]);
const {P,D,G,B,T,F}=Function(["engine","scoring","match","match-play","match-review","academy","diagnosis","match-training","defense","progress","training-backup"]
  .map(n=>read("src/"+n+".js")).join("\n")+";return {P:MatchPlay,D:Diagnosis,G:Progress,B:TrainingBackup,T:MatchTraining,F:Defense}")();
const empty=()=>({format:B.format,cards:[],defense:[],days:{},drills:[]});
test("备份在重复恢复时保留掌握度与放炮核对，不叠加当日成绩",()=>{
  const s=P.createSeries({seed:3,dealer:0,scoringTable:table});
  const state=s.currentHand.state;
  assert.ok(P.runAutoMatch(state).ok);
  const {record}=P.finishSeriesHand(s,table,{review:D.review(state,{scoringTable:table})});
  const data=empty();
  data.cards=T.collect([], [record]).cards;
  assert.ok(data.cards.length);
  data.defense=[F.caseFor(record,state)];
  G.match(data.days,100,record);
  const old=B.validate(structuredClone(data),100);
  data.cards[0]=T.grade(data.cards[0],true,100);
  G.attempt(data.days,100,"retry",G.ref(data.cards[0]),true);
  const newer=B.validate(structuredClone(data),100);
  const merged=B.combine(old,newer);
  assert.equal(merged.cards[0].level,1);
  assert.equal(merged.days[100].retries,1);
  assert.equal(merged.days[100].games,1);
  assert.deepEqual(merged.defense[0].verified,data.defense[0].verified);
  assert.deepEqual(B.combine(merged,old),merged);
  assert.deepEqual(B.combine(merged,newer),merged);
  assert.deepEqual(B.validate(data,130).days,{});
});
test("同日独立战绩有冲突保留本机，格式损坏、未来日期和伪造题目被拒绝",()=>{
  const a=empty(),b=empty();
  G.attempt(a.days,20,"defense",1,true);
  G.attempt(b.days,20,"defense",2,false);
  const merged=B.combine(a,b);
  assert.equal(merged.conflicts,1);
  assert.deepEqual(merged.days,a.days);
  for (const bad of [null,{}, {...a,cards:[{}]}, {...a,drills:[4]}, {...a,defense:[{}]}]) {
    assert.throws(()=>B.validate(bad,20));
  }
  assert.throws(()=>B.validate(a,19));
  a.days[20].ids=[];
  assert.throws(()=>B.validate(a,20));
});
test("中途空间不足时撤销已写入的项，不改变其他键",()=>{
  const map=new Map([["a","before"],["game","still playing"]]);
  const storage={getItem:k=>map.get(k)??null,removeItem:k=>map.delete(k),setItem(k,v){
    if (k==="c") throw Error("quota");
    map.set(k,v);
  }};
  const before=[...map];
  assert.throws(()=>B.write(storage,[["a",1],["b",2],["c",3]]),/撤销/);
  assert.deepEqual([...map],before);
});
