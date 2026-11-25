const Match = (() => {
  const SEATS = [0, 1, 2, 3];
  const DEAD_WALL_TILES = 34; // 末尾 17 墩海底
  const SCORE_PENDING_NOTE = "分值待核";

  const validSeat = seat => Number.isInteger(seat) && seat >= 0 && seat < 4;
  const validTileKind = tile => Number.isInteger(tile) && tile >= 0 && tile < Mahjong.labels.length;
  const nextSeat = seat => (seat + 1) % 4;
  const otherSeatsInOrder = fromSeat => [1, 2, 3].map(offset => (fromSeat + offset) % 4);

  function cloneTile(tileObj) {
    return { id: tileObj.id, tile: tileObj.tile };
  }

  function cloneMeld(meld) {
    return {
      kind: meld.kind,
      from: meld.from,
      claimedTile: meld.claimedTile ? cloneTile(meld.claimedTile) : null,
      tiles: meld.tiles.map(cloneTile),
    };
  }

  function normalizeDieRoll(value, label) {
    if (Array.isArray(value)) {
      if (value.length !== 2 || !value.every(die => Number.isInteger(die) && die >= 1 && die <= 6)) {
        throw new Error(`${label}需要两个 1 至 6 的整数骰点`);
      }
      return { dice: [value[0], value[1]], sum: value[0] + value[1] };
    }
    if (Number.isInteger(value) && value >= 2 && value <= 12) {
      return { dice: null, sum: value };
    }
    throw new Error(`${label}需要 2 至 12 的点数或两个 1 至 6 的骰点`);
  }

  function normalizeWall(wall) {
    if (!Array.isArray(wall) || wall.length !== 136) {
      throw new Error("牌墙须为 136 张牌");
    }
    const counts = Array(34).fill(0);
    const seenIds = new Set();
    const normalized = wall.map((entry, index) => {
      const id = typeof entry === "object" && entry !== null ? entry.id : index;
      const tile = typeof entry === "object" && entry !== null ? entry.tile : entry;
      if (!Number.isInteger(id) || id < 0 || id >= 136 || seenIds.has(id)) {
        throw new Error("牌墙实体编号须为 0 至 135 且不重复");
      }
      if (!validTileKind(tile)) {
        throw new Error(`牌墙包含无效牌号：${tile}`);
      }
      seenIds.add(id);
      counts[tile]++;
      return { id, tile };
    });
    if (counts.some(count => count !== 4)) {
      throw new Error("牌墙每种牌须恰有四张");
    }
    return normalized;
  }

  function scorePattern(state, seat, pattern, method, sourceSeat) {
    const table = state.scoringTable;
    if (!table) return null;
    if (method === "rob_kong") {
      if (!table.robKong || !Object.hasOwn(table.robKong, pattern)) return null;
      const column = seat === state.dealer ? 2 : sourceSeat === state.dealer ? 3 : 4;
      const amounts = table.robKong[pattern]?.[column];
      if (!Array.isArray(amounts) || amounts.length !== 3 || amounts.some(value => !Number.isInteger(value) || value <= 0)) {
        return null;
      }
      return amounts.reduce((sum, value) => sum + value, 0);
    }
    const settled = RoundScoring.settle({
      dealer: state.dealer,
      win: {
        winner: seat,
        method,
        source: method === "discard" ? sourceSeat : undefined,
        pattern,
      },
    }, table);
    return settled.ok ? settled.totals[seat] : null;
  }

  function evaluateCandidateWin(state, seat, extraTile, method, sourceSeat, context = {}) {
    const handTiles = state.hands[seat].map(item => item.tile);
    if (extraTile) handTiles.push(extraTile.tile);
    const winningTileKind = extraTile
      ? extraTile.tile
      : (state.lastDrawnTile ? state.lastDrawnTile.tile : undefined);

    const evaluation = Mahjong.evaluateWin(
      handTiles,
      state.melds[seat],
      state.opening.upperJing.primary,
      { method: method === "draw" ? "draw" : "discard", winningTile: winningTileKind }
    );
    if (!evaluation.canWin) {
      return { canWin: false };
    }

    const { flags } = evaluation;
    const isGerman = Boolean(
      flags.basicGerman || flags.bigSevenGerman || flags.smallSevenGerman ||
      flags.thirteenGerman || flags.sevenStarsGerman ||
      flags.jingDiaoBasicGerman || flags.jingDiaoBigSevenGerman || flags.jingDiaoSmallSevenGerman
    );
    const isJingDiao = Boolean(
      flags.jingDiaoBasic || flags.jingDiaoBigSeven || flags.jingDiaoSmallSeven
    );

    const candidateEntries = [];
    const pushCandidate = (pattern, scoreMethod) => {
      if (!candidateEntries.some(entry => entry.pattern === pattern && entry.scoreMethod === scoreMethod)) {
        candidateEntries.push({ pattern, scoreMethod });
      }
    };

    if (context.isTianHu || context.isDiHu) {
      pushCandidate("天胡／地胡", "special");
      if (isGerman) pushCandidate("德国天胡／地胡", "special");
      if (isJingDiao) pushCandidate("精吊天胡／地胡", "special");
    }

    const baseMethod = method === "rob_kong" ? "rob_kong" : method;
    if (flags.basic) pushCandidate("平胡", baseMethod);
    if (flags.basicGerman) pushCandidate("德国", baseMethod);
    if (flags.jingDiaoBasic) pushCandidate("精吊", baseMethod);
    if (flags.jingDiaoBasicGerman) pushCandidate("精吊德国", baseMethod);
    if (flags.smallSeven) pushCandidate("小七对", baseMethod);
    if (flags.smallSevenGerman) pushCandidate("德国小七对", baseMethod);
    if (flags.jingDiaoSmallSeven) pushCandidate("精吊小七对", baseMethod);
    if (flags.jingDiaoSmallSevenGerman) pushCandidate("精吊德国小七对", baseMethod);
    if (flags.bigSeven) pushCandidate("大七对", baseMethod);
    if (flags.bigSevenGerman) pushCandidate("德国大七对", baseMethod);
    if (flags.jingDiaoBigSeven) pushCandidate("精吊大七对", baseMethod);
    if (flags.jingDiaoBigSevenGerman) pushCandidate("精吊德国大七对", baseMethod);
    if (flags.thirteen) pushCandidate("十三烂", baseMethod);
    if (flags.thirteenGerman) pushCandidate("德国十三烂", baseMethod);
    if (flags.sevenStars) pushCandidate("七星十三烂", baseMethod);
    if (flags.sevenStarsGerman) pushCandidate("德国七星十三烂", baseMethod);
    if (context.isKongDraw && method === "draw") {
      pushCandidate("杠上开花", "draw");
      if (flags.basicGerman) pushCandidate("德国杠上开花", "draw");
      if (flags.jingDiaoBasic) pushCandidate("精吊杠上开花", "draw");
      if (flags.jingDiaoBasicGerman) pushCandidate("精吊德国杠上开花", "draw");
    }

    let bestPattern = candidateEntries[0]?.pattern ?? null;
    let bestScore = null;
    for (const entry of candidateEntries) {
      const points = scorePattern(state, seat, entry.pattern, entry.scoreMethod, sourceSeat);
      if (points !== null && (bestScore === null || points > bestScore)) {
        bestScore = points;
        bestPattern = entry.pattern;
      }
    }

    const scorePending = bestScore === null;
    return {
      canWin: true,
      baseTypes: evaluation.baseTypes,
      patterns: candidateEntries.map(entry => entry.pattern),
      bestPattern,
      score: bestScore,
      scorePending,
      scoreNote: scorePending ? SCORE_PENDING_NOTE : null,
      isGerman,
      isJingDiao,
    };
  }

  function checkMissedWinEligibility(state, seat, candidate) {
    const missed = state.missedWin[seat];
    if (!missed) {
      return {
        allowed: true,
        score: candidate.score,
        scorePending: candidate.scorePending,
        scoreNote: candidate.scoreNote,
      };
    }
    if (missed.scorePending || missed.maxScore === null || candidate.scorePending || candidate.score === null) {
      return {
        allowed: true,
        score: candidate.score,
        scorePending: true,
        scoreNote: SCORE_PENDING_NOTE,
      };
    }
    if (candidate.score > missed.maxScore) {
      return {
        allowed: true,
        score: candidate.score,
        scorePending: false,
        scoreNote: null,
      };
    }
    return {
      allowed: false,
      reason: "同圈已放过不低于本次胡分的牌，须胡分更高方可再胡",
    };
  }

  function recordMissedWin(state, seat, candidate) {
    const previous = state.missedWin[seat];
    if (!previous) {
      state.missedWin[seat] = {
        maxScore: candidate.score,
        scorePending: candidate.scorePending,
      };
      return;
    }
    const maxScore = previous.maxScore !== null && candidate.score !== null
      ? Math.max(previous.maxScore, candidate.score)
      : (previous.maxScore !== null ? previous.maxScore : candidate.score);
    state.missedWin[seat] = {
      maxScore,
      scorePending: previous.scorePending || candidate.scorePending,
    };
  }

  function clearMissedWin(state, seat) {
    state.missedWin[seat] = null;
  }

  function clearSkippedSeatsMissedWin(state, fromSeat, claimerSeat) {
    let seat = nextSeat(fromSeat);
    while (seat !== claimerSeat) {
      clearMissedWin(state, seat);
      seat = nextSeat(seat);
    }
  }

  function chiCombinationsForSeat(state, seat, tileKind) {
    const counts = Mahjong.countTiles(state.hands[seat].map(item => item.tile));
    const combinations = [];
    for (const sequence of Mahjong.sequences) {
      if (!sequence.includes(tileKind)) continue;
      const needed = sequence.filter(member => member !== tileKind);
      if (counts[needed[0]] > 0 && counts[needed[1]] > 0) {
        combinations.push({
          useTiles: [...needed],
          sequence: [...sequence],
        });
      }
    }
    return combinations;
  }

  function computeDiscardTiers(state, fromSeat, tileObj) {
    const isDiHu = fromSeat === state.dealer &&
      state.firstDiscards[state.dealer] === null &&
      !state.anyClaimOrKongOccurred;

    const huResponders = [];
    const huCandidates = {};
    const pongKongResponders = [];
    const pongKongOptions = {};
    const chiResponders = [];
    const chiOptions = {};

    for (const seat of otherSeatsInOrder(fromSeat)) {
      const candidate = evaluateCandidateWin(state, seat, tileObj, "discard", fromSeat, { isDiHu });
      if (candidate.canWin) {
        const check = checkMissedWinEligibility(state, seat, candidate);
        if (check.allowed) {
          huResponders.push(seat);
          huCandidates[seat] = {
            ...candidate,
            scorePending: check.scorePending,
            scoreNote: check.scoreNote,
            isDiHu,
          };
        }
      }

      const sameCount = state.hands[seat].filter(item => item.tile === tileObj.tile).length;
      if (sameCount >= 2) {
        pongKongResponders.push(seat);
        pongKongOptions[seat] = {
          canPong: true,
          canMingKong: sameCount >= 3 && state.liveWall.length > 0,
        };
      }
    }

    const downstream = nextSeat(fromSeat);
    const chis = chiCombinationsForSeat(state, downstream, tileObj.tile);
    if (chis.length > 0) {
      chiResponders.push(downstream);
      chiOptions[downstream] = chis;
    }

    return {
      hu: { responders: huResponders, candidates: huCandidates },
      pong_kong: { responders: pongKongResponders, options: pongKongOptions },
      chi: { responders: chiResponders, options: chiOptions },
    };
  }

  function computeRobKongResponders(state, fromSeat, tileObj) {
    const responders = [];
    const candidates = {};
    for (const seat of otherSeatsInOrder(fromSeat)) {
      const candidate = evaluateCandidateWin(state, seat, tileObj, "rob_kong", fromSeat, {});
      if (!candidate.canWin) continue;
      const check = checkMissedWinEligibility(state, seat, candidate);
      if (check.allowed) {
        responders.push(seat);
        candidates[seat] = {
          ...candidate,
          scorePending: check.scorePending,
          scoreNote: check.scoreNote,
        };
      }
    }
    return { responders, candidates };
  }

  function legalActions(state, seat) {
    if (!state || !validSeat(seat) || state.phase === "ended") return [];

    if (state.phase === "turn") {
      if (seat !== state.activeSeat) return [];
      const actions = [];
      const canSelfWin = state.turnSource !== "claim";
      if (canSelfWin) {
        const isTianHu = state.turnSource === "opening";
        const isKongDraw = state.turnSource === "kong_draw";
        const candidate = evaluateCandidateWin(state, seat, null, "draw", undefined, {
          isTianHu,
          isKongDraw,
        });
        if (candidate.canWin) {
          actions.push({
            windowId: state.windowId,
            seat,
            type: "hu",
            method: "draw",
            patterns: candidate.patterns,
            bestPattern: candidate.bestPattern,
            score: candidate.score,
            scorePending: candidate.scorePending,
            scoreNote: candidate.scoreNote,
          });
        }
      }

      const canKong = state.turnSource !== "opening" &&
        state.turnSource !== "claim" &&
        state.liveWall.length > 0;
      if (canKong) {
        const counts = Mahjong.countTiles(state.hands[seat].map(item => item.tile));
        for (let tile = 0; tile < 34; tile++) {
          if (counts[tile] === 4) {
            actions.push({ windowId: state.windowId, seat, type: "an_kong", tile });
          }
        }
        state.melds[seat].forEach((meld, meldIndex) => {
          if (meld.kind !== "pong") return;
          const tile = meld.tiles[0].tile;
          if (counts[tile] > 0) {
            actions.push({ windowId: state.windowId, seat, type: "bu_kong", tile, meldIndex });
          }
        });
      }

      const seenDiscards = new Set();
      for (const item of state.hands[seat]) {
        if (seenDiscards.has(item.tile)) continue;
        seenDiscards.add(item.tile);
        actions.push({ windowId: state.windowId, seat, type: "discard", tile: item.tile, tileId: item.id });
      }
      return actions;
    }

    if (state.phase === "discard_response" && state.pending) {
      const { priorityTier, tiers, decisions, tile } = state.pending;
      const tier = tiers[priorityTier];
      if (!tier || !tier.responders.includes(seat) || Object.hasOwn(decisions, seat)) {
        return [];
      }
      const actions = [];
      if (priorityTier === "hu") {
        const candidate = tier.candidates[seat];
        actions.push({
          windowId: state.windowId,
          seat,
          type: "hu",
          method: "discard",
          tile: tile.tile,
          patterns: candidate.patterns,
          bestPattern: candidate.bestPattern,
          score: candidate.score,
          scorePending: candidate.scorePending,
          scoreNote: candidate.scoreNote,
        });
      } else if (priorityTier === "pong_kong") {
        const option = tier.options[seat];
        if (option.canPong) {
          actions.push({ windowId: state.windowId, seat, type: "pong", tile: tile.tile });
        }
        if (option.canMingKong) {
          actions.push({ windowId: state.windowId, seat, type: "ming_kong", tile: tile.tile });
        }
      } else if (priorityTier === "chi") {
        for (const combo of tier.options[seat]) {
          actions.push({
            windowId: state.windowId,
            seat,
            type: "chi",
            tile: tile.tile,
            useTiles: [...combo.useTiles],
            sequence: [...combo.sequence],
          });
        }
      }
      actions.push({ windowId: state.windowId, seat, type: "pass" });
      return actions;
    }

    if (state.phase === "rob_kong_response" && state.pending) {
      const { responders, candidates, decisions, tile } = state.pending;
      if (!responders.includes(seat) || Object.hasOwn(decisions, seat)) {
        return [];
      }
      const candidate = candidates[seat];
      return [
        {
          windowId: state.windowId,
          seat,
          type: "hu",
          method: "rob_kong",
          tile: tile.tile,
          patterns: candidate.patterns,
          bestPattern: candidate.bestPattern,
          score: candidate.score,
          scorePending: candidate.scorePending,
          scoreNote: candidate.scoreNote,
        },
        { windowId: state.windowId, seat, type: "pass" },
      ];
    }

    return [];
  }

  function viewForSeat(state, seat) {
    if (!validSeat(seat)) {
      throw new Error(`无效座位：${seat}`);
    }
    return {
      seat,
      dealer: state.dealer,
      phase: state.phase,
      windowId: state.windowId,
      activeSeat: state.activeSeat,
      turnSource: state.turnSource,
      liveWallCount: state.liveWall.length,
      deadWallCount: state.deadWall.length,
      flips: {
        upper: state.flips.upper.tile,
        lower: state.flips.lower.tile,
      },
      upperJing: { ...state.opening.upperJing },
      lowerJing: { ...state.opening.lowerJing },
      hand: state.hands[seat].map(cloneTile),
      handCounts: state.hands.map(hand => hand.length),
      melds: state.melds.map(list => list.map(cloneMeld)),
      discards: state.discards.map(list => list.map(cloneTile)),
      pending: state.pending ? {
        kind: state.pending.kind,
        fromSeat: state.pending.fromSeat,
        tile: state.pending.tile.tile,
        priorityTier: state.pending.priorityTier ?? "hu",
      } : null,
      missedWin: state.missedWin[seat] ? { ...state.missedWin[seat] } : null,
      copyDealer: state.copyDealer,
      legalActions: legalActions(state, seat),
      endResult: state.endResult ? JSON.parse(JSON.stringify(state.endResult)) : null,
    };
  }

  function removeTilesByKind(hand, tileKind, count) {
    const removed = [];
    for (let index = 0; index < hand.length && removed.length < count;) {
      if (hand[index].tile === tileKind) {
        removed.push(hand.splice(index, 1)[0]);
      } else {
        index++;
      }
    }
    return removed;
  }

  function removeTileForDiscard(hand, action) {
    if (Number.isInteger(action.tileId)) {
      const byId = hand.findIndex(item => item.id === action.tileId);
      if (byId !== -1 && (action.tile === undefined || hand[byId].tile === action.tile)) {
        return hand.splice(byId, 1)[0];
      }
      return null;
    }
    if (validTileKind(action.tile)) {
      const byKind = hand.findIndex(item => item.tile === action.tile);
      if (byKind !== -1) return hand.splice(byKind, 1)[0];
    }
    return null;
  }

  function otherSeatsHoldUpperJing(state, winner) {
    const { primary, secondary } = state.opening.upperJing;
    for (const seat of SEATS) {
      if (seat === winner) continue;
      const allSeatTiles = [
        ...state.hands[seat],
        ...state.melds[seat].flatMap(meld => meld.tiles),
      ];
      if (allSeatTiles.some(item => item.tile === primary || item.tile === secondary)) {
        return true;
      }
    }
    return false;
  }

  function finalizeHu(state, winner, method, sourceSeat, winningTile, candidate, extraFacts) {
    if (state.endResult) return;
    const isFirstDrawJingDiao = method === "draw" &&
      winner !== state.dealer &&
      state.turnSource === "draw" &&
      state.drawCounts[winner] === 1 &&
      !state.anyClaimOrKongOccurred &&
      candidate.isJingDiao;

    const facts = {
      isTianHu: Boolean(extraFacts.isTianHu),
      isDiHu: Boolean(extraFacts.isDiHu),
      isFirstDrawJingDiao,
      isKongDraw: Boolean(extraFacts.isKongDraw),
      isRobKong: method === "rob_kong",
      isGerman: Boolean(candidate.isGerman),
      isJingDiao: Boolean(candidate.isJingDiao),
      otherHandsHaveJing: otherSeatsHoldUpperJing(state, winner),
      copyDealer: state.copyDealer,
    };

    state.phase = "ended";
    state.activeSeat = null;
    state.turnSource = null;
    state.pending = null;
    state.windowId++;
    state.endResult = {
      type: "hu",
      winner,
      method,
      source: method === "draw" ? null : sourceSeat,
      winningTile: winningTile ? cloneTile(winningTile) : null,
      baseTypes: [...candidate.baseTypes],
      patterns: [...candidate.patterns],
      bestPattern: candidate.bestPattern,
      score: candidate.score,
      scorePending: candidate.scorePending,
      scoreNote: candidate.scoreNote,
      facts,
      hands: state.hands.map(hand => hand.map(cloneTile)),
      melds: state.melds.map(list => list.map(cloneMeld)),
    };
    state.events.push({
      seq: state.events.length + 1,
      type: "end",
      result: JSON.parse(JSON.stringify(state.endResult)),
    });
  }

  function finalizeDrawGame(state) {
    if (state.endResult) return;
    state.phase = "ended";
    state.activeSeat = null;
    state.turnSource = null;
    state.pending = null;
    state.windowId++;
    state.endResult = {
      type: "draw_game",
      reason: "可摸区已空",
      facts: {
        copyDealer: state.copyDealer,
      },
      hands: state.hands.map(hand => hand.map(cloneTile)),
      melds: state.melds.map(list => list.map(cloneMeld)),
    };
    state.events.push({
      seq: state.events.length + 1,
      type: "end",
      result: JSON.parse(JSON.stringify(state.endResult)),
    });
  }

  function drawForSeat(state, seat, source) {
    if (state.liveWall.length === 0) {
      finalizeDrawGame(state);
      return;
    }
    const drawn = source === "kong_draw" ? state.liveWall.pop() : state.liveWall.shift();
    state.hands[seat].push(drawn);
    state.lastDrawnTile = drawn;
    if (source === "draw") {
      state.drawCounts[seat]++;
    }
    clearMissedWin(state, seat);
    state.phase = "turn";
    state.activeSeat = seat;
    state.turnSource = source;
    state.pending = null;
    state.windowId++;
    state.events.push({
      seq: state.events.length + 1,
      type: source === "kong_draw" ? "kong_draw" : "draw",
      seat,
      tile: cloneTile(drawn),
      liveWallCount: state.liveWall.length,
    });
  }

  function checkAndRecordCopyDealer(state, fromSeat, tileKind) {
    if (state.firstDiscards[fromSeat] !== null) return;
    state.firstDiscards[fromSeat] = tileKind;
    if (!state.copyDealerEligible || state.copyDealer) return;
    const dealerTile = state.firstDiscards[state.dealer];
    if (dealerTile === null) return;
    if (SEATS.every(seat => state.firstDiscards[seat] === dealerTile)) {
      state.copyDealer = true;
      state.events.push({
        seq: state.events.length + 1,
        type: "copy_dealer",
        dealer: state.dealer,
        tile: dealerTile,
      });
    }
  }

  function finalizeUnclaimedDiscard(state) {
    const { fromSeat, tile } = state.pending;
    state.discards[fromSeat].push(tile);
    state.pending = null;
    state.events.push({
      seq: state.events.length + 1,
      type: "discard_settled",
      seat: fromSeat,
      tile: cloneTile(tile),
    });
    checkAndRecordCopyDealer(state, fromSeat, tile.tile);
    drawForSeat(state, nextSeat(fromSeat), "draw");
  }

  function completeBuKong(state, seat, meldIndex, tileObj) {
    const targetMeld = state.melds[seat][meldIndex];
    targetMeld.kind = "bu_kong";
    targetMeld.tiles.push(tileObj);
    state.pending = null;
    state.events.push({
      seq: state.events.length + 1,
      type: "bu_kong_settled",
      seat,
      tile: cloneTile(tileObj),
      meldIndex,
    });
    drawForSeat(state, seat, "kong_draw");
  }

  function advanceDiscardTier(state, startTier) {
    const order = ["hu", "pong_kong", "chi"];
    const startIndex = order.indexOf(startTier);
    for (let index = startIndex; index < order.length; index++) {
      const tierName = order[index];
      if (state.pending.tiers[tierName].responders.length > 0) {
        state.pending.priorityTier = tierName;
        state.pending.decisions = {};
        state.phase = "discard_response";
        state.activeSeat = null;
        state.turnSource = null;
        state.windowId++;
        return;
      }
    }
    finalizeUnclaimedDiscard(state);
  }

  function resolveHuDecisions(state, responders, candidates, decisions, onWinner, onAllPassed) {
    for (const seat of responders) {
      if (!Object.hasOwn(decisions, seat)) {
        state.windowId++;
        return;
      }
      if (decisions[seat] === "hu") {
        onWinner(seat, candidates[seat]);
        return;
      }
    }
    onAllPassed();
  }

  function matchAction(state, action, legal) {
    if (!action || typeof action !== "object") {
      return { matched: null, reason: "动作格式无效" };
    }
    if (!validSeat(action.seat)) {
      return { matched: null, reason: "座位号无效" };
    }
    if (state.phase === "ended") {
      return { matched: null, reason: "牌局已结束" };
    }
    if (action.windowId !== state.windowId) {
      return { matched: null, reason: "操作窗口已过期或无效" };
    }
    if (!legal.length) {
      return { matched: null, reason: "当前座位没有合法操作" };
    }

    if (action.type === "discard") {
      const hasTile = action.tileId !== undefined
        ? state.hands[action.seat].some(item => item.id === action.tileId && (action.tile === undefined || item.tile === action.tile))
        : validTileKind(action.tile) && state.hands[action.seat].some(item => item.tile === action.tile);
      const matched = hasTile ? legal.find(item => item.type === "discard") : null;
      return matched ? { matched } : { matched: null, reason: "所选出牌不在手牌中" };
    }

    if (action.type === "chi") {
      if (!Array.isArray(action.useTiles) || action.useTiles.length !== 2) {
        return { matched: null, reason: "吃牌需要指定两张手牌" };
      }
      const key = [...action.useTiles].sort((a, b) => a - b).join(",");
      const matched = legal.find(item =>
        item.type === "chi" &&
        [...item.useTiles].sort((a, b) => a - b).join(",") === key
      );
      return matched ? { matched } : { matched: null, reason: "所选吃牌组合不合法" };
    }

    if (action.type === "an_kong" || action.type === "bu_kong") {
      const matched = legal.find(item => item.type === action.type && item.tile === action.tile);
      return matched ? { matched } : { matched: null, reason: "当前不能执行该杠操作" };
    }

    const matched = legal.find(item => item.type === action.type);
    return matched ? { matched } : { matched: null, reason: "当前时机不能执行该操作" };
  }

  function applyAction(state, action) {
    if (!state || typeof state !== "object") {
      return { ok: false, reason: "牌局状态无效", state };
    }
    const legal = validSeat(action?.seat) ? legalActions(state, action.seat) : [];
    const { matched, reason } = matchAction(state, action, legal);
    if (!matched) {
      return { ok: false, reason, state };
    }

    const snapshot = viewForSeat(state, action.seat);
    const seat = action.seat;

    if (state.phase === "turn") {
      if (action.type === "hu") {
        const isTianHu = state.turnSource === "opening";
        const isKongDraw = state.turnSource === "kong_draw";
        const candidate = evaluateCandidateWin(state, seat, null, "draw", undefined, {
          isTianHu,
          isKongDraw,
        });
        state.events.push({
          seq: state.events.length + 1,
          type: "action",
          seat,
          action: { type: "hu", method: "draw", windowId: action.windowId },
          snapshot,
        });
        finalizeHu(state, seat, "draw", null, state.lastDrawnTile, candidate, {
          isTianHu,
          isKongDraw,
        });
        return { ok: true, state };
      }

      if (action.type === "an_kong") {
        const tiles = removeTilesByKind(state.hands[seat], matched.tile, 4);
        state.melds[seat].push({ kind: "an_kong", from: seat, claimedTile: null, tiles });
        state.copyDealerEligible = false;
        state.anyClaimOrKongOccurred = true;
        clearMissedWin(state, seat);
        state.events.push({
          seq: state.events.length + 1,
          type: "action",
          seat,
          action: { type: "an_kong", tile: matched.tile, tiles: tiles.map(cloneTile), windowId: action.windowId },
          snapshot,
        });
        drawForSeat(state, seat, "kong_draw");
        return { ok: true, state };
      }

      if (action.type === "bu_kong") {
        const [tileObj] = removeTilesByKind(state.hands[seat], matched.tile, 1);
        state.copyDealerEligible = false;
        state.anyClaimOrKongOccurred = true;
        clearMissedWin(state, seat);
        state.events.push({
          seq: state.events.length + 1,
          type: "action",
          seat,
          action: { type: "bu_kong_declare", tile: cloneTile(tileObj), meldIndex: matched.meldIndex, windowId: action.windowId },
          snapshot,
        });
        const { responders, candidates } = computeRobKongResponders(state, seat, tileObj);
        if (responders.length === 0) {
          completeBuKong(state, seat, matched.meldIndex, tileObj);
        } else {
          state.pending = {
            kind: "bu_kong",
            fromSeat: seat,
            tile: tileObj,
            meldIndex: matched.meldIndex,
            responders,
            candidates,
            decisions: {},
          };
          state.phase = "rob_kong_response";
          state.activeSeat = null;
          state.turnSource = null;
          state.windowId++;
        }
        return { ok: true, state };
      }

      if (action.type === "discard") {
        const tileObj = removeTileForDiscard(state.hands[seat], action);
        state.events.push({
          seq: state.events.length + 1,
          type: "action",
          seat,
          action: { type: "discard", tile: cloneTile(tileObj), windowId: action.windowId },
          snapshot,
        });
        const tiers = computeDiscardTiers(state, seat, tileObj);
        state.pending = {
          kind: "discard",
          fromSeat: seat,
          tile: tileObj,
          priorityTier: null,
          tiers,
          decisions: {},
        };
        advanceDiscardTier(state, "hu");
        return { ok: true, state };
      }
    }

    if (state.phase === "discard_response") {
      const { fromSeat, tile, priorityTier, tiers, decisions } = state.pending;
      state.events.push({
        seq: state.events.length + 1,
        type: "action",
        seat,
        action: {
          type: action.type,
          tile: cloneTile(tile),
          useTiles: action.useTiles ? [...action.useTiles] : undefined,
          windowId: action.windowId,
        },
        snapshot,
      });

      if (priorityTier === "hu") {
        decisions[seat] = action.type;
        if (action.type === "pass") {
          recordMissedWin(state, seat, tiers.hu.candidates[seat]);
        }
        resolveHuDecisions(
          state,
          tiers.hu.responders,
          tiers.hu.candidates,
          decisions,
          (winner, candidate) => {
            state.hands[winner].push(tile);
            finalizeHu(state, winner, "discard", fromSeat, tile, candidate, {
              isDiHu: candidate.isDiHu,
            });
          },
          () => advanceDiscardTier(state, "pong_kong")
        );
        return { ok: true, state };
      }

      if (priorityTier === "pong_kong") {
        if (action.type === "pass") {
          advanceDiscardTier(state, "chi");
          return { ok: true, state };
        }
        if (action.type === "pong") {
          const handTiles = removeTilesByKind(state.hands[seat], tile.tile, 2);
          state.melds[seat].push({
            kind: "pong",
            from: fromSeat,
            claimedTile: tile,
            tiles: [...handTiles, tile],
          });
          state.copyDealerEligible = false;
          state.anyClaimOrKongOccurred = true;
          clearMissedWin(state, seat);
          clearSkippedSeatsMissedWin(state, fromSeat, seat);
          state.pending = null;
          state.phase = "turn";
          state.activeSeat = seat;
          state.turnSource = "claim";
          state.lastDrawnTile = null;
          state.windowId++;
          return { ok: true, state };
        }
        if (action.type === "ming_kong") {
          const handTiles = removeTilesByKind(state.hands[seat], tile.tile, 3);
          state.melds[seat].push({
            kind: "ming_kong",
            from: fromSeat,
            claimedTile: tile,
            tiles: [...handTiles, tile],
          });
          state.copyDealerEligible = false;
          state.anyClaimOrKongOccurred = true;
          clearMissedWin(state, seat);
          clearSkippedSeatsMissedWin(state, fromSeat, seat);
          state.pending = null;
          drawForSeat(state, seat, "kong_draw");
          return { ok: true, state };
        }
      }

      if (priorityTier === "chi") {
        if (action.type === "pass") {
          finalizeUnclaimedDiscard(state);
          return { ok: true, state };
        }
        if (action.type === "chi") {
          const [firstKind, secondKind] = matched.useTiles;
          const [firstTile] = removeTilesByKind(state.hands[seat], firstKind, 1);
          const [secondTile] = removeTilesByKind(state.hands[seat], secondKind, 1);
          const meldTiles = [firstTile, secondTile, tile].sort((a, b) => a.tile - b.tile);
          state.melds[seat].push({
            kind: "chi",
            from: fromSeat,
            claimedTile: tile,
            tiles: meldTiles,
          });
          state.copyDealerEligible = false;
          state.anyClaimOrKongOccurred = true;
          clearMissedWin(state, seat);
          state.pending = null;
          state.phase = "turn";
          state.activeSeat = seat;
          state.turnSource = "claim";
          state.lastDrawnTile = null;
          state.windowId++;
          return { ok: true, state };
        }
      }
    }

    if (state.phase === "rob_kong_response") {
      const { fromSeat, tile, meldIndex, responders, candidates, decisions } = state.pending;
      state.events.push({
        seq: state.events.length + 1,
        type: "action",
        seat,
        action: { type: action.type, tile: cloneTile(tile), windowId: action.windowId },
        snapshot,
      });
      decisions[seat] = action.type;
      if (action.type === "pass") {
        recordMissedWin(state, seat, candidates[seat]);
      }
      resolveHuDecisions(
        state,
        responders,
        candidates,
        decisions,
        (winner, candidate) => {
          state.hands[winner].push(tile);
          finalizeHu(state, winner, "rob_kong", fromSeat, tile, candidate, {});
        },
        () => completeBuKong(state, fromSeat, meldIndex, tile)
      );
      return { ok: true, state };
    }

    return { ok: false, reason: "未处理的牌局状态", state };
  }

  function create({ dealer, wall, dice, scoringTable = null }) {
    if (!validSeat(dealer)) {
      throw new Error(`庄家座位无效：${dealer}`);
    }
    const normalizedWall = normalizeWall(wall);
    if (!dice || typeof dice !== "object") {
      throw new Error("需要提供开局和翻牌骰点");
    }
    const firstRoll = normalizeDieRoll(dice.first, "第一次开牌骰点");
    const secondRoll = normalizeDieRoll(dice.second, "第二次开牌骰点");
    const flipRoll = normalizeDieRoll(dice.flip, "翻精骰点");

    const secondRoller = (dealer + (firstRoll.sum - 1)) % 4;
    const startStack = (secondRoller * 17 + firstRoll.sum + secondRoll.sum) % 68;
    const startIndex = startStack * 2;
    const orderedWall = [
      ...normalizedWall.slice(startIndex),
      ...normalizedWall.slice(0, startIndex),
    ];

    const hands = [[], [], [], []];
    let cursor = 0;
    for (let round = 0; round < 3; round++) {
      for (let offset = 0; offset < 4; offset++) {
        const seat = (dealer + offset) % 4;
        hands[seat].push(...orderedWall.slice(cursor, cursor + 4));
        cursor += 4;
      }
    }
    for (let offset = 0; offset < 4; offset++) {
      const seat = (dealer + offset) % 4;
      hands[seat].push(orderedWall[cursor++]);
    }
    hands[dealer].push(orderedWall[cursor++]);

    const liveWallEnd = orderedWall.length - DEAD_WALL_TILES;
    const liveWall = orderedWall.slice(cursor, liveWallEnd);
    const deadWallFull = orderedWall.slice(liveWallEnd);
    const upperOffset = deadWallFull.length - flipRoll.sum * 2;
    const lowerOffset = upperOffset + 1;
    const upperFlip = deadWallFull[upperOffset];
    const lowerFlip = deadWallFull[lowerOffset];
    const deadWall = deadWallFull.filter((_, index) => index !== upperOffset && index !== lowerOffset);

    const upperJing = { primary: upperFlip.tile, secondary: Mahjong.nextJing(upperFlip.tile) };
    const lowerJing = { primary: lowerFlip.tile, secondary: Mahjong.nextJing(lowerFlip.tile) };

    const opening = {
      dealer,
      dice: { first: firstRoll, second: secondRoll, flip: flipRoll },
      secondRoller,
      startStack,
      flipStackFromEnd: flipRoll.sum,
      hands: hands.map(hand => hand.map(cloneTile)),
      upperFlip: cloneTile(upperFlip),
      lowerFlip: cloneTile(lowerFlip),
      upperJing,
      lowerJing,
    };

    const state = {
      dealer,
      scoringTable,
      opening,
      liveWall,
      deadWall,
      flips: { upper: upperFlip, lower: lowerFlip },
      hands,
      melds: [[], [], [], []],
      discards: [[], [], [], []],
      phase: "turn",
      windowId: 1,
      activeSeat: dealer,
      turnSource: "opening",
      lastDrawnTile: hands[dealer][hands[dealer].length - 1],
      pending: null,
      missedWin: [null, null, null, null],
      drawCounts: [0, 0, 0, 0],
      firstDiscards: [null, null, null, null],
      copyDealerEligible: true,
      copyDealer: false,
      anyClaimOrKongOccurred: false,
      events: [],
      endResult: null,
    };

    state.events.push({
      seq: 1,
      type: "opening",
      opening: JSON.parse(JSON.stringify(opening)),
    });

    return state;
  }

  function auditTiles(state) {
    const buckets = [
      ...state.liveWall,
      ...state.deadWall,
      state.flips.upper,
      state.flips.lower,
      ...state.hands.flat(),
      ...state.melds.flat().flatMap(meld => meld.tiles),
      ...state.discards.flat(),
      ...(state.pending ? [state.pending.tile] : []),
    ];
    const ids = new Set();
    const counts = Array(34).fill(0);
    for (const item of buckets) {
      if (!item || !Number.isInteger(item.id) || item.id < 0 || item.id >= 136) {
        return { ok: false, reason: "存在无效实体牌编号", total: buckets.length };
      }
      if (ids.has(item.id)) {
        return { ok: false, reason: `实体牌编号重复：${item.id}`, total: buckets.length };
      }
      if (!validTileKind(item.tile)) {
        return { ok: false, reason: `存在无效牌号：${item.tile}`, total: buckets.length };
      }
      ids.add(item.id);
      counts[item.tile]++;
    }
    if (buckets.length !== 136 || ids.size !== 136) {
      return { ok: false, reason: `实体牌总数应为 136，实际为 ${buckets.length}`, total: buckets.length };
    }
    const badKind = counts.findIndex(count => count !== 4);
    if (badKind !== -1) {
      return { ok: false, reason: `牌号 ${badKind} 数量应为 4，实际为 ${counts[badKind]}`, total: buckets.length };
    }
    return { ok: true, total: 136 };
  }

  return { create, legalActions, applyAction, viewForSeat, auditTiles };
})();
