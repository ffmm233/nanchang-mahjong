// Convert only the viewer's settled decisions. No hidden hands or inferred wall.
const OnlineTraining = (() => {
  const tiles = list => list.map(tile => ({tile}));
  const identity = a => ["online",a.id,a.index,a.seat].join("-");
  function analyze(a,scoringTable,model) {
    const relative = i => Number.isInteger(i) ? (i+4-a.seat)%4 : null;
    const rotate = groups => groups.slice(a.seat).concat(groups.slice(0,a.seat));
    const mine = a.events.filter(e=>e.seat===a.seat);
    const manual = mine.filter(e=>e.by==="真人");
    if (!manual.length) return {reason:"本把没有本人操作，未计入个人训练。"};
    if (manual.some(e=>!e.position)) return {reason:"旧回放缺少当时的牌河和副露，仅供回看。"};
    const dealer = relative(a.dealer);
    const events = [];
    for (const [index,e] of a.events.entries()) {
      if (e.seat!==a.seat || e.by!=="真人") continue;
      const p=e.position;
      const legalActions=e.options.map(o=>o.type==="chi" ?
        {...o,sequence:[...o.useTiles,o.tile].sort((x,y)=>x-y)} : o);
      const snapshot={
        seat:0,dealer,phase:p.phase,turnSource:p.turnSource,liveWallCount:p.left,
        hand:tiles(e.hand),legalActions,upperJing:p.upper,lowerJing:p.lower,
        flips:{upper:p.upper.primary,lower:p.lower.primary},
        pending:p.pending && {tile:p.pending.tile,fromSeat:relative(p.pending.from)},
        discards:rotate(p.rivers).map(tiles),
        melds:rotate(p.melds).map(list=>list.map(m=>({kind:m.kind,tiles:tiles(m.tiles)}))),
      };
      const action={type:e.type,tile:e.tile,useTiles:e.useTiles,method:e.method};
      events.push({seq:index+1,type:"action",seat:0,snapshot,action});
    }
    const winSummary=a.win && {...a.win,source:relative(a.win.source),winner:relative(a.win.winner)};
    const grades=[];
    const review=Diagnosis.review({events,dealer,phase:"ended",endResult:{type:a.win?"hu":"draw"}},{
      scoringTable,
      onSample(row,table) {
        row.source="online";
        grades.push({seq:row.seq,...DecisionGrade.evaluate(row,model,scoringTable,table)});
      },
    });
    review.source="online";
    // Keep response comparisons, discard the large per-tile analysis tables.
    const responses=review.items.filter(item=>item.analysis.meld || item.analysis.hu).map(item=>({
      seq:item.eventSeq,actual:item.actualAction,summary:item.summary,
      reference:MatchPlay.chooseAction(item.snapshot),sim:item.analysis.meldSim,
      kong:item.analysis.meld?.options.some(o=>o.type.endsWith("_kong")),
    }));
    delete review.items;
    const record={onlineId:identity(a),handIndex:a.index,dealer,winSummary,handTotals:rotate(a.net),
      assisted:manual.length!==mine.length,review};
    // The last *actual* discard can be a proxy action. Never substitute a prior human turn.
    const last=mine.findLast(e=>e.type==="discard");
    if (winSummary?.method==="discard" && winSummary.source===0 && last?.by==="真人") {
      const e=events.findLast(x=>x.action.type==="discard");
      const row=Defense.position(e.snapshot,e.seq,e.action.tile);
      if (Diagnosis.validPosition(row) && row.actual===winSummary.winningTile)
        review.defense={...row,source:"online"};
    }
    return {record,grades,responses};
  }
  return {analyze,identity};
})();
