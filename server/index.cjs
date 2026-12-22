const http=require("node:http");
const {rooms,RoomError,html}=require("./rooms.cjs");

function createServer() {
  const hub=rooms();
  const timer=setInterval(()=>hub.sweep(),250).unref();
  const server=http.createServer(async (req,res)=>{
    res.setHeader("Cache-Control","no-store");
    res.setHeader("X-Content-Type-Options","nosniff");
    res.setHeader("X-Frame-Options","DENY");
    const url=req.url.split("?")[0];
    if (req.method==="GET" && ["/","/index.html"].includes(url)) {
      res.setHeader("Content-Type","text/html; charset=utf-8");
      return res.end(html);
    }
    if (req.method==="GET" && url==="/health") return res.end("ok");
    res.setHeader("Content-Type","application/json; charset=utf-8");
    if (req.method!=="POST" || url!=="/api/room") return res.writeHead(404).end("{}");
    if (req.headers["content-type"]!=="application/json" ||
        (req.headers["sec-fetch-site"] && req.headers["sec-fetch-site"]!=="same-origin"))
      return res.writeHead(403).end("{}");
    try {
      let body="";
      for await (const chunk of req.setEncoding("utf8")) {
        body+=chunk;
        if (body.length>2048) throw new RoomError("请求过长");
      }
      const q=JSON.parse(body);
      if (!q || typeof q.op!=="string") throw new RoomError("请求格式错误");
      res.end(JSON.stringify(hub.request(q)));
    } catch (e) {
      if (!(e instanceof RoomError || e instanceof SyntaxError)) console.error("房间处理异常",e.name);
      res.writeHead(400).end(JSON.stringify({error:e instanceof RoomError?e.message:"请求失败"}));
    }
  });
  server.on("close",()=>clearInterval(timer));
  return server;
}
if (require.main===module) {
  const server=createServer().listen(Number(process.env.PORT || 8080),"0.0.0.0");
  process.once("SIGTERM",()=>server.close());
}
module.exports={createServer};
