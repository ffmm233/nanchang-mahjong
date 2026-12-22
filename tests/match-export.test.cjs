const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const { runInNewContext } = require("node:vm");

const read = name => readFileSync(join(__dirname, "..", name), "utf8");
const html = read("dist/index.html");
const table = JSON.parse(/id="scoring-data">([^<]+)<\/script>/.exec(html)[1]);
const { MatchExport: E, MatchPlay: P, Diagnosis: D, Academy, Mahjong } = runInNewContext(
  ["engine", "scoring", "match", "match-play", "match-review", "academy", "diagnosis", "match-export"]
    .map(n => read("src/" + n + ".js")).join("\n") + "\n({MatchExport,MatchPlay,Diagnosis,Academy,Mahjong})"
);
const plain = x => JSON.parse(JSON.stringify(x));
const toNames = a => Array.from(a, t => Mahjong.labels[t.tile]);
const tiles = a => a.map(tile => ({ tile }));

test("换把和读档后，开手、全部本家决策、可分析回合及累计分与原局一致，导出不写回", async () => {
  const s = P.createSeries({ seed: 4, scoringTable: table });
  const state = s.currentHand.state;
  assert.ok(P.runAutoMatch(state).ok);
  const review = D.review(state, { scoringTable: table });
  const { record } = P.finishSeriesHand(s, table, { review });
  const stats = [{ key: "private-key", counts: D.summarize(review.decisions) }];
  const ended = await E.build(s, stats, table);
  assert.equal(ended.当前大局.进行中, null);
  record.review.trace = E.capture(state);
  assert.ok(P.startNextSeriesHand(s, { seed: 6, scoringTable: table }).ok);
  const restored = P.deserializeSeries(P.serializeSeries(s), table);
  const before = JSON.stringify(restored);
  const data = plain(await E.build(restored, stats, table));
  assert.equal(before, JSON.stringify(restored));
  const h = data.当前大局.已结算[0];
  assert.deepEqual(h, plain(ended.当前大局.已结算[0]));
  assert.deepEqual(h.起手牌, toNames(state.opening.hands[0]));
  assert.deepEqual(h.本把得分, plain(record.handTotals));
  assert.deepEqual(h.累计得分, plain(record.cumulativeTotalsAfter));
  const mine = state.events.filter(e => e.seat === 0 && e.type === "action");
  assert.deepEqual(h.记录.filter(m => m.座位 === "你").map(m => m.手牌), Array.from(mine, e => toNames(e.snapshot.hand)));
  const rows = h.记录.filter(m => m.牌效);
  assert.equal(rows.length, review.decisions.length);
  assert.ok(rows.length > 0);
  for (const m of rows) {
    const r = review.decisions.find(d => d.seq === m.序号);
    assert.equal(m.牌效.实际.打, Mahjong.labels[r.actual]);
    assert.equal(m.牌效.最优舍牌.includes(m.牌效.实际.打), r.hit);
    for (const o of [m.牌效.实际, m.牌效.参考]) {
      assert.equal(o.有效牌.reduce((sum, a) => sum + a[1], 0), o.有效余张上限);
    }
  }
  assert.equal(data.个人技术诊断.总计.样本, stats[0].counts.all[1]);
  assert.deepEqual(data.当前大局.进行中.当前手牌, toNames(restored.currentHand.state.hands[0]));
  assert.doesNotMatch(JSON.stringify(data), /private-key|seed|hands|liveWall|deadWall|snapshot|windowId|undefined|NaN/);
});

