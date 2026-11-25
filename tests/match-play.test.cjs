const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const { runInNewContext } = require("node:vm");

const root = join(__dirname, "..");
const read = name => readFileSync(join(root, name), "utf8");
const html = read("dist/index.html");
const scoringTable = JSON.parse(/id="scoring-data">([^<]+)<\/script>/.exec(html)[1]);
const { Mahjong, RoundScoring, Match, MatchPlay } = runInNewContext(
  ["engine", "scoring", "match", "match-play"]
    .map(name => read(`src/${name}.js`))
    .join("\n") + "\n({ Mahjong, RoundScoring, Match, MatchPlay })"
);

const DEEP_FREEZE = value => {
  if (value && typeof value === "object") {
    Object.freeze(value);
    for (const item of Object.values(value)) DEEP_FREEZE(item);
  }
  return value;
};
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

  const rawWall = Array(136);
  for (let index = 0; index < 136; index++) {
    rawWall[(startIndex + index) % 136] = ordered[index];
  }
  return { wall: rawWall, dice };
}

function checkZeroSum(settlement) {
  const data = plain(settlement);
  assert.equal(data.ok, true, data.issues?.join("，"));
  assert.equal(data.totals.reduce((sum, value) => sum + value, 0), 0);
  const sumBySeat = [0, 0, 0, 0];
  for (const { from, to, points } of data.transfers) {
    assert.notEqual(from, to);
    assert(points > 0);
    sumBySeat[from] -= points;
    sumBySeat[to] += points;
  }
  assert.deepEqual(sumBySeat, data.totals);
  return data;
}

test("多局随机种子自动对战覆盖胡牌与臭庄，电脑无非法操作且136张牌全程守恒", () => {
  let huCount = 0;
  let drawGameCount = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const { state } = MatchPlay.createMatch({
      dealerMode: seed % 2 === 0 ? "random" : "human",
      seed,
      scoringTable,
    });
    const opening = MatchPlay.settleOpening(state, scoringTable);
    checkZeroSum(opening);

    const run = MatchPlay.runAutoMatch(state, { auditEachStep: true });
    assert.equal(run.ok, true, `seed=${seed} 失败：${run.reason}`);
    assert.equal(state.phase, "ended");
    assert.equal(Match.auditTiles(state).ok, true);

    const settled = MatchPlay.settleMatch(state, scoringTable);
    checkZeroSum(settled);

    if (state.endResult.type === "hu") huCount++;
    else drawGameCount++;
  }
  assert(huCount >= 1, `期望至少出现一局胡牌，实际 ${huCount}`);
  assert(drawGameCount >= 1, `期望至少出现一局臭庄，实际 ${drawGameCount}`);
});

test("电脑严格只依赖 viewForSeat（冻结只读）决策，且在可胡时直接选择胡牌", () => {
  const { wall, dice } = buildCustomWall({
    dealer: 0,
    // 座位 0 庄家起手非胡，打出 33（白）后，座位 1 持 13 张听白可点炮平胡
    hands: [
      [0, 1, 2, 3, 4, 5, 9, 10, 11, 18, 19, 20, 27, 33],
      [0, 1, 2, 4, 5, 6, 12, 13, 14, 21, 22, 23, 33],
      [1, 3, 5, 7, 9, 11, 13, 15, 17, 19, 21, 23, 28],
      [2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 29],
    ],
    upperFlip: 30, // 北正精、东副精
    lowerFlip: 31, // 中正精、发副精
  });
  const state = Match.create({ dealer: 0, wall, dice, scoringTable });
  const discardWhite = Match.legalActions(state, 0).find(action => action.type === "discard" && action.tile === 33);
  assert(discardWhite);
  assert.equal(Match.applyAction(state, discardWhite).ok, true);

  assert.equal(MatchPlay.nextResponderSeat(state), 1);
  const frozenView = DEEP_FREEZE(Match.viewForSeat(state, 1));
  const aiChoice = MatchPlay.chooseAction(frozenView);
  assert.equal(aiChoice.type, "hu");
  assert.equal(aiChoice.seat, 1);
  assert.equal(Match.applyAction(state, aiChoice).ok, true);
  assert.equal(state.phase, "ended");
  assert.equal(state.endResult.winner, 1);
});

