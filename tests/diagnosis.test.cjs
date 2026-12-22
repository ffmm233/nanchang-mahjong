const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const { runInNewContext } = require("node:vm");

const read = name => readFileSync(join(__dirname, "..", name), "utf8");
const html = read("dist/index.html");
const scoringTable = JSON.parse(/id="scoring-data">([^<]+)<\/script>/.exec(html)[1]);
const { Mahjong, MatchPlay, MatchReview, Academy, Diagnosis: D } = runInNewContext(
  ["engine", "scoring", "match", "match-play", "match-review", "academy", "diagnosis"]
    .map(n => read("src/" + n + ".js")).join("\n") + "\n({Mahjong,MatchPlay,MatchReview,Academy,Diagnosis})"
);
const plain = x => JSON.parse(JSON.stringify(x));
function event(seq, hand, discard, river = [], jing = 33) {
  const items = list => list.map((tile, id) => ({ tile, id }));
  return {
    type: "action", seq, seat: 0, action: { type: "discard", tile: discard },
    snapshot: {
      seat: 0, phase: "turn", dealer: 0, flips: {upper: jing, lower: 30},
      upperJing: {primary: jing, secondary: Mahjong.nextJing(jing)},
      lowerJing: {primary: 30, secondary: 27},
      hand: items(hand), handCounts: [14,13,13,13], melds: [[],[],[],[]],
      discards: [[],items(river),[],[]], liveWallCount: 39,
      legalActions: [...new Set(hand)].map(tile => ({type: "discard", tile})),
    },
  };
}
function review(events) {
  return D.review({ phase: "ended", events, dealer: 0 }, { scoringTable });
}

test("采样早于误差门槛和前三条裁剪，命中也计入分母，重练不改样本", () => {
  const hand = Academy.drills[1].hand;
  const result = review([0, 1, 3, 4, 3, 4].map((t,i) => event(i+1,hand,t)));
  assert.equal(result.decisions.length, 6);
  assert.equal(result.items.length, 3);
  const rows = result.decisions;
  assert.ok(rows.every(r => D.validRow(r) && r.mode === "multishanten"));
  assert.deepEqual(plain(D.summarize(rows).all), [2, 6]);
  const row = rows[2], old = plain(row);
  const dual = D.replay(row, scoringTable);
  for (const t of [0,1]) assert.equal(D.explain(row,dual,t).good, true);
  assert.equal(D.explain(row,dual,3).course, "overlap");
  assert.match(D.explain(row,dual,3).steps.join(""), /3万.*6万/);
  assert.deepEqual(plain(row), old);
});

test("一向听、可杠但选择出牌和退向", () => {
  const hand = [0,1,2,3,4,5,8,10,11,13,14,24,24,27];
  const e = event(1, hand, 8);
  e.snapshot.legalActions.push({type:"an_kong", tile:1});
  const result = review([e,event(2,hand,24),event(3,Academy.drills[0].hand,0)]);
  assert.deepEqual(Array.from(result.decisions, r => r.mode), ["ishanten", "ishanten", "multishanten"]);
  assert.equal(result.decisions[0].hit, true);
  const r = result.decisions[2];
  const ex = D.explain(r,D.replay(r),r.actual);
  assert.ok(ex.chosen.total > ex.keep.total && !ex.good);
  assert.match(ex.steps.join(""), /距离/);
});

test("场况改判以公开余张为准，重练复原两种视角", () => {
  const hand = [0,1,2,3,4,5,6,7,8,10,11,11,12,14];
  const {decisions} = review([event(1,hand,10,[13,13,13]),event(2,hand,11,[13,13,13])]);
  const r = decisions[0];
  const dual = D.replay(r,scoringTable);
  assert.equal(dual.theory.bestDiscards[0].discard,10);
  assert.equal(dual.table.bestDiscards[0].discard,11);
  assert.equal(D.explain(r,dual,10).course,"wall");
  assert.deepEqual(plain(D.summarize(decisions).river),[1,2]);
  assert.deepEqual(plain(D.summarize(decisions).tenpai),[1,2]);
});

