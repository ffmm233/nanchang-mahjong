const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { runInNewContext } = require("node:vm");

const read = name => readFileSync(join(__dirname, "..", name), "utf8");
const { Academy: school, Mahjong: game } = runInNewContext(
  ["engine", "match-review", "academy"].map(name => read("src/" + name + ".js")).join("\n") +
  "\n({ Academy, Mahjong })"
);
const lesson = id => school.lessons.find(item => item.id === id);

test("六阶段课程题号唯一，牌例可渲染，每题有唯一概念答案和解析", () => {
  assert.equal(school.stages.length, 6);
  school.stages.forEach((_, i) => assert.equal(school.lessons.filter(l => l.stage === i).length, 2));
  assert.equal(school.catalog.size, 42);
  for (const item of school.lessons) {
    assert.ok(item.questions.length >= 2);
    for (const [example, title, note] of item.examples) {
      assert.ok(title && note && school.tiles(example).length);
    }
    for (const q of item.questions) {
      assert.equal(school.catalog.get(q.id), q);
      assert.ok(school.tiles(q.example).length && q.why && q.prompt);
      assert.equal(q.choices.filter((_, i) => school.correct(q, i)).length, 1);
      assert.equal(new Set(q.choices).size, q.choices.length);
    }
  }
  assert.match(lesson("line").questions[1].why, /振听/);
  assert.throws(() => school.tiles("0筒"));
});

test("试搭不跨花色，遍历所有数牌组合，补成顺子的牌与穷举一致", () => {
  for (let a = 0; a < 27; a++) {
    assert.equal(school.shape(a, a).type, "对子");
    for (let b = a + 1; b < 27; b++) {
      const valid = [];
      for (let c = 0; c < 27; c++) {
        const [x, y, z] = [a, b, c].sort((i, j) => i - j);
        if (x % 9 < 7 && x + 1 === y && y + 1 === z) valid.push(c);
      }
      assert.deepEqual(Array.from(school.shape(b, a)?.outs ?? []), valid);
    }
  }
});

test("三组筋线只列两面，不把一四七误读成任意两张都能同听", () => {
  for (let tile = 0; tile < 27; tile++) {
    const pairs = school.lines(tile);
    assert.equal(pairs.length, tile % 9 >= 3 && tile % 9 <= 5 ? 2 : 1);
    for (const pair of pairs) {
      assert.equal(pair.outs[1] - pair.outs[0], 3);
      assert.ok(pair.outs.includes(tile));
      assert.equal(Math.floor(pair.outs[0] / 9), Math.floor(pair.outs[1] / 9));
    }
  }
  assert.deepEqual(Array.from(school.lines(3), p => p.start), [1, 4]);
});

test("14 道整手拆搭逐张核对，向听优先、并列接受、扣牌无重复", () => {
  const expected = [
    ["9万", 27], ["12万", 48], ["15万 89条", 31], ["1万", 31], ["5万", 31],
    ["9筒 5条", 26], ["89筒 37条", 38], ["19条", 70], ["1条", 79], ["1万", 72],
    ["69万", 31], ["7条", 40], ["东", 56], ["1条", 73],
  ];
  assert.equal(school.drills.length, expected.length);
  school.drills.forEach((q, i) => {
    assert.equal(school.catalog.get(q.id), q);
    assert.ok(lesson(q.lesson) && q.why);
    assert.equal(q.hand.length, 14);
    const known = game.countTiles([...q.hand, ...q.river, q.jing]);
    assert.ok(known.every(n => n <= 4));
    const { table } = school.analyze(q);
    const [best, total] = expected[i];
    assert.ok(table.minShanten >= 2);
    assert.equal(table.bestTotal, total, q.id);
    assert.deepEqual(Array.from(table.bestDiscards, o => o.discard), Array.from(school.tiles(best)));
    assert.equal(table.discards.length, new Set(q.hand).size);
    for (const o of table.discards) {
      assert.equal(school.correct(q, o.discard), school.tiles(best).includes(o.discard));
      assert.equal(o.total, o.advances.reduce((n, t) => n + t.copies, 0));
      assert.equal(o.advances.length, new Set(o.advances.map(t => t.tile)).size);
      for (const t of o.advances) assert.equal(t.copies, 4 - known[t.tile]);
    }
  });
});

test("同手换牌河或换精会改变推荐，退向不能只比余张", () => {
  const qs = school.drills;
  for (const [a, b] of [[8, 9], [1, 11]]) {
    assert.deepEqual(qs[a].hand, qs[b].hand);
    assert.equal(school.analyze(qs[b]).diverged, true);
  }
  assert.deepEqual(qs[7].hand, qs[12].hand);
  assert.notEqual(qs[7].jing, qs[12].jing);
  const [first, ...others] = school.analyze(qs[0]).table.discards;
  const worse = others.find(o => o.total > first.total);
  assert.match(school.comparison(first, worse), /距离/);
  const [keep, cut] = school.analyze(qs[3]).table.discards;
  assert.match(school.comparison(keep, cut), /4万.*4张.*2万.*1张/);
  assert.equal(school.localReason(qs[3].hand, keep, cut, 33).lesson, "split");
  assert.equal(school.localReason(qs[3].hand, keep, cut, 3), null);
});

test("离线单文件内联学堂、题库、课程入口与复盘接口", () => {
  const html = read("dist/index.html");
  for (const name of ["academy", "academy-ui", "app"]) assert.ok(html.includes(read("src/" + name + ".js")));
  assert.match(html, /id="show-academy"/);
  assert.match(html, /id="academy-view"/);
  assert.match(html, /id="practice-coach"/);
});

test("速查词条、拆搭题与随堂题都能回到实际课程，题号互不覆盖", () => {
  const terms = new Set();
  for (const [term, meaning, id] of school.glossary) {
    assert.ok(lesson(id) && meaning.length > 0);
    assert.ok(!terms.has(term));
    terms.add(term);
  }
  assert.ok(terms.has("筋线／筋牌") && terms.has("嵌张／坎张"));
  for (const q of school.catalog.values()) {
    assert.ok(lesson(q.lesson));
    assert.match(q.id, /^(split|school)-/);
  }
});

test("所有整手方案两两对照，讲解有合法舍牌，且不改变原题", () => {
  for (const q of school.drills) {
    const original = JSON.stringify(q);
    const options = school.analyze(q).table.discards;
    for (const a of options) {
      for (const b of options) {
        if (a === b) continue;
        const text = school.comparison(a, b);
        assert.ok(text && !/NaN|undefined/.test(text));
        const reason = school.localReason(q.hand, a, b, q.jing);
        if (reason) {
          assert.equal(a.shanten, b.shanten);
          assert.ok(lesson(reason.lesson));
          assert.ok(reason.text.includes(game.labels[a.discard]) && reason.text.includes(game.labels[b.discard]));
        }
      }
    }
    assert.equal(JSON.stringify(q), original);
  }
});
