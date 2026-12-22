function createAcademyUI() {
  const { lessons, drills, catalog, stages } = Academy;
  const root = $("#academy-root");
  const key = "nanchang-mahjong-academy-1";
  const saved = parseLocalRecord(storageGet(key));
  const answers = new Map();
  for (const q of catalog.values()) {
    const value = saved?.answers?.[q.id];
    if (Number.isInteger(value) && (q.hand ? q.hand.includes(value) : value >= 0 && value < q.choices.length)) {
      answers.set(q.id, value);
    }
  }
  let last = catalog.get(saved?.last);
  let origin = null;
  const course = id => lessons.find(l => l.id === id);
  const setFor = q => q.hand ? drills : course(q.lesson).questions;
  const done = qs => qs.filter(q => answers.has(q.id)).length;
  const remaining = qs => qs.find(q => !answers.has(q.id));
  const subtitle = q => (q.hand ? "拆搭专项" : course(q.lesson).title) + " · 第 " + (setFor(q).indexOf(q) + 1) + " 题";
  function save() {
    $("#academy-storage").hidden = storageSet(key, JSON.stringify({ last: last?.id, answers: Object.fromEntries(answers) }));
  }
  function button(text, fn, css = "quiet-button") {
    const b = element("button", css, text);
    b.type = "button";
    b.addEventListener("click", fn);
    return b;
  }
  function pile(example) {
    const row = element("div", "school-tiles");
    for (const group of example.split(" ")) {
      const part = element("span");
      part.append(...Academy.tiles(group).map(t => tileFace(t)));
      row.append(part);
    }
    return row;
  }
  function focus(node) {
    node.tabIndex = -1;
    node.focus({ preventScroll: true });
    node.scrollIntoView({ block: "nearest" });
  }
  function page(title, eyebrow, back) {
    showView("academy");
    root.replaceChildren();
    const head = element("div", "school-head");
    const text = element("div");
    const h = element("h1", null, title);
    text.append(element("p", "variant", eyebrow), h);
    head.append(text);
    const links = element("div", "school-actions");
    if (back) links.append(button(back[0], back[1]));
    if (origin) links.append(button(origin.label, origin.go));
    head.append(links);
    root.append(head);
    focus(h);
    window.scrollTo(0, 0);
  }
  function home() {
    origin = null;
    page("麻将学堂", "南昌麻将 · 已答 " + answers.size + " / " + catalog.size + " 题");
    root.querySelector(".school-head .school-actions").append(button("个人技术诊断", () => diagnosisUI.open()),
      button("防守与读牌", () => defenseUI.home()));
    const banner = element("div", "table school-banner");
    const copy = element("div");
    copy.append(element("p", "question-number", "拆搭专项  ·  " + done(drills) + " / " + drills.length),
      element("h2", null, "还没听牌，先拆哪一搭？"),
      element("p", null, "从 14 张手牌里选一张，比较拆完后还能进什么。"));
    const actions = element("div", "school-actions");
    actions.append(button(remaining(drills) ? "练拆搭 →" : "再练拆搭 →", startDrills, "primary"), button("拆搭教练", examples), button("学筋线", () => read(course("line"))));
    copy.append(actions);
    banner.append(copy, pile("12万 45万 46筒"));
    root.append(banner);
    if (last) {
      const next = answers.has(last.id) ? remaining(setFor(last)) ?? last : last;
      root.append(button((answers.has(next.id) ? "回看解析 · " : "继续练习 · ") + subtitle(next), () => ask(next), "quiet-button school-continue"));
    }
    const tools = element("div", "school-head");
    const input = element("input", "school-search");
    input.type = "search";
    input.placeholder = "查术语，如嵌张、筋线、德国";
    input.setAttribute("aria-label", "查术语");
    tools.append(element("h2", null, "六阶段课程"), input);
    const list = element("div", "school-list");
    const terms = element("details", "school-terms");
    const summary = element("summary", null, "常用术语速查");
    const definitions = element("div");
    terms.append(summary, definitions);
    root.append(tools, terms, list);
    function filter() {
      list.replaceChildren();
      definitions.replaceChildren();
      const search = input.value.trim();
      const matchesById = new Set();
      for (const [term, meaning, id] of Academy.glossary) {
        if (!term.includes(search)) continue;
        matchesById.add(id);
        const entry = button("", () => read(course(id)), "school-term");
        entry.append(element("strong", null, term + "  ›"), element("span", null, meaning));
        definitions.append(entry);
      }
      terms.hidden = !definitions.children.length;
      terms.open = Boolean(search);
      stages.forEach((name, i) => {
        const matches = lessons.filter(l => l.stage === i &&
          (matchesById.has(l.id) || [name, l.title, l.concept, ...l.examples.flat()].some(text => text.includes(search))));
        if (!matches.length) return;
        const group = element("section", "school-stage");
        group.append(element("h3", null, "0" + (i + 1) + "  ·  " + name));
        for (const lesson of matches) {
          const b = button("", () => read(lesson), "school-link");
          const qs = lesson.questions;
          b.append(element("span", null, lesson.title), element("small", null, done(qs) + "/" + qs.length + "  ›"));
          group.append(b);
        }
        list.append(group);
      });
      if (!list.children.length) list.append(element("p", null, "没有匹配的课程，试试「搭子」或「进张」。"));
    }
    input.addEventListener("input", filter);
    filter();
  }
  function lab(lineMode) {
    const panel = element("div", "table school-lab");
    const rankRow = element("div", "school-ranks");
    const info = element("div");
    info.setAttribute("aria-live", "polite");
    let picked = lineMode ? [3] : [3, 5];
    function display() {
      [...rankRow.children].forEach((b, i) => b.setAttribute("aria-pressed", String(picked.includes(i))));
      info.replaceChildren();
      if (lineMode) {
        const rank = picked[0];
        const family = [0, 3, 6].map(n => labels[n + rank % 3]).join("、");
        info.append(element("strong", null, "同筋 · " + family));
        for (const { start, outs } of Academy.lines(rank)) {
          info.append(element("p", null, labels[start] + "和" + labels[start + 1] + "搭两面，可补" + outs.map(t => labels[t]).join("、") + "。"));
        }
        info.append(element("p", null, "这里只看两面。打过" + labels[rank] + "，同筋的牌仍有点炮可能。"));
      } else if (picked.length === 1) {
        info.append(element("strong", null, "已选" + labels[picked[0]] + "，再选一张。可以选同一张。"));
      } else {
        const [a, b] = picked;
        const group = Academy.shape(a, b);
        const caption = labels[a] + "和" + labels[b] + " · ";
        info.append(element("strong", null, caption + (group ? group.type : "隔得太远，单摸一张无法成顺")));
        if (!group) return;
        info.append(element("p", null, "摸" + group.outs.map(t => labels[t]).join("或") + (a === b ? "能成刻。" : "能成顺。")));
        if (group.outs.length === 1 && a !== b) {
          const paths = [];
          for (let draw = 0; draw < 9; draw++) {
            if (group.outs.includes(draw)) continue;
            for (const [keep, cut] of [[a, b], [b, a]]) {
              const next = Academy.shape(draw, keep);
              if (next?.type === "两面") paths.push("摸" + labels[draw] + "打" + labels[cut] + "，能接" + next.outs.map(t => labels[t]).join("、") + "。");
            }
          }
          info.append(element("p", null, paths.join("") || "没有能一步换成两面的新牌。"));
        }
      }
    }
    for (let i = 0; i < 9; i++) {
      const b = tileFace(i, { button: true });
      b.addEventListener("click", () => {
        picked = lineMode || picked.length === 2 ? [i] : [picked[0], i].sort((a, b) => a - b);
        display();
      });
      rankRow.append(b);
    }
    panel.append(element("p", "question-number", lineMode ? "点一张万子，看它连着哪些两面" : "点两张万子试搭 · 只按本张"), rankRow, info);
    display();
    return panel;
  }
  function read(l, back = ["课程目录", home]) {
    page(l.title, "第 " + (l.stage + 1) + " 阶段 · " + stages[l.stage], back);
    const intro = element("p", "school-intro", l.concept);
    const cards = element("div", "school-examples");
    for (const [example, title, note] of l.examples) {
      const card = element("article", "school-card");
      card.append(element("h3", null, title), pile(example), element("p", null, note));
      cards.append(card);
    }
    const actions = element("div", "school-actions school-bottom");
    const q = remaining(l.questions);
    actions.append(button((q ? "随堂练习" : "回看练习") + " · " + l.questions.length + " 题 →",
      () => ask(q ?? l.questions[0]), "primary green"));
    if (!q) actions.append(button("再练本课", () => ask(l.questions[0], false, true)));
    const related = drills.filter(item => item.lesson === l.id);
    if (related.length) actions.append(button("练同类拆搭", () => ask(remaining(related) ?? related[0])));
    else if (l.stage <= 2) actions.append(button("练整手拆搭", () => ask(remaining(drills) ?? drills[0])));
    root.append(intro);
    if (["line", "shape", "split", "overlap"].includes(l.id)) root.append(lab(l.id === "line"));
    root.append(element("p", "small-print", "牌例按本张讲解，涉及精牌时另行说明。"), cards, actions);
  }
  function examples() {
    page("两张四万怎么用？","拆搭教练 · 正精白，副精中",["课程目录",home]);
    root.append(pile("234万 456万"),pile("23万 44万 56万"),
      element("p",null,"两组顺子各用一张四万。若把两张四万留作对子，23 和 56 就要另外找牌补顺，不能再借用这两张四万。"));
    SplitCoach.examples.forEach((q,i)=>{
      const box = element("div","school-row");
      const panel = element("div");
      const toggle = button("",()=>show(!shown));
      let shown = true;
      function show(on) {
        shown = on;
        toggle.textContent = on ? "清空牌河" : "加入四张"+labels[q.river[0]];
        panel.replaceChildren(element("p",null,on?"牌河已有四张"+labels[q.river[0]]:"牌河为空"), splitPanel({...q,river:on?q.river:[]},i?3:13,true));
      }
      const tiles = element("div","match-review-tiles");
      tiles.append(...q.hand.map(t=>tileFace(t,{size:"mini"})));
      box.append(element("h2",null,"例 "+(i+1)),tiles,toggle,panel);
      root.append(box);
      show(true);
    });
  }
  function startDrills() {
    origin = null;
    const next = last?.hand && !answers.has(last.id) ? last : remaining(drills);
    ask(next ?? drills[0], false, !next);
  }
  function ask(q, reviewing = false, fresh = false) {
    const set = setFor(q);
    const index = set.indexOf(q);
    const l = course(q.lesson);
    const back = reviewing ? ["返回错题本", showMistakes] : q.hand ? ["课程目录", home] : ["回看本课", () => read(l)];
    page(q.hand ? "拆搭专项" : l.title, (reviewing ? "错题重练" : q.hand ? "整手实练" : "随堂练习") +
      " · " + (index + 1) + " / " + set.length, back);
    if (!reviewing) {
      last = q;
      save();
      const steps = element("div", "school-steps");
      set.forEach((item, i) => {
        const b = button(String(i + 1), () => ask(item, false, fresh), "quiet-button");
        b.setAttribute("aria-label", "第" + (i + 1) + "题" + (answers.has(item.id) ? "，已答" : ""));
        if (answers.has(item.id)) b.classList.add("is-done");
        if (item === q) b.setAttribute("aria-current", "step");
        steps.append(b);
      });
      root.append(steps);
    }
    const board = element("div", "table school-board");
    const choices = element("div", q.hand ? "hand" : "school-choices");
    const footer = element("div", "table-foot");
    const status = element("p", null, q.hand ? "点选手牌，再确认出牌。" : "选一项，再确认答案。");
    status.setAttribute("aria-live", "polite");
    const submit = button(q.hand ? "确认出牌" : "确认答案", () => finish(selected, true), "primary");
    submit.disabled = true;
    let selected;
    const options = q.hand ?? q.choices;
    const name = value => q.hand ? "打" + labels[value] : options[value];
    const valueAt = i => q.hand ? options[i] : i;
    const buttons = options.map((item, i) => {
      const b = q.hand ? tileFace(item, { button: true, jing: jingRoleOf(item, { primary: q.jing, secondary: nextJing(q.jing) }) })
        : element("button", "quiet-button", item);
      b.type = "button";
      b.setAttribute("aria-pressed", "false");
      b.addEventListener("click", () => {
        selected = valueAt(i);
        buttons.forEach(other => other.setAttribute("aria-pressed", String(other === b)));
        status.textContent = "已选 · " + name(selected);
        submit.disabled = false;
      });
      return b;
    });
    if (q.hand) {
      board.append(element("p", "question-number", "正精 " + labels[q.jing] + " · 副精 " + labels[nextJing(q.jing)] + " · 门清 14 张"),
        element("h2", null, q.topic), element("p", null, "打哪张？先保最低向听数，再比下一摸的有效余张上限。"),
        element("p", "question-number", "牌河 · " + (q.river.map(t => labels[t]).join("、") || "未见其他牌")));
    } else {
      board.append(element("p", "question-number", "局部示例 · 未指定精牌时只按本张"), element("h2", null, q.prompt), pile(q.example));
    }
    choices.append(...buttons);
    footer.append(status, submit);
    board.append(choices, footer);
    root.append(board);
    function finish(answer, submitted) {
      if (answer === undefined) return;
      const ok = Academy.correct(q, answer);
      if (submitted) {
        answers.set(q.id, answer);
        save();
        updateMistakes(q, ok, reviewing);
      }
      const result = element("div", "school-card school-result");
      const h = element("h2", null, ok ? "答对了" : "再看一种拆法");
      if (!q.hand && !ok) h.textContent = "再想想这一步";
      const best = q.hand ? Academy.analyze(q).table.bestDiscards.map(o => o.discard) : [q.answer];
      buttons.forEach((b, i) => {
        if (!submitted) b.setAttribute("aria-pressed", String(i === (q.hand ? options.indexOf(answer) : answer)));
        b.disabled = true;
        if (best.includes(valueAt(i))) b.classList.add("is-best");
      });
      submit.hidden = true;
      status.textContent = "你的选择 · " + name(answer);
      result.append(h, element("strong", null, (q.hand ? "牌效最优 · " : "答案 · ") + best.map(name).join(" / ")),
        element("p", null, q.why));
      if (q.hand) explainHand(result, q, answer);
      if (mistakeIds.has(q.id) || reviewing) {
        result.append(element("p", "small-print", mistakeIds.has(q.id) ? "已收录到错题本，从错题本重练答对后移出。" : "已从错题本移出。"));
      }
      const actions = element("div", "school-actions");
      const next = fresh ? set[index + 1] : set.slice(index + 1).find(item => !answers.has(item.id)) ?? remaining(set) ?? set[index + 1];
      if (!reviewing && !remaining(set)) {
        const score = set.filter(item => Academy.correct(item, answers.get(item.id))).length;
        result.append(element("p", "school-score", "本组已练完 · 最近作答正确 " + score + " / " + set.length + " 题"));
      }
      const nextLesson = lessons[lessons.indexOf(l) + 1];
      if (reviewing) actions.append(button("返回错题本", showMistakes, "primary green"));
      else {
        const label = next ? "下一题 →" : q.hand || !nextLesson ? "回课程目录" : "下一课 · " + nextLesson.title;
        actions.append(button(label, () => next ? ask(next, false, fresh) : q.hand || !nextLesson ? home() : read(nextLesson), "primary green"));
        if (q.hand) actions.append(button("看讲解 · " + l.title, () => read(l, ["回到本题", () => ask(q)])));
        actions.append(button("再做一次", () => ask(q, false, true)));
      }
      if (!reviewing && mistakeIds.has(q.id)) actions.append(button("去错题本", showMistakes));
      result.append(actions);
      root.append(result);
      if (submitted) focus(h);
    }
    if (!reviewing && !fresh && answers.has(q.id)) finish(answers.get(q.id), false);
  }
  function explainHand(result, q, answer) {
    const { table, diverged, divergenceNote } = Academy.analyze(q);
    const actual = table.discards.find(o => o.discard === answer);
    const alt = table.discards.find(o => o.discard !== answer);
    if (diverged) result.append(element("p", "school-diff", divergenceNote));
    const select = element("select", "school-search");
    select.setAttribute("aria-label", "更换对照舍牌");
    for (const o of table.discards) {
      if (o !== actual) select.add(new Option("对照打" + labels[o.discard] + " · " + formatShantenStage(o.shanten) + " · " + o.total + "张", o.discard));
    }
    const delta = element("div", "school-diff");
    delta.setAttribute("aria-live", "polite");
    function compare(other) {
      delta.replaceChildren(element("p", null, Academy.comparison(actual, other)));
      const reason = Academy.localReason(q.hand, other, actual, q.jing) ?? Academy.localReason(q.hand, actual, other, q.jing);
      if (reason) delta.append(element("p", null, reason.text));
    }
    select.addEventListener("change", () => compare(table.discards.find(o => o.discard === Number(select.value))));
    compare(alt);
    result.append(element("strong", "school-actual", "你打" + labels[answer] + " · " + formatShantenStage(actual.shanten) +
      " · 最多 " + actual.total + " 张"), select, delta);
    const details = element("details", "all-discards");
    details.append(element("summary", null, "对照全部舍牌与进张"));
    for (const o of table.discards) {
      const row = element("div", "school-row");
      const title = (o === actual ? "你选的 · " : "") + "打" + labels[o.discard] + " · " +
        formatShantenStage(o.shanten) + " · 最多 " + o.total + " 张";
      row.append(element("strong", null, title), element("p", null, o.advances.map(t => labels[t.tile] + "×" + t.copies).join("、")));
      details.append(row);
    }
    result.append(splitPanel(q,answer), details, element("p", "small-print", "只扣手牌、翻出的正精和题示牌河。余张不等于牌墙实数，未比较点炮风险或胡分。"));
  }
  function coach(id, actual, alt, from, hand, jing) {
    const box = element("div", "school-coach");
    const best = actual && alt && actual.total >= alt.total && !(actual.shanten > alt.shanten) ? actual : alt;
    const reason = Academy.localReason(hand, best, best === actual ? alt : actual, jing);
    if (reason) {
      box.append(element("p", null, reason.text));
      if (id === "speed" || id === "shape" || id === "blocks") id = reason.lesson;
    }
    const text = Academy.comparison(actual, alt);
    if (text) box.append(element("p", null, "两种打法对照 · " + text));
    const open = button("麻将学堂 · " + course(id).title + " →", () => {
      const match = from === "match";
      origin = { label: match ? "返回复盘" : "返回出牌解析", go() {
        origin = null;
        showView(from);
        focus(match ? $("#match-review-detail") : $("#result-title"));
      } };
      read(course(id));
    });
    box.append(open);
    return box;
  }
  function study(id, back, practice = false) {
    origin = back;
    const l = course(id);
    if (practice) {
      const related = drills.filter(q => q.lesson === id);
      const set = related.length ? related : l.questions;
      ask(remaining(set) ?? set[0], false, true);
    } else read(l);
  }
  return { home, startDrills, subtitle, coach, study, retry(q) { origin = null; ask(q, true); } };
}
