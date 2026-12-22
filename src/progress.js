// Local calendar days are shared with spaced repetition. No play dates are inferred from imports.
const Progress = (() => {
  const fields=["games","wins","draws","deals","net","pending","rated","hits","split","splitHits","back",
    "loss","comparable","retries","retryHits","variants","variantHits","defense","defenseHits"];
  const empty=()=>Object.fromEntries(fields.map(k=>[k,0]));
  function restore(log,day) {
    const days={};
    if (log && typeof log==="object") for (const [d,entry] of Object.entries(log)) {
      if (!Number.isInteger(+d) || +d>day || +d<=day-30 || !entry || !Array.isArray(entry.ids)) continue;
      if (!fields.every(k=>Number.isSafeInteger(entry[k]) && (k==="net" || entry[k]>=0))) continue;
      days[d]={...Object.fromEntries(fields.map(k=>[k,entry[k]])),ids:entry.ids.filter(id=>typeof id==="string")};
    }
    return days;
  }
  function totals(log,day,range) {
    const result=empty();
    for (let d=day-range+1;d<=day;d++) if (log[d]) {
      for (const k of fields) result[k]+=log[d][k];
    }
    return result;
  }
  function add(log,day,key,values) {
    const entry=log[day] ?? {...empty(),ids:[]};
    if (entry.ids.includes(key)) return false;
    entry.ids.push(key);
    for (const k of fields) entry[k]+=values[k]??0;
    log[day]=entry;
    return true;
  }
  function match(log,day,record) {
    if (!record || (!record.onlineId && !Number.isInteger(record.seed)) || !Number.isInteger(record.handIndex)) return false;
    const key=record.onlineId ? (record.assisted?"partial-":"game-")+record.onlineId :
      "game-"+[record.seed,record.handIndex,record.dealer].join("-");
    if (record.onlineId && Object.values(log).some(entry=>entry.ids.includes(key))) return false;
    const win=record.winSummary;
    const values=empty();
    values.games=1;
    values.wins=Number(win?.winner===0);
    values.draws=Number(win?.winner===0 && win.method==="draw");
    values.deals=Number(win?.method==="discard" && win.source===0);
    values.pending=Number(!!win?.scorePending);
    values.net=Number.isSafeInteger(record.handTotals?.[0]) ? record.handTotals[0] : 0;
    const rows=record.review?.decisions;
    for (const r of Array.isArray(rows)?rows:[]) {
      if (!Diagnosis.validRow(r) || r.highScore) continue;
      values.rated++;
      values.hits+=Number(r.hit);
      if (r.tags.includes("split")) {
        values.split++;
        values.splitHits+=Number(r.hit);
      }
      if (r.regressed) values.back++;
      else if (Number.isInteger(r.loss)) {
        values.comparable++;
        values.loss+=r.loss;
      }
    }
    if (record.onlineId && record.assisted) {
      if (!values.rated) return false;
      for (const k of ["games","wins","draws","deals","net","pending"]) values[k]=0;
    }
    return add(log,day,key,values);
  }
  // A short local identifier for deduplicating practice attempts, not an authentication token.
  function ref(card) {
    let n=0;
    for (const ch of MatchTraining.identity(card)) n=(Math.imul(n,31)+ch.charCodeAt(0))>>>0;
    return card.index+"-"+card.row.seq+"-"+n.toString(36);
  }
  function attempt(log,day,type,id,hit) {
    const keys={retry:["retries","retryHits"],variant:["variants","variantHits"],defense:["defense","defenseHits"]};
    const [total,correct]=keys[type];
    return add(log,day,type+"-"+id,{[total]:1,[correct]:Number(hit)});
  }

  function changes(row) {
    const counts=Mahjong.countTiles([row.jing,row.lower,...row.hand,...row.rivers.flat(),...row.melds.flat().flatMap(m=>m.tiles)]);
    const wild=[row.jing,Mahjong.nextJing(row.jing)];
    const moves=[];
    for (const t of row.legal) {
      if (t>=27 || wild.includes(t)) continue;
      for (const offset of [-1,1,-2,2]) {
        const u=t+offset;
        if (Math.floor(u/9)===Math.floor(t/9) && !wild.includes(u) && counts[u]<4) moves.push([t,u]);
      }
    }
    return moves;
  }
  function variation(source,from,to,scoringTable) {
    if (!changes(source).some(([a,b])=>a===from && b===to)) return null;
    const hand=source.hand.slice();
    hand[hand.indexOf(from)]=to;
    if (Mahjong.evaluateWin(hand,source.melds[0],source.jing).canWin) return null;
    const row={...source,hand,drawn:source.drawn==null?null:hand.at(-1),legal:[...new Set(hand)]};
    const event={type:"action",seq:row.seq,seat:0,snapshot:Diagnosis.snapshotFor(row),action:{type:"discard",tile:row.legal[0]}};
    const sample=Diagnosis.review({phase:"ended",dealer:row.dealer,events:[event]},{scoringTable}).decisions[0];
    if (!sample) return null;
    const dual=Diagnosis.replay(sample,scoringTable);
    if (!dual.table?.bestDiscards.length || dual.table.bestDiscards.length===sample.legal.length) return null;
    const best=dual.table.bestDiscards.map(o=>o.discard);
    // The comparison tile is a reference only. This synthetic hand has no historical answer.
    const actual=dual.table.discards.find(o=>!best.includes(o.discard)).discard;
    return {row:{...sample,actual,hit:false,highScore:false,variant:true},best,from,to};
  }
  async function generate(card,day,scoringTable,active=()=>true) {
    const original=Diagnosis.replay(card.row,scoringTable).table?.bestDiscards.map(o=>o.discard)??[];
    const choices=changes(card.row);
    let fallback=null;
    for (let i=0;i<Math.min(choices.length,8);i++) {
      if (i%2===0) await new Promise(resolve=>setTimeout(resolve,0));
      if (!active()) return null;
      const [from,to]=choices[(day+card.row.seq+i)%choices.length];
      const alt=variation(card.row,from,to,scoringTable);
      if (!alt) continue;
      if (!alt.best.some(t=>original.includes(t)) && original.some(t=>alt.row.legal.includes(t))) return alt;
      if (!fallback || alt.best.join()!==original.join()) fallback=alt;
    }
    return fallback;
  }
  return {restore,totals,match,attempt,ref,changes,variation,generate};
})();