test("胡牌终局结算与手算样例一致（开局下精 + 德中德/平胡 + 终局上精）", () => {
  // 座位 0 庄家起手 14 张直接天胡？这里用闲家 B 自摸「德国大七对」（其他家持上精）核对手算
  // 正精九条(26)、副精一条(18)，下正精三筒(11)、下副精四筒(12)
  // B 起手 13 张：1112223万、444筒、666条，摸到第二张 3万(2) 自摸德国大七对（无精、他家有精）
  const { wall, dice } = buildCustomWall({
    dealer: 0,
    hands: [
      [3, 5, 7, 13, 14, 15, 16, 17, 19, 20, 24, 26, 27, 28], // A 庄家持 1 张上正精(26=2分)，无下精
      [0, 0, 0, 1, 1, 1, 2, 12, 12, 12, 23, 23, 23],          // B 闲家持 3 张下副精(12=3分)，无上精
      [3, 4, 5, 6, 7, 8, 9, 10, 13, 15, 17, 21, 29],          // C 无上下精
      [4, 6, 7, 8, 9, 10, 14, 16, 20, 22, 25, 30, 31],        // D 无上下精
    ],
    liveDraws: [2], // B 首摸 3万(2) 成 11122233万 444筒 666条（德国大七对）
    upperFlip: 26,  // 九条正精，一条副精
    lowerFlip: 11,  // 三筒下正精，四筒下副精
  });
  const state = Match.create({ dealer: 0, wall, dice, scoringTable });
  // 庄家打出 28（南），无人响应后 B 摸 2（三万）自摸德国大七对
  const discardSouth = Match.legalActions(state, 0).find(action => action.type === "discard" && action.tile === 28);
  assert.equal(Match.applyAction(state, discardSouth).ok, true);
  assert.equal(state.phase, "turn");
  assert.equal(state.activeSeat, 1);

  const aiWin = MatchPlay.chooseAction(DEEP_FREEZE(Match.viewForSeat(state, 1)));
  assert.equal(aiWin.type, "hu");
  assert.equal(Match.applyAction(state, aiWin).ok, true);
  assert.equal(state.phase, "ended");

  const settled = MatchPlay.settleMatch(state, scoringTable);
  const settledData = checkZeroSum(settled);
  assert.equal(settled.endType, "hu");
  assert.equal(settled.win.pattern, "德国大七对");
  assert.equal(settled.win.scorePending, false);
  assert.deepEqual(settledData.openingJingScores, [0, 3, 0, 0]);
  assert.deepEqual(settledData.closingJingScores, [2, 0, 0, 0]);

  // 手算核对：
  // 1) 开局下精：仅 B 独有 3 分 -> 霸王精 3*2=6，A/C/D 各付 B 6 => [-6, +18, -6, -6]
  // 2) 德国大七对闲摸：A 付 37，C/D 各付 21 => [-37, +79, -21, -21]
  // 3) 终局上精：仅 A 独有 2 分 -> 霸王精 2*2=4，B/C/D 各付 A 4 => [+12, -4, -4, -4]
  // 合计：[-31, +93, -31, -31]
  assert.deepEqual(settledData.totals, [-31, 93, -31, -31]);
});

test("德中德终局映射准确（四家均无上精时升级为德中德）", () => {
  const { wall, dice } = buildCustomWall({
    dealer: 0,
    hands: [
      [0, 1, 2, 3, 4, 5, 9, 10, 11, 18, 19, 20, 27, 27], // A 庄家无精，手牌起手已可胡，这里换为打出后下家胡或直接自摸
      [0, 1, 2, 4, 5, 6, 12, 13, 14, 21, 22, 23, 28],
      [1, 3, 5, 7, 9, 11, 13, 15, 17, 19, 21, 23, 29],
      [2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 30],
    ],
    liveDraws: [28], // B 摸南(28) 自摸平胡（德国 + 其余三家无上精 = 德中德）
    upperFlip: 31,   // 中正精、发副精（四家均不持中发）
    lowerFlip: 33,   // 白下正精、中下副精
  });
  const state = Match.create({ dealer: 0, wall, dice, scoringTable });
  // A 打 27（东）不天胡，让 B 摸 28（南）自摸
  const discardEast = Match.legalActions(state, 0).find(action => action.type === "discard" && action.tile === 27);
  assert.equal(Match.applyAction(state, discardEast).ok, true);
  // 若有人响应则全部过牌直到 B 摸牌
  while (state.phase !== "turn" || state.activeSeat !== 1) {
    const seat = MatchPlay.nextResponderSeat(state);
    const pass = Match.legalActions(state, seat).find(action => action.type === "pass");
    assert(pass);
    assert.equal(Match.applyAction(state, pass).ok, true);
  }
  const bHu = Match.legalActions(state, 1).find(action => action.type === "hu");
  assert(bHu);
  assert.equal(Match.applyAction(state, bHu).ok, true);

  const settled = MatchPlay.settleMatch(state, scoringTable);
  const settledData = checkZeroSum(settled);
  assert.equal(settled.win.pattern, "德中德");
  assert.equal(settled.win.scorePending, false);
  // 德中德闲摸：A 付 21，C/D 各付 13 => [-21, +47, -13, -13]（四家均无上下精）
  assert.deepEqual(settledData.totals, [-21, 47, -13, -13]);
});

