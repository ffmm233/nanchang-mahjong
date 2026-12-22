// Only public decision snapshots are kept here. Training never mutates match statistics.
const MatchTraining = (() => {
  const limit = 300;
  const list = a => Array.isArray(a) ? a : [];
  const tile = name => Mahjong.labels.indexOf(name);
  const kinds = { 吃: "chi", 碰: "pong", 暗杠: "an_kong", 明杠: "ming_kong", 补杠: "bu_kong" };
  const positive = n => Number.isSafeInteger(n) && n > 0;
  const four = a => Array.isArray(a) && a.length === 4;
  const same = (a,b) => a.length === b.length && a.every((x,i) => x === b[i]);

  function validMeld(m) {
    if (!m || !Object.values(kinds).includes(m.kind) || !Array.isArray(m.tiles)) return false;
    const ts = m.tiles;
    if (m.kind === "chi") return Mahjong.sequences.some(seq => same(seq, [...ts].sort((a,b) => a-b)));
    return ts.length === (m.kind === "pong" ? 3 : 4) && new Set(ts).size === 1;
  }

  function plausible(r) {
    if (!positive(r.seq) || r.left > 136 ||
        r.legal.length !== new Set(r.hand).size || (r.drawn != null && r.drawn !== r.hand.at(-1)) ||
        r.melds.some((g,i) => g.length > 4 || !g.every(m=>validMeld(m) || (i>0 && r.source==="online" && m.kind==="an_kong" && m.tiles.length===0))) || r.rivers.some(g => g.length > 136)) return false;
    const visible = [r.jing, r.lower, ...r.hand, ...r.rivers.flat(), ...r.melds.flat().flatMap(m => m.tiles)];
    return Mahjong.countTiles(visible).every(n => n <= 4);
  }

  function identity(card) {
    const r = card.row;
    // Exports omit the match seed. Match local and imported snapshots by their public contents.
    return (r.source==="online"?"online:":"")+JSON.stringify([card.index, r.seq, r.dealer, r.jing, r.lower, r.left, r.hand, r.actual, r.rivers,
      r.melds.map(group => group.map(m => [m.kind,m.tiles]))]);
  }

  function collect(cards, records) {
    const incoming = new Map();
    for (const h of list(records)) {
      if (!positive(h?.handIndex)) continue;
      for (const row of list(h.review?.decisions)) {
        if (!Diagnosis.validRow(row) || row.highScore || row.hit || !plausible(row)) continue;
        const item = { index:h.handIndex, row, level:0, due:0, attempts:0, hits:0 };
        incoming.set(identity(item),item);
      }
    }
    const known = new Set(cards.map(identity));
    const fresh = [...incoming].slice(-limit).filter(([id]) => !known.has(id)).map(([,item]) => item);
    for (const c of fresh) {
      // Earlier local saves have no loss metadata. Rebuild it once for scheduling.
      if (typeof c.row.regressed === "boolean") continue;
      const table = Diagnosis.replay(c.row).table;
      const actual = table?.discards.find(o => o.discard === c.row.actual);
      if (!actual) continue;
      const regressed = actual.shanten > table.minShanten;
      c.row = {...c.row, regressed, loss:regressed ? null : table.bestTotal - actual.total};
    }
    return { cards: cards.concat(fresh).slice(-limit), added:fresh.length };
  }

  function restore(data) {
    const unique = new Map();
    for (const c of list(data).slice(-limit)) {
      if (!positive(c?.index) || !Diagnosis.validRow(c.row) || !plausible(c.row) || c.row.highScore || c.row.hit ||
          ![0,1,2,3].includes(c.level) || ![c.attempts,c.hits,c.due].every(n => Number.isSafeInteger(n) && n >= 0) ||
          c.hits > c.attempts || c.level > c.hits) continue;
      unique.set(identity(c),c);
    }
    return [...unique.values()];
  }

  // Local calendar days, including across daylight saving changes.
  function today(now = new Date()) {
    return Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000;
  }
  const ready = (item, day) => item.level < 3 && item.due <= day;
  function grade(item, hit, day) {
    if (!ready(item,day)) return item;
    const level = hit ? item.level + 1 : 0;
    return { ...item, level, due:day + [0,1,3,0][level], attempts:item.attempts+1, hits:item.hits+Number(hit) };
  }

  function schedule(cards, day, skill, weak) {
    const rank = c => [
      Number(c.level > 0), Number(c.row.regressed), Number(c.row.tags.includes(weak)),
      c.row.loss || 0, c.attempts === 0 ? 1 : 0,
    ];
    return cards.filter(c => ready(c,day) && (!skill || c.row.tags.includes(skill))).sort((a,b) => {
      const x = rank(a), y = rank(b);
      for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return y[i]-x[i];
      return 0;
    });
  }

  function parseMeld(name) {
    if (typeof name !== "string" || name.length > 12) return null;
    const prefix = Object.keys(kinds).find(k => name.startsWith(k));
    if (!prefix) return null;
    const labels = name.slice(prefix.length).match(/[1-9][万筒条]|[东南西北中发白]/g) || [];
    if (prefix + labels.join("") !== name) return null;
    return {kind:kinds[prefix],tiles:labels.map(tile)};
  }

  function eventFor(h,m) {
    if (!positive(h.第几把) || !positive(m.序号) || !four(m.牌河) || !four(m.副露) ||
        !m.牌河.every(Array.isArray) || !m.副露.every(Array.isArray) ||
        typeof m.动作 !== "string" || !m.动作.startsWith("打") ||
        (m.可选动作 != null && !Array.isArray(m.可选动作)) ||
        list(m.可选动作).some(a => typeof a !== "string" || /自摸|接炮|胡/.test(a))) return null;
    const r = {
      seq:m.序号, hand:list(m.手牌).map(tile), legal:list(m.可打).map(tile), actual:tile(m.动作.slice(1)),
      jing:tile(h.正精), lower:tile(h.下翻), left:m.剩余可摸, drawn:m.摸入 == null ? null : tile(m.摸入),
      dealer:["你","下家","对家","上家"].indexOf(h.庄家), rivers:m.牌河.map(a => a.map(tile)),
      melds:m.副露.map(g => g.map(parseMeld)),
    };
    if (!Diagnosis.validPosition(r) || !plausible(r) || tile(h.副精) !== Mahjong.nextJing(r.jing)) return null;
    return {type:"action",seat:0,seq:r.seq,action:{type:"discard",tile:r.actual},snapshot:Diagnosis.snapshotFor(r)};
  }

  async function readReport(doc, scoringTable, progress) {
    const hands = doc?.当前大局?.已结算;
    if (doc?.格式 !== "南昌麻将实战-v1" || !Array.isArray(hands) || !four(doc.四家顺序) ||
        !same(doc.四家顺序,["你","下家","对家","上家"])) throw Error("请选择从本游戏导出的实战 JSON。");
    const count = hands.reduce((n,h) => n + list(h?.记录).filter(m => m?.座位 === "你" && m.牌效).length,0);
    if (!count) throw Error("没有可重练的已结算出牌。仅有统计或结算时无法还原题面。");
    if (count > 1000) throw Error("单次最多复算 1000 次出牌。");
    let done = 0;
    const records = [];
    const seen = new Set();
    for (const h of hands) {
      const decisions = [];
      for (const m of list(h?.记录)) {
        if (m?.座位 !== "你" || !m.牌效) continue;
        if (progress && done % 5 === 0) await progress(done,count);
        done++;
        const event = eventFor(h,m);
        if (!event) continue;
        const review = Diagnosis.review({phase:"ended",dealer:event.snapshot.dealer,events:[event]}, {scoringTable});
        for (const row of review.decisions) {
          const id = identity({index:h.第几把,row});
          if (!seen.has(id)) decisions.push(row);
          seen.add(id);
        }
      }
      if (decisions.length) {
        const record={handIndex:h.第几把,review:{decisions}};
        const last=list(h.记录).filter(m=>m?.座位==="你" && typeof m.动作==="string" && m.动作.startsWith("打")).at(-1);
        const winner=doc.四家顺序.indexOf(h.胡牌方);
        if (h.结果==="接炮" && h.来牌方==="你" && winner>0 && decisions.at(-1).seq===last?.序号 &&
            decisions.at(-1).actual===tile(h.胡牌)) {
          record.winSummary={method:"discard",source:0,winner,winningTile:tile(h.胡牌)};
        }
        records.push(record);
      }
    }
    const rows = records.flatMap(r => r.review.decisions);
    if (!rows.length) throw Error("无法还原有效的出牌题面，请检查文件中的手牌、牌河和副露。");
    return {records, checked:rows.length, skipped:count-rows.length, counts:Diagnosis.summarize(rows)};
  }
  return {limit,plausible,collect,restore,today,ready,grade,schedule,identity,readReport};
})();
