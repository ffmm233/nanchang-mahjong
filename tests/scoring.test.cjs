const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const { runInNewContext } = require("node:vm");

const root = join(__dirname, "..");
const read = name => readFileSync(join(root, name), "utf8");
const html = read("dist/index.html");
const table = JSON.parse(/id="scoring-data">([^<]+)<\/script>/.exec(html)[1]);
const { Mahjong, RoundScoring, questions } = runInNewContext(
  ["engine", "scoring", "questions"].map(name => read(`src/${name}.js`)).join("\n") +
  "\n({ Mahjong, RoundScoring, questions })"
);

function settle(round) {
  return JSON.parse(JSON.stringify(RoundScoring.settle(round, table)));
}

function checkTotals(round, expected) {
  const score = settle(round);
  assert.equal(score.ok, true, score.issues?.join("，"));
  assert.deepEqual(score.totals, expected);
  assert.equal(score.totals.reduce((sum, value) => sum + value, 0), 0);
  const transfers = [0, 0, 0, 0];
  for (const { from, to, points } of score.transfers) {
    assert.notEqual(from, to);
    assert(points > 0);
    transfers[from] -= points;
    transfers[to] += points;
  }
  assert.deepEqual(transfers, expected);
  return score.transfers;
}

test("点炮与自摸按庄闲角色映射计分表的五列", () => {
  for (const [winner, method, source, expected] of [
    [0, "draw", undefined, [12, -4, -4, -4]],
    [2, "draw", undefined, [-4, -2, 8, -2]],
    [0, "discard", 3, [8, -2, -2, -4]],
    [2, "discard", 0, [-4, -1, 6, -1]],
    [2, "discard", 3, [-2, -1, 5, -2]]
  ]) {
    checkTotals({ dealer: 0, win: { winner, method, source, pattern: "平胡" } }, expected);
  }
  checkTotals({ dealer: 3, win: { winner: 0, method: "discard", source: 2, pattern: "德国" } },
    [15, -2, -9, -4]);
  checkTotals({ dealer: 1, win: { winner: 1, method: "special", pattern: "天胡／地胡" } },
    [-20, 60, -20, -20]);
});

test("开局下精从已知下正精、下副精和四家起手牌计数", () => {
  const hands = [
    [1, 2, 4, 6, 7, 11, 11, 12, 14, 17, 19, 21, 24, 27],
    [1, 3, 3, 5, 7, 9, 11, 14, 16, 19, 22, 25, 28],
    [2, 4, 5, 6, 9, 12, 13, 17, 20, 21, 24, 26, 29],
    [1, 4, 5, 7, 10, 13, 15, 16, 19, 20, 23, 25, 30]
  ];
  const transfers = checkTotals(
    { dealer: 0, openingJing: { hands, primary: 11, secondary: 12, upperFlip: 8 } },
    [27, -5, -9, -13]
  );
  assert(transfers.every(entry => entry.stage === "opening"));
  assert.deepEqual(transfers.filter(entry => entry.to === 0).map(entry => entry.points), [10, 10, 10]);
});

test("5 分冲关只收一次，其他家的精分照常收，抄庄单独结算", () => {
  const transfers = checkTotals({ dealer: 0, closingJing: [2, 5, 0, 0] }, [-4, 28, -12, -12]);
  assert.equal(transfers.length, 6);
  assert(transfers.filter(entry => entry.to === 1).every(entry => entry.points === 10));
  assert(transfers.filter(entry => entry.to === 0).every(entry => entry.points === 2));
  const copyDealer = checkTotals({ dealer: 2, copyDealer: true }, [5, 5, -15, 5]);
  assert(copyDealer.every(entry => entry.stage === "play" && entry.reason === "抄庄"));
});

test("上下精各自判定冲关，11 和 12 分沿用计分表", () => {
  const transfers = checkTotals(
    { dealer: 0, openingJing: [3, 1, 0, 0], closingJing: [4, 1, 0, 0] },
    [19, -1, -9, -9]
  );
  assert(!transfers.some(entry => entry.reason.includes("冲关")));
  const normal = checkTotals({ dealer: 0, closingJing: [1, 12, 0, 0] }, [-105, 323, -109, -109]);
  assert(normal.filter(entry => entry.to === 1).every(entry => entry.points === 108));
  checkTotals({ dealer: 0, closingJing: [0, 12, 0, 0] }, [-216, 648, -216, -216]);
  checkTotals({ dealer: 0, closingJing: [0, 11, 0, 0] }, [-176, 528, -176, -176]);
});

