const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const { runInNewContext } = require("node:vm");

const source = readFileSync(join(__dirname, "../src/engine.js"), "utf8");
const { analyzeHand } = runInNewContext(source + "\nMahjong");
const analyze = (hand, jing) => JSON.parse(JSON.stringify(analyzeHand(hand, jing)));
const melds = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]; // 123456789 万、123 筒
const east = 27;
const jing = 16; // 八筒正精、九筒副精
const scattered = [0, 1, 4, 7, 9, 11, 15, 18, 21, 26, 27, 31, 33];

test("13 张听口含正副精，翻出的正精不计为可摸", () => {
  assert.deepEqual(analyze([...melds, east], jing), {
    kind: "waits",
    waits: [
      { tile: jing, copies: 3, types: ["基本胡"] },
      { tile: 17, copies: 4, types: ["基本胡"] },
      { tile: east, copies: 3, types: ["基本胡"] },
    ],
    total: 10,
  });
  const allJingKnown = analyze([...melds.slice(0, 9), jing, jing, jing, east], jing);
  assert.equal(allJingKnown.kind, "waits");
  assert.ok(allJingKnown.waits.some(wait => wait.tile === east));
  assert.ok(!allJingKnown.waits.some(wait => wait.tile === jing));
});

test("14 张已胡也返回舍牌结果，打出的牌不会重新计入余张", () => {
  const result = analyze([...melds, east, east], jing);
  assert.equal(result.kind, "discards");
  assert.deepEqual(result.types, ["基本胡"]);
  const afterDiscard = result.discards.filter(option => option.discard === east);
  assert.equal(afterDiscard.length, 1);
  assert.deepEqual(afterDiscard[0].waits.find(wait => wait.tile === east),
    { tile: east, copies: 2, types: ["基本胡"] });
});

test("14 张不能胡时按余张排序，余张相同的舍牌按牌号排序", () => {
  const result = analyze([...melds, east, 28], jing);
  assert.deepEqual(result.types, []);
  assert.deepEqual(result.discards.slice(0, 2).map(({ discard, total }) => [discard, total]),
    [[east, 10], [28, 10]]);
  assert.ok(result.discards[2].total < 10);
});

test("没有可听牌时，13 张返回空听口，14 张的所有舍牌余张为 0", () => {
  assert.deepEqual(analyze(scattered, 13), { kind: "waits", waits: [], total: 0 });
  const result = analyze([...scattered, 32], 13);
  assert.deepEqual(result.types, []);
  assert.equal(result.discards.length, 14);
  assert.ok(result.discards.every(option => option.total === 0 && option.waits.length === 0));
});

test("非法牌数、牌号和手牌加翻牌的第五张都返回错误", () => {
  const valid = [...melds, east];
  const cases = [
    [valid, null, { code: "missing-jing" }],
    [valid, 34, { code: "invalid-jing" }],
    [melds, jing, { code: "hand-size", count: 12 }],
    [[...melds, east, 28, 29], jing, { code: "hand-size", count: 15 }],
    [[...melds, -1], jing, { code: "invalid-tile" }],
    [[...melds.slice(0, 9), jing, jing, jing, jing], jing, { code: "tile-limit", tile: jing }],
    [[...melds.slice(0, 8), east, east, east, east, east], jing, { code: "tile-limit", tile: east }],
  ];
  for (const [hand, indicator, issue] of cases) {
    assert.deepEqual(analyze(hand, indicator), { kind: "invalid", issue });
  }
  assert.equal(analyze(valid, 0).kind, "waits");
});
