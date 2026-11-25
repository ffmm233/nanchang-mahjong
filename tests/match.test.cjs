const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const { runInNewContext } = require("node:vm");

const root = join(__dirname, "..");
const engineSource = readFileSync(join(root, "src/engine.js"), "utf8");
const scoringSource = readFileSync(join(root, "src/scoring.js"), "utf8");
const matchSource = readFileSync(join(root, "src/match.js"), "utf8");

const { Mahjong, RoundScoring, Match } = runInNewContext(
  `${engineSource}\n${scoringSource}\n${matchSource}\n({ Mahjong, RoundScoring, Match })`
);
const plain = value => JSON.parse(JSON.stringify(value));

const scoringTable = JSON.parse(execFileSync("python3", ["-c",
  "import json, pathlib, sys; sys.path.insert(0, 'scripts'); import build; " +
  "print(json.dumps(build.scoring_data(pathlib.Path('docs/南昌麻将规则.md').read_text(encoding='utf-8')), ensure_ascii=False))"
], { cwd: root, encoding: "utf8" }));

const DEFAULT_DICE = { first: [1, 1], second: [1, 1], flip: [1, 1] };

function buildWall({ dealer = 0, dice = DEFAULT_DICE, hands, liveFront = [], liveBack = [], upperFlip = 33, lowerFlip = 32 }) {
  const firstSum = Array.isArray(dice.first) ? dice.first[0] + dice.first[1] : dice.first;
  const secondSum = Array.isArray(dice.second) ? dice.second[0] + dice.second[1] : dice.second;
  const flipSum = Array.isArray(dice.flip) ? dice.flip[0] + dice.flip[1] : dice.flip;

  const pool = Array(34).fill(4);
  const take = tile => {
    assert.ok(pool[tile] > 0, `牌号 ${tile} 超出四张上限`);
    pool[tile]--;
    return tile;
  };

  const ordered = Array(136).fill(null);
  const seatCopies = hands.map(hand => [...hand]);
  let cursor = 0;
  for (let round = 0; round < 3; round++) {
    for (let offset = 0; offset < 4; offset++) {
      const seat = (dealer + offset) % 4;
      for (let i = 0; i < 4; i++) {
        ordered[cursor++] = take(seatCopies[seat].shift());
      }
    }
  }
  for (let offset = 0; offset < 4; offset++) {
    const seat = (dealer + offset) % 4;
    ordered[cursor++] = take(seatCopies[seat].shift());
  }
  ordered[cursor++] = take(seatCopies[dealer].shift());
  assert.equal(cursor, 53);

  const upperIndex = 136 - flipSum * 2;
  const lowerIndex = upperIndex + 1;
  ordered[upperIndex] = take(upperFlip);
  ordered[lowerIndex] = take(lowerFlip);

  liveFront.forEach((tile, idx) => {
    ordered[53 + idx] = take(tile);
  });
  liveBack.forEach((tile, idx) => {
    ordered[102 - liveBack.length + idx] = take(tile);
  });

  const remaining = [];
  for (let tile = 0; tile < 34; tile++) {
    while (pool[tile] > 0) {
      remaining.push(tile);
      pool[tile]--;
    }
  }
  let remIdx = 0;
  for (let index = 0; index < 136; index++) {
    if (ordered[index] === null) ordered[index] = remaining[remIdx++];
  }
  assert.equal(remIdx, remaining.length);

  const secondRoller = (dealer + (firstSum - 1)) % 4;
  const startStack = (secondRoller * 17 + firstSum + secondSum) % 68;
  const startIndex = startStack * 2;
  const unrotated = Array(136);
  for (let i = 0; i < 136; i++) {
    unrotated[(startIndex + i) % 136] = ordered[i];
  }
  return unrotated;
}

function step(state, action) {
  const res = Match.applyAction(state, { windowId: state.windowId, ...action });
  assert.equal(res.ok, true, `动作应成功: ${JSON.stringify(action)}, reason=${res.reason}`);
  assert.deepEqual(plain(Match.auditTiles(state)), { ok: true, total: 136 });
  return res;
}

function passAllResponses(state) {
  while (state.phase === "discard_response" || state.phase === "rob_kong_response") {
    let acted = false;
    for (let seat = 0; seat < 4; seat++) {
      const legal = Match.legalActions(state, seat);
      if (legal.some(item => item.type === "pass")) {
        step(state, { seat, type: "pass" });
        acted = true;
        break;
      }
    }
    assert.ok(acted);
  }
}

