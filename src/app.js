const $ = selector => document.querySelector(selector);
const progressKey = "nanchang-mahjong-practice-1";
const activeRoundKey = "nanchang-mahjong-active-round-1";
const mistakesKey = "nanchang-mahjong-mistakes-1";
const ruleKey = "nanchang-mahjong-rules-1";
const baseRules = JSON.parse($("#rules-data").textContent);
const scoringData = JSON.parse($("#scoring-data").textContent);
const practiceSolutions = JSON.parse($("#practice-solutions").textContent);
const { labels, nextJing } = Mahjong;
const allQuestions = [...questions, ...advancedQuestions];
const questionsById = new Map(allQuestions.map(question => [question.id, question]));
const regularRound = {
  id: "regular", label: "常规练习",
  description: "从这手牌里选一张打出，看看能听哪些牌。", questions,
};
const rounds = [regularRound, ...practiceTopics.map(topic => ({
  ...topic, questions: allQuestions.filter(question => question.category === topic.id),
}))];
const practiceGoals = {
  entry: {
    label: "摸牌入听", prompt: "打哪张，下一摸更容易听牌？",
    effective: "入听牌", empty: "没有能入听的牌",
  },
  build: {
    label: "上牌做牌", prompt: "打哪张，做牌进张更多？",
    effective: "进张牌", empty: "没有能缩短距离的进张",
  },
};

function storageGet(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function storageSet(key, value) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}
function roundProgressKey(round) {
  return round === regularRound ? progressKey : `nanchang-mahjong-topic-${round.id}-1`;
}

function readProgress(round) {
  try {
    const saved = JSON.parse(storageGet(roundProgressKey(round)));
    const items = round.questions;
    if (!saved || !Array.isArray(saved.answers) || !Number.isInteger(saved.position)) return;
    if (saved.answers.length > items.length || saved.position < 0 || saved.position > saved.answers.length) return;
    if (!saved.answers.every((tile, index) => items[index].hand.includes(tile))) return;
    if (round !== regularRound && (!Array.isArray(saved.questionIds) ||
        saved.questionIds.length !== items.length ||
        !items.every((question, index) => question.id === saved.questionIds[index]))) return;
    return { position: saved.position, answers: saved.answers };
  } catch {
    return undefined;
  }
}

const progressByRound = new Map();
function loadRoundProgress(round) {
  if (!progressByRound.has(round.id)) {
    progressByRound.set(round.id, readProgress(round) ?? { position: 0, answers: [] });
  }
  return progressByRound.get(round.id);
}

const savedRoundId = storageGet(activeRoundKey);
let activeRound = rounds.find(round => round.id === savedRoundId) ?? regularRound;
let practice = loadRoundProgress(activeRound);

function saveProgress() {
  progressByRound.set(activeRound.id, practice);
  const saved = { ...practice };
  if (activeRound !== regularRound) saved.questionIds = activeRound.questions.map(question => question.id);
  storageSet(roundProgressKey(activeRound), JSON.stringify(saved));
}

let selection = -1;
const analytics = new Map();
function analysesFor(question) {
  if (!analytics.has(question.id)) {
    const results = question.goal ? practiceSolutions[question.id] : Mahjong.analyze(question.hand, question.jing);
    analytics.set(question.id, results);
  }
  return analytics.get(question.id);
}

function isBestDiscard(option, best) {
  return option.total > 0 && option.total === best.total;
}

function answerIsCorrect(question, tile) {
  const options = analysesFor(question);
  return isBestDiscard(options.find(option => option.discard === tile), options[0]);
}

const mistakeIds = new Set();
let historyImported = false;
let mistakeStorageError = false;
let retry = null;

function parseLocalRecord(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function showMistakeStorageNotice() {
  const notice = $("#mistakes-storage");
  notice.hidden = !mistakeStorageError;
  notice.textContent = mistakeStorageError ? "浏览器无法保存错题本。本页仍可重练，刷新后可能丢失本次更改。" : "";
}

function saveMistakes() {
  mistakeStorageError = !storageSet(mistakesKey, JSON.stringify({
    historyImported, questionIds: [...mistakeIds],
  }));
  showMistakeStorageNotice();
}

function loadMistakes() {
  try {
    const saved = parseLocalRecord(localStorage.getItem(mistakesKey));
    if (Array.isArray(saved?.questionIds)) {
      for (const id of saved.questionIds) {
        if (typeof id === "string" && id.trim()) mistakeIds.add(id);
      }
      historyImported = saved.historyImported === true;
    }
    if (historyImported) return;

    for (const round of rounds) {
      const previous = parseLocalRecord(localStorage.getItem(roundProgressKey(round)));
      if (!Array.isArray(previous?.answers)) continue;
      const ids = round === regularRound ? round.questions.map(question => question.id) : previous.questionIds;
      if (!Array.isArray(ids)) continue;
      for (const [index, tile] of previous.answers.entries()) {
        const question = questionsById.get(ids[index]);
        if (question?.hand.includes(tile) && !answerIsCorrect(question, tile)) mistakeIds.add(question.id);
      }
    }
    historyImported = true;
    saveMistakes();
  } catch {
    mistakeStorageError = true;
    showMistakeStorageNotice();
  }
}

function updateMistakes(question, correct, reviewing = false) {
  if (!correct) mistakeIds.add(question.id);
  else if (reviewing) mistakeIds.delete(question.id);
  else return;
  saveMistakes();
}

function showView(view) {
  $("#practice-view").hidden = view !== "practice";
  $("#analysis-view").hidden = view !== "analysis";
  $("#mistakes-view").hidden = view !== "mistakes";
  $("#match-view").hidden = view !== "match";
  const tab = view === "practice" && retry ? "mistakes" : view;
  for (const name of ["practice", "analysis", "mistakes", "match"]) {
    $(`#show-${name}`).setAttribute("aria-pressed", String(name === tab));
  }
  if (view === "match") {
    onEnterMatchView();
  } else {
    clearMatchTimer();
  }
}

function showPractice() {
  if (retry) {
    retry = null;
    renderQuestion();
  }
  showView("practice");
}

function showMistakes() {
  if (retry) {
    retry = null;
    renderQuestion();
  }
  const list = $("#mistakes-list");
  list.replaceChildren();
  const size = [...mistakeIds].filter(id => questionsById.has(id)).length;
  $("#mistakes-count").textContent = `待重练 ${size} 题`;
  $("#mistakes-empty").hidden = mistakeIds.size !== 0;
  for (const id of mistakeIds) {
    const question = questionsById.get(id);
    const item = element("li", "mistake-item");
    const text = element("div");
    if (!question) {
      text.append(element("h2", null, "这道题暂时无法重练"),
        element("p", null, "当前题库中找不到这道题。"));
      item.append(text);
    } else {
      const topic = rounds.find(round => round.id === question.category);
      const subtitle = topic ? `${topic.label} · 第 ${topic.questions.indexOf(question) + 1} 题` : "出牌练习";
      text.append(element("h2", null, question.topic), element("p", null, subtitle));
      const button = element("button", "quiet-button", "重练");
      button.type = "button";
      button.setAttribute("aria-label", `重练${question.topic}（${subtitle}）`);
      button.addEventListener("click", () => {
        retry = { question, answer: undefined };
        renderQuestion();
        showView("practice");
        $("#retry-title").focus();
      });
      item.append(text, button);
    }
    list.append(item);
  }
  showView("mistakes");
  $("#mistakes-title").focus();
}

function element(tag, className, content) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content !== undefined) node.textContent = content;
  return node;
}

const rankCharacters = "一二三四五六七八九";
const pipPositions = [
  [], [[2,2]], [[1,1],[3,3]], [[1,1],[2,2],[3,3]],
  [[1,1],[1,3],[3,1],[3,3]], [[1,1],[1,3],[2,2],[3,1],[3,3]],
  [[1,1],[1,3],[2,1],[2,3],[3,1],[3,3]],
  [[1,1],[1,2],[1,3],[2,1],[2,3],[3,1],[3,3]],
  [[1,1],[1,2],[1,3],[2,1],[2,3],[3,1],[3,2],[3,3]],
  [[1,1],[1,2],[1,3],[2,1],[2,2],[2,3],[3,1],[3,2],[3,3]],
];

function tileFace(tile, options = {}) {
  const sizeClass = options.button ? "" : (options.size ? ` ${options.size}` : " small");
  const node = element(options.button ? "button" : "span", `tile${sizeClass}`);
  if (options.button) {
    node.type = "button";
    node.setAttribute("aria-pressed", "false");
    node.setAttribute("aria-label", labels[tile] + (options.jing ? `（${options.jing}精）` : ""));
  } else {
    node.setAttribute("role", "img");
    node.setAttribute("aria-label", labels[tile] + (options.jing ? `（${options.jing}精）` : ""));
  }
  const rank = tile % 9 + 1;
  const face = element("span", tile >= 9 && tile < 27 ? "face pip-face" : "face");
  face.setAttribute("aria-hidden", "true");
  if (tile < 9) {
    face.append(element("span", "rank", rankCharacters[rank - 1]), element("span", "suit", "萬"));
  } else if (tile < 27) {
    for (const [row, column] of pipPositions[rank]) {
      const pip = element("span", "pip");
      if (tile >= 18) pip.classList.add("bamboo");
      if (rank === 1) {
        pip.classList.add("solo", "red");
      } else {
        pip.style.gridRow = row;
        pip.style.gridColumn = column;
        if (row === 2 && column === 2) pip.classList.add("red");
        else if (row === 1 && tile < 18) pip.classList.add("green");
      }
      face.append(pip);
    }
  } else {
    const color = { 31: " honor-red", 32: " honor-green", 33: " honor-white" }[tile] ?? "";
    face.append(element("span", "honor" + color, labels[tile]));
  }
  node.append(face);
  if (options.jing) {
    const tag = element("span", options.jing === "正" ? "jing-tag" : "jing-tag secondary", options.jing);
    tag.setAttribute("aria-hidden", "true");
    node.append(tag);
  }
  return node;
}

function showProgress() {
  const length = activeRound.questions.length;
  $("#progress-text").textContent = `${practice.answers.length} / ${length}`;
  $("#progress").max = length;
  $("#progress").value = practice.answers.length;
}

