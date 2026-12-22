// Offline only. Emit public features and labels, never engine state or opponents' hands.
// node scripts/defense-samples.cjs 0 1500 > /tmp/ncmj-samples.jsonl
const {readFileSync} = require("node:fs");
const {join} = require("node:path");
const src = n => readFileSync(join(__dirname,"..","src",n+".js"),"utf8");
const {Mahjong,Match,MatchPlay} = Function(["engine","scoring","match","match-play"].map(src).join("\n")+
  ";return {Mahjong,Match,MatchPlay}")();
const start = Number(process.argv[2] || 0);
const end = Number(process.argv[3] || 1500);
const kinds = items => items.map(x=>x.tile);
for (let i=start;i<end;i++) {
  const {state:s} = MatchPlay.createMatch({seed:810000+i,dealerMode:"random"});
  const records=[];
  while (s.phase !== "ended") {
    const seat = MatchPlay.nextResponderSeat(s);
    const view = Match.viewForSeat(s,seat);
    const action = MatchPlay.chooseAction(view,process.argv[4]);
    if (action.type==="discard") {
      const hand = kinds(view.hand);
      const rivers = view.discards.map(kinds);
      const groups = view.melds.map(g=>g.map(m=>kinds(m.tiles)));
      const pub = [view.flips.upper,view.flips.lower,...rivers.flat(),...groups.flat(2)];
      const jing = view.upperJing.primary;
      const opponents=[1,2,3].map(d=>(seat+d)%4);
      const labels=opponents.map(p=>{
        // Check structural waits against known tiles from this opponent's own perspective.
        const other=kinds(s.hands[p]);
        const seen=Mahjong.countTiles([...pub,...other]);
        const waits=[];
        for (let t=0;t<34;t++) {
          if (seen[t]<4 && Mahjong.evaluateWin([...other,t],s.melds[p],jing,{method:"discard",winningTile:t}).canWin) waits.push(t);
        }
        return waits;
      });
      records.push({jing,lower:view.flips.lower,left:view.liveWallCount,hand,rivers,groups,seat,labels,played:action.tile});
    }
    if (!Match.applyAction(s,action).ok) throw Error("Invalid simulation");
  }
  console.log(JSON.stringify({id:i,records}));
  if ((i+1)%100===0) console.error(i+1);
}
