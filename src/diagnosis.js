// A row contains only information available at the decision, never the remaining wall.
const Diagnosis = (() => {
  const skills = [
    { id: "single", label: "孤张取舍", course: "blocks", rule: "未听阶段实际或最优舍牌为两格内无同花色邻张的单张数牌" },
    { id: "split", label: "拆搭选择", course: "split", rule: "未听阶段有两组不共用牌的数牌搭子，实际或最优舍牌涉及其中一组" },
    { id: "compound", label: "复合牌形", course: "compound", rule: "未听阶段实际或最优舍牌涉及两嵌、带搭的对子或四张以上连张" },
    { id: "jing", label: "精牌利用", course: "jing", rule: "手中有正精或副精" },
    { id: "river", label: "牌河观察", course: "wall", rule: "扣除牌河和他家副露后，最优舍牌与纯理论完全不同" },
    { id: "tenpai", label: "听牌选择", course: "shape", rule: "至少一种舍牌可听且尚有公开余张" },
  ];
  const names = Mahjong.labels;
  const modes = { tenpai: MatchReview.analyzeSnapshotDual, ishanten: MatchReview.analyzeIshantenDual,
    multishanten: MatchReview.analyzeMultiShantenDual };
  const tileList = items => items.map(item => item.tile);
  const asTile = tile => ({ tile });
  const isTile = n => Number.isInteger(n) && n >= 0 && n < 34;
  const isBest = (table, tile) => table.bestDiscards.some(item => item.discard === tile);
  const draws = option => option.advances ?? option.waits ?? [];

  function patterns(hand, jing) {
    const plain = hand.filter(t => t < 27 && t !== jing && t !== Mahjong.nextJing(jing));
    const types = [...new Set(plain)].sort((a, b) => a - b);
    const pairs = [];
    for (const a of types) {
      for (const b of types) {
        if (b <= a) continue;
        const group = Academy.shape(a, b);
        if (group) pairs.push({ a, b, ...group });
      }
    }
    const lone = types.filter(t => plain.indexOf(t) === plain.lastIndexOf(t) && !pairs.some(p => p.a === t || p.b === t));
    const separate = (p, q) => ![p.a, p.b].some(t => t === q.a || t === q.b);
    const split = new Set();
    const compound = new Set();
    for (const p of pairs) {
      const { a, b } = p;
      if (pairs.some(q => separate(p, q))) { split.add(a); split.add(b); }
      if (plain.indexOf(a) !== plain.lastIndexOf(a) || plain.indexOf(b) !== plain.lastIndexOf(b)) {
        compound.add(a);
        compound.add(b);
      }
      if (b - a === 2 && pairs.some(q => q.a === b && q.b === b + 2)) {
        for (const t of [a, b, b + 2]) compound.add(t);
      }
      if (a % 9 <= 5 && [1, 2, 3].every(d => types.includes(a + d))) {
        for (let t = a; t <= a + 3; t++) compound.add(t);
      }
    }
    return { pairs, lone, split, compound };
  }

  function sample(snapshot, seq, dual, actual, highScore) {
    const hand = tileList(snapshot.hand);
    const jing = snapshot.upperJing.primary;
    const tags = [];
    if (dual.mode === "tenpai") tags.push("tenpai");
    else {
      const shape = patterns(hand, jing);
      const involved = [actual.discard, ...dual.table.bestDiscards.map(o => o.discard)];
      if (involved.some(t => shape.lone.includes(t))) tags.push("single");
      if (involved.some(t => shape.split.has(t))) tags.push("split");
      if (involved.some(t => shape.compound.has(t))) tags.push("compound");
    }
    if (hand.includes(jing) || hand.includes(Mahjong.nextJing(jing))) tags.push("jing");
    if (dual.diverged) tags.push("river");
    return {
      seq, hand, jing, lower: snapshot.flips?.lower, dealer: snapshot.dealer, left: snapshot.liveWallCount,
      drawn: ["draw", "kong_draw"].includes(snapshot.turnSource) ? hand.at(-1) : null,
      rivers: snapshot.discards.map(tileList),
      melds: snapshot.melds.map(list => list.map(m => ({ kind: m.kind, tiles: tileList(m.tiles) }))),
      legal: dual.table.discards.map(o => o.discard).sort((a, b) => a - b),
      mode: dual.mode, actual: actual.discard, tags, highScore,
      hit: isBest(dual.table, actual.discard),
      regressed: actual.shanten > dual.table.minShanten,
      loss: actual.shanten > dual.table.minShanten ? null : dual.table.bestTotal - actual.total,
    };
  }

  function review(state, options) {
    const decisions = [];
    const result = MatchReview.buildReview(state, { ...options, onDiscard(snapshot, seq, dual, actual, highScore) {
      if (!Array.isArray(snapshot.melds) || !Array.isArray(snapshot.discards)) return;
      const row = sample(snapshot, seq, dual, actual, highScore);
      if (validRow(row)) {
        decisions.push(row);
        options?.onSample?.(row,dual.table);
      }
    } });
    if (result.ok) result.decisions = decisions;
    return result;
  }

  function validPosition(r) {
    const tiles = a => Array.isArray(a) && a.every(isTile);
    const four = a => Array.isArray(a) && a.length === 4;
    return !!r &&
      (r.drawn == null || isTile(r.drawn)) && Number.isInteger(r.seq) && Number.isInteger(r.dealer) && r.dealer >= 0 && r.dealer < 4 &&
      Number.isInteger(r.left) && r.left >= 0 &&
      tiles(r.hand) && tiles(r.legal) && r.legal.length > 1 && new Set(r.legal).size === r.legal.length &&
      r.legal.every(t => r.hand.includes(t)) && r.legal.includes(r.actual) && isTile(r.jing) && isTile(r.lower) &&
      four(r.rivers) && r.rivers.every(tiles) && four(r.melds) && r.melds.every(list =>
        Array.isArray(list) && list.every(m => m && typeof m.kind === "string" && tiles(m.tiles))) &&
      r.hand.length + 3 * r.melds[0].length === 14;
  }

  function validRow(r) {
    return validPosition(r) && typeof r.mode === "string" && Object.hasOwn(modes, r.mode) &&
      typeof r.highScore === "boolean" && typeof r.hit === "boolean" && Array.isArray(r.tags) &&
      r.tags.every(id => skills.some(s => s.id === id));
  }

  function snapshotFor(r) {
    return {
      phase: "turn", seat: 0, dealer: r.dealer, hand: r.hand.map(asTile),
      liveWallCount:r.left, turnSource:r.drawn == null ? "claim" : "draw",
      flips: { upper: r.jing, lower: r.lower }, upperJing: { primary: r.jing, secondary: Mahjong.nextJing(r.jing) },
      discards: r.rivers.map(list => list.map(asTile)),
      melds: r.melds.map(list => list.map(m => ({ kind: m.kind, tiles: m.tiles.map(asTile) }))),
      legalActions: r.legal.map(tile => ({ type: "discard", tile })),
    };
  }

  function replay(r, scoringTable) {
    return modes[r.mode](snapshotFor(r), { scoringTable });
  }

  function findOverlap(pairs, keep, cut, wild, extra) {
    if (keep.shanten !== cut.shanten) return null;
    const uses = (pair, option) => pair.a === option.discard || pair.b === option.discard;
    for (const shared of pairs) {
      if (!uses(shared, keep) || uses(shared, cut)) continue;
      for (const q of pairs) {
        if (!uses(q, cut) || uses(q, keep) || [shared.a, shared.b].some(t => t === q.a || t === q.b)) continue;
        const common = shared.outs.find(t => !wild.includes(t) && q.outs.includes(t) && draws(keep).some(d => d.tile === t));
        const other = q.outs.find(t => !wild.includes(t) && extra.some(d => d.tile === t));
        if (common !== undefined && other !== undefined && common !== other) return { shared, q, common, other };
      }
    }
    return null;
  }

  function routeReason(row, keep, cut) {
    if (row.melds[0].length || !Number.isInteger(keep.shanten)) return null;
    function routes(o) {
      const hand = [...row.hand];
      hand.splice(hand.indexOf(o.discard), 1);
      const result = {};
      MatchReview.computeShanten(hand, [], row.jing, result);
      return result;
    }
    const a = routes(keep);
    const b = routes(cut);
    for (const id of ["thirteen", "pairs"]) {
      if (a[id] !== keep.shanten || a[id] >= b[id]) continue;
      const note = id === "thirteen"
        ? "十三烂要把同花色的数牌隔开至少三格。孤张也可能是有用的牌。"
        : "小七对需要凑齐七个对子。拆牌时要留意现有对子和单张配对的机会。";
      return note + "按这条路线，打" + names[keep.discard] + "后是" + a[id] +
        "向听，打" + names[cut.discard] + "后是" + b[id] + "向听。";
    }
    return null;
  }

  function explain(row, dual, tile) {
    const { table } = dual;
    const chosen = table.discards.find(o => o.discard === tile);
    const best = table.bestDiscards[0];
    const good = isBest(table, tile);
    const keep = good ? chosen : best;
    const original = table.discards.find(o => o.discard === row.actual);
    const alternative = original !== chosen ? original : table.discards.find(o => !isBest(table, o.discard));
    const cut = good ? alternative ?? table.discards.find(o => o !== chosen) : chosen;
    const steps = [];
    let course = row.mode === "tenpai" ? "shape" : "speed";
    const { lone, pairs } = patterns(row.hand, row.jing);
    const natural = Academy.localReason(row.hand, keep, cut, row.jing);
    const extra = draws(keep).filter(t => !draws(cut).some(u => u.tile === t.tile));
    const wild = [row.jing, Mahjong.nextJing(row.jing)];
    // Only cite an overlap if the common completion survives and the other end is really lost.
    const overlap = findOverlap(pairs, keep, cut, wild, extra);
    const route = routeReason(row, keep, cut);
    if (route) {
      steps.push(route);
      course = "routes";
    } else if (wild.includes(cut.discard) && !wild.includes(keep.discard)) {
      steps.push("打" + names[keep.discard] + "能留下" + names[cut.discard] + "这张精，既能按本张用，又能替代缺牌。");
      course = "jing";
    } else if (overlap) {
      const { shared, q, common, other } = overlap;
      steps.push(names[shared.a] + names[shared.b] + "和" + names[q.a] + names[q.b] + "都能接" + names[common] +
        "。打" + names[keep.discard] + "后这张仍有效，还能进" + names[other] + "。改打" + names[cut.discard] + "就少了后一个机会。");
      course = "overlap";
    } else if (natural) {
      steps.push(natural.text);
      course = natural.lesson;
    } else if (lone.includes(keep.discard)) {
      steps.push(names[keep.discard] + "是孤张，没有对子，同花色两格内也没有其他本张可搭。");
      course = "blocks";
    }
    if (!steps.length && keep.shanten > -1 && keep.shanten < cut.shanten) {
      const connected = pairs.find(p => (p.a === cut.discard || p.b === cut.discard) && p.a !== keep.discard && p.b !== keep.discard);
      if (connected) {
        steps.push("打" + names[keep.discard] + "可以保留" + names[connected.a] + names[connected.b] +
          "这组" + connected.type + "。按本张能接" + connected.outs.map(t => names[t]).join("、") + "。");
        course = "split";
      }
    }
    if (dual.diverged) {
      steps.push(dual.divergenceNote);
      course = "wall";
    }
    if (row.highScore) {
      steps.push("原打法保留了更高的自摸分值上限。本回合只比较牌效，不计入命中率。");
      course = "value";
    }
    steps.push(Academy.comparison(keep, cut));
    if (keep.total === cut.total && keep.shanten === cut.shanten) steps.push("按这一步的余张上限，两种选择并列。");
    return { chosen, keep, cut, good, steps, course };
  }

  function summarize(rows) {
    const counted = rows.filter(r => !r.highScore);
    const counts = {};
    for (const id of ["all", ...skills.map(s => s.id)]) {
      const group = id === "all" ? counted : counted.filter(r => r.tags.includes(id));
      counts[id] = [group.filter(r => r.hit).length, group.length];
    }
    return counts;
  }

  function merge(history, entry) {
    const clean = new Map();
    for (const h of [...(Array.isArray(history) ? history : []), ...(entry ? [entry] : [])]) {
      if (typeof h?.key !== "string" || !h.counts) continue;
      if (["all", ...skills.map(s => s.id)].every(id => {
        const v = h.counts[id];
        return Array.isArray(v) && v.length === 2 && v.every(Number.isSafeInteger) && v[0] >= 0 && v[0] <= v[1] && v[1] <= 200;
      })) clean.set(h.key, h);
    }
    return [...clean.values()].slice(-100);
  }

  function report(history) {
    const total = summarize([]);
    for (const item of history) {
      for (const id of Object.keys(total)) {
        total[id][0] += item.counts[id][0];
        total[id][1] += item.counts[id][1];
      }
    }
    const priority = skills.filter(({ id }) => total[id][1] >= 5 && total[id][0] < total[id][1])
      .sort((a, b) => total[a.id][0] / total[a.id][1] - total[b.id][0] / total[b.id][1]);
    return { total, priority };
  }
  return { skills, review, replay, validPosition, validRow, snapshotFor, summarize, merge, report, explain };
})();