function initPracticePicker() {
  const picker = $("#topic-picker");
  const options = $("#topic-options");
  const buttons = rounds.map(round => {
    const button = element("button", "quiet-button topic-choice");
    button.type = "button";
    button.dataset.round = round.id;
    button.append(element("span", null, round.label), element("small", null, `${round.questions.length} 题`));
    button.addEventListener("click", () => {
      if (round !== activeRound) {
        activeRound = round;
        practice = loadRoundProgress(round);
        storageSet(activeRoundKey, round.id);
        renderQuestion();
      }
      picker.open = false;
      picker.querySelector("summary").focus({ preventScroll: true });
    });
    return button;
  });
  options.replaceChildren(...buttons);
}

function renderQuestion() {
  $("#practice-intro").hidden = Boolean(retry);
  $("#topic-picker").hidden = Boolean(retry);
  $("#retry-intro").hidden = !retry;
  if (retry) {
    $("#practice").hidden = false;
    $("#finished").hidden = true;
    renderHandQuestion(retry.question, retry.answer, retry.question.topic);
    return;
  }

  const items = activeRound.questions;
  $("#page-title").textContent = activeRound === regularRound ? "出牌练习" : "专项练习";
  $("#practice-description").textContent = activeRound.description;
  $("#topic-current").textContent = activeRound.label;
  for (const button of $("#topic-options").children) {
    button.setAttribute("aria-pressed", String(button.dataset.round === activeRound.id));
  }
  showProgress();
  const finished = practice.position === items.length;
  $("#practice").hidden = finished;
  $("#finished").hidden = !finished;
  if (finished) {
    const matches = practice.answers.filter((tile, index) => answerIsCorrect(items[index], tile)).length;
    $("#finished-title").textContent = activeRound === regularRound
      ? `练完 ${items.length} 道出牌题`
      : `练完 ${items.length} 道${activeRound.label}题`;
    $("#finished-summary").textContent = `${matches} 题选到了余张最多的打法。`;
    return;
  }
  renderHandQuestion(items[practice.position], practice.answers[practice.position], `第 ${practice.position + 1} 题`);
}

function renderHandQuestion(question, answer, title) {
  const { hand, jing, goal } = question;
  $("#question-number").textContent = title;
  $("#practice-prompt").textContent = practiceGoals[goal]?.prompt ?? "这手打哪张？";
  const rack = $("#jing-rack");
  rack.replaceChildren(...[[jing, "正精"], [nextJing(jing), "副精"]].map(([tile, role]) => {
    const group = element("div", "jing-item");
    group.append(element("span", null, role), tileFace(tile));
    return group;
  }));
  selection = -1;
  const answered = answer !== undefined;
  if (answered) selection = hand.indexOf(answer);
  $("#hand").replaceChildren(...hand.map((tile, index) => {
    const button = tileFace(tile, { button: true, jing: tile === jing ? "正" : tile === nextJing(jing) ? "副" : "" });
    button.disabled = answered;
    button.setAttribute("aria-pressed", String(index === selection));
    button.addEventListener("click", () => {
      selection = selection === index ? -1 : index;
      for (const [tileIndex, child] of [...$("#hand").children].entries()) {
        child.setAttribute("aria-pressed", String(tileIndex === selection));
      }
      $("#submit").disabled = selection === -1;
      $("#selection-text").textContent = selection === -1
        ? "点一张牌选中，再确认出牌。"
        : `准备打出 ${labels[hand[selection]]}`;
    });
    return button;
  }));
  $("#submit").disabled = true;
  $("#submit").hidden = answered;
  $("#selection-text").textContent = answered ? `已打出 ${labels[hand[selection]]}` : "点一张牌选中，再确认出牌。";
  $("#result").hidden = !answered;
  if (answered) renderResult(question, answer);
}

function waitChip(wait) {
  const chip = element("span", "wait-chip");
  const typeText = wait.types?.join("、");
  if (typeText) chip.title = typeText;
  const count = `${labels[wait.tile]}，最多 ${wait.copies} 张`;
  chip.setAttribute("aria-label", typeText ? `${count}，可成${typeText}` : count);
  chip.append(element("span", null, labels[wait.tile]), element("b", null, `×${wait.copies}`));
  return chip;
}

function followUpText(option, jing) {
  const isNatural = item => item.tile !== jing && item.tile !== nextJing(jing);
  const example = option.effective.find(item => isNatural(item) && item.copies === 4)
    ?? option.effective.find(isNatural) ?? option.effective[0];
  const turns = example.turns.map(([draw, discard], index) =>
    `${index ? "再摸" : "摸"} ${labels[draw]} → 打 ${labels[discard]}`);
  return `例如 ${[...turns, `听 ${labels[example.wait]}`].join(" → ")}`;
}

function comparison(title, option, question) {
  const section = element("section", "comparison");
  const heading = element("h3", "comparison-title", title);
  const goal = practiceGoals[question.goal];
  const tiles = option.effective ?? option.waits;
  const kind = goal?.effective ?? "听";
  heading.append(element("span", null, option.total
    ? `${kind} ${tiles.length} 种 · 最多 ${option.total} 张`
    : goal?.empty ?? "下一摸不能胡"));
  section.append(heading);
  if (tiles.length) {
    const waits = element("div", "waits");
    waits.append(...tiles.map(waitChip));
    section.append(waits);
    if (goal) {
      section.append(element("p", "follow-up-path", followUpText(option, question.jing)));
    } else {
      const types = [...new Set(tiles.flatMap(wait => wait.types))];
      section.append(element("p", "small-print", `可成${types.join("、")}`));
    }
  }
  return section;
}

function renderScoringExample(question, analyses) {
  const section = $("#score-example");
  const example = question.scoring;
  section.hidden = true;
  if (!example) return;

  const { discard, draw, pattern, dealer, openingJing, otherJing } = example;
  const wait = analyses.find(option => option.discard === discard)?.waits.find(tile => tile.tile === draw);
  const expectedType = pattern === "平胡" ? "基本胡" : pattern === "小七对" ? "七对" : pattern;
  if (!wait?.types.includes(expectedType)) return;

  const counts = Mahjong.countTiles(question.hand);
  counts[discard]--;
  counts[draw]++;
  const { jing } = question;
  const closingJing = [2 * counts[jing] + counts[nextJing(jing)], ...otherJing];
  const score = RoundScoring.settle({
    dealer, openingJing, closingJing, win: { winner: 0, method: "draw", pattern }
  }, scoringData);
  if (!score.ok) return;

  const players = ["A", "B", "C", "D"].map((name, seat) => {
    if (seat === 0) return seat === dealer ? "A（你、庄家）" : "A（你）";
    return seat === dealer ? `${name}（庄家）` : name;
  });
  const jingSummary = (title, points) =>
    `${title} ${points.map((point, seat) => `${"ABCD"[seat]} ${point}`).join("、")}`;
  const conditions = openingJing ? [jingSummary("开局下精", openingJing)] : [];
  conditions.push(jingSummary("终局上精", closingJing));
  $("#score-scenario").textContent =
    `假设你打出${labels[discard]}，下一摸${labels[draw]}自摸${pattern}。本例计入以下精分。 ${conditions.join("。")}。`;

  renderScoreTotals($("#score-totals"), score.totals, players);
  renderScoreTransfers($("#score-transfers"), score.transfers, players);
  $("#score-details").open = false;
  section.hidden = false;
}

function formatSignedPoints(value) {
  return value > 0 ? `+${value}` : String(value).replace("-", "−");
}

function renderScoreTotals(container, totals, players) {
  container.replaceChildren(...totals.map((value, seat) => {
    const item = element("div");
    item.append(element("dt", null, players[seat]), element("dd", null, formatSignedPoints(value)));
    return item;
  }));
}

function renderScoreTransfers(container, transfers, players) {
  const groups = [];
  for (const [stage, title] of [["opening", "开局"], ["play", "牌局中"], ["closing", "终局"]]) {
    const entries = transfers.filter(transfer => transfer.stage === stage);
    if (!entries.length) continue;
    const group = element("section", "score-stage");
    const list = element("ul");
    list.append(...entries.map(({ reason, from, to, points }) => {
      const item = element("li");
      item.append(element("span", null, reason), element("strong", null, `${players[from]} 付 ${players[to]} ${points} 分`));
      return item;
    }));
    group.append(element("h4", null, title), list);
    groups.push(group);
  }
  if (!groups.length) {
    container.replaceChildren(element("p", "small-print", "本局暂无收付明细。"));
    return;
  }
  container.replaceChildren(...groups);
}

function renderResult(question, tile) {
  const goal = practiceGoals[question.goal];
  const all = analysesFor(question);
  const chosen = all.find(option => option.discard === tile);
  const best = all[0];
  const tied = all.filter(option => isBestDiscard(option, best));
  const correct = isBestDiscard(chosen, best);
  $("#result-topic").textContent = goal ? `${goal.label} · ${question.topic}` : question.topic;
  $("#result-title").textContent = correct ? `打 ${labels[chosen.discard]}，余张最多` : `推荐打 ${labels[best.discard]}`;
  let summary;
  if (correct && tied.length > 1) {
    summary = `并列打法有 ${tied.map(option => labels[option.discard]).join("、")}。`;
  } else if (correct) {
    summary = goal
      ? `下一摸有 ${best.effective.length} 种${goal.effective}，最多 ${best.total} 张。`
      : `下一摸有 ${best.waits.length} 种牌能胡。`;
  } else if (goal || chosen.total) {
    summary = `打 ${labels[best.discard]} 比打 ${labels[chosen.discard]} 最多多 ${best.total - chosen.total} 张${goal?.effective ?? "可胡牌"}。`;
  } else {
    summary = `打 ${labels[chosen.discard]} 后还没听牌。打 ${labels[best.discard]} 后下一摸就有机会胡。`;
  }
  if (!correct && tied.length > 1) {
    summary += `并列最多的打法有 ${tied.map(option => labels[option.discard]).join("、")}。`;
  }
  $("#result-summary").textContent = summary;
  const note = $("#mistakes-result-note");
  note.hidden = !retry && (correct || !mistakeIds.has(question.id));
  note.textContent = correct ? "已从错题本移出。" : retry ? "这道题仍在错题本里。" : "已记入错题本。";
  const columns = [comparison(`你打的 · ${labels[chosen.discard]}`, chosen, question)];
  if (!correct) columns.push(comparison(`推荐 · ${labels[best.discard]}`, best, question));
  $("#comparisons").replaceChildren(...columns);
  $("#result-tip").hidden = !question.tip;
  $("#result-tip").textContent = question.tip ?? "";
  const details = $("#all-discards");
  details.parentElement.open = false;
  details.replaceChildren(...all.map(option => {
    const row = element("div", "discard-row");
    const names = (option.effective ?? option.waits).map(wait => `${labels[wait.tile]}×${wait.copies}`).join("、");
    row.append(element("strong", null, labels[option.discard]), element("span", null, `${option.total} 张`),
      element("span", null, names || (goal?.empty ?? "未听牌")));
    return row;
  }));
  renderScoringExample(question, all);
  $("#next").firstChild.textContent = retry ? "返回错题本 "
    : practice.position + 1 === activeRound.questions.length ? "查看结果 " : "下一题 ";
}

