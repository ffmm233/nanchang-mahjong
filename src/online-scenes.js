// Presentation only. Each scene uses the same payments as the room ledger.
function jingScenes(jing,transfers,part) {
  const scenes=[];
  const add=(title,caption,pairs,payments,duration=2500)=>{
    const received=[0,0,0,0],paid=[0,0,0,0];
    for (const t of payments) {
      paid[t.from]+=t.points;
      received[t.to]+=t.points;
    }
    const delta=received.map((value,i)=>value-paid[i]);
    scenes.push({title,caption,pairs,payments,received,paid,delta,duration});
  };
  if (part!=="closing") {
    if (jing.deal) {
      add("砌牌","",[],[],jing.deal.duration);
      scenes[0].deal=jing.deal;
    }
    add("翻精","先翻上精，再翻下精",[["翻上精",jing.upper],["翻下精",jing.lower]],[],2300);
    if (jing.previous) add("回头一笑","按本把起手牌结算上把的上精",[["上把上精",jing.previous]],
      transfers.filter(t=>t.stage==="lookback"));
    add("下精给分","起手结算",[["下精",jing.lower]],transfers.filter(t=>t.stage==="opening"));
    for (const scene of scenes) scene.opening=true;
  }
  const copy=transfers.filter(t=>t.stage==="play");
  if (!part && copy.length) add("抄庄给分","庄家向三家给分",[],copy,2000);
  if (part!=="opening") {
    const closing=transfers.filter(t=>t.stage==="closing");
    const win=closing.filter(t=>!t.reason.startsWith("上精"));
    if (win.length) add("胡牌给分",win[0].reason,[],win,2000);
    add("上精给分","终局结算",[["上精",jing.upper]],closing.filter(t=>t.reason.startsWith("上精")));
  }
  return scenes;
}

