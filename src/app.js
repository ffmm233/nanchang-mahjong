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
  $("#academy-view").hidden = view !== "academy";
  $("#analysis-view").hidden = view !== "analysis";
  $("#mistakes-view").hidden = view !== "mistakes";
  $("#match-view").hidden = view !== "match";
  $("#online-view").hidden = view !== "online";
  online.switchView(view === "online");
  const tab = view === "practice" && retry ? "mistakes" : view;
  for (const name of ["practice", "academy", "analysis", "mistakes", "match", "online"]) {
    $(`#show-${name}`).setAttribute("aria-pressed", String(name === tab));
  }
  if (view === "match") {
    onEnterMatchView();
    focusMobileTable();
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
  const size = [...mistakeIds].filter(id => questionsById.has(id) || Academy.catalog.has(id)).length;
  trainingUI.render();
  defenseUI.renderSaved();
  $("#mistakes-count").textContent = `练习题待重练 ${size} 题 · 实战错题单独记录进度`;
  $("#mistakes-empty").hidden = mistakeIds.size !== 0;
  for (const id of mistakeIds) {
    const school = Academy.catalog.get(id);
    const question = school ?? questionsById.get(id);
    const item = element("li", "mistake-item");
    const text = element("div");
    if (!question) {
      text.append(element("h2", null, "这道题暂时无法重练"),
        element("p", null, "当前题库中找不到这道题。"));
      item.append(text);
    } else {
      const topic = rounds.find(round => round.id === question.category);
      const subtitle = school ? academyUI.subtitle(school) : topic ? `${topic.label} · 第 ${topic.questions.indexOf(question) + 1} 题` : "出牌练习";
      text.append(element("h2", null, question.topic), element("p", null, subtitle));
      const button = element("button", "quiet-button", "重练");
      button.type = "button";
      button.setAttribute("aria-label", `重练${question.topic}（${subtitle}）`);
      button.addEventListener("click", () => {
        if (school) return academyUI.retry(school);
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

const tilePalette = {
  ink: "#192c4d",
  red: "#9e2531",
  green: "#18573b",
  white: "#f8fafd",
};
const tileFont = "'Kaiti SC','STKaiti','Songti SC','Noto Serif CJK SC',KaiTi,SimSun,serif";
const rankCharacters = "一二三四五六七八九";
const honorGlyphs = ["東", "南", "西", "北", "中", "發", "白"];
const tileSvgCache = new Map();

function svgPin(cx, cy, radius, color) {
  return (
    `<circle cx="${cx}" cy="${cy}" r="${radius}" fill="${color}"/>` +
    `<circle cx="${cx}" cy="${cy}" r="${(radius * 0.72).toFixed(2)}" fill="${tilePalette.white}"/>` +
    `<circle cx="${cx}" cy="${cy}" r="${(radius * 0.54).toFixed(2)}" fill="${color}"/>` +
    `<circle cx="${cx}" cy="${cy}" r="${(radius * 0.3).toFixed(2)}" fill="${tilePalette.white}"/>` +
    `<circle cx="${cx}" cy="${cy}" r="${(radius * 0.16).toFixed(2)}" fill="${color}"/>`
  );
}

function svgOnePin() {
  const petals = Array.from({ length: 12 }, (_, index) => {
    const angle = (index * Math.PI) / 6;
    const px = (30 + Math.cos(angle) * 16.5).toFixed(2);
    const py = (40 + Math.sin(angle) * 16.5).toFixed(2);
    return `<circle cx="${px}" cy="${py}" r="2.2" fill="${tilePalette.white}"/>`;
  }).join("");
  const corePetals = [
    [30, 35.4], [34.6, 40], [30, 44.6], [25.4, 40],
  ].map(([cx, cy]) => `<circle cx="${cx}" cy="${cy}" r="2.6" fill="${tilePalette.red}"/>`).join("");
  return (
    `<circle cx="30" cy="40" r="22.5" fill="${tilePalette.ink}"/>` +
    `<circle cx="30" cy="40" r="20.4" fill="none" stroke="${tilePalette.white}" stroke-width="1.2"/>` +
    petals +
    `<circle cx="30" cy="40" r="12.6" fill="${tilePalette.white}"/>` +
    `<circle cx="30" cy="40" r="11" fill="${tilePalette.ink}"/>` +
    `<circle cx="30" cy="40" r="8.8" fill="${tilePalette.white}"/>` +
    corePetals +
    `<circle cx="30" cy="40" r="2.1" fill="${tilePalette.white}"/>` +
    `<circle cx="30" cy="40" r="1.1" fill="${tilePalette.red}"/>`
  );
}

function svgStick(cx, cy, width, height, color, angle = 0) {
  const halfW = width / 2;
  const halfH = height / 2;
  const waist = halfW * 0.62;
  const path = [
    `M ${-halfW} ${-halfH + 2.4}`,
    `Q 0 ${-halfH - 1.2} ${halfW} ${-halfH + 2.4}`,
    `C ${halfW} ${-halfH * 0.45} ${waist} ${-halfH * 0.25} ${halfW * 0.92} 0`,
    `C ${waist} ${halfH * 0.25} ${halfW} ${halfH * 0.45} ${halfW} ${halfH - 2.4}`,
    `Q 0 ${halfH + 1.2} ${-halfW} ${halfH - 2.4}`,
    `C ${-halfW} ${halfH * 0.45} ${-waist} ${halfH * 0.25} ${-halfW * 0.92} 0`,
    `C ${-waist} ${-halfH * 0.25} ${-halfW} ${-halfH * 0.45} ${-halfW} ${-halfH + 2.4} Z`,
  ].join(" ");
  const transform = angle ? `translate(${cx} ${cy}) rotate(${angle})` : `translate(${cx} ${cy})`;
  return (
    `<g transform="${transform}">` +
    `<path d="${path}" fill="${color}"/>` +
    `<line x1="0" y1="${(-halfH + 3.2).toFixed(2)}" x2="0" y2="-2.2" stroke="${tilePalette.white}" stroke-width="1.35" stroke-linecap="round"/>` +
    `<line x1="0" y1="2.2" x2="0" y2="${(halfH - 3.2).toFixed(2)}" stroke="${tilePalette.white}" stroke-width="1.35" stroke-linecap="round"/>` +
    `<line x1="${(-halfW * 0.52).toFixed(2)}" y1="0" x2="${(halfW * 0.52).toFixed(2)}" y2="0" stroke="${tilePalette.white}" stroke-width="1.2" stroke-linecap="round"/>` +
    `</g>`
  );
}

function svgBird() {
  return (
    `<g fill="none" stroke-linecap="round" stroke-linejoin="round">` +
    `<path d="M26 16 C28 11 34 11 36 15 C39 14 41 16 40 19" stroke="${tilePalette.red}" stroke-width="2.2"/>` +
    `<circle cx="30" cy="21" r="6.2" fill="${tilePalette.green}"/>` +
    `<path d="M35.5 20 L42 22 L35.2 24.2 Z" fill="${tilePalette.red}"/>` +
    `<circle cx="31.5" cy="19.8" r="1.4" fill="${tilePalette.white}"/>` +
    `<path d="M27 26 C20 33 19 45 26 52 C33 56 41 51 42 42 C42 35 37 29 33 26 Z" fill="${tilePalette.ink}"/>` +
    `<path d="M24 34 C30 33 36 37 38 44 C32 46 25 43 24 34 Z" fill="${tilePalette.green}"/>` +
    `<path d="M28 37 C32 37 35 40 36 44" stroke="${tilePalette.white}" stroke-width="1.4"/>` +
    `<path d="M25 51 L17 65 M29 53 L25 67 M33 53 L35 67 M37 51 L44 64" stroke="${tilePalette.red}" stroke-width="2.6"/>` +
    `<path d="M27 52 L21 66 M31 53 L30 68 M35 52 L40 66" stroke="${tilePalette.green}" stroke-width="2.2"/>` +
    `<path d="M24 59 C28 57 33 57 38 59" stroke="${tilePalette.white}" stroke-width="1.3"/>` +
    `</g>`
  );
}

function svgWhiteDragon() {
  return (
    `<rect x="10.5" y="11.5" width="39" height="57" rx="4.5" fill="none" stroke="${tilePalette.ink}" stroke-width="2.5"/>` +
    `<rect x="14.5" y="15.5" width="31" height="49" rx="2.5" fill="none" stroke="${tilePalette.ink}" stroke-width="1.25"/>` +
    `<path d="M14.5 22.5 A7 7 0 0 0 21.5 15.5 M38.5 15.5 A7 7 0 0 0 45.5 22.5 M14.5 57.5 A7 7 0 0 1 21.5 64.5 M38.5 64.5 A7 7 0 0 1 45.5 57.5" fill="none" stroke="${tilePalette.ink}" stroke-width="1.35"/>`
  );
}

function buildTileSvg(tile) {
  const { ink, red, green } = tilePalette;
  const rank = tile % 9 + 1;
  let content = "";
  if (tile < 9) {
    content =
      `<text x="30" y="33" text-anchor="middle" font-family="${tileFont}" font-size="28" font-weight="800" fill="${ink}" stroke="${ink}" stroke-width="0.45">${rankCharacters[rank - 1]}</text>` +
      `<text x="30" y="66" text-anchor="middle" font-family="${tileFont}" font-size="30" font-weight="800" fill="${red}" stroke="${red}" stroke-width="0.45">萬</text>`;
  } else if (tile < 18) {
    const pinLayouts = {
      2: [[30, 22.5, 11.4, ink], [30, 57.5, 11.4, ink]],
      3: [[16.5, 18.5, 9.2, ink], [30, 40, 9.2, red], [43.5, 61.5, 9.2, ink]],
      4: [[18.5, 22, 10.2, ink], [41.5, 22, 10.2, red], [18.5, 58, 10.2, red], [41.5, 58, 10.2, ink]],
      5: [[16.5, 18.5, 8.6, ink], [43.5, 18.5, 8.6, ink], [30, 40, 8.6, red], [16.5, 61.5, 8.6, ink], [43.5, 61.5, 8.6, ink]],
      6: [[19, 17, 8.4, ink], [41, 17, 8.4, ink], [19, 44, 8.4, red], [41, 44, 8.4, red], [19, 63, 8.4, red], [41, 63, 8.4, red]],
      7: [[16, 15, 7.6, ink], [30, 22, 7.6, ink], [44, 29, 7.6, ink], [19, 48, 7.6, red], [41, 48, 7.6, red], [19, 65.5, 7.6, red], [41, 65.5, 7.6, red]],
      8: [[19.5, 14, 7.5, ink], [40.5, 14, 7.5, ink], [19.5, 31.3, 7.5, ink], [40.5, 31.3, 7.5, ink], [19.5, 48.6, 7.5, ink], [40.5, 48.6, 7.5, ink], [19.5, 66, 7.5, ink], [40.5, 66, 7.5, ink]],
      9: [[13.5, 18, 7.4, ink], [30, 18, 7.4, ink], [46.5, 18, 7.4, ink], [13.5, 40, 7.4, red], [30, 40, 7.4, red], [46.5, 40, 7.4, red], [13.5, 62, 7.4, ink], [30, 62, 7.4, ink], [46.5, 62, 7.4, ink]],
    };
    content = rank === 1 ? svgOnePin() : pinLayouts[rank].map(args => svgPin(...args)).join("");
  } else if (tile < 27) {
    const stickLayouts = {
      2: [[30, 22.5, 8.4, 25, ink], [30, 57.5, 8.4, 25, ink]],
      3: [[30, 21.5, 8.2, 24, ink], [18.5, 57.5, 8.2, 24, ink], [41.5, 57.5, 8.2, 24, ink]],
      4: [[19, 22.5, 8.2, 25, ink], [41, 22.5, 8.2, 25, ink], [19, 57.5, 8.2, 25, ink], [41, 57.5, 8.2, 25, ink]],
      5: [[15.5, 22, 7.6, 24, ink], [44.5, 22, 7.6, 24, ink], [30, 40, 7.6, 24, red], [15.5, 58, 7.6, 24, ink], [44.5, 58, 7.6, 24, ink]],
      6: [[15.5, 22.5, 7.4, 25, ink], [30, 22.5, 7.4, 25, ink], [44.5, 22.5, 7.4, 25, ink], [15.5, 57.5, 7.4, 25, ink], [30, 57.5, 7.4, 25, ink], [44.5, 57.5, 7.4, 25, ink]],
      7: [[30, 16, 7.2, 19.5, red], [15.5, 40.5, 7.2, 19.5, ink], [30, 40.5, 7.2, 19.5, ink], [44.5, 40.5, 7.2, 19.5, ink], [15.5, 64, 7.2, 19.5, ink], [30, 64, 7.2, 19.5, ink], [44.5, 64, 7.2, 19.5, ink]],
      8: [[14.5, 22.5, 6.8, 23, ink, 0], [23, 21.5, 6.8, 22, ink, -30], [37, 21.5, 6.8, 22, ink, 30], [45.5, 22.5, 6.8, 23, ink, 0], [14.5, 57.5, 6.8, 23, ink, 0], [23, 58.5, 6.8, 22, ink, 30], [37, 58.5, 6.8, 22, ink, -30], [45.5, 57.5, 6.8, 23, ink, 0]],
      9: [[15.5, 16.5, 7.1, 19.5, ink], [30, 16.5, 7.1, 19.5, red], [44.5, 16.5, 7.1, 19.5, ink], [15.5, 40, 7.1, 19.5, ink], [30, 40, 7.1, 19.5, red], [44.5, 40, 7.1, 19.5, ink], [15.5, 63.5, 7.1, 19.5, ink], [30, 63.5, 7.1, 19.5, red], [44.5, 63.5, 7.1, 19.5, ink]],
    };
    content = rank === 1 ? svgBird() : stickLayouts[rank].map(args => svgStick(...args)).join("");
  } else if (tile === 33) {
    content = svgWhiteDragon();
  } else {
    const color = tile === 31 ? red : tile === 32 ? green : ink;
    const glyph = honorGlyphs[tile - 27];
    const scale = tile === 31 ? ' transform="translate(30 40) scale(0.86 1.12) translate(-30 -40)"' : "";
    content = `<text x="30" y="54" text-anchor="middle" font-family="${tileFont}" font-size="42" font-weight="800" fill="${color}" stroke="${color}" stroke-width="0.5"${scale}>${glyph}</text>`;
  }
  return `<svg class="tile-svg" viewBox="0 0 60 80" aria-hidden="true" focusable="false">${content}</svg>`;
}

function tileSvgMarkup(tile) {
  if (!tileSvgCache.has(tile)) tileSvgCache.set(tile, buildTileSvg(tile));
  return tileSvgCache.get(tile);
}

function tileFace(tile, options = {}) {
  const sizeClass = options.button ? "" : (options.size ? ` ${options.size}` : " small");
  const node = element(options.button ? "button" : "span", `tile${sizeClass}`);
  const label = labels[tile] + (options.jing ? `（${options.jing}精）` : "");
  if (options.button) {
    node.type = "button";
    node.setAttribute("aria-pressed", "false");
    node.setAttribute("aria-label", label);
  } else {
    node.setAttribute("role", "img");
    node.setAttribute("aria-label", label);
  }
  const face = element("span", "face");
  face.setAttribute("aria-hidden", "true");
  face.innerHTML = tileSvgMarkup(tile);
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
  const split = element("button", "quiet-button topic-choice");
  split.type = "button";
  split.append(element("span", null, "拆搭专项"), element("small", null, "麻将学堂 · " + Academy.drills.length + " 题"));
  split.addEventListener("click", () => {
    picker.open = false;
    academyUI.startDrills();
  });
  options.replaceChildren(...buttons, split);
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
  for (const [stage, title] of [
    ["lookback", "开局 · 回头一笑"],
    ["opening", "开局 · 下精"],
    ["play", "牌局中"],
    ["closing", "终局"],
  ]) {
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
  const course = { entry: "speed", build: "blocks", pairs: "routes", thirteen: "routes", jing: "jing", honors: "jing", waits: "shape" };
  const lesson = /七对|十三烂/.test(question.topic) ? "routes"
    : /三元|字牌/.test(question.topic) ? "jing" : course[question.category] ?? "shape";
  $("#practice-coach").replaceChildren(academyUI.coach(lesson,
    chosen, correct ? all.find(o => o.discard !== tile && o.total > 0) : best, "practice", question.hand, question.jing));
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
const MATCH_SERIES_STORAGE_KEY = "ncmj_match_series_v1";

const matchSession = {
  token: 0,
  series: null,
  state: null,
  seed: null,
  openingSettlement: null,
  finalSettlement: null,
  review: null,
  reviewHandIndex: null,
  reviewIndex: 0,
  endTab: "settlement",
  liveHintEnabled: true,
  liveHintCache: null,
  selectedTileId: null,
  notice: "",
  latestDiscard: null,
  timerId: null,
};

function setMatchStorageNotice(message) {
  const el = $("#match-storage-notice");
  if (!el) return;
  el.textContent = message || "";
  el.hidden = !message;
}

function saveMatchSeries() {
  if (!matchSession.series) return;
  const snapshot = MatchPlay.serializeSeries(matchSession.series);
  if (!snapshot) return;
  try {
    window.localStorage.setItem(MATCH_SERIES_STORAGE_KEY, JSON.stringify(snapshot));
    setMatchStorageNotice("");
  } catch {
    try {
      const trimmed = {
        ...snapshot,
        history: snapshot.history.map((item, idx) =>
          idx < snapshot.history.length - 4 ? { ...item, review: null } : item
        ),
      };
      window.localStorage.setItem(MATCH_SERIES_STORAGE_KEY, JSON.stringify(trimmed));
      setMatchStorageNotice("本地存储空间紧张，已保留最近 4 把复盘并继续保存大局进度。");
    } catch {
      setMatchStorageNotice("浏览器本地存储不可用，当前大局进度仅在本次页面有效。");
    }
  }
}

function loadSavedMatchSeries() {
  try {
    const raw = window.localStorage.getItem(MATCH_SERIES_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const restored = MatchPlay.deserializeSeries(parsed, scoringData);
    if (!restored) {
      window.localStorage.removeItem(MATCH_SERIES_STORAGE_KEY);
      setMatchStorageNotice("检测到旧版或损坏的大局存档，已自动开启新一大局。");
      return null;
    }
    return restored;
  } catch {
    return null;
  }
}

function syncSessionFromSeries(series) {
  matchSession.series = series;
  $("#match-opponents").value=series.opponents??"balanced";
  matchSession.state = series.currentHand?.state ?? null;
  matchSession.seed = series.currentHand?.seed ?? null;
  matchSession.openingSettlement = series.currentHand?.openingSettlement ?? null;
  matchSession.finalSettlement = series.currentHand?.closingSettlement ?? null;
  matchSession.reviewHandIndex = null;
  const modeSelect = $("#match-series-mode");
  if (modeSelect && modeSelect.value !== series.mode) {
    modeSelect.value = series.mode;
  }
  if (series.status !== "playing") {
    const latestRecord = series.history[series.history.length - 1] ?? null;
    if (latestRecord?.review && (Array.isArray(latestRecord.review.decisions) || !matchSession.state?.events?.length)) {
      matchSession.review = latestRecord.review;
    } else if (matchSession.state?.phase === "ended") {
      matchSession.review = Diagnosis.review(matchSession.state, {
        seed: matchSession.seed,
        scoringTable: scoringData,
      });
      if (latestRecord) latestRecord.review = matchSession.review;
    } else {
      matchSession.review = null;
    }
  } else {
    matchSession.review = null;
  }
}

function formatSeriesRoundLabel(circleNumber, roundNumber, totalSlots, streak = 0) {
  const base = totalSlots === 1
    ? "单局练习"
    : `第 ${circleNumber} 圈 · 第 ${roundNumber}/${totalSlots} 局`;
  return streak > 0 ? `${base} · 连庄 ×${streak}` : base;
}

function nextHandTransitionNote(record, series) {
  const reason = record?.nextDealerReason;
  if (reason === "series_complete") {
    return `${MatchPlay.SERIES_MODES[series.mode]?.label ?? "大局"}全部打完，共实打 ${series.history.length} 把。`;
  }
  if (reason === "dealer_win_keep") {
    return `庄家胡牌继续坐庄，不消耗局号（下把仍为第 ${record.roundNumber} 局，连庄 ×${record.streak + 1}）。`;
  }
  if (reason === "draw_keep") {
    return `臭庄保庄，原庄家继续坐庄（下把仍为第 ${record.roundNumber} 局，连庄 ×${record.streak + 1}）。`;
  }
  if (reason === "non_dealer_win_rotate") {
    const nextDealer = (record.dealer + 1) % 4;
    const nextSlot = record.roundNumber + 1;
    const nextCircle = Math.floor((nextSlot - 1) / 4) + 1;
    return `闲家胡牌换庄，下把逆时针轮由${MATCH_SEAT_NAMES[nextDealer]}坐庄，进入第 ${nextCircle} 圈 · 第 ${nextSlot} 局。`;
  }
  return "";
}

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

function shouldConfirmSeriesReset() {
  const series = matchSession.series;
  if (!series || series.status === "series_ended") return false;
  if (series.history.length > 0) return true;
  return Boolean(series.currentHand?.state?.events && series.currentHand.state.events.length > 1);
}

function startNewMatch({ force = false, mode } = {}) {
  const modeSelect = $("#match-series-mode");
  const targetMode = mode || modeSelect?.value || "four_circles";
  if (!force && shouldConfirmSeriesReset()) {
    const confirmed = window.confirm("当前大局尚未打完，确定放弃当前进度并新开一大局吗？");
    if (!confirmed) {
      if (modeSelect && matchSession.series) modeSelect.value = matchSession.series.mode;
      return;
    }
  }
  clearMatchTimer();
  matchSession.token++;
  const series = MatchPlay.createSeries({
    mode: targetMode,
    opponents: $("#match-opponents").value,
    scoringTable: scoringData,
  });
  syncSessionFromSeries(series);
  matchSession.reviewIndex = 0;
  matchSession.endTab = "settlement";
  matchSession.liveHintCache = null;
  matchSession.selectedTileId = null;
  matchSession.latestDiscard = null;
  const progress = MatchPlay.getSeriesProgress(series);
  matchSession.notice = `已新开${progress.modeLabel}，首把随机定庄：${matchSeatLabel(series.dealer, series.dealer)}先行（已结开局下精）。`;
  $("#match-opening-box").open = true;
  saveMatchSeries();
  renderMatch();
  scheduleMatchStep();
  focusMobileTable();
}

function startNextHandInSeries() {
  const series = matchSession.series;
  if (!series || series.status !== "hand_ended") return;
  clearMatchTimer();
  matchSession.token++;
  // The current hand still has its events until the next hand replaces it.
  const previous = series.currentHand.state;
  const started = MatchPlay.startNextSeriesHand(series, { scoringTable: scoringData });
  if (!started.ok) {
    matchSession.notice = (started.issues || ["无法进入下一把"]).join("；");
    renderMatch();
    return;
  }
  const record = series.history.at(-1);
  if (record?.review) record.review.trace = MatchExport.capture(previous);
  syncSessionFromSeries(series);
  matchSession.reviewIndex = 0;
  matchSession.endTab = "settlement";
  matchSession.liveHintCache = null;
  matchSession.selectedTileId = null;
  matchSession.latestDiscard = null;
  const progress = MatchPlay.getSeriesProgress(series);
  const roundText = formatSeriesRoundLabel(
    progress.circleNumber,
    progress.roundNumber,
    progress.totalSlots,
    progress.streak
  );
  matchSession.notice = `${roundText}（第 ${progress.handIndex} 把）开局，已依次结算回头一笑与本把下精，${matchSeatLabel(series.dealer, series.dealer)}先行。`;
  $("#match-opening-box").open = true;
  saveMatchSeries();
  renderMatch();
  scheduleMatchStep();
  if (compactTable.matches) focusMobileTable();
  else $("#match-table").scrollIntoView({ block: "start" });
}

function ensureMatchEndedArtifacts(state) {
  const series = matchSession.series;
  if (!series || !state || state.phase !== "ended") return;
  let review = matchSession.review;
  if (!review || matchSession.reviewHandIndex !== null) {
    review = Diagnosis.review(state, {
      seed: matchSession.seed,
      scoringTable: scoringData,
    });
  }
  const finished = MatchPlay.finishSeriesHand(series, scoringData, { review });
  if (finished.ok) {
    matchSession.finalSettlement = finished.closingSettlement;
    matchSession.review = finished.record?.review ?? review;
    matchSession.reviewHandIndex = null;
    diagnosisUI.record(finished.record);
    defenseUI.capture(finished.record,state);
    trainingUI.collect([finished.record]);
    if (!finished.alreadyFinished) {
      progressUI.record(finished.record);
      matchSession.reviewIndex = 0;
      matchSession.endTab = "settlement";
      saveMatchSeries();
    }
  }
}

function onEnterMatchView() {
  if (!matchSession.series) {
    const saved = loadSavedMatchSeries();
    if (saved) {
      syncSessionFromSeries(saved);
      diagnosisUI.record(saved.history.at(-1));
      if (saved.status!=="playing") defenseUI.capture(saved.history.at(-1),saved.currentHand.state);
      trainingUI.collect(saved.history);
      const progress = MatchPlay.getSeriesProgress(saved);
      const roundText = formatSeriesRoundLabel(
        progress.circleNumber,
        progress.roundNumber,
        progress.totalSlots,
        progress.streak
      );
      matchSession.notice = saved.status === "series_ended"
        ? `已恢复上次大局战绩（共完成 ${saved.history.length} 把）。`
        : `已恢复上次大局进度：${roundText}（第 ${progress.handIndex} 把）。`;
      matchSession.endTab = saved.status === "series_ended" ? "series" : "settlement";
      renderMatch();
      scheduleMatchStep();
      return;
    }
    startNewMatch({ force: true });
    return;
  }
  renderMatch();
  scheduleMatchStep();
}

const compactTable = window.matchMedia("(max-width: 700px), (max-width: 950px) and (max-height: 500px)");
function focusMobileTable() {
  if (!compactTable.matches || $("#match-view").hidden || matchSession.state?.phase==="ended") return;
  $("#match-opening-box").open=false;
  $("#match-board").scrollIntoView({block:"start"});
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
  const copySync = MatchPlay.syncSeriesCopyDealer(matchSession.series, scoringData);
  if (copySync.triggered) {
    matchSession.notice = `${matchSession.notice} · 触发抄庄，${MATCH_SEAT_NAMES[state.dealer]}各付 5 分（已实时计入总分）`;
  }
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
    const isSeriesDone = matchSession.series?.status === "series_ended";
    if (state.endResult.type === "hu") {
      matchSession.notice = isSeriesDone
        ? `${MATCH_SEAT_NAMES[state.endResult.winner]}胡牌，本场大局全部结束！`
        : `${MATCH_SEAT_NAMES[state.endResult.winner]}胡牌，本把结束。`;
    } else {
      matchSession.notice = isSeriesDone
        ? "可摸区已空，本把臭庄，本场练习结束。"
        : "可摸区已空，本把臭庄（庄家继续连庄）。";
    }
  } else {
    saveMatchSeries();
  }
  renderMatch();
  for (let i=0;i<4;i++) {
    if (state.discards[i].length>previousDiscards[i]) {
      $("#match-seat-"+i+" .is-latest")?.classList.add("just-played");
    }
  }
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
    const action = MatchPlay.chooseAction(view,matchSession.series?.opponents);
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

function renderMatchSeriesBar(series) {
  const progressEl = $("#match-series-progress");
  const scoresEl = $("#match-series-scores");
  if (!series || !progressEl || !scoresEl) return;
  const progress = MatchPlay.getSeriesProgress(series);
  const pills = [];
  const roundText = progress.totalSlots === 1
    ? "单局练习"
    : `第 ${progress.circleNumber} 圈 · 第 ${progress.roundNumber}/${progress.totalSlots} 局`;
  pills.push(element("span", "match-series-pill is-primary", roundText));
  if (progress.streak > 0) {
    pills.push(element("span", "match-series-pill is-streak", `连庄 ×${progress.streak}`));
  }
  if (progress.handIndex > progress.roundNumber || series.status === "series_ended") {
    pills.push(element("span", "match-series-pill", `第 ${progress.handIndex} 把`));
  }
  if (series.status === "series_ended") {
    pills.push(element("span", "match-series-pill is-done", "大局已完赛"));
  }
  if (series.hasPendingScore) {
    pills.push(element("span", "match-series-pill is-warn", "含分值待核"));
  }
  progressEl.replaceChildren(...pills);

  scoresEl.replaceChildren(...[0, 1, 2, 3].map(seat => {
    const score = series.totals[seat] ?? 0;
    const chip = element("div", "match-series-score-chip");
    if (seat === series.dealer) chip.classList.add("is-dealer");
    if (score > 0) chip.classList.add("is-pos");
    else if (score < 0) chip.classList.add("is-neg");
    const nameEl = element("span", "match-series-score-name");
    nameEl.append(element("span", null, MATCH_SEAT_NAMES[seat]));
    if (seat === series.dealer) nameEl.append(element("span", "match-badge", "庄"));
    const valEl = element("strong", "match-series-score-val", formatSignedPoints(score));
    chip.append(nameEl, valEl);
    return chip;
  }));
}

function renderOpeningJingBox(state) {
  const opening = matchSession.openingSettlement;
  if (!opening || !opening.ok) {
    $("#match-opening-summary").textContent = "开局记分：无收付";
    $("#match-opening-detail").replaceChildren();
    return;
  }
  const names = [0, 1, 2, 3].map(seat => matchSeatLabel(seat, state.dealer));
  const formatJingScores = scores => scores
    .map((score, seat) => `${MATCH_SEAT_NAMES[seat]} ${score}分`)
    .join(" · ");
  const formatSeatDeltas = totals => totals
    .map((val, seat) => `${MATCH_SEAT_NAMES[seat]} ${formatSignedPoints(val)}`)
    .join(" · ");

  const lowerScoresText = formatJingScores(opening.openingJingScores);
  if (opening.lookback) {
    const lookbackText = formatJingScores(opening.lookback.jingScores);
    $("#match-opening-summary").textContent =
      `开局记分：回头一笑（${lookbackText}） → 下精（${lowerScoresText}）`;
  } else {
    $("#match-opening-summary").textContent = `开局下精（${lowerScoresText}）`;
  }

  const makeStepCard = ({ badge, title, pair, jingScores, totals, transfers, emptyText }) => {
    const card = element("div", "match-opening-step");
    const head = element("div", "match-opening-step-head");
    const titleWrap = element("div", "match-opening-step-title");
    if (badge) titleWrap.append(element("span", "match-opening-badge", badge));
    titleWrap.append(element("strong", null, title));
    if (pair) {
      const pairWrap = element("span", "match-opening-pair");
      pairWrap.append(
        element("span", null, "正"),
        tileFace(pair.primary, { size: "mini" }),
        element("span", null, "副"),
        tileFace(pair.secondary, { size: "mini" })
      );
      titleWrap.append(pairWrap);
    }
    head.append(titleWrap);
    card.append(head);

    const metrics = element("div", "match-opening-metrics");
    metrics.append(
      element("span", null, `精分：${formatJingScores(jingScores)}`),
      element("strong", null, `净分：${formatSeatDeltas(totals)}`)
    );
    card.append(metrics);

    if (!transfers.length) {
      card.append(element("p", "match-opening-empty", emptyText));
    } else {
      const list = element("ul", "match-opening-list");
      list.append(...transfers.map(({ reason, from, to, points }) => {
        const row = element("li");
        row.append(
          element("span", null, reason),
          element("strong", null, `${names[from]} 付 ${names[to]} ${points} 分`)
        );
        return row;
      }));
      card.append(list);
    }
    return card;
  };

  const detail = $("#match-opening-detail");
  const cards = [];
  if (opening.lookback) {
    cards.push(makeStepCard({
      badge: "第一步",
      title: "回头一笑（上把上精）",
      pair: opening.lookback.upperJing,
      jingScores: opening.lookback.jingScores,
      totals: opening.lookback.totals,
      transfers: opening.lookback.transfers,
      emptyText: "四家起手均无上一把上精，回头一笑无收付。",
    }));
  }
  cards.push(makeStepCard({
    badge: opening.lookback ? "第二步" : "开局",
    title: "本把下精",
    pair: opening.lower?.lowerJing ?? state.opening.lowerJing,
    jingScores: opening.openingJingScores,
    totals: opening.lower?.totals ?? opening.totals,
    transfers: opening.lower?.transfers ?? opening.transfers,
    emptyText: "四家起手均无本把下精，本项无收付。",
  }));
  if (opening.lookback) {
    const foot = element("p", "match-opening-total", `开局合计净分：${formatSeatDeltas(opening.totals)}（已实时计入大局总分）`);
    cards.push(foot);
  } else {
    const foot = element("p", "match-opening-total", "以上下精分已实时计入大局总分。");
    cards.push(foot);
  }
  detail.replaceChildren(...cards);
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
  if (seat && matchSession.series?.opponents!=="balanced") {
    const style=MatchPlay.seatStyle(matchSession.series?.opponents,seat);
    nameWrap.append(element("span","opponent-style",MatchPlay.styles[style]));
  }
  if (seat === view.dealer) nameWrap.append(element("span", "match-badge", "庄"));
  if (isActive) nameWrap.append(element("span", "match-badge turn", "行动"));
  const rightMeta = element("span", "match-seat-meta");
  if (matchSession.series) {
    const seatTotal = matchSession.series.totals[seat] ?? 0;
    const scoreTag = element("span", "match-seat-score", formatSignedPoints(seatTotal));
    if (seatTotal > 0) scoreTag.classList.add("is-pos");
    else if (seatTotal < 0) scoreTag.classList.add("is-neg");
    rightMeta.append(scoreTag);
  }
  rightMeta.append(element("span", "match-seat-count", `手牌 ${view.handCounts[seat]} 张`));
  head.append(nameWrap, rightMeta);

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
  const updateRisk = defenseUI.live(view, canDiscard && matchSession.liveHintEnabled);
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

  const last=matchSession.latestDiscard;
  const incoming=view.pending ? MATCH_SEAT_NAMES[view.pending.fromSeat]+"来牌 "+labels[view.pending.tile] :
    last ? MATCH_SEAT_NAMES[last.seat]+"打出 "+labels[last.tile] : "";
  if (compactTable.matches && incoming) $("#match-hand-meta").textContent=incoming;
  const updateTurnSelectionUI = () => {
    const selectedObj = tiles.find(item => item.id === matchSession.selectedTileId);
    for (const child of $("#match-hand").children) {
      const isSelected = canDiscard && Number(child.dataset.tileId) === matchSession.selectedTileId;
      child.setAttribute("aria-pressed", String(isSelected));
    }
    if (canDiscard) {
      updateRisk(selectedObj?.tile);
      hint.textContent = selectedObj
        ? `已选 ${labels[selectedObj.tile]}，点击「确认出牌」打出。`
        : "请点选一张手牌打出，或执行当前可用的杠／胡操作。";
      if (discardBtn) {
        discardBtn.disabled = !selectedObj;
        if (compactTable.matches) {
          discardBtn.textContent=selectedObj?"确认打 "+labels[selectedObj.tile]:"确认出牌";
          hint.textContent=selectedObj?"已选 "+labels[selectedObj.tile]+" · 再点取消":"点选手牌，再确认出牌";
        }
      }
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
  if (matchSession.liveHintEnabled && view.phase==="discard_response" && MatchOdds.actions(view).length>1) {
    const compare=element("button","quiet-button","推演取舍");
    compare.type="button";
    compare.onclick=()=>defenseUI.response(view);
    buttonsWrap.append(compare);
  }
}

function renderMatchSettlement(state, settlement) {
  const section = $("#match-settlement");
  const series = matchSession.series;
  if (!settlement || !series) {
    section.hidden = true;
    $("#match-review").hidden = true;
    $("#match-series-panel").hidden = true;
    return;
  }
  section.hidden = false;
  const latestRecord = series.history[series.history.length - 1] ?? null;
  const reviewCount = matchSession.review?.ok ? matchSession.review.items.length : 0;
  $("#match-tab-review").textContent = `关键复盘（${reviewCount}）`;
  $("#match-tab-series").textContent = series.status === "series_ended"
    ? `大局总结（${series.history.length} 把）`
    : `大局战绩（${series.history.length} 把）`;

  trainingTools.local(series);
  const showingReview = matchSession.endTab === "review";
  diagnosisUI.strip(matchSession.review, matchSession.reviewHandIndex ?? latestRecord?.handIndex);
  defenseUI.strip(matchSession.reviewHandIndex===null ? latestRecord :
    series.history.find(h=>h.handIndex===matchSession.reviewHandIndex));
  const showingSeries = matchSession.endTab === "series";
  const showingSettlement = !showingReview && !showingSeries;
  $("#match-tab-settlement").setAttribute("aria-selected", String(showingSettlement));
  $("#match-tab-review").setAttribute("aria-selected", String(showingReview));
  $("#match-tab-series").setAttribute("aria-selected", String(showingSeries));
  $("#match-tab-series").classList.toggle("is-highlight", series.status === "series_ended" && !showingSeries);
  $("#match-settlement-panel").hidden = !showingSettlement;

  const restartBtn = $("#match-restart");
  if (series.status === "hand_ended" && series.nextHandPlan) {
    const plan = series.nextHandPlan;
    if (plan.reason === "dealer_win_keep") {
      restartBtn.textContent = `进入下一把（${MATCH_SEAT_NAMES[plan.dealer]}连庄 · 第 ${plan.slotIndex + 1} 局） →`;
    } else if (plan.reason === "draw_keep") {
      restartBtn.textContent = `进入下一把（臭庄保庄 · 第 ${plan.slotIndex + 1} 局） →`;
    } else {
      const nextCircle = Math.floor(plan.slotIndex / 4) + 1;
      restartBtn.textContent = `进入第 ${nextCircle} 圈 · 第 ${plan.slotIndex + 1} 局 →`;
    }
  } else if (series.status === "series_ended" && !showingSeries) {
    restartBtn.textContent = "查看大局总结 →";
  } else {
    restartBtn.textContent = "新开一大局 ↻";
  }

  if (!settlement.ok) {
    $("#match-settlement-tag").textContent = "本把结算";
    $("#match-settlement-title").textContent = "未能生成结算明细";
    $("#match-settlement-summary").textContent = (settlement.issues || ["结算数据异常"]).join("；");
    $("#match-pending-alert").hidden = true;
    $("#match-closing-totals").replaceChildren();
    $("#match-score-totals").replaceChildren();
    $("#match-hand-stage-summary").replaceChildren();
    $("#match-jing-breakdown").replaceChildren();
    $("#match-score-transfers").replaceChildren();
    $("#match-reveal-hands").replaceChildren();
    renderMatchReview(matchSession.review, showingReview);
    renderMatchSeriesPanel(series, showingSeries);
    return;
  }

  const players = [0, 1, 2, 3].map(seat => matchSeatLabel(seat, state.dealer));
  const progress = MatchPlay.getSeriesProgress(series);
  const roundPrefix = formatSeriesRoundLabel(
    latestRecord?.circleNumber ?? progress.circleNumber,
    latestRecord?.roundNumber ?? progress.roundNumber,
    progress.totalSlots,
    latestRecord?.streak ?? progress.streak
  );
  const transitionText = nextHandTransitionNote(latestRecord, series);

  if (settlement.endType === "hu") {
    const { winner, method, source, pattern, winningTile } = settlement.win;
    $("#match-settlement-tag").textContent = `${roundPrefix} · 第 ${latestRecord?.handIndex ?? progress.handIndex} 把 · 胡牌终局`;
    if (method === "draw") {
      $("#match-settlement-title").textContent = `${MATCH_SEAT_NAMES[winner]}自摸 · ${pattern}`;
      const tileNote = winningTile !== null ? `胡牌张为 ${labels[winningTile]}。` : "";
      $("#match-settlement-summary").textContent = `${tileNote}${transitionText}`;
    } else if (method === "rob_kong") {
      $("#match-settlement-title").textContent = `${MATCH_SEAT_NAMES[winner]}抢杠胡 · ${pattern}`;
      $("#match-settlement-summary").textContent = `${MATCH_SEAT_NAMES[source]}补杠 ${labels[winningTile]} 被抢胡。${transitionText}`;
    } else {
      $("#match-settlement-title").textContent = `${MATCH_SEAT_NAMES[winner]}胡牌 · ${pattern}`;
      $("#match-settlement-summary").textContent = `${MATCH_SEAT_NAMES[source]}点炮 ${labels[winningTile]}。${transitionText}`;
    }
  } else {
    $("#match-settlement-tag").textContent = `${roundPrefix} · 第 ${latestRecord?.handIndex ?? progress.handIndex} 把 · 臭庄终局`;
    $("#match-settlement-title").textContent = "本把臭庄（可摸区已空）";
    $("#match-settlement-summary").textContent = `无胡牌分，终局结算上精。${transitionText}`;
  }

  const pendingAlert = $("#match-pending-alert");
  if (settlement.win?.scorePending) {
    pendingAlert.hidden = false;
    pendingAlert.textContent = `分值待核：${settlement.win.pendingReason}。已确认的回头一笑、下精、抄庄与上精已照常计入总分，可继续下一把。`;
  } else {
    pendingAlert.hidden = true;
    pendingAlert.textContent = "";
  }

  $("#match-closing-caption").textContent = settlement.endType === "hu"
    ? "本把终局得分（胡牌分 + 上精分）"
    : "本把终局得分（臭庄 · 仅上精分）";
  renderScoreTotals($("#match-closing-totals"), settlement.totals, players);

  $("#match-cumulative-caption").textContent = series.hasPendingScore
    ? "大局累计总分（含分值待核项）"
    : "大局累计总分";
  renderScoreTotals($("#match-score-totals"), series.totals, players);

  const stageSummary = $("#match-hand-stage-summary");
  if (latestRecord) {
    const rows = [];
    if (latestRecord.prevUpperJing) {
      rows.push(["开局回头一笑", latestRecord.lookbackTotals]);
    }
    rows.push(["开局下精", latestRecord.openingLowerTotals]);
    if (latestRecord.copyDealer) {
      rows.push(["局中抄庄", latestRecord.copyDealerTotals]);
    }
    rows.push([settlement.endType === "hu" ? "终局（胡牌+上精）" : "终局（上精）", latestRecord.closingWinAndJingTotals]);
    rows.push(["本把合计", latestRecord.handTotals, true]);

    const table = element("table", "match-stage-table");
    const thead = element("thead");
    const headRow = element("tr");
    headRow.append(element("th", null, "本把分项"), ...[0, 1, 2, 3].map(seat => element("th", null, MATCH_SEAT_NAMES[seat])));
    thead.append(headRow);
    const tbody = element("tbody");
    for (const [label, vec, isTotal] of rows) {
      const tr = element("tr", isTotal ? "is-total" : null);
      tr.append(element("td", null, label), ...vec.map(val => {
        const td = element("td", null, formatSignedPoints(val));
        if (val > 0) td.classList.add("is-pos");
        else if (val < 0) td.classList.add("is-neg");
        return td;
      }));
      tbody.append(tr);
    }
    table.append(thead, tbody);
    stageSummary.replaceChildren(table);
  } else {
    stageSummary.replaceChildren();
  }

  const jingSummary = $("#match-jing-breakdown");
  const openingScores = matchSession.openingSettlement?.openingJingScores ?? [0, 0, 0, 0];
  const openLine = openingScores.map((score, seat) => `${MATCH_SEAT_NAMES[seat]} ${score}`).join("、");
  const closeLine = settlement.closingJingScores.map((score, seat) => `${MATCH_SEAT_NAMES[seat]} ${score}`).join("、");
  const jingItems = [];
  if (matchSession.openingSettlement?.lookback) {
    const lbLine = matchSession.openingSettlement.lookback.jingScores
      .map((score, seat) => `${MATCH_SEAT_NAMES[seat]} ${score}`).join("、");
    jingItems.push(element("span", null, `回头一笑精分：${lbLine}`));
  }
  jingItems.push(
    element("span", null, `开局下精分：${openLine}`),
    element("span", null, `终局上精分：${closeLine}`),
    element("span", null, series.currentHand?.copyDealerApplied ? "抄庄：已触发（庄家各付 5 分）" : "抄庄：未触发")
  );
  jingSummary.replaceChildren(...jingItems);

  const combinedTransfers = [
    ...(matchSession.openingSettlement?.transfers ?? []),
    ...(series.currentHand?.copyDealerTransfers ?? []),
    ...(settlement.transfers ?? []),
  ];
  renderScoreTransfers($("#match-score-transfers"), combinedTransfers, players);
  $("#match-score-details").open = true;

  const reveal = $("#match-reveal-hands");
  const upperJing = state.opening.upperJing;
  reveal.replaceChildren(...[0, 1, 2, 3].map(seat => {
    const card = element("div", "match-reveal-seat");
    const head = element("div", "match-reveal-head");
    const roleNote = settlement.endType === "hu" && settlement.win.winner === seat ? " · 胡家" : "";
    head.append(
      element("span", null, `${players[seat]}${roleNote}`),
      element(
        "span",
        null,
        `上精 ${settlement.closingJingScores[seat]} 分 · 终局 ${formatSignedPoints(settlement.totals[seat])} · 累计 ${formatSignedPoints(series.totals[seat])}`
      )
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
  renderMatchSeriesPanel(series, showingSeries);
}

function renderMatchSeriesPanel(series, visible = true) {
  const panel = $("#match-series-panel");
  if (!panel) return;
  if (!series || !visible) {
    panel.hidden = true;
    return;
  }
  panel.hidden = false;
  const progress = MatchPlay.getSeriesProgress(series);
  const history = series.history || [];

  const banner = $("#match-series-banner");
  banner.className = `match-series-banner${series.status === "series_ended" ? " is-complete" : ""}`;
  const bannerText = series.status === "series_ended"
    ? `${progress.modeLabel}已全部完成！共打满 ${progress.totalSlots} 个庄位、实打 ${history.length} 把。${series.hasPendingScore ? "（含分值待核项）" : ""}`
    : `${progress.modeLabel}进行中：已完成 ${history.length} 把，当前位于第 ${progress.circleNumber} 圈 · 第 ${progress.roundNumber}/${progress.totalSlots} 局。`;
  banner.textContent = bannerText;

  const winCounts = [0, 0, 0, 0];
  const selfDrawCounts = [0, 0, 0, 0];
  let drawHands = 0;
  let streakHands = 0;
  for (const rec of history) {
    if (rec.streak > 0) streakHands++;
    if (rec.endType !== "hu") {
      drawHands++;
    } else if (rec.winSummary && Number.isInteger(rec.winSummary.winner)) {
      winCounts[rec.winSummary.winner]++;
      if (rec.winSummary.method === "draw") selfDrawCounts[rec.winSummary.winner]++;
    }
  }

  const ranking = [0, 1, 2, 3]
    .map(seat => ({ seat, total: series.totals[seat] ?? 0, wins: winCounts[seat], selfDraws: selfDrawCounts[seat] }))
    .sort((left, right) => right.total - left.total || left.seat - right.seat);

  let lastScore = null;
  let currentRank = 0;
  $("#match-series-ranking").replaceChildren(...ranking.map((entry, idx) => {
    if (entry.total !== lastScore) {
      currentRank = idx + 1;
      lastScore = entry.total;
    }
    const card = element("div", `match-rank-card${entry.seat === 0 ? " is-self" : ""}${currentRank === 1 ? " is-first" : ""}`);
    const head = element("div", "match-rank-head");
    head.append(
      element("span", "match-rank-pos", `第 ${currentRank} 名`),
      element("strong", null, MATCH_SEAT_NAMES[entry.seat])
    );
    const scoreEl = element("div", "match-rank-score", formatSignedPoints(entry.total));
    if (entry.total > 0) scoreEl.classList.add("is-pos");
    else if (entry.total < 0) scoreEl.classList.add("is-neg");
    const metaEl = element("div", "match-rank-meta", `胡牌 ${entry.wins} 次 · 自摸 ${entry.selfDraws} 次`);
    card.append(head, scoreEl, metaEl);
    return card;
  }));

  const statsEl = $("#match-series-stats");
  statsEl.replaceChildren(
    element("span", null, `局制：${progress.modeLabel}`),
    element("span", null, `实打把数：${history.length} 把`),
    element("span", null, `连庄/保庄把数：${streakHands} 把`),
    element("span", null, `臭庄：${drawHands} 把`),
    element("span", null, `你的胡牌：${winCounts[0]} 次`)
  );

  const ledgerEl = $("#match-series-ledger");
  if (!history.length) {
    ledgerEl.replaceChildren(element("p", "small-print", "暂无已完成的对局流水。"));
    return;
  }

  const list = element("div", "match-ledger-list");
  list.append(...history.map(record => {
    const card = element("article", "match-ledger-card");
    const top = element("div", "match-ledger-top");
    const roundBadge = formatSeriesRoundLabel(
      record.circleNumber,
      record.roundNumber,
      series.totalSlots,
      record.streak
    );
    let outcomeText = "臭庄";
    if (record.endType === "hu" && record.winSummary) {
      const { winner, method, pattern, scorePending } = record.winSummary;
      const verb = method === "draw" ? "自摸" : method === "rob_kong" ? "抢杠胡" : "胡";
      outcomeText = `${MATCH_SEAT_NAMES[winner]}${verb} · ${pattern}${scorePending ? "（待核）" : ""}`;
    }
    const titleBox = element("div", "match-ledger-title");
    titleBox.append(
      element("strong", null, `第 ${record.handIndex} 把 · ${roundBadge}`),
      element("span", "match-ledger-outcome", `庄：${MATCH_SEAT_NAMES[record.dealer]} · ${outcomeText}`)
    );
    top.append(titleBox);

    if (record.review?.ok) {
      const count = record.review.items?.length ?? 0;
      const btn = element("button", "quiet-button match-ledger-review-btn", `复盘（${count}）`);
      btn.type = "button";
      btn.addEventListener("click", () => {
        matchSession.review = record.review;
        matchSession.reviewHandIndex = record.handIndex;
        matchSession.reviewIndex = 0;
        matchSession.endTab = "review";
        renderMatchSettlement(matchSession.state, matchSession.finalSettlement);
      });
      top.append(btn);
    }
    card.append(top);

    const fmtVec = vec => vec.map((val, seat) => `${MATCH_SEAT_NAMES[seat]}${formatSignedPoints(val)}`).join(" / ");
    const rows = element("div", "match-ledger-rows");
    if (record.prevUpperJing) {
      rows.append(element("div", "match-ledger-row", `回头一笑：${fmtVec(record.lookbackTotals)}`));
    }
    rows.append(element("div", "match-ledger-row", `下精：${fmtVec(record.openingLowerTotals)}`));
    if (record.copyDealer) {
      rows.append(element("div", "match-ledger-row", `抄庄：${fmtVec(record.copyDealerTotals)}`));
    }
    rows.append(
      element("div", "match-ledger-row", `终局（胡+上精）：${fmtVec(record.closingWinAndJingTotals)}`),
      element("div", "match-ledger-row is-emphasis", `本把合计：${fmtVec(record.handTotals)} · 累计：${fmtVec(record.cumulativeTotalsAfter)}`)
    );
    card.append(rows);
    return card;
  }));
  ledgerEl.replaceChildren(list);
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

function renderDualAnalysisSection(dual, upperJing, hand, hasDiagnosis) {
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
  const lesson = dual.diverged ? "wall" : dual.highScoreRoute ? "value" :
    dual.mode === "tenpai" ? "shape" : dual.mode === "ishanten" ? "speed" : "blocks";
  const actual = dual.table.actualOption;
  const alternative = dual.table.options.find(o => o.discard !== actual?.discard);
  if (!hasDiagnosis) box.append(academyUI.coach(lesson, actual, alternative, "match", hand, upperJing.primary));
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

  const banner = $("#match-review-hand-banner");
  if (banner) {
    if (matchSession.reviewHandIndex !== null && matchSession.series) {
      const rec = matchSession.series.history.find(item => item.handIndex === matchSession.reviewHandIndex);
      banner.hidden = false;
      const label = rec
        ? `正在回看历史复盘：第 ${rec.handIndex} 把（${formatSeriesRoundLabel(rec.circleNumber, rec.roundNumber, matchSession.series.totalSlots, rec.streak)}）`
        : `正在回看第 ${matchSession.reviewHandIndex} 把复盘`;
      const backBtn = element("button", "quiet-button", "返回大局战绩");
      backBtn.type = "button";
      backBtn.addEventListener("click", () => {
        matchSession.reviewHandIndex = null;
        const latest = matchSession.series?.history?.[matchSession.series.history.length - 1];
        if (latest?.review) matchSession.review = latest.review;
        matchSession.endTab = "series";
        renderMatchSettlement(matchSession.state, matchSession.finalSettlement);
      });
      banner.replaceChildren(element("span", null, label), backBtn);
    } else {
      banner.hidden = true;
      banner.replaceChildren();
    }
  }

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

  const decision = review.decisions?.find?.(row => row?.seq === current.eventSeq);
  if (current.analysis?.meld || current.analysis?.hu) {
    titleGroup.append(element("p",null,"决策评分 · 暂不评分。原选"+formatReviewAction(current.actualAction,snapshot)+
      "，当时可选 "+summarizeLegalActions(snapshot.legalActions).join("、")+"。吃碰杠或过胡缺少同条件的净收益比较。"));
  }
  if (Diagnosis.validRow(decision)) {
    const grade = defenseUI.grade(decision);
    titleGroup.append(element("p",null,"舍牌评分 v1 · "+grade.label+"。"+grade.detail));
    detailEl.append(diagnosisUI.reviewBlock(decision));
  }
  if (current.analysis.dual) {
    detailEl.append(renderDualAnalysisSection(current.analysis.dual, upperJing, snapshot.hand.map(item => item.tile), Diagnosis.validRow(decision)));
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

  if (!Diagnosis.validRow(decision) && !current.analysis.dual && (current.analysis.hu || current.analysis.meld)) {
    detailEl.append(academyUI.coach(current.analysis.hu ? "value" : "defend", null, null, "match"));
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

  const profile=matchSession.series?.opponents??"balanced";
  $("#opponent-note").textContent=({
    basic:"入门电脑看对子和邻张，碰非精牌，不主动吃牌。",
    balanced:"均衡电脑会比较听口、牌形与吃碰收益。可随时换对手，下一次行动生效。",
    attack:"进攻电脑更常吃碰，适合练习看副露。",
    careful:"稳健电脑减少吃碰，在中后盘更重视危险牌。",
    mixed:"下家偏进攻，对家打均衡，上家偏稳健。"
  })[profile]+(profile==="balanced"?"":" 推演可选续打风格，风险以均衡模型为基准，入门桌前中段另作校准。");
  $("#match-table").classList.toggle("in-play",view.phase!=="ended");
  renderMatchSeriesBar(matchSession.series);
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

const academyUI = createAcademyUI();
const diagnosisUI = createDiagnosisUI();
const progressUI = createProgressUI();
const defenseUI = createDefenseUI();
const trainingUI = createMatchTrainingUI();
const trainingTools = createTrainingTools();
$("#show-academy").addEventListener("click", () => academyUI.home());
initPracticePicker();
loadMistakes();
$("#show-practice").addEventListener("click", showPractice);
$("#show-analysis").addEventListener("click", () => showView("analysis"));
$("#show-mistakes").addEventListener("click", showMistakes);
const online = initOnline();
$("#show-online").addEventListener("click", () => showView("online"));
$("#show-match").addEventListener("click", () => showView("match"));
$("#match-start").addEventListener("click", () => startNewMatch());
$("#match-opponents").addEventListener("change",event=>{
  if (!matchSession.series) return;
  matchSession.series.opponents=event.target.value;
  saveMatchSeries();
  renderMatch();
});
$("#match-series-mode").addEventListener("change", event => {
  startNewMatch({ mode: event.target.value });
});
$("#match-restart").addEventListener("click", () => {
  if (matchSession.series?.status === "hand_ended") {
    startNextHandInSeries();
  } else if (matchSession.series?.status === "series_ended" && matchSession.endTab !== "series") {
    matchSession.endTab = "series";
    renderMatchSettlement(matchSession.state, matchSession.finalSettlement);
  } else {
    startNewMatch({ force: true });
  }
});
$("#match-live-hint-toggle").addEventListener("change", event => {
  matchSession.liveHintEnabled = event.target.checked;
  renderMatch();
});
function resetMatchReviewToLatest() {
  if (matchSession.reviewHandIndex !== null && matchSession.series) {
    matchSession.reviewHandIndex = null;
    const latest = matchSession.series.history[matchSession.series.history.length - 1];
    if (latest?.review) matchSession.review = latest.review;
    matchSession.reviewIndex = 0;
  }
}
$("#match-tab-settlement").addEventListener("click", () => {
  resetMatchReviewToLatest();
  matchSession.endTab = "settlement";
  renderMatchSettlement(matchSession.state, matchSession.finalSettlement);
});
$("#match-tab-review").addEventListener("click", () => {
  resetMatchReviewToLatest();
  matchSession.endTab = "review";
  renderMatchSettlement(matchSession.state, matchSession.finalSettlement);
});
$("#match-tab-series").addEventListener("click", () => {
  resetMatchReviewToLatest();
  matchSession.endTab = "series";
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
if ($("#training-pack")) {
  document.title = "南昌麻将 · 个人实战重练";
  $(".brand-detail").textContent = "个人重练";
  showMistakes();
}

if (location.hash==="#online" || /^#room=\d{6}$/.test(location.hash)) showView("online");