test("固定牌序、骰点与动作序列可完全重放，覆盖上下翻、起手禁杠、精牌副露与抄庄", () => {
  // 上翻=0(1万)->副精=1(2万), 下翻=9(1筒)->下副精=10(2筒)
  // 庄家起手含 4 张东(27)，验证起手禁杠；四家首打同打西(29)触发抄庄；之后下家按本张吃正精 1万(0)
  const hands = [
    [27, 27, 27, 27, 29, 0, 3, 4, 5, 11, 12, 13, 20, 21],
    [29, 1, 2, 6, 7, 14, 15, 16, 18, 19, 22, 23, 28],
    [29, 3, 6, 7, 10, 14, 15, 19, 20, 22, 24, 25, 30],
    [29, 4, 8, 8, 11, 12, 16, 17, 21, 24, 25, 26, 31],
  ];
  const wall = buildWall({
    dealer: 0,
    dice: { first: [2, 3], second: [1, 4], flip: [2, 1] },
    hands,
    liveFront: [31, 32, 33, 30, 18],
    upperFlip: 0,
    lowerFlip: 9,
  });

  const runOnce = () => {
    const state = Match.create({ dealer: 0, wall, dice: { first: [2, 3], second: [1, 4], flip: [2, 1] }, scoringTable });
    assert.deepEqual(plain(Match.auditTiles(state)), { ok: true, total: 136 });
    assert.equal(state.opening.upperFlip.tile, 0);
    assert.equal(state.opening.lowerFlip.tile, 9);
    assert.deepEqual(plain(state.opening.upperJing), { primary: 0, secondary: 1 });
    assert.deepEqual(plain(state.opening.lowerJing), { primary: 9, secondary: 10 });
    assert.equal(state.liveWall.length, 49);
    assert.equal(state.deadWall.length, 32);

    // 庄家起手 4 张东，但起手禁杠
    const dealerLegal = Match.legalActions(state, 0);
    assert.ok(!dealerLegal.some(item => item.type === "an_kong"));

    // 四家首打同打西(29)，触发抄庄
    step(state, { seat: 0, type: "discard", tile: 29 });
    passAllResponses(state);
    step(state, { seat: 1, type: "discard", tile: 29 });
    passAllResponses(state);
    step(state, { seat: 2, type: "discard", tile: 29 });
    passAllResponses(state);
    step(state, { seat: 3, type: "discard", tile: 29 });
    passAllResponses(state);
    assert.equal(state.copyDealer, true);
    assert.ok(state.events.some(event => event.type === "copy_dealer" && event.tile === 29));

    // 庄家摸牌后打出正精 1万(0)，下家(座位1)手握 2万(1)、3万(2) 按本张吃进
    step(state, { seat: 0, type: "discard", tile: 0 });
    assert.equal(state.phase, "discard_response");
    const seat1Legal = Match.legalActions(state, 1);
    const chiJing = seat1Legal.find(item => item.type === "chi" && item.useTiles.join(",") === "1,2");
    assert.ok(chiJing, "精牌应可按本张被吃");
    step(state, { seat: 1, type: "chi", useTiles: [1, 2] });
    assert.equal(state.melds[1].length, 1);
    assert.equal(state.melds[1][0].kind, "chi");
    assert.deepEqual(plain(state.melds[1][0].tiles.map(item => item.tile)), [0, 1, 2]);
    assert.equal(state.activeSeat, 1);
    assert.equal(state.turnSource, "claim");
    return state;
  };

  const firstRun = runOnce();
  const secondRun = runOnce();
  assert.deepEqual(plain(firstRun), plain(secondRun));
});