test("完整臭庄终局含抄庄与上下精，无胡牌分且与手算一致", () => {
  // 构造一局全员无成胡且首圈四家全打 33（白）触发抄庄，然后一直摸打到臭庄
  const { wall, dice } = buildCustomWall({
    dealer: 0,
    hands: [
      [0, 3, 6, 9, 12, 15, 18, 21, 24, 27, 29, 31, 32, 33],
      [0, 3, 6, 9, 12, 15, 18, 21, 24, 27, 29, 31, 33],
      [0, 3, 6, 9, 12, 15, 18, 21, 24, 27, 29, 32, 33],
      [0, 3, 6, 9, 12, 15, 18, 21, 24, 27, 30, 31, 33],
    ],
    upperFlip: 30, // 北正精、东副精
    lowerFlip: 32, // 发正精、白副精
  });
  const state = Match.create({ dealer: 0, wall, dice, scoringTable });

  // 首轮四家依次打出 33（白）触发抄庄，其余响应全部 pass，之后一直弃掉刚摸到的牌直到臭庄
  for (let seat = 0; seat < 4; seat++) {
    assert.equal(state.phase, "turn");
    assert.equal(state.activeSeat, seat);
    const discardWhite = Match.legalActions(state, seat).find(action => action.type === "discard" && action.tile === 33);
    assert(discardWhite);
    assert.equal(Match.applyAction(state, discardWhite).ok, true);
    while (state.phase === "discard_response") {
      const responder = MatchPlay.nextResponderSeat(state);
      const pass = Match.legalActions(state, responder).find(action => action.type === "pass");
      assert.equal(Match.applyAction(state, pass).ok, true);
    }
  }
  assert.equal(state.copyDealer, true);

  // 持续摸打直到可摸区耗尽臭庄
  let guard = 0;
  while (state.phase !== "ended" && guard < 600) {
    guard++;
    const seat = MatchPlay.nextResponderSeat(state);
    const legal = Match.legalActions(state, seat);
    if (state.phase === "turn") {
      const drawn = state.hands[seat][state.hands[seat].length - 1];
      const discard = legal.find(action => action.type === "discard" && action.tile === drawn.tile) ||
        legal.find(action => action.type === "discard");
      assert.equal(Match.applyAction(state, discard).ok, true);
    } else {
      const pass = legal.find(action => action.type === "pass");
      assert.equal(Match.applyAction(state, pass).ok, true);
    }
  }

  assert.equal(state.phase, "ended");
  assert.equal(state.endResult.type, "draw_game");
  assert.equal(Match.auditTiles(state).ok, true);

  const settled = MatchPlay.settleMatch(state, scoringTable);
  const settledData = checkZeroSum(settled);
  assert.equal(settled.endType, "draw_game");
  assert.equal(settled.win, null);
  assert.equal(settled.copyDealer, true);

  // 直接对比 RoundScoring.settle 独立计算结果
  const expected = plain(RoundScoring.settle({
    dealer: 0,
    openingJing: {
      hands: state.opening.hands.map(hand => hand.map(item => item.tile)),
      primary: state.opening.lowerJing.primary,
      secondary: state.opening.lowerJing.secondary,
      upperFlip: state.opening.upperFlip.tile,
    },
    copyDealer: true,
    closingJing: MatchPlay.countClosingJing(state),
  }, scoringTable));
  assert.equal(expected.ok, true);
  assert.deepEqual(settledData.totals, expected.totals);
  assert.deepEqual(settledData.transfers, expected.transfers);
});

