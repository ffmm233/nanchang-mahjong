// node scripts/check-calibration.cjs /tmp/nc26
const fs=require("node:fs"), path=require("node:path");
const read=n=>fs.readFileSync(path.join(__dirname,"..","src",n),"utf8");
const {F,M,R}=Function(["engine","defense-features","match-review"].map(n=>read(n+".js")).join("\n")+
  ";return {F:DefenseFeatures,M:Mahjong,R:MatchReview}")();
const model=JSON.parse(read("defense-model.json"));
const ids=new Set(), factors={}, bins={};
for(const style of ["balanced","careful","attack","basic","mixed"]){
  let observed=0,expected=0;
  const hands=fs.readFileSync(path.join(process.argv[2],style+".jsonl"),"utf8").trim().split("\n").map(line=>JSON.parse(line));
  if(hands.length!==100) throw Error("需要每种风格 100 把");
  for(const [i,{id,records}] of hands.entries()){
    if(ids.has(id)||id<1500) throw Error("重复或与训练集重叠");
    ids.add(id);
    if(i===60) factors[style]=+(observed/expected).toFixed(4);
    for(const r of records){
      const f=F.features(r);
      const wild=r.hand.some(t=>t===r.jing||t===M.nextJing(r.jing));
      const stage=i<60?null:R.computeShanten(r.hand,r.groups[r.seat],r.jing);
      for(const o of f.tiles){
        const y=Number(r.labels.some(a=>a.includes(o.tile)));
        const p=F.predict(model.risk.tree,o.values).rate;
        if(i<60){observed+=y;expected+=p;continue;}
        const q=Math.min(1,p*factors[style]);
        for(const key of [style,"全部",r.left<=24?"末段":"前中段",wild?"有精":"无精",stage<=0?"可听":stage===1?"一向":"多向"]){
          const b=bins[key]??=[0,0,0,0,0];
          b[0]++;b[1]+=(p-y)**2;b[2]+=(q-y)**2;b[3]+=p-y;b[4]+=q-y;
        }
      }
    }
  }
}
console.log(factors);
for(const [label,[n,...s]] of Object.entries(bins)) console.log("|",label,"|",n,"|",s.map(x=>(x/n).toFixed(5)).join(" | "),"|");
// Independent confirmation after selecting only early basic tables.
let n=0,a=0,b=0;
for(const line of fs.readFileSync(path.join(process.argv[2],"confirm.jsonl"),"utf8").trim().split("\n")){
  const {id,records}=JSON.parse(line);
  if(ids.has(id)||id<2500) throw Error("验证集重叠");
  ids.add(id);
  for(const r of records) for(const o of F.features(r).tiles){
    const y=Number(r.labels.some(a=>a.includes(o.tile)));
    const p=F.predict(model.risk.tree,o.values).rate;
    const q=F.calibrate(p,"basic",r.left);
    a+=(p-y)**2;b+=(q-y)**2;n++;
  }
}
if(ids.size!==600) throw Error("验证牌局不足");
console.log("独立入门桌",n,a/n,b/n);
