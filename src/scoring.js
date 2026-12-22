const RoundScoring = (() => {
  const seats = [0, 1, 2, 3];
  const validSeat = seat => seats.includes(seat);
  const validTile = tile => Number.isInteger(tile) && tile >= 0 && tile < Mahjong.labels.length;

  function isBigSevenPairs(hand) {
    if (!Array.isArray(hand) || hand.length !== 14 || ![...hand].every(validTile)) return false;
    const groups = Mahjong.countTiles(hand).filter(Boolean).sort((a, b) => a - b);
    return groups.length === 5 && groups[0] === 2 && groups.slice(1).every(size => size === 3);
  }

  function countOpeningJing(opening, dealer) {
    const { hands, primary, secondary, upperFlip } = opening;
    if (!validTile(primary) || !validTile(secondary) || primary === secondary) return;
    if (upperFlip !== undefined && !validTile(upperFlip)) return;
    if (!Array.isArray(hands) || hands.length !== seats.length) return;
    if (!seats.every(seat => Array.isArray(hands[seat]) &&
        hands[seat].length === (seat === dealer ? 14 : 13) &&
        [...hands[seat]].every(validTile))) return;

    const counts = Mahjong.countTiles([...hands.flat(), primary]);
    if (upperFlip !== undefined) counts[upperFlip]++;
    if (counts.some(count => count > 4)) return;

    return hands.map(hand => {
      const tiles = Mahjong.countTiles(hand);
      return 2 * tiles[primary] + tiles[secondary];
    });
  }

  function winPayments(win, dealer, table, issues) {
    const { winner, pattern, method, source, naturalHand } = win;
    if (!validSeat(winner)) {
      issues.push("需要胡牌者的座位");
      return;
    }
    if (typeof pattern !== "string" || !pattern) {
      issues.push("需要已判定的胡牌牌型");
      return;
    }
    if (naturalHand !== undefined && pattern.endsWith("大七对") && !isBigSevenPairs(naturalHand)) {
      issues.push("大七对的本张牌例须为四组刻子加一对将");
      return;
    }
    const opponents = seats.filter(seat => seat !== winner);
    if (method === "special") {
      const amounts = Object.hasOwn(table.special, pattern) ? table.special[pattern] : null;
      if (!amounts) {
        issues.push(`计分表没有特殊胡“${pattern}”的分值`);
        return;
      }
      return { payers: opponents, amounts, label: pattern };
    }
    if (method !== "draw" && method !== "discard") {
      issues.push("胡牌方式需要是自摸、点炮或表内已判定的特殊胡");
      return;
    }
    if (method === "discard" && (!validSeat(source) || source === winner)) {
      issues.push("点炮需要另一家的座位");
      return;
    }
    if (method === "draw" && source !== undefined) {
      issues.push("自摸的结算资料不能同时指定点炮者");
      return;
    }
    const keySeats = method === "draw"
      ? (winner === dealer ? [] : [dealer])
      : (winner === dealer || source === dealer ? [source] : [dealer, source]);
    const column = method === "draw"
      ? (winner === dealer ? 0 : 1)
      : (winner === dealer ? 2 : source === dealer ? 3 : 4);
    const amounts = Object.hasOwn(table.win, pattern) ? table.win[pattern][column] : null;
    if (!amounts) {
      issues.push(`计分表没有“${pattern} · ${table.columns[column]}”的分值`);
      return;
    }
    return {
      payers: [...keySeats, ...opponents.filter(seat => !keySeats.includes(seat))],
      amounts,
      label: `${pattern} · ${table.columns[column]}`
    };
  }

  function settle(round, table) {
    if (!round || !validSeat(round.dealer)) return { ok: false, issues: ["需要庄家的座位"] };
    const { dealer, lookbackJing, openingJing, closingJing, win, copyDealer } = round;
    const issues = [];
    const transfers = [];
    const totals = [0, 0, 0, 0];
    const pay = (stage, reason, from, to, points) => {
      transfers.push({ stage, reason, from, to, points });
      totals[from] -= points;
      totals[to] += points;
    };

    function settleJing(stage, title, scores) {
      if (!Array.isArray(scores) || scores.length !== seats.length ||
          ![...scores].every(score => Number.isInteger(score) && score >= 0 && score <= 12)) {
        issues.push(`${title}需要四家各自的 0 至 12 分精分`);
        return;
      }
      const king = scores.filter(score => score > 0).length === 1;
      scores.forEach((score, to) => {
        if (score === 0) return;
        const rush = table.rush[score];
        const points = rush ? rush[king ? 1 : 0] : score * (king ? 2 : 1);
        const reason = `${title}${rush ? (king ? "霸王冲关" : "冲关") : (king ? "霸王精" : "普通精分")} · ${score} 精分`;
        for (const from of seats) {
          if (from !== to) pay(stage, reason, from, to, points);
        }
      });
    }

    if (
      lookbackJing === undefined &&
      openingJing === undefined &&
      closingJing === undefined &&
      win === undefined &&
      copyDealer !== true
    ) {
      issues.push("需要至少一个已知的结算项目");
    }
    if (lookbackJing !== undefined) settleJing("lookback", "回头一笑", lookbackJing);
    if (openingJing !== undefined) {
      const scores = openingJing && !Array.isArray(openingJing)
        ? countOpeningJing(openingJing, dealer)
        : openingJing;
      if (scores === undefined) issues.push("下精的起手牌或翻精信息无效");
      else settleJing("opening", "下精", scores);
    }
    if (copyDealer === true) {
      for (const to of seats) {
        if (to !== dealer) pay("play", "抄庄", dealer, to, 5);
      }
    } else if (copyDealer !== undefined && copyDealer !== false) {
      issues.push("抄庄需要明确是否发生");
    }
    if (win !== undefined) {
      if (!win || typeof win !== "object") {
        issues.push("需要完整的胡牌信息");
      } else {
        const item = winPayments(win, dealer, table, issues);
        item?.payers.forEach((from, index) => pay("closing", item.label, from, win.winner, item.amounts[index]));
      }
    }
    if (closingJing !== undefined) settleJing("closing", "上精", closingJing);
    return issues.length ? { ok: false, issues } : { ok: true, transfers, totals };
  }

  return { settle, isBigSevenPairs };
})();