$("#submit").addEventListener("click", () => {
  if (selection < 0) return;
  if (retry ? retry.answer !== undefined : practice.answers.length !== practice.position) return;
  const question = retry?.question ?? activeRound.questions[practice.position];
  const tile = question.hand[selection];
  updateMistakes(question, answerIsCorrect(question, tile), Boolean(retry));
  if (retry) {
    retry.answer = tile;
  } else {
    practice.answers.push(tile);
    saveProgress();
  }
  renderQuestion();
  $("#result-title").focus({ preventScroll: true });
  $("#result").scrollIntoView({ block: "nearest" });
});
$("#next").addEventListener("click", () => {
  if (retry) {
    showMistakes();
    return;
  }
  practice.position++;
  saveProgress();
  renderQuestion();
  if (practice.position === activeRound.questions.length) {
    $("#finished-title").focus();
  } else {
    $("#hand").firstElementChild.focus({ preventScroll: true });
    $("#practice").scrollIntoView({ block: "nearest" });
  }
});
$("#restart").addEventListener("click", () => {
  practice = { position: 0, answers: [] };
  saveProgress();
  renderQuestion();
  $("#hand").firstElementChild.focus();
});

function analysisWaitList(waits) {
  const list = element("ul", "analysis-waits");
  for (const { tile, copies, types } of waits) {
    const row = element("li");
    row.append(element("strong", null, labels[tile]), element("span", null, `最多 ${copies} 张`),
      element("span", null, types.join("、")));
    list.append(row);
  }
  return list;
}

function analysisDiscardList(discards) {
  const list = element("div", "analysis-discards");
  const best = discards[0].total;
  const tied = best > 0 && discards.filter(option => option.total === best).length > 1;
  for (const [index, { discard, waits, total }] of discards.entries()) {
    const title = `打 ${labels[discard]}`;
    if (!total) {
      const row = element("div", "analysis-discard");
      row.append(element("strong", null, title), element("span", "discard-meta", "未听牌"));
      list.append(row);
      continue;
    }
    const row = element("details", "analysis-discard");
    row.open = index === 0;
    const summary = element("summary");
    summary.append(element("strong", null, title),
      element("span", "discard-meta", `听 ${waits.length} 种 · 最多 ${total} 张`));
    if (total === best) summary.append(element("span", "discard-best", tied ? "并列最多" : "余张最多"));
    row.append(summary, analysisWaitList(waits));
    list.append(row);
  }
  return list;
}

function initHandAnalysis() {
  const hand = [];
  let jing = null;
  const picker = $("#analysis-tiles");
  const handRack = $("#analysis-hand");
  const jingSelect = $("#analysis-jing");
  const source = $("#analysis-source");
  const error = $("#analysis-error");
  const result = $("#analysis-result");
  const resultTitle = $("#analysis-result-title");
  const resultSummary = $("#analysis-result-summary");
  const resultDetail = $("#analysis-result-detail");

  function setError(message = "") {
    error.textContent = message;
    error.hidden = !message;
    if (message) result.hidden = true;
  }

  function tileLimitMessage(tile) {
    return tile === jing
      ? `${labels[tile]}是翻开的正精，手牌最多留 3 张。请移除多余的牌或更换正精。`
      : `手牌里的${labels[tile]}最多 4 张。`;
  }

  function renderHand() {
    $("#analysis-count").textContent = `${hand.length} 张`;
    $("#analysis-empty").hidden = hand.length !== 0;
    const second = jing === null ? null : nextJing(jing);
    $("#analysis-next-jing").textContent = `副精：${second === null ? "—" : labels[second]}`;
    handRack.replaceChildren(...hand.map((tile, index) => {
      const role = tile === jing ? "正" : tile === second ? "副" : "";
      const button = tileFace(tile, { button: true, jing: role });
      button.removeAttribute("aria-pressed");
      button.setAttribute("aria-label", `移除${labels[tile]}${role ? `（${role}精）` : ""}`);
      button.addEventListener("click", () => {
        hand.splice(index, 1);
        updateInput();
        (handRack.children[index] ?? handRack.lastElementChild ?? picker.firstElementChild).focus({ preventScroll: true });
      });
      return button;
    }));
  }

  function updateInput() {
    source.hidden = true;
    result.hidden = true;
    const conflict = jing !== null && Mahjong.countTiles(hand)[jing] > 3;
    setError(conflict ? tileLimitMessage(jing) : "");
    renderHand();
  }

  function addTile(tile) {
    const limit = tile === jing ? 3 : 4;
    if (Mahjong.countTiles(hand)[tile] >= limit) {
      setError(tileLimitMessage(tile));
      return;
    }
    if (hand.length >= 14) {
      setError("手牌最多 14 张。请先移除一张再添加。");
      return;
    }
    hand.push(tile);
    hand.sort((a, b) => a - b);
    updateInput();
  }

  const suitButtons = [];
  for (const [index, name] of [...Mahjong.suits, "字牌"].entries()) {
    const tiles = Array.from({ length: index === 3 ? 7 : 9 }, (_, rank) => index * 9 + rank);
    const options = element("optgroup");
    options.label = name;
    options.append(...tiles.map(tile => {
      const option = element("option", null, labels[tile]);
      option.value = tile;
      return option;
    }));
    jingSelect.append(options);

    const button = element("button", "quiet-button", name);
    button.type = "button";
    button.setAttribute("aria-controls", "analysis-tiles");
    button.addEventListener("click", () => {
      for (const tab of suitButtons) tab.setAttribute("aria-pressed", String(tab === button));
      picker.replaceChildren(...tiles.map(tile => {
        const tileButton = tileFace(tile, { button: true });
        tileButton.removeAttribute("aria-pressed");
        tileButton.setAttribute("aria-label", `添加${labels[tile]}`);
        tileButton.addEventListener("click", () => addTile(tile));
        return tileButton;
      }));
    });
    suitButtons.push(button);
    $("#analysis-suits").append(button);
  }
  suitButtons[0].click();
  jingSelect.addEventListener("change", () => {
    jing = jingSelect.value === "" ? null : Number(jingSelect.value);
    updateInput();
  });
  $("#analysis-clear").addEventListener("click", () => {
    hand.length = 0;
    jing = null;
    jingSelect.value = "";
    suitButtons[0].click();
    updateInput();
  });
  function openHand(tiles, jingTile, sourceText) {
    hand.splice(0, hand.length, ...[...tiles].sort((a, b) => a - b));
    jing = jingTile;
    jingSelect.value = String(jing);
    updateInput();
    source.textContent = sourceText || "";
    source.hidden = !sourceText;
    showView("analysis");
    $("#analysis-title").focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
  $("#analyze-question").addEventListener("click", () => {
    const question = retry?.question ?? activeRound.questions[practice.position];
    if (!question) return;
    const round = activeRound === regularRound ? "" : `${activeRound.label} · `;
    const label = retry ? `已带入错题 · ${question.topic}` : `已带入${round}第 ${practice.position + 1} 题`;
    openHand(question.hand, question.jing, label);
  });

  $("#analysis-form").addEventListener("submit", event => {
    event.preventDefault();
    const analysis = Mahjong.analyzeHand(hand, jing);
    if (analysis.kind === "invalid") {
      const { code, count, tile } = analysis.issue;
      const messages = {
        "missing-jing": "请先选择翻开的正精。",
        "invalid-jing": "请选择有效的正精牌。",
        "hand-size": `当前有 ${count} 张手牌，请录入 13 或 14 张。`,
        "invalid-tile": "手牌中有无效牌，请重新选牌。",
      };
      setError(code === "tile-limit" ? tileLimitMessage(tile) : messages[code]);
      if (code === "missing-jing" || code === "invalid-jing") jingSelect.focus();
      return;
    }

    setError();
    resultDetail.replaceChildren();
    if (analysis.kind === "waits") {
      resultTitle.textContent = analysis.total ? "已听牌" : "未听牌";
      resultSummary.textContent = analysis.total
        ? `听 ${analysis.waits.length} 种 · 最多 ${analysis.total} 张`
        : "按已知牌计算，下一摸没有可胡的牌。";
      if (analysis.total) resultDetail.append(analysisWaitList(analysis.waits));
    } else {
      const canWin = analysis.types.length > 0;
      resultTitle.textContent = canWin ? "可胡" : "当前不能胡";
      resultSummary.textContent = canWin ? analysis.types.join("、")
        : analysis.discards[0].total ? "按余张上限比较各个舍牌选项。" : "没有任何舍牌能让这手牌听牌。";
      const list = analysisDiscardList(analysis.discards);
      if (canWin) {
        const details = element("details", "all-discards");
        details.append(element("summary", null, "查看舍牌分析"), list);
        resultDetail.append(details);
      } else {
        resultDetail.append(list);
      }
    }
    result.hidden = false;
    resultTitle.focus({ preventScroll: true });
    result.scrollIntoView({ block: "nearest" });
  });
  return { openHand };
}

const handAnalysis = initHandAnalysis();

let draft = storageGet(ruleKey);
let viewingDraft = false;
let editing = false;
const dialog = $("#rules-dialog");
function inlineMarkdown(node, line) {
  const tokens = line.split(/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\((?:https?:\/\/|assets\/)[^\s)]+\))/g);
  for (const token of tokens) {
    const link = /^\[([^\]]+)\]\(((?:https?:\/\/|assets\/)[^\s)]+)\)$/.exec(token);
    if (link?.[2].startsWith("assets/")) {
      node.append(`${link[1]}（见项目文档）`);
    } else if (link) {
      const anchor = element("a", null, link[1]);
      anchor.href = link[2];
      anchor.target = "_blank";
      anchor.rel = "noreferrer";
      node.append(anchor);
    } else if (token.startsWith("**") && token.endsWith("**")) {
      node.append(element("strong", null, token.slice(2, -2)));
    } else if (token.startsWith("`") && token.endsWith("`")) {
      node.append(element("code", null, token.slice(1, -1)));
    } else {
      node.append(token);
    }
  }
}

function markdownCells(line) {
  if (!line?.startsWith("|") || !line.endsWith("|")) return [];
  return line.slice(1, -1).split("|").map(cell => cell.trim());
}

