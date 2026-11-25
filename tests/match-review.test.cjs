const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const { runInNewContext } = require("node:vm");

const root = join(__dirname, "..");
const read = name => readFileSync(join(root, name), "utf8");
const html = read("dist/index.html");
const scoringTable = JSON.parse(/id="scoring-data">([^<]+)<\/script>/.exec(html)[1]);
const { Mahjong, RoundScoring, Match, MatchPlay, MatchReview } = runInNewContext(
  ["engine", "scoring", "match", "match-play", "match-review"]
    .map(name => read(`src/${name}.js`))
    .join("\n") + "\n({ Mahjong, RoundScoring, Match, MatchPlay, MatchReview })"
);
const plain = value => JSON.parse(JSON.stringify(value));

function buildCustomWall({
  dealer = 0,
  hands,
  liveDraws = [],
  kongDraws = [],
  upperFlip,
  lowerFlip,
  dice = { first: [1, 1], second: [1, 1], flip: [1, 1] },
}) {
  const firstSum = dice.first[0] + dice.first[1];
  const secondSum = dice.second[0] + dice.second[1];
  const flipSum = dice.flip[0] + dice.flip[1];
  const secondRoller = (dealer + (firstSum - 1)) % 4;
  const startStack = (secondRoller * 17 + firstSum + secondSum) % 68;
  const startIndex = startStack * 2;

  const remaining = Array(34).fill(4);
  const take = tile => {
    assert(remaining[tile] > 0, `牌号 ${tile} 超出 4 张上限`);
    remaining[tile]--;
    return tile;
  };

  const ordered = Array(136).fill(null);
  let cursor = 0;
  const dealt = [[], [], [], []];
  for (let round = 0; round < 3; round++) {
    for (let offset = 0; offset < 4; offset++) {
      const seat = (dealer + offset) % 4;
      for (let i = 0; i < 4; i++) {
        const tile = take(hands[seat][dealt[seat].length]);
        dealt[seat].push(tile);
        ordered[cursor++] = tile;
      }
    }
  }
  for (let offset = 0; offset < 4; offset++) {
    const seat = (dealer + offset) % 4;
    const tile = take(hands[seat][dealt[seat].length]);
    dealt[seat].push(tile);
    ordered[cursor++] = tile;
  }
  const dealerLast = take(hands[dealer][dealt[dealer].length]);
  dealt[dealer].push(dealerLast);
  ordered[cursor++] = dealerLast;

  const liveStart = cursor;
  const liveEnd = 136 - 34;
  liveDraws.forEach((tile, index) => {
    ordered[liveStart + index] = take(tile);
  });
  kongDraws.forEach((tile, index) => {
    ordered[liveEnd - 1 - index] = take(tile);
  });

  const deadStart = liveEnd;
  const upperOffset = 34 - flipSum * 2;
  ordered[deadStart + upperOffset] = take(upperFlip);
  ordered[deadStart + upperOffset + 1] = take(lowerFlip);

  const filler = [];
  for (let tile = 0; tile < 34; tile++) {
    for (let count = 0; count < remaining[tile]; count++) filler.push(tile);
  }
  let fillerCursor = 0;
  for (let index = 0; index < 136; index++) {
    if (ordered[index] === null) ordered[index] = filler[fillerCursor++];
  }
  assert.equal(fillerCursor, filler.length);

  const wall = Array(136);
  for (let offset = 0; offset < 136; offset++) {
    wall[(startIndex + offset) % 136] = ordered[offset];
  }
  return { wall, dice };
}

function apply(state, seat, type, extra = {}) {
  const legal = Match.legalActions(state, seat);
  const found = legal.find(action => {
    if (action.type !== type) return false;
    for (const [key, value] of Object.entries(extra)) {
      if (JSON.stringify(action[key]) !== JSON.stringify(value)) return false;
    }
    return true;
  });
  assert(found, `座位 ${seat} 未找到合法动作 ${type} ${JSON.stringify(extra)}`);
  const res = Match.applyAction(state, found);
  assert.equal(res.ok, true, res.reason);
  return res.state;
}

