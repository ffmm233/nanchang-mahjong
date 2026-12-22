function createMatchTrainingUI() {
  const T = MatchTraining;
  const pack = parseLocalRecord($("#training-pack")?.textContent);
  const key = pack ? "ncmj_private_training_v1" : "ncmj_training_v1";
  const filter = $("#training-skill");
  const start = $("#training-start");
  const detail = $("#training-detail");
  const chooser = $("#training-file");
  const note = $("#training-note");
  const warning = $("#training-warning");
  let cards = [];
  let imported;
  function read() {
    if (!warning.hidden) return;
    const disk = parseLocalRecord(storageGet(key));
    cards = T.restore(disk?.cards);
    const counts = disk?.counts ?? pack?.counts;
    const valid = ["all",...Diagnosis.skills.map(s => s.id)].every(id => {
      const pair = counts?.[id];
      return Array.isArray(pair) && pair.length === 2 && pair.every(Number.isSafeInteger) &&
        pair[0] >= 0 && pair[0] <= pair[1] && pair[1] <= 1000;
    });
    imported = valid ? counts : null;
  }
  function save() {
    warning.hidden = storageSet(key, JSON.stringify({cards,counts:imported}));
  }
  function collect(records, counts) {
    read();
    const result = T.collect(cards, records);
    cards = result.cards;
    if (counts) imported = counts;
    if (counts || result.added) save();
    return result.added;
  }
  if (pack) {
    collect(T.restore(pack.cards).map(c => ({ handIndex:c.index, review:{decisions:[c.row]} })));
  } else {
    const saved = parseLocalRecord(storageGet(MATCH_SERIES_STORAGE_KEY));
    collect(saved?.history);
  }

  const labelsFor = c => Diagnosis.skills.filter(s => c.row.tags.includes(s.id)).map(s => s.label).join(" · ") || "其他出牌";
  const source = c => (c.row.source==="online"?"好友实战 · ":"")+"第 " + c.index + " 把 · 序号 " + c.row.seq;
  const days = (c,day) => c.level === 3 ? "已掌握" : c.due > day ? (c.due-day) + " 天后复习" :
    c.level ? "到期复习" : c.attempts ? "待巩固" : "未练";
  function say(text) {
    note.hidden = !text;
    note.textContent = text;
  }

  function render() {
    read();
    const day = T.today();
    const ready = cards.filter(c => T.ready(c,day));
    const mastered = cards.filter(c => c.level === 3).length;
    const stats = $("#training-stats");
    stats.replaceChildren();
    for (const [label,n] of [["待练",ready.length],["待复习",cards.length-ready.length-mastered],["已掌握",mastered]]) {
      const value = element("div");
      value.append(element("strong",null,n),element("span",null,label));
      stats.append(value);
    }
    const live = diagnosisUI.personal();
    const useFile = !live.priority.length && imported;
    const diagnosis = useFile ? Diagnosis.report([{counts:imported}]) : live;
    const weak = diagnosis.priority.find(s => ready.some(c => c.row.tags.includes(s.id)));
    progressUI.plan(cards,run,diagnosis);
    const tip = $("#training-tip");
    if (!cards.length) tip.textContent = "人机陪练和好友实战结算后会自动收录本人的牌效错题。也可导入之前导出的实战文件。";
    else if (!ready.length) tip.textContent = mastered === cards.length ? "已掌握全部错题，可以去人机陪练试试。" :
      "今天已练完。下次复习在 " + Math.min(...cards.filter(c=>c.level<3).map(c=>c.due-day)) + " 天后。";
    else if (weak) {
      const [hits,total] = diagnosis.total[weak.id];
      tip.textContent = "建议先练「" + weak.label + "」 · " + (useFile ? "导入对局" : "最近实战") +
        "命中 " + hits + " / " + total + "，有 " + ready.filter(c=>c.row.tags.includes(weak.id)).length + " 题待练。";
    } else tip.textContent = "每组最多 5 题，先练到期题，再看退向和进张损失。";
    const last = filter.value;
    filter.replaceChildren(new Option("全部项目 · " + cards.length + " 题",""));
    for (const s of Diagnosis.skills) {
      const n = cards.filter(c => c.row.tags.includes(s.id)).length;
      if (n) filter.add(new Option(s.label + " · " + n + " 题",s.id));
    }
    if ([...filter.options].some(o=>o.value===last)) filter.value=last;
    $("#training-controls").hidden = detail.hidden = !cards.length;
    const queue = T.schedule(cards,day,filter.value,weak?.id);
    const group = queue.slice(0,5);
    start.disabled = !group.length;
    start.textContent = group.length ? "开始重练 · " + group.length + " 题" : "本项今日已完成";
    start.onclick = () => run(group);
    const subset = cards.filter(c => !filter.value || c.row.tags.includes(filter.value));
    if (filter.value) {
      const [hits,total] = diagnosis.total[filter.value];
      const name = Diagnosis.skills.find(s => s.id === filter.value).label;
      const attempts = subset.reduce((sum,c) => sum+c.attempts,0);
      const correct = subset.reduce((sum,c) => sum+c.hits,0);
      tip.textContent = name + " · " + (useFile ? "导入对局" : "最近实战") +
        (total ? "命中 " + hits + " / " + total : "暂无样本") +
        (attempts ? "，重练命中 " + correct + " / " + attempts : "，尚未重练") + "。";
    }
    detail.querySelector("summary").textContent = "逐题查看 · 共 " + subset.length + " 题，待练 " + queue.length + " 题";
    const list = detail.querySelector(".training-list");
    list.replaceChildren();
    for (const c of queue.concat(subset.filter(c => !T.ready(c,day)))) {
      const button = element("button","diagnosis-turn");
      button.type = "button";
      const meta = element("span");
      meta.append(element("strong", null, source(c)),element("small",null,labelsFor(c)));
      button.append(meta,element("span",null,days(c,day) + " · " + c.level + "/3 ›"));
      button.onclick = () => run([c]);
      list.append(button);
    }
  }

  function run(group) {
    if (!group.length) return;
    let hits = 0;
    function prompt(i) {
      const card = group[i];
      let feedback;
      const last = i === group.length-1;
      diagnosisUI.challenge(card.row, null, undefined, {
        title:"实战错题 · " + (i+1) + " / " + group.length,
        source:source(card) + (T.ready(card,T.today()) ? "" : " · 自由练习"),
        answer(hit) {
          if (feedback) return {...feedback,note:feedback.note + " 再试不重复计分。"};
          if (hit) hits++;
          read();
          const id = T.identity(card);
          const index = cards.findIndex(c => T.identity(c) === id);
          const current = cards[index];
          let text = "自由练习，复习进度不变。";
          const day = T.today();
          if (current && current.attempts === card.attempts && T.ready(current,day)) {
            const updated = T.grade(current,hit,day);
            cards[index] = updated;
            save();
            progressUI.attempt("retry", Progress.ref(card), hit);
            text = !hit ? "还需巩固，稍后再练。" : updated.level === 3 ? "第三次答对，已掌握。" :
              "复习进度 " + updated.level + "/3 · " + (updated.due-day) + " 天后再练。";
            if (!warning.hidden) text += " 当前进度仅保存在本页。";
            render();
          }
          feedback = {
            note:text,label:last ? "完成并返回错题本" : "下一题",
            go:() => {
              if (!last) return prompt(i+1);
              $("#diagnosis-dialog").close();
              render();
              say("本组首次作答命中 " + hits + " / " + group.length + " 题。");
              start.focus();
            },
          };
          return feedback;
        },
      });
    }
    say("");
    prompt(0);
  }

  filter.addEventListener("change",render);
  $("#training-import").addEventListener("click", () => chooser.click());
  chooser.addEventListener("change", async () => {
    const file = chooser.files[0];
    if (!file) return;
    chooser.value = "";
    $("#training-import").disabled = true;
    try {
      if (file.size > 8*1024*1024) throw Error("请选择小于 8 MB 的实战文件。");
      const doc = parseLocalRecord(await file.text());
      const data = await T.readReport(doc,scoringData,async (done,total) => {
        say("正在复算 " + done + " / " + total + " 次出牌…");
        await new Promise(resolve => setTimeout(resolve,0));
      });
      const added = collect(data.records,data.counts);
      defenseUI.collect(data.records);
      trainingTools.incoming(doc.当前大局.已结算,data.records);
      filter.value = "";
      render();
      say("已复算 " + data.checked + " 次出牌，新增 " + added + " 道错题。" +
        (data.skipped ? "跳过 " + data.skipped + " 条无法还原的记录。" : "") + "已收录的回合保留原进度。");
    } catch (error) {
      say("导入失败。" + error.message);
    } finally {
      $("#training-import").disabled = false;
    }
  });
  return { storageFailed:()=>!warning.hidden, render, collect, current:()=>{read();return cards;}, counts:()=>imported,
    refresh(){ warning.hidden=true; render(); }
  };
}
