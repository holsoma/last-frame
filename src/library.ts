import snapshot from "../data/queue-progress.json";
import { broadcastSeasons, progressSchema } from "./lib/trackers/watch.ts";
import index from "../data/index.json";
import mapping from "../data/series.json";
import releases from "../data/releases.json";
import archive from "../data/archive-anime.json";
import queue from "../data/archive-queue.json";
import { indexSchema, entryKey, type Title, type TrackedEntry } from "./lib/recap/schema.ts";
import { compareEntries, groupKey, isFilm } from "./lib/recap/filter.ts";
export { default as owner } from "../data/profile.json";

const slug = process.env.NEXT_PUBLIC_REPOSITORY!;
export const repository = "https://github.com/" + slug;
export const githubOwner = slug.split("/")[0];
export const prefix = process.env.NEXT_PUBLIC_BASE_PATH || "";
export const asset = (path: string) => path.startsWith("https://") ? path : prefix + "/" + path.replace(/^\//,"");
type Release = { name: string; date: string; source: string; note?: string };
type Extra = {aliases:string[];upcoming?:Release;recent?:Release;priority?:number;note?:string};
const extras: Record<string,Extra> = releases;
const seasons:Record<string,Pick<Title,"series_id"|"series_title"|"season_number"|"part_number"|"label">> = mapping;

type Anime = {id:string;title:string;aliases?:string[];watched:number;total?:number;
  status:string;year?:number;poster?:string;format:string};
type Queue = {id:string;title:string;url:string;year?:number;watched:boolean;poster?:string;
  series?:string;seasons?:number[];tvmaze?:number;tmdb?:number;genres?:string[];art?:string;
  premise?:string;anime?:boolean;film:boolean};

export type Work = {
  id:string; slug:string; name:string; type:"anime"|"tv"|"movie"; category:"Western"|"Anime";
  parts: Title[]; active:Title; watched:number; total:number; aliases:string[];
  upcoming?:Release; recent?:Release;  priority:number; note?:string;
  url?:string; seen:boolean; current:boolean;
};

export const describe = (entry: Title) => isFilm(entry) ? entry.title :
  entry.label ?? "Season " + entry.season_number + (entry.part_number && entry.part_number > 1 ? " · Part " + entry.part_number : "");
export function asTitle(row: TrackedEntry): Title {
  return {...row, episode_number:row.last_watched_episode, last_synced_hash:"local",recap_paths:[]};
}
export const progress=progressSchema.parse(snapshot);
const info = new Map<string, {aliases?:string[];url?:string;seen?:boolean;anime?:boolean}>();
function buildLibrary() {
  const entries = new Map<string,Title>();
  for(const row of queue as Queue[]){
    if(!row.film){
      for(const t of broadcastSeasons(row,progress)){
        info.set(entryKey(t),{url:row.url,seen:row.watched&&!progress[row.id],anime:row.anime});
        entries.set(entryKey(t),t);
      }
      continue;
    }
    const item=asTitle({media_type:"movie",external_id:row.id,series_id:row.series??row.id,
      title:row.title,season_number:0,status:row.watched?"completed":"planned",last_watched_episode:Number(row.watched),
      total_episodes:1,year:row.year,tmdb_id:row.tmdb,poster:row.poster});
    info.set(entryKey(item),{url:row.url,anime:row.anime});
    entries.set(entryKey(item),item);
  }
  for(const row of archive as Anime[]){
    const item = asTitle({media_type:"anime",external_id:row.id,title:row.title,season_number:1,
      status:row.status as Title["status"],last_watched_episode:row.watched,total_episodes:row.total,
      year:row.year,poster:row.poster,format:row.format});
    const part=seasons[entryKey(item)];
    if(part)Object.assign(item,part);
    info.set(entryKey(item),{aliases:row.aliases});
    entries.set(entryKey(item),item);
  }
  for(const item of indexSchema.parse(index).titles){
    const key=entryKey(item);
    const prev=entries.get(key);
    const merged={...prev,...item,series_id:prev?.series_id??item.series_id};
    if(prev?.media_type==="tv" && prev.recap_paths.length && merged.status==="completed" &&
       merged.last_watched_episode===prev.last_watched_episode) merged.recap_paths=prev.recap_paths;
    entries.set(key,merged);
  }
  return [...entries.values()];
}
export const originals = buildLibrary();

export function withProgress(original: Title, value: number): Title {
  const count = Math.min(original.total_episodes || 100000, Math.max(0,Math.trunc(value)));
  return {...original, last_watched_episode:count,episode_number:count,
    episode_url:count===original.last_watched_episode?original.episode_url:undefined,
    status: !count ? "planned" : count === original.total_episodes ? "completed" : "watching"};
}
export function collect(titles: Title[]): Work[] {
  const groups = new Map<string,Title[]>();
  for (const entry of titles) {
    const key = isFilm(entry) ? entryKey(entry) : groupKey(entry);
    const group = groups.get(key) ?? [];
    group.push(entry);
    groups.set(key,group);
  }
  const works: Work[]=Array.from(groups, ([id,parts]) => {
    parts.sort(compareEntries);
    const first = parts[0];
    const slug = first.series_id ?? first.external_id;
    const extra = extras[slug];
    const history = info.get(entryKey(first));
    const active = parts.findLast(p => p.last_watched_episode > 0) ?? first;
    const betweenSeasons=first.media_type==="tv" && !!progress["tvmaze-"+first.tvmaze_id]?.watching;
    const watched = parts.reduce((total,p)=>total+p.last_watched_episode,0);
    const total = parts.every(p=>p.total_episodes) ? parts.reduce((sum,p)=>sum+p.total_episodes!,0) : 0;
    const film = isFilm(first);
    const current=!!(extra?.upcoming || extra?.recent || extra?.priority || betweenSeasons || active.status==="watching" || active.last_synced_hash==="local" && !history);
    return {id,slug,name:film ? first.title : first.series_title || first.title,
      type:film?"movie":first.media_type,category:first.media_type==="anime"||history?.anime?"Anime":"Western",
      parts,active,watched,total,aliases:[...extra?.aliases??[],...parts.flatMap(t=>info.get(entryKey(t))?.aliases??[])],upcoming:extra?.upcoming,
      recent:extra?.recent,priority:extra?.priority??(extra?.upcoming?20:current?50:parts.some(t=>t.recap_paths.length)?80:100),
      note:extra?.note,url:history?.url,seen:!!history?.seen,current};
  });
  return works.sort((a,b)=>a.priority-b.priority || Number(a.type==="movie")-Number(b.type==="movie") ||
    Number(!a.watched&&!a.seen)-Number(!b.watched&&!b.seen) || a.name.localeCompare(b.name));
}
export function status(work: Work) {
  if (work.parts.every(p => p.status === "completed")) return "Caught up";
  if (work.active.status === "on_hold") return "On hold";
  if (work.active.status === "dropped") return "Dropped";
  return work.watched ? "Watching" : work.seen ? "Watched on Queue" : "Planned";
}