test("未终局牌局拒绝生成复盘；门清听牌取舍正确计算公开余张上限与差额", () => {
  // 上精为白(33)，副精为中(31)；下精为北(30)
  // 座位0起手14张：1万2万3万、4万5万6万、2筒3筒、7条7条、东(27)东(27)、9条(26)、西(29)
  // 实际：打9条(26)未听牌；打西(29)听1筒(9)/4筒(12)两面共8张，若打2筒(10)或3筒(11)未听牌
  // 调整为：打西(29)听1筒(9)和4筒(12)；打3筒(11)不听；但我们可以构造两面 vs 边张/单骑对比：
  // 1万2万3万(0,1,2), 4万5万6万(3,4,5), 2筒3筒(10,11), 7条7条7条(24,24,24), 东(27), 南(28), 西(29) -> 不，14张：
  // [0,1,2, 3,4,5, 10,11, 24,24, 27,27, 13, 29] -> 5筒(13)和西(29)都不搭，再调整为：
  // [0,1,2, 3,4,5, 10,11, 24,24, 24, 27,27, 12] -> 这个已经胡了(10,11,12)。
  // 构造明确两面听 vs 嵌张/双碰听：
  // [0,1,2, 3,4,5, 10,11, 13, 24,24, 27,27, 29] -> 14张：
  // - 打 5筒(13) 不行，还剩西(29)。改为 [0,1,2, 3,4,5, 10,11, 13, 24,24,24, 27,27]：
  //   - 打 5筒(13)：留 2筒3筒(10,11) + 东对(27,27)，听 1筒(9)和4筒(12)（各4张，共8张，外加正副精33(3张)、31(4张)共15张！）
  //   - 打 2筒(10)：留 3筒5筒(11,13) + 东对(27,27)，听 4筒(12)（4张）+ 正副精(7张)共11张！
  //   - 打 7条(24)：拆刻子，听口不同。
  const { wall, dice } = buildCustomWall({
    dealer: 0,
    hands: [
      [0, 1, 2, 3, 4, 5, 10, 11, 13, 24, 24, 24, 27, 27],
      // 座位1起手13张，摸入14张直接自摸结束
      [6, 7, 8, 14, 15, 16, 18, 19, 20, 21, 22, 23, 28],
      [0, 1, 2, 9, 9, 14, 15, 16, 18, 19, 20, 25, 25],
      [3, 4, 5, 12, 12, 17, 17, 21, 22, 23, 26, 26, 29],
    ],
    liveDraws: [28], // 座位1摸南(28)自摸平胡结束
    upperFlip: 33, // 白(33)，副精中(31)
    lowerFlip: 30, // 北(30)
  });
  const state = Match.create({ dealer: 0, wall, dice, scoringTable });
  const beforeEnd = MatchReview.buildReview(state);
  assert.equal(beforeEnd.ok, false);

  // 座位0故意打 2筒(10)（错失打 5筒(13) 的更多余张）
  apply(state, 0, "discard", { tile: 10 });
  // 无人响应后自动轮到座位1摸 28 自摸
  apply(state, 1, "hu");
  assert.equal(state.phase, "ended");

  const review = MatchReview.buildReview(state);
  assert.equal(review.ok, true);
  assert.equal(review.items.length, 1);

  const item = review.items[0];
  assert.equal(item.category, "tenpai_discard");
  assert.equal(item.summary, "错失更多听口");
  assert.equal(item.canOpenInHandAnalysis, true);
  assert.equal(item.actualAction.tile.tile, 10);
  assert.equal(item.analysis.discard.bestDiscards[0].discard, 13);
  assert.equal(item.analysis.discard.bestTotal, 15); // 1筒(4)+4筒(4)+白(3)+中(4) = 15（严禁扣除他家暗手里的1筒和4筒！）
  assert.equal(item.analysis.discard.actualDiscard.total, 11); // 4筒(4)+白(3)+中(4) = 11
  assert.equal(item.analysis.discard.missedCopies, 4);
  assert.equal(item.analysis.scopeNote, MatchReview.SCOPE_NOTE_DISCARD);
});

