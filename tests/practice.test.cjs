const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const { runInNewContext } = require("node:vm");

const read = path => readFileSync(join(__dirname, "..", path), "utf8");
const { Mahjong, questions, advancedQuestions, practiceTopics } = runInNewContext(
  read("src/engine.js") + "\n" + read("src/questions.js") +
  "\n({ Mahjong, questions, advancedQuestions, practiceTopics })"
);
const { byQuestion } = JSON.parse(read("src/practice-solutions.json"));
const allQuestions = [...questions, ...advancedQuestions];
const tileIds = Mahjong.labels.map((_, index) => index);

function cut(hand, tile) {
  const copy = [...hand];
  const index = copy.indexOf(tile);
  assert.notEqual(index, -1, "只能打手里已有的牌");
  copy.splice(index, 1);
  return copy;
}

test("常规题序、固定题号和首批七个专题的题量", () => {
  assert.deepEqual(Array.from(questions, question => question.id), [
    "q01", "q02", "q03", "q04", "q05", "q06", "q07", "q08",
    "q09", "q10", "q11", "q12", "q13", "q14", "q15", "q16",
  ]);
  assert.equal(new Set(allQuestions.map(question => question.id)).size, 24);
  assert.deepEqual(Object.fromEntries(practiceTopics.map(topic => [
    topic.id, allQuestions.filter(question => question.category === topic.id).length,
  ])), { jing: 3, pairs: 2, thirteen: 4, waits: 4, honors: 3, entry: 4, build: 4 });
  assert.deepEqual(Object.keys(byQuestion), Array.from(advancedQuestions, question => question.id));
});

test("八道新题的每张有效牌都有合法摸打路径和可用听口", () => {
  for (const { id, hand, jing, goal } of advancedQuestions) {
    const options = byQuestion[id];
    const known = Mahjong.countTiles(hand);
    known[jing]++;
    assert.deepEqual(options.map(option => option.discard).sort((a, b) => a - b),
      [...new Set(hand)].sort((a, b) => a - b), id);
    assert.ok(options[0].total > 0, id);
    for (const [index, option] of options.entries()) {
      if (index) assert.ok(options[index - 1].total >= option.total, id);
      const draws = new Set();
      let copies = 0;
      for (const item of option.effective) {
        assert.ok(!draws.has(item.tile), id);
        draws.add(item.tile);
        assert.equal(item.copies, 4 - known[item.tile], id);
        assert.ok(item.copies > 0, id);
        copies += item.copies;
        assert.equal(item.turns.length, goal === "entry" ? 1 : 2, id);
        assert.equal(item.turns[0][0], item.tile, id);
        const seen = [...known];
        let rest = cut(hand, option.discard);
        for (const [draw, discard] of item.turns) {
          assert.ok(seen[draw] < 4, id);
          seen[draw]++;
          rest = cut([...rest, draw], discard);
        }
        assert.ok(seen[item.wait] < 4, id);
        assert.ok(Mahjong.winningTypes([...rest, item.wait], jing).length, id);
      }
      assert.equal(option.total, copies, id);
    }
  }
});

test("入听和做牌题没有更短的入听路径", () => {
  for (const { id, hand, jing, goal } of advancedQuestions) {
    assert.equal(Mahjong.analyze(hand, jing)[0].total, 0, id);
    if (goal !== "build") continue;
    const known = Mahjong.countTiles(hand);
    known[jing]++;
    const memo = new Map();
    const firstDraws = tileIds.filter(draw => known[draw] < 4);
    for (const discard of new Set(hand)) {
      const rest = cut(hand, discard);
      for (const draw of firstDraws) {
        const drawn = [...rest, draw];
        for (const drop of new Set(drawn)) {
          const next = cut(drawn, drop);
          const canListen = tileIds.some(wait => known[wait] + Number(wait === draw) < 4 &&
            Mahjong.winningTypes([...next, wait], jing, memo).length);
          assert.ok(!canListen, `${id} 打${discard}、摸${draw}、打${drop}`);
        }
      }
    }
  }
});

test("确认稿牌例的余张、做牌题并列最佳以及构建产物", () => {
  const total = (id, tile) => byQuestion[id].find(option => option.discard === tile).total;
  assert.deepEqual([total("q17", 33), total("q17", 23)], [31, 21]);
  assert.deepEqual([total("q21", 33), total("q21", 23)], [44, 28]);
  assert.deepEqual(byQuestion.q21.filter(option => option.total === 44).map(option => option.discard), [9, 33]);
  const html = read("dist/index.html");
  const bundled = /id="practice-solutions">([^<]+)<\/script>/.exec(html);
  assert.ok(bundled);
  assert.deepEqual(JSON.parse(bundled[1]), byQuestion);
});
