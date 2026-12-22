function simulationPanel(view,preferred,other) {
  const actions=MatchOdds.actions(view);
  const label=a=>a.type==="pass"?"过":a.type==="chi"?"吃 "+a.sequence.map(t=>labels[t]).join("·"):
    ({discard:"打",an_kong:"暗杠",bu_kong:"补杠",pong:"碰",ming_kong:"明杠"}[a.type])+labels[a.tile];
  const panel=element("details","simulation");
  panel.open=view.phase!=="turn";
  panel.append(element("summary",null,"推演到终局 · 比较两种打法"));
  const controls=element("div","sim-controls");
  function picker(title,options) {
    const field=element("label",null,title);
    const select=element("select");
    select.setAttribute("aria-label",title);
    for (const [name,id] of options) select.add(new Option(name,id));
    field.append(select);
    controls.append(field);
    return select;
  }
  const opts=actions.map((a,i)=>[label(a),i]);
  const left=picker("甲",opts);
  const right=picker("乙",opts);
  const index=t=>actions.findIndex(a=>a.type==="discard" && a.tile===t);
  left.selectedIndex=Math.max(0,index(preferred));
  const alt=index(other);
  right.selectedIndex=alt>=0 && alt!==left.selectedIndex ? alt :
    actions.findIndex((a,i)=>i!==left.selectedIndex && a.type==="pass");
  if (right.selectedIndex<0) right.selectedIndex=left.selectedIndex===0?1:0;
  const count=picker("组数",[["16 组",16],["64 组",64],["256 组",256]]);
  count.value="64";
  const style=picker("续打风格",Object.entries(MatchPlay.styles).map(([id,name])=>[name,id]));
  style.value=matchSession.series?.opponents??"balanced";
  const run=element("button","primary green","开始推演");
  run.type="button";
  const status=element("p","small-print");
  status.setAttribute("role","status");
  const result=element("div","sim-results");
  controls.append(run);
  panel.append(controls,status,result,
    element("p","small-print","每组用相同的未知牌各打一次，行动后四家由所选风格电脑打到本把结束。均匀分配未知牌，只保留符合本次响应的样本。未根据对手先前的选择推断暗手或过胡限制。"),
    element("p","small-print","净分含收尾精分及新发生的抄庄，已结算项不再计入。放炮不含被抢杠。16 组适合快速试算。64 组以上通常更稳定，手机可能需要几十秒或更久，可随时停止。"));
  let worker=null;
  const finish=msg=>{
    worker?.terminate();
    worker=null;
    for (const s of [left,right,count,style]) s.disabled=false;
    status.textContent=msg;
    run.textContent="开始推演";
  };
  const reset=()=>{
    result.replaceChildren();
    run.disabled=left.value===right.value;
    status.textContent=run.disabled?"请选两种不同的打法。":"后台推演可随时停止，不影响当前牌局。";
  };
  left.onchange=right.onchange=count.onchange=style.onchange=reset;
  reset();
  const dialog=$("#defense-dialog");
  dialog.addEventListener("close",()=>finish("已关闭"),{once:true});
  panel.ontoggle=()=>{if (!panel.open && worker) finish("已停止，保留已完成的结果。");};
  const percent=(x,n)=>(100*x/n).toFixed(1)+"%";
  function render({n,m,sides,diff,se}) {
    result.replaceChildren();
    if (!n) return;
    const grid=element("div","sim-cards");
    sides.forEach((side,i)=>{
      const card=element("div");
      card.append(element("strong",null,(i?"乙 · ":"甲 · ")+label(actions[+(i?right:left).value])),
        element("p",null,"均分 "+(side.avg==null?"待核":side.avg.toFixed(2))),
        element("div",null,"胡牌 "+percent(side.wins,n)),
        element("div",null,"放炮 "+percent(side.deals,n)),
        element("div",null,"被抢杠 "+side.robbed+" 次"));
      grid.append(card);
    });
    result.append(grid);
    const hint=element("p",null,"计分完整 "+m+" / "+n+" 组"+(n>m?"，待核组仅计胜负。":"。"));
    if (m) hint.append("甲比乙平均"+(diff<0?"少":"多")+Math.abs(diff).toFixed(2)+" 分。");
    if (m>=30 && se>0) {
      const span=1.96*se;
      hint.append("配对分差的近似 95% 区间为 "+(diff-span).toFixed(2)+" 至 "+(diff+span).toFixed(2)+" 分。"+
        (Math.abs(diff)<=span?"区间包含 0，暂时分不出高低。":"区间仅反映抽样波动。"));
    } else hint.append("有效组数或差异不足，暂不判断优劣。");
    result.append(hint);
  }
  run.onclick=()=>{
    if (worker) return finish("已停止，保留已完成的结果。");
    const target=+count.value;
    const choices=[actions[+left.value],actions[+right.value]];
    reset();
    let url;
    const failure=()=>finish("当前无法完成后台推演。可继续使用实战和牌效分析。");
    try {
      url=URL.createObjectURL(new Blob([$("#simulation-source").textContent],{type:"text/javascript"}));
      const current=worker=new Worker(url);
      for (const s of [left,right,count,style]) s.disabled=true;
      run.textContent="停止推演";
      status.textContent="正在配对抽样…";
      current.onerror=e=>{ e.preventDefault(); if (worker===current) failure(); };
      current.onmessage=({data})=>{
        if (worker!==current) return;
        if (data.error) return failure();
        render(data.stats);
        const n=data.stats.n;
        if (data.done) finish(n===target?"推演完成 · "+n+" 组":"符合响应的样本不足，仅完成 "+n+" 组。");
        else status.textContent="正在推演 "+n+" / "+target+" 组";
      };
      current.postMessage({view,choices,scoringTable:scoringData,profile:style.value,count:target,seed:58103});
    } catch { failure(); }
    finally { if (url) URL.revokeObjectURL(url); }
  };
  return panel;
}
