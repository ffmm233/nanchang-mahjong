// Shared by the offline simulator and the live table. Inputs are visible tile kinds only.
const DefenseFeatures = (() => {
  function features({hand, rivers, groups, left, jing, lower, seat}) {
    const opponents = [1,2,3].map(d => (seat+d)%4);
    const discarded = Mahjong.countTiles(rivers.flat());
    const known = Mahjong.countTiles([jing,lower,...hand,...rivers.flat(),...groups.flat(2)]);
    const pair = [jing,Mahjong.nextJing(jing)];
    const visibleJing = known[pair[0]] + known[pair[1]];
    const open = opponents.map(p => groups[p].length);
    const ready = opponents.map(p => [left, groups[p].length, rivers[p].length, visibleJing,
      groups[p].filter(g=>g.length===4).length, groups[p].filter(g=>new Set(g).size===3).length]);
    const table = [left,visibleJing,Math.max(...open),open.reduce((a,b)=>a+b,0)];
    const tiles = [...new Set(hand)].sort((a,b)=>a-b).map(tile => {
      const paths = Mahjong.sequences.filter(seq=>seq.includes(tile)).map(seq=>seq.filter(t=>t!==tile));
      const live = paths.filter(path=>path.every(t=>known[t]<4));
      const strength = live.reduce((s,[a,b])=>s+(4-known[a])*(4-known[b]),0);
      const wild = pair.includes(tile);
      const edge = tile<27 ? Math.min(tile%9,8-tile%9) : -1;
      const values = [...table,Number(wild),edge,known[tile],discarded[tile],live.length,strength,
        opponents.filter(p=>rivers[p].includes(tile)).length];
      return {tile,wild,paths,live,values};
    });
    return {opponents,known,discarded,tiles,ready,visibleJing};
  }

  function predict(tree,values) {
    let node = tree;
    while (node.length===4) node = node[values[node[0]]<=node[1] ? 2 : 3];
    return {rate:node[0]/node[1], n:node[1]};
  }
  // scripts/check-calibration.cjs, basic seats only. Late hands remain on the base tree.
  function calibrate(rate,style,left) {
    return style==="basic" && left>24 ? rate*0.779 : rate;
  }
  return {features,predict,calibrate};
})();
