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

  function basic(counts, wild, memo) {
    function melds(remainingWild) {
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
            found = melds(remainingWild - needed);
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

    for (const tile of tileIds) {
      for (let taken = Math.min(2, counts[tile]); taken > 0; taken--) {
        const needed = 2 - taken;
        if (needed > wild) continue;
        counts[tile] -= taken;
        const found = melds(wild - needed);
        counts[tile] += taken;
        if (found) return true;
      }
    }
    return wild >= 2 && melds(wild - 2);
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

  function analyze(hand, jing) {
    const counts = countTiles(hand);
    counts[jing]++;
    const memo = new Map();
    const analyses = [];
    for (const discard of [...new Set(hand)].sort((a, b) => a - b)) {
      const rest = [...hand];
      rest.splice(rest.indexOf(discard), 1);
      const waits = [];
      for (const tile of tileIds) {
        const copies = 4 - counts[tile];
        if (copies <= 0) continue;
        const types = winningTypes([...rest, tile], jing, memo);
        if (types.length) waits.push({ tile, copies, types });
      }
      const total = waits.reduce((sum, wait) => sum + wait.copies, 0);
      analyses.push({ discard, waits, total });
    }
    return analyses.sort((a, b) => b.total - a.total || a.discard - b.discard);
  }

  return { labels, suits, honors, sequences, nextJing, countTiles, winningTypes, analyze };
})();
