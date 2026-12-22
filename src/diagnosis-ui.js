function createDiagnosisUI() {
  const key = "ncmj_diagnosis_v1";
  const dialog = $("#diagnosis-dialog");
  const body = $("#diagnosis-body");
  const stripEl = $("#diagnosis-strip");
  const { skills, validRow, summarize, merge, report } = Diagnosis;
  const rowsFor = review => Array.isArray(review?.decisions) ? review.decisions.filter(validRow) : [];
  let history = merge(parseLocalRecord(storageGet(key)));
  let storageFailed = false;
  const countText = ([hits, n]) => n ? hits + " / " + n : "暂无样本";
  const percent = ([hits, n]) => n ? Math.round(hits * 100 / n) + "%" : "—";
  const lessonName = id => Academy.lessons.find(l => l.id === id).title;
  const stage = r => r.mode === "tenpai" ? "听牌选择" : r.mode === "ishanten" ? "一向听" : "多向听";
  const verdict = r => r.highScore ? "高分路线" : r.hit ? "命中" : "可改进";
  function button(label, action, css = "quiet-button") {
    const b = element("button", css, label);
    b.type = "button";
    b.addEventListener("click", action);
    return b;
  }
  function frame(title) {
    const head = $("#diagnosis-title");
    head.textContent = title;
    head.tabIndex = -1;
    body.replaceChildren();
    if (!dialog.open) dialog.showModal();
    head.focus();
    dialog.scrollTop = 0;
  }
  $("#close-diagnosis").addEventListener("click", () => dialog.close());

  const exportDialog = $("#export-dialog");
  const download = $("#export-download");
  const copy = $("#export-copy");
  const message = $("#export-message");
  const raw = $("#export-text");
  let payload = "";
  let generation = 0;
  $("#match-export").addEventListener("click", exportMatch);
  $("#close-export").addEventListener("click", () => exportDialog.close());
  exportDialog.addEventListener("close", () => {
    generation++;
    raw.value = payload = "";
    raw.hidden = true;
  });

  async function exportMatch() {
    const summary = $("#export-summary");
    const id = ++generation;
    download.disabled = copy.disabled = true;
    message.textContent = "";
    summary.textContent = "正在整理对局…";
    exportDialog.showModal();
    let series = matchSession.series;
    if (!series) {
      // Read only. Opening the export from the academy must never start or reset a match.
      const saved = storageGet(MATCH_SERIES_STORAGE_KEY);
      if (saved) {
        try {
          series = MatchPlay.deserializeSeries(parseLocalRecord(saved), scoringData);
        } catch {
          series = null;
        }
        if (!series) message.textContent = "无法读取当前大局，已保留原存档。";
      }
    }
    if (!series && !history.length) {
      summary.textContent = "这里还没有可导出的实战数据。请在玩牌的原页面打开。";
      return;
    }
    try {
      const report = await MatchExport.build(series, history, scoringData, async (done, total) => {
        summary.textContent = "正在分析第 " + (done + 1) + " / " + total + " 把…";
        await new Promise(resolve => setTimeout(resolve, 0));
        return id === generation && exportDialog.open;
      });
      if (!report || id !== generation || !exportDialog.open) return;
      const game = report.当前大局;
      const partial = game?.已结算.filter(h => h.明细范围 !== "本家决策及公开动作").length;
      summary.textContent = (game ? "本大局已结算 " + game.已完成把数 + " 把" +
        (partial ? "，其中 " + partial + " 把明细不全" : "") +
        (game.进行中 ? "，另含正在打的 1 把" : "") : "暂无大局明细") +
        "。跨局诊断共 " + report.个人技术诊断.记录把数 + " 把。";
      payload = JSON.stringify(report);
      download.disabled = copy.disabled = false;
    } catch {
      summary.textContent = "无法生成实战数据，原存档未改动。";
    }
  }

  download.addEventListener("click", () => {
    try {
      const url = URL.createObjectURL(new Blob([payload], { type: "application/json;charset=utf-8" }));
      const link = element("a");
      link.href = url;
      link.download = "南昌麻将实战-" + new Date().toISOString().replace(/[:.]/g, "-") + ".json";
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      message.textContent = "如果没有下载文件，请点「复制数据」。";
    } catch {
      message.textContent = "当前页面不支持下载，请点「复制数据」。";
    }
  });
  copy.addEventListener("click", async () => {
    const id = generation;
    try {
      await navigator.clipboard.writeText(payload);
      if (id === generation) message.textContent = "已复制实战数据。";
    } catch {
      if (id !== generation) return;
      raw.hidden = false;
      raw.value = payload;
      raw.focus();
      raw.select();
      message.textContent = "已选中全部数据。请按 ⌘C 或 Ctrl+C，手机上长按复制。";
    }
  });

  function record(record) {
    const rows = rowsFor(record?.review);
    if (!rows.length || (!record.onlineId && !Number.isInteger(record.seed))) return;
    const id = record.onlineId || [record.seed, record.handIndex, record.dealer].join("-");
    const entry = { key: id, source:record.onlineId?"online":"solo", counts: summarize(rows) };
    const disk = merge(parseLocalRecord(storageGet(key)));
    history = merge(storageFailed ? [...disk, ...history] : disk, entry);
    storageFailed = !storageSet(key, JSON.stringify(history));
  }

  function strip(review, handIndex) {
    const rows = rowsFor(review);
    const total = summarize(rows).all;
    stripEl.hidden = false;
    stripEl.replaceChildren(element("strong", null, "第 " + handIndex + " 把 · 牌效命中 " + countText(total)),
      button("技术诊断", () => open(review, handIndex), "primary green"));
    if (storageFailed) stripEl.append(element("p", "storage-notice", "诊断暂时只保存在本页，刷新后可能丢失。"));
  }

  function study(course, back, practice = false, label = "返回诊断") {
    if (dialog.open) dialog.close();
    academyUI.study(course, { label, go: back }, practice);
  }

  function open(review = null, handIndex = null, personal = !review, source = "all") {
    const rows = rowsFor(review);
    const returnHere = () => {
      if (review) showView(review.source==="online"?"online":"match");
      else academyUI.home();
      open(review, handIndex, personal, source);
    };
    frame("个人技术诊断");
    if (review) {
      const tabs = element("div", "diagnosis-tabs");
      ["第 " + handIndex + " 把", "跨局统计"].forEach((title, i) => {
        const tab = button(title, () => open(review, handIndex, !!i, source));
        tab.setAttribute("aria-pressed", String(!!i === personal));
        tabs.append(tab);
      });
      body.append(tabs);
    }
    if (personal) {
      const sources=element("div","diagnosis-tabs");
      for (const [id,label] of [["all","综合"],["solo","人机陪练"],["online","好友实战"]]) {
        const b=button(label,()=>open(review,handIndex,true,id));
        b.setAttribute("aria-pressed",String(source===id));
        sources.append(b);
      }
      body.append(sources);
    }
    const filtered=history.filter(h=>source==="all" || (h.source || "solo")===source);
    const { total, priority } = report(personal ? filtered : [{ counts: summarize(rows) }]);
    const summary = element("div", "diagnosis-summary");
    const caption = personal ? "最近 " + filtered.length + " 把" : "第 " + handIndex + " 把";
    summary.append(element("div", null, caption + " · 牌效命中率"), element("strong", null, percent(total.all)),
      element("span", null, countText(total.all) + (total.all[1] ? " 次出牌" : "")));
    const actions = element("div", "school-actions");
    actions.append(button("实战错题", () => {
      dialog.close();
      showMistakes();
    }, "primary green"), button("成长档案",()=>progressUI.show()));
    if (review?.source!=="online" && source!=="online") actions.append(button("导出实战数据", exportMatch));
    body.append(summary, actions);
    if (storageFailed) body.append(element("p", "storage-notice", "本地存储不可用，新增记录仅在本页有效。"));
    if (!total.all[1]) {
      body.append(element("p", null, personal ? "人机陪练和好友实战结算后，可比较的本人出牌会在这里记录。练习题和重新挑战不计分。"
        : "本把没有可计分的出牌，或旧存档仅有精选复盘。"));
      if (!review) body.append(button(source==="online"?"去好友联机":"去人机陪练", () => { dialog.close(); showView(source==="online"?"online":"match"); }));
    }
    if (!personal && rows.length) {
      const grades = element("details","diagnosis-turns");
      grades.append(element("summary",null,"决策评分 · 按影响从大到小"),
        element("p","small-print","v1 · 按当前规则复算舍牌。退向或少 8 张起为严重，少 4–7 张为一般。并列、高分路线和风险下降至少 2 个百分点可视为合理。风险来自均衡电脑牌型样本，不代表实际接胡率。"));
      grades.addEventListener("toggle",()=>{
        if (!grades.open || grades.children.length>2) return;
        const scores = rows.map(row=>({row,...defenseUI.grade(row)}));
        for (const g of scores.sort((a,b)=>b.priority-a.priority)) {
          grades.append(button("事件 #"+g.row.seq+" · "+g.label+" › 重练",()=>challenge(g.row,returnHere)),
            element("p",null,g.detail));
        }
      });
      body.append(grades);
      const turns = element("details", "diagnosis-turns");
      turns.open = true;
      turns.append(element("summary", null, "原回合重练 · " + rows.length + " 次出牌"));
      const list = element("div", "diagnosis-list");
      const filter = element("select", "school-search");
      filter.setAttribute("aria-label", "按牌面筛选重练回合");
      filter.add(new Option("所有可重练回合", ""));
      for (const s of skills) {
        const subset = rows.filter(r => r.tags.includes(s.id) && !r.highScore);
        if (subset.length) filter.add(new Option(s.label + " · " + subset.length + " 次", s.id));
      }
      filter.addEventListener("change", () => {
        [...list.children].forEach((b, i) => {
          b.hidden = !!filter.value && (rows[i].highScore || !rows[i].tags.includes(filter.value));
        });
        list.scrollTop = 0;
      });
      rows.forEach((r, i) => {
        const b = button("", () => challenge(r, returnHere), "diagnosis-turn");
        b.append(element("span", null, "第 " + (i + 1) + " 次 · " + stage(r)),
          element("span", r.hit ? "diagnosis-hit" : "", verdict(r) + "  ›"));
        list.append(b);
      });
      turns.append(filter, list);
      body.append(turns);
    }
    if (total.all[1]) {
      const next = priority[0];
      const note = element("div", "diagnosis-tip");
      if (next) {
        note.append(element("strong", null, "建议先练 · " + next.label), element("p", null,
          "这类局面命中 " + countText(total[next.id]) + " 次，在至少出现 5 次的项目中命中率最低。"),
          button("练习 · " + lessonName(next.course), () => study(next.course, returnHere, true), "primary green"));
      } else {
        note.append(element("p", null, skills.some(s => total[s.id][1] >= 5) ?
          "满 5 次的项目都已命中。可以挑一项继续巩固。" : "各项还不到 5 次，先看具体出牌，暂不判断弱项。"));
      }
      body.append(note);
    }
    body.append(element("h3", null, "六类牌面表现"), element("p", "small-print", "数字为命中次数 / 可比较次数。同一手牌可涉及多个项目，总数只计一次。点项目看对应课程。"));
    for (const s of skills) {
      const v = total[s.id];
      const item = button("", () => study(s.course, returnHere), "diagnosis-skill");
      const bar = element("progress");
      bar.max = v[1] || 1;
      bar.value = v[0];
      bar.setAttribute("aria-label", s.label + "命中率");
      item.append(element("strong", null, s.label + "  ›"), bar, element("span", null, countText(v)),
        element("b", null, percent(v)));
      body.append(item);
    }
    const rules = element("details", "diagnosis-rules");
    rules.append(element("summary", null, "命中率怎么算？"));
    rules.append(element("p", null, "按当时已知牌先保向听，再比下一摸有效余张上限，并列都算命中。可胡、只有一种舍牌、无有效进张及复盘标出的偏高分路线不计。数牌搭子只看局部本张，不含精牌。"));
    for (const s of skills) rules.append(element("p", null, s.label + " · " + s.rule + "。"));
    rules.append(element("p", null, "跨局仅保留当前浏览器最近 100 把有记录的汇总。命中率反映这些局面中的牌效选择，不能判断出牌动机、点炮风险或实际胜率。"));
    body.append(rules);
  }

  function explainBlock(row, dual, tile, back, backLabel) {
    const analysis = Diagnosis.explain(row, dual, tile);
    const block = element("div", "diagnosis-explanation");
    const best = dual.table.bestDiscards.map(o => labels[o.discard]).join("、");
    const topics = skills.filter(s => row.tags.includes(s.id)).map(s => s.label);
    if (topics.length) block.append(element("p", "variant", topics.join(" · ")));
    block.append(element("strong", null, "按牌效可打 " + best));
    const original = dual.table.discards.find(o => o.discard === row.actual);
    if (!row.variant && original.shanten > dual.table.minShanten) {
      block.append(element("p", null, "原局打" + labels[row.actual] + "后离听牌多了 " +
        (original.shanten - dual.table.minShanten) + " 步。即使有效牌更多，也要先看能推进到哪一步。"));
    } else if (!row.variant && original.total < dual.table.bestTotal && !row.highScore) {
      const metric = row.mode === "tenpai" ? "可胡" : row.mode === "ishanten" ? "下一摸入听" : "下一摸降向听";
      block.append(element("p", null, "原局打" + labels[row.actual] + "，" + metric +
        "的余张上限少了 " + (dual.table.bestTotal - original.total) + " 张。"));
    }
    const compare = element("div", "diagnosis-options");
    const shown = new Set();
    const add = (t, role) => {
      if (shown.has(t)) return;
      shown.add(t);
      const o = dual.table.discards.find(item => item.discard === t);
      const line = element("div");
      const unit = row.mode === "tenpai" ? "可胡" : row.mode === "ishanten" ? "入听" : "进张";
      const tag = Number.isInteger(o.shanten) ? formatShantenStage(o.shanten) + " · " : "";
      line.append(tileFace(t), element("span", null, role + " · 打" + labels[t]), element("strong", null, tag + unit + "最多 " + o.total + " 张"));
      const outs = o.advances ?? o.waits ?? [];
      if (outs.length) {
        const detail = element("details", "diagnosis-outs");
        detail.append(element("summary", null, "看 " + outs.length + " 种有效牌"),
          element("div", null, outs.map(x => labels[x.tile] + "×" + x.copies).join("　")));
        line.append(detail);
      }
      compare.append(line);
    };
    add(tile, !row.variant && tile === row.actual ? "原选择" : "这次");
    if (!row.variant) add(row.actual, "原选择");
    add(analysis.keep.discard, "参考");
    add(analysis.cut.discard, "对照");
    block.append(compare, splitPanel(row,tile));
    if (analysis.chosen.shanten > dual.table.minShanten) {
      block.append(element("strong", null, "这次退向了。先看离听牌还差几步，再比较同一步的余张。"));
    }
    for (const step of analysis.steps) block.append(element("p", null, step));
    block.append(button("看讲解 · " + lessonName(analysis.course), () => study(analysis.course, back, false, backLabel)));
    return block;
  }

  function reviewBlock(row, returnOnline) {
    const block = element("div", "match-review-block");
    const back = returnOnline || (() => {
      showView("match");
      $("#match-review-detail").scrollIntoView({ block: "start" });
    });
    const dual = Diagnosis.replay(row, scoringData);
    if (!dual.table?.bestDiscards.length) {
      block.append(element("p", null, "无法还原这一回合的有效牌，请以原复盘为准。"));
      return block;
    }
    block.append(element("h4", null, "拆搭与出牌分析"),
      explainBlock(row, dual, row.actual, back, "返回复盘"),
      button("重新挑战本回合", () => challenge(row,returnOnline), "primary green"));
    return block;
  }

  function challenge(row, back, previous, training) {
    frame(training?.title ?? "重新挑战本回合");
    if (training) body.append(element("p", "variant", training.source));
    const jing = { primary: row.jing, secondary: nextJing(row.jing) };
    const board = element("div", "table diagnosis-board");
    board.append(element("p", "question-number", "可摸 " + row.left + " 张 · 庄家 " + MATCH_SEAT_NAMES[row.dealer]),
      element("h3", null, "这手你会打哪张？"),
      element("p", null, "正精 " + labels[row.jing] + " · 副精 " + labels[jing.secondary] + " · 下翻 " + labels[row.lower]));
    if (row.drawn != null) board.append(element("p", "question-number", "本次摸入 " + labels[row.drawn]));
    const hand = element("div", "hand");
    const status = element("p", null, "先保向听，再比有效余张上限。");
    status.setAttribute("aria-live", "polite");
    let selected;
    const submit = button("确认出牌", () => finish(selected), "primary");
    submit.disabled = true;
    const buttons = [...row.hand].sort((a,b) => a-b).map(t => {
      const b = tileFace(t, {button: true, jing: jingRoleOf(t, jing)});
      b.disabled = !row.legal.includes(t);
      b.addEventListener("click", () => {
        buttons.forEach(item => item.setAttribute("aria-pressed", String(item === b)));
        selected = t;
        submit.disabled = false;
        status.textContent = "准备打 " + labels[t];
      });
      return b;
    });
    hand.append(...buttons);
    const foot = element("div", "table-foot");
    foot.append(status, submit);
    board.append(hand, foot);
    body.append(board);
    const result = element("div");
    body.append(result, element("h3", null, "当时的牌河与副露"));
    row.rivers.forEach((river, i) => {
      const line = element("div", "diagnosis-seat");
      line.append(element("strong", null, MATCH_SEAT_NAMES[i]));
      const tiles = element("div", "match-review-tiles");
      row.melds[i].forEach(m => tiles.append(renderMeldGroup({ kind: m.kind, tiles: m.tiles.map(tile => ({tile})) }, jing)));
      for (const t of river) tiles.append(tileFace(t, {size: "mini", jing: jingRoleOf(t, jing)}));
      if (!tiles.children.length) tiles.append(element("span", "small-print", "暂无"));
      line.append(tiles);
      body.append(line);
    });
    if (back) body.append(button("返回本把诊断", back));
    function finish(tile) {
      if (!row.legal.includes(tile)) return;
      buttons.forEach(b => b.disabled = true);
      submit.hidden = true;
      status.textContent = "这次打 " + labels[tile] + " · 不改变原局和统计";
      const dual = Diagnosis.replay(row, scoringData);
      if (!dual.table?.bestDiscards.length) {
        result.append(element("p", null, "当前规则无法还原这个回合的有效选择。"));
        return;
      }
      const hit = dual.table.bestDiscards.some(o => o.discard === tile);
      const title = element("h3", null, hit ? "命中最优牌效" : "还有更高效的选择");
      result.append(title);
      if (training) {
        const next = training.answer(hit);
        result.append(element("p", "training-feedback", next.note), button(next.label, next.go, "primary green"));
      }
      result.append(explainBlock(row, dual, tile, () => {
        if (training) showMistakes();
        else showView(row.source==="online"?"online":"match");
        challenge(row, back, tile, training);
      }, training ? "返回实战错题" : undefined), button("再试一次", () => challenge(row, back, undefined, training)));
      title.tabIndex = -1;
      title.focus({ preventScroll: true });
      title.scrollIntoView({block: "nearest"});
    }
    if (previous !== undefined) finish(previous);
  }
  return { storageFailed:()=>storageFailed, open, strip, reviewBlock, record, challenge, personal: () => report(history) };
}
