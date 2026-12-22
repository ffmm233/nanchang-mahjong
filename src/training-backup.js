const TrainingBackup=(()=>{
  const format="南昌麻将实战训练-v1";
  function validate(doc,today) {
    const invalid=()=>{throw Error("请选择有效的实战训练备份。普通实战 JSON 请从上方导入。");};
    if (doc?.format!==format || !Array.isArray(doc.cards) || !Array.isArray(doc.defense) ||
        !Array.isArray(doc.drills) || doc.drills.length>8 || !doc.days || Array.isArray(doc.days) ||
        typeof doc.days!=="object" || Object.keys(doc.days).length>30) invalid();
    const cards=MatchTraining.restore(doc.cards);
    const defense=Defense.merge([],doc.defense);
    if (cards.length!==doc.cards.length || defense.length!==doc.defense.length ||
        doc.drills.some(x=>x!=null && ![0,1,2].includes(x))) invalid();
    for (const c of defense) {
      if (!MatchTraining.plausible(c.row)) invalid();
      if (c.verified!=null && ![1,2,3].every(s=>Array.isArray(c.verified[s]) &&
          c.verified[s].length<=14 && c.verified[s].every(t=>c.row.legal.includes(t)))) invalid();
    }
    const days=Progress.restore(doc.days,today);
    for (const d of Object.keys(doc.days)) {
      if (!Number.isSafeInteger(+d) || +d>today || String(+d)!==d) invalid();
      if (+d<=today-30) continue;
      const e=days[d];
      if (!e || e.ids.length!==doc.days[d].ids.length || e.ids.length!==e.games+e.retries+e.variants+e.defense+e.ids.filter(id=>id.startsWith("partial-online-")).length ||
          new Set(e.ids).size!==e.ids.length || e.ids.some(id=>!/^(game|retry|variant|defense|partial-online)-[a-z0-9-]{1,80}$/.test(id)) ||
          e.hits>e.rated || e.splitHits>e.split || e.wins+e.deals>e.games || e.draws>e.wins ||
          e.retryHits>e.retries || e.variantHits>e.variants || e.defenseHits>e.defense) invalid();
    }
    const counts=doc.counts;
    if (counts!=null && !["all",...Diagnosis.skills.map(s=>s.id)].every(id=>{
      const pair=counts[id];
      return Array.isArray(pair) && pair.length===2 && pair.every(Number.isSafeInteger) &&
        pair[0]>=0 && pair[0]<=pair[1] && pair[1]<=1000;
    })) invalid();
    return {format,cards,defense,drills:doc.drills,days,counts};
  }
  function combine(local,imported) {
    const map=new Map(local.cards.map(c=>[MatchTraining.identity(c),c]));
    for (const c of imported.cards) {
      const k=MatchTraining.identity(c);
      if (!map.has(k) || c.attempts>map.get(k).attempts) map.set(k,c);
    }
    const all=[...local.defense,...imported.defense];
    if (map.size>MatchTraining.limit || new Set(all.map(MatchTraining.identity)).size>60)
      throw Error("合并后会超过 300 道原题或 60 道放炮题。请在空白浏览器中恢复。");
    const days={...local.days};
    let conflicts=0;
    for (const [d,entry] of Object.entries(imported.days)) {
      const old=days[d];
      if (!old || (old.ids.length<entry.ids.length && old.ids.every(id=>entry.ids.includes(id)))) days[d]=entry;
      else if (entry.ids.some(id=>!old.ids.includes(id))) conflicts++;
    }
    const drills=Array.from({length:8},(_,i)=>local.drills[i]??imported.drills[i]??null);
    return {counts:local.counts??imported.counts,cards:[...map.values()],defense:Defense.merge(imported.defense,local.defense),days,drills,conflicts};
  }
  function write(storage,entries) {
    const rollback=[];
    try {
      for (const [key,value] of entries) {
        const before=storage.getItem(key);
        const data=JSON.stringify(value);
        if (before===data) continue;
        storage.setItem(key,data);
        rollback.push([key,before]);
      }
    } catch {
      for (const [key,before] of rollback.reverse()) {
        if (before===null) storage.removeItem(key);
        else storage.setItem(key,before);
      }
      throw Error("浏览器存储空间不足或不可写，合并已撤销。");
    }
  }
  return {format,validate,combine,write};
})();
