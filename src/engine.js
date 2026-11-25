const Mahjong = (() => {
  const honors = ["东", "南", "西", "北", "中", "发", "白"];
  const suits = ["万", "筒", "条"];
  const labels = Array.from({ length: 34 }, (_, tile) =>
    tile < 27 ? `${tile % 9 + 1}${suits[Math.floor(tile / 9)]}` : honors[tile - 27]
  );
  const tileIds = labels.map((_, tile) => tile);
  const sequences = [
    ...suits.flatMap((_, suit) =>
      Array.from({ length: 7 }, (_, rank) => [0, 1, 2].map(offset => suit * 9 + rank + offset))
    ),
    [27, 28, 29], [27, 28, 30], [27, 29, 30], [28, 29, 30], [31, 32, 33],
  ];
  const sequencesByTile = tileIds.map(tile => sequences
    .filter(sequence => sequence.includes(tile))
    .map(sequence => sequence.filter(member => member !== tile)));
  const distantMasks = [];
  for (let mask = 0; mask < 512; mask++) {
    if ((mask & (mask << 1)) || (mask & (mask << 2))) continue;
    const size = mask.toString(2).replaceAll("0", "").length;
    distantMasks.push({ mask, size });
  }

  function nextJing(tile) {
    if (tile < 27) return tile % 9 === 8 ? tile - 8 : tile + 1;
    if (tile === 30) return 27;
    if (tile === 33) return 31;
    return tile + 1;
  }

  function countTiles(hand) {
    const counts = Array(34).fill(0);
    for (const tile of hand) counts[tile]++;
    return counts;
  }

  function canFormMelds(counts, remainingWild, memo) {
    const first = counts.findIndex(count => count > 0);
    if (first === -1) return remainingWild % 3 === 0;
    const key = `${remainingWild}|${counts.join("")}`;
    if (memo.has(key)) return memo.get(key);

    counts[first]--;
    let found = false;
    for (const [left, right] of [[first, first], ...sequencesByTile[first]]) {
      const maxLeft = counts[left] > 0 ? 1 : 0;
      for (let takeLeft = maxLeft; takeLeft >= 0 && !found; takeLeft--) {
        counts[left] -= takeLeft;
        const maxRight = counts[right] > 0 ? 1 : 0;
        for (let takeRight = maxRight; takeRight >= 0 && !found; takeRight--) {
          const needed = 2 - takeLeft - takeRight;
          if (needed > remainingWild) continue;
          counts[right] -= takeRight;
          found = canFormMelds(counts, remainingWild - needed, memo);
          counts[right] += takeRight;
        }
        counts[left] += takeLeft;
      }
      if (found) break;
    }
    counts[first]++;
    memo.set(key, found);
    return found;
  }

  function basic(counts, wild, memo) {
    for (const tile of tileIds) {
      for (let taken = Math.min(2, counts[tile]); taken > 0; taken--) {
        const needed = 2 - taken;
        if (needed > wild) continue;
        counts[tile] -= taken;
        const found = canFormMelds(counts, wild - needed, memo);
        counts[tile] += taken;
        if (found) return true;
      }
    }
    return wild >= 2 && canFormMelds(counts, wild - 2, memo);
  }

  function canFormTriplets(counts, wild) {
    let needed = 0;
    for (const count of counts) {
      if (count === 0) continue;
      needed += (3 - (count % 3)) % 3;
      if (needed > wild) return false;
    }
    return (wild - needed) % 3 === 0;
  }

  function allTriplets(counts, wild) {
    for (const tile of tileIds) {
      for (let taken = Math.min(2, counts[tile]); taken > 0; taken--) {
        const needed = 2 - taken;
        if (needed > wild) continue;
        counts[tile] -= taken;
        const found = canFormTriplets(counts, wild - needed);
        counts[tile] += taken;
        if (found) return true;
      }
    }
    return wild >= 2 && canFormTriplets(counts, wild - 2);
  }

  function thirteen(counts, wild) {
    if (counts.some(count => count > 1)) return false;
    let available = counts.slice(27).filter(count => count === 0).length;
    for (const start of [0, 9, 18]) {
      let fixed = 0;
      let used = 0;
      for (let rank = 0; rank < 9; rank++) {
        if (!counts[start + rank]) continue;
        fixed |= 1 << rank;
        used++;
      }
      if ((fixed & (fixed << 1)) || (fixed & (fixed << 2))) return false;
      const capacity = Math.max(...distantMasks
        .filter(candidate => (candidate.mask & fixed) === fixed)
        .map(candidate => candidate.size));
      available += capacity - used;
    }
    return wild <= available;
  }

  function winningTypes(hand, jing, memo = new Map()) {
    const natural = countTiles(hand);
    const counts = [...natural];
    const second = nextJing(jing);
    const wild = counts[jing] + counts[second];
    counts[jing] = 0;
    counts[second] = 0;
    const types = [];
    if (basic(counts, wild, memo)) types.push("基本胡");
    if (counts.filter(count => count % 2 === 1).length <= wild) types.push("七对");
    if (thirteen(counts, wild)) {
      // Reserve one natural copy of each honor even when that copy is jing.
      const realHonors = natural.slice(27).every(count => count > 0);
      const naturalJingHonors = [jing, second].filter(tile => tile >= 27).length;
      const stars = [...counts];
      if (realHonors) stars.fill(1, 27);
      const sevenStars = realHonors && thirteen(stars, wild - naturalJingHonors);
      types.push(sevenStars ? "七星十三烂" : "十三烂");
    }
    return types;
  }

  function knownTileCounts(hand, jing) {
    const counts = countTiles(hand);
    counts[jing]++;
    return counts;
  }

  function findWaits(hand, jing, knownCounts, memo) {
    const waits = [];
    let total = 0;
    for (const tile of tileIds) {
      const copies = 4 - knownCounts[tile];
      if (copies <= 0) continue;
      const types = winningTypes([...hand, tile], jing, memo);
      if (!types.length) continue;
      waits.push({ tile, copies, types });
      total += copies;
    }
    return { waits, total };
  }

  function analyze(hand, jing) {
    // A discarded tile is still known and cannot return to the wall.
    const knownCounts = knownTileCounts(hand, jing);
    const memo = new Map();
    const analyses = [...new Set(hand)].map(discard => {
      const rest = [...hand];
      rest.splice(rest.indexOf(discard), 1);
      return { discard, ...findWaits(rest, jing, knownCounts, memo) };
    });
    return analyses.sort((a, b) => b.total - a.total || a.discard - b.discard);
  }

  function analyzeHand(hand, jing) {
    const isTile = tile => Number.isInteger(tile) && tile >= 0 && tile < labels.length;
    if (jing == null) return { kind: "invalid", issue: { code: "missing-jing" } };
    if (!isTile(jing)) return { kind: "invalid", issue: { code: "invalid-jing" } };
    const count = Array.isArray(hand) ? hand.length : 0;
    if (count !== 13 && count !== 14) return { kind: "invalid", issue: { code: "hand-size", count } };
    for (const tile of hand) {
      if (!isTile(tile)) return { kind: "invalid", issue: { code: "invalid-tile" } };
    }
    const knownCounts = knownTileCounts(hand, jing);
    const excess = knownCounts.findIndex(copies => copies > 4);
    if (excess !== -1) return { kind: "invalid", issue: { code: "tile-limit", tile: excess } };
    if (count === 13) {
      return { kind: "waits", ...findWaits(hand, jing, knownCounts, new Map()) };
    }
    return { kind: "discards", types: winningTypes(hand, jing), discards: analyze(hand, jing) };
  }

  function evaluateWin(hand, melds, jing, options = {}) {
    const meldList = Array.isArray(melds) ? melds : [];
    if (!Array.isArray(hand) || meldList.length * 3 + hand.length !== 14) {
      return { canWin: false, baseTypes: [], flags: {} };
    }
    const natural = countTiles(hand);
    const counts = [...natural];
    const second = nextJing(jing);
    const wild = counts[jing] + counts[second];
    counts[jing] = 0;
    counts[second] = 0;

    const noChi = meldList.every(meld => meld.kind !== "chi");
    const isBasic = basic([...counts], wild, new Map());
    const isBasicGerman = basic([...natural], 0, new Map());
    const isBigSeven = noChi && allTriplets([...counts], wild);
    const isBigSevenGerman = noChi && allTriplets([...natural], 0);
    const isSmallSeven = meldList.length === 0 && counts.filter(count => count % 2 === 1).length <= wild;
    const isSmallSevenGerman = meldList.length === 0 && natural.every(count => count % 2 === 0);
    const isThirteen = meldList.length === 0 && thirteen(counts, wild);
    const isThirteenGerman = meldList.length === 0 && thirteen(natural, 0);

    let isSevenStars = false;
    let isSevenStarsGerman = false;
    if (isThirteen) {
      const realHonors = natural.slice(27).every(count => count > 0);
      const naturalJingHonors = [jing, second].filter(tile => tile >= 27).length;
      const stars = [...counts];
      if (realHonors) stars.fill(1, 27);
      isSevenStars = realHonors && thirteen(stars, wild - naturalJingHonors);
      isSevenStarsGerman = isThirteenGerman && natural.slice(27).every(count => count === 1);
    }

    let jingDiaoBasic = false;
    let jingDiaoBasicGerman = false;
    let jingDiaoBigSeven = false;
    let jingDiaoBigSevenGerman = false;
    let jingDiaoSmallSeven = false;
    let jingDiaoSmallSevenGerman = false;

    if (options.method === "draw" && Number.isInteger(options.winningTile)) {
      const removeIndex = hand.indexOf(options.winningTile);
      if (removeIndex !== -1) {
        const beforeHand = [...hand];
        beforeHand.splice(removeIndex, 1);
        const beforeNatural = countTiles(beforeHand);
        const beforeWild = beforeNatural[jing] + beforeNatural[second];
        if (beforeWild >= 1) {
          const beforeCounts = [...beforeNatural];
          beforeCounts[jing] = 0;
          beforeCounts[second] = 0;
          const restWild = beforeWild - 1;
          jingDiaoBasic = canFormMelds([...beforeCounts], restWild, new Map());
          jingDiaoBigSeven = noChi && canFormTriplets(beforeCounts, restWild);
          jingDiaoSmallSeven = meldList.length === 0 && beforeCounts.filter(count => count % 2 === 1).length <= restWild;

          const checkNaturalJingDiao = checker => {
            for (const jingTile of [jing, second]) {
              if (beforeNatural[jingTile] <= 0) continue;
              const temp = [...beforeNatural];
              temp[jingTile]--;
              if (checker(temp)) return true;
            }
            return false;
          };
          jingDiaoBasicGerman = checkNaturalJingDiao(temp => canFormMelds(temp, 0, new Map()));
          jingDiaoBigSevenGerman = noChi && checkNaturalJingDiao(temp => canFormTriplets(temp, 0));
          jingDiaoSmallSevenGerman = meldList.length === 0 && checkNaturalJingDiao(temp => temp.every(count => count % 2 === 0));
        }
      }
    }

    const baseTypes = [];
    if (isBasic) baseTypes.push("基本胡");
    if (isBigSeven) baseTypes.push("大七对");
    if (isSmallSeven) baseTypes.push("小七对");
    if (isThirteen) baseTypes.push(isSevenStars ? "七星十三烂" : "十三烂");

    return {
      canWin: baseTypes.length > 0,
      baseTypes,
      flags: {
        basic: isBasic,
        basicGerman: isBasicGerman,
        bigSeven: isBigSeven,
        bigSevenGerman: isBigSevenGerman,
        smallSeven: isSmallSeven,
        smallSevenGerman: isSmallSevenGerman,
        thirteen: isThirteen,
        thirteenGerman: isThirteenGerman,
        sevenStars: isSevenStars,
        sevenStarsGerman: isSevenStarsGerman,
        jingDiaoBasic,
        jingDiaoBasicGerman,
        jingDiaoBigSeven,
        jingDiaoBigSevenGerman,
        jingDiaoSmallSeven,
        jingDiaoSmallSevenGerman,
      },
    };
  }

  return { labels, suits, honors, sequences, nextJing, countTiles, winningTypes, analyze, analyzeHand, evaluateWin };
})();