test("抢补杠胡终局降级标示「分值待核」，但仍正常结算下精与上精", () => {
  const precise = buildCustomWall({
    dealer: 0,
    hands: [
      [0, 3, 5, 7, 9, 11, 13, 15, 17, 19, 21, 23, 25, 29],
      [0, 0, 4, 5, 6, 12, 13, 14, 21, 22, 23, 28, 29],
      [1, 2, 3, 4, 5, 10, 11, 12, 19, 20, 21, 31, 31],
      [2, 4, 6, 8, 10, 14, 16, 18, 22, 24, 26, 32, 33],
    ],
    liveDraws: [28, 29, 25, 0], // s2 摸 28, s3 摸 29, s0 摸 25, s1 摸 0(一万)
    upperFlip: 30,
    lowerFlip: 31,
  });
  const robState = Match.create({ dealer: 0, wall: precise.wall, dice: precise.dice, scoringTable });
  assert.equal(Match.applyAction(robState, { windowId: robState.windowId, seat: 0, type: "discard", tile: 0 }).ok, true);
  assert.equal(Match.applyAction(robState, { windowId: robState.windowId, seat: 2, type: "pass" }).ok, true);
  assert.equal(Match.applyAction(robState, { windowId: robState.windowId, seat: 1, type: "pong", tile: 0 }).ok, true);
  assert.equal(Match.applyAction(robState, { windowId: robState.windowId, seat: 1, type: "discard", tile: 28 }).ok, true);
  for (let turn = 0; turn < 3; turn++) {
    while (robState.phase === "discard_response") {
      const seat = MatchPlay.nextResponderSeat(robState);
      assert.equal(Match.applyAction(robState, { windowId: robState.windowId, seat, type: "pass" }).ok, true);
    }
    const seat = robState.activeSeat;
    const drawn = robState.hands[seat][robState.hands[seat].length - 1];
    assert.equal(Match.applyAction(robState, { windowId: robState.windowId, seat, type: "discard", tileId: drawn.id }).ok, true);
  }
  while (robState.phase === "discard_response") {
    const seat = MatchPlay.nextResponderSeat(robState);
    assert.equal(Match.applyAction(robState, { windowId: robState.windowId, seat, type: "pass" }).ok, true);
  }
  assert.equal(robState.activeSeat, 1);
  const buKong = Match.legalActions(robState, 1).find(action => action.type === "bu_kong" && action.tile === 0);
  assert(buKong);
  assert.equal(Match.applyAction(robState, buKong).ok, true);
  assert.equal(robState.phase, "rob_kong_response");

  const robHu = MatchPlay.chooseAction(DEEP_FREEZE(Match.viewForSeat(robState, 2)));
  assert.equal(robHu.type, "hu");
  assert.equal(robHu.method, "rob_kong");
  assert.equal(Match.applyAction(robState, robHu).ok, true);
  assert.equal(robState.phase, "ended");

  const settled = MatchPlay.settleMatch(robState, scoringTable);
  const settledData = checkZeroSum(settled);
  assert.equal(settled.endType, "hu");
  assert.equal(settled.win.scorePending, true);
  assert.equal(settled.win.scoreNote, "分值待核");
  assert(settled.win.pendingReason.includes("抢补杠胡"));
  // 仍正常计算已确认项（下精 + 上精）
  const expectedJingOnly = plain(RoundScoring.settle({
    dealer: 0,
    openingJing: {
      hands: robState.opening.hands.map(hand => hand.map(item => item.tile)),
      primary: robState.opening.lowerJing.primary,
      secondary: robState.opening.lowerJing.secondary,
      upperFlip: robState.opening.upperFlip.tile,
    },
    closingJing: MatchPlay.countClosingJing(robState),
  }, scoringTable));
  assert.deepEqual(settledData.totals, expectedJingOnly.totals);
});

