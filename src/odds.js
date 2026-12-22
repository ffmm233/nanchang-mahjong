// For next-draw odds every unseen position, including the dead wall, is exchangeable.
// Simulation uses a fresh RNG and synthetic tile IDs. It never receives a match state.
const MatchOdds = (() => {
  function nextDraw(waits, unknown) {
    if (unknown<=0 || !waits?.length) return null;
    const copies=waits.reduce((n,w)=>n+w.copies,0);
    if (!copies || copies>unknown) return null;
    const pending=waits.some(w=>w.copies>0 && (w.scorePending || !Number.isFinite(w.score)));
    return {unknown,copies,chance:copies/unknown,
      points:pending?null:waits.reduce((n,w)=>n+w.copies*w.score,0)/unknown};
  }
  function actions(view) {
    return view.legalActions.filter(a=>["chi","pong","ming_kong","an_kong","bu_kong","discard","pass"].includes(a.type));
  }
  const key=a=>[a.type,a.tile,...(a.sequence||[])].join("/");
  function sample(view,scoringTable,rng) {
    if (view.seat!==0 || !["turn","discard_response"].includes(view.phase)) return null;
    const pending=view.pending;
    const from=pending?.fromSeat??0;
    let id=0;
    const pool=Array(34).fill(4);
    function take({tile}) {
      if (!pool[tile]) throw Error("已知牌超出余张");
      pool[tile]--;
      return {id:id++,tile};
    }
    const flips={upper:take({tile:view.flips.upper}),lower:take({tile:view.flips.lower})};
    const discards=view.discards.map(r=>r.map(take));
    const melds=view.melds.map(ms=>ms.map(m=>{
      const tiles=m.tiles.map(take);
      return {kind:m.kind,from:m.from,tiles,claimedTile:tiles.find(t=>t.tile===m.claimedTile?.tile)||null};
    }));
    const hand=view.hand.map(take);
    const latest=pending?take(pending):null;
    const unseen=pool.flatMap((copies,tile)=>Array.from({length:copies},()=>({id:id++,tile})));
    for (let i=unseen.length-1;i>0;i--) {
      const j=Math.floor(rng()*(i+1));
      [unseen[i],unseen[j]]=[unseen[j],unseen[i]];
    }
    const hands=view.handCounts.map((count,i)=>i?unseen.splice(0,count):hand);
    if (pending) hands[from].push(latest);
    const liveWall=unseen.splice(0,view.liveWallCount);
    if (unseen.length!==view.deadWallCount || liveWall.length!==view.liveWallCount) throw Error("牌墙张数不符");
    const claimed=melds.some(g=>g.length);
    const state={
      dealer:view.dealer,scoringTable,opening:{upperJing:view.upperJing,lowerJing:view.lowerJing},
      liveWall,deadWall:unseen,flips,hands,melds,discards,phase:"turn",windowId:view.windowId,
      activeSeat:from,turnSource:pending?"draw":view.turnSource,
      lastDrawnTile:latest??(view.turnSource==="claim"?null:hand.at(-1)),
      pending:null,missedWin:[view.missedWin?{...view.missedWin}:null,null,null,null],
      drawCounts:discards.map((r,i)=>r.length+Number(i===from && i!==view.dealer)),
      firstDiscards:discards.map(r=>r[0]?.tile??null),
      copyDealerEligible:!claimed,copyDealer:view.copyDealer,anyClaimOrKongOccurred:claimed,events:[],endResult:null,
    };
    if (pending) {
      const played=Match.applyAction(state,{type:"discard",windowId:state.windowId,seat:from,tile:latest.tile,tileId:latest.id});
      if (!played.ok || state.phase!=="discard_response" || state.pending.priorityTier!==pending.priorityTier ||
          MatchPlay.nextResponderSeat(state)!==0) return null;
    }
    const legal=Match.legalActions(state,0).map(key);
    if (!actions(view).every(a=>legal.includes(key(a)))) return null;
    return state;
  }
  function finish(position,choice,profile) {
    const state=structuredClone(position);
    const a=Match.legalActions(state,0).find(o=>key(o)===key(choice));
    if (!a || !Match.applyAction(state,a).ok || !MatchPlay.runAutoMatch(state,{profile}).ok) throw Error("推演动作无法执行");
    const score=MatchPlay.settleClosing(state,state.scoringTable);
    if (!score.ok) throw Error("无法结算");
    let net=score.totals[0];
    if (!position.copyDealer && state.copyDealer) {
      const extra=RoundScoring.settle({dealer:state.dealer,copyDealer:true},state.scoringTable);
      if (!extra.ok) throw Error("无法结算抄庄");
      net+=extra.totals[0];
    }
    return {win:score.win?.winner===0,deal:score.win?.method==="discard" && score.win.source===0,
      robbed:score.win?.method==="rob_kong" && score.win.source===0,net:score.win?.scorePending?null:net};
  }
  function summarize(pairs) {
    const n=pairs.length;
    const full=pairs.filter(pair=>pair.every(r=>Number.isFinite(r.net)));
    const m=full.length;
    const sides=[0,1].map(i=>{
      const count=field=>pairs.filter(pair=>pair[i][field]).length;
      return {wins:count("win"),deals:count("deal"),robbed:count("robbed"),
        avg:m?full.reduce((s,p)=>s+p[i].net,0)/m:null};
    });
    const diff=m?sides[0].avg-sides[1].avg:null;
    const se=m>1?Math.sqrt(full.reduce((s,p)=>s+(p[0].net-p[1].net-diff)**2,0)/(m*(m-1))):null;
    return {n,m,sides,diff,se};
  }
  function run({view,scoringTable,choices,count,seed,profile},update) {
    const rng=MatchPlay.createRng(seed);
    const pairs=[];
    for (let i=0;i<count*12 && pairs.length<count;i++) {
      const position=sample(view,scoringTable,rng);
      if (!position) continue;
      pairs.push(choices.map(c=>finish(position,c,profile)));
      update(summarize(pairs));
    }
    return summarize(pairs);
  }
  return {nextDraw,actions,key,sample,finish,summarize,run};
})();

if (typeof WorkerGlobalScope!=="undefined" && self instanceof WorkerGlobalScope) {
  self.onmessage=e=>{
    try {
      const result=MatchOdds.run(e.data,stats=>self.postMessage({stats}));
      self.postMessage({stats:result,done:true});
    } catch {
      self.postMessage({error:true});
    }
  };
}