test("带副露听牌取舍与吃碰杠决策：副露回合禁用带入手牌分析且正确计算听口", () => {
  // 庄家为座位3，首张打出东(27)，座位0碰东(27)后11张暗手进入听牌出牌回合，打出最优舍牌
  // 座位0起手13张：[0,1,2, 3,4,5, 10,11, 13, 24,24, 27,27]
  // 碰东(27)后，副露1组[27,27,27]，暗手11张：[0,1,2, 3,4,5, 10,11, 13, 24,24]
  // 打5筒(13) -> 听 1筒(9) 和 4筒(12) + 正副精(33:3张, 31:4张) = 15张（最优）
  const { wall, dice } = buildCustomWall({
    dealer: 3,
    hands: [
      [0, 1, 2, 3, 4, 5, 10, 11, 13, 24, 24, 27, 27],
      [6, 7, 8, 14, 15, 16, 18, 19, 20, 21, 22, 23, 28],
      [0, 1, 2, 14, 15, 16, 18, 19, 20, 25, 25, 26, 26],
      [3, 4, 5, 9, 12, 17, 17, 21, 22, 23, 28, 29, 29, 27],
    ],
    liveDraws: [28], // 座位1摸南(28)自摸
    upperFlip: 33,
    lowerFlip: 30,
  });
  const state = Match.create({ dealer: 3, wall, dice, scoringTable });
  apply(state, 3, "discard", { tile: 27 });
  apply(state, 0, "pong", { tile: 27 });
  apply(state, 0, "discard", { tile: 13 });
  // 座位1可能可吃 5筒(13)，先过牌再摸南(28)自摸
  if (state.phase === "discard_response") {
    apply(state, 1, "pass");
  }
  apply(state, 1, "hu");

  const review = MatchReview.buildReview(state);
  assert.equal(review.ok, true);
  assert.equal(review.items.length, 2);

  const [pongItem, discardItem] = review.items;
  assert.equal(pongItem.category, "meld_choice");
  assert.equal(pongItem.summary, "选择碰牌");
  assert.equal(pongItem.canOpenInHandAnalysis, false);
  assert.equal(pongItem.analysis.scopeNote, MatchReview.SCOPE_NOTE_MELD);
  assert(pongItem.eventSeq < discardItem.eventSeq);

  assert.equal(discardItem.category, "tenpai_discard");
  assert.equal(discardItem.summary, "已选听口最优");
  assert.equal(discardItem.canOpenInHandAnalysis, false); // 带副露不可带入门清手牌分析
  assert.equal(discardItem.analysis.discard.bestTotal, 15);
  assert.equal(discardItem.analysis.discard.missedCopies, 0);
});

