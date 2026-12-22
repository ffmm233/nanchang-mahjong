const test=require("node:test");
const assert=require("node:assert/strict");
const {rooms}=require("../server/rooms.cjs");
const {createServer}=require("../server/index.cjs");

function table(n=4,mode="single",newDeal) {
  let seed=1;
  const hub=rooms({number:()=>7,newDeal:newDeal || (()=>({seed:seed++,dealer:0}))});
  const t={hub,now:0,users:[]};
  t.call=(i,op="sync",args={})=>hub.request({...t.users[i],op,...args},t.now);
  for (let i=0;i<n;i++) {
    const {code,key,connection}=hub.request({op:i?"join":"create",code:"000007",mode,name:"P"+i},0);
    t.users.push({code,key,connection});
    t.call(i,"ready",{ready:true});
  }
  for (let i=n;i<4;i++) t.call(0,"bot",{target:i,style:"basic"});
  return t;
}

test("六位房号、准备、解散、过期与房间隔离",()=>{
  const {call,hub,users}=table(2);
  const other=hub.request({op:"create",name:"乙",mode:"single"},0);
  assert.equal(other.code,"000008");
  assert.throws(()=>call(1,"sync",{code:other.code}),/凭证/);
  assert.throws(()=>call(1,"bot",{target:2,style:null}),/房主/);
  assert.throws(()=>call(0,"bot",{target:1,style:"attack"}),/真人/);
  call(0,"bot",{target:2,style:null});
  assert.throws(()=>call(0,"start"),/四席/);
  call(1,"leave");
  assert.throws(()=>call(1),/凭证/);
  call(0,"leave");
  assert.throws(()=>call(0),/解散/);
  hub.sweep(1800001);
  assert.throws(()=>hub.request({...other,op:"sync"},1800001),/过期/);
  assert.equal(users[0].code,"000007");
});

test("HTTP 并发抢座只接纳一人，满房和第五人被拒绝",async t=>{
  const server=createServer();
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  t.after(()=>server.close());
  const post=async data=>(await fetch("http://127.0.0.1:"+server.address().port+"/api/room",
    {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)})).json();
  const {code}=await post({op:"create",mode:"single",name:"甲"});
  const join=name=>post({op:"join",name,code});
  await join("乙"); await join("丙");
  const pair=await Promise.all([join("丁"),join("戊")]);
  assert.equal(pair.filter(p=>p.seat===3).length,1);
  assert.equal(pair.filter(p=>p.error==="房间已满").length,1);
  assert.match((await join("己")).error,/已满/);
});

test("旧连接、超时、全员离线暂停和接管",()=>{
  const t=table();
  const s=t.call(0,"start");
  assert.throws(()=>t.call(1,"act",{window:s.window,index:0,seat:0}),/无效/);
  t.now=7000;
  t.hub.sweep(t.now);
  t.now=90000;
  t.hub.sweep(t.now);
  const restored=t.call(0,"resume");
  assert.equal(restored.window,s.window);
  assert.throws(()=>t.call(0),/替换/);
  t.users[0].connection=restored.connection;
  if (restored.players[0].auto) t.call(0,"take");
  for(let k=0;k<31;k++) {
    t.now+=1000;
    t.call(1);
  }
  const auto=t.call(0);
  assert.equal(auto.players[0].auto,true);
  assert.notEqual(auto.window,s.window);
  assert.throws(()=>t.call(0,"act",{window:s.window,index:0}),/过期/);
  assert.equal(t.call(0,"take").players[0].auto,false);
});

