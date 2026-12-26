import {readFile,writeFile} from "node:fs/promises";
const read=async path=>JSON.parse(await readFile(path,"utf8"));
const list=process.argv[2]?await read(process.argv[2]):await (async()=>{
 const res=await fetch("https://raw.githubusercontent.com/Fribb/anime-lists/master/anime-list-full.json",{signal:AbortSignal.timeout(45000)});
 if(!res.ok)throw Error("Anime mapping service returned "+res.status);
 return res.json();
})();
const ids=new Set([...(await read('data/archive-anime.json')).filter(t=>t.format!=="movie").map(t=>t.id),
 ...(await read('data/index.json')).titles.filter(t=>t.media_type==="anime"&&t.format!=="movie").map(t=>t.external_id)]);
const matches=new Map();
for(const r of list){
 const key=String(r.mal_id);
 if(!ids.has(key)||!Number.isSafeInteger(r.kitsu_id)||r.kitsu_id<1)continue;
 const set=matches.get(key)??new Set();
 set.add(r.kitsu_id);
 matches.set(key,set);
}
const unique=Object.fromEntries([...matches].filter(([,v])=>v.size===1).map(([k,v])=>[k,[...v][0]]));
if(ids.size&&!Object.keys(unique).length)throw Error("Empty mapping. Keeping current matches.");
await writeFile('data/kitsu.json',JSON.stringify(unique,null,2)+"\n");
console.log("Matched "+Object.keys(unique).length+" of "+ids.size+" MAL entries to Kitsu.");
