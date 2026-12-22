const DecisionGrade = (() => {
  function grade({actual, best, highScore, loss, retreat, risks, left}) {
    const option = t => risks.find(o=>o.tile===t);
    const chosen = option(actual);
    const ref = best.map(option).filter(Boolean).sort((a,b)=>a.rate-b.rate)[0];
    const result = (priority,label,reason) => ({priority,label,reason,reference:ref?.tile});
    if (!chosen || !ref || !left || (!retreat && !Number.isFinite(loss))) {
      return result(0,"暂不评分","缺少可比较的余张、风险或后续摸牌机会。");
    }
    if (best.includes(actual)) return result(1,"合理取舍",best.length>1?"并列最优，保留相同余张。":"保留最多有效余张。");
    if (highScore) return result(1,"合理取舍","保留了更高的可胡分上限，实际收益仍取决于摸牌。");
    if (ref.rate-chosen.rate>=0.02-1e-10) return result(1,"合理取舍","有防守依据，牌型放炮风险估计至少低 2 个百分点。");
    if (retreat || loss>=8) return result(3,"严重失误",retreat?"退向且没有明显的降险依据。":"同向损失至少 8 张有效牌。");
    if (loss>=4) return result(2,"一般失误","同向少了 4 至 7 张有效牌。");
    return result(1,"合理取舍","同向余张差在 3 张以内。");
  }
  function evaluate(row,model,scoringTable,table=Diagnosis.replay(row,scoringTable).table) {
    const best = table?.bestDiscards.map(o=>o.discard) ?? [];
    const choice = table?.discards.find(o=>o.discard===row.actual);
    const distance = t => MatchReview.computeShanten(SplitCoach.after(row.hand,t),row.melds[0],row.jing);
    const retreat = best.length>0 && distance(row.actual)>distance(best[0]);
    const risks = Defense.assess(row,model).options;
    const loss = choice ? table.bestTotal-choice.total : null;
    const highScore = choice?.total>0 && choice.maxScore>Math.max(...table.bestDiscards.map(o=>o.maxScore??Infinity));
    const g = grade({actual:row.actual,best,highScore,loss,retreat,risks,left:row.left});
    const describe = t => Mahjong.labels[t]+"（风险约 "+(100*risks.find(o=>o.tile===t).rate).toFixed(1)+"%）";
    const detail = g.priority ? "原打"+describe(row.actual)+"，参考打"+describe(g.reference)+"。"+
      (retreat?"向听数增加 "+(distance(row.actual)-distance(g.reference))+"。":"余张上限少 "+loss+" 张。") : "";
    return {...g,detail:detail+g.reason};
  }
  return {grade,evaluate};
})();
