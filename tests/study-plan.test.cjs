const {test}=require("node:test");
const assert=require("node:assert/strict");
const read=n=>require("node:fs").readFileSync(require("node:path").join(__dirname,"..",n),"utf8");
const {S,B,A,D,T,R,F,M,C,G}=Function(["engine","odds","match-review","academy","coach","diagnosis","match-training","exam-bank","study-plan","routes","defense-features","defense","decision"]
  .map(n=>read("src/"+n+".js")).join("\n")+";return {S:StudyPlan,B:ExamBank,A:Academy,D:Diagnosis,T:MatchTraining,R:Routes,F:DefenseFeatures,M:Mahjong,C:SplitCoach,G:DecisionGrade}")();
const model=JSON.parse(read("src/defense-model.json"));
const table=JSON.parse(/id="scoring-data">([^<]+)<\/script>/.exec(read("dist/index.html"))[1]);

test("无提示题库全量校验，分层、不重题、无第五张、暂停和交卷隔离",()=>{
  const used=new Set(A.drills.map(q=>q.hand.slice().sort().join()));
  const completed=[];
  for(const [i,form] of B.entries()){
    const answers=form.map((_,j)=>{
      const q=S.question(i,j),key=q.hand.slice().sort().join();
      assert.ok(!used.has(key));
      used.add(key);
      assert.ok(Math.max(...M.countTiles([...q.hand,...q.river,q.jing]))<=4);
      return A.analyze(q).table.bestDiscards[0].discard;
    });
    const result=S.score(i,answers);
    assert.deepEqual(result.sections,[[2,2],[2,2],[2,2]]);
    assert.equal(result.hits,6);
    assert.deepEqual(S.restore({completed,answers:answers.slice(0,3)}).answers,answers.slice(0,3));
    assert.deepEqual(S.restore({completed,answers:[99]}).answers,[]);
    completed.push({answers,day:i});
  }
  assert.deepEqual(S.restore({completed,answers:[1]}),{completed,answers:[]});
});
test("计划不把小样本当弱项，逾期、掌握与复习方向根据恢复后的数据重算",()=>{
  const total=D.summarize([]);
  total.split=[0,4];
  const plan=cards=>S.recommend(D.report([{counts:total}]),cards,40,null);
  assert.match(plan([]).reason,/样本不足/);
  assert.equal(S.recommend(D.report([]),[],40,null,{sections:[[0,2],[2,2],[1,2]]}).skill.id,"tenpai");
  total.compound=[2,6];
  total.river=[0,5];
  const cards=[{level:2,due:5},{level:3,due:0},{level:1,due:41}];
  assert.equal(plan(cards).skill.id,"compound");
  assert.deepEqual(plan(structuredClone(cards)).overdue,[cards[0]]);
  total.compound=[6,6];
  assert.equal(plan(cards).skill.id,"river");
  assert.equal(S.recommend(D.report([]),cards,40,"jing").skill.id,"jing");
});
test("攻守训练控制变量，分支比较不修改原记录，评分不读结果",()=>{
  const [a,b,c,d]=[0,1,2,3].map(R.exercise);
  assert.deepEqual({...a,margin:b.margin},b);
  assert.deepEqual({...c,left:d.left},d);
  const copy=structuredClone(a);
  const {scan,options}=R.compare(a,model,table);
  assert.ok(options.some(([s])=>s==="拆听降险"));
  assert.match(R.advice(a,scan),/领先/);
  assert.match(R.advice(b,scan),/落后/);
  assert.match(R.advice(c,scan),/未知/);
  assert.match(R.advice(d,scan),/很少/);
  assert.match(R.advice(a,{attack:{rate:.01},low:{rate:.01}}),/不足/);
  assert.deepEqual(a,copy);
  const row={...a,actual:14};
  assert.deepEqual(G.evaluate({...row,winner:2},model,table),G.evaluate({...row,winner:0},model,table));
});
test("校准仅限入门前中段，固定牌例逐张对照引擎可胡集合",()=>{
  for(const style of ["balanced","attack","careful","mixed",undefined])assert.equal(F.calibrate(.4,style,50),.4);
  assert.equal(F.calibrate(.4,"basic",24),.4);
  assert.ok(F.calibrate(.4,"basic",25)<.4);
  for(const q of [...C.examples,R.exercise(0),...B.flatMap((form,i)=>form.map((_,j)=>S.question(i,j)))]){
    const known=M.countTiles([...q.hand,q.jing,...(q.river??q.rivers.flat()),...(q.melds?[q.lower,...q.melds.flat().flatMap(m=>m.tiles)]:[])]);
    for(const o of C.analyze(q).table.discards){
      if(o.shanten!==0)continue;
      const rest=C.after(q.hand,o.discard);
      const expected=known.flatMap((n,t)=>n<4&&M.evaluateWin([...rest,t],q.melds?.[0]??[],q.jing).canWin?[{tile:t,copies:4-n}]:[]);
      assert.deepEqual(o.advances,expected);
    }
  }
});