test("胡牌时机与同事件多类合并去重：自摸可胡兼可听牌舍牌只产出一条 hu_window", () => {
  // 座位0庄家起手14张已天胡，同时具备多张可听牌舍牌
  const { wall, dice } = buildCustomWall({
    dealer: 0,
    hands: [
      [0, 1, 2, 3, 4, 5, 10, 11, 12, 24, 24, 24, 27, 27],
      [6, 7, 8, 14, 15, 16, 18, 19, 20, 21, 22, 23, 28],
      [0, 1, 2, 9, 9, 14, 15, 16, 18, 19, 20, 25, 25],
      [3, 4, 5, 12, 12, 17, 17, 21, 22, 23, 26, 26, 29],
    ],
    liveDraws: [28],
    upperFlip: 33,
    lowerFlip: 30,
  });

  // 场景A：选择自摸胡牌
  const stateHu = Match.create({ dealer: 0, wall, dice, scoringTable });
  apply(stateHu, 0, "hu");
  const reviewHu = MatchReview.buildReview(stateHu);
  assert.equal(reviewHu.ok, true);
  assert.equal(reviewHu.items.length, 1);
  assert.equal(reviewHu.items[0].category, "hu_window");
  assert.equal(reviewHu.items[0].summary, "已自摸胡牌");
  assert.equal(reviewHu.items[0].analysis.hu.chosenHu, true);
  assert(reviewHu.items[0].analysis.discard.hasTenpai);

  // 场景B：放弃自摸胡牌改打 1万(0)，随后座位1自摸结束
  const statePass = Match.create({ dealer: 0, wall, dice, scoringTable });
  apply(statePass, 0, "discard", { tile: 0 });
  apply(statePass, 1, "hu");
  const reviewPass = MatchReview.buildReview(statePass);
  assert.equal(reviewPass.ok, true);
  assert.equal(reviewPass.items.length, 1);
  assert.equal(reviewPass.items[0].category, "hu_window");
  assert.equal(reviewPass.items[0].summary, "放弃胡牌");
  assert.equal(reviewPass.items[0].analysis.hu.chosenHu, false);
  assert.equal(reviewPass.items[0].analysis.discard.actualDiscard.discard, 0);
});

test("空状态：玩家全程无胡牌时机、无听牌舍牌且无吃碰杠机会时返回空列表", () => {
  // 座位0起手零散杂牌（无任何听牌舍牌），打出1张后座位1立即自摸结束
  const { wall, dice } = buildCustomWall({
    dealer: 0,
    hands: [
      [0, 1, 4, 5, 9, 10, 13, 14, 18, 19, 22, 23, 27, 27],
      [6, 7, 8, 14, 15, 16, 18, 19, 20, 21, 22, 23, 28],
      [0, 1, 2, 9, 9, 14, 15, 16, 19, 20, 25, 25, 26],
      [3, 4, 5, 12, 12, 17, 17, 22, 23, 26, 26, 29, 29],
    ],
    liveDraws: [28],
    upperFlip: 33,
    lowerFlip: 30,
  });
  const state = Match.create({ dealer: 0, wall, dice, scoringTable });
  apply(state, 0, "discard", { tile: 0 });
  apply(state, 1, "hu");

  const review = MatchReview.buildReview(state);
  assert.equal(review.ok, true);
  assert.deepEqual(plain(review.items), []);
});

test("严禁使用未来与暗牌信息：篡改牌墙与他家暗手后复盘结果完全不变", () => {
  const created = MatchPlay.createMatch({ seed: 20261124, dealer: 0, scoringTable });
  const run = MatchPlay.runAutoMatch(created.state);
  assert.equal(run.ok, true);

  const baseline = MatchReview.buildReview(created.state, { seed: created.seed });
  assert.equal(baseline.ok, true);
  assert.equal(baseline.seed, 20261124);

  // 验证与事件流一致且按 eventSeq 严格递增
  for (let i = 0; i < baseline.items.length; i++) {
    const item = baseline.items[i];
    if (i > 0) assert(item.eventSeq > baseline.items[i - 1].eventSeq);
    const event = created.state.events.find(e => e.seq === item.eventSeq);
    assert(event);
    assert.equal(event.seat, 0);
    assert.deepEqual(plain(item.actualAction), plain(event.action));
    assert.deepEqual(plain(item.snapshot), plain(event.snapshot));
  }

  // 篡改未摸牌墙与终局他家暗手
  const mutated = JSON.parse(JSON.stringify(created.state));
  mutated.liveWall = [];
  mutated.deadWall = [];
  for (const seat of [1, 2, 3]) {
    mutated.hands[seat] = [];
    if (mutated.endResult?.hands) mutated.endResult.hands[seat] = [];
  }
  const afterMutate = MatchReview.buildReview(mutated, { seed: created.seed });
  assert.deepEqual(plain(afterMutate), plain(baseline));
});