test("闲家首摸精吊地胡（普通与德中德）映射准确，表外组合（精吊德中德）降级标示待核", () => {
  // 1) 普通闲家首摸精吊地胡（含精代牌非德国）：正精北(30)、副精东(27)，B 用 30 补 4-5-? 顺子，用 27 精吊首摸白(33)
  const firstDraw = buildCustomWall({
    dealer: 0,
    hands: [
      [0, 3, 5, 7, 9, 11, 13, 15, 17, 19, 21, 23, 25, 29],
      [0, 1, 2, 4, 5, 30, 12, 13, 14, 21, 22, 23, 27], // 30 充当 6万（非德国），27 单精吊将
      [1, 3, 5, 7, 10, 12, 14, 16, 18, 20, 22, 24, 28],
      [2, 4, 6, 8, 9, 11, 15, 17, 19, 24, 26, 28, 31],
    ],
    liveDraws: [33], // B 首摸白(33) -> 普通精吊地胡（无下精，B 终局上精 30(2)+27(1)=3 分霸王精）
    upperFlip: 30,
    lowerFlip: 32, // 发正精、白副精
  });
  const state1 = Match.create({ dealer: 0, wall: firstDraw.wall, dice: firstDraw.dice, scoringTable });
  assert.equal(Match.applyAction(state1, { windowId: state1.windowId, seat: 0, type: "discard", tile: 29 }).ok, true);
  while (state1.phase === "discard_response") {
    const seat = MatchPlay.nextResponderSeat(state1);
    assert.equal(Match.applyAction(state1, { windowId: state1.windowId, seat, type: "pass" }).ok, true);
  }
  const bHu = Match.legalActions(state1, 1).find(action => action.type === "hu");
  assert(bHu);
  assert.equal(Match.applyAction(state1, bHu).ok, true);
  const settled1 = checkZeroSum(MatchPlay.settleMatch(state1, scoringTable));
  assert.equal(settled1.win.pattern, "精吊天胡／地胡");
  assert.equal(settled1.win.scorePending, false);
  // 精吊天胡／地胡：其余三家各付 40 => [-40, +120, -40, -40]
  // 终局上精：B 独有 3 分霸王精 => 其余三家各付 6 => [-6, +18, -6, -6]
  // 开局下精：四家起手均无发(32)/白(33) => [0, 0, 0, 0]
  assert.deepEqual(settled1.totals, [-46, 138, -46, -46]);

  // 2) 精吊德中德天胡／地胡：四副本张面子 + 单张正精(30) 精吊首摸白(33)，其余三家无上精
  const firstDrawDzd = buildCustomWall({
    dealer: 0,
    hands: [
      [0, 3, 5, 7, 9, 11, 13, 15, 17, 19, 21, 23, 25, 29],
      [0, 1, 2, 4, 5, 6, 12, 13, 14, 21, 22, 23, 30],
      [1, 3, 5, 7, 10, 12, 14, 16, 18, 20, 22, 24, 28],
      [2, 4, 6, 8, 9, 11, 15, 17, 19, 24, 26, 28, 31],
    ],
    liveDraws: [33],
    upperFlip: 30,
    lowerFlip: 32,
  });
  const state1b = Match.create({ dealer: 0, wall: firstDrawDzd.wall, dice: firstDrawDzd.dice, scoringTable });
  assert.equal(Match.applyAction(state1b, { windowId: state1b.windowId, seat: 0, type: "discard", tile: 29 }).ok, true);
  while (state1b.phase === "discard_response") {
    const seat = MatchPlay.nextResponderSeat(state1b);
    assert.equal(Match.applyAction(state1b, { windowId: state1b.windowId, seat, type: "pass" }).ok, true);
  }
  const bHu1b = Match.legalActions(state1b, 1).find(action => action.type === "hu");
  assert.equal(Match.applyAction(state1b, bHu1b).ok, true);
  const settled1b = checkZeroSum(MatchPlay.settleMatch(state1b, scoringTable));
  assert.equal(settled1b.win.pattern, "精吊德中德天胡／地胡");
  // 精吊德中德天胡／地胡：160×3=480；上精 B 独有 2 分霸王精：4×3=12 => [-164, +492, -164, -164]
  assert.deepEqual(settled1b.totals, [-164, 492, -164, -164]);

  // 3) 表外组合：精吊德中德（基本胡，非首摸，其余三家无上精，B 持单精 30 摸 30 成将）
  const combo = buildCustomWall({
    dealer: 0,
    hands: [
      [0, 3, 5, 7, 9, 11, 13, 15, 17, 19, 21, 23, 25, 29],
      [0, 1, 2, 4, 5, 6, 12, 13, 14, 21, 22, 23, 30], // 单张正精北(30)
      [1, 3, 5, 7, 10, 12, 14, 16, 18, 20, 22, 24, 28],
      [2, 4, 6, 8, 9, 11, 15, 17, 19, 24, 26, 28, 31],
    ],
    liveDraws: [31, 28, 29, 25, 30], // B 第一轮摸31打31（过首摸），第二轮摸第二张北(30)成精吊德中德基本胡
    upperFlip: 30,
    lowerFlip: 32,
  });
  const state2 = Match.create({ dealer: 0, wall: combo.wall, dice: combo.dice, scoringTable });
  // 庄家打 29，走完第一圈 4 次摸打（B 摸 31 放弃胡而打 31），第二圈 B 摸 30 自摸
  assert.equal(Match.applyAction(state2, { windowId: state2.windowId, seat: 0, type: "discard", tile: 29 }).ok, true);
  for (let round = 0; round < 4; round++) {
    while (state2.phase === "discard_response") {
      const seat = MatchPlay.nextResponderSeat(state2);
      assert.equal(Match.applyAction(state2, { windowId: state2.windowId, seat, type: "pass" }).ok, true);
    }
    const seat = state2.activeSeat;
    const drawn = state2.hands[seat][state2.hands[seat].length - 1];
    assert.equal(Match.applyAction(state2, { windowId: state2.windowId, seat, type: "discard", tileId: drawn.id }).ok, true);
  }
  while (state2.phase === "discard_response") {
    const seat = MatchPlay.nextResponderSeat(state2);
    assert.equal(Match.applyAction(state2, { windowId: state2.windowId, seat, type: "pass" }).ok, true);
  }
  assert.equal(state2.activeSeat, 1);
  const bHu2 = Match.legalActions(state2, 1).find(action => action.type === "hu");
  assert(bHu2);
  assert.equal(Match.applyAction(state2, bHu2).ok, true);
  const settled2 = checkZeroSum(MatchPlay.settleMatch(state2, scoringTable));
  assert.equal(settled2.win.scorePending, true);
  assert.equal(settled2.win.scoreNote, "分值待核");
  assert(settled2.win.pendingReason.includes("表外组合"));
  // 上精仍正常结：B 独有 2 张正精(4分) 霸王精 => 其余三家各付 8 => [-8, +24, -8, -8]
  assert.deepEqual(settled2.totals, [-8, 24, -8, -8]);
});

