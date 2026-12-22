const assert=require("node:assert/strict");
const DEFAULT_DICE = { first: [1, 1], second: [1, 1], flip: [1, 1] };

function buildWall({ dealer = 0, dice = DEFAULT_DICE, hands, liveFront = [], liveBack = [], upperFlip = 33, lowerFlip = 32 }) {
  const firstSum = Array.isArray(dice.first) ? dice.first[0] + dice.first[1] : dice.first;
  const secondSum = Array.isArray(dice.second) ? dice.second[0] + dice.second[1] : dice.second;
  const flipSum = Array.isArray(dice.flip) ? dice.flip[0] + dice.flip[1] : dice.flip;

  const pool = Array(34).fill(4);
  const take = tile => {
    assert.ok(pool[tile] > 0, `牌号 ${tile} 超出四张上限`);
    pool[tile]--;
    return tile;
  };

  const ordered = Array(136).fill(null);
  const seatCopies = hands.map(hand => [...hand]);
  let cursor = 0;
  for (let round = 0; round < 3; round++) {
    for (let offset = 0; offset < 4; offset++) {
      const seat = (dealer + offset) % 4;
      for (let i = 0; i < 4; i++) {
        ordered[cursor++] = take(seatCopies[seat].shift());
      }
    }
  }
  for (let offset = 0; offset < 4; offset++) {
    const seat = (dealer + offset) % 4;
    ordered[cursor++] = take(seatCopies[seat].shift());
  }
  ordered[cursor++] = take(seatCopies[dealer].shift());
  assert.equal(cursor, 53);

  const upperIndex = 136 - flipSum * 2;
  const lowerIndex = upperIndex + 1;
  ordered[upperIndex] = take(upperFlip);
  ordered[lowerIndex] = take(lowerFlip);

  liveFront.forEach((tile, idx) => {
    ordered[53 + idx] = take(tile);
  });
  liveBack.forEach((tile, idx) => {
    ordered[102 - liveBack.length + idx] = take(tile);
  });

  const remaining = [];
  for (let tile = 0; tile < 34; tile++) {
    while (pool[tile] > 0) {
      remaining.push(tile);
      pool[tile]--;
    }
  }
  let remIdx = 0;
  for (let index = 0; index < 136; index++) {
    if (ordered[index] === null) ordered[index] = remaining[remIdx++];
  }
  assert.equal(remIdx, remaining.length);

  const secondRoller = (dealer + (firstSum - 1)) % 4;
  const startStack = (secondRoller * 17 + firstSum + secondSum) % 68;
  const startIndex = startStack * 2;
  const unrotated = Array(136);
  for (let i = 0; i < 136; i++) {
    unrotated[(startIndex + i) % 136] = ordered[i];
  }
  return unrotated;
}

module.exports={DEFAULT_DICE,buildWall};