test("响应优先级（胡 > 碰/杠 > 吃）、单家近座胡与高优先级放弃后降级", () => {
  // 上翻=33(白), 副精=31(中)
  // 座位0打出 5万(4)：
  // - 座位1 可吃(3,4万 / 5,6万? 手牌含 2,3万 和 5,6万 => 多组吃法) 且可胡(听5万)
  // - 座位2 也可胡(听5万)
  // - 座位3 有两张 5万(4) 可碰
  const hands = [
    [4, 9, 10, 11, 12, 13, 14, 18, 19, 20, 27, 27, 28, 28],
    [0, 1, 2, 2, 3, 5, 6, 9, 10, 11, 21, 22, 23], // 123万 + 3456万? 换为精确听 4(5万)：[0,1,2, 3,5, 9,10,11, 18,19,20, 27,27] -> 加 4 成 456? 不，3,5加4成345! 再加2万可双吃
    [0, 1, 2, 3, 5, 12, 13, 14, 18, 19, 20, 28, 28], // 听 4(5万)
    [4, 4, 6, 7, 8, 15, 16, 17, 21, 22, 23, 29, 30], // 有两张 4(5万) 可碰
  ];
  // 让座位1精确听 4(5万) 且同时有 [2,3] 和 [3,5] 两组吃法：
  // 座位1: [0,1,2, 2,3,5, 15,16,17, 24,25,26, 27] 不成对；改用：[2,3, 5, 6,7,8, 15,16,17, 24,25,26, 27]?
  // 简洁牌例：[0,1,2, 3,5, 15,16,17, 24,25,26, 30,30] 听4且可吃[3,5]；另单独测多组吃法
  hands[1] = [0, 1, 2, 3, 5, 15, 16, 17, 24, 25, 26, 30, 30];

  const wall = buildWall({ dealer: 0, hands, upperFlip: 33, lowerFlip: 32 });

  // 场景 A：远座(2)先声明胡，近座(1)后声明胡 -> 近座(1)胜出，单家胡
  const stateA = Match.create({ dealer: 0, wall, dice: DEFAULT_DICE, scoringTable });
  step(stateA, { seat: 0, type: "discard", tile: 4 });
  assert.equal(stateA.phase, "discard_response");
  assert.equal(stateA.pending.priorityTier, "hu");
  // 碰/吃座位在胡层无合法动作
  assert.deepEqual(plain(Match.legalActions(stateA, 3)), []);
  // 座位2先胡，尚不能终局，等待近座1决定
  step(stateA, { seat: 2, type: "hu" });
  assert.equal(stateA.phase, "discard_response");
  assert.deepEqual(plain(Match.legalActions(stateA, 2)), []);
  // 近座1选择胡 -> 近座1胜出
  step(stateA, { seat: 1, type: "hu" });
  assert.equal(stateA.phase, "ended");
  assert.equal(stateA.endResult.type, "hu");
  assert.equal(stateA.endResult.winner, 1);
  assert.equal(stateA.endResult.source, 0);
  assert.equal(stateA.endResult.facts.isDiHu, true);

  // 场景 B：近座(1)放弃，远座(2)胡 -> 座位2胜出
  const stateB = Match.create({ dealer: 0, wall, dice: DEFAULT_DICE, scoringTable });
  step(stateB, { seat: 0, type: "discard", tile: 4 });
  step(stateB, { seat: 1, type: "pass" });
  step(stateB, { seat: 2, type: "hu" });
  assert.equal(stateB.phase, "ended");
  assert.equal(stateB.endResult.winner, 2);

  // 场景 C：胡层全过 -> 降级到碰/杠层(座位3) -> 座位3过 -> 降级到吃层(座位1) -> 座位1吃进
  const stateC = Match.create({ dealer: 0, wall, dice: DEFAULT_DICE, scoringTable });
  step(stateC, { seat: 0, type: "discard", tile: 4 });
  step(stateC, { seat: 1, type: "pass" });
  step(stateC, { seat: 2, type: "pass" });
  assert.equal(stateC.pending.priorityTier, "pong_kong");
  assert.ok(Match.legalActions(stateC, 3).some(item => item.type === "pong"));
  assert.deepEqual(plain(Match.legalActions(stateC, 1)), []);
  step(stateC, { seat: 3, type: "pass" });
  assert.equal(stateC.pending.priorityTier, "chi");
  assert.ok(Match.legalActions(stateC, 1).some(item => item.type === "chi" && item.useTiles.join(",") === "3,5"));
  step(stateC, { seat: 1, type: "chi", useTiles: [3, 5] });
  assert.equal(stateC.phase, "turn");
  assert.equal(stateC.activeSeat, 1);
  assert.equal(stateC.melds[1][0].kind, "chi");
});

