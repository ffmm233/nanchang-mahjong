function createDefenseUI() {
  const model=JSON.parse($("#defense-model").textContent);
  const dialog=$("#defense-dialog");
  const body=$("#defense-body");
  const root=$("#defense-saved");
  const pack=parseLocalRecord($("#training-pack")?.textContent);
  const key=pack ? "ncmj_private_defense_v1" : "ncmj_defense_v1";
  const seats=MATCH_SEAT_NAMES;
  const percent=x=>(100*x).toFixed(1)+"%";
  const p=t=>element("p",null,t);
  const names=ts=>ts.map(t=>labels[t]).join("、");
  const button=(label,fn,css="quiet-button")=>{
    const b=element("button",css,label);
    b.type="button";
    b.addEventListener("click",fn);
    return b;
  };
  function frame(title) {
    body.replaceChildren();
    $("#defense-title").textContent=title;
    if (!dialog.open) dialog.showModal();
    $("#defense-title").focus();
    dialog.scrollTop=0;
  }
  $("#close-defense").onclick=()=>dialog.close();
  let saved=Defense.merge(parseLocalRecord(storageGet(key)),[]);
  let failed=false;
  function add(cases) {
    if (!cases.some(Boolean)) return;
    const disk=failed ? saved : parseLocalRecord(storageGet(key));
    saved=Defense.merge(disk,cases);
    if (JSON.stringify(saved)!==JSON.stringify(disk)) failed=!storageSet(key,JSON.stringify(saved));
    renderSaved();
  }
  function collect(records,state) {
    if (!Array.isArray(records)) return;
    add(records.map((h,i)=>Defense.caseFor(h,i===records.length-1 ? state : null)));
  }
  function capture(record,state) {
    const item=Defense.caseFor(record,state);
    if (!item) return;
    if (record.review) {
      record.review.defense=item.row;
      record.review.defenseChecks=item.verified;
    }
    add([item]);
  }
  function renderSaved() {
    root.replaceChildren();
    const text=element("div");
    text.append(element("h2",null,"防守与读牌"),p(saved.length ?
      "已保存 "+saved.length+" 次放炮牌面，试试换一张牌要牺牲多少进张。" : "先练识别筋线、壁牌和对手副露。放炮后可在这里重打。"));
    root.append(text,button("防守专项",()=>home()));
    if (saved.length) root.append(button("放炮重练 · "+saved.length,()=>library(),"primary green"));
    if (failed) root.append(p("存储不可用，新增放炮题暂留本页。"));
  }
  function table(row) {
    const board=element("div","table diagnosis-board");
    const jing={primary:row.jing,secondary:nextJing(row.jing)};
    board.append(p("正精 "+labels[row.jing]+" · 副精 "+labels[jing.secondary]+" · 下翻 "+labels[row.lower]),
      element("p","question-number","可摸 "+row.left+" 张 · 庄家 "+seats[row.dealer]+(row.drawn!=null?" · 摸入 "+labels[row.drawn]:"")));
    const hand=element("div","hand");
    for (const t of [...row.hand].sort((a,b)=>a-b)) hand.append(tileFace(t,{jing:jingRoleOf(t,jing),size:"normal"}));
    board.append(hand);
    const wrapper=element("div","defense-board");
    wrapper.append(board);
    row.rivers.forEach((river,i)=>{
      const line=element("div","diagnosis-seat");
      const pile=element("div","match-review-tiles");
      row.melds[i].forEach(m=>pile.append(renderMeldGroup({kind:m.kind,tiles:m.tiles.map(tile=>({tile}))},jing)));
      for (const t of river) pile.append(tileFace(t,{size:"mini",jing:jingRoleOf(t,jing)}));
      if (!pile.children.length) pile.append(element("span","small-print","暂无"));
      line.append(element("strong",null,seats[i]),pile);
      wrapper.append(line);
    });
    return wrapper;
  }

  function method() {
    const info=element("details","training-rules");
    const stats=model.risk.played;
    info.append(element("summary",null,"这些估计从哪里来？"),
      p("用本游戏默认电脑自对局 "+model.train+" 把统计，另外 "+model.validation+" 把检验。只看当时可见信息，不看对手暗手。电脑吃牌倾向与真人不同。"),
      p("听牌指对方按其已知牌仍有可胡牌种。风险指此刻打这张，至少一家牌型能胡的样本比例。未计临时弃胡、是否选择接胡或后续摸牌。"),
      p("验证组实际打出的 "+stats.n+" 张牌中，能被接胡的占 "+percent(stats.mean)+"，平均估计 "+percent(stats.predicted)+"。同一把会有多个回合。估计值达到全部候选训练均值两倍的 "+stats.warn+" 张实打牌中，有 "+stats.miss+" 张实际无人能胡。高风险也不代表一定放炮。"));
    info.append(p("仅实战入门桌可摸超过 24 张时，按另 60 把入门桌样本校准舍牌风险。其余局面与历史诊断沿用均衡基准。牌型能胡、实际接胡与整把模拟胜率是三种不同口径。"));
    return info;
  }
  function analysis(row,selected,item=null,guess=null,view=null) {
    const scan=Defense.compare(row,Defense.assess(row,model),scoringData);
    if (!scan.options.length) return;
    const actual=scan.options.find(o=>o.tile===row.actual);
    const tied=scan.options.every(o=>o.rate===scan.low.rate);
    frame(item ? "放炮复盘 · 第 "+item.index+" 把" : "攻守比较");
    if (item) {
      const intro=element("div","diagnosis-tip");
      intro.append(element("strong",null,"原局打"+labels[row.actual]+"，"+seats[item.winner]+"接胡"),
        p((actual.best ? "原选择命中最优牌效。" : "")+(tied ? "模拟样本无法区分这些候选的风险，不能仅凭这次放炮判定打错。" : Defense.tradeoff(actual,scan.low,scan.unit))));
      if (guess!=null) {
        const tried=scan.options.find(o=>o.tile===guess);
        intro.append(p("这次选"+labels[guess]+"，"+(!tied && tried.rate===scan.low.rate?"命中较低风险档。":"估计风险 "+percent(tried.rate)+"。")));
      }
      body.append(intro);
    }
    body.append(element("h3",null,"当时的听牌估计"));
    const rivals=element("div","defense-rivals");
    for (const o of scan.opponents) {
      const panel=element("div");
      panel.append(element("strong",null,seats[o.seat]+" "+percent(o.rate)),
        element("small",null,"副露 "+row.melds[o.seat].length+" · 牌河 "+row.rivers[o.seat].length),
        element("small",null,"相似样本 "+o.n));
      rivals.append(panel);
    }
    body.append(rivals,element("p","small-print","默认电脑模拟 · 每家单独估计，不能相加。打过同一张或同筋牌也能再胡。"));
    const offensive=scan.options.filter(o=>o.best).map(o=>o.tile);
    const headline=element("div","defense-headline");
    headline.append(p("牌效优先　"+(names(offensive)||"暂无有效进张")),
      p("风险较低　"+(tied?"候选估计相同":names(scan.options.filter(o=>o.rate===scan.low.rate).map(o=>o.tile)))));
    if (offensive.length && scan.low.rate<scan.attack.rate && actual!==scan.attack) headline.append(p(Defense.tradeoff(scan.attack,scan.low,scan.unit)));
    const draws=scan.options.filter(o=>o.draw);
    if (draws.length) {
      const top=draws.reduce((a,b)=>a.draw.chance>b.draw.chance?a:b);
      const same=draws.filter(o=>o.draw.copies===top.draw.copies);
      headline.append(p("下一摸自摸机会最高　"+names(same.map(o=>o.tile))+" · "+percent(top.draw.chance)));
      if (draws.every(o=>o.draw.points!=null)) {
        const high=Math.max(...draws.map(o=>o.draw.points));
        headline.append(p("下一摸平均胡分最高　"+names(draws.filter(o=>o.draw.points===high).map(o=>o.tile))+" · "+high.toFixed(2)+" 分"));
      }
      headline.append(element("p","small-print","仅在能再摸一张的假设下比较。点候选牌看计算依据。"));
    }
    body.append(headline);
    if (view && MatchOdds.actions(view).length>1) body.append(simulationPanel(view,selected??scan.attack.tile,scan.low.tile));
    const detail=element("div","diagnosis-tip");
    detail.setAttribute("aria-live","polite");
    const grid=element("div","defense-options");
    const choose=tile=>{
      const o=scan.options.find(a=>a.tile===tile) ?? scan.attack;
      for (const b of grid.children) b.setAttribute("aria-pressed",String(+b.value===o.tile));
      detail.replaceChildren(element("strong",null,"打"+labels[o.tile]+" · 估计风险 "+percent(o.rate)+" · 样本 "+o.n));
      if (o.draw) {
        const d=o.draw;
        detail.append(p("若再摸一张，自摸机会 "+percent(d.chance)+"（"+d.copies+" / "+d.unknown+"），这一摸的平均胡分"+(d.points==null?"待核":" "+d.points.toFixed(2)+" 分。")),
          element("p","small-print","假设所有未知位置等可能，只算下一摸的胡分，没胡记 0，不含精分和中途截胡。"));
      }
      for (const line of Defense.evidence(row,scan,o)) detail.append(p(line));
      if (o.rate!==scan.low.rate && o!==actual && o!==scan.attack) detail.append(p(Defense.tradeoff(o,scan.low,scan.unit)));
    };
    for (const o of scan.options) {
      const b=button("",()=>{
        choose(o.tile);
        detail.scrollIntoView({block:"nearest"});
      },"defense-option");
      b.value=String(o.tile);
      const distance=o.shanten==null?"":o.shanten+"向听 · ";
      b.append(tileFace(o.tile,{size:"mini"}),element("strong",null,percent(o.rate)),
        element("span",null,distance+scan.unit+"最多 "+o.total+" 张"));
      if (item && o.tile===row.actual) b.append(element("small",null,"原打"));
      grid.append(b);
    }
    body.append(detail,element("h3",null,"点牌看依据 · 风险从低到高"),grid);
    choose(selected);
    if (item) {
      const check=element("div","defense-check");
      check.append(element("strong",null,"摊牌后核对"));
      if (item.verified && [1,2,3].every(s=>Array.isArray(item.verified[s]))) {
        const blocked=new Set();
        for (const s of [1,2,3]) {
          const waits=item.verified[s];
          if (!waits.length) continue;
          waits.forEach(t=>blocked.add(t));
          check.append(p(seats[s]+"能接的候选牌有 "+names(waits)+"。"));
        }
        const alternatives=scan.options.filter(o=>!blocked.has(o.tile));
        check.append(p(alternatives.length?"当时打 "+names(alternatives.map(o=>o.tile))+"，三家的牌型都不能立即胡。" :
          "当时每种合法舍牌都至少有一家牌型能胡。"),p("仅按终局还原这一打，不推断后续胜负。以上估计未使用摊牌信息。"));
      } else if (row.source==="online") check.append(p("好友实战不公开其他人的暗手，只能确认原局的接胡结果。"));
      else check.append(p("旧记录没有完整的摊牌信息，只能确认原局结果。换打其他牌能否避开放炮仍未知。"));
      body.append(check);
    }
    body.append(table(row),method());
    if (item) body.append(button("重新选牌",()=>challenge(item)),button("全部放炮题",library));
  }

  function challenge(item) {
    frame("放炮重练 · 第 "+item.index+" 把");
    body.append(p("先看牌河和副露。如果优先降低放炮风险，你打哪张？"),table(item.row));
    const choices=element("div","defense-choices");
    for (const t of item.row.legal) {
      const b=tileFace(t,{button:true});
      b.onclick=()=>analysis(item.row,t,item,t);
      choices.append(b);
    }
    body.append(choices,button("返回放炮题",library));
  }
  function library() {
    frame("放炮重练");
    body.append(p("只收录本家打出后被接胡、且有完整选择的回合，最多保留最近 60 题。先选牌，再看原局和防守代价。"));
    for (const c of [...saved].reverse()) {
      const b=button("",()=>challenge(c),"diagnosis-turn");
      b.append(element("strong",null,(c.row.source==="online"?"好友实战 · ":"")+"第 "+c.index+" 把 · 序号 "+c.row.seq),element("span",null,"余 "+c.row.left+" 张 · 重练 ›"));
      body.append(b);
    }
    body.append(button("返回防守专项",home));
  }
  function live(view,enabled) {
    const box=$("#defense-live");
    box.replaceChildren();
    box.hidden=!enabled;
    if (!enabled) return ()=>{};
    const row=Defense.position(view);
    row.style=matchSession.series?.opponents;
    const scan=Defense.assess(row,model);
    const top=scan.opponents.slice().sort((a,b)=>b.rate-a.rate)[0];
    const label=element("span");
    let selected;
    const link=button("攻守比较",()=>analysis(row,selected,null,null,view),"quiet-button");
    box.append(label,link);
    return tile=>{
      selected=tile;
      const o=scan.options.find(a=>a.tile===tile);
      label.textContent=o?"打"+labels[tile]+" · 牌型可胡风险 "+percent(o.rate) :
        top.rate>=0.25 ? seats[top.seat]+"听牌估计 "+percent(top.rate)+" · 电脑模拟" : "选牌查看模拟风险 · 仅供陪练";
    };
  }
  function response(view) {
    frame("吃碰杠与过牌");
    body.append(p(seats[view.pending.fromSeat]+"打出 "+labels[view.pending.tile]+" · 还可摸 "+view.liveWallCount+" 张"),simulationPanel(view));
  }
  function strip(record) {
    const host=$("#defense-review");
    host.replaceChildren();
    const w=record?.winSummary;
    host.hidden=w?.source!==0 || !["discard","rob_kong"].includes(w.method);
    if (host.hidden) return;
    const c=Defense.caseFor(record);
    host.append(element("strong",null,w.method==="rob_kong"?"补杠被抢胡，单独记录。":"打"+labels[w.winningTile]+"，"+seats[w.winner]+"接胡"));
    if (c) host.append(button("放炮复盘",()=>analysis(c.row,c.row.actual,c),"primary green"),button("重打这一手",()=>challenge(c)));
    else if (w.method==="discard") host.append(p("缺少可比较的出牌快照。"));
  }

  const lessons=[
    ["同筋也会点炮","上家牌河有 1万，你想打 4万。哪组本张也能胡 4万？",[0,3],["5万6万","7万8万","1万2万"],0,"56万能等4万和7万。1万、4万同筋只描述一种两面关系，不能排除另一侧、嵌张或单吊。"],
    ["四张已见","四张 3条已全部定位，不考虑精替代，哪条听 4条 的路被堵住了？",[20,20,20,20],["5条6条","2条3条","4条单吊"],1,"外面没有本张3条，23条的路线被堵住。56条仍能等4条。"],
    ["熟张","下家两巡前打过 7筒。你现在能放心跟打吗？",[15],["能，自己打过就不能胡","能，数牌不会单吊","不能，手牌可能已改变"],2,"南昌麻将并无打过某牌就永久不能胡这张的限制。此前的弃牌只是一条信息。"],
    ["弃先胡后","对家刚放过能胡的牌，之后没发生重置。同圈又出现同分的胡牌机会，怎么办？",[24,24],["照样接胡","还得过","以后都不能胡"],1,"同圈同分或更低分受限。更高分可再胡，自己摸牌、吃碰杠等可重置。不能单凭没胡就断言它放过了胡牌。"],
    ["字牌也能成顺","上家已经打过两张北。除对子路线外，还要留意什么？",[30,30],["东和西也能接北","风牌只能碰","北不可能放炮"],0,"南昌麻将任意三种风牌能成顺。东、西可以配北，中发白也有类似风险。"],
    ["精牌","正精 8筒，副精 9筒。牌河已有两张 9筒，哪种说法更可靠？",[16,17,17],["只能接 7筒8筒","相邻牌少就绝对安全","副精还能补别处的缺口"],2,"精能作本张，也能替代缺牌。仅数相邻牌会漏掉很多胡法。"],
    ["副露与读牌","电脑刚吃完 345万并打出一张。能得出什么结论？",[2,3,4],["必定听牌","值得提高警觉，仍需看其他信息","必然还在等万子"],1,"默认电脑更愿意在吃后入听或明显改善时吃牌。它的策略不等于真人习惯，更不能推出唯一听口。"],
    ["保留进攻机会","两张候选都能保持听牌，余张上限相同，得分路线也相同。甲被接胡的模拟频率明显更低，优先比较什么？",[4,13],["可先考虑甲","选乙，因为危险牌更值钱","两者一定相同"],0,"同等进攻条件下可倾向风险较低的选择。若需要拆听换安全，则还要比较剩余巡数、分差与胡牌价值。"],
  ];
  const quizKey="ncmj_defense_drills_v1";
  const previous=parseLocalRecord(storageGet(quizKey));
  const results=Array.isArray(previous) ? previous.slice(0,lessons.length) : [];
  function home() {
    frame("防守与读牌");
    body.append(button("攻守转换 · 四个局面",()=>conversionLesson(body,model,button,home),"primary green"));
    const correct=lessons.filter((q,i)=>q[4]===results[i]).length;
    body.append(element("h3",null,"防守专项 · 已答对 "+correct+" / "+lessons.length));
    if (saved.length) body.append(button("我的放炮重练 · "+saved.length,library,"primary green"));
    lessons.forEach((q,i)=>{
      const b=button("",()=>ask(i),"diagnosis-turn");
      b.append(element("strong",null,(i+1)+"　"+q[0]),element("span",null,
        (results[i]===q[4]?"已答对":Number.isInteger(results[i])?"再练一次":"未练")+" ›"));
      body.append(b);
    });
    body.append(method());
  }
  function daily(ids) {
    const remain=lessons.map((_,i)=>(i+MatchTraining.today()*2)%lessons.length).filter(i=>!ids.includes("defense-"+i));
    remain.sort((a,b)=>Number(results[a]===lessons[a][4])-Number(results[b]===lessons[b][4]));
    if (remain.length) ask(remain[0],remain.slice(1,Math.max(1,2-(lessons.length-remain.length))));
    else home();
  }
  function ask(i,follow=null) {
    const [title,question,tiles,answers,correct,reason]=lessons[i];
    frame(title+" · "+(i+1)+" / "+lessons.length);
    const pile=element("div","defense-choices");
    tiles.forEach(t=>pile.append(tileFace(t)));
    body.append(element("h3",null,question),pile);
    const result=element("div");
    result.setAttribute("aria-live","polite");
    const buttons=answers.map((answer,index)=>button(answer,()=>{
      results[i]=index;
      progressUI.attempt("defense",i,index===correct);
      buttons.forEach((b,j)=>{b.disabled=true;b.classList.toggle("is-correct",j===correct);});
      result.className="diagnosis-tip";
      result.append(element("strong",null,index===correct?"答对了":"可选「"+answers[correct]+"」"),p(reason));
      if (!storageSet(quizKey,JSON.stringify(results))) result.append(p("本次作答仅在本页有效。"));
      if (follow?.length) result.append(button("下一题",()=>ask(follow[0],follow.slice(1)),"primary green"));
      else if (follow) result.append(button("完成今日防守",()=>dialog.close(),"primary green"));
      else if (i+1<lessons.length) result.append(button("下一题",()=>ask(i+1),"primary green"));
    },"quiet-button defense-answer"));
    body.append(...buttons,result,button("返回防守专项",home));
  }
  if (pack) add(pack.defense||[]);
  else {
    const savedSeries=parseLocalRecord(storageGet(MATCH_SERIES_STORAGE_KEY));
    collect(savedSeries?.history,savedSeries?.status==="playing"?null:savedSeries?.currentHand?.state);
  }
  renderSaved();
  function current() {
    if (!failed) saved=Defense.merge(parseLocalRecord(storageGet(key)),saved);
    return {defense:saved,drills:results};
  }
  function refresh(data) {
    failed=false;
    saved=data.defense;
    results.splice(0,results.length,...data.drills);
    renderSaved();
  }
  return {storageFailed:()=>failed,analyzeRow:(row,item)=>analysis(row,row.actual,item),routes:row=>routePanel(row,model,row.actual),grade:row=>DecisionGrade.evaluate(row,model,scoringData),home,daily,live,response,strip,collect,capture,renderSaved,current,refresh};
}