test("点炮胡窗口将待响应牌计入公开已知牌，并准确记录胡牌来源与选择", () => {
  // 座位3打出 4筒(12) 给座位0点炮胡（座位0手牌听1筒/4筒）
  const { wall, dice } = buildCustomWall({
    dealer: 3,
    hands: [
      [0, 1, 2, 3, 4, 5, 10, 11, 24, 24, 24, 27, 27],
      [6, 7, 8, 14, 15, 16, 18, 19, 20, 21, 22, 23, 28],
      [0, 1, 2, 14, 15, 16, 18, 19, 20, 25, 25, 26, 26],
      [3, 4, 5, 9, 17, 17, 21, 22, 23, 28, 29, 29, 26, 12],
    ],
    liveDraws: [28],
    upperFlip: 33,
    lowerFlip: 30,
  });
  const state = Match.create({ dealer: 3, wall, dice, scoringTable });
  apply(state, 3, "discard", { tile: 12 });
  const snapCounts = MatchReview.visibleCountsFromSnapshot(Match.viewForSeat(state, 0));
  assert.equal(snapCounts[12], 1); // 待响应牌 4筒(12) 计入公开已知牌

  apply(state, 0, "hu");
  const review = MatchReview.buildReview(state);
  assert.equal(review.ok, true);
  assert.equal(review.items.length, 1);
  assert.equal(review.items[0].category, "hu_window");
  assert.equal(review.items[0].summary, "已点炮胡");
  assert.equal(review.items[0].analysis.hu.method, "discard");
  assert.equal(review.items[0].analysis.hu.sourceSeat, 3);
  assert.equal(review.items[0].analysis.hu.winningTile, 12);
  assert.equal(review.items[0].canOpenInHandAnalysis, false);
});

test("单文件 dist/index.html 已包含 MatchReview 脚本与复盘面板节点", () => {
  assert(html.includes("const MatchReview = (() =>"));
  assert(html.includes('id="match-review"'));
  assert(html.includes('id="match-review-tabs"'));
  assert(html.includes("带入手牌分析"));
  assert(html.includes('id="match-live-hint-toggle"'));
  assert(html.includes('id="match-live-hint"'));
  assert(html.includes('id="match-end-tabs"'));
  assert(html.includes("inspectLiveTurn"));
});

test("双视角场况改判：牌河消耗理论听口时准确触发场况改判，局中提醒不剧透具体牌", () => {
  // 手牌：123万(0,1,2) 456万(3,4,5) 789万(6,7,8) 2筒(10) 3筒(11) 3筒(11) 4筒(12) 6筒(14)
  // 纯理论：打2筒(10)听嵌5筒(13,4张)+精(7)=11张最优；打3筒(11)听单骑6筒(14,3张)+精(7)=10张
  // 结合场况：牌河已打出3张5筒(13)，打2筒(10)仅剩1+7=8张，打3筒(11)留10张成为场况最优
  const snapshot = {
    seat: 0,
    dealer: 0,
    phase: "turn",
    windowId: 10,
    flips: { upper: 33, lower: 30 },
    upperJing: { primary: 33, secondary: 31 },
    lowerJing: { primary: 30, secondary: 27 },
    hand: [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 11, 12, 14].map((tile, id) => ({ id, tile })),
    melds: [[], [], [], []],
    discards: [[], [{ id: 91, tile: 13 }, { id: 92, tile: 13 }], [{ id: 93, tile: 13 }], []],
    pending: null,
    legalActions: [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 14].map((tile, idx) => ({
      windowId: 10,
      seat: 0,
      type: "discard",
      tile,
      tileId: idx,
    })),
  };

  const dual = MatchReview.analyzeSnapshotDual(snapshot, { scoringTable });
  assert.equal(dual.canAnalyze, true);
  assert.equal(dual.theory.bestDiscards[0].discard, 10);
  assert.equal(dual.theory.bestTotal, 11);
  assert.equal(dual.table.bestDiscards[0].discard, 11);
  assert.equal(dual.table.bestTotal, 10);
  assert.equal(dual.diverged, true);
  assert(dual.divergenceNote.includes("场况改判"));

  // 局中提醒：识别出场况可能改判且不剧透具体打哪张牌
  const hint = MatchReview.inspectLiveTurn(snapshot, { scoringTable });
  assert.equal(hint.isKeyTurn, true);
  assert.equal(hint.category, "tenpai_discard");
  assert.equal(hint.diverged, true);
  assert(hint.badgeText.includes("注意看牌河"));
  assert(!hint.badgeText.includes("2筒"));
  assert(!hint.badgeText.includes("3筒"));
});

