const {test}=require("node:test");
const assert=require("node:assert/strict");
const {readFileSync}=require("node:fs");
const {join}=require("node:path");
const {runInNewContext}=require("node:vm");
const read=name=>readFileSync(join(__dirname,"..",name),"utf8");
const html=read("dist/index.html");
const block=id=>html.split('id="'+id+'">')[1].split("</script>")[0];
const scoring=JSON.parse(block("scoring-data")),model=JSON.parse(block("defense-model"));
const {OnlineTraining:O,Defense,Diagnosis,MatchTraining:T,Progress:P,TrainingBackup:B}=runInNewContext([
  block("simulation-source"),block("review-source"),read("src/match-training.js"),read("src/progress.js"),
  read("src/training-backup.js"),"({OnlineTraining,Defense,Diagnosis,MatchTraining,Progress,TrainingBackup})"
].join("\n"));
function fixture(seat=2) {
  const hand=[0,1,2,3,4,5,8,10,11,13,14,24,24,27];
  const rivers=[[],[],[],[]];
  rivers[(seat+1)%4].push(28);
  const position={phase:"turn",turnSource:"draw",rivers,melds:[[],[],[],[]],left:39,
    upper:{primary:33,secondary:31},lower:{primary:30,secondary:27}};
  const event={seat,hand,position,by:"真人",type:"discard",tile:24,
    options:[...new Set(hand)].map(tile=>({tile,type:"discard"}))};
  const net=[0,0,0,0],winner=(seat+1)%4;
  net[seat]=-5;net[winner]=5;
  return {seat,id:"a".repeat(48),index:3,dealer:(seat+3)%4,events:[event],net,
    win:{method:"discard",winner,source:seat,winningTile:24}};
}
const analyze=a=>O.analyze(a,scoring,model);
test("四座一致，接炮来源、牌河和庄家按本人旋转，支持重练与备份",()=>{
  for (let seat=0;seat<4;seat++) {
    const a=fixture(seat);
    const {record,grades}=analyze(a);
    const [row]=record.review.decisions;
    assert.equal(row.dealer,3);
    assert.equal(row.rivers[1][0],28);
    assert.equal(row.drawn,27);
    assert.equal(row.source,"online");
    assert.equal(row.hit,false);
    assert.equal(grades.length,1);
    assert.match(grades[0].detail,/原打/);
    assert.equal(record.handTotals[0],-5);
    const item=Defense.caseFor(record);
    assert.equal(item.winner,1);
    assert.equal(item.verified,null);
    const {cards}=T.collect([],[record,record]);
    assert.equal(cards.length,1);
    assert.equal(T.restore(cards).length,1);
    assert.equal(T.collect(cards,[record]).added,0);
    const days={};
    assert.equal(P.match(days,10,record),true);
    assert.equal(P.match(days,11,record),false);
    assert.equal(days[10].deals,1);
    assert.equal(days[10].net,-5);
    assert.equal(days[10].rated,1);
    assert.equal(B.validate({format:B.format,cards,defense:[item],days,drills:[]},11).defense.length,1);
  }
});
test("托管放炮不能错用较早的同张舍牌，全托管和旧回放不补算成绩",()=>{
  const a=fixture();
  a.events.push({...a.events[0],by:"托管",position:undefined});
  const {record}=analyze(a);
  assert.equal(record.review.decisions.length,1);
  assert.equal(Defense.caseFor(record),null);
  const days={};
  P.match(days,10,record);
  assert.equal(days[10].games,0);
  assert.equal(days[10].net,0);
  assert.equal(days[10].rated,1);
  B.validate({format:B.format,cards:[],defense:[],days,drills:[]},11);
  delete a.events[0].position;
  assert.match(analyze(a).reason,/旧回放/);
  a.events[0].by="托管";
  assert.equal(analyze(a).record,undefined);
});
test("可分析过牌与吃碰杠选项，不误纳入舍牌命中率",()=>{
  for(const type of ["chi","pong","ming_kong"]) {
    const a=fixture();
    a.win=null;
    const e=a.events[0];
    e.hand=[0,1,2,3,4,5,8,10,11,13,14,24,24];
    if (type==="ming_kong") e.hand[0]=24;
    const tile=type==="chi"?12:24;
    Object.assign(e,{type:"pass",tile:undefined,options:[{type,tile,useTiles:type==="chi"?[10,11]:undefined},{type:"pass"}]});
    Object.assign(e.position,{phase:"discard_response",pending:{from:1,tile},turnSource:null});
    const {record,responses}=analyze(a);
    assert.equal(record.review.decisions.length,0);
    assert.equal(responses.length,1);
    assert.ok(responses[0].reference);
    if (type==="ming_kong") assert.equal(responses[0].kong,true);
    else assert.equal(responses[0].sim.options[0].action.type,type);
  }
});
test("他家暗杠保持未知，只有本人牌面进入训练",()=>{
  const a=fixture();
  a.events[0].position.melds[3].push({kind:"an_kong",tiles:[]});
  a.events.unshift({seat:3,by:"真人",type:"an_kong"});
  const {record}=analyze(a);
  const row=record.review.decisions[0];
  assert.equal(row.seq,2);
  assert.equal(row.melds[1][0].tiles.length,0);
  assert.equal(T.collect([],[record]).added,1);
  assert.ok(Diagnosis.validRow(row));
});