function createJingPlayer(portrait) {
  const screen=element("dialog","jing-screen");
  screen.setAttribute("aria-label","翻精与给分");
  document.body.append(screen);
  const reduced=matchMedia("(prefers-reduced-motion: reduce)");
  let timer;
  function stop() {
    clearTimeout(timer);
    if (screen.open) screen.close();
    screen.replaceChildren();
    screen.classList.remove("opening-phase");
  }

  function pairBox(title,pair,index,flip) {
    const box=element("div","jing-pair");
    box.append(element("strong",null,title));
    for (const [n,tile] of [pair.primary,pair.secondary].entries()) {
      const slot=element("div","jing-slot");
      const card=element("div","jing-card"+(flip?" flipping":""));
      card.style.setProperty("--delay",(index*660+n*230)+"ms");
      card.append(element("i","jing-back"),tileFace(tile,{size:"mini"}));
      slot.append(card,element("small",null,n?"副精":"正精"));
      box.append(slot);
    }
    return box;
  }
  function fly(stage,players,payments) {
    const rect=stage.getBoundingClientRect();
    const points=players.map(node=>{
      const r=node.getBoundingClientRect();
      return [r.left+r.width/2-rect.left,r.top+r.height/2-rect.top];
    });
    payments.forEach((t,i)=>{
      const [x,y]=points[t.from], [u,v]=points[t.to];
      const coin=element("span","jing-coin",t.points);
      coin.setAttribute("aria-hidden","true");
      stage.append(coin);
      const pose=(x,y,s)=>"translate("+x+"px,"+y+"px) translate(-50%,-50%) scale("+s+")";
      coin.animate([
        {transform:pose(x,y,.45),opacity:0},
        {transform:pose(x*.8+u*.2,y*.8+v*.2,1),opacity:1,offset:.18},
        {transform:pose((x+u)/2+(y-v)*.12,(y+v)/2+(u-x)*.12,1.17),opacity:1},
        {transform:pose(u,v,.6),opacity:0}
      ],{delay:320+i*54,duration:780,easing:"ease-in-out",fill:"both"});
    });
  }
  function play(context,scenes,elapsed=0,onSkip) {
    stop();
    if (elapsed>=scenes.reduce((sum,x)=>sum+x.duration,0)) return;
    const {seat,players}=context;
    const skip=element("button","quiet-button","跳过");
    skip.onclick=()=>{stop();onSkip?.();};
    screen.oncancel=skip.onclick;
    const stage=element("div","jing-stage");
    const rack=element("div","deal-hand");
    const tiles=[...(context.board?.hand || context.initialHand || [])];
    const extra=tiles.length===14?tiles.pop():null;
    tiles.sort((x,y)=>x-y);
    if (extra!=null) tiles.push(extra);
    for (const t of tiles) rack.append(tileFace(t,{size:"mini"}));
    if (extra!=null) rack.lastChild.classList.add("extra");
    screen.append(stage,rack,skip);
    screen.showModal();
    // Keep later scenes aligned after a background tab resumes.
    const started=performance.now()-elapsed;
    function step(index,late=0) {
      if (index===scenes.length) return stop();
      const scene=scenes[index];
      if (late>=scene.duration) return step(index+1,late-scene.duration);
      const opening=!!(tiles.length && scene.opening);
      screen.classList.toggle("opening-phase",opening);
      stage.classList.toggle("dealing",!!scene.deal);
      rack.hidden=!opening;
      if (opening && scene.pairs.length===1) {
        const pair=scene.pairs[0][1];
        tiles.forEach((t,i)=>rack.children[i].classList.toggle("counted",t===pair.primary || t===pair.secondary));
      }
      if (scene.deal) {
        dealAnimation(stage,rack,scene.deal,seat,late,reduced.matches);
      } else renderScore(scene,late);
      const end=scenes.slice(0,index+1).reduce((ms,x)=>ms+x.duration,0);
      timer=setTimeout(()=>step(index+1,Math.max(0,performance.now()-started-end)),Math.max(0,started+end-performance.now()));
    }
    function renderScore(scene,late) {
      const flip=scene.pairs.length===2;
      const title=element("h2",null,scene.title);
      const core=element("div","jing-core");
      const pairs=element("div","jing-pairs");
      scene.pairs.forEach(([name,pair],n)=>pairs.append(pairBox(name,pair,n,flip)));
      if (!scene.pairs.length) pairs.append(element("b","jing-hu",scene.payments[0]?.stage==="play"?"庄":"胡"));
      core.append(title,pairs,element("span","jing-caption",scene.caption));
      if (!flip) {
        const amounts=scene.payments.length
          ? "你收 "+scene.received[seat]+" 分 · 付 "+scene.paid[seat]+" 分"
          : "四家均无精分";
        core.append(element("div","jing-receipt",amounts));
      }
      stage.replaceChildren(core);
      stage.classList.toggle("is-flip",flip);
      if (!flip) {
        const badges=players.map((p,i)=>{
          const badge=element("div","jing-player pos-"+((i-seat+4)%4));
          const name=i===seat?"你":p.bot?MatchPlay.styles[p.bot]+"人机":p.name;
          const delta=scene.delta[i];
          const change=element("b",delta>0?"gain":delta<0?"loss":"even",(delta>0?"+":"")+delta);
          const income=scene.payments.find(t=>t.to===i);
          badge.append(portrait(i),element("strong",null,name),change);
          if (income && /冲关|霸王/.test(income.reason)) {
            badge.append(element("small",null,income.reason.match(/霸王冲关|霸王精|冲关/)[0]));
          }
          stage.append(badge);
          return badge;
        });
        if (!reduced.matches) fly(stage,badges,scene.payments);
      }
      if (late) for (const effect of stage.getAnimations({subtree:true})) effect.currentTime=late;
    }
    step(0,Math.max(0,elapsed));
  }
  return {play,stop};
}

