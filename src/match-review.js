const MatchReview = (() => {
  const MELD_ACTION_TYPES = new Set(["chi", "pong", "ming_kong", "an_kong", "bu_kong"]);
  const SCOPE_NOTE_DISCARD = "仅基于当时公开牌面的下一摸听口余张上限，不含对手放铳风险与做牌收益。";
  const SCOPE_NOTE_MELD = "吃／碰／杠取舍涉及进张速度、牌型路线与放铳风险，当前复核仅列明当时公开信息下的可选动作与下一摸听口余张上限。";
  const SCOPE_NOTE_HU = "仅核对当时公开信息下的胡牌候选牌型与表内胡分，不评估过胡搏更大牌型的期望收益。";
  const SCOPE_NOTE_ISHANTEN = "仅统计再摸一张即可入听的一向听有效进张上限（纯理论与结合场况双视角），不含对手放铳风险与两步以上做牌收益。";
  const SCOPE_NOTE_MULTISHANTEN = "仅统计再摸一张即可推进向听数的多向听有效进张上限（纯理论与结合场况双视角），不含对手放铳风险与多步做牌收益。";
  const MAX_ISHANTEN_ITEMS = 3;
  const MAX_MULTISHANTEN_ITEMS = 3;
  const ISHANTEN_DIFF_THRESHOLD = 4;
  const MULTISHANTEN_LIVE_SPREAD = 6;
  const PATTERN_FLAG_LIST = [
    ["basic", "平胡"],
    ["basicGerman", "德国"],
    ["jingDiaoBasic", "精吊"],
    ["jingDiaoBasicGerman", "精吊德国"],
    ["smallSeven", "小七对"],
    ["smallSevenGerman", "德国小七对"],
    ["jingDiaoSmallSeven", "精吊小七对"],
    ["jingDiaoSmallSevenGerman", "精吊德国小七对"],
    ["bigSeven", "大七对"],
    ["bigSevenGerman", "德国大七对"],
    ["jingDiaoBigSeven", "精吊大七对"],
    ["jingDiaoBigSevenGerman", "精吊德国大七对"],
    ["thirteen", "十三烂"],
    ["thirteenGerman", "德国十三烂"],
    ["sevenStars", "七星十三烂"],
    ["sevenStarsGerman", "德国七星十三烂"],
  ];

  const DISTANT_MASKS = [];
  for (let mask = 0; mask < 512; mask++) {
    if ((mask & (mask << 1)) || (mask & (mask << 2))) continue;
    DISTANT_MASKS.push(mask);
  }

  const suitTableCache = new Map();
  const windTableCache = new Map();
  const dragonTableCache = new Map();

  function shantenLabel(shanten) {
    const names = { 0: "听牌", 1: "一向听", 2: "两向听", 3: "三向听", 4: "四向听", 5: "五向听", 6: "六向听" };
    return names[shanten] || `${shanten}向听`;
  }

  function popcount9(mask) {
    let count = 0;
    let x = mask;
    while (x) {
      x &= x - 1;
      count++;
    }
    return count;
  }

  function bestSuitMeldTaatsu(s, idx, m, p, out) {
    while (idx < 9 && s[idx] === 0) idx++;
    if (idx === 9) {
      if (p > out[m]) out[m] = p;
      return;
    }
    if (s[idx] >= 3) {
      s[idx] -= 3;
      bestSuitMeldTaatsu(s, idx, m + 1, p, out);
      s[idx] += 3;
    }
    if (idx <= 6 && s[idx + 1] > 0 && s[idx + 2] > 0) {
      s[idx]--; s[idx + 1]--; s[idx + 2]--;
      bestSuitMeldTaatsu(s, idx, m + 1, p, out);
      s[idx]++; s[idx + 1]++; s[idx + 2]++;
    }
    if (s[idx] >= 2) {
      s[idx] -= 2;
      bestSuitMeldTaatsu(s, idx, m, p + 1, out);
      s[idx] += 2;
    }
    if (idx <= 7 && s[idx + 1] > 0) {
      s[idx]--; s[idx + 1]--;
      bestSuitMeldTaatsu(s, idx, m, p + 1, out);
      s[idx]++; s[idx + 1]++;
    }
    if (idx <= 6 && s[idx + 2] > 0) {
      s[idx]--; s[idx + 2]--;
      bestSuitMeldTaatsu(s, idx, m, p + 1, out);
      s[idx]++; s[idx + 2]++;
    }
    bestSuitMeldTaatsu(s, idx + 1, m, p, out);
  }

  function getSuitGroupTable(slice) {
    const key = slice.join("");
    let cached = suitTableCache.get(key);
    if (cached) return cached;
    const s = [...slice];
    const noHead = [-1, -1, -1, -1, -1];
    bestSuitMeldTaatsu(s, 0, 0, 0, noHead);
    const withHead = [-1, -1, -1, -1, -1];
    for (let i = 0; i < 9; i++) {
      if (s[i] >= 2) {
        s[i] -= 2;
        bestSuitMeldTaatsu(s, 0, 0, 0, withHead);
        s[i] += 2;
      }
    }
    cached = [noHead, withHead];
    suitTableCache.set(key, cached);
    return cached;
  }

  function bestHonorGroupMeldTaatsu(hArr, len, m, p, out) {
    let first = -1;
    for (let i = 0; i < len; i++) {
      if (hArr[i] > 0) { first = i; break; }
    }
    if (first === -1) {
      if (p > out[m]) out[m] = p;
      return;
    }
    if (hArr[first] >= 3) {
      hArr[first] -= 3;
      bestHonorGroupMeldTaatsu(hArr, len, m + 1, p, out);
      hArr[first] += 3;
    }
    // 南昌麻将：任意三张不同风牌或中发白三张可成顺
    for (let j = first + 1; j < len; j++) {
      if (hArr[j] === 0) continue;
      for (let k = j + 1; k < len; k++) {
        if (hArr[k] === 0) continue;
        hArr[first]--; hArr[j]--; hArr[k]--;
        bestHonorGroupMeldTaatsu(hArr, len, m + 1, p, out);
        hArr[first]++; hArr[j]++; hArr[k]++;
      }
    }
    if (hArr[first] >= 2) {
      hArr[first] -= 2;
      bestHonorGroupMeldTaatsu(hArr, len, m, p + 1, out);
      hArr[first] += 2;
    }
    for (let j = first + 1; j < len; j++) {
      if (hArr[j] === 0) continue;
      hArr[first]--; hArr[j]--;
      bestHonorGroupMeldTaatsu(hArr, len, m, p + 1, out);
      hArr[first]++; hArr[j]++;
    }
    const saved = hArr[first];
    hArr[first] = 0;
    bestHonorGroupMeldTaatsu(hArr, len, m, p, out);
    hArr[first] = saved;
  }

  function getHonorGroupTable(slice, cache) {
    const key = slice.join("");
    let cached = cache.get(key);
    if (cached) return cached;
    const len = slice.length;
    const hArr = [...slice];
    const noHead = [-1, -1, -1, -1, -1];
    bestHonorGroupMeldTaatsu(hArr, len, 0, 0, noHead);
    const withHead = [-1, -1, -1, -1, -1];
    for (let i = 0; i < len; i++) {
      if (hArr[i] >= 2) {
        hArr[i] -= 2;
        bestHonorGroupMeldTaatsu(hArr, len, 0, 0, withHead);
        hArr[i] += 2;
      }
    }
    cached = [noHead, withHead];
    cache.set(key, cached);
    return cached;
  }

  function computeShanten(tiles, seatMelds, jing, routes = null) {
    const meldCount = Array.isArray(seatMelds) ? seatMelds.length : 0;
    const needMelds = 4 - meldCount;
    const targetHand13 = 13 - meldCount * 3;
    const secondJing = Mahjong.nextJing(jing);
    const counts = Array(34).fill(0);
    let wild = 0;
    let nonWildTotal = 0;
    for (const tile of tiles) {
      if (tile === jing || tile === secondJing) {
        wild++;
      } else {
        counts[tile]++;
        nonWildTotal++;
      }
    }

    const groups = [
      getSuitGroupTable(counts.slice(0, 9)),
      getSuitGroupTable(counts.slice(9, 18)),
      getSuitGroupTable(counts.slice(18, 27)),
      getHonorGroupTable(counts.slice(27, 31), windTableCache),
      getHonorGroupTable(counts.slice(31, 34), dragonTableCache),
    ];

    let dp = [Array(needMelds + 1).fill(-1), Array(needMelds + 1).fill(-1)];
    dp[0][0] = 0;
    for (const g of groups) {
      const next = [Array(needMelds + 1).fill(-1), Array(needMelds + 1).fill(-1)];
      for (let h1 = 0; h1 <= 1; h1++) {
        for (let m1 = 0; m1 <= needMelds; m1++) {
          if (dp[h1][m1] < 0) continue;
          for (let h2 = 0; h2 <= 1 - h1; h2++) {
            for (let m2 = 0; m2 <= needMelds - m1; m2++) {
              if (g[h2][m2] < 0) continue;
              const cand = dp[h1][m1] + g[h2][m2];
              if (cand > next[h1 + h2][m1 + m2]) next[h1 + h2][m1 + m2] = cand;
            }
          }
        }
      }
      dp = next;
    }

    let bestKept = 0;
    for (let h = 0; h <= 1; h++) {
      for (let m = 0; m <= needMelds; m++) {
        if (dp[h][m] < 0) continue;
        const p = Math.min(dp[h][m], needMelds - m);
        const remaining = nonWildTotal - 3 * m - 2 * p - 2 * h;
        const emptySlots = (needMelds - m - p) + (1 - h);
        const kept = 3 * m + 2 * p + 2 * h + Math.min(remaining, emptySlots);
        if (kept > bestKept) bestKept = kept;
      }
    }
    let shanten = targetHand13 - Math.min(targetHand13 + 1, bestKept + wild);

    if (routes) routes.basic = shanten;
    if (meldCount === 0) {
      let pairs = 0;
      let singles = 0;
      for (let t = 0; t < 34; t++) {
        pairs += Math.floor(counts[t] / 2);
        singles += counts[t] % 2;
      }
      const kept7 = 2 * Math.min(pairs, 7) + Math.min(singles, Math.max(0, 7 - pairs));
      const shanten7 = 13 - Math.min(14, kept7 + wild);
      if (routes) routes.pairs = shanten7;
      if (shanten7 < shanten) shanten = shanten7;

      let honorKeep = 0;
      for (let t = 27; t < 34; t++) {
        if (counts[t] > 0) honorKeep++;
      }
      let suitKeepTotal = 0;
      for (const start of [0, 9, 18]) {
        let present = 0;
        for (let r = 0; r < 9; r++) {
          if (counts[start + r] > 0) present |= 1 << r;
        }
        let bestSuit = 0;
        for (const mask of DISTANT_MASKS) {
          const matched = popcount9(mask & present);
          if (matched > bestSuit) bestSuit = matched;
        }
        suitKeepTotal += bestSuit;
      }
      const kept13 = Math.min(14, honorKeep + suitKeepTotal);
      const shanten13 = 13 - Math.min(14, kept13 + wild);
      if (routes) routes.thirteen = shanten13;
      if (shanten13 < shanten) shanten = shanten13;
    }

    return shanten;
  }

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function tileKindOf(value) {
    if (Number.isInteger(value)) return value;
    if (value && Number.isInteger(value.tile)) return value.tile;
    return null;
  }

  function theoryCountsFromSnapshot(snapshot) {
    const counts = Array(34).fill(0);
    if (!snapshot) return counts;
    const seat = Number.isInteger(snapshot.seat) ? snapshot.seat : 0;

    if (Array.isArray(snapshot.hand)) {
      for (const item of snapshot.hand) {
        if (Number.isInteger(item?.tile)) counts[item.tile]++;
      }
    }
    if (snapshot.flips) {
      if (Number.isInteger(snapshot.flips.upper)) counts[snapshot.flips.upper]++;
      if (Number.isInteger(snapshot.flips.lower)) counts[snapshot.flips.lower]++;
    }
    const selfMelds = Array.isArray(snapshot.melds?.[seat]) ? snapshot.melds[seat] : [];
    for (const meld of selfMelds) {
      if (!Array.isArray(meld?.tiles)) continue;
      for (const item of meld.tiles) {
        if (Number.isInteger(item?.tile)) counts[item.tile]++;
      }
    }
    return counts;
  }

  function visibleCountsFromSnapshot(snapshot) {
    const counts = Array(34).fill(0);
    if (!snapshot) return counts;

    if (Array.isArray(snapshot.hand)) {
      for (const item of snapshot.hand) {
        if (Number.isInteger(item?.tile)) counts[item.tile]++;
      }
    }
    if (snapshot.flips) {
      if (Number.isInteger(snapshot.flips.upper)) counts[snapshot.flips.upper]++;
      if (Number.isInteger(snapshot.flips.lower)) counts[snapshot.flips.lower]++;
    }
    if (Array.isArray(snapshot.discards)) {
      for (const river of snapshot.discards) {
        if (!Array.isArray(river)) continue;
        for (const item of river) {
          if (Number.isInteger(item?.tile)) counts[item.tile]++;
        }
      }
    }
    if (Array.isArray(snapshot.melds)) {
      for (const seatMelds of snapshot.melds) {
        if (!Array.isArray(seatMelds)) continue;
        for (const meld of seatMelds) {
          if (!Array.isArray(meld?.tiles)) continue;
          for (const item of meld.tiles) {
            if (Number.isInteger(item?.tile)) counts[item.tile]++;
          }
        }
      }
    }
    if (snapshot.pending && Number.isInteger(snapshot.pending.tile)) {
      counts[snapshot.pending.tile]++;
    }
    return counts;
  }

  function scoreSelfDrawEvaluation(evaluation, scoreCtx) {
    if (!scoreCtx?.scoringTable || typeof RoundScoring === "undefined") {
      return { bestPattern: null, score: null, scorePending: false };
    }
    const flags = evaluation.flags || {};
    let bestPattern = null;
    let bestScore = null;
    let matchedAny = false;

    for (const [flagKey, pattern] of PATTERN_FLAG_LIST) {
      if (!flags[flagKey]) continue;
      matchedAny = true;
      const settled = RoundScoring.settle({
        dealer: scoreCtx.dealer,
        win: { winner: scoreCtx.seat, method: "draw", pattern },
      }, scoreCtx.scoringTable);
      if (settled.ok) {
        const pts = settled.totals[scoreCtx.seat];
        if (bestScore === null || pts > bestScore) {
          bestScore = pts;
          bestPattern = pattern;
        }
      } else if (bestPattern === null) {
        bestPattern = pattern;
      }
    }
    return {
      bestPattern,
      score: bestScore,
      scorePending: matchedAny && bestScore === null,
    };
  }

  function evaluateHandWaits(hand13, seatMelds, jing, knownCounts, scoreCtx = null) {
    const waits = [];
    let total = 0;
    let maxScore = null;
    let minScore = null;
    let bestPattern = null;
    let anyPending = false;

    for (let tile = 0; tile < 34; tile++) {
      const copies = Math.max(0, 4 - knownCounts[tile]);
      if (copies <= 0) continue;
      const evaluation = Mahjong.evaluateWin(
        [...hand13, tile],
        seatMelds,
        jing,
        scoreCtx ? { method: "draw", winningTile: tile } : undefined
      );
      if (!evaluation.canWin) continue;
      const scored = scoreCtx
        ? scoreSelfDrawEvaluation(evaluation, scoreCtx)
        : { bestPattern: null, score: null, scorePending: false };
      const waitEntry = { tile, copies, types: evaluation.baseTypes };
      if (scoreCtx) {
        waitEntry.bestPattern = scored.bestPattern;
        waitEntry.score = scored.score;
        waitEntry.scorePending = scored.scorePending;
        if (scored.score !== null) {
          if (maxScore === null || scored.score > maxScore) {
            maxScore = scored.score;
            bestPattern = scored.bestPattern;
          }
          if (minScore === null || scored.score < minScore) {
            minScore = scored.score;
          }
        } else if (scored.scorePending) {
          anyPending = true;
          if (bestPattern === null) bestPattern = scored.bestPattern;
        }
      }
      waits.push(waitEntry);
      total += copies;
    }

    const result = { waits, total };
    if (scoreCtx) {
      result.maxScore = maxScore;
      result.minScore = minScore;
      result.bestPattern = bestPattern;
      result.scorePending = maxScore === null && anyPending;
    }
    return result;
  }

  function hasAvailableWait(sub12, drawTile, seatMelds, jing, secondJing, nextCounts, cacheEntry) {
    let canTenpai = cacheEntry.byDraw.get(drawTile);
    if (canTenpai === undefined) {
      canTenpai = Mahjong.evaluateWin([...sub12, drawTile, jing], seatMelds, jing).canWin;
      cacheEntry.byDraw.set(drawTile, canTenpai);
    }
    if (!canTenpai) return false;
    if (nextCounts[jing] < 4 || nextCounts[secondJing] < 4) return true;
    for (let tile = 0; tile < 34; tile++) {
      if (nextCounts[tile] >= 4) continue;
      if (Mahjong.evaluateWin([...sub12, drawTile, tile], seatMelds, jing).canWin) return true;
    }
    return false;
  }

  function getSub12CacheEntry(sub12, seatMelds, jing, sub12Cache) {
    const key = [...sub12].sort((a, b) => a - b).join(",");
    let entry = sub12Cache.get(key);
    if (!entry) {
      const possible = Mahjong.evaluateWin([...sub12, jing, jing], seatMelds, jing).canWin;
      entry = { possible, byDraw: new Map() };
      sub12Cache.set(key, entry);
    }
    return entry;
  }

  function evaluateHandIshanten(hand13, seatMelds, jing, knownCounts, sub12Cache = new Map()) {
    const secondJing = Mahjong.nextJing(jing);
    const validSub12s = [];
    const seenDrop = new Set();
    for (const drop of hand13) {
      if (seenDrop.has(drop)) continue;
      seenDrop.add(drop);
      const sub12 = [...hand13];
      sub12.splice(sub12.indexOf(drop), 1);
      const entry = getSub12CacheEntry(sub12, seatMelds, jing, sub12Cache);
      if (entry.possible) {
        validSub12s.push({ sub12, entry });
      }
    }
    if (!validSub12s.length) {
      return { advances: [], total: 0 };
    }

    const advances = [];
    let total = 0;
    for (let drawTile = 0; drawTile < 34; drawTile++) {
      const copies = Math.max(0, 4 - knownCounts[drawTile]);
      if (copies <= 0) continue;
      const nextCounts = [...knownCounts];
      nextCounts[drawTile]++;
      let canEnterTenpai = false;
      for (const { sub12, entry } of validSub12s) {
        if (hasAvailableWait(sub12, drawTile, seatMelds, jing, secondJing, nextCounts, entry)) {
          canEnterTenpai = true;
          break;
        }
      }
      if (canEnterTenpai) {
        advances.push({ tile: drawTile, copies });
        total += copies;
      }
    }
    return { advances, total };
  }

  function analyzeDiscardsWithCounts(handTiles, seatMelds, jing, candidateTiles, knownCounts, scoreCtx = null) {
    const discards = candidateTiles.map(discard => {
      const rest = [...handTiles];
      const removeIndex = rest.indexOf(discard);
      if (removeIndex !== -1) rest.splice(removeIndex, 1);
      return { discard, ...evaluateHandWaits(rest, seatMelds, jing, knownCounts, scoreCtx) };
    }).sort((a, b) => b.total - a.total || (b.maxScore ?? -1) - (a.maxScore ?? -1) || a.discard - b.discard);

    const tenpaiDiscards = discards.filter(item => item.total > 0);
    const bestTotal = tenpaiDiscards.length ? tenpaiDiscards[0].total : 0;
    const bestDiscards = bestTotal > 0
      ? tenpaiDiscards.filter(item => item.total === bestTotal)
      : [];
    return { discards, tenpaiDiscards, bestDiscards, bestTotal };
  }

  function analyzeIshantenWithCounts(handTiles, seatMelds, jing, candidateTiles, knownCounts, sub12Cache = new Map()) {
    const discards = candidateTiles.map(discard => {
      const rest = [...handTiles];
      const removeIndex = rest.indexOf(discard);
      if (removeIndex !== -1) rest.splice(removeIndex, 1);
      return { discard, ...evaluateHandIshanten(rest, seatMelds, jing, knownCounts, sub12Cache) };
    }).sort((a, b) => b.total - a.total || a.discard - b.discard);

    const activeDiscards = discards.filter(item => item.total > 0);
    const bestTotal = activeDiscards.length ? activeDiscards[0].total : 0;
    const bestDiscards = bestTotal > 0
      ? activeDiscards.filter(item => item.total === bestTotal)
      : [];
    return { discards, activeDiscards, bestDiscards, bestTotal };
  }

  function getMultiShantenAdvanceTiles(hand13, seatMelds, jing, cache) {
    const key = [...hand13].sort((a, b) => a - b).join(",");
    let entry = cache.get(key);
    if (entry) return entry;
    const shanten = computeShanten(hand13, seatMelds, jing);
    const advanceTiles = [];
    for (let drawTile = 0; drawTile < 34; drawTile++) {
      if (computeShanten([...hand13, drawTile], seatMelds, jing) < shanten) {
        advanceTiles.push(drawTile);
      }
    }
    entry = { shanten, advanceTiles };
    cache.set(key, entry);
    return entry;
  }

  function evaluateHandMultiShanten(hand13, seatMelds, jing, knownCounts, cache = new Map()) {
    const { shanten, advanceTiles } = getMultiShantenAdvanceTiles(hand13, seatMelds, jing, cache);
    const advances = [];
    let total = 0;
    for (const tile of advanceTiles) {
      const copies = Math.max(0, 4 - knownCounts[tile]);
      if (copies <= 0) continue;
      advances.push({ tile, copies });
      total += copies;
    }
    return { shanten, advances, total };
  }

  function analyzeMultiShantenWithCounts(handTiles, seatMelds, jing, candidateTiles, knownCounts, cache = new Map()) {
    const discards = candidateTiles.map(discard => {
      const rest = [...handTiles];
      const removeIndex = rest.indexOf(discard);
      if (removeIndex !== -1) rest.splice(removeIndex, 1);
      return { discard, ...evaluateHandMultiShanten(rest, seatMelds, jing, knownCounts, cache) };
    }).sort((a, b) => a.shanten - b.shanten || b.total - a.total || a.discard - b.discard);

    const minShanten = discards.length ? discards[0].shanten : 99;
    const activeDiscards = discards.filter(item => item.shanten === minShanten && item.total > 0);
    const bestTotal = activeDiscards.length ? activeDiscards[0].total : 0;
    const bestDiscards = bestTotal > 0
      ? activeDiscards.filter(item => item.total === bestTotal)
      : [];
    return { minShanten, discards, activeDiscards, bestDiscards, bestTotal };
  }

  function detectDivergence(theoryRes, tableRes, mode) {
    if (theoryRes.bestTotal <= 0) {
      return { diverged: false, note: "" };
    }
    if (tableRes.bestTotal <= 0) {
      const tFirst = theoryRes.bestDiscards[0];
      const unit = mode === "tenpai" ? "听口" : "有效进张";
      return {
        diverged: true,
        note: `纯理论打 ${Mahjong.labels[tFirst.discard]} 有 ${theoryRes.bestTotal} 张${unit}，但扣除场上公开牌后已全部绝张。`,
      };
    }
    const tableBestSet = new Set(tableRes.bestDiscards.map(item => item.discard));
    const sharesBest = theoryRes.bestDiscards.some(item => tableBestSet.has(item.discard));
    if (sharesBest) {
      return { diverged: false, note: "" };
    }
    const tBest = theoryRes.bestDiscards[0];
    const tabBest = tableRes.bestDiscards[0];
    const tInTable = tableRes.discards.find(item => item.discard === tBest.discard)?.total ?? 0;
    const unit = mode === "tenpai" ? "听口" : "有效进张";
    return {
      diverged: true,
      note: `场况改判：纯理论最优打 ${Mahjong.labels[tBest.discard]}（${theoryRes.bestTotal} 张${unit}）扣除牌河后仅剩 ${tInTable} 张；结合场况改打 ${Mahjong.labels[tabBest.discard]} 可留 ${tableRes.bestTotal} 张。`,
    };
  }

  function extractCandidateDiscards(snapshot, handTiles) {
    const legalDiscardSet = new Set(
      (snapshot.legalActions || [])
        .filter(action => action.type === "discard" && Number.isInteger(action.tile))
        .map(action => action.tile)
    );
    return legalDiscardSet.size
      ? [...legalDiscardSet].sort((a, b) => a - b)
      : [...new Set(handTiles)].sort((a, b) => a - b);
  }

  function analyzeSnapshotDiscards(snapshot, options = {}) {
    const empty = {
      canAnalyze: false,
      knownCounts: visibleCountsFromSnapshot(snapshot),
      discards: [],
      tenpaiDiscards: [],
      bestDiscards: [],
      bestTotal: 0,
    };
    if (!snapshot || snapshot.phase !== "turn" || !Array.isArray(snapshot.hand)) {
      return empty;
    }
    const seat = Number.isInteger(snapshot.seat) ? snapshot.seat : 0;
    const handTiles = snapshot.hand.map(item => item.tile);
    const seatMelds = Array.isArray(snapshot.melds?.[seat]) ? snapshot.melds[seat] : [];
    const jing = snapshot.upperJing?.primary;
    if (!Number.isInteger(jing) || seatMelds.length * 3 + handTiles.length !== 14) {
      return empty;
    }

    const knownCounts = visibleCountsFromSnapshot(snapshot);
    const candidateTiles = extractCandidateDiscards(snapshot, handTiles);
    const scoreCtx = options?.scoringTable
      ? { dealer: snapshot.dealer, seat, scoringTable: options.scoringTable }
      : null;
    const res = analyzeDiscardsWithCounts(handTiles, seatMelds, jing, candidateTiles, knownCounts, scoreCtx);

    return {
      canAnalyze: true,
      knownCounts,
      ...res,
    };
  }

  function analyzeSnapshotDual(snapshot, options = {}) {
    if (!snapshot || snapshot.phase !== "turn" || !Array.isArray(snapshot.hand)) {
      return { canAnalyze: false, mode: "tenpai", theory: null, table: null, diverged: false, divergenceNote: "" };
    }
    const seat = Number.isInteger(snapshot.seat) ? snapshot.seat : 0;
    const handTiles = snapshot.hand.map(item => item.tile);
    const seatMelds = Array.isArray(snapshot.melds?.[seat]) ? snapshot.melds[seat] : [];
    const jing = snapshot.upperJing?.primary;
    if (!Number.isInteger(jing) || seatMelds.length * 3 + handTiles.length !== 14) {
      return { canAnalyze: false, mode: "tenpai", theory: null, table: null, diverged: false, divergenceNote: "" };
    }
    const candidateTiles = extractCandidateDiscards(snapshot, handTiles);
    const theoryCounts = theoryCountsFromSnapshot(snapshot);
    const tableCounts = visibleCountsFromSnapshot(snapshot);
    const scoreCtx = options?.scoringTable
      ? { dealer: snapshot.dealer, seat, scoringTable: options.scoringTable }
      : null;

    const theory = analyzeDiscardsWithCounts(handTiles, seatMelds, jing, candidateTiles, theoryCounts, scoreCtx);
    const table = analyzeDiscardsWithCounts(handTiles, seatMelds, jing, candidateTiles, tableCounts, scoreCtx);
    const { diverged, note } = detectDivergence(theory, table, "tenpai");
    return {
      canAnalyze: true,
      mode: "tenpai",
      theory,
      table,
      diverged,
      divergenceNote: note,
    };
  }

  function analyzeIshantenDual(snapshot) {
    if (!snapshot || snapshot.phase !== "turn" || !Array.isArray(snapshot.hand)) {
      return { canAnalyze: false, mode: "ishanten", theory: null, table: null, diverged: false, divergenceNote: "" };
    }
    const seat = Number.isInteger(snapshot.seat) ? snapshot.seat : 0;
    const handTiles = snapshot.hand.map(item => item.tile);
    const seatMelds = Array.isArray(snapshot.melds?.[seat]) ? snapshot.melds[seat] : [];
    const jing = snapshot.upperJing?.primary;
    if (!Number.isInteger(jing) || seatMelds.length * 3 + handTiles.length !== 14) {
      return { canAnalyze: false, mode: "ishanten", theory: null, table: null, diverged: false, divergenceNote: "" };
    }
    const candidateTiles = extractCandidateDiscards(snapshot, handTiles);
    const theoryCounts = theoryCountsFromSnapshot(snapshot);
    const tableCounts = visibleCountsFromSnapshot(snapshot);
    const sub12Cache = new Map();

    const theory = analyzeIshantenWithCounts(handTiles, seatMelds, jing, candidateTiles, theoryCounts, sub12Cache);
    const table = analyzeIshantenWithCounts(handTiles, seatMelds, jing, candidateTiles, tableCounts, sub12Cache);
    const { diverged, note } = detectDivergence(theory, table, "ishanten");
    return {
      canAnalyze: true,
      mode: "ishanten",
      theory,
      table,
      diverged,
      divergenceNote: note,
    };
  }

  function analyzeMultiShantenDual(snapshot) {
    if (!snapshot || snapshot.phase !== "turn" || !Array.isArray(snapshot.hand)) {
      return { canAnalyze: false, mode: "multishanten", shanten: null, theory: null, table: null, diverged: false, divergenceNote: "" };
    }
    const seat = Number.isInteger(snapshot.seat) ? snapshot.seat : 0;
    const handTiles = snapshot.hand.map(item => item.tile);
    const seatMelds = Array.isArray(snapshot.melds?.[seat]) ? snapshot.melds[seat] : [];
    const jing = snapshot.upperJing?.primary;
    if (!Number.isInteger(jing) || seatMelds.length * 3 + handTiles.length !== 14) {
      return { canAnalyze: false, mode: "multishanten", shanten: null, theory: null, table: null, diverged: false, divergenceNote: "" };
    }
    const candidateTiles = extractCandidateDiscards(snapshot, handTiles);
    const theoryCounts = theoryCountsFromSnapshot(snapshot);
    const tableCounts = visibleCountsFromSnapshot(snapshot);
    const shantenCache = new Map();

    const theory = analyzeMultiShantenWithCounts(handTiles, seatMelds, jing, candidateTiles, theoryCounts, shantenCache);
    const table = analyzeMultiShantenWithCounts(handTiles, seatMelds, jing, candidateTiles, tableCounts, shantenCache);
    const { diverged, note } = detectDivergence(theory, table, "multishanten");
    return {
      canAnalyze: true,
      mode: "multishanten",
      shanten: table.minShanten,
      theory,
      table,
      diverged,
      divergenceNote: note,
    };
  }

  function evaluate13TileStage(hand13, seatMelds, jing, knownCounts, scoreCtx = null) {
    const waitsRes = evaluateHandWaits(hand13, seatMelds, jing, knownCounts, scoreCtx);
    if (waitsRes.total > 0) {
      return { stage: "tenpai", total: waitsRes.total, countKinds: waitsRes.waits.length, waits: waitsRes.waits, maxScore: waitsRes.maxScore ?? null, bestPattern: waitsRes.bestPattern ?? null };
    }
    const ishantenRes = evaluateHandIshanten(hand13, seatMelds, jing, knownCounts);
    if (ishantenRes.total > 0) {
      return { stage: "ishanten", total: ishantenRes.total, countKinds: ishantenRes.advances.length, advances: ishantenRes.advances };
    }
    const multiRes = evaluateHandMultiShanten(hand13, seatMelds, jing, knownCounts);
    if (multiRes.total > 0) {
      return { stage: "multishanten", shanten: multiRes.shanten, total: multiRes.total, countKinds: multiRes.advances.length, advances: multiRes.advances };
    }
    return { stage: "other", total: 0, countKinds: 0 };
  }

  function evaluatePostMeldBest(hand14, seatMelds, jing, knownCounts, scoreCtx = null) {
    const candidates = [...new Set(hand14)].sort((a, b) => a - b);
    const tenpaiRes = analyzeDiscardsWithCounts(hand14, seatMelds, jing, candidates, knownCounts, scoreCtx);
    if (tenpaiRes.bestTotal > 0) {
      const best = tenpaiRes.bestDiscards[0];
      return {
        stage: "tenpai",
        bestDiscard: best.discard,
        bestDiscards: tenpaiRes.bestDiscards.map(item => item.discard),
        total: tenpaiRes.bestTotal,
        countKinds: best.waits.length,
        waits: best.waits,
        maxScore: best.maxScore ?? null,
        bestPattern: best.bestPattern ?? null,
      };
    }
    const ishantenRes = analyzeIshantenWithCounts(hand14, seatMelds, jing, candidates, knownCounts);
    if (ishantenRes.bestTotal > 0) {
      const best = ishantenRes.bestDiscards[0];
      return {
        stage: "ishanten",
        bestDiscard: best.discard,
        bestDiscards: ishantenRes.bestDiscards.map(item => item.discard),
        total: ishantenRes.bestTotal,
        countKinds: best.advances.length,
        advances: best.advances,
      };
    }
    const multiRes = analyzeMultiShantenWithCounts(hand14, seatMelds, jing, candidates, knownCounts);
    if (multiRes.bestTotal > 0) {
      const best = multiRes.bestDiscards[0];
      return {
        stage: "multishanten",
        shanten: multiRes.minShanten,
        bestDiscard: best.discard,
        bestDiscards: multiRes.bestDiscards.map(item => item.discard),
        total: multiRes.bestTotal,
        countKinds: best.advances.length,
        advances: best.advances,
      };
    }
    return { stage: "other", bestDiscard: null, bestDiscards: [], total: 0, countKinds: 0 };
  }

  function simulateMeldChoices(snapshot, options = {}) {
    if (!snapshot || snapshot.phase !== "discard_response" || !snapshot.pending) return null;
    const seat = Number.isInteger(snapshot.seat) ? snapshot.seat : 0;
    const legalActions = Array.isArray(snapshot.legalActions) ? snapshot.legalActions : [];
    const claimActions = legalActions.filter(action => action.type === "chi" || action.type === "pong");
    if (!claimActions.length) return null;

    const hand13 = snapshot.hand.map(item => item.tile);
    const seatMelds = Array.isArray(snapshot.melds?.[seat]) ? snapshot.melds[seat] : [];
    const jing = snapshot.upperJing?.primary;
    if (!Number.isInteger(jing) || seatMelds.length * 3 + hand13.length !== 13) return null;

    const theoryCounts = theoryCountsFromSnapshot(snapshot);
    const tableCounts = visibleCountsFromSnapshot(snapshot);
    const scoreCtx = options?.scoringTable
      ? { dealer: snapshot.dealer, seat, scoringTable: options.scoringTable }
      : null;

    const passState = {
      theory: evaluate13TileStage(hand13, seatMelds, jing, theoryCounts, scoreCtx),
      table: evaluate13TileStage(hand13, seatMelds, jing, tableCounts, scoreCtx),
    };

    const pendingTile = snapshot.pending.tile;
    const simTheoryCounts = [...theoryCounts];
    if (Number.isInteger(pendingTile)) simTheoryCounts[pendingTile]++;

    let anyDiverged = false;
    const simOptions = claimActions.map(action => {
      const nextHand = [...hand13];
      const removeList = action.type === "pong" ? [pendingTile, pendingTile] : [...(action.useTiles || [])];
      for (const t of removeList) {
        const idx = nextHand.indexOf(t);
        if (idx !== -1) nextHand.splice(idx, 1);
      }
      const newMeld = {
        kind: action.type,
        from: snapshot.pending.fromSeat,
        claimedTile: pendingTile,
        tiles: (action.type === "pong" ? [pendingTile, pendingTile, pendingTile] : [...(action.sequence || [])]).map(tile => ({ tile })),
      };
      const nextMelds = [...seatMelds, newMeld];
      const theory = evaluatePostMeldBest(nextHand, nextMelds, jing, simTheoryCounts, scoreCtx);
      const table = evaluatePostMeldBest(nextHand, nextMelds, jing, tableCounts, scoreCtx);
      const optionDiverged = (theory.stage !== table.stage) ||
        (theory.bestDiscards.length > 0 && table.bestDiscards.length > 0 &&
          !theory.bestDiscards.some(t => table.bestDiscards.includes(t)));
      if (optionDiverged) anyDiverged = true;
      return {
        action: clone(action),
        theory,
        table,
        diverged: optionDiverged,
      };
    });

    return {
      passState,
      options: simOptions,
      diverged: anyDiverged,
    };
  }

  function isHighScoreRoute(tableRes, actualDiscard) {
    if (!actualDiscard || actualDiscard.total <= 0 || actualDiscard.total >= tableRes.bestTotal) return false;
    if (actualDiscard.maxScore === null || actualDiscard.maxScore === undefined) return false;
    const bestMaxScores = tableRes.bestDiscards
      .map(item => item.maxScore)
      .filter(score => score !== null && score !== undefined);
    if (!bestMaxScores.length) return false;
    return actualDiscard.maxScore > Math.max(...bestMaxScores);
  }

  function summarizeHu(huAction, actualAction) {
    if (actualAction.type !== "hu") return "放弃胡牌";
    if (huAction.method === "draw") return "已自摸胡牌";
    if (huAction.method === "rob_kong") return "已抢杠胡";
    return "已点炮胡";
  }

  function summarizeDiscard(actualDiscard, tableRes) {
    if (!actualDiscard || actualDiscard.total === 0) return "拆听／未听牌";
    if (actualDiscard.total === tableRes.bestTotal) return "已选听口最优";
    if (isHighScoreRoute(tableRes, actualDiscard)) return "偏高分路线";
    return "错失更多听口";
  }

  function summarizeIshanten(actualOption, tableRes, diverged) {
    if (!actualOption || actualOption.total === 0) return "拆掉一向听";
    if (actualOption.total === tableRes.bestTotal) {
      return diverged ? "已按场况改判" : "留搭最优";
    }
    return diverged ? "场况改判留搭" : "留搭进张偏少";
  }

  function summarizeMultiShanten(actualOption, tableRes, diverged) {
    if (!actualOption || actualOption.shanten > tableRes.minShanten) {
      return `退向至${shantenLabel(actualOption ? actualOption.shanten : tableRes.minShanten + 1)}`;
    }
    if (actualOption.total === tableRes.bestTotal) {
      return diverged ? "已按场况改判" : "留搭最优";
    }
    return diverged ? "场况改判留搭" : "留搭进张偏少";
  }

  function summarizeMeld(actualAction) {
    const labelsByType = {
      chi: "选择吃牌",
      pong: "选择碰牌",
      ming_kong: "选择明杠",
      an_kong: "选择暗杠",
      bu_kong: "选择补杠",
      bu_kong_declare: "选择补杠",
      pass: "选择过牌",
      discard: "选择直接出牌",
    };
    return labelsByType[actualAction.type] || "吃／碰／杠取舍";
  }

  function buildHuAnalysis(huAction, snapshot, actualAction) {
    const winningTile = huAction.method === "draw"
      ? (snapshot.hand?.[snapshot.hand.length - 1]?.tile ?? null)
      : (huAction.tile ?? snapshot.pending?.tile ?? null);
    const sourceSeat = huAction.method === "draw"
      ? snapshot.seat
      : (snapshot.pending?.fromSeat ?? null);
    return {
      method: huAction.method,
      winningTile,
      sourceSeat,
      patterns: [...(huAction.patterns || [])],
      bestPattern: huAction.bestPattern ?? null,
      score: huAction.score ?? null,
      scorePending: Boolean(huAction.scorePending),
      scoreNote: huAction.scoreNote ?? null,
      chosenHu: actualAction.type === "hu",
    };
  }

  function inspectLiveTurn(view, options = {}) {
    const none = { isKeyTurn: false, category: "none", badgeText: "", diverged: false };
    if (!view || view.phase === "ended") return none;
    const legalActions = Array.isArray(view.legalActions) ? view.legalActions : [];
    if (!legalActions.length) return none;

    if (legalActions.some(action => action.type === "hu")) {
      return { isKeyTurn: true, category: "hu_window", badgeText: "关键回合 · 可胡牌时机", diverged: false };
    }

    if (view.phase === "discard_response") {
      const hasClaim = legalActions.some(action => action.type === "chi" || action.type === "pong" || action.type === "ming_kong");
      if (!hasClaim) return none;
      const sim = simulateMeldChoices(view, options);
      const diverged = Boolean(sim?.diverged);
      return {
        isKeyTurn: true,
        category: "meld_choice",
        badgeText: diverged ? "关键回合 · 吃／碰选择（注意看牌河）" : "关键回合 · 吃／碰选择",
        diverged,
      };
    }

    if (view.phase === "turn") {
      const dual = analyzeSnapshotDual(view, options);
      if (dual.canAnalyze && (dual.table.tenpaiDiscards.length > 0 || dual.theory.tenpaiDiscards.length > 0)) {
        return {
          isKeyTurn: true,
          category: "tenpai_discard",
          badgeText: dual.diverged ? "关键回合 · 听牌取舍（注意看牌河）" : "关键回合 · 听牌取舍",
          diverged: dual.diverged,
        };
      }
      if (legalActions.some(action => action.type === "an_kong" || action.type === "bu_kong")) {
        return { isKeyTurn: true, category: "meld_choice", badgeText: "关键回合 · 杠牌取舍", diverged: false };
      }
      const ishanten = analyzeIshantenDual(view);
      if (ishanten.canAnalyze && ishanten.table.bestTotal > 0) {
        const active = ishanten.table.activeDiscards;
        const runnerUp = active.find(item => item.total < ishanten.table.bestTotal);
        const runnerUpGap = runnerUp ? ishanten.table.bestTotal - runnerUp.total : 0;
        const onlyNarrowKeep = active.length <= 2 && ishanten.table.discards.length > active.length;
        if (ishanten.diverged || onlyNarrowKeep || runnerUpGap >= ISHANTEN_DIFF_THRESHOLD) {
          return {
            isKeyTurn: true,
            category: "ishanten_discard",
            badgeText: ishanten.diverged ? "关键回合 · 一向听留搭（注意看牌河）" : "关键回合 · 一向听留搭",
            diverged: ishanten.diverged,
          };
        }
        return none;
      }
      const multi = analyzeMultiShantenDual(view);
      if (multi.canAnalyze && multi.shanten >= 2 && multi.table.bestTotal > 0) {
        const active = multi.table.activeDiscards;
        const runnerUp = active.find(item => item.total < multi.table.bestTotal);
        const runnerUpGap = runnerUp ? multi.table.bestTotal - runnerUp.total : 0;
        const onlyOneKeep = active.length === 1 && multi.table.discards.length > 1;
        const hasClearSpread = multi.shanten === 2 &&
          multi.table.bestDiscards.length <= 2 &&
          runnerUpGap >= MULTISHANTEN_LIVE_SPREAD;
        if (multi.diverged || onlyOneKeep || hasClearSpread) {
          const stageText = shantenLabel(multi.shanten);
          return {
            isKeyTurn: true,
            category: "multishanten_discard",
            badgeText: multi.diverged ? `关键回合 · ${stageText}留搭（注意看牌河）` : `关键回合 · ${stageText}留搭`,
            diverged: multi.diverged,
          };
        }
      }
    }

    return none;
  }

  function buildReview(state, options = {}) {
    const seed = options?.seed ?? null;
    const scoringTable = options?.scoringTable ?? state?.scoringTable ?? null;
    if (!state || state.phase !== "ended") {
      return {
        ok: false,
        reason: "牌局尚未结束，无法生成复盘。",
        seed,
        dealer: state?.dealer ?? null,
        endType: null,
        items: [],
      };
    }

    const primaryItems = [];
    const ishantenCandidates = [];
    const multiShantenCandidates = [];
    const events = Array.isArray(state.events) ? state.events : [];

    for (const event of events) {
      if (!event || event.type !== "action" || event.seat !== 0 || !event.snapshot) continue;
      const snapshot = event.snapshot;
      const legalActions = Array.isArray(snapshot.legalActions) ? snapshot.legalActions : [];
      const actualAction = event.action || {};

      const huAction = legalActions.find(action => action.type === "hu") || null;
      const meldOptions = legalActions.filter(action => MELD_ACTION_TYPES.has(action.type));
      const hasMeldChoice = meldOptions.length > 0;
      const dualTenpai = snapshot.phase === "turn"
        ? analyzeSnapshotDual(snapshot, { scoringTable })
        : null;
      const hasTenpaiDiscard = Boolean(
        dualTenpai?.canAnalyze && (dualTenpai.table.tenpaiDiscards.length > 0 || dualTenpai.theory.tenpaiDiscards.length > 0)
      );

      let category = null;
      let categoryLabel = "";
      let summary = "";
      let scopeNote = SCOPE_NOTE_DISCARD;
      let dual = null;
      let meldSim = null;
      let ishantenPriority = null;
      let multiShantenPriority = null;

      const actualDiscardTile = actualAction.type === "discard"
        ? tileKindOf(actualAction.tile)
        : null;

      // Capture before the mistake threshold and top-three filter to keep the denominator unbiased.
      const observe = result => {
        if (!options?.onDiscard || !result?.canAnalyze || result.table.bestTotal <= 0) return;
        const chosen = result.table.discards.find(o => o.discard === actualDiscardTile);
        if (chosen && result.table.discards.length > 1) {
          options.onDiscard(snapshot, event.seq, result, chosen, isHighScoreRoute(result.table, chosen));
        }
      };
      if (actualDiscardTile !== null && !huAction && hasTenpaiDiscard) observe(dualTenpai);

      if (huAction) {
        category = "hu_window";
        categoryLabel = "胡牌时机";
        summary = summarizeHu(huAction, actualAction);
        scopeNote = SCOPE_NOTE_HU;
        if (dualTenpai?.canAnalyze && hasTenpaiDiscard) {
          dual = dualTenpai;
        }
      } else if (actualAction.type === "discard" && hasTenpaiDiscard) {
        category = "tenpai_discard";
        categoryLabel = "听牌取舍";
        const actualTable = dualTenpai.table.discards.find(item => item.discard === actualDiscardTile) || null;
        summary = summarizeDiscard(actualTable, dualTenpai.table);
        scopeNote = SCOPE_NOTE_DISCARD;
        dual = dualTenpai;
      } else if (hasMeldChoice) {
        category = "meld_choice";
        categoryLabel = "吃／碰／杠取舍";
        summary = summarizeMeld(actualAction);
        scopeNote = SCOPE_NOTE_MELD;
        if (snapshot.phase === "discard_response") {
          meldSim = simulateMeldChoices(snapshot, { scoringTable });
        } else if (dualTenpai?.canAnalyze && hasTenpaiDiscard) {
          dual = dualTenpai;
        } else if (options?.onDiscard && actualDiscardTile !== null && snapshot.phase === "turn") {
          const near = analyzeIshantenDual(snapshot);
          if (near.table?.bestTotal || near.theory?.bestTotal) observe(near);
          else {
            const far = analyzeMultiShantenDual(snapshot);
            if (far.shanten >= 2) observe(far);
          }
        }
      } else if (snapshot.phase === "turn" && actualAction.type === "discard") {
        const dualIshanten = analyzeIshantenDual(snapshot);
        if (dualIshanten.canAnalyze && (dualIshanten.table.bestTotal > 0 || dualIshanten.theory.bestTotal > 0)) {
          observe(dualIshanten);
          const actualTable = dualIshanten.table.discards.find(item => item.discard === actualDiscardTile) || {
            discard: actualDiscardTile,
            advances: [],
            total: 0,
          };
          const missedCopies = Math.max(0, dualIshanten.table.bestTotal - actualTable.total);
          if (!dualIshanten.diverged && missedCopies < ISHANTEN_DIFF_THRESHOLD) {
            continue;
          }
          category = "ishanten_discard";
          categoryLabel = "一向听留搭";
          summary = summarizeIshanten(actualTable, dualIshanten.table, dualIshanten.diverged);
          scopeNote = SCOPE_NOTE_ISHANTEN;
          dual = dualIshanten;
          ishantenPriority = { diverged: dualIshanten.diverged ? 1 : 0, missedCopies, seq: event.seq };
        } else {
          const dualMulti = analyzeMultiShantenDual(snapshot);
          if (!dualMulti.canAnalyze || dualMulti.shanten < 2 || (dualMulti.table.bestTotal === 0 && dualMulti.theory.bestTotal === 0)) {
            continue;
          }
          observe(dualMulti);
          const actualTable = dualMulti.table.discards.find(item => item.discard === actualDiscardTile) || {
            discard: actualDiscardTile,
            shanten: dualMulti.table.minShanten + 1,
            advances: [],
            total: 0,
          };
          const regressed = actualTable.shanten > dualMulti.table.minShanten;
          const missedCopies = regressed
            ? dualMulti.table.bestTotal
            : Math.max(0, dualMulti.table.bestTotal - actualTable.total);
          if (!dualMulti.diverged && !regressed && missedCopies < ISHANTEN_DIFF_THRESHOLD) {
            continue;
          }
          category = "multishanten_discard";
          categoryLabel = `${shantenLabel(dualMulti.shanten)}留搭`;
          summary = summarizeMultiShanten(actualTable, dualMulti.table, dualMulti.diverged);
          scopeNote = SCOPE_NOTE_MULTISHANTEN;
          dual = dualMulti;
          multiShantenPriority = { diverged: dualMulti.diverged ? 1 : 0, regressed: regressed ? 1 : 0, missedCopies, seq: event.seq };
        }
      } else {
        continue;
      }

      const tableDiscardSource = dualTenpai?.canAnalyze ? dualTenpai.table : null;
      const actualDiscard = tableDiscardSource && actualDiscardTile !== null
        ? (tableDiscardSource.discards.find(item => item.discard === actualDiscardTile) || {
            discard: actualDiscardTile,
            waits: [],
            total: 0,
          })
        : null;

      let dualPayload = null;
      if (dual) {
        const actualTheory = actualDiscardTile !== null
          ? (dual.theory.discards.find(item => item.discard === actualDiscardTile) || null)
          : null;
        const actualTable = actualDiscardTile !== null
          ? (dual.table.discards.find(item => item.discard === actualDiscardTile) || null)
          : null;
        dualPayload = {
          mode: dual.mode,
          shanten: dual.shanten ?? null,
          diverged: dual.diverged,
          divergenceNote: dual.divergenceNote,
          highScoreRoute: dual.mode === "tenpai" ? isHighScoreRoute(dual.table, actualTable) : false,
          theory: {
            minShanten: dual.theory.minShanten ?? null,
            bestTotal: dual.theory.bestTotal,
            bestDiscards: dual.theory.bestDiscards,
            options: dual.mode === "tenpai" ? dual.theory.tenpaiDiscards : dual.theory.activeDiscards,
            actualOption: actualTheory,
            missedCopies: actualTheory
              ? (dual.mode === "multishanten" && actualTheory.shanten > dual.theory.minShanten
                ? dual.theory.bestTotal
                : Math.max(0, dual.theory.bestTotal - actualTheory.total))
              : null,
          },
          table: {
            minShanten: dual.table.minShanten ?? null,
            bestTotal: dual.table.bestTotal,
            bestDiscards: dual.table.bestDiscards,
            options: dual.mode === "tenpai" ? dual.table.tenpaiDiscards : dual.table.activeDiscards,
            actualOption: actualTable,
            missedCopies: actualTable
              ? (dual.mode === "multishanten" && actualTable.shanten > dual.table.minShanten
                ? dual.table.bestTotal
                : Math.max(0, dual.table.bestTotal - actualTable.total))
              : null,
          },
        };
      }

      const canOpenInHandAnalysis = snapshot.phase === "turn" &&
        Array.isArray(snapshot.melds?.[0]) &&
        snapshot.melds[0].length === 0 &&
        Array.isArray(snapshot.hand) &&
        snapshot.hand.length === 14;

      const record = {
        index: 0,
        eventSeq: event.seq,
        category,
        categoryLabel,
        summary,
        snapshot: clone(snapshot),
        actualAction: clone(actualAction),
        canOpenInHandAnalysis,
        analysis: {
          hu: huAction ? buildHuAnalysis(huAction, snapshot, actualAction) : null,
          discard: tableDiscardSource ? {
            hasTenpai: hasTenpaiDiscard,
            bestTotal: tableDiscardSource.bestTotal,
            bestDiscards: tableDiscardSource.bestDiscards,
            tenpaiDiscards: tableDiscardSource.tenpaiDiscards,
            actualDiscard,
            missedCopies: actualDiscard ? Math.max(0, tableDiscardSource.bestTotal - actualDiscard.total) : null,
            highScoreRoute: isHighScoreRoute(tableDiscardSource, actualDiscard),
          } : null,
          meld: hasMeldChoice ? {
            options: clone(meldOptions),
            canPass: legalActions.some(action => action.type === "pass"),
            canDiscard: legalActions.some(action => action.type === "discard"),
          } : null,
          dual: dualPayload,
          meldSim,
          scopeNote,
        },
      };

      if (ishantenPriority) {
        ishantenCandidates.push({ priority: ishantenPriority, record });
      } else if (multiShantenPriority) {
        multiShantenCandidates.push({ priority: multiShantenPriority, record });
      } else {
        primaryItems.push(record);
      }
    }

    const keptIshanten = ishantenCandidates
      .sort((a, b) =>
        b.priority.diverged - a.priority.diverged ||
        b.priority.missedCopies - a.priority.missedCopies ||
        a.priority.seq - b.priority.seq
      )
      .slice(0, MAX_ISHANTEN_ITEMS)
      .map(entry => entry.record);

    const keptMultiShanten = multiShantenCandidates
      .sort((a, b) =>
        b.priority.diverged - a.priority.diverged ||
        b.priority.regressed - a.priority.regressed ||
        b.priority.missedCopies - a.priority.missedCopies ||
        a.priority.seq - b.priority.seq
      )
      .slice(0, MAX_MULTISHANTEN_ITEMS)
      .map(entry => entry.record);

    const items = [...primaryItems, ...keptIshanten, ...keptMultiShanten]
      .sort((a, b) => a.eventSeq - b.eventSeq)
      .map((item, idx) => ({ ...item, index: idx + 1 }));

    return {
      ok: true,
      seed,
      dealer: state.dealer,
      endType: state.endResult?.type ?? null,
      items,
    };
  }

  return {
    SCOPE_NOTE_DISCARD,
    SCOPE_NOTE_MELD,
    SCOPE_NOTE_HU,
    SCOPE_NOTE_ISHANTEN,
    SCOPE_NOTE_MULTISHANTEN,
    evaluatePostMeldBest,
    computeShanten,
    theoryCountsFromSnapshot,
    visibleCountsFromSnapshot,
    analyzeSnapshotDiscards,
    analyzeSnapshotDual,
    analyzeIshantenDual,
    analyzeMultiShantenDual,
    simulateMeldChoices,
    inspectLiveTurn,
    buildReview,
  };
})();
