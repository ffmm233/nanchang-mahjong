const Defense = (() => {
  const tileIds = a => a.map(o => o.tile);
  const names = Mahjong.labels;
  function position(view, seq=0, actual=null) {
    const hand = tileIds(view.hand);
    return {
      seq, actual, hand, dealer:view.dealer, left:view.liveWallCount, jing:view.flips.upper, lower:view.flips.lower,
      drawn:["draw","kong_draw"].includes(view.turnSource) ? hand.at(-1) : null,
      rivers:view.discards.map(tileIds),
      melds:view.melds.map(g=>g.map(m=>({kind:m.kind,tiles:tileIds(m.tiles)}))),
      legal:[...new Set(view.legalActions.filter(a=>a.type==="discard").map(a=>a.tile))],
    };
  }
  function assess(row,model) {
    const f = DefenseFeatures.features({
      hand:row.hand, rivers:row.rivers, groups:row.melds.map(g=>g.map(m=>m.tiles)),
      left:row.left, jing:row.jing, lower:row.lower, seat:0,
    });
    const opponents = f.opponents.map((seat,i) => ({seat,...DefenseFeatures.predict(model.ready.tree,f.ready[i])}));
    const options = f.tiles.filter(o=>row.legal.includes(o.tile)).map(o=>({
      ...o, ...DefenseFeatures.predict(model.risk.tree,o.values),
    }));
    for (const o of options) o.rate=DefenseFeatures.calibrate(o.rate,row.style,row.left);
    return {opponents,options,known:f.known,discarded:f.discarded,visibleJing:f.visibleJing};
  }
  function compare(row,scan,scoringTable=null) {
    const snapshot = Diagnosis.snapshotFor(row);
    let dual = MatchReview.analyzeSnapshotDual(snapshot,{scoringTable});
    const unknown=136-scan.known.reduce((a,b)=>a+b,0);
    if (!dual.table?.bestTotal) dual = MatchReview.analyzeIshantenDual(snapshot);
    if (!dual.table?.bestTotal) dual = MatchReview.analyzeMultiShantenDual(snapshot);
    const options = scan.options.map(o=>{
      const choice = dual.table.discards.find(a=>a.discard===o.tile);
      const draw=scoringTable && row.left>0 && dual.mode==="tenpai" ? MatchOdds.nextDraw(choice.waits,unknown) : null;
      return {...o,total:choice.total,shanten:choice.shanten,draw,
        best:dual.table.bestDiscards.some(a=>a.discard===o.tile)};
    });
    const attackSort = (a,b) => (a.shanten??0)-(b.shanten??0) || b.total-a.total;
    options.sort((a,b)=>a.rate-b.rate || attackSort(a,b) || a.tile-b.tile);
    const unit = {tenpai:"可胡",ishanten:"入听",multishanten:"降向听"}[dual.mode];
    return {...scan,options,unit,attack:[...options].sort(attackSort)[0],low:options[0]};
  }

  function evidence(row,scan,option) {
    const {tile:t,paths,live,wild} = option;
    const notes=[];
    const players=["你","下家","对家","上家"];
    const name=names[t];
    notes.push(name+" 已知 "+scan.known[t]+" 张（含手牌），牌河里有 "+scan.discarded[t]+" 张。");
    if (wild) notes.push("这是精牌。别人拿到后也能用它替代缺牌，不能只看本张的搭子。");
    const blocked=paths.filter(p=>!live.includes(p));
    const show=p=>p.map(n=>names[n]).join("");
    if (blocked.length) notes.push("有相邻牌的四张本张都已定位，暗手用 "+blocked.map(show).join("、")+" 接这张成顺的本张路线被堵住。精牌仍能补位。");
    if (live.length) notes.push("仍可能用 "+live.map(show).join("、")+" 接"+name+"成顺。");
    if (t<27) {
      for (const pair of Academy.lines(t)) {
        const other=pair.outs.find(k=>k!==t);
        const seats=[1,2,3].filter(p=>row.rivers[p].includes(other));
        if (seats.length) notes.push(seats.map(p=>players[p]).join("、")+"打过同筋的"+names[other]+"。"+
          show([pair.start,pair.start+1])+"两头都能接，打过一头也可能胡另一头。");
      }
    } else notes.push(t<31 ? "风牌中任意三种可成顺，不能照搬其他玩法的字牌判断。" : "中、发、白可成顺，字牌也要看另外两种的余张。");
    if (scan.discarded[t]) notes.push("打过的牌也能再胡。同圈弃胡限制只针对实际放过的胡牌机会，胡分提高等情况还可再胡。");
    if (scan.known[t]>=3) notes.push("外面最多还剩 "+(4-scan.known[t])+" 张本张，用两张本张等碰胡的路受限。单吊、精牌或特殊牌型仍有可能。");
    return notes;
  }

  function tradeoff(base,alt,unit) {
    if (!base || !alt) return "";
    if (base.tile===alt.tile) return "这张已在估计风险最低的一档，同档优先保留牌效。仍可能放炮。";
    const delta=(alt.shanten??0)-(base.shanten??0);
    const change=alt.total-base.total;
    const speed = delta ? (delta>0?"离听牌多":"离听牌少")+Math.abs(delta)+" 步，进张数不能直接相减" :
      !change ? "有效余张上限相同" : unit+"余张上限"+(change>0?"多":"少")+Math.abs(change)+" 张";
    const diff=base.rate-alt.rate;
    const risk = Math.abs(diff)<0.001 ? "估计风险接近" :
      "估计风险"+(diff>0?"低":"高")+(Math.abs(diff)*100).toFixed(1)+" 个百分点";
    return "从"+names[base.tile]+"改打"+names[alt.tile]+"，"+risk+"，"+speed+"。";
  }

  // A later win is used only to locate the decision, never to compute its estimates.
  function verify(state,row) {
    const end=state?.endResult;
    if (state?.phase!=="ended" || end?.method!=="discard" || end.source!==0 ||
        end.winningTile?.tile!==row.actual || !end.hands || !end.melds) return null;
    const result = {};
    for (const seat of [1,2,3]) {
      const hand=tileIds(end.hands[seat]);
      if (end.winner===seat) {
        const index=hand.indexOf(row.actual);
        if (index<0) return null;
        hand.splice(index,1);
      }
      if (hand.length+end.melds[seat].length*3!==13) return null;
      result[seat]=row.legal.filter(tile=>Mahjong.evaluateWin([...hand,tile],end.melds[seat],row.jing,
        {method:"discard",winningTile:tile}).canWin);
    }
    return result;
  }

  function caseFor(record,state) {
    const w=record?.winSummary;
    if (w?.method!=="discard" || w.source!==0 || ![1,2,3].includes(w.winner)) return null;
    const review=record.review;
    let r=review?.defense;
    if (record.onlineId && !r) return null;
    if (!r && state?.phase==="ended" && Array.isArray(state.events)) {
      const e=state.events.findLast(e=>e.type==="action" && e.seat===0 && e.action?.type==="discard");
      if (e?.snapshot?.seat===0 && e.action.tile?.tile===w.winningTile) r=position(e.snapshot,e.seq,w.winningTile);
    }
    if (!r) {
      const last=review?.decisions?.at(-1);
      const final=review?.trace?.moves?.findLast(m=>m.seat===0 && m.type==="discard");
      if (last && (!final || last.seq===final.seq)) r=last;
    }
    if (!Diagnosis.validPosition(r) || r.actual!==w.winningTile) return null;
    return {index:record.handIndex,winner:w.winner,row:r,verified:review?.defenseChecks ?? verify(state,r)};
  }
  function merge(old,cases) {
    const map=new Map();
    for (const item of [...(Array.isArray(old)?old:[]),...cases]) {
      if (!Number.isSafeInteger(item?.index) || item.index<1 || ![1,2,3].includes(item.winner) ||
          !Diagnosis.validPosition(item.row)) continue;
      const id=MatchTraining.identity(item);
      if (!map.get(id)?.verified || item.verified) map.set(id,item);
    }
    return [...map.values()].slice(-60);
  }
  return {position,assess,compare,evidence,tradeoff,caseFor,merge};
})();
