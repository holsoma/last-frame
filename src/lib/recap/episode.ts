import type { Title } from "./schema.ts";
import { isFilm } from "./filter.ts";
import series from "../../../data/episode-map.json" with { type: "json" };
import archive from "../../../data/episode-map-archive.json" with { type: "json" };
import kitsu from "../../../data/kitsu.json" with { type: "json" };

type Part={show:number;season:number;offset:number};
const mapping:Record<string,Part|Array<Part & {from:number}>>={...archive,...series};
const secondary:Record<string,number>=kitsu;
export type Note={text:string; image?:string; source:string};
export type Summary={text:string; image?:string; provider:string; source?:string; title?:string};

export function lastEpisode(item:Title) {
  const number=item.last_watched_episode;
  if(!Number.isSafeInteger(number)||number<=0||isFilm(item)||item.status==="planned"||
     (item.total_episodes && number>item.total_episodes))return;
  const anime=item.media_type==="anime" && /^[1-9]\d*$/.test(item.external_id);
  const id=item.external_id;
  const rule=anime?mapping[id]:undefined;
  const part=Array.isArray(rule)?rule.findLast(r=>r.from<=number):rule;
  const show=part?.show??item.tvmaze_id;
  const season=part?.season??item.season_number;
  const broadcast=number+(part?.offset??0);
  const url=show && broadcast>0 ? "https://api.tvmaze.com/shows/"+show+"/episodebynumber?season="+season+"&number="+broadcast : undefined;
  const kit=anime?secondary[id]:undefined;
  return {id,number,season,broadcast,show,url,
    key:anime?id+"-"+number:undefined,
    kitsu:kit?"https://kitsu.app/api/edge/anime/"+kit+"/episodes?filter%5Bnumber%5D="+number+"&page%5Blimit%5D=1":undefined,
    jikan:anime?"https://api.jikan.moe/v4/anime/"+id+"/episodes/"+number:undefined};
}

type Episode=NonNullable<ReturnType<typeof lastEpisode>>;
function clean(value:unknown){
  if(typeof value!=="string")return "";
  const text=value.replace(/<[^>]*>/g," ").replace(/&amp;/g,"&").replace(/&#39;|&apos;/g,"’")
    .replace(/&quot;/g,'"').replace(/&nbsp;/g," ").replace(/\s+/g," ").trim();
  return /^(?:no (?:synopsis|summary|description)|tba\b|to be announced\b|n\/a\b)/i.test(text)?"":text;
}
const safe=(u:unknown,host:RegExp)=>typeof u==="string"&&host.test(u)?u:undefined;

// Match the returned episode number, never a show overview or a neighbouring episode.
export function synopsis(ep:Episode,value:unknown,provider="TVmaze"): Summary|undefined {
  if(!value||typeof value!=="object")return;
  const row=value as Record<string,unknown>;
  if(provider==="TVmaze"){
    if(!ep.url||row.number!==ep.broadcast||row.season!==ep.season)return;
    const img=row.image as {medium?:string;original?:string}|undefined;
    return {provider,text:clean(row.summary),title:clean(row.name),
      image:safe(img?.medium??img?.original,/^https:\/\/static\.tvmaze\.com\//),
      source:safe(row.url,/^https:\/\/www\.tvmaze\.com\/episodes\/\d+\//)};
  }
  if(provider==="Kitsu"){
    if(!ep.kitsu||!Array.isArray(row.data)||row.data.length!==1)return;
    const record=row.data[0];
    if(record?.type!=="episodes"||record.attributes?.number!==ep.number)return;
    const attr=record.attributes;
    return {provider,text:clean(attr.synopsis)||clean(attr.description),title:clean(attr.canonicalTitle),
      image:safe(attr.thumbnail?.original,/^https:\/\/media\.kitsu\.(io|app)\//)};
  }
  const data=row.data as Record<string,unknown>|undefined;
  if(provider==="Jikan" && ep.jikan && data?.mal_id===ep.number){
    return {provider:"MyAnimeList via Jikan",title:clean(data.title),text:clean(data.synopsis)};
  }
}

export async function resolveEpisode(ep:Episode,signal:AbortSignal,readNote:(key:string)=>Promise<Note|undefined>,request=fetch):Promise<Summary|undefined>{
  async function remote(provider:string,url?:string){
    if(!url || signal.aborted)return;
    try{
      const res=await request(url,{signal:AbortSignal.any([signal,AbortSignal.timeout(4500)]),credentials:"omit",referrerPolicy:"no-referrer"});
      if(res.ok)return synopsis(ep,await res.json(),provider);
    }catch{ /* An unreachable provider must not disable an independent source. */ }
  }
  const [note,primary]=await Promise.all([
    ep.key?readNote(ep.key).catch(()=>undefined):undefined,remote("TVmaze",ep.url)
  ]);
  if(signal.aborted)return;
  if(note?.text)return {provider:"Last Frame",text:note.text,source:note.source,
    image:note.image||primary?.image,title:primary?.title};
  if(primary?.text)return primary;
  let image=primary?.image;
  for(const [provider,url] of [["Kitsu",ep.kitsu],["Jikan",ep.jikan]] as const){
    const candidate=await remote(provider,url);
    if(signal.aborted)return;
    image??=candidate?.image;
    if(candidate?.text)return {...candidate,image};
  }
  return primary;
}