test("可胡、只有一个合法牌种及别家行为不采样，偏高分路线不计命中率", () => {
  const hand = [0,0,0,3,3,3,6,6,6,10,10,11,24,24];
  const hu = event(1, hand, 11);
  hu.snapshot.legalActions.push({type:"hu",method:"draw",tile:11,patterns:[]});
  const forced = event(2,hand,11);
  forced.snapshot.legalActions = [{type:"discard",tile:11}];
  const other = {...event(3, hand,11),seat:1};
  const {decisions} = review([hu, forced, other, event(4,hand,11)]);
  assert.equal(decisions.length,1);
  assert.ok(decisions[0].highScore);
  assert.deepEqual(plain(D.summarize(decisions).all),[0,0]);
  assert.equal(D.review({phase:"turn"}).ok,false);
});

test("汇总以把去重，样本门槛、重叠标签、坏存档、百把滚动与弱项推荐", () => {
  const rows = Array.from({length:5},(_,i)=>({hit:i===0,tags:["jing", "split"]}));
  const counts = D.summarize(rows);
  const item = {key:"x",counts};
  const history = D.merge([item, null, {}, {key:"z",counts:{all:[2,1]}}],item);
  assert.equal(history.length,1);
  assert.deepEqual(plain(D.report(history).total.all), [1,5]);
  assert.equal(D.report(history).priority[0].id,"split");
  assert.equal(D.report([{counts:D.summarize(rows.slice(1))}]).priority.length,0);
  const many = D.merge(Array.from({length:103},(_,i)=>({key:String(i),counts})));
  assert.equal(many.length,100);
  assert.equal(many[0].key,"3");
  assert.equal(D.validRow(null),false);
  assert.equal(D.validRow({mode:"toString"}),false);
  for (const s of D.skills) assert.ok(Academy.lessons.some(l=>l.id===s.course));
});

test("真实牌局公开快照可还原副露和合法牌，改动暗手和牌墙不影响诊断，跨局存档可往返", () => {
  let sawMeld = false;
  for (const seed of [1,3,4]) {
    const series = MatchPlay.createSeries({seed,scoringTable});
    const state = series.currentHand.state;
    assert.ok(MatchPlay.runAutoMatch(state).ok);
    const result = D.review(state,{seed,scoringTable});
    const hidden = {...state,hands:[state.hands[0],[],[],[]],liveWall:[],deadWall:[]};
    assert.deepEqual(plain(result.decisions),plain(D.review(hidden,{seed,scoringTable}).decisions));
    assert.ok(MatchPlay.finishSeriesHand(series,scoringTable,{review:result}).ok);
    const restored = MatchPlay.deserializeSeries(MatchPlay.serializeSeries(series),scoringTable);
    const rows = restored.history[0].review.decisions;
    assert.deepEqual(plain(rows),plain(result.decisions));
    for (const r of rows) {
      if (r.melds[0].length) sawMeld=true;
      assert.ok(D.validRow(r));
      const dual = D.replay(r,scoringTable);
      assert.equal(D.explain(r,dual,r.actual).good,r.hit);
      assert.ok(!("seed" in r || "liveWall" in r || "hands" in r));
      for (const tile of r.legal) {
        const ex = D.explain(r,dual,tile);
        assert.doesNotMatch(ex.steps.join(""),/undefined|NaN/);
      }
    }
  }
  assert.ok(sawMeld);
});

test("离线单文件内联诊断与重练入口", () => {
  for (const name of ["diagnosis","diagnosis-ui","match-review"]) assert.ok(html.includes(read("src/"+name+".js")));
  assert.match(html,/id="diagnosis-dialog"/);
  assert.match(html,/重新挑战本回合/);
});
