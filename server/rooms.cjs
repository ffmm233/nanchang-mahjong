const { randomBytes, randomInt } = require("node:crypto");
const { readFileSync } = require("node:fs");
const { runInNewContext } = require("node:vm");
const read = file => readFileSync(__dirname + "/../" + file, "utf8");
const html = read("dist/index.html");
const scoringTable = JSON.parse(/id="scoring-data">([^<]+)/.exec(html)[1]);
const { Match, MatchPlay } = runInNewContext(
  ["engine","scoring","match","match-play"].map(n => read("src/"+n+".js")).join("\n")
  + "\n({Match,MatchPlay})"
);
const token = () => randomBytes(24).toString("hex");
const seats = [0,1,2,3];
const offline = 6000, grace = 30000, expiry = 1800000;
const online = (p, now) => p.bot || now - p.seen < offline;
class RoomError extends Error {}
function check(valid, reason) {
  if (!valid) throw new RoomError(reason);
}

function deal() {
  const wall = Array.from({length:136}, (_,i) => i % 34);
  for (let i=135; i>0; i--) {
    const j = randomInt(i+1);
    [wall[i],wall[j]] = [wall[j],wall[i]];
  }
  return {wall, seed:randomInt(2**32)};
}

function player(name, now) {
  check(typeof name === "string" && name.trim() && name.length <= 16, "请输入昵称，最多 16 个字符");
  return {name:name.trim(), seen:now, ready:false, auto:false, key:token(), connection:token()};
}

// During play only the owner sees their concealed tiles, including concealed kongs.
function visible(state, seat) {
  const v = Match.viewForSeat(state,seat);
  v.melds = v.melds.map((list,i) => list.map(m =>
    ({kind:m.kind, tiles:i!==seat && m.kind==="an_kong" ? [] : m.tiles})));
  return v;
}
const kinds = tiles => tiles.map(t => t.tile);
const move = a => ({type:a.type,tile:a.tile,useTiles:a.useTiles,method:a.method});
function board(v) {
  return {
    turnSource:v.phase==="turn" ? v.turnSource : null,
    hand:kinds(v.hand), counts:v.handCounts, rivers:v.discards.map(kinds),
    melds:v.melds.map(list=>list.map(m=>({kind:m.kind,tiles:kinds(m.tiles)}))),
    left:v.liveWallCount, active:v.activeSeat, pending:v.pending && {from:v.pending.fromSeat,tile:v.pending.tile},
    upper:v.upperJing, lower:v.lowerJing, actions:v.legalActions.map(move),
  };
}

function personal(record, seat) {
  const {events,initial,...summary} = record;
  return {...summary,initialHand:initial[seat],events:events.flatMap(e=>{
    if (e.seat===seat) return [e];
    if (e.type==="pass" || (e.type==="hu" && e.seat!==record.win?.winner)) return [];
    const {hand,options,position,...pub}=e;
    if (e.type==="an_kong") delete pub.tile;
    return [pub];
  })};
}

function schedule(r, now) {
  const state = r.series.currentHand.state;
  r.window = r.series.handIndex+"-"+state.windowId;
  r.deadline = now + (state.phase==="turn" ? 30000 : 10000);
  r.botAt = now+650;
  if (state.turnSource==="opening" && state.phase==="turn") {
    // Reserve the intro before the first turn, including when a bot deals.
    const {dealer,dice,secondRoller,startStack}=state.opening;
    r.deal={dealer,dice,secondRoller,startStack,duration:5700};
    r.skipped=new Set();
    r.introEnd=now+r.deal.duration+(r.series.prevUpperJing?7300:4800);
    r.deadline=r.introEnd+30000;
    r.botAt=r.introEnd+650;
  } else r.introEnd=null;
}

