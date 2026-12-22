// Persist only actions visible to the player. In particular, never copy an opponent's snapshot.
const MatchExport = (() => {
  const seats = ["你", "下家", "对家", "上家"];
  const types = {
    discard: "打", chi: "吃", pong: "碰", ming_kong: "明杠", an_kong: "暗杠",
    bu_kong: "补杠", bu_kong_declare: "补杠", hu: "胡", pass: "过",
  };
  const methods = { draw: "自摸", discard: "接炮", rob_kong: "抢杠胡" };
  const list = a => Array.isArray(a) ? a : [];
  const kind = t => Number.isInteger(t) ? t : t?.tile;
  const name = t => Number.isInteger(kind(t)) ? Mahjong.labels[kind(t)] ?? null : null;
  const names = a => list(a).map(name);
  const scores = a => seats.map((_, i) => Number.isFinite(a?.[i]) ? a[i] : null);
  const skillNames = ids => Diagnosis.skills.filter(s => ids.includes(s.id)).map(s => s.label);

  function action(a) {
    return { type: a.type, tile: kind(a.tile), useTiles: a.useTiles, method: a.method };
  }

  function trace(events) {
    const moves = [];
    for (const e of list(events)) {
      if (e?.type !== "action" || !e.action || !Number.isInteger(e.seq) || !seats[e.seat]) continue;
      if (e.seat !== 0 && e.action.type === "pass") continue;
      const move = { seq: e.seq, seat: e.seat, ...action(e.action) };
      if (e.seat !== 0 && move.type === "an_kong") delete move.tile;
      const s = e.snapshot;
      if (e.seat === 0 && s?.seat === 0) {
        move.hand = list(s.hand).map(kind);
        move.left = s.liveWallCount;
        move.from = s.pending?.fromSeat;
        if (s.phase === "turn" && ["draw", "kong_draw"].includes(s.turnSource)) move.drawn = move.hand.at(-1);
        move.options = list(s.legalActions).filter(a => a && a.type !== "discard").map(action);
        move.legal = [...new Set(list(s.legalActions).filter(a => a?.type === "discard").map(a => a.tile))];
      }
      moves.push(move);
    }
    return moves;
  }

  function capture(state) {
    if (!Array.isArray(state?.events)) return null;
    return { opening: list(state.opening?.hands?.[0]).map(kind), moves: trace(state.events) };
  }

  function describe(a) {
    const label = methods[a.method] || types[a.type] || "未知动作";
    const use = a.type === "chi" ? "（用" + names(a.useTiles).join("、") + "）" : "";
    return label + (a.type === "pass" ? "" : name(a.tile) || "") + use;
  }

  function formatMove(m) {
    const move = { 序号: m.seq, 座位: seats[m.seat], 动作: describe(m) };
    if (m.seat === 0) {
      move.手牌 = names(m.hand);
      move.剩余可摸 = m.left;
      if (m.drawn != null) move.摸入 = name(m.drawn);
      if (m.from != null) move.来牌方 = seats[m.from];
      if (m.legal?.length) move.可打 = names(m.legal);
      if (m.options?.length) move.可选动作 = list(m.options).filter(Boolean).map(describe);
    }
    return move;
  }

  function efficiency(row, tableData) {
    const dual = Diagnosis.replay(row, tableData);
    if (!dual.table?.bestDiscards.length) return { 说明: "无法复算" };
    const { chosen, keep, good, steps } = Diagnosis.explain(row, dual, row.actual);
    const back = chosen.shanten > dual.table.minShanten;
    const option = o => ({
      打: name(o.discard), 向听数: o.shanten, 有效余张上限: o.total,
      有效牌: (o.advances ?? o.waits).map(t => [name(t), t.copies]),
    });
    return {
      类型: skillNames(row.tags),
      指标: { tenpai: "听牌后可胡", ishanten: "下一摸入听", multishanten: "下一摸降向听" }[row.mode],
      判定: row.highScore ? "偏高分路线，不计分" : good ? "命中" : back ? "退向" : "可改进",
      实际: option(chosen), 参考: option(keep), 最优舍牌: dual.table.bestDiscards.map(o => name(o.discard)),
      进张损失: back ? null : keep.total - chosen.total,
      说明: good ? undefined : steps,
    };
  }

  function details(record, currentTrace, scoringTable, state) {
    const review = record.review;
    const saved = currentTrace ?? review?.trace;
    const full = saved?.moves;
    const selected = list(review?.items).filter(item => item?.snapshot?.seat === 0).map(item => ({
      type: "action", seat: 0, seq: item.eventSeq, snapshot: item.snapshot, action: item.actualAction,
    }));
    const moves = Array.isArray(full) ? full : trace(selected);
    let rows = list(review?.decisions).filter(Diagnosis.validRow);
    // Pre-diagnosis archives may still have the last hand's events or a few selected snapshots.
    // Recompute only those choices, without changing the historical statistics.
    if (!Array.isArray(review?.decisions)) {
      const events = currentTrace ? list(state.events) : selected;
      try {
        rows = Diagnosis.review({ phase: "ended", dealer: record.dealer, events }, { scoringTable }).decisions;
      } catch {
        // A damaged old snapshot should not prevent exporting the score and remaining actions.
      }
    }
    const timeline = new Map();
    for (const m of moves) {
      if (m && Number.isInteger(m.seq) && seats[m.seat] && Object.hasOwn(types, m.type)) {
        timeline.set(m.seq, formatMove(m));
      }
    }
    for (const r of rows) {
      const move = timeline.get(r.seq) ?? formatMove({ ...r, type: "discard", tile: r.actual, seat: 0 });
      move.牌河 = r.rivers.map(names);
      move.副露 = r.melds.map((group, i) => group.map(m =>
        i && m.kind === "an_kong" ? "暗杠" : (types[m.kind] || "") + names(m.tiles).join("")));
      try {
        move.牌效 = efficiency(r, scoringTable);
      } catch {
        move.牌效 = { 说明: "无法复算" };
      }
      timeline.set(r.seq, move);
    }
    return {
      明细范围: Array.isArray(full) ? "本家决策及公开动作" : timeline.size ? "仅存部分复盘" : "仅有结算",
      起手牌: saved?.opening?.length ? names(saved.opening) : undefined,
      记录: [...timeline.values()].sort((a, b) => a.序号 - b.序号),
    };
  }

  function result(r) {
    const w = r.winSummary;
    return {
      第几把: r.handIndex, 圈: r.circleNumber, 局: r.roundNumber, 庄家: seats[r.dealer],
      正精: name(r.upperJing?.primary), 副精: name(r.upperJing?.secondary), 下翻: name(r.lowerJing?.primary),
      结果: w ? methods[w.method] : r.endType === "draw_game" ? "流局" : "未知",
      胡牌方: w ? seats[w.winner] : undefined, 来牌方: seats[w?.source], 胡牌: name(w?.winningTile),
      牌型: w?.pattern, 分值待核: !!w?.scorePending,
      本把得分: scores(r.handTotals), 累计得分: scores(r.cumulativeTotalsAfter),
    };
  }

  function statistics(history) {
    const clean = Diagnosis.merge(history);
    const { total, priority } = Diagnosis.report(clean);
    const metric = ([hits, count]) => ({ 命中: hits, 样本: count });
    return {
      记录把数: clean.length, 总计: metric(total.all),
      分项: Object.fromEntries(Diagnosis.skills.map(s => [s.label, metric(total[s.id])])),
      建议先练: priority[0]?.label ?? null,
    };
  }

  async function build(series, history, scoringTable, progress) {
    const records = list(series?.history).filter(r => Number.isInteger(r?.handIndex));
    const state = series?.currentHand?.state;
    const playing = series?.status === "playing";
    const current = capture(state);
    const report = {
      格式: "南昌麻将实战-v1", 导出时间: new Date().toISOString(), 四家顺序: seats,
      说明: [
        "逐把明细仅含当前大局，序号为局内事件顺序。得分、牌河、副露均按四家顺序排列。",
        "个人技术诊断取最近100把有记录的汇总，分项可重叠。进行中的一把仅列已发生的动作，不计入诊断。",
        "有效牌按牌名和剩余张数上限列出。进张损失按同一指标计算，退向时留空。牌效不评价防守或实际收益。",
      ],
      个人技术诊断: statistics(history),
      当前大局: series ? {
        局制: MatchPlay.SERIES_MODES[series.mode]?.label, 当前电脑设置: MatchPlay.styles[series.opponents??"balanced"], 已完成把数: records.length,
        已结束: series.status === "series_ended", 实时总分: scores(series.totals), 分值待核: !!series.hasPendingScore,
        已结算: [],
        进行中: playing && state ? {
          第几把: series.handIndex, 庄家: seats[series.dealer], 正精: name(state.opening?.upperJing?.primary),
          副精: name(state.opening?.upperJing?.secondary), 下翻: name(state.opening?.lowerJing?.primary),
          起手牌: names(current?.opening), 当前手牌: names(state.hands?.[0]), 记录: list(current?.moves).map(formatMove),
        } : null,
      } : null,
    };
    const currentIndex = playing ? null : series?.handIndex;
    for (const r of records) {
      if (progress && await progress(report.当前大局.已结算.length, records.length) === false) return null;
      report.当前大局.已结算.push({ ...result(r), ...details(r, r.handIndex === currentIndex ? current : null, scoringTable, state) });
    }
    return report;
  }
  return { capture, build, describe };
})();