test("吃碰与过牌双视角同维度模拟：碰后立听准确计算且纯理论不漏扣待响应牌", () => {
  const { wall, dice } = buildCustomWall({
    dealer: 3,
    hands: [
      [0, 1, 2, 3, 4, 5, 10, 11, 13, 24, 24, 27, 27],
      [6, 7, 8, 14, 15, 16, 18, 19, 20, 21, 22, 23, 28],
      [0, 1, 2, 14, 15, 16, 18, 19, 20, 25, 25, 26, 26],
      [3, 4, 5, 9, 12, 17, 17, 21, 22, 23, 28, 29, 29, 27],
    ],
    liveDraws: [28],
    upperFlip: 33,
    lowerFlip: 30,
  });
  const state = Match.create({ dealer: 3, wall, dice, scoringTable });
  apply(state, 3, "discard", { tile: 27 });

  const view = Match.viewForSeat(state, 0);
  const liveHint = MatchReview.inspectLiveTurn(view, { scoringTable });
  assert.equal(liveHint.isKeyTurn, true);
  assert.equal(liveHint.category, "meld_choice");

  const sim = MatchReview.simulateMeldChoices(view, { scoringTable });
  assert(sim);
  assert.equal(sim.options.length, 1);
  assert.equal(sim.options[0].action.type, "pong");
  assert.equal(sim.options[0].theory.stage, "tenpai");
  assert.equal(sim.options[0].theory.bestDiscard, 13);
  assert.equal(sim.options[0].theory.total, 15);
  assert.equal(sim.options[0].table.stage, "tenpai");
  assert.equal(sim.options[0].table.total, 15);
  assert.equal(sim.passState.theory.stage, "ishanten");
});

test("听口分值参考与偏高分路线：舍弃余张换德国大七对标示偏高分路线", () => {
  // 手牌：[0,0,0, 3,3,3, 6,6,6, 10,10,11, 24,24]
  // 打 2筒(10)：听 1筒(9)/4筒(12)+精(7)=15张，最高牌型德国
  // 打 3筒(11)：听 2筒(10)/7条(24)+精(7)=11张，最高牌型德国大七对（分值更高）
  const wall2 = buildCustomWall({
    dealer: 0,
    hands: [
      [0, 0, 0, 3, 3, 3, 6, 6, 6, 10, 10, 11, 24, 24],
      [13, 14, 15, 18, 19, 20, 21, 22, 23, 25, 25, 25, 28],
      [1, 2, 4, 5, 7, 8, 14, 15, 16, 18, 19, 20, 26],
      [1, 2, 4, 5, 7, 8, 17, 17, 21, 22, 23, 26, 29],
    ],
    liveDraws: [28],
    upperFlip: 33,
    lowerFlip: 30,
  });
  const state = Match.create({ dealer: 0, wall: wall2.wall, dice: wall2.dice, scoringTable });
  apply(state, 0, "discard", { tile: 11 }); // 玩家选择打 3筒(11) 走德国大七对高分路线
  apply(state, 1, "hu");

  const review = MatchReview.buildReview(state, { seed: 1, scoringTable });
  assert.equal(review.ok, true);
  assert.equal(review.items.length, 1);
  const item = review.items[0];
  assert.equal(item.category, "tenpai_discard");
  assert.equal(item.summary, "偏高分路线");
  assert.equal(item.analysis.dual.highScoreRoute, true);
  assert(item.analysis.dual.table.actualOption.maxScore > item.analysis.dual.table.bestDiscards[0].maxScore);
});

