function createTrainingTools() {
  const pack=parseLocalRecord($("#training-pack")?.textContent);
  const prefix=pack?"ncmj_private_":"ncmj_";
  const B=TrainingBackup;
  const note=$("#backup-status");
  const confirm=$("#backup-confirm");
  const cancel=$("#backup-cancel");
  const file=$("#backup-file");
  const day=MatchTraining.today;
  const read=()=>B.validate(JSON.parse(JSON.stringify({
    format:B.format,cards:trainingUI.current(),counts:trainingUI.counts(),...defenseUI.current(),days:progressUI.current(),
  })),day());
  function reset(msg) {
    note.textContent=msg;
    confirm.hidden=cancel.hidden=true;
    confirm.onclick=null;
  }
  cancel.onclick=()=>reset("已取消，没有更改。");
  const summary=data=>data.cards.length+" 道错题、"+data.defense.length+" 道放炮题、"+Object.keys(data.days).length+" 天记录";
  $("#backup-download").onclick=()=>{
    try {
      const data=read();
      const link=element("a");
      link.href=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:"application/json"}));
      link.download="南昌麻将训练备份-"+new Date().toISOString().replace(/[:.]/g,"-")+".json";
      link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),30000);
      reset("已生成备份，包含 "+summary(data)+"。请保管好私人文件。");
    } catch (e) { reset(e.message); }
  };
  $("#backup-import").onclick=()=>file.click();
  file.onchange=async()=>{
    const chosen=file.files[0];
    file.value="";
    if (!chosen) return;
    reset("正在读取…");
    try {
      if (chosen.size>8*1024*1024) throw Error("备份文件不能超过 8 MB。");
      const doc=B.validate(parseLocalRecord(await chosen.text()),day());
      const preview=B.combine(read(),doc);
      note.textContent="合并后共有 "+summary(preview)+"。同题保留作答次数多的一份，次数相同保留本机。"+
        (preview.conflicts?"有 "+preview.conflicts+" 天记录冲突，将保留本机当日数据。":"重复日期不累加。");
      confirm.hidden=cancel.hidden=false;
      confirm.onclick=()=>{
        try {
          const data=B.combine(read(),B.validate(doc,day()));
          B.write(window.localStorage,[
            [prefix+"training_v1",{cards:data.cards,counts:data.counts}],
            [prefix+"defense_v1",data.defense],[prefix+"progress_v1",data.days],
            ["ncmj_defense_drills_v1",data.drills],
          ]);
          progressUI.reload();
          defenseUI.refresh(data);
          trainingUI.refresh();
          reset("合并完成，当前有 "+summary(data)+"。");
        } catch (e) { reset("没有完成合并。"+e.message); }
      };
    } catch (e) { reset(e.message); }
  };

  const dialog=$("#replay-dialog");
  const content=$("#replay-body");
  const showImported=$("#replay-imported");
  const list=a=>Array.isArray(a)?a:[];
  const tile=t=>labels.indexOf(t);
  const tiles=a=>list(a).slice(0,14).map(tile).filter(t=>t>=0);
  const button=(label,fn)=>{
    const b=element("button","quiet-button",label);
    b.type="button";
    b.onclick=fn;
    return b;
  };
  $("#close-replay").onclick=()=>dialog.close();
  function play(hands,initial=0) {
    let index=initial;
    let pos=0;
    const select=element("select","school-search");
    select.setAttribute("aria-label","选择回放把次");
    hands.forEach((h,i)=>select.add(new Option("第 "+h.index+" 把 · "+h.moves.length+" 步",i)));
    select.selectedIndex=index;
    select.onchange=()=>{index=+select.value;pos=0;draw();};
    const range=element("input");
    range.type="range";
    range.min=0;
    range.setAttribute("aria-label","回放进度");
    range.oninput=()=>{pos=+range.value;draw();};
    const nav=element("div","school-actions");
    const prev=button("上一步",()=>{if (pos>0) {pos--;draw();}});
    const next=button("下一步",()=>{if (pos<hands[index].moves.length) {pos++;draw();}});
    const self=button("下次轮到我",()=>{pos=nextOwn()+1;draw();});
    const nextOwn=()=>hands[index].moves.findIndex((m,i)=>i>=pos && m.seat===0);
    nav.append(prev,next,self);
    const step=element("div","replay-step");
    step.setAttribute("aria-live","polite");
    content.replaceChildren(select,range,nav,step);
    function draw() {
      const h=hands[index];
      range.max=h.moves.length;
      range.value=pos;
      prev.disabled=pos===0;
      next.disabled=pos===h.moves.length;
      self.disabled=nextOwn()<0;
      const m=h.moves[pos-1];
      step.replaceChildren(element("p","small-print",(h.full?"本家选择与公开动作":"仅有部分记录，缺失步骤已跳过")+" · "+pos+" / "+h.moves.length),
        element("h3",null,m?"序号 "+m.seq+" · "+MATCH_SEAT_NAMES[m.seat]+m.text:"第 "+h.index+" 把 · 起手"),
        element("p",null,"正精 "+labels[h.jing]+" · 副精 "+labels[nextJing(h.jing)]+" · 庄家 "+MATCH_SEAT_NAMES[h.dealer]));
      const hand=m?.hand??(!pos?h.opening:null);
      if (hand?.length) {
        const board=element("div","table diagnosis-board");
        board.append(element("p","question-number",pos?"操作前手牌"+(m.drawn>=0?" · 摸入 "+labels[m.drawn]:""):"你的起手牌"));
        const line=element("div","hand");
        const jing={primary:h.jing,secondary:nextJing(h.jing)};
        for (const t of [...hand].sort((a,b)=>a-b)) line.append(tileFace(t,{jing:jingRoleOf(t,jing)}));
        board.append(line);
        step.append(board);
      } else if (!pos) step.append(element("p",null,"未保存起手牌，可从下一步开始查看。"));
      const row=m?.seat===0 && h.rows.find(r=>r.seq===m.seq);
      if (row) step.append(button("重练这手",()=>{dialog.close();diagnosisUI.challenge(row,null);}));
      if (Diagnosis.validRow(row)) {
        const branches=element("details","all-discards");
        branches.append(element("summary",null,"高手思路复盘 · 比较模拟路线"));
        branches.ontoggle=()=>{
          if(branches.open && branches.children.length===1) {
            branches.append(defenseUI.routes(row),button("回到原局这一步",()=>{
              branches.open=false;
              branches.scrollIntoView({block:"nearest"});
            }));
          }
        };
        step.append(branches);
      }
      const recent=element("div","replay-recent");
      for (const move of h.moves.slice(Math.max(0,pos-6),pos)) {
        recent.append(element("div",null,move.seq+"　"+MATCH_SEAT_NAMES[move.seat]+"　"+move.text));
      }
      step.append(recent);
      if (next.disabled) step.append(element("p","diagnosis-tip",h.outcome));
    }
    draw();
    dialog.showModal();
    dialog.scrollTop=0;
  }
  function incoming(hands,records) {
    const byIndex=new Map(records.map(h=>[h.handIndex,h.review.decisions]));
    const replay=[];
    for (const h of list(hands)) {
      const jing=tile(h?.正精);
      const dealer=MATCH_SEAT_NAMES.indexOf(h?.庄家);
      if (!Number.isSafeInteger(h?.第几把) || jing<0 || dealer<0) continue;
      const moves=[];
      for (const m of list(h.记录)) {
        const seat=MATCH_SEAT_NAMES.indexOf(m?.座位);
        if (seat<0 || !Number.isSafeInteger(m?.序号) || typeof m.动作!=="string") continue;
        moves.push({seq:m.序号,seat,text:m.动作.slice(0,30),hand:seat===0?tiles(m.手牌):null,drawn:tile(m.摸入)});
      }
      if (moves.length) replay.push({index:h.第几把,jing,dealer,opening:tiles(h.起手牌),moves,
        rows:byIndex.get(h.第几把)??[],full:h.明细范围==="本家决策及公开动作",
        outcome:"本把结束 · "+[h.胡牌方,h.结果,h.牌型].filter(s=>typeof s==="string").join(" ").slice(0,50)});
    }
    showImported.hidden=!replay.length;
    showImported.textContent="回看导入记录 · "+replay.length+" 把";
    showImported.onclick=()=>play(replay);
  }
  function local(series) {
    const btn=$("#match-replay");
    const hands=[];
    for (const h of series.history) {
      const t=h.handIndex===series.handIndex && series.currentHand.state.phase==="ended"?
        MatchExport.capture(series.currentHand.state):h.review?.trace;
      if (!t?.moves?.length) continue;
      hands.push({index:h.handIndex,jing:h.upperJing.primary,dealer:h.dealer,opening:t.opening,full:true,
        moves:t.moves.map(m=>({...m,text:MatchExport.describe(m)})),rows:list(h.review?.decisions).filter(Diagnosis.validRow),
        outcome:"本把结束 · "+(h.winSummary?MATCH_SEAT_NAMES[h.winSummary.winner]+"胡牌":"流局")+" · 你的净分 "+formatSignedPoints(h.handTotals[0])+(h.winSummary?.scorePending?"（待核）":"")});
    }
    btn.hidden=!hands.length;
    btn.onclick=()=>play(hands,hands.length-1);
  }
  if (pack?.history) incoming(pack.history,pack.records??[]);
  return {incoming,local};
}