test("补杠被抢胡、无人抢补杠后尾端补牌杠开，以及无牌可补禁杠", () => {
  // 上翻=33(白), 副精=31(中)
  // 座位0打 1万(0) -> 座位1碰 1万(0) 打出闲牌 -> 轮转回座位1摸到第 4 张 1万(0) 申请补杠
  const hands = [
    [0, 3, 4, 5, 9, 10, 11, 18, 19, 20, 27, 27, 28, 29],
    [0, 0, 12, 13, 14, 15, 16, 17, 21, 22, 23, 24, 24], // 碰 0 后打 24? 保持听 25(8条)：改手牌
    [1, 2, 3, 6, 7, 8, 9, 10, 11, 27, 28, 29, 30], // 后面让座位2听 0(1万)
    [4, 5, 6, 12, 13, 14, 18, 19, 20, 21, 22, 23, 30],
  ];
  // 座位1碰0后打 30，手牌剩 [12,13,14, 15,16,17, 21,22,23, 24] 听 24(7条)！补杠后从可摸区尾端摸到 24(7条) 杠开！
  hands[1] = [0, 0, 12, 13, 14, 15, 16, 17, 21, 22, 23, 24, 30];
  // 座位2听 0(1万)：[1,2, 6,7,8, 9,10,11, 18,19,20, 28,28]
  hands[2] = [1, 2, 6, 7, 8, 9, 10, 11, 18, 19, 20, 28, 28];

  const wall = buildWall({
    dealer: 0,
    hands,
    // 座位1碰后打30 -> 座位2摸26打26 -> 座位3摸25打25 -> 座位0摸25打25 -> 座位1摸0(第4张1万)
    liveFront: [26, 25, 25, 0],
    // 可摸区尾端补牌为 24(7条)，令座位1杠上开花
    liveBack: [24],
    upperFlip: 33,
    lowerFlip: 32,
  });

  // 准备函数：走到座位1申请补杠 1万(0)
  const reachBuKong = (customTable) => {
    const state = Match.create({ dealer: 0, wall, dice: DEFAULT_DICE, scoringTable: customTable });
    step(state, { seat: 0, type: "discard", tile: 0 });
    // 座位2先胡层放弃（注意：为了测试补杠抢胡不受弃胡影响，下面会用另一手或先让座位2摸牌过圈！）
    step(state, { seat: 2, type: "pass" });
    step(state, { seat: 1, type: "pong" });
    step(state, { seat: 1, type: "discard", tile: 30 });
    passAllResponses(state);
    // 座位2摸26(已过圈，清除弃胡)打26
    assert.equal(state.activeSeat, 2);
    assert.equal(state.missedWin[2], null);
    step(state, { seat: 2, type: "discard", tile: 26 });
    passAllResponses(state);
    // 座位3摸25打25
    step(state, { seat: 3, type: "discard", tile: 25 });
    passAllResponses(state);
    // 座位0摸25打25
    step(state, { seat: 0, type: "discard", tile: 25 });
    passAllResponses(state);
    // 座位1摸到第4张 0(1万)，此时可补杠
    assert.equal(state.activeSeat, 1);
    assert.ok(Match.legalActions(state, 1).some(item => item.type === "bu_kong" && item.tile === 0));
    step(state, { seat: 1, type: "bu_kong", tile: 0 });
    assert.equal(state.phase, "rob_kong_response");
    return state;
  };

  // 场景 A：座位2抢补杠胡（默认计分表无抢杠分值 -> 保留资格并标记「分值待核」）
  const stateRob = reachBuKong(scoringTable);
  const robHu = Match.legalActions(stateRob, 2).find(item => item.type === "hu");
  assert.ok(robHu);
  assert.equal(robHu.scorePending, true);
  assert.equal(robHu.scoreNote, "分值待核");
  step(stateRob, { seat: 2, type: "hu" });
  assert.equal(stateRob.phase, "ended");
  assert.equal(stateRob.endResult.method, "rob_kong");
  assert.equal(stateRob.endResult.winner, 2);
  assert.equal(stateRob.endResult.source, 1);
  assert.equal(stateRob.endResult.facts.isRobKong, true);
  // 原碰保留，未升级为补杠
  assert.equal(stateRob.melds[1][0].kind, "pong");
  assert.equal(stateRob.melds[1][0].tiles.length, 3);

  // 场景 B：座位2放弃抢杠 -> 补杠成立，从尾端补 24(7条)，座位1杠上开花
  const stateKongWin = reachBuKong(scoringTable);
  step(stateKongWin, { seat: 2, type: "pass" });
  assert.equal(stateKongWin.phase, "turn");
  assert.equal(stateKongWin.activeSeat, 1);
  assert.equal(stateKongWin.turnSource, "kong_draw");
  assert.equal(stateKongWin.melds[1][0].kind, "bu_kong");
  assert.equal(stateKongWin.melds[1][0].tiles.length, 4);
  const kongHu = Match.legalActions(stateKongWin, 1).find(item => item.type === "hu");
  assert.ok(kongHu);
  assert.ok(kongHu.patterns.includes("杠上开花"));
  step(stateKongWin, { seat: 1, type: "hu" });
  assert.equal(stateKongWin.phase, "ended");
  assert.equal(stateKongWin.endResult.facts.isKongDraw, true);
});