test("多人同时可胡时 nextResponderSeat 按逆时针优先级推进，高优先级电脑直接截胡", () => {
  const { wall, dice } = buildCustomWall({
    dealer: 0,
    // 座位 0 打 33（白），座位 1（电脑）和座位 2 都听白可胡；座位 1 优先级更高
    hands: [
      [0, 1, 2, 3, 4, 5, 9, 10, 11, 18, 19, 20, 27, 33],
      [0, 1, 2, 4, 5, 6, 12, 13, 14, 21, 22, 23, 33],
      [3, 4, 5, 6, 7, 8, 9, 10, 11, 15, 16, 17, 33],
      [2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 29],
    ],
    upperFlip: 30,
    lowerFlip: 31,
  });
  const state = Match.create({ dealer: 0, wall, dice, scoringTable });
  assert.equal(Match.applyAction(state, { windowId: state.windowId, seat: 0, type: "discard", tile: 33 }).ok, true);
  assert.equal(state.phase, "discard_response");
  assert.deepEqual(plain(state.pending.tiers.hu.responders), [1, 2]);
  assert.equal(MatchPlay.nextResponderSeat(state), 1);

  const seat1Action = MatchPlay.chooseAction(DEEP_FREEZE(Match.viewForSeat(state, 1)));
  assert.equal(seat1Action.type, "hu");
  assert.equal(Match.applyAction(state, seat1Action).ok, true);
  assert.equal(state.phase, "ended");
  assert.equal(state.endResult.winner, 1);
  assert.equal(MatchPlay.nextResponderSeat(state), null);
});

test("单文件 dist/index.html 已包含人机陪练界面与 MatchPlay 脚本", () => {
  assert(html.includes('id="show-match"'));
  assert(html.includes('id="match-view"'));
  assert(html.includes('id="match-settlement"'));
  assert(html.includes("const MatchPlay ="));
});