function play(r, v, action, now) {
  const s=r.series, h=s.currentHand, p=r.players[v.seat];
  // Multiple seats can decide on the same discard. Keep their shared deadline
  // even when the engine increments its internal counter after one reply.
  const pending=h.state.pending, tier=pending?.priorityTier;
  const result=Match.applyAction(h.state,action);
  check(result.ok,"操作已失效，请刷新牌面");
  // This additional context travels only in the acting player's settled replay.
  let position;
  if (!p.bot && !p.auto) {
    const {rivers,melds,left,upper,lower,pending}=board(v);
    position={rivers,melds,left,upper,lower,pending,phase:v.phase,turnSource:v.turnSource};
  }
  r.events.push({position,...move(action),seat:v.seat,by:p.bot?"人机":p.auto?"托管":"真人",
    hand:kinds(v.hand),options:v.legalActions.map(move)});
  MatchPlay.syncSeriesCopyDealer(s,scoringTable);
  if (h.state.phase!=="ended") {
    if (pending && h.state.pending===pending && pending.priorityTier===tier) return;
    return schedule(r,now);
  }
  const resultScore=MatchPlay.finishSeriesHand(s,scoringTable);
  if (!resultScore.ok) throw Error("结算失败");
  r.endedAt=now;
  const a=resultScore.record;
  // Only the final layout is shared. Keep the winning tile in winSummary
  // and remove exactly its physical copy from the winner's remaining tiles.
  const reveal=seats.map(i=>({
    concealed:kinds(h.state.hands[i].filter(t=>i!==a.winSummary?.winner || t.id!==h.state.endResult.winningTile?.id)).sort((x,y)=>x-y),
    melds:h.state.melds[i].map(m=>({kind:m.kind,tiles:kinds(m.tiles)}))
  }));
  const jing={deal:r.deal,upper:a.upperJing,lower:a.lowerJing,previous:a.prevUpperJing};
  r.records.push({jing,initial:h.state.opening.hands.map(kinds),reveal,index:a.handIndex, dealer:a.dealer, win:a.winSummary, reason:a.nextDealerReason,
    net:a.handTotals, totals:a.cumulativeTotalsAfter, events:r.events,
    transfers:[...h.openingSettlement.transfers,...h.copyDealerTransfers,...h.closingSettlement.transfers]});
  r.events=[];
}

function tick(r,now) {
  if (!r.series) {
    for (const i of seats) {
      const p=r.players[i];
      if (p && !online(p,now)) {
        p.ready=false;
        if (i && now-p.seen>=expiry) r.players[i]=null;
      }
    }
    return;
  }
  if (r.series.status!=="playing") return;
  if (!r.players.some(p=>!p.bot && online(p,now))) {
    r.paused ??= now;
    return;
  }
  if (r.paused!=null) {
    r.deadline+=now-r.paused;
    r.paused=null;
  }
  const state=r.series.currentHand.state;
  for (const i of seats) {
    const p=r.players[i];
    if (!p.bot && now-p.seen>=grace) p.auto=true;
    const due=p.bot || p.auto ? r.botAt : Math.max(r.deadline,online(p,now)?0:p.seen+grace);
    if (now<due) continue;
    if (!Match.legalActions(state,i).length) continue;
    if (!p.bot) p.auto=true;
    const v=visible(state,i);
    play(r,v,MatchPlay.chooseAction(v,p.bot || "balanced"),now);
    break;
  }
}

function snapshot(r,seat,now,from) {
  const s=r.series, h=s?.currentHand;
  const playing=s?.status==="playing";
  return {
    id:r.id,code:r.code,mode:r.mode,seat,now,status:s?.status || "lobby",
    players:r.players.map(p=>p && ({name:p.name,bot:p.bot,ready:p.ready,auto:p.auto,
      online:online(p,now), takeover:!online(p,now)?p.seen+grace:null})),
    progress:s && MatchPlay.getSeriesProgress(s),totals:s?.totals,
    window:r.window,deadline:playing?r.deadline:null,
    endedAt:playing?null:r.endedAt??null,
    intro:playing && r.introEnd && now<r.introEnd ? {
      until:r.introEnd,deal:r.deal,previous:s.prevUpperJing,transfers:h.openingSettlement.transfers
    } : null,
    board:playing?board(visible(h.state,seat)):null,
    records:r.records.slice(Number.isSafeInteger(from)&&from>0?from:0).map(a=>personal(a,seat)),
    count:r.records.length
  };
}

