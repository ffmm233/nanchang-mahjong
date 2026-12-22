function initOnline() {
  const service=/* ONLINE URL */ "";
  const entry=$("#online-entry"), room=$("#online-room"), note=$("#online-note");
  const code=$("#online-code"), nick=$("#online-name"), resume=$("#online-resume");
  const dialog=$("#online-review"), prefix="nc-online-v1-", historyKey=prefix+"history";
  const styles=MatchPlay.styles;
  const kinds={discard:"打",chi:"吃",pong:"碰",ming_kong:"明杠",an_kong:"暗杠",bu_kong:"补杠",hu:"胡",pass:"过"};
  const fmt=a=>kinds[a.type]+(labels[a.tile]||"")+(a.useTiles?"（用"+a.useTiles.map(t=>labels[t]).join("")+"）":"");
  const row=()=>element("div","net-row");
  const line=text=>element("p",null,text);
  const sign=n=>n>0?"+"+n:String(n);
  const who=(s,i)=>["你","下家","对家","上家"][(i-s.seat+4)%4]+" · "+s.players[i].name;
  let state=null, auth={}, records=[], active=false, timer, signature, selected, offset=0;
  let queue=Promise.resolve(), storageWarning=false, disconnected=false;
  function read(key,fallback) {
    try {return JSON.parse(localStorage.getItem(key)) ?? fallback;} catch {return fallback;}
  }
  function save(key,value) {
    try {localStorage.setItem(key,JSON.stringify(value));}
    catch {storageWarning=true; note.textContent="浏览器无法保存，刷新可能丢失座位或战绩。";}
  }
  function button(text,click,primary=false) {
    const b=element("button",primary?"primary":"quiet-button",text);
    b.onclick=click;
    return b;
  }
  // Run outside the heartbeat loop. Only settled, viewer-specific records are sent.
  const reports=new Map(), collecting=new Set();
  let work=Promise.resolve();
  function compute(item) {
    const model=JSON.parse($("#defense-model").textContent);
    const data={item,scoringData,model};
    return new Promise((resolve,reject)=>{
      const source=[$("#simulation-source").textContent,$("#review-source").textContent,
        "self.onmessage=({data})=>postMessage(OnlineTraining.analyze(data.item,data.scoringData,data.model));"].join("\n");
      const url=URL.createObjectURL(new Blob([source],{type:"text/javascript"}));
      try {
        const worker=new Worker(url);
        worker.onmessage=e=>{worker.terminate();resolve(e.data);};
        worker.onerror=e=>{e.preventDefault();worker.terminate();reject();};
        worker.postMessage(data);
      } finally { URL.revokeObjectURL(url); }
    }).catch(()=>OnlineTraining.analyze(item,scoringData,model));
  }
  function reportFor(item) {
    const id=OnlineTraining.identity(item);
    if (!reports.has(id)) {
      const pending=work.then(()=>compute(item));
      work=pending.catch(()=>reports.delete(id));
      reports.set(id,pending);
      if (reports.size>30) reports.delete(reports.keys().next().value);
    }
    return reports.get(id);
  }
  function collect(item) {
    const id=OnlineTraining.identity(item);
    if (item.trained || collecting.has(id)) return;
    collecting.add(id);
    reportFor(item).then(({record})=>{
      if (record) {
        diagnosisUI.record(record);
        trainingUI.collect([record]);
        defenseUI.capture(record);
        progressUI.record(record);
        if (!$("#mistakes-view").hidden) trainingUI.render();
        if ([diagnosisUI,trainingUI,defenseUI,progressUI].some(ui=>ui.storageFailed())) {
          storageWarning=true;
          note.textContent="部分训练记录只能留在本页，请检查浏览器存储空间。";
          return;
        }
      }
      const list=read(historyKey,[]);
      const saved=list.find(a=>OnlineTraining.identity(a)===id);
      if (saved) {
        saved.trained=true;
        save(historyKey,list);
      }
      item.trained=true;
    }).catch(()=>{note.textContent="联机训练记录暂未保存，下次进入将重试。";}).finally(()=>collecting.delete(id));
  }
  function trainingSummary(a,seek) {
    const box=element("div","net-analysis");
    box.textContent="正在分析本人选择…";
    reportFor(a).then(({record,reason,grades,responses})=>{
      if (!box.isConnected) return;
      if (!record) {box.textContent=reason;return;}
      const {review}=record;
      const [hits,total]=Diagnosis.summarize(review.decisions).all;
      const misses=review.decisions.filter(r=>!r.hit && !r.highScore);
      box.replaceChildren(element("strong",null,"好友实战 · "+(total?"牌效命中 "+hits+" / "+total:"暂无可评分舍牌")));
      if (misses.length) box.append(line(misses.length+" 次未命中最优牌效，可在实战错题重练。防守取舍另看评分。"));
      if (record.assisted) box.append(line("托管操作已排除，本把仅统计本人决策。"));
      const actions=row();
      actions.append(button("技术诊断",()=>diagnosisUI.open(review,a.index)));
      const loss=Defense.caseFor(record);
      if (loss) actions.append(button("放炮复盘",()=>defenseUI.analyzeRow(loss.row,loss)));
      const ranked=[...grades].sort((a,b)=>b.priority-a.priority);
      const focus=ranked[0] || responses[0];
      if (!seek && focus) actions.append(button("查看关键选择",()=>reviewHand(a,focus.seq-1),true));
      box.append(actions);
      if (!seek) return;
      const choices=row();
      for (const g of ranked) {
        choices.append(button("#"+g.seq+" "+g.label,()=>seek(g.seq-1)));
      }
      for (const r of responses) choices.append(button("#"+r.seq+" "+r.summary,()=>seek(r.seq-1)));
      if (choices.children.length) box.append(choices,element("small",null,"按编号查看选择。风险由电脑对局估算，仅供参考。"));
    }).catch(()=>{box.textContent="本把暂时无法分析，仍可查看原始回放。";});
    return box;
  }
  function explainStep(a,index,host) {
    reportFor(a).then(({record,grades,responses})=>{
      if (!record || !host.isConnected) return;
      const seq=index+1;
      const response=responses.find(r=>r.seq===seq);
      if (response) {
        host.append(element("strong",null,response.summary+" · 均衡策略参考"+fmt(response.reference)));
        if (response.sim) host.append(renderMeldSimulationSection(response.sim,response.actual));
        if (response.kong) host.append(line("杠牌参考会考虑保留精牌和听口。补牌未知，补杠还可能被抢胡。"));
      }
      const decision=record.review.decisions.find(r=>r.seq===seq);
      if (!decision) return;
      const g=grades.find(g=>g.seq===seq);
      host.append(element("strong",null,g.label),line(g.detail),
        button("攻守比较",()=>defenseUI.analyzeRow(decision)),
        diagnosisUI.reviewBlock(decision,()=>{
          if ($("#diagnosis-dialog").open) $("#diagnosis-dialog").close();
          showView("online");
          reviewHand(a,index);
        }));
    }).catch(()=>{host.textContent="这一步缺少可用的分析数据。";});
  }

  function updateEntry() {
    resume.hidden=!read(prefix+code.value,null);
    const list=$("#online-history");
    list.replaceChildren();
    for (const s of read(historyKey,[])) {
      list.append(button("房间 "+s.code+" · 第 "+s.index+" 把 · "+sign(s.net[s.seat])+" 分",()=>reviewHand(s)));
    }
    if (list.childElementCount) list.prepend(element("h3",null,"本机联机战绩 · 最近 30 把"));
  }
  function reset() {
    state=null;
    signature=null;
    records=[];
    auth={};
    room.replaceChildren();
    entry.hidden=false;
    history.replaceState(null,"",location.pathname+location.search);
    updateEntry();
  }
  function send(op,fields={}) {
    clearTimeout(timer);
    const expected=state?.id;
    queue=queue.then(async()=>{
      if (!active || expected!==state?.id) return;
      try {
        if (location.protocol==="file:") throw Error();
        const response=await fetch("/api/room",{method:"POST",headers:{"Content-Type":"application/json"},
          body:JSON.stringify({op,...auth,from:records.length,...fields}),signal:AbortSignal.timeout(6000)});
        const data=await response.json();
        if (!response.ok) {
          if (!data.error) throw Error();
          if (/凭证失效|解散|不存在|连接已被替换/.test(data.error)) reset();
          note.textContent=data.error;
          return;
        }
        if (disconnected || op!=="sync") note.textContent=storageWarning?"浏览器无法保存座位或战绩。":"";
        disconnected=false;
        if (data.left) {
          save(prefix+state.code,null);
          reset();
          return;
        }
        const {key,connection,records:incoming,now,...next}=data;
        if (connection) {
          auth={code:next.code,key:key || fields.key,connection};
          save(prefix+next.code,auth.key);
          code.value=next.code;
          history.replaceState(null,"","#room="+next.code);
          records=[];
        }
        if (next.window!==state?.window) selected=null;
        if (state?.status==="hand_ended" && next.status==="playing" && dialog.open) {
          dialog.close();
          note.textContent="下一把已开始。可从牌桌下方继续回看上一把。";
        }
        state=next;
        offset=now-Date.now();
        if (incoming.length) {
          const list=read(historyKey,[]);
          for (const a of incoming) {
            const item={...a,players:state.players,seat:state.seat,id:state.id,code:state.code};
            records[a.index-1]=item;
            const existing=list.find(x=>OnlineTraining.identity(x)===OnlineTraining.identity(item));
            if (!existing) list.unshift(item);
            if (!existing?.trained) collect(item);
          }
          save(historyKey,list.slice(0,30));
        }
        const sig=JSON.stringify(next);
        if (sig!==signature) {
          if (!signature || !next.board || !next.board.actions[selected]) selected=null;
          render();
          signature=sig;
        }
        countdown();
      } catch {
        disconnected=true;
        note.replaceChildren(document.createTextNode(location.protocol==="file:"?
          "离线文件只能单机练习，请打开联机服务网址。":"联机服务暂不可用，请检查网址或网络。"),
          button("重试",()=>state?send("sync"):send(op,fields)),button("回到单机",showPractice));
      } finally {
        clearTimeout(timer);
        if (state && active) timer=setTimeout(()=>send("sync"),850);
      }
    });
  }
  function enter(op) {
    send(op,{name:nick.value.trim(),code:code.value,key:op==="resume"?read(prefix+code.value,null):undefined,mode:$("#online-mode").value});
  }
  code.value=/^#room=(\d{6})$/.exec(location.hash)?.[1]||"";
  code.oninput=updateEntry;
  resume.onclick=()=>enter("resume");
  $("#online-create").onclick=()=>enter("create");
  $("#online-join").onclick=()=>enter("join");
  function switchView(show) {
    active=show;
    clearTimeout(timer);
    if (!show) {
      if (dialog.open) dialog.close();
      return;
    }
    for (const item of read(historyKey,[])) if (!item.trained) collect(item);
    if (service && service!==location.origin) {
      note.replaceChildren(button("打开好友联机服务",()=>location.assign(service+location.hash),true));
      entry.hidden=true;
      return;
    }
    if (state) send("sync");
    else {
      updateEntry();
      if (!resume.hidden) enter("resume");
      if (location.protocol==="file:") note.textContent="请从联机服务网址进入。离线单机可正常使用。";
    }
  }
  function clockNode(until) {
    const node=element("span");
    node.dataset.until=until;
    return node;
  }
  function countdown() {
    for (const node of room.querySelectorAll("[data-until]")) {
      node.textContent=Math.max(0,Math.ceil((Number(node.dataset.until)-Date.now()-offset)/1000))+" 秒";
    }
  }
  setInterval(()=>{if (active && state) countdown();},500);
  async function invite() {
    try {
      if (navigator.share) await navigator.share({title:"南昌麻将好友房",url:location.href});
      else {
        await navigator.clipboard.writeText(location.href);
        note.textContent="邀请链接已复制";
      }
    } catch (e) {
      if (e.name!=="AbortError") note.textContent="复制邀请链接 "+location.href;
    }
  }
  function render() {
    const s=state, lobby=s.status==="lobby", me=s.players[s.seat], b=s.board;
    entry.hidden=true;
    const panel=element("div","training-panel");
    const title=row();
    title.append(element("h2",null,"房间 "+s.code),element("span",null,MatchPlay.SERIES_MODES[s.mode].label));
    if (lobby) title.append(button("分享邀请",invite));
    else title.append(element("span",null,"第 "+s.progress.roundNumber+" 庄 · 第 "+s.progress.handIndex+" 把 · 连庄 "+s.progress.streak));
    panel.append(title);
    for (let j=0;j<4;j++) {
      const i=(j+s.seat)%4,p=s.players[i], item=element("div","net-seat");
      const bar=row();
      bar.append(element("strong",null,(i===0?"房主 · ":"")+(p?who(s,i):"空位 "+(i+1))));
      if (p) {
        bar.append(element("span",null,p.bot?styles[p.bot]:p.online?"在线":"离线"));
        if (p.auto) bar.append(element("span",null,"托管中"));
        else if (lobby) bar.append(element("span",null,p.ready?"已准备":"未准备"));
        else if (b && !p.online) bar.append("等待托管 ",clockNode(p.takeover));
        if (!lobby) bar.append((i===s.progress.dealer?"庄 · ":"")+sign(s.totals[i])+" 分");
      }
      if (lobby && !s.seat && (!p || p.bot)) {
        const select=element("select");
        select.setAttribute("aria-label","座位 "+(i+1)+" 人机");
        for (const id of ["basic","balanced","attack","careful"]) select.add(new Option(styles[id],id));
        select.value=p?.bot || "balanced";
        const change=style=>send("bot",{target:i,style});
        if (p) select.onchange=()=>change(select.value);
        bar.append(select,button(p?"移除人机":"添加人机",()=>change(p?null:select.value)));
      }
      item.append(bar);
      if (b) {
        bar.append("手牌 "+b.counts[i]+" 张");
        const river=row();
        for (const m of b.melds[i]) river.append(element("strong",null,kinds[m.kind]+m.tiles.map(t=>labels[t]).join("")));
        for (const t of b.rivers[i]) river.append(tileFace(t,{size:"mini"}));
        item.append(river);
      }
      panel.append(item);
    }
    const controls=row();
    if (lobby) {
      controls.append(button(me.ready?"取消准备":"准备",()=>send("ready",{ready:!me.ready}),true));
      if (!s.seat) {
        const start=button("开始对战",()=>send("start"),true);
        start.disabled=!s.players.every(x=>x?.online && x.ready);
        controls.append(start);
      }
      controls.append(button(s.seat?"离开房间":"解散房间",()=>send("leave")));
    } else if (b) {
      const area=element("div","net-play");
      const status=row();
      status.append("余 "+b.left+" 张 · 上精 "+labels[b.upper.primary]+" · 下精 "+labels[b.lower.primary]);
      status.append(element("strong",null,b.pending?who(s,b.pending.from)+" 的 "+labels[b.pending.tile]+" 等待响应":who(s,b.active)+" 出牌"));
      status.append(clockNode(s.deadline));
      const hand=element("div","net-hand");
      const act=index=>send("act",{window:s.window,index});
      const confirm=button("请选择出牌",()=>act(selected),true);
      confirm.disabled=true;
      for (const t of [...b.hand].sort((a,b)=>a-b)) {
        const tile=tileFace(t,{button:true,jing:jingRoleOf(t,b.upper)});
        const index=b.actions.findIndex(a=>a.type==="discard" && a.tile===t);
        tile.disabled=index<0 || me.auto;
        tile.onclick=()=>{
          for (const other of hand.children) other.setAttribute("aria-pressed",String(other===tile));
          selected=index;
          confirm.textContent="打出"+labels[t];
          confirm.disabled=false;
        };
        hand.append(tile);
        if (index>=0 && index===selected && !me.auto && !hand.querySelector('[aria-pressed="true"]')) tile.click();
      }
      if (me.auto) controls.append(button("结束托管，接管手牌",()=>send("take"),true));
      else {
        if (b.actions.some(a=>a.type==="discard")) controls.append(confirm);
        b.actions.forEach((a,index)=>{
          if (a.type!=="discard") controls.append(button(fmt(a),()=>act(index),a.type!=="pass"));
        });
      }
      area.append(status,hand,controls);
      panel.append(area);
    } else {
      const a=records.at(-1);
      panel.append(element("h2",null,s.status==="series_ended"?"终场排名":"本把结算"),line(outcome(a)));
      for (const i of [0,1,2,3].sort((i,j)=>s.totals[j]-s.totals[i])) {
        panel.append(line("第 "+(1+s.totals.filter(n=>n>s.totals[i]).length)+" 名 · "+who(s,i)+"　本把 "+sign(a.net[i])+"　累计 "+sign(s.totals[i])));
      }
      panel.append(trainingSummary(a));
      if (s.status==="hand_ended") controls.append(button("开始下一把",()=>send("next",{hand:s.progress.handIndex}),true));
      else controls.append(button("返回大厅",()=>{clearTimeout(timer);reset();},true));
    }
    if (!b) panel.append(controls);
    if (records.length) {
      const links=row();
      for (const a of records) links.append(button("第 "+a.index+" 把 · 明细与回放",()=>reviewHand(a)));
      panel.append(links);
    }
    room.replaceChildren(panel);
  }

  function outcome(a) {
    if (!a.win) return "流局";
    const w=a.win;
    return who(a,w.winner)+" "+({draw:"自摸",discard:"接炮",rob_kong:"抢杠胡"}[w.method] || "胡牌")+" "+(w.pattern || "")+(w.scorePending?" · 分值待核":"");
  }
  function reviewHand(a,start=0) {
    const head=element("div","dialog-head");
    head.append(element("h2",null,"第 "+a.index+" 把 · "+outcome(a)),button("返回",()=>dialog.close()));
    const body=element("div","dialog-content"), detail=element("details");
    body.append(line("庄家 "+who(a,a.dealer)+" · "+({draw_keep:"流局连庄",dealer_win_keep:"庄胡连庄",non_dealer_win_rotate:"闲胡轮庄",series_complete:"本场结束"}[a.reason] || "")));
    detail.append(element("summary",null,"逐笔收付 · "+a.transfers.length+" 笔"));
    for (const t of a.transfers) detail.append(line(t.reason+"　"+who(a,t.from)+" → "+who(a,t.to)+"　"+t.points+" 分"));
    for (let i=0;i<4;i++) body.append(line(who(a,i)+"　本把 "+sign(a.net[i])+"　累计 "+sign(a.totals[i])));
    const step=element("div"), controls=row();
    let index=0;
    function seek(i) {
      const e=a.events[i];
      if (!e) return;
      index=i;
      step.replaceChildren(line((i+1)+" / "+a.events.length+"　"+who(a,e.seat)+"（"+e.by+"）"+fmt(e)));
      if (e.hand) {
        const tiles=row();
        for (const t of [...e.hand].sort((a,b)=>a-b)) tiles.append(tileFace(t,{size:"mini"}));
        step.append(tiles,line("当时可选 "+e.options.map(fmt).join("、")));
      }
      if (e.seat===a.seat && e.by==="托管") step.append(line("这一步由托管代打，不计入个人训练。"));
      if (e.seat===a.seat && e.by==="真人") {
        const report=element("div","net-explanation");
        step.append(report);
        explainStep(a,index,report);
      }
      controls.replaceChildren();
      for (const [label,n] of [["上一步",i-1],["下一步",i+1],["下个本人选择",a.events.findIndex((x,j)=>j>i && x.hand && x.by==="真人")]]) {
        const b=button(label,()=>seek(n));
        b.disabled=!a.events[n];
        controls.append(b);
      }
    }
    body.append(detail,trainingSummary(a,seek),element("h3",null,"公开动作与本人选择"),controls,step);
    if (a.events.length) seek(start);
    else step.append("本把没有可用记录");
    dialog.replaceChildren(head,body);
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop=0;
  }
  return {switchView};
}