function appendRulesTable(preview, lines, index) {
  const headers = markdownCells(lines[index]);
  const dividers = markdownCells(lines[index + 1]);
  if (!headers.length || dividers.length !== headers.length ||
      !dividers.every(cell => /^:?-{3,}:?$/.test(cell))) return index;

  const table = element("table", "rules-table");
  const header = table.createTHead().insertRow();
  for (const title of headers) {
    const cell = element("th");
    cell.scope = "col";
    inlineMarkdown(cell, title);
    header.append(cell);
  }
  const body = table.createTBody();
  while (index + 2 < lines.length) {
    const cells = markdownCells(lines[index + 2]);
    if (cells.length !== headers.length) break;
    const row = body.insertRow();
    for (const content of cells) inlineMarkdown(row.insertCell(), content);
    index++;
  }
  const wrapper = element("div", "rules-table-wrap");
  wrapper.tabIndex = 0;
  wrapper.setAttribute("role", "region");
  wrapper.setAttribute("aria-label", headers.join("、"));
  wrapper.append(table);
  preview.append(wrapper);
  return index + 1;
}

function displayedRules() {
  return viewingDraft ? (draft ?? baseRules) : baseRules;
}

function renderRules() {
  const preview = $("#rule-preview");
  preview.replaceChildren();
  let list;
  const lines = displayedRules().split(/\r?\n/).map(line => line.trim());
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    if (line.startsWith("- ")) {
      if (!list) {
        list = element("ul");
        preview.append(list);
      }
      const item = element("li");
      inlineMarkdown(item, line.slice(2));
      list.append(item);
      continue;
    }
    list = undefined;
    if (!line) continue;
    if (line.startsWith("|")) {
      const end = appendRulesTable(preview, lines, index);
      if (end > index) {
        index = end;
        continue;
      }
    }
    const heading = /^#{1,6}\s+/.exec(line);
    const tag = heading ? `h${Math.min(heading[0].trim().length + 1, 6)}` : "p";
    const block = element(tag);
    inlineMarkdown(block, heading ? line.slice(heading[0].length) : line);
    preview.append(block);
  }
}
function setRuleMode(mode) {
  editing = mode;
  $("#rule-preview").hidden = editing;
  $("#rule-edit").hidden = !editing;
  $("#cancel-rules").hidden = !editing;
  $("#toggle-rules-version").hidden = editing || draft === null;
  $("#toggle-rules-version").textContent = viewingDraft ? "查看正式规则" : "查看本地草稿";
  $("#edit-rules").textContent = editing ? "保存草稿" : draft === null ? "编辑文档" : "编辑草稿";
  $("#rule-status").textContent = editing
    ? "修改会保存为当前浏览器的规则草稿。"
    : viewingDraft ? "正在查看本地草稿。" : "正在查看正式规则。";
  if (editing) {
    $("#rule-editor").value = draft ?? baseRules;
    $("#rule-editor").focus();
  } else {
    renderRules();
  }
}
$("#open-rules").addEventListener("click", () => {
  viewingDraft = false;
  setRuleMode(false);
  dialog.showModal();
  dialog.scrollTop = 0;
});
$("#close-rules").addEventListener("click", () => dialog.close());
$("#edit-rules").addEventListener("click", () => {
  if (!editing) {
    setRuleMode(true);
    return;
  }
  draft = $("#rule-editor").value;
  const saved = storageSet(ruleKey, draft);
  viewingDraft = true;
  setRuleMode(false);
  $("#rule-status").textContent = saved ? "已保存规则草稿。" : "草稿已保留在本页。请导出文档以便下次使用。";
});
$("#toggle-rules-version").addEventListener("click", () => {
  viewingDraft = !viewingDraft;
  setRuleMode(false);
  dialog.scrollTop = 0;
});
$("#cancel-rules").addEventListener("click", () => setRuleMode(false));
$("#download-rules").addEventListener("click", () => {
  const blob = new Blob([editing ? $("#rule-editor").value : displayedRules()], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = element("a");
  link.href = url;
  link.download = "南昌麻将规则.md";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

const MATCH_SEAT_NAMES = ["你", "下家", "对家", "上家"];
const MATCH_MELD_LABELS = {
  chi: "吃",
  pong: "碰",
  ming_kong: "明杠",
  an_kong: "暗杠",
  bu_kong: "补杠",
};
const MATCH_AI_DELAY_MS = 400;

const matchSession = {
  token: 0,
  state: null,
  seed: null,
  openingSettlement: null,
  finalSettlement: null,
  review: null,
  reviewIndex: 0,
  endTab: "settlement",
  liveHintEnabled: true,
  liveHintCache: null,
  selectedTileId: null,
  notice: "",
  latestDiscard: null,
  timerId: null,
};

function clearMatchTimer() {
  if (matchSession.timerId !== null) {
    clearTimeout(matchSession.timerId);
    matchSession.timerId = null;
  }
}

function matchSeatLabel(seat, dealer) {
  const name = MATCH_SEAT_NAMES[seat] ?? `座位 ${seat + 1}`;
  return seat === dealer ? `${name}（庄）` : name;
}

function jingRoleOf(tile, jingPair) {
  if (tile === jingPair.primary) return "正";
  if (tile === jingPair.secondary) return "副";
  return "";
}

function describeMatchAction(seat, action) {
  const actor = MATCH_SEAT_NAMES[seat];
  if (action.type === "discard") return `${actor}打出 ${labels[action.tile]}`;
  if (action.type === "pong") return `${actor}碰 ${labels[action.tile]}`;
  if (action.type === "ming_kong") return `${actor}明杠 ${labels[action.tile]}`;
  if (action.type === "an_kong") return `${actor}暗杠 ${labels[action.tile]}`;
  if (action.type === "bu_kong") return `${actor}补杠 ${labels[action.tile]}`;
  if (action.type === "chi") return `${actor}吃 ${action.sequence.map(tile => labels[tile]).join("·")}`;
  if (action.type === "hu") {
    if (action.method === "draw") return `${actor}自摸胡牌`;
    if (action.method === "rob_kong") return `${actor}抢杠胡 ${labels[action.tile]}`;
    return `${actor}胡 ${labels[action.tile]}`;
  }
  return "";
}

function startNewMatch() {
  clearMatchTimer();
  matchSession.token++;
  const dealerMode = $("#match-dealer-mode").value;
  const created = MatchPlay.createMatch({
    dealerMode,
    scoringTable: scoringData,
  });
  matchSession.state = created.state;
  matchSession.seed = created.seed;
  matchSession.openingSettlement = MatchPlay.settleOpening(created.state, scoringData);
  matchSession.finalSettlement = null;
  matchSession.review = null;
  matchSession.reviewIndex = 0;
  matchSession.endTab = "settlement";
  matchSession.liveHintCache = null;
  matchSession.selectedTileId = null;
  matchSession.latestDiscard = null;
  matchSession.notice = `已开局，${matchSeatLabel(created.state.dealer, created.state.dealer)}先行。`;
  $("#match-opening-box").open = false;
  renderMatch();
  scheduleMatchStep();
}

function ensureMatchEndedArtifacts(state) {
  if (!state || state.phase !== "ended") return;
  if (!matchSession.finalSettlement) {
    matchSession.finalSettlement = MatchPlay.settleMatch(state, scoringData);
  }
  if (!matchSession.review) {
    matchSession.review = MatchReview.buildReview(state, {
      seed: matchSession.seed,
      scoringTable: scoringData,
    });
    matchSession.reviewIndex = 0;
    matchSession.endTab = "settlement";
  }
}

function onEnterMatchView() {
  if (!matchSession.state) {
    startNewMatch();
    return;
  }
  renderMatch();
  scheduleMatchStep();
}

function applyMatchMove(seat, action) {
  const state = matchSession.state;
  if (!state || state.phase === "ended") return;
  const previousDiscards = state.discards.map(river => river.length);
  const result = Match.applyAction(state, action);
  if (!result.ok) {
    matchSession.notice = result.reason || "当前无法执行该操作。";
    renderMatch();
    return;
  }
  const text = describeMatchAction(seat, action);
  if (text) matchSession.notice = text;
  if (action.type === "discard") {
    matchSession.latestDiscard = { seat, tile: action.tile };
  } else if (action.type !== "pass") {
    matchSession.latestDiscard = null;
  } else {
    for (let idx = 0; idx < 4; idx++) {
      if (state.discards[idx].length > previousDiscards[idx]) {
        const settledTile = state.discards[idx][state.discards[idx].length - 1];
        matchSession.latestDiscard = { seat: idx, tile: settledTile.tile };
      }
    }
  }
  if (seat === 0) matchSession.selectedTileId = null;
  if (state.phase === "ended" && !matchSession.finalSettlement) {
    ensureMatchEndedArtifacts(state);
    matchSession.notice = state.endResult.type === "hu"
      ? `${MATCH_SEAT_NAMES[state.endResult.winner]}胡牌，本局结束。`
      : "可摸区已空，本局臭庄。";
  }
  renderMatch();
  scheduleMatchStep();
}

function scheduleMatchStep() {
  clearMatchTimer();
  const state = matchSession.state;
  if (!state || $("#match-view").hidden) return;
  if (state.phase === "ended") {
    if (!matchSession.finalSettlement || !matchSession.review) {
      ensureMatchEndedArtifacts(state);
      renderMatch();
    }
    return;
  }
  const nextSeat = MatchPlay.nextResponderSeat(state);
  if (nextSeat === null || nextSeat === 0) return;
  const token = matchSession.token;
  matchSession.timerId = setTimeout(() => {
    matchSession.timerId = null;
    if (token !== matchSession.token || $("#match-view").hidden) return;
    if (!matchSession.state || matchSession.state.phase === "ended") return;
    const currentSeat = MatchPlay.nextResponderSeat(matchSession.state);
    if (currentSeat === null || currentSeat === 0) {
      renderMatch();
      return;
    }
    const view = Match.viewForSeat(matchSession.state, currentSeat);
    const action = MatchPlay.chooseAction(view);
    if (action) applyMatchMove(currentSeat, action);
  }, MATCH_AI_DELAY_MS);
}

function renderMatchJingBar(view) {
  const makeCard = (title, pair) => {
    const card = element("div", "match-jing-card");
    card.append(element("strong", null, title));
    for (const [role, tile] of [["正", pair.primary], ["副", pair.secondary]]) {
      const wrap = element("span", "match-jing-pair");
      wrap.append(element("span", null, role), tileFace(tile, { size: "mini" }));
      card.append(wrap);
    }
    return card;
  };
  $("#match-jing-bar").replaceChildren(
    makeCard("上精", view.upperJing),
    makeCard("下精", view.lowerJing)
  );
}

function renderOpeningJingBox(state) {
  const opening = matchSession.openingSettlement;
  if (!opening || !opening.ok) {
    $("#match-opening-summary").textContent = "开局下精：无收付";
    $("#match-opening-detail").replaceChildren();
    return;
  }
  const scoresText = opening.openingJingScores
    .map((score, seat) => `${MATCH_SEAT_NAMES[seat]} ${score}分`)
    .join(" · ");
  $("#match-opening-summary").textContent = `开局下精（${scoresText}）`;
  const detail = $("#match-opening-detail");
  if (!opening.transfers.length) {
    detail.replaceChildren(element("p", "small-print", "四家起手均无下精，本项无收付。"));
    return;
  }
  const list = element("ul", "match-opening-list");
  const names = [0, 1, 2, 3].map(seat => matchSeatLabel(seat, state.dealer));
  list.append(...opening.transfers.map(({ reason, from, to, points }) => {
    const row = element("li");
    row.append(
      element("span", null, reason),
      element("strong", null, `${names[from]} 付 ${names[to]} ${points} 分`)
    );
    return row;
  }));
  detail.replaceChildren(list);
}

function renderMeldGroup(meld, upperJing) {
  const group = element("div", "match-meld-group");
  group.append(element("span", "match-meld-label", MATCH_MELD_LABELS[meld.kind] ?? meld.kind));
  for (const item of meld.tiles) {
    group.append(tileFace(item.tile, { size: "mini", jing: jingRoleOf(item.tile, upperJing) }));
  }
  return group;
}

function renderSeatPanel(seat, view, nextSeat) {
  const container = $(`#match-seat-${seat}`);
  const isActive = view.phase !== "ended" && nextSeat === seat;
  container.classList.toggle("is-active", isActive);
  const head = element("div", "match-seat-head");
  const nameWrap = element("span", "match-seat-name");
  nameWrap.append(element("span", null, MATCH_SEAT_NAMES[seat]));
  if (seat === view.dealer) nameWrap.append(element("span", "match-badge", "庄"));
  if (isActive) nameWrap.append(element("span", "match-badge turn", "行动"));
  head.append(nameWrap, element("span", "match-seat-count", `手牌 ${view.handCounts[seat]} 张`));

  const nodes = [head];
  const seatMelds = view.melds[seat];
  if (seatMelds.length) {
    const meldsWrap = element("div", "match-melds");
    meldsWrap.append(...seatMelds.map(meld => renderMeldGroup(meld, view.upperJing)));
    nodes.push(meldsWrap);
  }

  const river = element("div", "match-river");
  const discards = view.discards[seat];
  if (!discards.length) {
    river.append(element("span", "match-river-empty", "牌河暂无弃牌"));
  } else {
    discards.forEach((item, index) => {
      const face = tileFace(item.tile, { size: "mini", jing: jingRoleOf(item.tile, view.upperJing) });
      if (
        index === discards.length - 1 &&
        matchSession.latestDiscard &&
        matchSession.latestDiscard.seat === seat &&
        matchSession.latestDiscard.tile === item.tile &&
        !view.pending
      ) {
        face.classList.add("is-latest");
      }
      river.append(face);
    });
  }
  nodes.push(river);
  container.replaceChildren(...nodes);
}

function renderMatchCenter(view, nextSeat) {
  const center = $("#match-center");
  if (view.pending) {
    const verb = view.pending.kind === "bu_kong" ? "声明补杠" : "打出";
    const label = element("span", "match-center-label", `${MATCH_SEAT_NAMES[view.pending.fromSeat]}${verb}`);
    const tile = tileFace(view.pending.tile, { size: "small", jing: jingRoleOf(view.pending.tile, view.upperJing) });
    tile.classList.add("match-center-tile", "is-latest");
    center.replaceChildren(label, tile);
    return;
  }
  if (view.phase === "ended") {
    const endText = view.endResult?.type === "hu"
      ? `${MATCH_SEAT_NAMES[view.endResult.winner]}胡牌`
      : "本局臭庄";
    center.replaceChildren(element("span", "match-center-label", endText));
    return;
  }
  const turnText = nextSeat === 0 ? "轮到你行动" : `等待${MATCH_SEAT_NAMES[nextSeat]}行动`;
  center.replaceChildren(element("span", "match-center-label", turnText));
}

function orderedHumanHand(view) {
  const isFreshDraw = view.phase === "turn" &&
    view.activeSeat === 0 &&
    (view.turnSource === "draw" || view.turnSource === "kong_draw" || view.turnSource === "opening");
  if (!isFreshDraw || view.hand.length === 0) {
    return {
      tiles: [...view.hand].sort((left, right) => left.tile - right.tile || left.id - right.id),
      drawnId: null,
    };
  }
  const drawn = view.hand[view.hand.length - 1];
  const rest = view.hand.slice(0, -1).sort((left, right) => left.tile - right.tile || left.id - right.id);
  return { tiles: [...rest, drawn], drawnId: drawn.id };
}

function renderHumanHandAndActions(view, nextSeat) {
  const canDiscard = view.phase === "turn" && nextSeat === 0;
  const { tiles, drawnId } = orderedHumanHand(view);
  if (!tiles.some(item => item.id === matchSession.selectedTileId)) {
    matchSession.selectedTileId = null;
  }

  $("#match-hand-heading").textContent = view.dealer === 0 ? "你的手牌（庄家）" : "你的手牌";
  $("#match-hand-meta").textContent = `${tiles.length} 张${view.melds[0].length ? ` · 副露 ${view.melds[0].length} 组` : " · 门清"}`;

  const hint = $("#match-action-hint");
  const buttonsWrap = $("#match-action-buttons");
  buttonsWrap.replaceChildren();
  let discardBtn = null;

  const updateTurnSelectionUI = () => {
    const selectedObj = tiles.find(item => item.id === matchSession.selectedTileId);
    for (const child of $("#match-hand").children) {
      const isSelected = canDiscard && Number(child.dataset.tileId) === matchSession.selectedTileId;
      child.setAttribute("aria-pressed", String(isSelected));
    }
    if (canDiscard) {
      hint.textContent = selectedObj
        ? `已选 ${labels[selectedObj.tile]}，点击「确认出牌」打出。`
        : "请点选一张手牌打出，或执行当前可用的杠／胡操作。";
      if (discardBtn) discardBtn.disabled = !selectedObj;
    }
  };

  $("#match-hand").replaceChildren(...tiles.map(item => {
    const button = tileFace(item.tile, { button: true, jing: jingRoleOf(item.tile, view.upperJing) });
    button.dataset.tileId = String(item.id);
    button.disabled = !canDiscard;
    button.setAttribute("aria-pressed", String(canDiscard && item.id === matchSession.selectedTileId));
    if (item.id === drawnId) {
      button.classList.add("is-drawn");
      const tag = element("span", "drawn-tag", "摸");
      tag.setAttribute("aria-hidden", "true");
      button.append(tag);
    }
    button.addEventListener("click", () => {
      if (!canDiscard) return;
      matchSession.selectedTileId = matchSession.selectedTileId === item.id ? null : item.id;
      updateTurnSelectionUI();
    });
    return button;
  }));

  if (view.phase === "ended") {
    hint.textContent = "本局已结束，下方可查看结算明细与摊牌结果。";
    return;
  }

  if (nextSeat !== 0) {
    hint.textContent = `等待${MATCH_SEAT_NAMES[nextSeat]}思考并出牌…`;
    return;
  }

  const legal = view.legalActions;
  if (view.phase === "turn") {
    const huAction = legal.find(action => action.type === "hu");
    if (huAction) {
      const label = huAction.scorePending
        ? "自摸胡（分值待核）"
        : (huAction.bestPattern ? `自摸胡 · ${huAction.bestPattern}` : "自摸胡");
      const button = element("button", "primary hu-button", label);
      button.type = "button";
      button.addEventListener("click", () => applyMatchMove(0, huAction));
      buttonsWrap.append(button);
    }

    for (const kong of legal.filter(action => action.type === "an_kong" || action.type === "bu_kong")) {
      const prefix = kong.type === "an_kong" ? "暗杠" : "补杠";
      const button = element("button", "quiet-button", `${prefix} ${labels[kong.tile]}`);
      button.type = "button";
      button.addEventListener("click", () => applyMatchMove(0, kong));
      buttonsWrap.append(button);
    }

    discardBtn = element("button", "primary");
    discardBtn.type = "button";
    discardBtn.append("确认出牌 ", element("span", null, "→"));
    discardBtn.addEventListener("click", () => {
      const selectedObj = tiles.find(item => item.id === matchSession.selectedTileId);
      if (!selectedObj) return;
      applyMatchMove(0, {
        windowId: view.windowId,
        seat: 0,
        type: "discard",
        tile: selectedObj.tile,
        tileId: selectedObj.id,
      });
    });
    buttonsWrap.append(discardBtn);
    updateTurnSelectionUI();
    return;
  }

  // Response window for human (hu / pong / ming_kong / chi / pass)
  const pendingFrom = MATCH_SEAT_NAMES[view.pending.fromSeat];
  const pendingVerb = view.pending.kind === "bu_kong" ? "补杠" : "打出";
  hint.textContent = `${pendingFrom}${pendingVerb} ${labels[view.pending.tile]}，请选择响应操作：`;

  for (const action of legal) {
    if (action.type === "hu") {
      const verb = action.method === "rob_kong" ? "抢杠胡" : "胡";
      const suffix = action.scorePending ? "（分值待核）" : (action.bestPattern ? ` · ${action.bestPattern}` : "");
      const button = element("button", "primary hu-button", `${verb} ${labels[action.tile]}${suffix}`);
      button.type = "button";
      button.addEventListener("click", () => applyMatchMove(0, action));
      buttonsWrap.append(button);
    } else if (action.type === "pong") {
      const button = element("button", "primary", `碰 ${labels[action.tile]}`);
      button.type = "button";
      button.addEventListener("click", () => applyMatchMove(0, action));
      buttonsWrap.append(button);
    } else if (action.type === "ming_kong") {
      const button = element("button", "primary", `明杠 ${labels[action.tile]}`);
      button.type = "button";
      button.addEventListener("click", () => applyMatchMove(0, action));
      buttonsWrap.append(button);
    } else if (action.type === "chi") {
      const seqLabel = action.sequence.map(tile => labels[tile]).join("·");
      const button = element("button", "primary", `吃 ${seqLabel}`);
      button.type = "button";
      button.addEventListener("click", () => applyMatchMove(0, action));
      buttonsWrap.append(button);
    } else if (action.type === "pass") {
      const button = element("button", "quiet-button", "过");
      button.type = "button";
      button.addEventListener("click", () => applyMatchMove(0, action));
      buttonsWrap.append(button);
    }
  }
}

function renderMatchSettlement(state, settlement) {
  const section = $("#match-settlement");
  if (!settlement) {
    section.hidden = true;
    $("#match-review").hidden = true;
    return;
  }
  section.hidden = false;
  const reviewCount = matchSession.review?.ok ? matchSession.review.items.length : 0;
  $("#match-tab-review").textContent = `关键复盘（${reviewCount}）`;
  const showingReview = matchSession.endTab === "review";
  $("#match-tab-settlement").setAttribute("aria-selected", String(!showingReview));
  $("#match-tab-review").setAttribute("aria-selected", String(showingReview));
  $("#match-settlement-panel").hidden = showingReview;
  if (!settlement.ok) {
    $("#match-settlement-tag").textContent = "单局结算";
    $("#match-settlement-title").textContent = "未能生成结算明细";
    $("#match-settlement-summary").textContent = (settlement.issues || ["结算数据异常"]).join("；");
    $("#match-pending-alert").hidden = true;
    $("#match-score-totals").replaceChildren();
    $("#match-jing-breakdown").replaceChildren();
    $("#match-score-transfers").replaceChildren();
    $("#match-reveal-hands").replaceChildren();
    return;
  }
  const players = [0, 1, 2, 3].map(seat => matchSeatLabel(seat, state.dealer));
  if (settlement.endType === "hu") {
    const { winner, method, source, pattern, winningTile } = settlement.win;
    $("#match-settlement-tag").textContent = "胡牌终局 · 单局结算";
    if (method === "draw") {
      $("#match-settlement-title").textContent = `${MATCH_SEAT_NAMES[winner]}自摸 · ${pattern}`;
      $("#match-settlement-summary").textContent = winningTile !== null
        ? `胡牌张为 ${labels[winningTile]}，以下汇总开局下精、局中抄庄与终局胡牌/上精收付。`
        : "以下汇总开局下精、局中抄庄与终局胡牌/上精收付。";
    } else if (method === "rob_kong") {
      $("#match-settlement-title").textContent = `${MATCH_SEAT_NAMES[winner]}抢杠胡 · ${pattern}`;
      $("#match-settlement-summary").textContent = `${MATCH_SEAT_NAMES[source]}补杠 ${labels[winningTile]} 被抢胡。`;
    } else {
      $("#match-settlement-title").textContent = `${MATCH_SEAT_NAMES[winner]}胡牌 · ${pattern}`;
      $("#match-settlement-summary").textContent = `${MATCH_SEAT_NAMES[source]}点炮 ${labels[winningTile]}，以下为本局全部分项收付。`;
    }
  } else {
    $("#match-settlement-tag").textContent = "臭庄终局 · 单局结算";
    $("#match-settlement-title").textContent = "本局臭庄（可摸区已空）";
    $("#match-settlement-summary").textContent = "无胡牌分，按已确认规则结算开局下精、局中抄庄（若发生）与终局上精。";
  }

  const pendingAlert = $("#match-pending-alert");
  if (settlement.win?.scorePending) {
    pendingAlert.hidden = false;
    pendingAlert.textContent = `分值待核：${settlement.win.pendingReason}。下方净分与收付已照常计入已确认的开局下精、抄庄与终局上精。`;
  } else {
    pendingAlert.hidden = true;
    pendingAlert.textContent = "";
  }

  renderScoreTotals($("#match-score-totals"), settlement.totals, players);

  const jingSummary = $("#match-jing-breakdown");
  const openLine = settlement.openingJingScores.map((score, seat) => `${MATCH_SEAT_NAMES[seat]} ${score}`).join("、");
  const closeLine = settlement.closingJingScores.map((score, seat) => `${MATCH_SEAT_NAMES[seat]} ${score}`).join("、");
  jingSummary.replaceChildren(
    element("span", null, `开局下精：${openLine}`),
    element("span", null, `终局上精：${closeLine}`),
    element("span", null, settlement.copyDealer ? "抄庄：已触发（庄家各付 5 分）" : "抄庄：未触发")
  );

  renderScoreTransfers($("#match-score-transfers"), settlement.transfers, players);
  $("#match-score-details").open = true;

  const reveal = $("#match-reveal-hands");
  const upperJing = state.opening.upperJing;
  reveal.replaceChildren(...[0, 1, 2, 3].map(seat => {
    const card = element("div", "match-reveal-seat");
    const head = element("div", "match-reveal-head");
    const roleNote = settlement.endType === "hu" && settlement.win.winner === seat ? " · 胡家" : "";
    head.append(
      element("span", null, `${players[seat]}${roleNote}`),
      element("span", null, `终局上精 ${settlement.closingJingScores[seat]} 分 · 净分 ${formatSignedPoints(settlement.totals[seat])}`)
    );
    const tilesRow = element("div", "match-reveal-tiles");
    const seatMelds = state.endResult.melds[seat];
    if (seatMelds.length) {
      const meldsWrap = element("div", "match-reveal-melds");
      meldsWrap.append(...seatMelds.map(meld => renderMeldGroup(meld, upperJing)));
      tilesRow.append(meldsWrap);
    }
    const sortedHand = [...state.endResult.hands[seat]].sort((left, right) => left.tile - right.tile || left.id - right.id);
    for (const item of sortedHand) {
      tilesRow.append(tileFace(item.tile, { size: "mini", jing: jingRoleOf(item.tile, upperJing) }));
    }
    card.append(head, tilesRow);
    return card;
  }));
  renderMatchReview(matchSession.review, showingReview);
}

function renderLiveTurnHint(view, nextSeat) {
  const banner = $("#match-live-hint");
  if (!matchSession.liveHintEnabled || !view || view.phase === "ended" || nextSeat !== 0) {
    banner.hidden = true;
    banner.textContent = "";
    banner.classList.remove("is-diverged");
    return;
  }
  let hint = null;
  const cached = matchSession.liveHintCache;
  if (cached && cached.token === matchSession.token && cached.windowId === view.windowId) {
    hint = cached.hint;
  } else {
    hint = MatchReview.inspectLiveTurn(view, { scoringTable: scoringData });
    matchSession.liveHintCache = { token: matchSession.token, windowId: view.windowId, hint };
  }
  if (!hint?.isKeyTurn) {
    banner.hidden = true;
    banner.textContent = "";
    banner.classList.remove("is-diverged");
    return;
  }
  banner.hidden = false;
  banner.textContent = hint.badgeText;
  banner.classList.toggle("is-diverged", Boolean(hint.diverged));
}

function reviewTileKind(value) {
  if (Number.isInteger(value)) return value;
  if (value && Number.isInteger(value.tile)) return value.tile;
  return null;
}

function formatReviewAction(action, snapshot = null) {
  if (!action) return "—";
  const tile = reviewTileKind(action.tile);
  const tileLabel = tile !== null ? labels[tile] : "";
  if (action.type === "discard") return `打 ${tileLabel}`;
  if (action.type === "pong") return `碰 ${tileLabel}`;
  if (action.type === "ming_kong") return `明杠 ${tileLabel}`;
  if (action.type === "an_kong") return `暗杠 ${tileLabel}`;
  if (action.type === "bu_kong" || action.type === "bu_kong_declare") return `补杠 ${tileLabel}`;
  if (action.type === "chi") {
    const seq = Array.isArray(action.sequence)
      ? action.sequence
      : (tile !== null && Array.isArray(action.useTiles)
          ? [tile, ...action.useTiles].sort((a, b) => a - b)
          : []);
    return `吃 ${seq.map(t => labels[t]).join("·")}`;
  }
  if (action.type === "pass") return "过";
  if (action.type === "hu") {
    const method = action.method || (snapshot?.phase === "rob_kong_response" ? "rob_kong" : (snapshot?.phase === "turn" ? "draw" : "discard"));
    if (method === "draw") return "自摸胡";
    if (method === "rob_kong") return `抢杠胡 ${tileLabel}`;
    return `点炮胡 ${tileLabel}`;
  }
  return action.type;
}

function summarizeLegalActions(legalActions) {
  const nonDiscard = [];
  let discardCount = 0;
  for (const action of legalActions || []) {
    if (action.type === "discard") {
      discardCount++;
    } else {
      nonDiscard.push(formatReviewAction(action));
    }
  }
  if (discardCount > 0) {
    nonDiscard.push(`打出任意手牌（${discardCount} 种）`);
  }
  return nonDiscard;
}

function renderReviewDiscardSection(discardInfo, upperJing) {
  const box = element("div", "match-review-block");
  box.append(element("h4", null, "听口与余张复核"));

  if (!discardInfo.hasTenpai) {
    box.append(element("p", "match-review-text", "当前手牌直接打任意一张均无法在下一摸听牌。"));
    return box;
  }

  const bestNames = discardInfo.bestDiscards.map(item => `打 ${labels[item.discard]}`).join(" / ");
  let verdict = `当时最高听口为 ${bestNames}（最多 ${discardInfo.bestTotal} 张）。`;
  if (discardInfo.actualDiscard) {
    const actual = discardInfo.actualDiscard;
    if (actual.total === 0) {
      verdict = `实际选择打 ${labels[actual.discard]} 后未听牌（0 张）；当时最优为 ${bestNames}（最多 ${discardInfo.bestTotal} 张）。`;
    } else if (discardInfo.missedCopies === 0) {
      verdict = `实际选择打 ${labels[actual.discard]} 已是当时听口最优（听 ${actual.waits.length} 种，共 ${actual.total} 张）。`;
    } else {
      verdict = `实际选择打 ${labels[actual.discard]}（听 ${actual.waits.length} 种，共 ${actual.total} 张），比最优 ${bestNames}（${discardInfo.bestTotal} 张）少 ${discardInfo.missedCopies} 张。`;
    }
  }
  box.append(element("p", "match-review-verdict", verdict));

  const list = element("div", "analysis-discards match-review-discards");
  for (const option of discardInfo.tenpaiDiscards) {
    const isActual = discardInfo.actualDiscard && option.discard === discardInfo.actualDiscard.discard;
    const isBest = option.total === discardInfo.bestTotal;
    const row = element("details", "analysis-discard");
    if (isBest || isActual) row.open = true;
    const summary = element("summary");
    const left = element("span", "analysis-discard-head");
    left.append(
      tileFace(option.discard, { size: "mini", jing: jingRoleOf(option.discard, upperJing) }),
      element("strong", null, `打 ${labels[option.discard]}`)
    );
    if (isBest) left.append(element("span", "match-review-chip best", "最优"));
    if (isActual) left.append(element("span", "match-review-chip actual", "实际"));
    summary.append(left, element("span", "analysis-discard-meta", `听 ${option.waits.length} 种 · 共 ${option.total} 张`));
    row.append(summary, analysisWaitList(option.waits));
    list.append(row);
  }
  box.append(list);
  return box;
}

function formatScoreTag(option) {
  if (option.scorePending) return "分值待核";
  if (option.maxScore === null || option.maxScore === undefined) return "";
  if (option.minScore !== null && option.minScore !== undefined && option.minScore !== option.maxScore) {
    return `自摸 ${option.minScore}~${option.maxScore} 分（${option.bestPattern}）`;
  }
  return `自摸 ${option.maxScore} 分（${option.bestPattern}）`;
}

function formatShantenStage(shanten) {
  const names = { 0: "听牌", 1: "一向听", 2: "两向听", 3: "三向听", 4: "四向听", 5: "五向听", 6: "六向听" };
  return names[shanten] || `${shanten}向听`;
}

function renderDualColumn(title, subtitle, sideData, mode, upperJing, isTable) {
  const col = element("div", isTable ? "match-review-dual-col is-table" : "match-review-dual-col");
  const head = element("div", "match-review-dual-head");
  head.append(element("strong", null, title), element("span", "small-print", subtitle));
  col.append(head);

  const isAdvanceMode = mode === "ishanten" || mode === "multishanten";
  const unit = isAdvanceMode ? "有效进张" : "听口";
  if (sideData.bestTotal <= 0) {
    col.append(element("p", "match-review-text", `当前视角下无可用${unit}。`));
    return col;
  }

  const bestNames = sideData.bestDiscards.map(item => `打 ${labels[item.discard]}`).join(" / ");
  let summaryLine = `最优 ${bestNames}（最多 ${sideData.bestTotal} 张${unit}）`;
  if (sideData.actualOption) {
    const act = sideData.actualOption;
    const actRegressed = mode === "multishanten" &&
      Number.isInteger(act.shanten) &&
      Number.isInteger(sideData.minShanten) &&
      act.shanten > sideData.minShanten;
    if (actRegressed) {
      summaryLine += `；实际打 ${labels[act.discard]} 退向至${formatShantenStage(act.shanten)}`;
    } else if (act.total === 0) {
      summaryLine += `；实际打 ${labels[act.discard]} 为 0 张`;
    } else if (sideData.missedCopies === 0) {
      summaryLine += `；实际打 ${labels[act.discard]} 为最优`;
    } else {
      summaryLine += `；实际打 ${labels[act.discard]} 为 ${act.total} 张（少 ${sideData.missedCopies} 张）`;
    }
  }
  col.append(element("p", "match-review-text", summaryLine));

  const list = element("div", "analysis-discards match-review-discards");
  const shown = [];
  const seen = new Set();
  for (const option of sideData.options.slice(0, 4)) {
    shown.push(option);
    seen.add(option.discard);
  }
  if (sideData.actualOption && !seen.has(sideData.actualOption.discard)) {
    shown.push(sideData.actualOption);
  }

  for (const option of shown) {
    const isActual = sideData.actualOption && option.discard === sideData.actualOption.discard;
    const isRegressed = mode === "multishanten" &&
      Number.isInteger(option.shanten) &&
      Number.isInteger(sideData.minShanten) &&
      option.shanten > sideData.minShanten;
    const isBest = !isRegressed && option.total > 0 && option.total === sideData.bestTotal;
    const row = element("details", "analysis-discard");
    if (isBest || isActual) row.open = isTable;
    const summary = element("summary");
    const left = element("span", "analysis-discard-head");
    left.append(
      tileFace(option.discard, { size: "mini", jing: jingRoleOf(option.discard, upperJing) }),
      element("strong", null, `打 ${labels[option.discard]}`)
    );
    if (isBest) left.append(element("span", "match-review-chip best", "最优"));
    if (isActual) left.append(element("span", "match-review-chip actual", "实际"));
    if (isRegressed) left.append(element("span", "match-review-chip diverged", "退向"));

    const countKind = isAdvanceMode ? (option.advances?.length ?? 0) : (option.waits?.length ?? 0);
    const scoreTag = mode === "tenpai" ? formatScoreTag(option) : "";
    const metaText = isRegressed
      ? `${formatShantenStage(option.shanten)} · 进 ${countKind} 种 · ${option.total} 张`
      : (option.total > 0
        ? `${isAdvanceMode ? "进" : "听"} ${countKind} 种 · ${option.total} 张${scoreTag ? ` · ${scoreTag}` : ""}`
        : "0 张");
    summary.append(left, element("span", "analysis-discard-meta", metaText));
    row.append(summary);

    if (mode === "tenpai" && option.waits?.length) {
      row.append(analysisWaitList(option.waits));
    } else if (isAdvanceMode && option.advances?.length) {
      const advWrap = element("div", "match-review-advances");
      for (const adv of option.advances) {
        const chip = element("span", "match-review-chip", `${labels[adv.tile]}×${adv.copies}`);
        advWrap.append(chip);
      }
      row.append(advWrap);
    }
    list.append(row);
  }
  col.append(list);
  return col;
}

function renderDualAnalysisSection(dual, upperJing) {
  const box = element("div", "match-review-block");
  const heading = dual.mode === "multishanten"
    ? `${formatShantenStage(dual.shanten)}留搭双视角复核`
    : (dual.mode === "ishanten" ? "一向听留搭双视角复核" : "听口与牌效双视角复核");
  box.append(element("h4", null, heading));

  if (dual.diverged) {
    box.append(element("p", "match-review-banner diverged", dual.divergenceNote));
  } else {
    box.append(element("p", "match-review-banner aligned", "纯理论与结合场况的最优结论一致。"));
  }
  if (dual.highScoreRoute) {
    box.append(element("p", "match-review-banner aligned", "偏高分路线：实际舍牌余张少于听口最优，但保留了更高自摸分值的牌型路线。"));
  }

  const grid = element("div", "match-review-dual-grid");
  grid.append(
    renderDualColumn("纯理论应该怎么打", "仅扣除本座手牌、本座副露与上下翻牌", dual.theory, dual.mode, upperJing, false),
    renderDualColumn("结合场况应该怎么打", "额外扣除四家牌河、对手副露与待响应牌", dual.table, dual.mode, upperJing, true)
  );
  box.append(grid);
  return box;
}

function describeMeldStage(stageData) {
  if (!stageData || stageData.stage === "other") return "暂无有效进张";
  const prefix = stageData.bestDiscard !== undefined && stageData.bestDiscard !== null
    ? `打 ${labels[stageData.bestDiscard]} → `
    : "";
  if (stageData.stage === "tenpai") {
    const scorePart = stageData.maxScore ? ` · 自摸最高 ${stageData.maxScore} 分` : "";
    return `${prefix}可听 ${stageData.countKinds} 种共 ${stageData.total} 张${scorePart}`;
  }
  if (stageData.stage === "multishanten") {
    return `${prefix}${formatShantenStage(stageData.shanten)}进 ${stageData.countKinds} 种共 ${stageData.total} 张`;
  }
  return `${prefix}一向听进 ${stageData.countKinds} 种共 ${stageData.total} 张`;
}

function renderMeldSimulationSection(meldSim, actualAction) {
  const box = element("div", "match-review-block");
  box.append(element("h4", null, "吃／碰与过牌双视角对照"));
  const table = element("div", "match-review-meld-table");

  const addRow = (title, isActual, diverged, theoryText, tableText) => {
    const row = element("div", "match-review-meld-row");
    const head = element("div", "match-review-meld-row-head");
    const left = element("span", "analysis-discard-head");
    left.append(element("strong", null, title));
    if (isActual) left.append(element("span", "match-review-chip actual", "实际"));
    if (diverged) left.append(element("span", "match-review-chip diverged", "场况改判"));
    head.append(left);
    const cols = element("div", "match-review-meld-cols");
    const c1 = element("div", "match-review-meld-cell");
    c1.append(element("span", null, "纯理论"), element("strong", null, theoryText));
    const c2 = element("div", "match-review-meld-cell");
    c2.append(element("span", null, "结合场况"), element("strong", null, tableText));
    cols.append(c1, c2);
    row.append(head, cols);
    table.append(row);
  };

  addRow(
    "过牌（维持当前手牌）",
    actualAction.type === "pass",
    false,
    describeMeldStage(meldSim.passState.theory),
    describeMeldStage(meldSim.passState.table)
  );

  for (const opt of meldSim.options) {
    const isActual = actualAction.type === opt.action.type && (
      opt.action.type !== "chi" ||
      JSON.stringify([...(actualAction.useTiles || [])].sort((a, b) => a - b)) ===
        JSON.stringify([...(opt.action.useTiles || [])].sort((a, b) => a - b))
    );
    addRow(
      formatReviewAction(opt.action),
      isActual,
      opt.diverged,
      describeMeldStage(opt.theory),
      describeMeldStage(opt.table)
    );
  }
  box.append(table);
  return box;
}

function renderMatchReview(review, visible = true) {
  const section = $("#match-review");
  if (!review || !review.ok || !visible) {
    section.hidden = true;
    return;
  }
  section.hidden = false;

  const items = review.items || [];
  const summaryEl = $("#match-review-summary");
  const navEl = $("#match-review-nav");
  const emptyEl = $("#match-review-empty");
  const tabsEl = $("#match-review-tabs");
  const detailEl = $("#match-review-detail");

  if (!items.length) {
    summaryEl.textContent = "仅筛选玩家本局的胡牌时机、听牌出牌取舍与吃／碰／杠决策。";
    navEl.hidden = true;
    emptyEl.hidden = false;
    tabsEl.replaceChildren();
    detailEl.hidden = true;
    detailEl.replaceChildren();
    return;
  }

  matchSession.reviewIndex = Math.max(0, Math.min(matchSession.reviewIndex, items.length - 1));
  const current = items[matchSession.reviewIndex];

  summaryEl.textContent = `共 ${items.length} 个关键回合，按事件时序排列，仅使用决策当时公开牌面与你的手牌。`;
  emptyEl.hidden = true;
  navEl.hidden = false;
  $("#match-review-counter").textContent = `第 ${matchSession.reviewIndex + 1} / ${items.length} 回合`;
  $("#match-review-prev").disabled = matchSession.reviewIndex === 0;
  $("#match-review-next").disabled = matchSession.reviewIndex === items.length - 1;

  tabsEl.replaceChildren(...items.map((item, idx) => {
    const btn = element("button", "match-review-tab");
    btn.type = "button";
    btn.role = "tab";
    btn.setAttribute("aria-selected", String(idx === matchSession.reviewIndex));
    const isDiverged = Boolean(item.analysis?.dual?.diverged || item.analysis?.meldSim?.diverged);
    const seqText = `#${item.index} · ${item.categoryLabel}${isDiverged ? " · 改判" : ""}`;
    btn.append(
      element("span", "match-review-tab-seq", seqText),
      element("strong", null, item.summary)
    );
    btn.addEventListener("click", () => {
      matchSession.reviewIndex = idx;
      renderMatchReview(matchSession.review, true);
    });
    return btn;
  }));

  const snapshot = current.snapshot;
  const upperJing = snapshot.upperJing;
  detailEl.hidden = false;
  detailEl.replaceChildren();

  const top = element("div", "match-review-detail-head");
  const titleGroup = element("div", "match-review-title-group");
  titleGroup.append(
    element("span", "match-review-chip", current.categoryLabel),
    element("strong", null, `第 ${current.index} 个关键回合 · ${current.summary}`),
    element("span", "small-print", `事件 #${current.eventSeq} · 可摸余牌 ${snapshot.liveWallCount} 张 · 上精 ${labels[upperJing.primary]}/${labels[upperJing.secondary]} · 下精 ${labels[snapshot.lowerJing.primary]}/${labels[snapshot.lowerJing.secondary]}`)
  );
  top.append(titleGroup);

  if (current.canOpenInHandAnalysis) {
    const openBtn = element("button", "quiet-button", "带入手牌分析");
    openBtn.type = "button";
    openBtn.addEventListener("click", () => {
      handAnalysis.openHand(
        snapshot.hand.map(item => item.tile),
        upperJing.primary,
        `已带入人机陪练复盘 · 第 ${current.index} 个关键回合（事件 #${current.eventSeq}）`
      );
    });
    top.append(openBtn);
  }
  detailEl.append(top);

  const handBlock = element("div", "match-review-block");
  handBlock.append(element("h4", null, `当时手牌（${snapshot.hand.length} 张${snapshot.melds[0].length ? ` · 副露 ${snapshot.melds[0].length} 组` : " · 门清"}）`));
  const handRow = element("div", "match-review-tiles");
  if (snapshot.melds[0].length) {
    const meldsWrap = element("div", "match-reveal-melds");
    meldsWrap.append(...snapshot.melds[0].map(meld => renderMeldGroup(meld, upperJing)));
    handRow.append(meldsWrap);
  }
  const { tiles: orderedTiles, drawnId } = orderedHumanHand(snapshot);
  for (const item of orderedTiles) {
    const face = tileFace(item.tile, { size: "small", jing: jingRoleOf(item.tile, upperJing) });
    if (item.id === drawnId) face.classList.add("is-latest");
    handRow.append(face);
  }
  handBlock.append(handRow);

  if (snapshot.pending) {
    const verb = snapshot.pending.kind === "bu_kong" ? "声明补杠" : "打出";
    const pendingRow = element("div", "match-review-pending");
    pendingRow.append(
      element("span", null, `待响应牌：${MATCH_SEAT_NAMES[snapshot.pending.fromSeat]}${verb}`),
      tileFace(snapshot.pending.tile, { size: "mini", jing: jingRoleOf(snapshot.pending.tile, upperJing) })
    );
    handBlock.append(pendingRow);
  }
  detailEl.append(handBlock);

  const actionGrid = element("div", "match-review-actions-grid");
  const actualBox = element("div", "match-review-kv");
  actualBox.append(
    element("span", "small-print", "你的实际选择"),
    element("strong", null, formatReviewAction(current.actualAction, snapshot))
  );
  const legalBox = element("div", "match-review-kv");
  legalBox.append(
    element("span", "small-print", "当时可选动作"),
    element("strong", null, summarizeLegalActions(snapshot.legalActions).join("、") || "—")
  );
  actionGrid.append(actualBox, legalBox);
  detailEl.append(actionGrid);

  if (current.analysis.hu) {
    const hu = current.analysis.hu;
    const huBox = element("div", "match-review-block");
    huBox.append(element("h4", null, "胡牌时机复核"));
    const sourceText = hu.method === "draw"
      ? "自摸"
      : hu.method === "rob_kong"
        ? `抢${MATCH_SEAT_NAMES[hu.sourceSeat]}补杠`
        : `${MATCH_SEAT_NAMES[hu.sourceSeat]}点炮`;
    const scoreText = hu.scorePending
      ? `分值待核（${hu.scoreNote || "待确认"}）`
      : `表内最高 ${hu.score} 分（${hu.bestPattern}）`;
    const tileText = hu.winningTile !== null ? `，胡牌张 ${labels[hu.winningTile]}` : "";
    huBox.append(
      element("p", "match-review-verdict", `${sourceText}${tileText} · 候选牌型：${hu.patterns.join("、")} · ${scoreText}。`),
      element("p", "match-review-text", hu.chosenHu ? "当时已选择胡牌。" : `当时未选择胡牌，实际执行了「${formatReviewAction(current.actualAction, snapshot)}」。`)
    );
    detailEl.append(huBox);
  }

  if (current.analysis.dual) {
    detailEl.append(renderDualAnalysisSection(current.analysis.dual, upperJing));
  } else if (current.analysis.discard) {
    detailEl.append(renderReviewDiscardSection(current.analysis.discard, upperJing));
  }

  if (current.analysis.meldSim) {
    detailEl.append(renderMeldSimulationSection(current.analysis.meldSim, current.actualAction));
  }

  if (current.analysis.meld) {
    const meldBox = element("div", "match-review-block");
    meldBox.append(element("h4", null, "吃／碰／杠选项"));
    const optNames = current.analysis.meld.options.map(formatReviewAction);
    if (current.analysis.meld.canPass) optNames.push("过");
    if (current.analysis.meld.canDiscard) optNames.push("直接出牌");
    meldBox.append(element("p", "match-review-text", `当时可行方案：${optNames.join(" / ")}。实际选择：${formatReviewAction(current.actualAction, snapshot)}。`));
    detailEl.append(meldBox);
  }

  const tableDetails = element("details", "match-review-table-details");
  tableDetails.append(element("summary", null, "查看当时四家公开牌河与副露"));
  const seatsGrid = element("div", "match-review-seats");
  for (const seat of [0, 1, 2, 3]) {
    const seatCard = element("div", "match-review-seat");
    const seatHead = element("div", "match-reveal-head");
    seatHead.append(
      element("span", null, matchSeatLabel(seat, snapshot.dealer)),
      element("span", "small-print", `手牌 ${snapshot.handCounts[seat]} 张 · 弃牌 ${snapshot.discards[seat].length} 张`)
    );
    seatCard.append(seatHead);
    if (snapshot.melds[seat].length) {
      const meldsWrap = element("div", "match-reveal-melds");
      meldsWrap.append(...snapshot.melds[seat].map(meld => renderMeldGroup(meld, upperJing)));
      seatCard.append(meldsWrap);
    }
    const river = element("div", "match-review-river");
    if (!snapshot.discards[seat].length) {
      river.append(element("span", "small-print", "暂无弃牌"));
    } else {
      for (const item of snapshot.discards[seat]) {
        river.append(tileFace(item.tile, { size: "mini", jing: jingRoleOf(item.tile, upperJing) }));
      }
    }
    seatCard.append(river);
    seatsGrid.append(seatCard);
  }
  tableDetails.append(seatsGrid);
  detailEl.append(tableDetails);

  detailEl.append(element("p", "match-review-scope", `分析范围：${current.analysis.scopeNote}`));
}

function renderMatch() {
  const state = matchSession.state;
  if (!state) return;
  const view = Match.viewForSeat(state, 0);
  const nextSeat = MatchPlay.nextResponderSeat(state);

  renderMatchJingBar(view);
  $("#match-wall-count").textContent = `可摸余牌 ${view.liveWallCount} 张`;
  $("#match-turn-badge").textContent = view.phase === "ended"
    ? (view.endResult?.type === "hu" ? "已胡牌" : "已臭庄")
    : (nextSeat === 0 ? "轮到你" : `轮到${MATCH_SEAT_NAMES[nextSeat]}`);
  $("#match-notice").textContent = matchSession.notice;
  renderOpeningJingBox(state);

  for (const seat of [0, 1, 2, 3]) {
    renderSeatPanel(seat, view, nextSeat);
  }
  renderMatchCenter(view, nextSeat);
  renderHumanHandAndActions(view, nextSeat);
  renderLiveTurnHint(view, nextSeat);
  renderMatchSettlement(state, matchSession.finalSettlement);
}

initPracticePicker();
loadMistakes();
$("#show-practice").addEventListener("click", showPractice);
$("#show-analysis").addEventListener("click", () => showView("analysis"));
$("#show-mistakes").addEventListener("click", showMistakes);
$("#show-match").addEventListener("click", () => showView("match"));
$("#match-start").addEventListener("click", startNewMatch);
$("#match-restart").addEventListener("click", startNewMatch);
$("#match-live-hint-toggle").addEventListener("change", event => {
  matchSession.liveHintEnabled = event.target.checked;
  renderMatch();
});
$("#match-tab-settlement").addEventListener("click", () => {
  matchSession.endTab = "settlement";
  renderMatchSettlement(matchSession.state, matchSession.finalSettlement);
});
$("#match-tab-review").addEventListener("click", () => {
  matchSession.endTab = "review";
  renderMatchSettlement(matchSession.state, matchSession.finalSettlement);
});
$("#match-review-prev").addEventListener("click", () => {
  if (!matchSession.review?.items?.length) return;
  matchSession.reviewIndex = Math.max(0, matchSession.reviewIndex - 1);
  renderMatchReview(matchSession.review, matchSession.endTab === "review");
});
$("#match-review-next").addEventListener("click", () => {
  if (!matchSession.review?.items?.length) return;
  matchSession.reviewIndex = Math.min(matchSession.review.items.length - 1, matchSession.reviewIndex + 1);
  renderMatchReview(matchSession.review, matchSession.endTab === "review");
});
$("#retry-back").addEventListener("click", showMistakes);
$("#mistakes-practice").addEventListener("click", () => {
  showPractice();
  $("#show-practice").focus();
});
renderQuestion();