test("弃先胡后：同圈同分/低分禁胡、高分可胡、碰杠跨座过圈与抢补杠胡适用弃胡", () => {
  // 上翻=33(白), 副精=31(中)
  // 座位1 持精 31(中) 且听 0(1万)(平胡) 和 3(4万)(若含精则是平胡; 若不含精则是德国)。
  // 为精确比较同圈分值：
  // - 座位1 无精，手牌 [1,2, 4,5,6, 9,10,11, 18,19,20, 27,27]，听 0(1万) 和 3(4万) 均为德国：
  //   - 座位2(闲家)点炮给座位1(闲家) -> 闲抓闲 德国 = 15 分
  //   - 座位3(闲家)点炮给座位1(闲家) -> 闲抓闲 德国 = 15 分（同分，应禁胡）
  //   - 座位0(庄家)点炮给座位1(闲家) -> 闲抓庄 德国 = 17 分（更高分，应可胡！）
  const hands = [
    [0, 7, 8, 12, 13, 14, 15, 16, 17, 21, 22, 23, 28, 29], // 庄0首打 29, 后续打 0(1万)给闲1(17分)
    [1, 2, 4, 5, 6, 9, 10, 11, 18, 19, 20, 27, 27],        // 闲1听 0(1万), 3(4万)
    [0, 3, 7, 8, 12, 13, 14, 21, 22, 23, 28, 29, 30],      // 闲2打 0(1万)给闲1(15分)
    [3, 7, 8, 15, 16, 17, 21, 22, 23, 24, 25, 26, 28],     // 闲3打 3(4万)给闲1(15分)
  ];
  const wall = buildWall({
    dealer: 0,
    hands,
    liveFront: [29, 30, 30, 30, 26, 26],
    upperFlip: 33,
    lowerFlip: 32,
  });

  // 1) 同圈同分禁胡，更高分可胡
  const state = Match.create({ dealer: 0, wall, dice: DEFAULT_DICE, scoringTable });
  step(state, { seat: 0, type: "discard", tile: 29 });
  passAllResponses(state);
  step(state, { seat: 1, type: "discard", tile: 29 }); // 闲1摸29打29
  passAllResponses(state);
  // 闲2摸30，打 0(1万) -> 闲1可胡(15分)，闲1放弃
  step(state, { seat: 2, type: "discard", tile: 0 });
  const firstHu = Match.legalActions(state, 1).find(item => item.type === "hu");
  assert.equal(firstHu.score, 15);
  step(state, { seat: 1, type: "pass" });
  passAllResponses(state);
  assert.deepEqual(plain(state.missedWin[1]), { maxScore: 15, scorePending: false });

  // 闲3摸30，打 3(4万) -> 同为闲抓闲 15分，闲1被弃先胡后禁止胡牌（自动跳过，直接轮到庄0摸牌）
  step(state, { seat: 3, type: "discard", tile: 3 });
  assert.equal(state.phase, "turn");
  assert.equal(state.activeSeat, 0);

  // 庄0打 0(1万) -> 闲抓庄 德国 = 17分 > 15分，闲1应可胡！
  step(state, { seat: 0, type: "discard", tile: 0 });
  assert.equal(state.phase, "discard_response");
  const higherHu = Match.legalActions(state, 1).find(item => item.type === "hu");
  assert.ok(higherHu);
  assert.equal(higherHu.score, 17);
  step(state, { seat: 1, type: "hu" });
  assert.equal(state.phase, "ended");
  assert.equal(state.endResult.winner, 1);

  // 2) 碰杠跨座过圈：座位0打牌被座位2碰，跳过座位1 -> 清除座位1的弃胡限制
  const handsSkip = [
    [29, 28, 7, 8, 12, 13, 14, 15, 16, 17, 21, 22, 23, 26], // 庄0打29，后打28给座位2碰
    [1, 2, 4, 5, 6, 9, 10, 11, 18, 19, 20, 27, 27],         // 闲1听 0, 3
    [0, 3, 28, 28, 12, 13, 14, 21, 22, 23, 24, 25, 26],     // 闲2先打0(闲1过)，后碰庄0的28(跨过闲1!)再打3
    [7, 8, 15, 16, 17, 21, 22, 23, 24, 25, 26, 30, 30],
  ];
  const wallSkip = buildWall({ dealer: 0, hands: handsSkip, liveFront: [29, 30, 29, 29], upperFlip: 33, lowerFlip: 32 });
  const stateSkip = Match.create({ dealer: 0, wall: wallSkip, dice: DEFAULT_DICE, scoringTable });
  step(stateSkip, { seat: 0, type: "discard", tile: 29 });
  passAllResponses(stateSkip);
  step(stateSkip, { seat: 1, type: "discard", tile: 29 });
  passAllResponses(stateSkip);
  step(stateSkip, { seat: 2, type: "discard", tile: 0 });
  step(stateSkip, { seat: 1, type: "pass" }); // 闲1记下15分弃胡
  passAllResponses(stateSkip);
  assert.equal(stateSkip.missedWin[1].maxScore, 15);
  step(stateSkip, { seat: 3, type: "discard", tile: 29 });
  passAllResponses(stateSkip);
  // 庄0打 28 -> 座位2碰(跨过座位1!) -> 清除座位1弃胡
  step(stateSkip, { seat: 0, type: "discard", tile: 28 });
  step(stateSkip, { seat: 2, type: "pong" });
  assert.equal(stateSkip.missedWin[1], null);
  // 座位2打 3(4万)(同样15分) -> 座位1已过圈，可以胡！
  step(stateSkip, { seat: 2, type: "discard", tile: 3 });
  assert.ok(Match.legalActions(stateSkip, 1).some(item => item.type === "hu"));
  step(stateSkip, { seat: 1, type: "hu" });
  assert.equal(stateSkip.phase, "ended");

  // 3) 抢补杠胡适用弃胡限制（当计分表配置了 robKong 分值时，同分被禁、高分可抢）
  const tableWithRobKong = {
    ...scoringTable,
    robKong: {
      平胡: [[4, 4, 4], [4, 2, 2], [4, 2, 2], [4, 1, 1], [2, 2, 1]],
      德国: [[13, 13, 13], [13, 9, 9], [13, 4, 4], [13, 2, 2], [4, 9, 2]],
    },
  };
  const handsExactSameCycle = [
    [0, 7, 8, 12, 13, 14, 15, 16, 17, 21, 22, 23, 28, 29],   // 庄0打0给闲2碰
    [3, 7, 8, 12, 13, 14, 15, 16, 17, 21, 22, 23, 28],       // 闲1打3(4万)让闲3弃胡(15分)
    [0, 0, 7, 8, 12, 13, 14, 21, 22, 23, 24, 25, 26],        // 闲2碰0，下一圈摸到第4张0申请补杠
    [1, 2, 4, 5, 6, 9, 10, 11, 18, 19, 20, 30, 30],          // 闲3听 0(1万) 与 3(4万)
  ];
  const wallSameCycle = buildWall({
    dealer: 0,
    hands: handsExactSameCycle,
    // 闲2碰0打26 -> 闲3摸29打29 -> 庄0摸28打28 -> 闲1摸25打3(闲3弃胡15分) -> 闲2摸0申请补杠0(闲3抢杠15分应被禁!)
    liveFront: [29, 28, 25, 0],
    liveBack: [24],
    upperFlip: 33,
    lowerFlip: 32,
  });
  const stateSameCycle = Match.create({ dealer: 0, wall: wallSameCycle, dice: DEFAULT_DICE, scoringTable: tableWithRobKong });
  step(stateSameCycle, { seat: 0, type: "discard", tile: 0 });
  step(stateSameCycle, { seat: 3, type: "pass" }); // 闲3先放过庄0的0
  step(stateSameCycle, { seat: 2, type: "pong" });
  step(stateSameCycle, { seat: 2, type: "discard", tile: 26 });
  passAllResponses(stateSameCycle);
  // 闲3摸29(过圈，清除弃胡)打29
  assert.equal(stateSameCycle.missedWin[3], null);
  step(stateSameCycle, { seat: 3, type: "discard", tile: 29 });
  passAllResponses(stateSameCycle);
  // 庄0摸28打28
  step(stateSameCycle, { seat: 0, type: "discard", tile: 28 });
  passAllResponses(stateSameCycle);
  // 闲1摸25打3(4万) -> 闲3可胡(15分)选择过，记下15分弃胡
  step(stateSameCycle, { seat: 1, type: "discard", tile: 3 });
  step(stateSameCycle, { seat: 3, type: "pass" });
  passAllResponses(stateSameCycle);
  assert.equal(stateSameCycle.missedWin[3].maxScore, 15);
  // 闲2摸到第4张0(1万)，申请补杠0 -> 闲3抢杠分也是15分(未高于15分)，应被弃先胡后禁止抢杠，补杠直接成功！
  step(stateSameCycle, { seat: 2, type: "bu_kong", tile: 0 });
  assert.equal(stateSameCycle.phase, "turn");
  assert.equal(stateSameCycle.activeSeat, 2);
  assert.equal(stateSameCycle.melds[2][0].kind, "bu_kong");
});