test("一向听留搭筛选与 Top-3 上限：未听牌回合按进张差收录且每局最多保留 3 条", () => {
  // 构造 4 步一向听手牌事件，验证 buildReview 只保留最多 3 条 ishanten_discard
  const makeIshantenEvent = (seq, discardTile) => {
    // 123万(0,1,2) 456万(3,4,5) 9万(8) 23筒(10,11) 56筒(13,14) 7条对(24,24) 东(27)
    // 仅打九万(8)或东(27)留双两面一向听，打7条(24)拆将退向
    const handTiles = [0, 1, 2, 3, 4, 5, 8, 10, 11, 13, 14, 24, 24, 27];
    const snapshot = {
      seat: 0,
      dealer: 0,
      phase: "turn",
      windowId: seq,
      flips: { upper: 33, lower: 30 },
      upperJing: { primary: 33, secondary: 31 },
      lowerJing: { primary: 30, secondary: 27 },
      hand: handTiles.map((tile, id) => ({ id, tile })),
      handCounts: [14, 13, 13, 13],
      melds: [[], [], [], []],
      discards: [[], [], [], []],
      pending: null,
      liveWallCount: 50,
      legalActions: [...new Set(handTiles)].map((tile, idx) => ({
        windowId: seq,
        seat: 0,
        type: "discard",
        tile,
        tileId: idx,
      })),
    };
    return {
      seq,
      type: "action",
      seat: 0,
      action: { type: "discard", tile: { id: 99, tile: discardTile }, windowId: seq },
      snapshot,
    };
  };

  const mockEndedState = {
    dealer: 0,
    phase: "ended",
    endResult: { type: "draw_game" },
    events: [
      makeIshantenEvent(2, 24),
      makeIshantenEvent(6, 24),
      makeIshantenEvent(10, 24),
      makeIshantenEvent(14, 24),
    ],
  };

  const liveHint = MatchReview.inspectLiveTurn(mockEndedState.events[0].snapshot, { scoringTable });
  assert.equal(liveHint.isKeyTurn, true);
  assert.equal(liveHint.category, "ishanten_discard");

  const review = MatchReview.buildReview(mockEndedState, { seed: 42, scoringTable });
  assert.equal(review.ok, true);
  assert.equal(review.items.length, 3);
  assert(review.items.every(item => item.category === "ishanten_discard"));
  assert(review.items.every(item => item.analysis.dual.mode === "ishanten"));
});

