// Run after build. Set NODE_PATH to a Playwright installation with Chrome available.
const {chromium}=require("playwright");
(async()=>{
  const browser=await chromium.launch({channel:"chrome"});
  try {
    const page=await browser.newPage({viewport:{width:360,height:780},isMobile:true});
    const session=await page.context().newCDPSession(page);
    await session.send("Emulation.setCPUThrottlingRate",{rate:4});
    await page.goto(require("node:url").pathToFileURL(require("node:path").resolve("dist/index.html")).href);
    console.log(await page.evaluate(()=>{
      const model=JSON.parse(document.querySelector("#defense-model").textContent);
      const {state}=MatchPlay.createMatch({seed:0,scoringTable:scoringData});
      while(state.phase!=="ended"){
        const view=Match.viewForSeat(state,MatchPlay.nextResponderSeat(state));
        const choices=MatchOdds.actions(view).filter(a=>a.type==="discard").slice(0,2);
        if(view.seat===0 && choices.length===2 && view.liveWallCount<45){
          const row=Defense.position(view);
          const start=performance.now();
          for(let i=0;i<200;i++) Defense.assess(row,model);
          const ms=(performance.now()-start)/200;
          const result={ms,left:view.liveWallCount};
          for(const profile of ["balanced","attack","careful","basic","mixed"]){
            const t=performance.now();
            MatchOdds.run({view,choices,profile,count:64,seed:58103,scoringTable:scoringData},s=>{
              if([16,64].includes(s.n))result[profile+s.n]=[s.se,performance.now()-t,s.m];
            });
          }
          return result;
        }
        if(!Match.applyAction(state,MatchPlay.chooseAction(view)).ok) throw Error("行动失败");
      }
      throw Error("无固定牌面");
    }));
  }finally{await browser.close();}
})();
