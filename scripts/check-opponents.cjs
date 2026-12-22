// Rotate all four profiles through each seat on identical openings.
const {readFileSync}=require("node:fs");
const assert=require("node:assert/strict");
const read=p=>readFileSync(p,"utf8");
const table=JSON.parse(/id="scoring-data">([^<]+)<\/script>/.exec(read("dist/index.html"))[1]);
const {M,P}=Function(["engine","scoring","match","match-play"].map(n=>read("src/"+n+".js")).join("\n")+";return {M:Match,P:MatchPlay}")();
const types=["basic","balanced","attack","careful"];
const count=Number(process.argv[2]||50);
const data=Object.fromEntries(types.map(t=>[t,{wins:0,deals:0,claims:0,opportunities:0,samples:0,lower:0,higher:0,ms:[]}]));
for(let seed=0;seed<count;seed++) {
  for(let r=0;r<4;r++) {
    const t=s=>types[(s+r)%4];
    const {state}=P.createMatch({seed,dealer:seed%4,scoringTable:table});
    let n=0;
    while(state.phase!=="ended") {
      assert(++n<800);
      const seat=P.nextResponderSeat(state);
      const v=M.viewForSeat(state,seat);
      const d=data[t(seat)];
      const start=performance.now();
      const a=P.chooseAction(v,t(seat));
      d.ms.push(performance.now()-start);
      if(v.legalActions.some(o=>["pong","chi"].includes(o.type))) d.opportunities++;
      if(["pong","chi"].includes(a.type)) d.claims++;
      if(t(seat)==="careful" && a.type==="discard") {
        const other=P.chooseAction(v);
        if(other.type==="discard" && other.tile!==a.tile) {
          function canWin(tile) {
            const sim=structuredClone(state);
            const discard=v.legalActions.find(o=>o.type==="discard" && o.tile===tile);
            assert(M.applyAction(sim,discard).ok);
            return [0,1,2,3].some(i=>i!==seat && M.legalActions(sim,i).some(o=>o.type==="hu"));
          }
          const diff=Number(canWin(a.tile))-Number(canWin(other.tile));
          d.samples++;
          if(diff>0)d.higher++;
          if(diff<0)d.lower++;
        }
      }
      assert(M.applyAction(state,a).ok);
      assert(M.auditTiles(state).ok);
    }
    if(state.endResult.type==="hu") {
      data[t(state.endResult.winner)].wins++;
      if(state.endResult.method==="discard")data[t(state.endResult.source)].deals++;
    }
  }
}
for (const [name,{ms,...stats}] of Object.entries(data)) {
  ms.sort((a,b)=>a-b);
  console.log(name,{...stats,n:count*4,actions:ms.length,p95:ms[Math.floor(ms.length*.95)].toFixed(2)});
}
