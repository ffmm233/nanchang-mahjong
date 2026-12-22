function createProgressUI() {
  const key=$("#training-pack")?"ncmj_private_progress_v1":"ncmj_progress_v1";
  const host=$("#daily-training");
  const stats=$("#growth-dialog");
  const content=$("#growth-content");
  const day=MatchTraining.today;
  let failed=false;
  let log={};
  const rate=(x,n)=>n?Math.round(x*100/n)+"%":"—";
  const btn=(name,fn,style="quiet-button")=>{
    const b=element("button",style,name);
    b.type="button";
    b.onclick=fn;
    return b;
  };
  function read() {
    log=Progress.restore(failed?log:parseLocalRecord(storageGet(key)),day());
  }
  function write(changed) {
    if (changed) failed=!storageSet(key,JSON.stringify(log));
  }
  function record(record) {
    read();
    write(Progress.match(log,day(),record));
  }
  function attempt(type,id,hit) {
    read();
    write(Progress.attempt(log,day(),type,id,hit));
    if (type==="defense" && !$("#mistakes-view").hidden) trainingUI.render();
  }
  function show(range=7) {
    read();
    content.replaceChildren();
    const tools=element("div","school-actions");
    for (const n of [7,30]) {
      const b=btn("近 "+n+" 天",()=>show(n));
      b.setAttribute("aria-pressed",String(range===n));
      tools.append(b);
    }
    const total=Progress.totals(log,day(),range);
    const grid=element("div","growth-grid");
    const stat=(label,value,caption)=>{
      const div=element("div");
      div.append(element("span",null,label),element("strong",null,value),element("small",null,caption));
      grid.append(div);
    };
    stat("实战牌效命中",rate(total.hits,total.rated),total.hits+" / "+total.rated+" 次");
    stat("拆搭命中",rate(total.splitHits,total.split),total.splitHits+" / "+total.split+" 次");
    stat("每把净分",total.games?(total.net/total.games).toFixed(1):"—",total.games+" 把 · "+total.net+" 分"+(total.pending?"（含待核）":""));
    stat("平均进张损失",total.comparable?(total.loss/total.comparable).toFixed(1)+" 张":"—","可比 "+total.comparable+" 次 · 退向 "+total.back+" 次");
    stat("胡牌率",rate(total.wins,total.games),"胡 "+total.wins+" 把 · 自摸 "+total.draws+" 把");
    stat("放炮率",rate(total.deals,total.games),"放炮 "+total.deals+" 把 · 不含抢杠");
    content.append(tools,grid,element("p","small-print","含人机陪练和好友实战。含托管的对局只计本人出牌，不计整把胜负和净分。"),element("h3",null,"每日实战表现"));
    const days=element("div","growth-days");
    const display=d=>{const t=new Date(d*86400000);return (t.getUTCMonth()+1)+"/"+t.getUTCDate();};
    function plot(metric) {
      days.replaceChildren();
      let available=0;
      for (let d=day();d>day()-range;d--) {
        const r=log[d];
        if (!r?.games) continue;
        const [a,b]=({all:[r.hits,r.rated],split:[r.splitHits,r.split],wins:[r.wins,r.games],deals:[r.deals,r.games]})[metric];
        const row=element("div","growth-row");
        const bar=element("progress");
        bar.max=b||1; bar.value=a;
        bar.setAttribute("aria-label",display(d)+" · "+rate(a,b));
        row.append(element("span",null,display(d)),bar,element("span",null,a+" / "+b+" · "+rate(a,b)));
        days.append(row);
        available++;
      }
      if (!available) days.append(element("p",null,"还没有带日期的战绩。打完下一把后开始记录。"));
    }
    const select=element("select","school-search");
    select.setAttribute("aria-label","选择每日表现指标");
    for (const [id,title] of [["all","牌效命中"],["split","拆搭命中"],["wins","胡牌率"],["deals","放炮率"]]) select.add(new Option(title,id));
    select.onchange=()=>plot(select.value);
    plot("all");
    content.append(select,days,element("h3",null,"训练命中 · 按每日首次作答"),
      element("p","growth-train","错题 "+total.retryHits+"/"+total.retries+"　变式 "+total.variantHits+"/"+total.variants+"　防守 "+total.defenseHits+"/"+total.defense),
      element("p","small-print","仅统计新版在本浏览器完成的对局。缺少实际日期的存档和导入题不补记战绩。无对局的日期不显示，缺少可评分出牌的项目显示为 —。"));
    if (failed) content.append(element("p","storage-notice","存储受限，新增记录仅本次可用。"));
    if (!stats.open) stats.showModal();
    stats.scrollTop=0;
  }
  $("#close-growth").onclick=()=>stats.close();
  const study=createStudyPlan();
  function plan(cards,run,diagnosis) {
    read();
    const today=day();
    const totals=Progress.totals(log,today,1);
    const seen=(type,c)=>log[today]?.ids.includes(type+"-"+Progress.ref(c));
    const section=element("div");
    const focus=study.plan(section,diagnosis,cards,today,log);
    const queue=MatchTraining.schedule(cards,today,"",focus);
    const retries=queue.filter(c=>!seen("retry",c)).slice(0,Math.max(0,5-totals.retries));
    const sources=[...new Set([...queue,...cards])].filter(c=>!seen("variant",c) && Progress.changes(c.row).length);
    host.replaceChildren();
    const heading=element("div","training-head");
    heading.append(element("h2",null,"今日训练"),btn("成长档案",()=>show()));
    const actions=element("div","daily-actions");
    const task=(label,n,goal,fn)=>{
      const b=btn("",fn,"quiet-button");
      b.append(element("strong",null,label),element("span",null,Math.min(n,goal)+" / "+goal+(n>=goal?" ✓":" ›")));
      b.disabled=n>=goal;
      actions.append(b);
      return b;
    };
    if (retries.length || totals.retries) task("原题重练",totals.retries,Math.min(5,retries.length+totals.retries),()=>run(retries));
    if (sources.length || totals.variants) {
      const b=task("换一张练",totals.variants,Math.min(2,sources.length+totals.variants),async()=>{
        const caption=[...b.childNodes];
        b.disabled=true;
        b.textContent="正在复算盘面…";
        try {
          for (const c of sources.slice(0,4)) {
            const active=()=>b.isConnected && !$("#mistakes-view").hidden && !document.querySelector("dialog[open]");
            const v=await Progress.generate(c,today,scoringData,active);
            if (!active()) return;
            if (v) {
              let first=true;
              diagnosisUI.challenge(v.row,null,undefined,{
                title:"换一张练 · 第 "+c.index+" 把",
                source:"变式 · "+labels[v.from]+" 换成 "+labels[v.to]+" · 牌河与副露不变",
                answer(hit) {
                  if (first) {
                    attempt("variant",Progress.ref(c),hit);
                    first=false;
                    trainingUI.render();
                  }
                  return {note:"变式单独记分，不改变原题掌握度。",label:"返回今日训练",go:()=>$("#diagnosis-dialog").close()};
                }
              });
              return;
            }
          }
          $("#daily-notice").textContent="这组暂时没有可比较的变式，请先练原题。";
        } finally {
          b.disabled=false;
          b.replaceChildren(...caption);
        }
      });
    }
    task("防守判断",totals.defense,2,()=>defenseUI.daily(log[today]?.ids??[]));
    const note=element("p","small-print",failed?"进度仅保存在本页。":!cards.length ?
      "先练防守。实战错题收录后加入原题和单张变式。" : "每日最多安排 5 道原题、2 道变式和 2 道防守。到期题优先，同题每天只记首次作答。");
    note.id="daily-notice";
    host.append(heading,section,actions,note);
  }
  return {storageFailed:()=>failed,record,attempt,show,plan,current(){read();return log;},reload(){failed=false;read();}};
}