function rooms({newDeal=deal, number=()=>randomInt(1000000)}={}) {
  const active=new Map(), closed=new Map();
  function close(code,now) {
    active.delete(code);
    closed.set(code,now+expiry);
  }
  function sweep(now=Date.now()) {
    for (const [code,until] of closed) if (now>=until) closed.delete(code);
    for (const [code,r] of active) {
      const absent=p=>!p || p.bot || now-p.seen>=expiry;
      if (r.series?r.players.every(absent):absent(r.players[0])) close(code,now);
      else tick(r,now);
    }
  }
  function request(q,now=Date.now()) {
    const {op,code}=q;
    if (op==="create") {
      check(active.size<100 && closed.size<10000,"房间繁忙，请稍后重试");
      check(["single","one_circle","four_circles"].includes(q.mode),"请选择局数");
      let n=number();
      while (active.has(String(n).padStart(6,"0")) || closed.has(String(n).padStart(6,"0"))) n=(n+1)%1000000;
      const code=String(n).padStart(6,"0"), p=player(q.name,now);
      const r={id:token(),code,mode:q.mode,players:[p,null,null,null],records:[],events:[]};
      active.set(code,r);
      return {...snapshot(r,0,now),key:p.key,connection:p.connection};
    }
    const r=active.get(code);
    check(r,closed.has(code)?"房间已解散或过期":"房间不存在");
    const ps=r.players;
    if (op==="join") {
      check(!r.series,"房间已开局");
      const i=ps.indexOf(null);
      check(i>=0,"房间已满");
      const p=player(q.name,now);
      ps[i]=p;
      return {...snapshot(r,i,now),key:p.key,connection:p.connection};
    }
    const seat=ps.findIndex(p=>p?.key && p.key===q.key);
    check(seat>=0,"座位凭证失效");
    const p=ps[seat];
    if (op==="resume") p.connection=token();
    check(op==="resume" || p.connection===q.connection,"连接已被替换");
    const returning=!online(p,now);
    tick(r,now);
    p.seen=now;
    if (r.paused!=null) tick(r,now);
    if (returning && !p.auto && r.series?.status==="playing" && Match.legalActions(r.series.currentHand.state,seat).length)
      r.deadline=Math.max(r.deadline,now+5000);
    if (op==="resume") return {...snapshot(r,seat,now),connection:p.connection};
    if (op==="skipIntro") {
      if (r.series?.status==="playing" && q.window===r.window && now<r.introEnd) {
        r.skipped.add(seat);
        if (ps.every((p,i)=>p.bot || p.auto || r.skipped.has(i))) {
          r.introEnd=now;
          r.deadline=now+30000;
          r.botAt=now+650;
        }
      }
    } else if (op==="take") {
      check(p.auto,"当前由本人操作");
      p.auto=false;
      if (r.series?.status==="playing" && Match.legalActions(r.series.currentHand.state,seat).length)
        r.deadline=Math.max(r.deadline,now+5000);
    } else if (op==="act") {
      check(!p.auto && r.series?.status==="playing" && q.window===r.window,"操作已过期");
      const v=visible(r.series.currentHand.state,seat);
      check(Number.isInteger(q.index) && v.legalActions[q.index],"无效操作");
      play(r,v,v.legalActions[q.index],now);
    } else if (op==="next") {
      check(r.series?.status==="hand_ended" && q.hand===r.series.handIndex,"本把已切换或尚未结束");
      MatchPlay.startNextSeriesHand(r.series,{...newDeal(),scoringTable});
      schedule(r,now);
    } else if (op!=="sync") {
      check(!r.series,"房间已开局");
      if (op==="leave") {
        if (!seat) close(code,now);
        else ps[seat]=null;
        return {left:true};
      }
      if (op==="ready") p.ready=q.ready===true;
      else {
        check(seat===0,"仅房主可操作");
        if (op==="bot") {
          const i=q.target;
          check([1,2,3].includes(i) && (!ps[i] || ps[i].bot),"不能替换真人");
          check([null,"basic","balanced","attack","careful"].includes(q.style),"无效风格");
          ps[i]=q.style?{name:"人机",bot:q.style,ready:true}:null;
        } else {
          check(op==="start" && ps.every(x=>x?.ready && online(x,now)),"需四席齐全且真人在线并准备");
          r.series=MatchPlay.createSeries({...newDeal(),mode:r.mode,scoringTable});
          schedule(r,now);
        }
      }
    }
    return snapshot(r,seat,now,q.from);
  }
  return {request,sweep};
}
module.exports={rooms,RoomError,html};
