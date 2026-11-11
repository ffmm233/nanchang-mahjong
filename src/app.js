const $ = selector => document.querySelector(selector);
const progressKey = "nanchang-mahjong-practice-1";
const ruleKey = "nanchang-mahjong-rules-1";
const baseRules = JSON.parse($("#rules-data").textContent);
const { labels, nextJing } = Mahjong;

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
function readProgress() {
  try {
    const saved = JSON.parse(storageGet(progressKey));
    if (!saved || !Array.isArray(saved.answers) || !Number.isInteger(saved.position)) return;
    if (saved.answers.length > questions.length || saved.position < 0 || saved.position > saved.answers.length) return;
    if (!saved.answers.every((tile, index) => questions[index].hand.includes(tile))) return;
    return saved;
  } catch {
    return undefined;
  }
}

let practice = readProgress() ?? { position: 0, answers: [] };
let selection = -1;
const analytics = new Map();
function analysesAt(position) {
  if (!analytics.has(position)) {
    const { hand, jing } = questions[position];
    analytics.set(position, Mahjong.analyze(hand, jing));
  }
  return analytics.get(position);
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
  const node = element(options.button ? "button" : "span", `tile${options.button ? "" : " small"}`);
  if (options.button) {
    node.type = "button";
    node.setAttribute("aria-pressed", "false");
    node.setAttribute("aria-label", labels[tile] + (options.jing ? `（${options.jing}精）` : ""));
  } else {
    node.setAttribute("role", "img");
    node.setAttribute("aria-label", labels[tile]);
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
  $("#progress-text").textContent = `${practice.answers.length} / ${questions.length}`;
  $("#progress").value = practice.answers.length;
  $("#progress").max = questions.length;
}

function renderQuestion() {
  showProgress();
  const finished = practice.position === questions.length;
  $("#practice").hidden = finished;
  $("#finished").hidden = !finished;
  if (finished) {
    const matches = practice.answers.filter((tile, index) => {
      const all = analysesAt(index);
      return all.find(option => option.discard === tile).total === all[0].total;
    }).length;
    $("#finished-title").textContent = `练完 ${questions.length} 道出牌题`;
    $("#finished-summary").textContent = `${matches} 题选到了余张最多的打法。`;
    return;
  }
  const { hand, jing } = questions[practice.position];
  $("#question-number").textContent = `第 ${practice.position + 1} 题`;
  const rack = $("#jing-rack");
  rack.replaceChildren(...[[jing, "正精"], [nextJing(jing), "副精"]].map(([tile, role]) => {
    const group = element("div", "jing-item");
    group.append(element("span", null, role), tileFace(tile));
    return group;
  }));
  selection = -1;
  const answered = practice.answers.length > practice.position;
  if (answered) selection = hand.indexOf(practice.answers[practice.position]);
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
  if (answered) renderResult();
}

function waitChip(wait) {
  const chip = element("span", "wait-chip");
  const typeText = wait.types.join("、");
  chip.title = typeText;
  chip.setAttribute("aria-label", `${labels[wait.tile]}，最多 ${wait.copies} 张，可成${typeText}`);
  chip.append(element("span", null, labels[wait.tile]), element("b", null, `×${wait.copies}`));
  return chip;
}

function comparison(title, option) {
  const section = element("section", "comparison");
  const heading = element("h3", "comparison-title", title);
  heading.append(element("span", null, option.total ? `听 ${option.waits.length} 种 · 最多 ${option.total} 张` : "下一摸不能胡"));
  section.append(heading);
  if (option.waits.length) {
    const waits = element("div", "waits");
    waits.append(...option.waits.map(waitChip));
    section.append(waits);
    const types = [...new Set(option.waits.flatMap(wait => wait.types))];
    section.append(element("p", "small-print", `可成${types.join("、")}`));
  }
  return section;
}

function renderResult() {
  const all = analysesAt(practice.position);
  const chosen = all.find(option => option.discard === practice.answers[practice.position]);
  const best = all[0];
  const tied = all.filter(option => option.total === best.total);
  const correct = chosen.total === best.total;
  $("#result-topic").textContent = questions[practice.position].topic;
  $("#result-title").textContent = correct ? `打 ${labels[chosen.discard]}，余张最多` : `推荐打 ${labels[best.discard]}`;
  $("#result-summary").textContent = correct
    ? (tied.length > 1 ? `并列打法有 ${tied.map(option => labels[option.discard]).join("、")}。` : `下一摸有 ${best.waits.length} 种牌能胡。`)
    : (chosen.total
      ? `打 ${labels[best.discard]} 比打 ${labels[chosen.discard]} 最多多 ${best.total - chosen.total} 张可胡牌。`
      : `打 ${labels[chosen.discard]} 后还没听牌。打 ${labels[best.discard]} 后下一摸就有机会胡。`);
  const columns = [comparison(`你打的 · ${labels[chosen.discard]}`, chosen)];
  if (!correct) columns.push(comparison(`推荐 · ${labels[best.discard]}`, best));
  $("#comparisons").replaceChildren(...columns);
  const details = $("#all-discards");
  details.parentElement.open = false;
  details.replaceChildren(...all.map(option => {
    const row = element("div", "discard-row");
    const names = option.waits.map(wait => `${labels[wait.tile]}×${wait.copies}`).join("、");
    row.append(element("strong", null, labels[option.discard]), element("span", null, `${option.total} 张`),
      element("span", null, names || "未听牌"));
    return row;
  }));
  $("#next").firstChild.textContent = practice.position + 1 === questions.length ? "查看结果 " : "下一题 ";
}

$("#submit").addEventListener("click", () => {
  if (selection < 0 || practice.answers.length !== practice.position) return;
  practice.answers.push(questions[practice.position].hand[selection]);
  storageSet(progressKey, JSON.stringify(practice));
  renderQuestion();
  $("#result-title").focus({ preventScroll: true });
  $("#result").scrollIntoView({ block: "nearest" });
});
$("#next").addEventListener("click", () => {
  practice.position++;
  storageSet(progressKey, JSON.stringify(practice));
  renderQuestion();
  if (practice.position === questions.length) {
    $("#finished-title").focus();
  } else {
    $("#hand").firstElementChild.focus({ preventScroll: true });
    $("#practice").scrollIntoView({ block: "nearest" });
  }
});
$("#restart").addEventListener("click", () => {
  practice = { position: 0, answers: [] };
  storageSet(progressKey, JSON.stringify(practice));
  renderQuestion();
  $("#hand").firstElementChild.focus();
});

let draft = storageGet(ruleKey) ?? baseRules;
let editing = false;
const dialog = $("#rules-dialog");
function inlineMarkdown(node, line) {
  const tokens = line.split(/(\*\*[^*]+\*\*|\[[^\]]+\]\(https?:\/\/[^\s)]+\))/g);
  for (const token of tokens) {
    const link = /^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(token);
    if (link) {
      const anchor = element("a", null, link[1]);
      anchor.href = link[2];
      anchor.target = "_blank";
      anchor.rel = "noreferrer";
      node.append(anchor);
    } else if (token.startsWith("**") && token.endsWith("**")) {
      node.append(element("strong", null, token.slice(2, -2)));
    } else {
      node.append(token);
    }
  }
}
function renderRules() {
  const preview = $("#rule-preview");
  preview.replaceChildren();
  let list;
  for (const raw of draft.split(/\r?\n/)) {
    const line = raw.trim();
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
    const heading = /^#{1,6}\s+/.exec(line);
    const tag = heading ? (heading[0].trim().length === 1 ? "h2" : "h3") : "p";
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
  $("#edit-rules").textContent = editing ? "保存草稿" : "编辑文档";
  if (editing) {
    $("#rule-editor").value = draft;
    $("#rule-editor").focus();
  } else {
    renderRules();
  }
}
$("#open-rules").addEventListener("click", () => {
  $("#rule-status").textContent = "草稿保存在当前浏览器，可导出给我更新判题。";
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
  setRuleMode(false);
  $("#rule-status").textContent = saved ? "已保存规则草稿。" : "草稿已保留在本页。请导出文档以便下次使用。";
});
$("#cancel-rules").addEventListener("click", () => setRuleMode(false));
$("#download-rules").addEventListener("click", () => {
  const blob = new Blob([editing ? $("#rule-editor").value : draft], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = element("a");
  link.href = url;
  link.download = "南昌麻将规则.md";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

renderQuestion();