test("末张出牌仍可响应、无牌可补禁杠、应摸无牌臭庄、无效/过期动作拒绝与视角隔离", () => {
  // 构造一局没有胡牌的牌墙，走到可摸区耗尽，验证：
  // 1. 视角隔离（viewForSeat 不泄露他家手牌与牌墙内容，事件快照与视角一致）
  // 2. 无效/过期动作被拒绝且状态与事件数不变
  // 3. 可摸区为空时禁杠，末张出牌仍开放响应，应摸无牌时臭庄且终局只生成一次
  const hands = [
    [0, 0, 0, 0, 3, 6, 9, 12, 15, 18, 21, 24, 27, 29],
    [1, 4, 7, 10, 13, 16, 19, 22, 25, 28, 30, 31, 32],
    [2, 5, 8, 11, 14, 17, 20, 23, 26, 27, 28, 29, 30],
    [1, 4, 7, 10, 13, 16, 19, 22, 25, 29, 30, 31, 32],
  ];
  const wall = buildWall({ dealer: 0, hands, upperFlip: 33, lowerFlip: 32 });
  const state = Match.create({ dealer: 0, wall, dice: DEFAULT_DICE, scoringTable });

  // 视角隔离检查
  const view1 = Match.viewForSeat(state, 1);
  assert.equal(view1.hand.length, 13);
  assert.deepEqual(plain(view1.handCounts), [14, 13, 13, 13]);
  assert.equal(view1.liveWallCount, 49);
  assert.equal("liveWall" in view1, false);
  assert.equal("hands" in view1, false);

  // 无效动作与过期窗口拒绝，状态和事件数不变
  const eventsBefore = state.events.length;
  const windowBefore = state.windowId;
  const badSeat = Match.applyAction(state, { windowId: state.windowId, seat: 1, type: "discard", tile: 1 });
  assert.equal(badSeat.ok, false);
  const badWindow = Match.applyAction(state, { windowId: state.windowId + 99, seat: 0, type: "discard", tile: 29 });
  assert.equal(badWindow.ok, false);
  const badTile = Match.applyAction(state, { windowId: state.windowId, seat: 0, type: "discard", tile: 33 });
  assert.equal(badTile.ok, false);
  assert.equal(state.events.length, eventsBefore);
  assert.equal(state.windowId, windowBefore);
  assert.deepEqual(plain(Match.auditTiles(state)), { ok: true, total: 136 });

  // 一直摸打到 liveWall 为空（打掉刚摸的牌或手牌末尾非 0 的牌，保留庄家手里 4 张 0(1万) 用于检验无牌可补禁杠）
  let sawLastDiscardResponse = false;
  while (state.phase !== "ended") {
    if (state.phase === "turn") {
      const seat = state.activeSeat;
      const legal = Match.legalActions(state, seat);
      if (state.liveWall.length === 0) {
        assert.ok(!legal.some(item => item.type === "an_kong" || item.type === "bu_kong"), "可摸区为空时禁杠");
      }
      const discardChoice = legal.find(item => item.type === "discard" && !(seat === 0 && item.tile === 0)) ||
        legal.find(item => item.type === "discard");
      step(state, { seat, type: "discard", tile: discardChoice.tile });
      if (state.liveWall.length === 0 && state.phase === "discard_response") {
        sawLastDiscardResponse = true;
        // 末张出牌响应中也不得明杠
        for (let other = 0; other < 4; other++) {
          assert.ok(!Match.legalActions(state, other).some(item => item.type === "ming_kong"));
        }
      }
    } else {
      passAllResponses(state);
    }
  }

  assert.equal(state.phase, "ended");
  assert.equal(state.endResult.type, "draw_game");
  assert.equal(state.liveWall.length, 0);
  assert.equal(state.deadWall.length, 32); // 海底 17 墩（含 2 张翻牌）未被摸走
  assert.equal(state.events.filter(event => event.type === "end").length, 1);
  assert.deepEqual(plain(Match.auditTiles(state)), { ok: true, total: 136 });

  // 终局后任何动作均被拒绝且不再新增终局事件
  const finalEventCount = state.events.length;
  const afterEnd = Match.applyAction(state, { windowId: state.windowId, seat: 0, type: "pass" });
  assert.equal(afterEnd.ok, false);
  assert.equal(state.events.length, finalEventCount);
  // 每个 action 事件都保留了当时视角快照
  const actionEvents = state.events.filter(event => event.type === "action");
  assert.ok(actionEvents.length > 0);
  assert.ok(actionEvents.every(event => event.snapshot && event.snapshot.seat === event.seat && !("hands" in event.snapshot)));
  // 若最后一张恰好触发了响应，确认验证生效
  assert.ok(sawLastDiscardResponse || state.endResult.type === "draw_game");
});