for(const n of [1,2,3,4]) test(n+" 真人整把、四席可见性、回放和重复提交",()=>{
  const t=table(n);
  t.call(0,"start");
  assert.throws(()=>t.hub.request({op:"join",code:"000007",name:"x"},0),/开局/);
  for(let step=0;step<400;step++) {
    const views=t.users.map((_,i)=>t.call(i));
    for(const [i,v] of views.entries()) {
      assert.equal(v.seat,i);
      assert.doesNotMatch(JSON.stringify(v),/"(?:seed|hands|liveWall|tileId|key|connection|snapshot|decisions)"/);
      if (v.board) {
        assert.equal(v.board.hand.length,v.board.counts[i]);
        assert.equal(v.records.length,0);
        assert.equal(v.board.reveal,undefined);
      }
    }
    if(views[0].status==="series_ended") {
      for(const v of views) {
        const [a]=v.records;
        assert.deepEqual(a.totals,views[0].totals);
        assert.deepEqual(a.reveal,views[0].records[0].reveal);
        assert.equal(a.reveal.length,4);
        for (const {concealed,melds} of a.reveal) {
          assert.equal(concealed.length+3*melds.length,13);
          for (const m of melds) assert.equal(m.tiles.length,m.kind.endsWith("kong")?4:3);
        }
        assert.equal(a.net.reduce((a,b)=>a+b),0);
        for(const e of a.events) if(e.seat!==v.seat) {
          assert.equal(e.position,undefined);
          assert.equal(e.hand,undefined);
          assert.equal(e.options,undefined);
          assert.notEqual(e.type,"pass");
          if(e.type==="an_kong") assert.equal(e.tile,undefined);
        }
        assert.equal(t.call(v.seat,"sync",{from:1}).records.length,0);
      }
      return;
    }
    const v=views.find(v=>v.board.actions.length);
    if (v) {
      const action={window:v.window,index:0};
      t.call(v.seat,"act",action);
      assert.throws(()=>t.call(v.seat,"act",action),/过期|无效/);
    }
    t.now+=700;
  }
  assert.fail("未结束");
});

for (const mode of ["one_circle","four_circles"]) test(mode+" 多把结算、断线取回和重复下一把",()=>{
  const t=table(4,mode);
  t.call(0,"start");
  const totals=[0,0,0,0];
  for(let step=0;step<10000;step++) {
    const views=t.users.map((_,i)=>t.call(i,"sync",{from:totals.hands||0}));
    const s=views[0];
    if (s.status!=="playing") {
      const a=s.records[0];
      totals.hands=a.index;
      for (const x of a.transfers) {
        totals[x.from]-=x.points;
        totals[x.to]+=x.points;
      }
      assert.deepEqual([...s.totals],[...totals]);
      const restored=t.call(2,"resume");
      t.users[2].connection=restored.connection;
      assert.equal(restored.records.length,a.index);
      if(s.status==="series_ended") {
        assert.equal(s.progress.roundNumber,mode==="one_circle"?4:16);
        return;
      }
      const next=t.call(1,"next",{hand:a.index});
      assert.equal(next.progress.dealer,a.win && a.win.winner!==a.dealer?(a.dealer+1)%4:a.dealer);
      assert.throws(()=>t.call(3,"next",{hand:a.index}),/切换/);
    } else {
      const v=views.findLast(v=>v.board.actions.length);
      t.call(v.seat,"act",{window:v.window,index:0});
    }
  }
  assert.fail("大局未结束");
});

const {buildWall,DEFAULT_DICE}=require("./wall.cjs");
function claims() {
  const hands=[
    [4,9,10,11,12,13,14,18,19,20,27,27,28,28],
    [0,1,2,3,5,15,16,17,24,25,26,30,30],
    [0,1,2,3,5,12,13,14,18,19,20,28,28],
    [4,4,6,7,8,15,16,17,21,22,23,29,30],
  ];
  const t=table(4,"single",()=>({dealer:0,wall:buildWall({hands}),dice:DEFAULT_DICE}));
  const s=t.call(0,"start");
  const index=s.board.actions.findIndex(a=>a.type==="discard" && a.tile===4);
  t.call(0,"act",{window:s.window,index});
  return t;
}

test("同窗双胡，远座先到，近座仍可按原窗口提交并优先胡",()=>{
  const t=claims();
  const {window,deadline}=t.call(1);
  t.now=500;
  assert.equal(t.call(2,"act",{window,index:0}).deadline,deadline);
  assert.throws(()=>t.call(2,"act",{window,index:0}),/无效/);
  const end=t.call(1,"act",{window,index:0});
  assert.equal(end.records[0].win.winner,1);
  assert.equal(end.records[0].win.winningTile,4);
  assert.deepEqual(Array.from(end.records[0].reveal[1].concealed),[0,1,2,3,5,15,16,17,24,25,26,30,30]);
  const discard=t.call(0).records[0].events[0];
  assert.equal(discard.position.phase,"turn");
  assert.equal(discard.position.rivers[0].length,0);
  assert.equal(end.records[0].events[0].position,undefined);
  assert.equal(end.records[0].events.at(-1).position.pending.from,0);
  assert.equal(end.records[0].events.filter(e=>e.type==="hu").length,1);
});