// Coordinates are relative to the viewer, with their own wall along the bottom.
function dealAnimation(stage,rack,deal,seat,elapsed,reduced) {
  const mat=element("div","deal-mat");
  stage.replaceChildren(mat);
  const relation=i=>(i-seat+4)%4;
  const who=i=>["你","下家","对家","上家"][relation(i)];
  function animate(node,frames,delay,duration,fill="both") {
    const effect=node.animate(frames,{duration:reduced?1:duration,delay,fill,easing:"ease-out"});
    effect.currentTime=elapsed;
  }
  function point(side,x,y) {
    return [[x,y],[y,-x],[-x,-y],[-y,x]][side];
  }
  function pose([x,y],side,scale=1) {
    return "translate(-50%,-50%) translate("+x+"cqmin,"+y+"cqmin) rotate("+(-90*side)+"deg) scale("+scale+")";
  }
  const stacks=[];
  for (let i=0;i<68;i++) {
    const side=relation(Math.floor(i/17)), col=i%17;
    const pos=point(side,(col-8)*3.22,30);
    const node=element("i","deal-stack");
    const top=element("i","deal-top");
    node.append(top);
    mat.append(node);
    const target=pose(pos,side);
    animate(node,[{transform:pose(point(side,(col-8)*2,12),side,.7),opacity:0},
      {transform:target,opacity:1}],col*22,280);
    stacks.push({node,top,pos,side});
  }
  const {dealer,dice,secondRoller,startStack}=deal;
  for (let i=0;i<4;i++) {
    const side=relation(i);
    const label=element("span","deal-seat side-"+side+(i===dealer?" dealer":""),who(i)+(i===dealer?" · 庄":""));
    mat.append(label);
  }
  function caption(text,from,to,roll) {
    const scene=element("div","deal-step");
    scene.append(element("h2",null,text));
    if (roll) {
      const pair=element("div","deal-dice");
      for (const [i,value] of (roll.dice || []).entries()) {
        const die=element("div","deal-die value-"+value);
        const pips=[[],[4],[0,8],[0,4,8],[0,2,6,8],[0,2,4,6,8],[0,2,3,5,6,8]][value];
        for (const dot of pips) {
          const pip=element("i");
          pip.style.gridArea=(Math.floor(dot/3)+1)+" / "+(dot%3+1);
          die.append(pip);
        }
        pair.append(die);
        const sign=i?1:-1;
        animate(die,[{transform:"translate("+sign*9+"cqmin,-8cqmin) rotate("+sign*240+"deg) scale(.68)"},
          {transform:"translateY(1cqmin) rotate("+sign*55+"deg)",offset:.55},
          {transform:"translateY(-1.6cqmin) rotate("+sign*16+"deg)",offset:.75},
          {transform:"rotate("+sign*6+"deg)"}],from,430);
      }
      scene.append(pair,element("strong",null,roll.sum+" 点"));
      animate(scene.lastChild,[{opacity:0},{opacity:1}],from+310,100);
    }
    mat.append(scene);
    scene.animate([{opacity:1},{opacity:1}],{delay:from,duration:to-from}).currentTime=elapsed;
  }
  caption("砌牌",0,650);
  caption(who(dealer)+"掷骰",650,1550,dice.first);
  caption(who(secondRoller)+"再掷",1550,2450,dice.second);
  caption("发牌",2450,3980);
  caption("起手牌",3980,4650);
  caption("翻精骰",4650,deal.duration,dice.flip);
  // Three four-tile passes, one tile each, then the dealer's extra tile.
  for (let n=0;n<53;n++) {
    const batch=n<48?Math.floor(n/4):12+n-48;
    const player=(dealer+batch)%4,side=relation(player);
    const index=n<48?Math.floor(n/16)*4+n%4:n===52?13:12;
    const stack=stacks[(startStack+Math.floor(n/2))%68];
    const at=2450+batch*78+(n<48?n%4*12:0);
    const tile=element("i","deal-piece");
    mat.append(tile);
    const end=point(side,(index-(player===dealer?6.5:6))*4.25,40);
    animate(n%2?stack.node:stack.top,[{opacity:1},{opacity:0}],at,1,"forwards");
    animate(tile,[{opacity:0,transform:pose(stack.pos,stack.side)},
      {opacity:1,offset:.1},{opacity:1,transform:pose(end,side,1.3)}],at,195);
    if (!side) animate(tile,[{opacity:1},{opacity:0}],3970,140,"forwards");
  }
  animate(rack,[{opacity:0,transform:"translateY(24px)"},{opacity:1,transform:"none"}],3980,240);
}