test("吃碰杠胡和过牌保留选项，隐藏对手暗手、过牌及暗杠牌名", async () => {
  const s = P.createSeries({ seed: 2, scoringTable: table });
  const state = s.currentHand.state;
  const options = [{ type: "chi", tile: 1, useTiles: [0,2] }, { type: "pong", tile: 1 },
    { type: "ming_kong", tile: 1 }, { type: "hu", method: "discard", tile: 1 }, { type: "pass" }];
  const snapshot = { seat: 0, hand: tiles([0,1,1,2]), pending: {fromSeat: 3}, legalActions: options };
  state.events = options.map((action, i) => ({ type: "action", seq: i+1, seat: 0, snapshot, action }));
  const hidden = {seat: 1, hand: tiles([27,27]), legalActions: [{type:"hu"}]};
  for (const type of ["an_kong","pass","discard"]) {
    state.events.push({ type: "action", seq: state.events.length+1, seat: 1, snapshot: hidden, action: {type,tile:27} });
  }
  const doc = plain(await E.build(s, [], table));
  const moves = doc.当前大局.进行中.记录;
  assert.deepEqual(moves.map(m => m.动作), ["吃2万（用1万、3万）","碰2万","明杠2万","接炮2万","过","暗杠","打东"]);
  assert.deepEqual(moves[4].可选动作, moves.slice(0,5).map(m => m.动作));
  assert.equal(moves[4].来牌方, "上家");
  assert.deepEqual(Object.keys(moves[5]), ["序号","座位","动作"]);
  assert.equal(doc.个人技术诊断.记录把数, 0);
  state.hands[1] = [];
  state.deadWall = state.liveWall = [];
  hidden.hand = tiles([32]);
  assert.deepEqual(plain(await E.build(s, [], table)).当前大局, doc.当前大局);
});

test("旧精选与重练按序号合并，退向不相减，缺失复盘只保留结算", async () => {
  const hand = Academy.drills[0].hand;
  const snapshot = {seat:0,phase:"turn",dealer:0,upperJing:{primary:33,secondary:31},flips:{upper:33,lower:30},
    hand:tiles(hand),liveWallCount:40,melds:[[],[],[],[]],discards:[[],[],[],[]],
    legalActions:[...new Set(hand)].map(tile => ({type:"discard",tile}))};
  const event = { type: "action", seq: 7, seat: 0, snapshot, action: { type: "discard", tile: 0 } };
  const review = D.review({phase:"ended",events:[event]}, {scoringTable:table});
  assert.equal(review.decisions.length, 1);
  review.items.push({eventSeq:7,snapshot,actualAction:event.action});
  review.items.push({eventSeq:3,snapshot:{...snapshot,legalActions:[{type:"hu",method:"draw"}]},actualAction:{type:"hu",method:"draw"}});
  const series = {history:[{handIndex:1,review},{handIndex:2,review:null,endType:"draw_game"},null]};
  const [first,second] = plain(await E.build(series,[],table)).当前大局.已结算;
  assert.equal(first.明细范围, "仅存部分复盘");
  assert.deepEqual(first.记录.map(m => m.序号), [3,7]);
  assert.equal(first.记录[1].牌效.判定, "退向");
  assert.equal(first.记录[1].牌效.进张损失, null);
  assert.equal(second.明细范围, "仅有结算");
  assert.equal(second.结果, "流局");
  delete review.decisions;
  const older = await E.build(series, [], table);
  assert.equal(older.当前大局.已结算[0].记录[1].牌效.判定, "退向");
  assert.equal(older.个人技术诊断.总计.样本, 0);
  assert.ok(!("decisions" in review));
  assert.equal(await E.build(series, [], table, () => false),null);
});

test("单独汇总最多100把，不输出存档键；离线页面包含导出和复制入口", async () => {
  const history = Array.from({length:105}, (_,i) => ({key:"hidden-"+i, counts:D.summarize([])}));
  const doc = await E.build(null, [null,...history], table);
  assert.equal(doc.当前大局, null);
  assert.equal(doc.个人技术诊断.记录把数, 100);
  assert.doesNotMatch(JSON.stringify(doc), /hidden-/);
  assert.ok(html.includes(read("src/match-export.js")));
  for (const id of ["match-export","export-copy","export-download"]) assert.ok(html.includes('id="'+id+'"'));
});
