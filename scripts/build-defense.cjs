// Fit two small frequency trees. Split by whole hands, never by turn or seat.
const fs = require("node:fs");
const path = require("node:path");
const dir = path.join(__dirname,"..","src");
const source = name => fs.readFileSync(path.join(dir,name+".js"),"utf8");
const F = Function(source("engine")+"\n"+source("defense-features")+";return DefenseFeatures")();
const rows = {ready:[[],[]],risk:[[],[]]};
const ids = new Set();
for (const name of process.argv.slice(2)) {
  for (const line of fs.readFileSync(name,"utf8").trim().split("\n")) {
    const {id,records}=JSON.parse(line);
    if (ids.has(id) || !(id>=0 && id<1500)) throw Error("Unexpected simulation ID");
    ids.add(id);
    const bucket = Number(id>=1200);
    for (const r of records) {
      const f=F.features(r);
      f.ready.forEach((x,i)=>rows.ready[bucket].push({x,y:Number(r.labels[i].length>0)}));
      for (const o of f.tiles) {
        rows.risk[bucket].push({x:o.values,y:Number(r.labels.some(w=>w.includes(o.tile))),played:r.played===o.tile});
      }
    }
  }
}
if (ids.size!==1500) throw Error("Expected 1500 hands");
function fit(rows,min,depth) {
  const total=rows.reduce((n,r)=>n+r.y,0);
  const count=rows.length;
  let gain=0, split;
  if (depth && count>=min*2) {
    for (let i=0;i<rows[0].x.length;i++) {
      const bins=new Map();
      for (const r of rows) {
        const v=r.x[i];
        if (!bins.has(v)) bins.set(v,[0,0]);
        const b=bins.get(v);
        b[0]+=r.y; b[1]++;
      }
      let n=0,hits=0;
      for (const v of [...bins.keys()].sort((a,b)=>a-b)) {
        const b=bins.get(v);
        hits+=b[0]; n+=b[1];
        if (n<min || count-n<min) continue;
        const delta=hits*hits/n+(total-hits)**2/(count-n)-total*total/count;
        if (delta>gain) { gain=delta; split=[i,v]; }
      }
    }
  }
  if (gain<0.5) return [total,count];
  const [i,v]=split;
  return [i,v,fit(rows.filter(r=>r.x[i]<=v),min,depth-1),fit(rows.filter(r=>r.x[i]>v),min,depth-1)];
}
function evaluate(rows,tree,mean) {
  const bins = new Map();
  let sum=0,base=0,events=0,pred=0,warn=0,miss=0;
  for (const {x,y} of rows) {
    const p=F.predict(tree,x).rate;
    base+=(y-mean)**2; sum+=(y-p)**2; events+=y; pred+=p;
    if (p>=2*mean) {warn++;miss+=1-y;}
    const id=Math.floor(p*10);
    if (!bins.has(id)) bins.set(id,[0,0,0]);
    const b=bins.get(id);
    b[0]+=p; b[1]+=y; b[2]++;
  }
  const n=rows.length;
  const ece=[...bins.values()].reduce((s,[a,b])=>s+Math.abs(a-b),0)/n;
  return {n,events,mean:events/n,predicted:pred/n,brier:sum/n,baseline:base/n,ece,warn,miss};
}
const result={train:1200,validation:300};
for (const [key,[train,test]] of Object.entries(rows)) {
  const tree=fit(train,key==="ready"?420:900,key==="ready"?6:8);
  const mean=train.reduce((sum,r)=>sum+r.y,0)/train.length;
  const validation=evaluate(test,tree,mean);
  result[key]={tree,mean,validation};
  if(key==="risk")result[key].played=evaluate(test.filter(r=>r.played),tree,mean);
  console.log(key,validation,result[key].played||"");
  if (validation.brier>=validation.baseline) throw Error("No improvement over base rate");
}
fs.writeFileSync(path.join(dir,"defense-model.json"),JSON.stringify(result)+"\n");
