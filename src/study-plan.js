const StudyPlan=(()=>{
  const focusKey="ncmj_focus_v1";
  const examKey="ncmj_exam_v1";
  const question=(i,j)=>{
    const [hand,river]=ExamBank[i][j];
    return {hand,river,jing:33,id:"blind-"+i+"-"+j};
  };
  function restore(data){
    const completed=[];
    if(Array.isArray(data?.completed)) {
      for(const item of data.completed.slice(0,ExamBank.length)){
        if(!Number.isSafeInteger(item?.day)||!valid(completed.length,item.answers)||item.answers.length!==6) break;
        completed.push(item);
      }
    }
    const answers=valid(completed.length,data?.answers)?data.answers:[];
    return {completed,answers};
  }
  function valid(i,answers){
    return i<ExamBank.length && Array.isArray(answers) && answers.length<=6 &&
      answers.every((t,j)=>question(i,j).hand.includes(t));
  }
  function score(i,answers){
    const sections=[[0,0],[0,0],[0,0]];
    const wrong=[];
    answers.forEach((t,j)=>{
      const q=question(i,j);
      const {table}=Academy.analyze(q);
      const section=sections[table.minShanten];
      section[1]++;
      if(Academy.correct(q,t)) section[0]++;
      else wrong.push({q,t,j,best:table.bestDiscards.map(o=>o.discard)});
    });
    return {hits:answers.length-wrong.length,sections,wrong};
  }
  function recommend(diagnosis,cards,today,manual,lastExam){
    const selected=Diagnosis.skills.find(s=>s.id===manual);
    const overdue=cards.filter(c=>MatchTraining.ready(c,today)&&c.level>0).sort((a,b)=>a.due-b.due);
    const priority=diagnosis.priority.slice().sort((a,b)=>{
      const weight=s=>Number(["split","compound"].includes(s.id));
      return weight(b)-weight(a);
    });
    const stage=lastExam?.sections.findIndex(([h,n])=>n>0 && h===0);
    const suggested=Diagnosis.skills.find(s=>s.id===["tenpai","split","compound"][stage]);
    const skill=selected??priority[0]??suggested??Diagnosis.skills.find(s=>s.id==="split");
    const [hits,n]=diagnosis.total[skill.id];
    const reason=selected?"手动选择":priority.length?"近百把可比出牌命中 "+hits+" / "+n+"，优先复习拆搭和复合牌形":
      suggested?"上次测验这一阶段两题都未命中，先做短期巩固":
      "样本不足或暂无明显弱项，先从拆搭入门";
    return {skill,reason,overdue};
  }
  return {recommend,question,restore,score,focusKey,examKey};
})();

