const {test}=require("node:test");
const assert=require("node:assert/strict");
const {readFileSync}=require("node:fs");
const {join}=require("node:path");
const read=name=>readFileSync(join(__dirname,"..",name),"utf8");
const html=read("dist/index.html");
const table=JSON.parse(/id="scoring-data">([^<]+)<\/script>/.exec(html)[1]);
const {P,M}=Function(["engine","scoring","match","match-play"]
  .map(n=>read("src/"+n+".js")).join("\n")+";return {P:MatchPlay,M:Match}")();

test("混合桌分座，换把、续打保留选项，旧档或无效选项回退均衡",()=>{
  assert.deepEqual([1,2,3].map(s=>P.seatStyle("mixed",s)),["attack","balanced","careful"]);
  const s=P.createSeries({seed:15,opponents:"mixed",scoringTable:table});
  assert.ok(P.runAutoMatch(s.currentHand.state).ok);
  P.finishSeriesHand(s,table);
  P.startNextSeriesHand(s,{seed:16,scoringTable:table});
  const saved=P.serializeSeries(s);
  assert.equal(P.deserializeSeries(saved,table).opponents,"mixed");
  for (const value of [undefined,"constructor","missing",null]) {
    saved.opponents=value;
    assert.equal(P.deserializeSeries(saved,table).opponents,"balanced");
  }
});

test("各档只使用可见视图，优先胡牌，不修改可选动作，标准配置与默认一致",()=>{
  const {state}=P.createMatch({seed:40,scoringTable:table});
  let hu=0;
  while(state.phase!=="ended") {
    const view=M.viewForSeat(state,P.nextResponderSeat(state));
    const old=JSON.stringify(view);
    for (const style of Object.keys(P.styles)) {
      const action=P.chooseAction(view,style);
      assert.deepEqual(action,P.chooseAction({...view,hands:[],liveWall:[],seed:1},style));
      assert.ok(view.legalActions.some(a=>JSON.stringify(a)===JSON.stringify(action)));
      if (view.legalActions.some(a=>a.type==="hu")) {
        hu++;
        assert.equal(action.type,"hu");
      }
    }
    assert.equal(JSON.stringify(view),old);
    assert.deepEqual(P.chooseAction(view),P.chooseAction(view,"balanced"));
    assert.ok(M.applyAction(state,P.chooseAction(view)).ok);
  }
  assert.ok(hu>0);
});