test("多向听留搭与 Top-3 上限：两向听正确计算向听数、双视角进张与局中提醒且每局最多保留 3 条", () => {
  // 南昌风顺 [27,28,29] 算成面子；验证 computeShanten 含精与十三烂/七对边界
  assert.equal(
    MatchReview.computeShanten([0, 1, 2, 9, 10, 13, 14, 18, 19, 22, 23, 27, 27], [], 32),
    2
  );
  assert.equal(
    MatchReview.computeShanten([27, 28, 29, 0, 1, 2, 9, 10, 11, 18, 19, 22, 22], [], 32),
    0
  );

  // 14 张两向听手牌：123万 + 23筒 + 67筒 + 23条 + 67条 + 东东 + 中（精=发/白）
  // 打中保留全部四组互不重叠的两面搭子（40张有效进张），拆任意两面少8张，打东直接退向至三向听
  const makeMultiEvent = (seq, discardTile) => {
    const handTiles = [0, 1, 2, 10, 11, 14, 15, 19, 20, 23, 24, 27, 27, 31];
    const snapshot = {
      seat: 0,
      dealer: 0,
      phase: "turn",
      turnSeat: 0,
      windowId: seq,
      upperJing: { primary: 32, secondary: 33 },
      lowerJing: { primary: 30, secondary: 27 },
      hand: handTiles.map((tile, id) => ({ id, tile })),
      handCounts: [14, 13, 13, 13],
      melds: [[], [], [], []],
      discards: [[], [], [], []],
      pending: null,
      liveWallCount: 60,
      legalActions: [...new Set(handTiles)].map((tile, idx) => ({
        windowId: seq,
        seat: 0,
        type: "discard",
        tile,
        tileId: idx,
      })),
    };
    return {
      seq,
      type: "action",
      seat: 0,
      action: { type: "discard", tile: { id: 99, tile: discardTile }, windowId: seq },
      snapshot,
    };
  };

  const mockEndedState = {
    dealer: 0,
    phase: "ended",
    endResult: { type: "draw_game" },
    events: [
      makeMultiEvent(2, 14),
      makeMultiEvent(6, 27),
      makeMultiEvent(10, 14),
      makeMultiEvent(14, 14),
    ],
  };

  const liveHint = MatchReview.inspectLiveTurn(mockEndedState.events[0].snapshot, { scoringTable });
  assert.equal(liveHint.isKeyTurn, true);
  assert.equal(liveHint.category, "multishanten_discard");
  assert.match(liveHint.badgeText, /两向听留搭/);

  const review = MatchReview.buildReview(mockEndedState, { seed: 43, scoringTable });
  assert.equal(review.ok, true);
  assert.equal(review.items.length, 3);
  assert(review.items.every(item => item.category === "multishanten_discard"));
  assert(review.items.every(item => item.categoryLabel === "两向听留搭"));
  assert(review.items.every(item => item.analysis.dual.mode === "multishanten"));
  assert(review.items.every(item => item.analysis.dual.shanten === 2));
  const regressedItem = review.items.find(item => item.eventSeq === 6);
  assert(regressedItem, "退向至三向听的高优先级回合应被保留");
  assert.match(regressedItem.summary, /退向/);
});

test("局中多向听提醒收紧：唯一保向听路线会提醒，平缓多向听局面不误报", () => {
  const makeSnap = handTiles => ({
    seat: 0,
    dealer: 0,
    phase: "turn",
    turnSeat: 0,
    windowId: 1,
    upperJing: { primary: 32, secondary: 33 },
    lowerJing: { primary: 30, secondary: 27 },
    hand: handTiles.map((tile, id) => ({ id, tile })),
    handCounts: [14, 13, 13, 13],
    melds: [[], [], [], []],
    discards: [[], [], [], []],
    pending: null,
    liveWallCount: 60,
    legalActions: [...new Set(handTiles)].map((tile, idx) => ({
      windowId: 1,
      seat: 0,
      type: "discard",
      tile,
      tileId: idx,
    })),
  });

  // 唯一保向听：仅打一万维持两向听，打其余 10 种牌全部退向
  const narrowSnap = makeSnap([0, 0, 0, 0, 3, 6, 9, 12, 15, 18, 21, 24, 27, 28]);
  const narrowDual = MatchReview.analyzeMultiShantenDual(narrowSnap);
  assert.equal(narrowDual.shanten, 2);
  assert.equal(narrowDual.table.activeDiscards.length, 1);
  const narrowHint = MatchReview.inspectLiveTurn(narrowSnap, { scoringTable });
  assert.equal(narrowHint.isKeyTurn, true);
  assert.equal(narrowHint.category, "multishanten_discard");

  // 平缓多向听：多张最优舍牌并列且无场况改判，不触发局中提醒
  const flatSnap = makeSnap([0, 2, 5, 8, 9, 11, 14, 17, 18, 20, 23, 27, 29, 31]);
  const flatDual = MatchReview.analyzeMultiShantenDual(flatSnap);
  assert.equal(flatDual.shanten, 2);
  assert.equal(flatDual.diverged, false);
  const flatHint = MatchReview.inspectLiveTurn(flatSnap, { scoringTable });
  assert.equal(flatHint.isKeyTurn, false);
  assert.equal(flatHint.category, "none");
});