test("响应中刷新，胡层全过后碰牌，旧窗口不可代替碰后出牌",()=>{
  const t=claims();
  const {window}=t.call(1);
  t.users[1].connection=t.call(1,"resume").connection;
  t.call(1,"act",{window,index:1});
  t.call(2,"act",{window,index:1});
  const s=t.call(3);
  assert.notEqual(s.window,window);
  const after=t.call(3,"act",{window:s.window,index:0});
  assert.equal(after.board.melds[3][0].kind,"pong");
  assert.equal(after.board.active,3);
  assert.throws(()=>t.call(3,"act",{window:s.window,index:0}),/过期/);
});

function decide(t,seat,type,tile) {
  const s=t.call(seat);
  const index=s.board.actions.findIndex(a=>a.type===type && (tile===undefined || a.tile===tile));
  assert.ok(index>=0,seat+" 缺少 "+type);
  return t.call(seat,"act",{window:s.window,index});
}

test("联机吃牌与抢杠胡、补杠后摸牌",()=>{
  const c=claims();
  for (const i of [1,2,3]) decide(c,i,"pass");
  assert.equal(decide(c,1,"chi").board.active,1);
  const hands=[
    [0,3,4,5,9,10,11,18,19,20,27,27,28,29],
    [0,0,12,13,14,15,16,17,21,22,23,24,30],
    [1,2,6,7,8,9,10,11,18,19,20,28,28],
    [4,5,6,12,13,14,18,19,20,21,22,23,30]
  ];
  const wall=buildWall({hands,liveFront:[26,25,25,0],liveBack:[24]});
  for(const rob of [true,false]) {
    const t=table(4,"single",()=>({dealer:0,wall,dice:DEFAULT_DICE}));
    t.call(0,"start");
    decide(t,0,"discard",0);
    decide(t,2,"pass");
    decide(t,1,"pong");
    for (const [i,tile] of [[1,30],[2,26],[3,25],[0,25]]) {
      decide(t,i,"discard",tile);
      while(t.call(0).board.pending) {
        const j=t.users.findIndex((_,j)=>t.call(j).board.actions.some(a=>a.type==="pass"));
        decide(t,j,"pass");
      }
    }
    decide(t,1,"bu_kong");
    t.users[2].connection=t.call(2,"resume").connection;
    if(rob) {
      const a=decide(t,2,"hu").records[0];
      assert.equal(a.win.method,"rob_kong");
      assert.equal(a.win.winningTile,0);
      assert.equal(a.reveal[1].melds[0].kind,"pong");
      assert.equal(a.reveal[1].melds[0].tiles.length,3);
      assert.equal(a.reveal[2].concealed.length,13);
    }
    else {
      decide(t,2,"pass");
      assert.equal(t.call(1).board.hand.at(-1),24);
      const a=decide(t,1,"hu").records[0];
      assert.equal(a.win.winner,1);
      assert.equal(a.win.winningTile,24);
      assert.equal(a.reveal[1].concealed.filter(t=>t===24).length,1);
      assert.equal(a.reveal[1].melds[0].kind,"bu_kong");
      assert.equal(a.reveal[1].melds[0].tiles.length,4);
    }
  }
});

test("暗杠对他家隐藏，打至流局保庄，回放只含本家选择",()=>{
  const hands=[
    [0,0,0,0,1,2,3,4,5,6,7,8,9,10],
    [11,12,13,14,15,16,17,18,19,20,21,22,23],
    [1,2,3,4,5,6,7,8,9,10,11,12,13],
    [14,15,16,17,18,19,20,21,22,23,24,25,26],
  ];
  const t=table(4,"one_circle",()=>({dealer:0,wall:buildWall({hands}),dice:DEFAULT_DICE}));
  t.call(0,"start");
  let kong=false;
  for(let step=0;step<400;step++) {
    const views=t.users.map((_,i)=>t.call(i));
    if (views[0].status!=="playing") {
      assert.ok(kong);
      assert.equal(views[0].records[0].reason,"draw_keep");
      const meld=views[1].records[0].reveal[0].melds[0];
      assert.equal(meld.kind,"an_kong");
      assert.deepEqual(Array.from(meld.tiles),[0,0,0,0]);
      assert.equal(views[1].records[0].events.find(a=>a.type==="an_kong").tile,undefined);
      assert.equal(t.call(0,"next",{hand:1}).progress.streak,1);
      return;
    }
    const v=views.find(v=>v.board.actions.length);
    if (!kong && v.seat===0 && v.board.actions.some(a=>a.type==="an_kong" && a.tile===0)) {
      assert.equal(decide(t,0,"an_kong",0).board.melds[0][0].tiles.length,4);
      assert.equal(t.call(1).board.melds[0][0].tiles.length,0);
      kong=true;
    } else if(v.board.pending) decide(t,v.seat,"pass");
    else decide(t,v.seat,"discard",v.board.actions.find(a=>a.type==="discard" && (v.seat || a.tile!==0)).tile);
  }
  assert.fail("应当流局");
});

