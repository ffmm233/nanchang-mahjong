const {test}=require("node:test");
const assert=require("node:assert/strict");
const read=n=>require("node:fs").readFileSync(require("node:path").join(__dirname,"..",n),"utf8");
const {C,G,A}=Function(["engine","match-review","academy","coach","decision","diagnosis","defense-features","defense"]
  .map(n=>read("src/"+n+".js")).join("\n")+";return {C:SplitCoach,G:DecisionGrade,A:Academy}")();
test("拆搭按实体消耗，精牌单列，实算牌河前后与后续自摸",()=>{
  for (const q of [...C.examples,...A.drills]) {
    const groups=C.groups(q.hand,q.jing);
    assert.deepEqual(groups.flat().sort(),q.hand.slice().sort());
    assert.ok(groups.every(g=>g.length===1||!g.includes(q.jing)));
  }
  for (const [i,q] of C.examples.entries()) {
    const {theory,table}=C.analyze(q);
    assert.deepEqual(theory.bestDiscards.map(o=>o.discard),i?[3]:[13]);
    assert.deepEqual(table.bestDiscards.map(o=>o.discard),i?[14,16]:[3]);
    const best=table.bestDiscards[0];
    assert.ok(C.follow(q,best,33).win);
    assert.ok(!best.advances.some(x=>q.river.includes(x.tile)));
  }
  const q=A.drills[0],o=C.analyze(q).table.bestDiscards[0];
  assert.ok(C.follow(q,o,o.advances[0].tile).bestDiscards.length);
});
test("相同决策不受终局影响，按公开证据分级",()=>{
  const base={actual:1,best:[2],risks:[{tile:1,rate:.05},{tile:2,rate:.06}],left:15,loss:8};
  const score=extra=>G.grade({...base,...extra}).priority;
  assert.equal(score({winner:0}),score({winner:2}));
  assert.equal(score({}),3);
  assert.equal(score({loss:4}),2);
  assert.equal(score({loss:0,retreat:true}),3);
  assert.equal(score({best:[1,2]}),1);
  assert.equal(score({highScore:true}),1);
  assert.equal(score({retreat:true,risks:[{tile:1,rate:.01},{tile:2,rate:.08}]}),1);
  assert.equal(score({left:0}),0);
  assert.equal(score({risks:[]}),0);
});