function createStudyPlan(){
  const S=StudyPlan;
  const modal=$("#exam-dialog"),body=$("#exam-body");
  let state=S.restore(parseLocalRecord(storageGet(S.examKey)));
  let manual=storageGet(S.focusKey),failed=false;
  const button=(label,fn)=>{
    const b=element("button","quiet-button",label);
    b.type="button";
    b.onclick=fn;
    return b;
  };
  let stale=false;
  window.addEventListener("storage",event=>{
    if(event.key!==S.examKey || failed) return;
    state=S.restore(parseLocalRecord(event.newValue));
    stale=true;
    if(modal.open) modal.close();
    else if(!$("#mistakes-view").hidden) trainingUI.render();
  });
  const save=()=>{failed=!storageSet(S.examKey,JSON.stringify(state));};
  function frame(){
    body.replaceChildren();
    if(failed)body.append(element("p","storage-notice","存储不可用，测试进度只保留到页面关闭。"));
    if(!modal.open)modal.showModal();
    modal.scrollTop=0;
  }
  function paper(){
    frame();
    const i=state.completed.length,j=state.answers.length;
    body.append(element("h3",null,"第 "+(i+1)+" 卷 · "+j+" / 6 已作答"),
      element("p",null,"按最低向听、最多有效余张选牌。正精白，副精中。确认后不能改答，交卷后统一解析。"));
    if(j===6){
      body.append(button("交卷并查看成绩",()=>{
        if(state.completed.length!==i||state.answers.length!==6)return;
        state.completed.push({day:MatchTraining.today(),answers:state.answers});
        state.answers=[];
        save();
        results(i);
      }));
      return;
    }
    const q=S.question(i,j);
    const hand=element("div","school-tiles");
    let selected;
    const next=button("确认答案",()=>{
      if(selected==null||state.answers.length!==j||state.completed.length!==i)return;
      state.answers.push(selected);
      save();
      paper();
    });
    next.disabled=true;
    for(const t of q.hand){
      const b=tileFace(t,{button:true});
      b.onclick=()=>{
        selected=t;
        for(const tile of hand.children)tile.setAttribute("aria-pressed",String(tile===b));
        next.textContent="确认打"+labels[t];
        next.disabled=false;
      };
      hand.append(b);
    }
    body.append(element("p",null,"题示牌河 · "+q.river.map(t=>labels[t]).join("、")),hand,next);
  }
  function results(i){
    frame();
    const report=S.score(i,state.completed[i].answers);
    const names=["听牌","一向听","两向听"];
    body.append(element("h3",null,"第 "+(i+1)+" 卷 · "+report.hits+" / 6"),
      element("p",null,report.sections.map(([h,n],j)=>names[j]+" "+h+"/"+n).join("　")),
      element("p",null,"同版各卷题型配额一致，每类仅两题，难度可能不同，单次变化不能证明水平升降。"));
    const weak=report.sections.flatMap(([h,n],j)=>h<n?[names[j]]:[]);
    body.append(element("p",null,weak.length?"建议复习 "+weak.join("、")+" 的进张比较。":"本卷全对，可在实战中练习攻守取舍。"));
    for(const {q,j,t,best} of report.wrong){
      body.append(element("h4",null,"第 "+(j+1)+" 题 · 你打"+labels[t]+"，参考打"+best.map(x=>labels[x]).join("、")),
        element("p",null,"手牌 "+q.hand.map(x=>labels[x]).join(" ")+" · 河 "+q.river.map(x=>labels[x]).join(" ")),splitPanel(q,t));
    }
    body.append(element("h4",null,"历次水平测试 · v1"));
    state.completed.forEach((r,k)=>body.append(button("第 "+(k+1)+" 卷 "+S.score(k,r.answers).hits+"/6",()=>results(k))));
  }
  $("#pause-exam").onclick=()=>modal.close();
  modal.onclose=()=>trainingUI.render();
  function plan(host,diagnosis,cards,today,log){
    const last=state.completed.at(-1);
    const report=last && S.score(state.completed.length-1,last.answers);
    const {skill,reason,overdue}=S.recommend(diagnosis,cards,today,manual,report);
    const section=element("div","diagnosis-tip");
    if(stale) section.append(element("p",null,"另一页面更新了测验，已同步最新进度。"));
    const direction=element("select","school-search");
    direction.setAttribute("aria-label","调整训练方向");
    direction.add(new Option("自动推荐",""));
    for(const s of Diagnosis.skills)direction.add(new Option(s.label,s.id));
    direction.value=manual||"";
    direction.onchange=()=>{
      manual=direction.value;
      storageSet(S.focusKey,manual);
      trainingUI.render();
    };
    const count=state.completed.length;
    const due=!count||today-state.completed.at(-1).day>=7;
    const days=Object.keys(log).map(Number);
    const gap=days.length ? today-Math.max(...days)>=7 : cards.some(c=>c.level>0 && c.level<3 && today-c.due>=7);
    const recent=Progress.totals(log,today,7);
    const transfer=recent.variants>=2 && recent.variantHits*2<recent.variants;
    section.append(element("strong",null,"本阶段 · "+skill.label),direction,
      element("p",null,reason+"。"+(gap?"已停练至少一周，先回顾课程。":"")+
      (overdue.length?"有 "+overdue.length+" 道到期复习，先巩固旧题。":"")+
      (transfer?"近一周变式命中不足一半，先回看拆搭再换牌练。":"")),
      button("看课程 · "+skill.label,()=>academyUI.study(skill.course,{label:"返回训练计划",go:showMistakes})),
      element("p",null,"学完用下方原题检查记忆，再换一张检验能否举一反三。无实战题时先练防守。每隔 7 天建议用新卷复测。"));
    if(report) section.append(element("p",null,"最近测验 "+report.hits+"/6 · "+
      (report.hits<4?"先重看错题解析，再用变式检查。":"可进入实战练习，观察新牌面的表现。")));
    if(count<ExamBank.length)section.append(button(state.answers.length?"继续测试 · "+state.answers.length+"/6":
      !count?"无提示首测":due?"阶段复测":"提前复测",paper));
    else section.append(element("p",null,"12 套新卷已完成，暂停复测以避免重复。"));
    if(count)section.append(button("历次成绩",()=>results(count-1)));
    host.append(section);
    return skill.id;
  }
  return {plan};
}
