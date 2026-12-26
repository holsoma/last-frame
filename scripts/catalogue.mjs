import { readFileSync, readdirSync, existsSync, writeFileSync, renameSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { progressSchema, broadcastSeasons, mergeCounts } from "../src/lib/trackers/watch.ts";
import { beatsSchema } from "../src/lib/recap/schema.ts";

const root=fileURLToPath(new URL("../",import.meta.url));
const read=name=>JSON.parse(readFileSync(join(root,"data",name+".json"),"utf8"));
const args=process.argv.slice(2);
if(args.length && (args[0]!=="--progress" || !args[1] || args.length>3 || (args[2]&&args[2]!=="--apply"))){
  throw Error("Usage: npm run catalogue -- [--progress FILE [--apply]]");
}
const queue=read("archive-queue").filter(t=>!t.film);
const snapshot=progressSchema.parse(read("queue-progress"));
const {result,skipped}=mergeCounts(queue,snapshot,args[1]?JSON.parse(readFileSync(args[1],"utf8")):{});
for(const notice of skipped) console.warn(notice);
const chapters=new Set(readdirSync(join(root,"data","guides")).filter(file=>file.endsWith(".json")));
let total=0;
let count=0;
for(const [key,record] of Object.entries(result)){
  const show=queue.find(s=>s.id===key);
  if(!show)throw Error("Missing Queue title for "+key+". Check data/queue-series.json.");
  const rows=broadcastSeasons(show,result);
  total+=rows.reduce((n,row)=>n+row.last_watched_episode,0);
  if(!isDeepStrictEqual(snapshot[key],record)){
    console.log(show.title+" · "+(snapshot[key]?.counts.join("/")||"unknown")+" -> "+record.counts.join("/"));
  }
  for(const n of record.guides??[]){
    const row=rows[n-1];
    if(!row || !chapters.delete(row.external_id+".json"))throw Error("Check guide file for "+key+" season "+n);
    const guide=read("guides/"+row.external_id);
    const beats=beatsSchema.parse(guide.beats);
    if(guide.stills?.length!==beats.key_events_and_twists.length || guide.stills.some(path=>
      !/^\/stills\/[\w/-]+\.webp$/.test(path)||!existsSync(join(root,"public",path)))){
      throw Error("Expected a still for each key moment in "+row.external_id);
    }
    if(row.recap_paths.length) count++;
  }
}
const map={...read("episode-map-archive"),...read("episode-map")};
const notes={...read("episode-specials"),...read("episode-notes"),...read("episode-endings")};
const anime=[...read("archive-anime"),...read("index").titles.filter(t=>t.media_type==="anime").map(t=>({
  id:t.external_id,watched:t.last_watched_episode,format:t.format,title:t.title
}))].filter(t=>t.format!=="movie"&&t.watched);
const gaps=anime.filter(t=>!map[t.id]&&!notes[t.id+"-"+t.watched]);
for(const item of gaps)console.warn("Check episode mapping for MAL "+item.id+" · "+item.title);
for(const t of queue.filter(t=>!t.tvmaze))console.warn("Check TVmaze ID for "+t.title);
console.log(Object.keys(result).length+" series with recorded counts, "+total+" episodes and "+count+" eligible TV guides.");
console.log((anime.length-gaps.length)+" of "+anime.length+" recorded anime parts have a TVmaze mapping or a current note.");
if(!isDeepStrictEqual(snapshot,result)){
  if(args.includes("--apply")){
    const file=join(root,"data","queue-progress.json");
    const temp=file+".tmp";
    writeFileSync(temp,JSON.stringify(result,null,2)+"\n",{flag:"wx"});
    renameSync(temp,file);
    console.log("Updated data/queue-progress.json. Check the diff before publishing.");
  }else console.log("Preview only. Repeat with --apply to save these changes.");
}else console.log("No changes to recorded progress.");
