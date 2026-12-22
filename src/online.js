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
  const scenes=createJingPlayer(portrait);
  const fan=element("div","net-fan");
  for (const t of [8,13,27,31,22]) fan.append(tileFace(t));
  entry.prepend(fan);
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
  function needsAction(s) {
    return Boolean(s?.board?.actions.length && !s.players[s.seat].auto);
  }
  function leaveReview() {
    scenes.stop();
    for (const popup of [$("#export-dialog"),$("#defense-dialog"),$("#diagnosis-dialog"),dialog]) {
      if (popup?.open) popup.close();
    }
  }
  function reset() {
    leaveReview();
    state=null;
    signature=null;
    records=[];
    auth={};
    room.replaceChildren();
    code.value="";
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
          if (/凭证失效|解散|不存在|连接已被替换/.test(data.error)) {
            if (!data.error.includes("连接已被替换")) save(prefix+(state?.code || fields.code),null);
            reset();
          }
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
        const previous=state;
        const transition=previous?.status!==next.status ||
          previous?.progress?.handIndex!==next.progress?.handIndex;
        // A slow client may jump directly from playing one hand to playing the next.
        if (active && (transition || (needsAction(next) && !needsAction(previous)))) leaveReview();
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
          if (active && transition) {
            if (next.board && next.intro) {
              const {upper,lower}=next.board;
              const intro=jingScenes({upper,lower,deal:next.intro.deal,previous:next.intro.previous},next.intro.transfers,"opening");
              scenes.play(next,intro,intro.reduce((sum,x)=>sum+x.duration,0)-(next.intro.until-now),()=>send("skipIntro",{window:next.window}));
            } else if (next.endedAt!=null && records.at(-1)?.jing) {
              const a=records.at(-1);
              scenes.play(a,jingScenes(a.jing,a.transfers,"closing"),now-next.endedAt);
            }
          } else if (previous?.intro && !next.intro && !dialog.open) scenes.stop();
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
      scenes.stop();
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
      const seconds=Math.max(0,Math.ceil((Number(node.dataset.until)-Date.now()-offset)/1000));
      node.classList.toggle("urgent",seconds<=5 && needsAction(state) && !!node.closest(".net-hub"));
      node.textContent=(state?.intro && node.closest(".net-hub")?Math.min(30,seconds):seconds)+" 秒";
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
  function portrait(i) {
    const face=element("span","net-avatar");
    const [bg,fur,patch]=[
      ["#e7a444","#fff1cd","#d68038"],["#779cca","#e0edf4","#465875"],
      ["#e58a77","#fff6e9","#ae694d"],["#84b795","#494558","#29293b"]
    ][i];
    face.innerHTML=`<svg viewBox="0 0 64 64" aria-hidden="true">
      <rect width="64" height="64" fill="${bg}"/>
      <path fill="${fur}" d="M8 31Q4 2 12 9L24 17Q32 15 40 17L52 9Q60 2 56 31C67 54 48 58 32 58S-3 54 8 31"/>
      <path fill="${patch}" d="M8 31Q4 2 12 9L24 17L32 16Q26 33 8 31M40 17L52 9Q60 2 56 31Q43 27 40 17"/>
      <path stroke="#faac95" stroke-width="4" stroke-linecap="round" d="M12 42h5m30 0h5"/>
      <g fill="#231e29" stroke="#fff" stroke-width="1.5"><ellipse cx="21" cy="35" rx="4" ry="5"/><ellipse cx="43" cy="35" rx="4" ry="5"/></g>
      <path fill="#fcac8d" d="M28 39h8l-4 4z"/><path fill="none" stroke="#342431" stroke-width="2" d="M25 44q4 5 7-1q3 6 7 1"/>
      <path fill="${patch}" d="M14 61Q32 54 50 61v5H14Z"/><circle cx="32" cy="61" r="4" fill="#ffe18a"/>
    </svg>`;
    return face;
  }
  function tableSeat(s,j) {
    const i=(j+s.seat)%4,p=s.players[i],b=s.board;
    const seat=element("div","net-seat seat-"+j);
    if (p) {
      const name=element("strong",null,p.bot?styles[p.bot]+"人机":p.name);
      name.title=who(s,i);
      seat.append(portrait(i),name);
      if (b) {
        seat.classList.toggle("turn",b.pending?!!(!j && b.actions.length):b.active===i);
        if (s.progress.dealer===i) seat.firstChild.append(element("b","net-dealer","庄"));
        seat.append(element("span",null,sign(s.totals[i])+" 分"));
        if (p.auto) seat.append(element("small",null,"托管"));
        else if (!p.online) seat.append("离线 ",clockNode(p.takeover));
      } else {
        seat.append(element("span",null,(i===0?"房主 · ":"")+(!p.online?"离线":p.ready?"已准备":"未准备")));
      }
    } else seat.append(element("b","empty-seat","＋"),element("strong",null,"等待入座"));
    if (!b && !s.seat && (!p || p.bot)) {
      const select=element("select");
      select.setAttribute("aria-label","座位 "+(i+1)+" 人机");
      for (const id of ["basic","balanced","attack","careful"]) select.add(new Option(styles[id],id));
      select.value=p?.bot || "balanced";
      const change=style=>send("bot",{target:i,style});
      if (p) select.onchange=()=>change(select.value);
      seat.append(select,button(p?"移除人机":"添加人机",()=>change(p?null:select.value)));
    }
    return seat;
  }
  function layoutTiles(stage,s,j) {
    const b=s.board,i=(j+s.seat)%4;
    const axis=element("div","net-axis axis-"+j);
    axis.style.setProperty("--angle",(-90*j)+"deg");
    const river=element("div","net-river");
    river.setAttribute("aria-label",who(s,i)+"的牌河");
    for (const t of b.rivers[i]) river.append(tileFace(t,{size:"mini"}));
    if (!b.pending && b.turnSource==="draw" && (i+1)%4===b.active) river.lastChild?.classList.add("latest");
    if (b.pending?.from===i) {
      const pending=tileFace(b.pending.tile,{size:"mini"});
      pending.classList.add("latest");
      river.append(pending);
    }
    const rack=element("div","net-rack");
    if (j) for (let n=0;n<b.counts[i];n++) rack.append(element("i","net-back"));
    for (const m of b.melds[i]) {
      const meld=element("div","net-meld");
      meld.title=kinds[m.kind];
      if (m.tiles.length) for (const t of m.tiles) meld.append(tileFace(t,{size:"mini"}));
      else for (let n=0;n<4;n++) meld.append(element("i","net-back"));
      rack.append(meld);
    }
    axis.append(river);
    stage.append(axis,rack);
    rack.classList.add("rack-"+j);
  }
  function renderTable(s) {
    const b=s.board, me=s.players[s.seat];
    const panel=element("div","net-table "+(b?"playing":"waiting"));
    const top=element("div","net-top");
    top.append(button("‹  练习室",showPractice),element("b",null,"房号 "+s.code),
      element("span",null,MatchPlay.SERIES_MODES[s.mode].label));
    const stage=element("div","net-stage");
    const controls=element("div","net-controls");
    for (let j=0;j<4;j++) {
      stage.append(tableSeat(s,j));
      if (b) layoutTiles(stage,s,j);
    }
    panel.append(top,stage,controls);
    if (!b) {
      const center=element("div","net-invite");
      center.append(element("strong",null,"南昌麻将"),element("b",null,s.players.filter(Boolean).length+" / 4 人"),button("分享邀请",invite,true));
      stage.append(center);
      controls.append(button(s.seat?"离开房间":"解散房间",()=>send("leave")),
        button(me.ready?"取消准备":"准备",()=>send("ready",{ready:!me.ready}),!me.ready));
      if (!s.seat) {
        const start=button("开始对战",()=>send("start"),true);
        start.disabled=!s.players.every(x=>x?.online && x.ready);
        controls.append(start);
      }
    } else {
      top.append(element("span",null,"第 "+s.progress.roundNumber+" 庄 · 第 "+s.progress.handIndex+" 把 · 连庄 "+s.progress.streak));
      const jing=element("div","net-jing");
      jing.append("上精",tileFace(b.upper.primary),"下精",tileFace(b.lower.primary));
      top.append(jing);
      if (records.length) {
        const history=element("select");
        history.setAttribute("aria-label","回放");
        history.disabled=needsAction(s);
        history.title=history.disabled?"完成本次操作后可回看":"回看已结束的牌局";
        history.add(new Option("回放",""));
        for (const a of records) history.add(new Option("第 "+a.index+" 把",a.index));
        history.onchange=()=>{if (history.value) reviewHand(records[history.value-1]); history.value="";};
        top.append(history);
      }
      const hub=element("div","net-hub");
      hub.append(clockNode(s.deadline),element("small",null,"余 "+b.left+" 张"));
      for (let j=0;j<4;j++) {
        const i=(s.seat+j)%4;
        hub.append(element("b","wind-"+j+(!b.pending && b.active===i?" lit":""),"东南西北"[(i-s.progress.dealer+4)%4]));
      }
      stage.append(hub);
      const area=element("div","net-play");
      const status=element("strong","net-status",b.pending?["你","下家","对家","上家"][(b.pending.from-s.seat+4)%4]+" · "+labels[b.pending.tile]+(needsAction(s)?"":" 待响应"):
        b.active===s.seat?"轮到你出牌":["你","下家","对家","上家"][(b.active-s.seat+4)%4]+" 出牌中");
      if (b.pending) status.append(tileFace(b.pending.tile));
      if (b.pending && b.actions.length && !me.auto) {
        status.prepend(element("b","net-your-response","等你操作"));
      }
      controls.append(status);
      const hand=element("div","net-hand");
      const act=index=>{
        if (state?.window!==s.window || !needsAction(state) || controls.inert) return;
        controls.inert=hand.inert=true;
        send("act",{window:s.window,index});
        queue.finally(()=>{controls.inert=hand.inert=false;});
      };
      const confirm=button("请选择出牌",()=>act(selected),true);
      confirm.disabled=true;
      const tiles=[...b.hand];
      const drawn=b.active===s.seat && ["draw","opening","kong_draw"].includes(b.turnSource) ? tiles.pop() : null;
      tiles.sort((a,b)=>a-b);
      if (drawn!=null) tiles.push(drawn);

      for (const t of tiles) {
        const tile=tileFace(t,{button:true,jing:jingRoleOf(t,b.upper)});
        const index=b.actions.findIndex(a=>a.type==="discard" && a.tile===t);
        tile.disabled=index<0 || me.auto;
        tile.onclick=()=>{
          for (const other of hand.children) other.setAttribute("aria-pressed",String(other===tile));
          selected=index;
          confirm.textContent="打出"+labels[t];
          confirm.disabled=false;
        };
        if (drawn!=null && hand.childElementCount===tiles.length-1) tile.classList.add("drawn");
        hand.append(tile);
        if (index>=0 && index===selected && !me.auto && !hand.querySelector('[aria-pressed="true"]')) tile.click();
      }
      if (me.auto) controls.append(button("结束托管，接管手牌",()=>send("take"),true));
      else {
        if (b.actions.some(a=>a.type==="discard")) controls.append(confirm);
        b.actions.forEach((a,index)=>{
          if (a.type==="discard") return;
          const choice=button(kinds[a.type],()=>act(index),a.type!=="pass");
          choice.classList.add("net-choice","move-"+a.type);
          choice.setAttribute("aria-label",fmt(a));
          // Show the actual pair for each possible chow, or the tile for a kong.
          const use=a.useTiles || (a.type.endsWith("kong") ? [a.tile] : []);
          for (const t of use) choice.append(tileFace(t,{size:"mini"}));
          controls.append(choice);
        });
      }
      area.append(hand);
      panel.append(area);
    }
    room.replaceChildren(panel);
  }
  const winMethods={draw:"自摸",discard:"接炮",rob_kong:"抢杠胡"};
  const transitions={draw_keep:"流局连庄",dealer_win_keep:"庄胡连庄",non_dealer_win_rotate:"闲胡轮庄",series_complete:"本场结束"};
  function resultName(a,i) {
    const p=a.players[i];
    if (i===a.seat) return "你";
    return (p.bot?styles[p.bot]+"人机":p.name)+"（"+["","下家","对家","上家"][(i-a.seat+4)%4]+"）";
  }
  function scoreText(n) {
    return element("b","net-points "+(n>0?"gain":n<0?"loss":""),sign(n));
  }
  function revealedTiles(a,i) {
    const layout=element("div","revealed-tiles");
    const {concealed,melds}=a.reveal[i];
    function group(tiles,label,kind) {
      const rack=element("div","revealed-group "+kind);
      if (label) rack.append(element("b",null,label));
      for (const t of tiles) rack.append(tileFace(t,{size:"mini"}));
      layout.append(rack);
    }
    for (const m of melds) group(m.tiles,kinds[m.kind],m.kind);
    group(concealed,null,"concealed");
    if (a.win?.winner===i && a.win.winningTile!=null) group([a.win.winningTile],"胡","hu");
    return layout;
  }
  function standings(a) {
    const list=element("div","net-standings");
    if (a.reveal) list.classList.add("with-reveal");
    const head=element("div","score-line score-labels");
    for (const text of ["排名","玩家","本把","累计"]) head.append(element("span",null,text));
    list.append(head);
    for (const i of [0,1,2,3].sort((i,j)=>a.totals[j]-a.totals[i])) {
      const rank=1+a.totals.filter(n=>n>a.totals[i]).length;
      const row=element("div","score-line"+(i===a.seat?" self":""));
      const player=element("div","score-player");
      const name=element("strong",null,i===a.seat?"你 · "+a.players[i].name:resultName(a,i));
      name.title=name.textContent;
      player.append(portrait(i),name);
      if (i===a.dealer) player.append(element("small",null,"庄"));
      if (i===a.win?.winner) player.append(element("small","winner","胡"));
      if (i===a.win?.source && a.win.method!=="draw") player.append(element("small","payer",a.win.method==="rob_kong"?"被抢杠":"点炮"));
      row.append(element("b","rank rank-"+rank,rank),player,scoreText(a.net[i]),scoreText(a.totals[i]));
      if (a.reveal) row.append(revealedTiles(a,i));
      list.append(row);
    }
    return list;
  }
  function payments(a) {
    const list=element("div","net-payments");
    if (!a.transfers.length) list.append(line("本把没有分数收付"));
    for (const t of a.transfers) {
      const item=element("div","net-payment");
      item.append(element("small",null,t.reason),element("span",null,resultName(a,t.from)+" → "+resultName(a,t.to)),element("b",null,t.points+" 分"));
      list.append(item);
    }
    return list;
  }
  function render() {
    const s=state;
    entry.hidden=true;
    if (s.board || s.status==="lobby") return renderTable(s);
    const a=records.at(-1),w=a.win,final=s.status==="series_ended";
    // Presence updates during settlement must not interrupt the open tab.
    if (room.firstElementChild?.dataset.result===String(a.index)) return;
    const panel=element("div","net-table net-settlement");
    panel.dataset.result=String(a.index);
    const card=element("section","result-card");
    const header=element("div","result-banner");
    header.append(element("small",null,"房号 "+s.code+"　·　第 "+a.index+" 把　·　"+(transitions[a.reason] || "")),
      element("h2",null,final?"终场排名":"本把结算"));
    const hero=element("div","result-hero");
    const summary=element("div","win-summary");
    if (w) {
      if (w.winningTile!=null) hero.append(tileFace(w.winningTile));
      summary.append(element("strong",null,resultName(a,w.winner)+" "+(winMethods[w.method] || "胡牌")));
      const notes=[w.pattern];
      if (w.source!=null && w.method!=="draw") notes.push(resultName(a,w.source)+(w.method==="rob_kong"?"补杠被抢":"点炮"));
      summary.append(element("small",null,notes.filter(Boolean).join(" · ")));
    } else summary.append(element("strong",null,"本把流局"),element("small",null,"无人胡牌，按实际收付结算"));
    const mine=element("div","personal-score");
    mine.append(element("small",null,final?"我的累计得分":"我的本把得分"),scoreText((final?a.totals:a.net)[a.seat]));
    hero.append(summary,mine);
    header.append(hero);
    if (w?.scorePending) header.append(element("p","unsettled","胡牌分值待核 · "+(w.pendingReason || "仅显示已确认分数")));
    const tabs=element("div","result-tabs"), body=element("div","result-body");
    const review=element("div","result-review");
    review.append(trainingSummary(a));
    for (const item of [...records].reverse()) {
      review.append(button("第 "+item.index+" 把 · 明细与回放",()=>reviewHand(item)));
    }
    const sections=[[a.reveal?"四家摊牌":"四家得分",standings(a)],["收付明细",payments(a)],["实战复盘",review]];
    function selectTab(index) {
      sections.forEach(([,content],i)=>{
        content.hidden=i!==index;
        tabs.children[i].setAttribute("aria-pressed",String(i===index));
      });
      body.scrollTop=0;
    }
    for (const [i,[title,content]] of sections.entries()) {
      tabs.append(button(title,()=>selectTab(i)));
      body.append(content);
    }
    selectTab(0);
    const actions=element("div","result-actions");
    if (a.jing) actions.append(button("翻精与给分",()=>scenes.play(a,jingScenes(a.jing,a.transfers))));
    actions.append(button("本把回放",()=>reviewHand(a)));
    if (!final) actions.append(button("开始下一把",()=>send("next",{hand:a.index}),true));
    else actions.append(button("返回大厅",()=>{clearTimeout(timer);reset();},true));
    card.append(header,tabs,body,actions);
    panel.append(card);
    room.replaceChildren(panel);
  }

  function outcome(a) {
    if (!a.win) return "流局";
    const w=a.win;
    return who(a,w.winner)+" "+(winMethods[w.method] || "胡牌")+" "+(w.pattern || "")+(w.scorePending?" · 分值待核":"");
  }
  function reviewHand(a,start=0) {
    if (needsAction(state)) return;
    const head=element("div","dialog-head");
    head.append(element("h2",null,"第 "+a.index+" 把 · "+outcome(a)),button("返回",()=>dialog.close()));
    const body=element("div","dialog-content"), detail=element("details");
    body.append(line("庄家 "+who(a,a.dealer)+" · "+(transitions[a.reason] || "")));
    detail.append(element("summary",null,"逐笔收付 · "+a.transfers.length+" 笔"));
    for (const t of a.transfers) detail.append(line(t.reason+"　"+who(a,t.from)+" → "+who(a,t.to)+"　"+t.points+" 分"));
    if (a.jing) body.append(button("翻精与给分",()=>scenes.play(a,jingScenes(a.jing,a.transfers))));
    if (a.reveal) body.append(standings(a));
    else for (let i=0;i<4;i++) body.append(line(who(a,i)+"　本把 "+sign(a.net[i])+"　累计 "+sign(a.totals[i])));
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