test("翻精演示与对局账单一致，次把先结上把精，首轮计时另留 30 秒",()=>{
  const scenes=require("node:vm").runInNewContext(
    require("node:fs").readFileSync(__dirname+"/../src/online-scenes.js","utf8")+"\njingScenes");
  const t=table(4,"one_circle");
  let start=t.call(0,"start");
  for(let index=1;index<=2;index++) {
    const {intro,board}=start;
    assert.equal(start.deadline-intro.until,30000);
    assert.equal(Boolean(intro.previous),index===2);
    const opening=scenes({deal:intro.deal,upper:board.upper,lower:board.lower,previous:intro.previous},intro.transfers,"opening");
    assert.equal(opening.map(x=>x.title).join(","),index===1?"砌牌,翻精,下精给分":"砌牌,翻精,回头一笑,下精给分");
    assert.equal(intro.deal.dealer,start.progress.dealer);
    assert.equal(intro.deal.startStack,(intro.deal.secondRoller*17+intro.deal.dice.first.sum+intro.deal.dice.second.sum)%68);
    assert.equal(opening.reduce((sum,x)=>sum+x.duration,0),intro.until-t.now);
    assert.deepEqual(t.call(2).intro,intro);
    t.now=intro.until;
    assert.equal(t.call(0).intro,null);
    for(let step=0;step<400;step++) {
      const v=t.users.map((_,i)=>t.call(i)).find(v=>v.board?.actions.length);
      if (!v) break;
      t.call(v.seat,"act",{window:v.window,index:0});
    }
    const settled=t.call(0);
    assert.equal(settled.endedAt,t.now);
    t.now+=800;
    assert.equal(t.call(1).endedAt,settled.endedAt);
    const a=settled.records.at(-1);
    assert.equal(a.index,index);
    assert.deepEqual(a.initialHand,board.hand);
    assert.equal(a.initial,undefined);
    assert.deepEqual(a.jing.deal,intro.deal);
    const replay=scenes(a.jing,a.transfers);
    assert.equal(replay.at(-1).title,"上精给分");
    assert.equal(replay.flatMap(x=>x.payments).length,a.transfers.length);
    for(const i of [0,1,2,3]) {
      assert.equal(replay.reduce((n,x)=>n+x.delta[i],0),a.net[i]);
      assert.equal(replay.reduce((n,x)=>n+x.received[i],0),a.transfers.filter(t=>t.to===i).reduce((n,t)=>n+t.points,0));
      assert.equal(replay.reduce((n,x)=>n+x.paid[i],0),a.transfers.filter(t=>t.from===i).reduce((n,t)=>n+t.points,0));
    }
    if(index===1) {
      start=t.call(0,"next",{hand:index});
      assert.deepEqual(start.intro.previous,a.jing.upper);
    }
  }
});

test("四家分别跳过开局，最后一人跳过后开始 30 秒，不重复延长",()=>{
  const t=table(4,"one_circle");
  const start=t.call(0,"start");
  const fields={window:start.window};
  t.now=500;
  for (const i of [0,1,2]) assert.equal(t.call(i,"skipIntro",fields).intro.until,start.intro.until);
  const next=t.call(3,"skipIntro",fields);
  assert.equal(next.intro,null);
  assert.equal(next.deadline,t.now+30000);
  t.now+=500;
  assert.equal(t.call(0,"skipIntro",fields).deadline,next.deadline);
});
