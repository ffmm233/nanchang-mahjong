const { createHash } = require("node:crypto");
const { readFileSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const { runInNewContext } = require("node:vm");

const root = join(__dirname, "..");
const inputFiles = ["src/engine.js", "src/questions.js", "scripts/generate-practice.cjs"];
const read = path => readFileSync(join(root, path), "utf8");
const { Mahjong, advancedQuestions } = runInNewContext(
  inputFiles.slice(0, 2).map(read).join("\n") + "\n({ Mahjong, advancedQuestions })"
);
const tileIds = Mahjong.labels.map((_, tile) => tile);
const solutionPath = join(root, "src/practice-solutions.json");

function withoutTile(hand, tile) {
  const rest = hand.slice();
  rest.splice(rest.indexOf(tile), 1);
  return rest;
}

function solve(question) {
  const { hand, jing, goal } = question;
  const opening = Mahjong.analyzeHand(hand, jing);
  if (opening.kind !== "discards" || opening.types.length || opening.discards[0].total) {
    throw new Error(`${question.id} 必须是合法且不能直接胡牌或舍牌即听的手牌`);
  }
  if (goal !== "entry" && goal !== "build") throw new Error(`${question.id} 的练习目标无效`);

  const known = Mahjong.countTiles(hand);
  known[jing]++;
  const second = Mahjong.nextJing(jing);
  // Prefer natural tiles in the shown example. The availability calculation includes every draw.
  const exampleDrawOrder = [...tileIds.filter(tile => tile !== jing && tile !== second), jing, second];
  const meldMemo = new Map();
  const winMemo = new Map();
  const pathMemo = new Map();
  const handKey = hand => Mahjong.countTiles(hand).join("");

  function canWin(hand) {
    const key = handKey(hand);
    if (!winMemo.has(key)) {
      winMemo.set(key, Mahjong.winningTypes(hand, jing, meldMemo).length > 0);
    }
    return winMemo.get(key);
  }

  function afterDraw(hand, draw, turnsLeft) {
    const drawn = [...hand, draw];
    // The initial discard and all drawn tiles remain known in later turns.
    known[draw]++;
    let path = null;
    for (const discard of new Set(drawn)) {
      const next = pathToListening(withoutTile(drawn, discard), turnsLeft);
      if (next) {
        path = { turns: [[draw, discard], ...next.turns], wait: next.wait };
        break;
      }
    }
    known[draw]--;
    return path;
  }

  function pathToListening(hand, turnsLeft) {
    const key = `${turnsLeft}|${handKey(hand)}|${known.join("")}`;
    if (pathMemo.has(key)) return pathMemo.get(key);
    let path = null;
    for (const draw of exampleDrawOrder) {
      if (known[draw] >= 4) continue;
      if (turnsLeft === 0) {
        if (canWin([...hand, draw])) {
          path = { turns: [], wait: draw };
          break;
        }
      } else {
        path = afterDraw(hand, draw, turnsLeft - 1);
        if (path) break;
      }
    }
    pathMemo.set(key, path);
    return path;
  }

  const options = [];
  for (const discard of new Set(hand)) {
    const rest = withoutTile(hand, discard);
    if (goal === "build" && pathToListening(rest, 1)) {
      throw new Error(`${question.id} 打${Mahjong.labels[discard]}后只需一次摸打即可入听`);
    }
    const effective = [];
    for (const tile of tileIds) {
      const copies = 4 - known[tile];
      if (copies <= 0) continue;
      const path = afterDraw(rest, tile, goal === "build" ? 1 : 0);
      if (path) effective.push({ tile, copies, ...path });
    }
    options.push({ discard, effective, total: effective.reduce((sum, item) => sum + item.copies, 0) });
  }
  options.sort((a, b) => b.total - a.total || a.discard - b.discard);
  if (!options[0].total) throw new Error(`${question.id} 没有满足目标的舍牌`);
  return options;
}

const inputs = Object.fromEntries(inputFiles.map(path => [
  path, createHash("sha256").update(read(path)).digest("hex"),
]));
const lines = [];
for (const question of advancedQuestions) {
  const options = solve(question);
  console.log(`${question.id} ${question.topic} · ${options[0].total} 张`);
  lines.push(`    ${JSON.stringify(question.id)}: ${JSON.stringify(options)}`);
}
const output = `{\n  "inputs": ${JSON.stringify(inputs)},\n  "byQuestion": {\n${lines.join(",\n")}\n  }\n}\n`;
if (process.argv.includes("--check")) {
  if (readFileSync(solutionPath, "utf8") !== output) throw new Error("专项答案需要重新生成");
} else {
  writeFileSync(solutionPath, output);
}