test("大七对为四组刻子加一对将", () => {
  const naturalHand = [0, 0, 0, 1, 1, 1, 2, 2, 12, 12, 12, 23, 23, 23];
  const oldExample = [0, 0, 0, 0, 1, 1, 2, 2, 12, 12, 13, 13, 23, 23];
  assert(RoundScoring.isBigSevenPairs(naturalHand));
  assert(!RoundScoring.isBigSevenPairs(oldExample));
  checkTotals({ dealer: 0, win: { winner: 1, method: "draw", pattern: "德国大七对", naturalHand } },
    [-37, 79, -21, -21]);
  assert.equal(settle({
    dealer: 0, win: { winner: 1, method: "draw", pattern: "大七对", naturalHand: oldExample }
  }).ok, false);
});

test("资料缺失、空白表项和待核规则返回原因", () => {
  for (const [round, message] of [
    [{ closingJing: [1, 2, 3, 4] }, "庄家"],
    [{ dealer: 0 }, "至少一个"],
    [{ dealer: 0, closingJing: [13, 0, 0, 0] }, "0 至 12"],
    [{ dealer: 0, openingJing: { primary: 11 } }, "起手牌"],
    [{ dealer: 0, win: { winner: 1, method: "discard", pattern: "平胡" } }, "点炮"],
    [{ dealer: 0, win: { winner: 1, method: "draw", source: 2, pattern: "平胡" } }, "自摸"],
    [{ dealer: 0, win: { winner: 1, method: "discard", source: 2, pattern: "精吊" } }, "没有"],
    [{ dealer: 0, win: { winner: 1, method: "special", pattern: "假胡" } }, "没有特殊胡"],
    [{ dealer: 0, win: { winner: 1, method: "robKong", source: 2, pattern: "平胡" } }, "胡牌方式"]
  ]) {
    const score = settle(round);
    assert.equal(score.ok, false);
    assert(score.issues.some(issue => issue.includes(message)));
    assert.equal(score.totals, undefined);
  }
});

test("三道计分示例的假设能胡，结算与手算一致", () => {
  assert.equal(questions.length, 16);
  const expected = [[44, -8, -16, -20], [37, -11, -13, -13], [21, -11, -3, -7]];
  const scored = questions.filter(question => question.scoring);
  assert.equal(scored.length, expected.length);
  scored.forEach(({ hand, jing, scoring }, index) => {
    const { discard, draw, dealer, pattern, openingJing, otherJing } = scoring;
    const option = Mahjong.analyze(hand, jing).find(result => result.discard === discard);
    const wait = option.waits.find(entry => entry.tile === draw);
    assert(wait.types.includes(pattern === "小七对" ? "七对" : "基本胡"));
    const counts = Mahjong.countTiles(hand);
    counts[discard]--;
    counts[draw]++;
    const closingJing = [counts[jing] * 2 + counts[Mahjong.nextJing(jing)], ...otherJing];
    checkTotals({
      dealer, openingJing, closingJing, win: { winner: 0, method: "draw", pattern }
    }, expected[index]);
  });
});

test("回头一笑独立结算，支持 0 至 12 分且不与本把下精合并冲关", () => {
  // 回头一笑 3 分 + 下精 3 分：各自独立霸王精（3×2=6），不合并为 6 分冲关
  const separated = checkTotals(
    { dealer: 0, lookbackJing: [3, 0, 0, 0], openingJing: [3, 0, 0, 0] },
    [36, -12, -12, -12]
  );
  assert(separated.some(entry => entry.stage === "lookback" && entry.reason.includes("回头一笑")));
  assert(separated.some(entry => entry.stage === "opening" && entry.reason.includes("下精")));
  assert(!separated.some(entry => entry.reason.includes("冲关")));

  // 上一把上精可在本把起手出现全部 4 正 4 副（12 精分），支持霸王冲关
  const maxLookback = checkTotals(
    { dealer: 2, lookbackJing: [0, 12, 0, 0] },
    [-216, 648, -216, -216]
  );
  assert(maxLookback.every(entry => entry.stage === "lookback" && entry.reason.includes("霸王冲关")));
});
