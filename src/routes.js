// A simulated public position. Scores and round context below are teaching assumptions.
const Routes = (() => {
  function exercise(i) {
    const hand=[14,24,29,29,2,16,24,1,22,15,2];
    return {
      hand, rivers:[[26,12,9,32,15],[27,26,14,14],[28,28,17,8,8,20],[8,33,21,32,26]],
      melds:[[{kind:"chi",tiles:[1,2,3]}],[],[{kind:"pong",tiles:[7,7,7]}],[]],
      jing:22, lower:27, left:i===3?4:29, legal:[...new Set(hand)], dealer:1, mode:"tenpai",
      margin:[30,-30,null,null][i],
    };
  }
  function compare(row,model,table) {
    const scan=Defense.compare(row,Defense.assess(row,model),table);
    const picks=scan.options.filter(o=>o.draw?.points!=null).sort((a,b)=>b.draw.points-a.draw.points);
    const ready=scan.options.filter(o=>o.draw);
    const options=[
      ["牌效优先",scan.attack],["保听降险",ready[0]],["下一摸平均胡分优先",picks[0]],
      ["风险优先",scan.low],["拆听降险",ready.length?scan.options.find(o=>!o.draw && o.rate<scan.attack.rate):null],
    ].filter(([,o])=>o);
    return {scan,options};
  }
  function advice(row,scan) {
    const gap=scan.attack.rate-scan.low.rate;
    if(gap<.02) return "牌效最佳与最低风险相差不足 2 个百分点，先保留进张，别把小差距当成安全保证。";
    if(row.left<=4) return "剩余摸牌机会很少，自己未必还能摸牌。优先比较保听降险与拆听的代价。";
    if(row.margin==null) return "分差未知，先比较保听与降险，不能假设自己领先。";
    return row.margin>0?"末局领先时可优先减少放炮风险，若保听仍贵，可以考虑拆听。":
      "末局落后时需要争取胡分，优先比较听口和平均胡分，兼顾放炮风险。";
  }
  return {exercise,compare,advice};
})();

function routePanel(row,model,chosen,training=false) {
  const box=element("div","school-row");
  const {scan,options}=Routes.compare(row,model,scoringData);
  const picked=scan.options.find(o=>o.tile===chosen);
  if(!picked) return element("p",null,"记录缺少合法舍牌，无法比较。");
  box.append(element("strong",null,training?"策略与舍牌对照":"原局记录 · 打"+labels[chosen]),
    element("p","small-print","以下为规则推演，非真人高手点评。风险按均衡电脑牌型估算，胡分仅计下一摸自摸贡献，未计后续净收益。"));
  const lines=new Map();
  for(const [label,o] of [[training?"你选":"原选",picked],...options]){
    if(!lines.has(o)) lines.set(o,[]);
    lines.get(o).push(label);
  }
  for(const [o,tags] of lines){
    const distance=MatchReview.computeShanten(SplitCoach.after(row.hand,o.tile),row.melds[0],row.jing);
    const line=element("details","all-discards");
    line.append(element("summary",null,tags.join(" / ")+" · 打"+labels[o.tile]+" · "+formatShantenStage(distance)),
      element("p",null,scan.unit+"最多 "+o.total+" 张，牌型风险约 "+(100*o.rate).toFixed(1)+"%。"+
        (o.draw?.points!=null?"下一摸平均胡分 "+o.draw.points.toFixed(2)+"。":"暂无可比的下一摸胡分。")),
      splitPanel(row,o.tile));
    box.append(line);
  }
  box.append(element("p",null,Routes.advice(row,scan)));
  return box;
}

function conversionLesson(host,model,button,back,i=0) {
  const row=Routes.exercise(i);
  const title=["末局领先","末局落后","分差未知","临近流局"][i];
  const desc=row.margin==null?"未记录分差":(row.margin>0?"领先":"落后")+"最近对手 30 分";
  host.replaceChildren(element("h3",null,"攻守转换 "+(i+1)+" / 4 · "+title),
    element("p",null,"模拟末局 · "+desc+" · 庄家"+MATCH_SEAT_NAMES[row.dealer]+" · 可摸 "+row.left+" 张"),
    element("p",null,"正精5条，副精6条，下翻东。前两题只换分差，后两题只换可摸张数，牌河保持不变作对照。"));
  row.rivers.forEach((river,j)=>host.append(element("p","small-print",MATCH_SEAT_NAMES[j]+" · "+
    row.melds[j].map(m=>(m.kind==="chi"?"吃":"碰")+m.tiles.map(t=>labels[t]).join("")).join(" ")+" 河 "+river.map(t=>labels[t]).join(" "))));
  const strategy=element("select","school-search");
  strategy.setAttribute("aria-label","先选策略");
  for(const name of ["先选策略","进攻","保听降险","防守"]) strategy.add(new Option(name));
  const hand=element("div","school-tiles");
  let choice;
  const submit=button("确认策略和舍牌",()=>{
    submit.disabled=strategy.disabled=true;
    for(const b of hand.children) b.disabled=true;
    const {scan,options}=Routes.compare(row,model,scoringData);
    const target=[null,scan.attack,options.find(([label])=>label==="保听降险")?.[1],scan.low][strategy.selectedIndex];
    const picked=scan.options.find(o=>o.tile===choice);
    const aligned=strategy.selectedIndex===1?picked.best:target && picked.rate===target.rate && (strategy.selectedIndex!==2||!!picked.draw);
    host.append(element("p","diagnosis-tip",aligned?"所选舍牌符合你的策略。":"按你的策略，也可比较打"+labels[target.tile]+"。"),
      routePanel(row,model,choice,true),element("p",null,"筋线只能排除部分两面，壁牌只限制用尽牌的组合。熟张曾经通过，换巡仍可能放炮。"),
      button(i===3?"重新练习":"下一局面",()=>conversionLesson(host,model,button,back,(i+1)%4),"primary green"));
  },"primary green");
  const update=()=>submit.disabled=choice==null||!strategy.selectedIndex;
  strategy.onchange=update;
  for(const t of row.hand.slice().sort((a,b)=>a-b)){
    const b=tileFace(t,{button:true});
    b.onclick=()=>{
      choice=t;
      for(const tile of hand.children) tile.setAttribute("aria-pressed",String(tile===b));
      submit.textContent="确认打"+labels[t];
      update();
    };
    hand.append(b);
  }
  update();
  host.append(strategy,hand,submit,button("返回防守专项",back));
  host.closest("dialog").scrollTop=0;
}
