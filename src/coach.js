const SplitCoach = (() => {
  const examples = [
    { hand: Academy.tiles("234456万 34556667筒"), river: [10,10,10,10], jing: 33 },
    { hand: Academy.tiles("234456万 12344678筒"), river: [0,0,0,0], jing: 33 },
  ];
  const snapshot = q => q.melds ? Diagnosis.snapshotFor(q) : {
    phase:"turn", hand:q.hand.map(tile=>({tile})), flips:{upper:q.jing},
    upperJing:{primary:q.jing}, discards:[q.river.map(tile=>({tile}))],
  };
  // Illustrate natural blocks only. Wildcards and special hands are evaluated by MatchReview.
  function groups(hand, jing) {
    const wild = t => t === jing || t === Mahjong.nextJing(jing);
    const memo = new Map();
    function split(tiles) {
      if (!tiles.length) return {score:0, blocks:[]};
      const key = tiles.join(",");
      if (memo.has(key)) return memo.get(key);
      const [a,...tail] = tiles;
      const options = [[a],[a,a],[a,a,a]];
      if (a < 27) {
        if (a%9 < 8) options.push([a,a+1]);
        if (a%9 < 7) options.push([a,a+2],[a,a+1,a+2]);
      } else {
        const end = a < 31 ? 31 : 34;
        for (let b=a+1;b<end;b++) {
          options.push([a,b]);
          for (let c=b+1;c<end;c++) options.push([a,b,c]);
        }
      }
      let best;
      for (const block of options) {
        const rest = [...tail];
        if (!block.slice(1).every(t => {
          const i = rest.indexOf(t);
          if (i < 0) return false;
          rest.splice(i,1);
          return true;
        })) continue;
        const next = split(rest);
        const score = next.score + [0,0,1,10][block.length];
        if (!best || score > best.score) best = {score,blocks:[block,...next.blocks]};
      }
      memo.set(key,best);
      return best;
    }
    return [...split(hand.filter(t=>!wild(t)).sort((a,b)=>a-b)).blocks, ...hand.filter(wild).map(t=>[t])];
  }
  function after(hand, discard) {
    const rest = hand.slice();
    rest.splice(rest.indexOf(discard),1);
    return rest;
  }
  function follow(q, option, draw) {
    const hand = [...after(q.hand,option.discard),draw];
    const melds = q.melds?.[0] ?? [];
    if (Mahjong.evaluateWin(hand,melds,q.jing).canWin) {
      const wild = t => t===q.jing || t===Mahjong.nextJing(q.jing);
      const substitute = wild(draw) ? Mahjong.labels.findIndex((_,t)=>
        !wild(t) && Mahjong.evaluateWin([...hand.slice(0,-1),t],melds,q.jing).canWin) : -1;
      return {win:true,substitute};
    }
    const known = MatchReview.visibleCountsFromSnapshot(snapshot(q));
    known[draw]++;
    return MatchReview.evaluatePostMeldBest(hand,melds,q.jing,known);
  }
  function analyze(q) {
    return MatchReview.analyzeMultiShantenDual(snapshot(q));
  }
  return {examples, groups, after, follow, analyze};
})();

function splitPanel(q, initial, expanded=false) {
  const panel = element("details","all-discards");
  panel.append(element("summary",null,"拆搭教练 · 换牌看下一摸"));
  const names = ts => ts.map(t=>labels[t]).join("、") || "无";
  const wild = t => t === q.jing || t === nextJing(q.jing);
  function build() {
    const {table,theory} = SplitCoach.analyze(q);
    const best = side => names(side.bestDiscards.map(o=>o.discard));
    panel.append(element("p",null,"只看手牌、己方副露和翻牌，推荐打" + best(theory) +
      "。再扣牌河和他家副露，推荐打" + best(table) + "。同列的选择并列。"));
    const output = element("div");
    output.setAttribute("aria-live","polite");
    const picks = ["第一种舍牌","第二种舍牌"].map((label,i)=>{
      const select = element("select","school-search");
      select.setAttribute("aria-label",label);
      for (const o of table.discards) select.add(new Option("打"+labels[o.discard]+" · "+formatShantenStage(o.shanten)+" · 最多 "+o.total+" 张",o.discard));
      select.value = i ? table.discards.find(o=>o.discard!==initial).discard : initial;
      select.addEventListener("change",render);
      panel.append(select);
      return select;
    });
    panel.append(output,element("p","small-print","分组只示范一种自然拆法，精牌单列，可代缺牌。向听另计特殊牌型。余张为公开上限，假设下次摸牌前无人再出牌。"));
    function render() {
      output.replaceChildren();
      const [a,b] = picks.map(s=>table.discards.find(o=>o.discard===Number(s.value)));
      if (a===b) return output.append(element("p",null,"请选两张不同的舍牌。"));
      const same = a.shanten===b.shanten;
      output.append(element("strong",null,same ? a.total===b.total ? "两种打法同向，余张一样多。" :
        "打"+labels[a.total>b.total?a.discard:b.discard]+"，同向多留 "+Math.abs(a.total-b.total)+" 张有效牌。" :
        "打"+labels[a.shanten<b.shanten?a.discard:b.discard]+" 更接近胡牌。两边进张目标不同，先比向听。"));
      for (const [o,other] of [[a,b],[b,a]]) {
        const section = element("div","school-row");
        const blocks = element("div","school-tiles");
        for (const group of SplitCoach.groups(SplitCoach.after(q.hand,o.discard),q.jing)) {
          const part = element("span");
          part.append(...group.map(t=>tileFace(t,{size:"mini"})));
          part.append(wild(group[0])?"精":group.length===1?"单":group[0]===group[1]?group.length===2?"对":"刻":group.length===3?"顺":"搭");
          blocks.append(part);
        }
        const unique = o.advances.filter(x=>!other.advances.some(y=>y.tile===x.tile));
        const draws = [...unique,...o.advances.filter(x=>!unique.includes(x))];
        section.append(element("strong",null,"打"+labels[o.discard]+" · "+formatShantenStage(o.shanten)),blocks,
          element("p",null,(o.shanten===0?"可胡":o.shanten===1?"可入听":"能降向听")+" · "+(o.advances.map(x=>labels[x.tile]+"×"+x.copies).join("、")||"无")),
          element("p",null,"换成打"+labels[other.discard]+"，会失去的有效牌有 "+names(unique.map(x=>x.tile))));
        if (draws.length && q.left!==0) {
          const pick = element("select","school-search");
          pick.setAttribute("aria-label","打"+labels[o.discard]+"后的下一摸");
          for (const x of draws) pick.add(new Option("摸"+labels[x.tile]+(wild(x.tile)?"（精，可替代）":""),x.tile));
          const line = element("p");
          function update() {
            const next = SplitCoach.follow(q,o,Number(pick.value));
            line.textContent = next.win ? (next.substitute>=0?"这张精可当"+labels[next.substitute]+"，可以自摸。":"可以自摸。") : next.bestDiscards.length ?
              "再打 "+names(next.bestDiscards)+" → "+({tenpai:"听牌",ishanten:"一向听"}[next.stage]??formatShantenStage(next.shanten))+"，有效牌最多 "+next.total+" 张。" : "没有可见余张。";
          }
          pick.onchange=update;
          update();
          section.append(pick,line);
        }
        output.append(section);
      }
    }
    render();
  }
  panel.addEventListener("toggle",()=>{ if(panel.open && panel.childElementCount===1) build(); });
  panel.open=expanded;
  return panel;
}