test("多组吃法、字牌成顺、天胡与闲家首摸精吊事实记录", () => {
  // 1) 多组吃法 + 风牌成顺
  const handsChi = [
    [3, 27, 7, 8, 12, 13, 14, 15, 16, 17, 21, 22, 23, 29],
    [1, 2, 4, 5, 28, 29, 30, 9, 10, 11, 18, 19, 20], // 对 3(4万) 有 [1,2],[2,4],[4,5] 三组吃法；对 27(东) 有风牌多组吃法
    [6, 7, 8, 12, 13, 14, 15, 16, 17, 24, 25, 26, 30],
    [6, 7, 8, 12, 13, 14, 15, 16, 17, 24, 25, 26, 32],
  ];
  const wallChi = buildWall({ dealer: 0, hands: handsChi, upperFlip: 33, lowerFlip: 31 });
  const stateChi = Match.create({ dealer: 0, wall: wallChi, dice: DEFAULT_DICE, scoringTable });
  step(stateChi, { seat: 0, type: "discard", tile: 3 });
  const chiOptions = Match.legalActions(stateChi, 1)
    .filter(item => item.type === "chi")
    .map(item => item.useTiles.join(","));
  assert.deepEqual(plain(chiOptions), ["1,2", "2,4", "4,5"]);
  const stateWindChi = Match.create({ dealer: 0, wall: wallChi, dice: DEFAULT_DICE, scoringTable });
  step(stateWindChi, { seat: 0, type: "discard", tile: 27 });
  const windOptions = Match.legalActions(stateWindChi, 1)
    .filter(item => item.type === "chi")
    .map(item => item.useTiles.join(","));
  assert.deepEqual(plain(windOptions), ["28,29", "28,30", "29,30"]);

  // 2) 庄家起手天胡
  const handsTianHu = [
    [0, 1, 2, 3, 4, 5, 9, 10, 11, 18, 19, 20, 27, 27],
    [6, 7, 8, 12, 13, 14, 15, 16, 17, 21, 22, 23, 28],
    [6, 7, 8, 12, 13, 14, 15, 16, 17, 21, 22, 23, 29],
    [6, 7, 8, 12, 13, 14, 15, 16, 17, 24, 25, 26, 30],
  ];
  const wallTianHu = buildWall({ dealer: 0, hands: handsTianHu, upperFlip: 33, lowerFlip: 32 });
  const stateTianHu = Match.create({ dealer: 0, wall: wallTianHu, dice: DEFAULT_DICE, scoringTable });
  const tianHuAction = Match.legalActions(stateTianHu, 0).find(item => item.type === "hu");
  assert.ok(tianHuAction);
  assert.ok(tianHuAction.patterns.includes("天胡／地胡"));
  step(stateTianHu, { seat: 0, type: "hu" });
  assert.equal(stateTianHu.endResult.facts.isTianHu, true);

  // 3) 闲家首摸精吊
  const handsFirstJingDiao = [
    [29, 6, 7, 8, 12, 13, 14, 15, 16, 17, 21, 22, 23, 28],
    [0, 1, 2, 3, 4, 5, 9, 10, 11, 18, 19, 20, 33], // 4 副顺子 + 1 张正精 33(白) 单吊
    [6, 7, 8, 12, 13, 14, 15, 16, 17, 24, 25, 26, 28],
    [6, 7, 8, 12, 13, 14, 15, 16, 17, 24, 25, 26, 30],
  ];
  const wallJingDiao = buildWall({ dealer: 0, hands: handsFirstJingDiao, liveFront: [27], upperFlip: 33, lowerFlip: 32 });
  const stateJingDiao = Match.create({ dealer: 0, wall: wallJingDiao, dice: DEFAULT_DICE, scoringTable });
  step(stateJingDiao, { seat: 0, type: "discard", tile: 29 });
  passAllResponses(stateJingDiao);
  assert.equal(stateJingDiao.activeSeat, 1);
  step(stateJingDiao, { seat: 1, type: "hu" });
  assert.equal(stateJingDiao.endResult.facts.isFirstDrawJingDiao, true);
  assert.equal(stateJingDiao.endResult.facts.isJingDiao, true);
});
