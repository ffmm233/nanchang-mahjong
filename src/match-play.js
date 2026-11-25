const MatchPlay = (() => {
  const SEATS = [0, 1, 2, 3];
  const SCORE_PENDING_NOTE = "分值待核";

  function createRng(seed) {
    let state = (seed >>> 0) || 0x9e3779b9;
    return () => {
      state = (state + 0x6d2b79f5) >>> 0;
      let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
      mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
      return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
    };
  }

  function buildShuffledWall(rng) {
    const tiles = [];
    for (let tile = 0; tile < Mahjong.labels.length; tile++) {
      for (let copy = 0; copy < 4; copy++) tiles.push(tile);
    }
    for (let index = tiles.length - 1; index > 0; index--) {
      const swapIndex = Math.floor(rng() * (index + 1));
      [tiles[index], tiles[swapIndex]] = [tiles[swapIndex], tiles[index]];
    }
    return tiles.map((tile, id) => ({ id, tile }));
  }

  function createWall(seed = 1) {
    return buildShuffledWall(createRng(seed));
  }

  function rollPair(rng) {
    return [1 + Math.floor(rng() * 6), 1 + Math.floor(rng() * 6)];
  }

  function createMatch({
    dealerMode = "human",
    dealer,
    seed,
    wall,
    dice,
    scoringTable = null,
  } = {}) {
    const resolvedSeed = Number.isInteger(seed)
      ? (seed >>> 0)
      : (Math.floor(Math.random() * 0x100000000) >>> 0);
    const rng = createRng(resolvedSeed);
    const resolvedDealer = Number.isInteger(dealer) && dealer >= 0 && dealer < 4
      ? dealer
      : (dealerMode === "random" ? Math.floor(rng() * 4) : 0);
    const resolvedWall = wall ?? buildShuffledWall(rng);
    const resolvedDice = dice ?? {
      first: rollPair(rng),
      second: rollPair(rng),
      flip: rollPair(rng),
    };
    const state = Match.create({
      dealer: resolvedDealer,
      wall: resolvedWall,
      dice: resolvedDice,
      scoringTable,
    });
    return { state, seed: resolvedSeed, dealer: resolvedDealer };
  }

  function nextResponderSeat(state) {
    if (!state || state.phase === "ended") return null;
    if (state.phase === "turn") return state.activeSeat;
    if (state.phase === "discard_response" && state.pending) {
      const tier = state.pending.tiers[state.pending.priorityTier];
      if (!tier) return null;
      for (const seat of tier.responders) {
        if (!Object.hasOwn(state.pending.decisions, seat)) return seat;
      }
      return null;
    }
    if (state.phase === "rob_kong_response" && state.pending) {
      for (const seat of state.pending.responders) {
        if (!Object.hasOwn(state.pending.decisions, seat)) return seat;
      }
      return null;
    }
    return null;
  }

  function cloneAction(action) {
    const copy = { ...action };
    if (Array.isArray(action.useTiles)) copy.useTiles = [...action.useTiles];
    if (Array.isArray(action.sequence)) copy.sequence = [...action.sequence];
    if (Array.isArray(action.patterns)) copy.patterns = [...action.patterns];
    return copy;
  }

  function visibleTileCounts(view) {
    const counts = Array(34).fill(0);
    for (const item of view.hand) counts[item.tile]++;
    if (view.flips) {
      if (Number.isInteger(view.flips.upper)) counts[view.flips.upper]++;
      if (Number.isInteger(view.flips.lower)) counts[view.flips.lower]++;
    }
    for (const river of view.discards) {
      for (const item of river) counts[item.tile]++;
    }
    for (const seatMelds of view.melds) {
      for (const meld of seatMelds) {
        for (const item of meld.tiles) counts[item.tile]++;
      }
    }
    if (view.pending && Number.isInteger(view.pending.tile)) {
      counts[view.pending.tile]++;
    }
    return counts;
  }

  function remainingCopies(knownCounts, tile) {
    return Math.max(0, 4 - (knownCounts[tile] || 0));
  }

  function evaluateSuitShape(suitCounts, baseTile, knownCounts) {
    const memo = new Map();
    function dfs(counts) {
      const key = counts.join("");
      if (memo.has(key)) return memo.get(key);
      const first = counts.findIndex(count => count > 0);
      if (first === -1) return { melds: 0, partials: 0, pairs: 0, detail: 0 };

      const better = (cand, current) => {
        const candWeight = cand.melds * 360 + cand.partials * 130 + cand.detail;
        const curWeight = current.melds * 360 + current.partials * 130 + current.detail;
        return candWeight > curWeight ? cand : current;
      };

      // Skip one copy as isolated tile
      counts[first]--;
      const isolatedBonus = (first >= 2 && first <= 6) ? 10 : (first === 1 || first === 7 ? 5 : 1);
      let best = dfs(counts);
      best = { ...best, detail: best.detail + isolatedBonus };
      counts[first]++;

      // Triplet
      if (counts[first] >= 3) {
        counts[first] -= 3;
        const sub = dfs(counts);
        counts[first] += 3;
        best = better({ melds: sub.melds + 1, partials: sub.partials, pairs: sub.pairs, detail: sub.detail + 18 }, best);
      }

      // Sequence
      if (first <= 6 && counts[first + 1] > 0 && counts[first + 2] > 0) {
        counts[first]--;
        counts[first + 1]--;
        counts[first + 2]--;
        const sub = dfs(counts);
        counts[first]++;
        counts[first + 1]++;
        counts[first + 2]++;
        best = better({ melds: sub.melds + 1, partials: sub.partials, pairs: sub.pairs, detail: sub.detail + 14 }, best);
      }

      // Pair
      if (counts[first] >= 2) {
        counts[first] -= 2;
        const sub = dfs(counts);
        counts[first] += 2;
        const rem = remainingCopies(knownCounts, baseTile + first);
        best = better({
          melds: sub.melds,
          partials: sub.partials + 1,
          pairs: sub.pairs + 1,
          detail: sub.detail + 24 + rem * 12,
        }, best);
      }

      // Adjacent two-tile proto-meld (ryanmen / penchan)
      if (first <= 7 && counts[first + 1] > 0) {
        counts[first]--;
        counts[first + 1]--;
        const sub = dfs(counts);
        counts[first]++;
        counts[first + 1]++;
        let needRem = 0;
        if (first > 0) needRem += remainingCopies(knownCounts, baseTile + first - 1);
        if (first + 2 < 9) needRem += remainingCopies(knownCounts, baseTile + first + 2);
        const twoSidedBonus = (first > 0 && first + 2 < 9) ? 26 : 0;
        best = better({
          melds: sub.melds,
          partials: sub.partials + 1,
          pairs: sub.pairs,
          detail: sub.detail + twoSidedBonus + needRem * 10,
        }, best);
      }

      // Gap proto-meld (kanchan)
      if (first <= 6 && counts[first + 2] > 0) {
        counts[first]--;
        counts[first + 2]--;
        const sub = dfs(counts);
        counts[first]++;
        counts[first + 2]++;
        const needRem = remainingCopies(knownCounts, baseTile + first + 1);
        best = better({
          melds: sub.melds,
          partials: sub.partials + 1,
          pairs: sub.pairs,
          detail: sub.detail + needRem * 9,
        }, best);
      }

      memo.set(key, best);
      return best;
    }
    return dfs([...suitCounts]);
  }

  function evaluateHonorGroup(counts, tiles, knownCounts) {
    const local = tiles.map(tile => counts[tile]);
    let melds = 0;
    let partials = 0;
    let pairs = 0;
    let detail = 0;

    // Triplets first
    for (let index = 0; index < local.length; index++) {
      if (local[index] >= 3) {
        local[index] -= 3;
        melds++;
        detail += 20;
      }
    }

    // Distinct honor sequences (any 3 winds, or 中发白)
    while (local.filter(count => count > 0).length >= 3) {
      let taken = 0;
      // Prefer taking tiles with count === 1 first so pairs remain intact
      const order = local
        .map((count, idx) => ({ count, idx }))
        .filter(item => item.count > 0)
        .sort((left, right) => left.count - right.count || left.idx - right.idx);
      for (const item of order) {
        if (taken === 3) break;
        local[item.idx]--;
        taken++;
      }
      melds++;
      detail += 16;
    }

    // Remaining pairs
    for (let index = 0; index < local.length; index++) {
      if (local[index] >= 2) {
        local[index] -= 2;
        partials++;
        pairs++;
        detail += 22 + remainingCopies(knownCounts, tiles[index]) * 12;
      }
    }

    // Distinct 2-honor proto-sequence
    const singles = [];
    for (let index = 0; index < local.length; index++) {
      if (local[index] > 0) singles.push(index);
    }
    if (singles.length >= 2) {
      let needRem = 0;
      for (let index = 0; index < local.length; index++) {
        if (local[index] === 0) needRem += remainingCopies(knownCounts, tiles[index]);
      }
      partials++;
      detail += 12 + needRem * 8;
    }

    return { melds, partials, pairs, detail };
  }

  function thirteenCapacity(nonWild, wildCount) {
    let suitTotal = 0;
    for (const start of [0, 9, 18]) {
      let best = 0;
      const present = [];
      for (let rank = 0; rank < 9; rank++) {
        if (nonWild[start + rank] > 0) present.push(rank);
      }
      // Pick max subset with pairwise distance >= 3
      for (let first = 0; first < present.length; first++) {
        best = Math.max(best, 1);
        for (let second = first + 1; second < present.length; second++) {
          if (present[second] - present[first] < 3) continue;
          best = Math.max(best, 2);
          for (let third = second + 1; third < present.length; third++) {
            if (present[third] - present[second] >= 3) best = Math.max(best, 3);
          }
        }
      }
      suitTotal += best;
    }
    let distinctHonors = 0;
    for (let tile = 27; tile < 34; tile++) {
      if (nonWild[tile] > 0) distinctHonors++;
    }
    return suitTotal + distinctHonors + wildCount;
  }

  function evaluateStandingHand(handTiles, melds, upperJing, knownCounts) {
    const primary = upperJing.primary;
    const secondary = upperJing.secondary;
    const counts = Mahjong.countTiles(handTiles);
    const primaryCount = counts[primary];
    const secondaryCount = counts[secondary];
    const wildCount = primaryCount + secondaryCount;
    const jingBonus = primaryCount * 36 + secondaryCount * 24;

    let waitCopies = 0;
    let waitKinds = 0;
    let patternBonus = 0;
    for (let tile = 0; tile < 34; tile++) {
      const rem = remainingCopies(knownCounts, tile);
      if (rem <= 0) continue;
      const result = Mahjong.evaluateWin(
        [...handTiles, tile],
        melds,
        primary,
        { method: "draw", winningTile: tile }
      );
      if (!result.canWin) continue;
      waitKinds++;
      waitCopies += rem;
      const { flags } = result;
      let bonus = 0;
      if (flags.jingDiaoBasic || flags.jingDiaoBigSeven || flags.jingDiaoSmallSeven) bonus += 24;
      if (flags.basicGerman || flags.bigSevenGerman || flags.smallSevenGerman ||
          flags.thirteenGerman || flags.sevenStarsGerman) bonus += 18;
      if (flags.bigSeven || flags.smallSeven || flags.sevenStars) bonus += 16;
      if (bonus > patternBonus) patternBonus = bonus;
    }

    if (waitCopies > 0) {
      return {
        isTenpai: true,
        waitCopies,
        waitKinds,
        score: 10000 + waitCopies * 160 + waitKinds * 30 + patternBonus + jingBonus,
      };
    }

    const nonWild = [...counts];
    nonWild[primary] = 0;
    nonWild[secondary] = 0;

    let totalMelds = melds.length;
    let totalPartials = 0;
    let totalPairs = 0;
    let totalDetail = 0;

    for (const start of [0, 9, 18]) {
      const suitResult = evaluateSuitShape(nonWild.slice(start, start + 9), start, knownCounts);
      totalMelds += suitResult.melds;
      totalPartials += suitResult.partials;
      totalPairs += suitResult.pairs;
      totalDetail += suitResult.detail;
    }

    const windResult = evaluateHonorGroup(nonWild, [27, 28, 29, 30], knownCounts);
    const dragonResult = evaluateHonorGroup(nonWild, [31, 32, 33], knownCounts);
    totalMelds += windResult.melds + dragonResult.melds;
    totalPartials += windResult.partials + dragonResult.partials;
    totalPairs += windResult.pairs + dragonResult.pairs;
    totalDetail += windResult.detail + dragonResult.detail;

    const neededMelds = Math.max(0, 4 - totalMelds);
    const effectivePartials = Math.min(totalPartials, neededMelds + (totalPairs > 0 ? 1 : 0));
    const excessPartials = Math.max(0, totalPartials - effectivePartials);
    const jingKeepScore = primaryCount * 620 + secondaryCount * 490;
    const pairBonus = totalPairs > 0 ? 45 : 0;

    const standardScore =
      totalMelds * 360 +
      effectivePartials * 145 +
      excessPartials * 30 +
      pairBonus +
      totalDetail +
      jingKeepScore;

    let smallSevenScore = 0;
    let thirteenScore = 0;
    if (melds.length === 0) {
      let nonWildPairs = 0;
      for (let tile = 0; tile < 34; tile++) {
        nonWildPairs += Math.floor(nonWild[tile] / 2);
      }
      const pairUnits = Math.min(7, nonWildPairs + wildCount);
      if (pairUnits >= 4) {
        smallSevenScore = pairUnits * 260 + jingKeepScore + (pairUnits >= 6 ? 320 : 0);
      }
      const thirteenSlots = thirteenCapacity(nonWild, wildCount);
      if (thirteenSlots >= 10) {
        thirteenScore = thirteenSlots * 150 + jingKeepScore + (thirteenSlots >= 12 ? 280 : 0);
      }
    }

    return {
      isTenpai: false,
      waitCopies: 0,
      waitKinds: 0,
      score: Math.max(standardScore, smallSevenScore, thirteenScore),
    };
  }

  function discardTieBreaker(tile, upperJing) {
    if (tile === upperJing.primary) return -1000;
    if (tile === upperJing.secondary) return -900;
    if (tile >= 27) return 40;
    const rank = tile % 9 + 1;
    if (rank === 1 || rank === 9) return 30;
    if (rank === 2 || rank === 8) return 15;
    return 0;
  }

  function chooseBestDiscard(handTiles, discardActions, melds, upperJing, knownCounts) {
    let best = null;
    for (const action of discardActions) {
      const rest = [...handTiles];
      const idx = rest.indexOf(action.tile);
      if (idx === -1) continue;
      rest.splice(idx, 1);
      const evaluation = evaluateStandingHand(rest, melds, upperJing, knownCounts);
      const tie = discardTieBreaker(action.tile, upperJing);
      if (
        !best ||
        evaluation.score > best.evaluation.score ||
        (evaluation.score === best.evaluation.score && tie > best.tie) ||
        (evaluation.score === best.evaluation.score && tie === best.tie && action.tile > best.action.tile)
      ) {
        best = { action, evaluation, tie };
      }
    }
    return best;
  }

  function removeKinds(handTiles, kindsToRemove) {
    const rest = [...handTiles];
    for (const kind of kindsToRemove) {
      const idx = rest.indexOf(kind);
      if (idx === -1) return null;
      rest.splice(idx, 1);
    }
    return rest;
  }

  function bestStandingAfterClaim(remainingHand, nextMelds, upperJing, knownCounts) {
    const uniqueTiles = [...new Set(remainingHand)];
    let best = null;
    for (const tile of uniqueTiles) {
      const rest = removeKinds(remainingHand, [tile]);
      if (!rest) continue;
      const evaluation = evaluateStandingHand(rest, nextMelds, upperJing, knownCounts);
      if (!best || evaluation.score > best.score) best = evaluation;
    }
    return best;
  }

  function isJingTile(tile, upperJing) {
    return tile === upperJing.primary || tile === upperJing.secondary;
  }

  function chooseAction(view) {
    const legal = Array.isArray(view?.legalActions) ? view.legalActions : [];
    if (!legal.length) return null;

    const huActions = legal.filter(action => action.type === "hu");
    if (huActions.length > 0) {
      huActions.sort((left, right) => (right.score ?? -1) - (left.score ?? -1));
      return cloneAction(huActions[0]);
    }

    const handTiles = view.hand.map(item => item.tile);
    const myMelds = view.melds[view.seat] || [];
    const upperJing = view.upperJing;
    const knownCounts = visibleTileCounts(view);

    if (view.phase === "turn") {
      const discardActions = legal.filter(action => action.type === "discard");
      const bestDiscard = chooseBestDiscard(handTiles, discardActions, myMelds, upperJing, knownCounts);

      const kongActions = legal.filter(action => action.type === "bu_kong" || action.type === "an_kong");
      for (const kong of kongActions) {
        if (isJingTile(kong.tile, upperJing)) continue;
        if (kong.type === "bu_kong") {
          // Take bu_kong if discarding that tile is already close to optimal
          const discardSame = discardActions.find(item => item.tile === kong.tile);
          if (!discardSame || !bestDiscard) continue;
          const rest = removeKinds(handTiles, [kong.tile]);
          const evalIfDiscardSame = evaluateStandingHand(rest, myMelds, upperJing, knownCounts);
          if (bestDiscard.evaluation.isTenpai && !evalIfDiscardSame.isTenpai) continue;
          if (evalIfDiscardSame.score >= bestDiscard.evaluation.score - 60) {
            return cloneAction(kong);
          }
        } else if (kong.type === "an_kong") {
          if (bestDiscard && bestDiscard.evaluation.isTenpai && bestDiscard.evaluation.waitCopies >= 6) {
            continue;
          }
          const rest = removeKinds(handTiles, [kong.tile, kong.tile, kong.tile, kong.tile]);
          if (!rest) continue;
          const nextMelds = [...myMelds, { kind: "an_kong", tiles: [] }];
          // Approximate post-kong standing value (one card short before replacement draw)
          const evalAfter = evaluateStandingHand(rest, nextMelds, upperJing, knownCounts);
          if (!bestDiscard || !bestDiscard.evaluation.isTenpai || evalAfter.isTenpai) {
            return cloneAction(kong);
          }
        }
      }

      return cloneAction(bestDiscard ? bestDiscard.action : discardActions[0]);
    }

    const passAction = legal.find(action => action.type === "pass");
    const passEval = evaluateStandingHand(handTiles, myMelds, upperJing, knownCounts);
    let bestClaim = null;

    for (const action of legal) {
      if (action.type === "pass") continue;

      if (action.type === "ming_kong") {
        if (isJingTile(action.tile, upperJing)) continue;
        const rest = removeKinds(handTiles, [action.tile, action.tile, action.tile]);
        if (!rest) continue;
        const nextMelds = [...myMelds, { kind: "ming_kong", tiles: [] }];
        const evalAfter = evaluateStandingHand(rest, nextMelds, upperJing, knownCounts);
        if (passEval.isTenpai && !evalAfter.isTenpai) continue;
        if (evalAfter.score >= passEval.score - 30) {
          const gain = evalAfter.score - passEval.score + 80;
          if (!bestClaim || gain > bestClaim.gain) {
            bestClaim = { action, gain };
          }
        }
        continue;
      }

      if (action.type === "pong") {
        const rest = removeKinds(handTiles, [action.tile, action.tile]);
        if (!rest) continue;
        const nextMelds = [...myMelds, { kind: "pong", tiles: [] }];
        const claimEval = bestStandingAfterClaim(rest, nextMelds, upperJing, knownCounts);
        if (!claimEval) continue;
        const spendsJing = isJingTile(action.tile, upperJing);
        const qualifies = spendsJing
          ? (!passEval.isTenpai && claimEval.isTenpai)
          : (
            (!passEval.isTenpai && claimEval.isTenpai) ||
            (passEval.isTenpai && claimEval.isTenpai && claimEval.waitCopies > passEval.waitCopies + 1) ||
            (!passEval.isTenpai && claimEval.score > passEval.score + 160)
          );
        if (qualifies) {
          const gain = claimEval.score - passEval.score;
          if (!bestClaim || gain > bestClaim.gain) {
            bestClaim = { action, gain };
          }
        }
        continue;
      }

      if (action.type === "chi") {
        const rest = removeKinds(handTiles, action.useTiles);
        if (!rest) continue;
        const nextMelds = [...myMelds, { kind: "chi", tiles: [] }];
        const claimEval = bestStandingAfterClaim(rest, nextMelds, upperJing, knownCounts);
        if (!claimEval) continue;
        const spendsJing = action.useTiles.some(tile => isJingTile(tile, upperJing));
        const qualifies = spendsJing
          ? (!passEval.isTenpai && claimEval.isTenpai)
          : (
            (!passEval.isTenpai && claimEval.isTenpai) ||
            (passEval.isTenpai && claimEval.isTenpai && claimEval.waitCopies > passEval.waitCopies + 2) ||
            (!passEval.isTenpai && claimEval.score > passEval.score + 210)
          );
        if (qualifies) {
          const gain = claimEval.score - passEval.score;
          if (!bestClaim || gain > bestClaim.gain) {
            bestClaim = { action, gain };
          }
        }
      }
    }

    if (bestClaim) return cloneAction(bestClaim.action);
    return cloneAction(passAction || legal[0]);
  }

  function countOpeningJingScores(state) {
    const { primary, secondary } = state.opening.lowerJing;
    return state.opening.hands.map(hand => {
      const counts = Mahjong.countTiles(hand.map(item => item.tile));
      return 2 * counts[primary] + counts[secondary];
    });
  }

  function countClosingJing(state) {
    if (!state?.endResult) {
      throw new Error("牌局尚未结束，无法统计终局上精");
    }
    const { primary, secondary } = state.opening.upperJing;
    return SEATS.map(seat => {
      const tiles = [
        ...state.endResult.hands[seat].map(item => item.tile),
        ...state.endResult.melds[seat].flatMap(meld => meld.tiles.map(item => item.tile)),
      ];
      const counts = Mahjong.countTiles(tiles);
      return 2 * counts[primary] + counts[secondary];
    });
  }

  function buildOpeningJingInput(state) {
    return {
      hands: state.opening.hands.map(hand => hand.map(item => item.tile)),
      primary: state.opening.lowerJing.primary,
      secondary: state.opening.lowerJing.secondary,
      upperFlip: state.opening.upperFlip.tile,
    };
  }

  function settleOpening(state, scoringTable) {
    const openingJingScores = countOpeningJingScores(state);
    const settled = RoundScoring.settle({
      dealer: state.dealer,
      openingJing: buildOpeningJingInput(state),
    }, scoringTable);
    if (!settled.ok) {
      return { ok: false, issues: settled.issues, openingJingScores };
    }
    return {
      ok: true,
      dealer: state.dealer,
      openingJingScores,
      totals: settled.totals,
      transfers: settled.transfers,
    };
  }

  function resolveWinForSettlement(state, scoringTable) {
    const end = state.endResult;
    const { winner, method, source, winningTile, facts } = end;

    if (method === "rob_kong") {
      return {
        win: null,
        pattern: end.bestPattern || "抢补杠胡",
        scorePending: true,
        pendingReason: "抢补杠胡的完整收付尚未在计分表中确认（见规则第 6.5 节），胡牌分暂标「分值待核」",
        facts,
      };
    }

    const handTiles = end.hands[winner].map(item => item.tile);
    const melds = end.melds[winner];
    const evaluation = Mahjong.evaluateWin(
      handTiles,
      melds,
      state.opening.upperJing.primary,
      { method: method === "draw" ? "draw" : "discard", winningTile: winningTile ? winningTile.tile : undefined }
    );
    const flags = evaluation.flags || {};
    const deZhongDe = !facts.otherHandsHaveJing;

    const isTianOrDi = Boolean(facts.isTianHu || facts.isDiHu);
    const isFirstDrawJingDiao = Boolean(facts.isFirstDrawJingDiao);
    const isSpecialTiming = isTianOrDi || isFirstDrawJingDiao;
    const isKongDraw = Boolean(facts.isKongDraw && method === "draw");

    const candidates = [];
    const pushCandidate = (pattern, scoreMethod) => {
      if (!candidates.some(entry => entry.pattern === pattern && entry.scoreMethod === scoreMethod)) {
        candidates.push({ pattern, scoreMethod });
      }
    };

    // Detect table-outside combinations (Rule 6.5)
    const hasNonBasicKongCombo = isKongDraw &&
      (flags.smallSeven || flags.bigSeven || flags.thirteen || flags.sevenStars) &&
      !(flags.jingDiaoBigSevenGerman && deZhongDe);
    const hasJingDiaoKongDeZhongDeBasic = isKongDraw &&
      flags.jingDiaoBasicGerman && deZhongDe && !flags.jingDiaoBigSevenGerman;
    const hasJingDiaoDeZhongDeNonBigSeven = !isSpecialTiming && !isKongDraw &&
      (flags.jingDiaoBasicGerman || flags.jingDiaoSmallSevenGerman) &&
      deZhongDe && !flags.jingDiaoBigSevenGerman;
    const hasJingDiaoGermanSpecial = isSpecialTiming &&
      facts.isJingDiao && facts.isGerman && !deZhongDe;

    if (hasNonBasicKongCombo || hasJingDiaoKongDeZhongDeBasic ||
        hasJingDiaoDeZhongDeNonBigSeven || hasJingDiaoGermanSpecial) {
      const label = hasNonBasicKongCombo
        ? `杠上开花组合（${end.baseTypes.join("／")}）`
        : hasJingDiaoKongDeZhongDeBasic
          ? "精吊杠开德中德"
          : hasJingDiaoDeZhongDeNonBigSeven
            ? (flags.jingDiaoSmallSevenGerman ? "精吊德中德小七对" : "精吊德中德")
            : "精吊德国天胡／地胡";
      return {
        win: null,
        pattern: label,
        scorePending: true,
        pendingReason: `「${label}」属于计分表外组合（见规则第 6.5 节），胡牌分暂标「分值待核」`,
        facts,
      };
    }

    if (isTianOrDi) {
      pushCandidate("天胡／地胡", "special");
      if (facts.isGerman) pushCandidate("德国天胡／地胡", "special");
      if (facts.isJingDiao) pushCandidate("精吊天胡／地胡", "special");
      if (facts.isGerman && deZhongDe) pushCandidate("德中德天胡／地胡", "special");
      if (facts.isJingDiao && facts.isGerman && deZhongDe) pushCandidate("精吊德中德天胡／地胡", "special");
    } else if (isFirstDrawJingDiao) {
      pushCandidate("精吊天胡／地胡", "special");
      if (facts.isGerman && deZhongDe) pushCandidate("精吊德中德天胡／地胡", "special");
    }

    const scoreMethod = method === "draw" ? "draw" : "discard";
    if (flags.basic) pushCandidate("平胡", scoreMethod);
    if (flags.basicGerman) pushCandidate("德国", scoreMethod);
    if (flags.basicGerman && deZhongDe) pushCandidate("德中德", scoreMethod);
    if (flags.jingDiaoBasic) pushCandidate("精吊", scoreMethod);
    if (flags.jingDiaoBasicGerman) pushCandidate("精吊德国", scoreMethod);

    if (flags.smallSeven) pushCandidate("小七对", scoreMethod);
    if (flags.smallSevenGerman) pushCandidate("德国小七对", scoreMethod);
    if (flags.smallSevenGerman && deZhongDe) pushCandidate("德中德小七对", scoreMethod);
    if (flags.jingDiaoSmallSeven) pushCandidate("精吊小七对", scoreMethod);
    if (flags.jingDiaoSmallSevenGerman) pushCandidate("精吊德国小七对", scoreMethod);

    if (flags.bigSeven) pushCandidate("大七对", scoreMethod);
    if (flags.bigSevenGerman) pushCandidate("德国大七对", scoreMethod);
    if (flags.bigSevenGerman && deZhongDe) pushCandidate("德中德大七对", scoreMethod);
    if (flags.jingDiaoBigSeven) pushCandidate("精吊大七对", scoreMethod);
    if (flags.jingDiaoBigSevenGerman) pushCandidate("精吊德国大七对", scoreMethod);
    if (flags.jingDiaoBigSevenGerman && deZhongDe) pushCandidate("精吊德中德大七对", scoreMethod);
    if (isKongDraw && flags.jingDiaoBigSevenGerman && deZhongDe) {
      pushCandidate("精吊杠开德中德大七对", "draw");
    }

    if (flags.thirteen) pushCandidate("十三烂", scoreMethod);
    if (flags.thirteenGerman) pushCandidate("德国十三烂", scoreMethod);
    if (flags.thirteenGerman && deZhongDe) pushCandidate("德中德十三烂", scoreMethod);
    if (flags.sevenStars) pushCandidate("七星十三烂", scoreMethod);
    if (flags.sevenStarsGerman) pushCandidate("德国七星十三烂", scoreMethod);
    if (flags.sevenStarsGerman && deZhongDe) pushCandidate("德中德七星十三烂", scoreMethod);

    if (isKongDraw) {
      if (flags.basic) pushCandidate("杠上开花", "draw");
      if (flags.basicGerman) pushCandidate("德国杠上开花", "draw");
      if (flags.basicGerman && deZhongDe) pushCandidate("德中德杠上开花", "draw");
      if (flags.jingDiaoBasic) pushCandidate("精吊杠上开花", "draw");
      if (flags.jingDiaoBasicGerman) pushCandidate("精吊德国杠上开花", "draw");
    }

    let bestWin = null;
    let bestGain = -1;
    for (const candidate of candidates) {
      const winInput = {
        winner,
        method: candidate.scoreMethod,
        pattern: candidate.pattern,
      };
      if (candidate.scoreMethod === "discard") winInput.source = source;
      const probe = RoundScoring.settle({ dealer: state.dealer, win: winInput }, scoringTable);
      if (probe.ok && probe.totals[winner] > bestGain) {
        bestGain = probe.totals[winner];
        bestWin = winInput;
      }
    }

    if (!bestWin) {
      return {
        win: null,
        pattern: end.bestPattern || end.baseTypes.join("／") || "未收录牌型",
        scorePending: true,
        pendingReason: "当前胡牌方式或牌型在计分表无对应分值（见规则第 6.5 节），胡牌分暂标「分值待核」",
        facts,
      };
    }

    return {
      win: bestWin,
      pattern: bestWin.pattern,
      scorePending: false,
      pendingReason: null,
      facts,
    };
  }

  function settleMatch(state, scoringTable) {
    if (!state || state.phase !== "ended" || !state.endResult) {
      return { ok: false, issues: ["牌局尚未结束，无法结算"] };
    }
    const openingJingScores = countOpeningJingScores(state);
    const closingJingScores = countClosingJing(state);
    const copyDealer = Boolean(state.endResult.facts?.copyDealer);

    const round = {
      dealer: state.dealer,
      openingJing: buildOpeningJingInput(state),
      copyDealer,
      closingJing: closingJingScores,
    };

    let winSummary = null;
    if (state.endResult.type === "hu") {
      const resolved = resolveWinForSettlement(state, scoringTable);
      if (resolved.win) round.win = resolved.win;
      winSummary = {
        winner: state.endResult.winner,
        method: state.endResult.method,
        source: state.endResult.source,
        winningTile: state.endResult.winningTile ? state.endResult.winningTile.tile : null,
        pattern: resolved.pattern,
        scorePending: resolved.scorePending,
        pendingReason: resolved.pendingReason,
        scoreNote: resolved.scorePending ? SCORE_PENDING_NOTE : null,
        facts: { ...state.endResult.facts },
      };
    }

    const settled = RoundScoring.settle(round, scoringTable);
    if (!settled.ok) {
      return { ok: false, issues: settled.issues };
    }

    return {
      ok: true,
      endType: state.endResult.type,
      dealer: state.dealer,
      totals: settled.totals,
      transfers: settled.transfers,
      openingJingScores,
      closingJingScores,
      copyDealer,
      win: winSummary,
    };
  }

  function runAutoMatch(state, { maxSteps = 800, onStep, auditEachStep = false } = {}) {
    let steps = 0;
    while (state.phase !== "ended" && steps < maxSteps) {
      const seat = nextResponderSeat(state);
      if (seat === null) {
        return { ok: false, reason: "牌局未结束但无可执行座位", steps, state };
      }
      const view = Match.viewForSeat(state, seat);
      const action = chooseAction(view);
      if (!action) {
        return { ok: false, reason: `座位 ${seat} 未能生成合法动作`, steps, state };
      }
      const result = Match.applyAction(state, action);
      if (!result.ok) {
        return { ok: false, reason: `座位 ${seat} 动作被拒绝：${result.reason}`, steps, action, state };
      }
      steps++;
      if (auditEachStep) {
        const audit = Match.auditTiles(state);
        if (!audit.ok) {
          return { ok: false, reason: `第 ${steps} 步审计失败：${audit.reason}`, steps, state };
        }
      }
      if (onStep) onStep({ step: steps, seat, action, state });
    }
    if (state.phase !== "ended") {
      return { ok: false, reason: `超过最大步数 ${maxSteps} 仍未终局`, steps, state };
    }
    return { ok: true, steps, state };
  }

  return {
    createWall,
    createMatch,
    nextResponderSeat,
    chooseAction,
    countClosingJing,
    settleOpening,
    settleMatch,
    runAutoMatch,
  };
})();
