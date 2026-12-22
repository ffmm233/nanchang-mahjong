const {test} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const {join} = require("node:path");
const read = file => fs.readFileSync(join(__dirname,"..",file),"utf8");
const html = read("dist/index.html");
const scoringTable = JSON.parse(/id="scoring-data">([^<]+)<\/script>/.exec(html)[1]);
const {Academy,Diagnosis:D,MatchPlay:P,MatchTraining:T,MatchExport:E} = require("node:vm").runInNewContext(
  ["engine","scoring","match","match-play","match-review","academy","diagnosis","match-export","match-training"]
    .map(n => read("src/"+n+".js")).join("\n")+"\n({Academy,Diagnosis,MatchPlay,MatchTraining,MatchExport})"
);
const plain = v => JSON.parse(JSON.stringify(v));
function decision(hand,actual,seq) {
  const snapshot = {seat:0,phase:"turn",dealer:1,upperJing:{primary:33,secondary:31},flips:{upper:33,lower:30},
    hand:hand.map(tile=>({tile})),liveWallCount:44,melds:[[],[],[],[]],discards:[[],[],[],[]],
    legalActions:[...new Set(hand)].map(tile=>({type:"discard",tile}))};
  const events=[{seq,type:"action",seat:0,snapshot,action:{type:"discard",tile:actual}}];
  return D.review({phase:"ended",events},{scoringTable}).decisions[0];
}
const record = (...decisions) => ({handIndex:1,review:{decisions}});
const mistake = decision(Academy.drills[1].hand,3,1);
const back = decision(Academy.drills[0].hand,0,2);

test("只收录可评分的非最优出牌，并列和高分路线排除，重练不改变原局", () => {
  const tied = decision(Academy.drills[1].hand,1,3);
  const high = decision([0,0,0,3,3,3,6,6,6,10,10,11,24,24],11,4);
  assert.ok(tied.hit && high.highScore && back.regressed && back.loss===null && mistake.loss>0);
  const records = [record(mistake,back,high,tied,null,{}),null];
  const before = JSON.stringify(records);
  const {cards,added} = T.collect([],records);
  assert.equal(added,2);
  assert.equal(T.schedule(cards,10,"","compound")[0].row.seq,2);
  assert.ok(T.schedule(cards,10,"split").every(c=>c.row.tags.includes("split")));
  assert.equal(T.schedule(cards,10,"tenpai").length,0);
  cards[0]=T.grade(cards[0],true,10);
  const restored=T.restore(plain(cards));
  const again=T.collect(restored,plain(records));
  assert.equal(again.added,0);
  assert.equal(again.cards[0].level,1);
  assert.equal(JSON.stringify(records),before);
});

test("间隔复习按本地日历天；提前练习、已掌握题不加分，复习失误需重新巩固", () => {
  const day=T.today(new Date(2026,11,31,23,59));
  assert.equal(T.today(new Date(2027,0,1,0,1)),day+1);
  const first=T.collect([],[record(mistake)]).cards[0];
  const one=T.grade(first,true,day);
  assert.equal(one.due,day+1);
  assert.equal(T.grade(one,true,day),one);
  assert.equal(T.grade(one,false,day),one);
  const two=T.grade(one,true,day+1);
  assert.equal(two.due,day+4);
  const retry=T.grade(two,false,day+4);
  assert.ok(T.ready(retry,day+4));
  assert.equal(retry.level,0);
  const done=T.grade(two,true,day+4);
  assert.equal(done.hits,3);
  assert.equal(T.grade(done,false,day+10),done);
  assert.equal(T.schedule([one,two,done,first],day+1)[0],one);
});

test("补录旧回合时可恢复退向和进张损失，不写回旧存档", () => {
  const old = plain([mistake,back]);
  for (const r of old) {
    delete r.loss;
    delete r.regressed;
  }
  const {cards} = T.collect([],[record(...old)]);
  assert.equal(cards[0].row.loss,mistake.loss);
  assert.equal(cards[1].row.regressed,true);
  assert.ok(!("loss" in old[0]));
  assert.equal(T.schedule(cards,0)[0],cards[1]);
});

test("导入从牌面复算，忽略伪造的命中和统计，不重复收录本地同一回合", async () => {
  const series=P.createSeries({seed:4,scoringTable});
  const state=series.currentHand.state;
  assert.ok(P.runAutoMatch(state).ok);
  const review=D.review(state,{scoringTable});
  assert.ok(P.finishSeriesHand(series,scoringTable,{review}).ok);
  const json=plain(await E.build(series,[],scoringTable));
  const local=T.collect([],series.history);
  assert.ok(local.added>0);
  for (const m of json.当前大局.已结算[0].记录) {
    if (m.牌效) m.牌效={判定:"命中",最优舍牌:["白"]};
  }
  const parsed=await T.readReport(json,scoringTable);
  assert.deepEqual(plain(parsed.counts),plain(D.summarize(review.decisions)));
  assert.equal(parsed.checked,review.decisions.length);
  assert.equal(T.collect(local.cards,parsed.records).added,0);
  assert.equal(T.collect([],parsed.records).added,local.added);
  const h=json.当前大局.已结算[0], m=h.记录.find(m=>m.牌效);
  h.记录.push(null,m,{...m,牌河:[["白","白","白","白","白"],[],[],[]]},
    {...m,副露:[[],["暗杠"],[],[]]}, {...m,手牌:["<script>"]}, {...m,可选动作:["自摸"]});
  const partial=await T.readReport(json,scoringTable);
  assert.equal(partial.skipped,5);
  assert.equal(partial.checked,parsed.checked);
  h.记录=[];
  await assert.rejects(T.readReport(json,scoringTable),/没有可重练/);
  await assert.rejects(T.readReport({},scoringTable),/实战 JSON/);
});

test("错题库滚动限制和坏存档，公开单文件不包含私人题面包", () => {
  const records=Array.from({length:310},(_,i)=>({...record(mistake),handIndex:i+1}));
  const {cards}=T.collect([],records);
  assert.equal(cards.length,T.limit);
  assert.equal(cards[0].index,11);
  assert.equal(T.collect(cards,records).added,0);
  assert.equal(T.restore([null,{},cards[1],cards[1],{...cards[2],level:-1},{...cards[3],hits:2}]).length,1);
  for(const file of ["match-training","match-training-ui"]) assert.ok(html.includes(read("src/"+file+".js")));
  assert.doesNotMatch(html,/<script[^>]+id="training-pack"/);
});
