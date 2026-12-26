import { z } from "zod";
import { titleSchema, type Title } from "../recap/schema.ts";

export const progressSchema=z.record(z.string().regex(/^tvmaze-\d+$/),z.strictObject({
  source:z.enum(["queue","owner"]),
  counts:z.array(z.int().nonnegative().nullable()).min(1),
  watching:z.boolean().optional(),
  guides:z.array(z.int().positive()).optional()
}));
export type Progress=z.infer<typeof progressSchema>;

export type Show = {
  id:string;title:string;year?:number;poster?:string;series?:string;seasons?:number[];
  tvmaze?:number;tmdb?:number;genres?:string[];art?:string;premise?:string;
};

// Queue's series-level watched flag never completes a season. Every count has a separate source.
export function broadcastSeasons(show:Show,progress:Progress): Title[] {
  const record=progress[show.id];
  const totals=show.seasons?.length?show.seasons:[0];
  if(record && record.counts.length>totals.length)throw Error("Check season numbering for "+show.title);
  return totals.map((total,i)=>{
    const n=i+1;
    const count=record?.counts[i]??0;
    if(total && count>total)throw Error("Check episode total for "+show.title+" season "+n);
    const completed=!!total && count===total;
    const id=show.id+"-s"+n;
    const artwork=show.art?"/art/"+show.art:"";
    return titleSchema.parse({
      media_type:"tv",external_id:id,series_id:show.series??show.id,title:show.title,season_number:n,
      status:completed?"completed":count?"watching":"planned",last_watched_episode:count,
      episode_number:count,total_episodes:total||undefined,year:show.year,tvmaze_id:show.tvmaze,tmdb_id:show.tmdb,
      poster:artwork?artwork+"-poster.webp":show.poster,genres:show.genres,premise:show.premise,
      backdrop:artwork?artwork+"-background.webp":undefined,last_synced_hash:"catalogue",
      recap_paths:completed && record?.guides?.includes(n)?["tv/"+id+"/season.json"]:[]
    });
  });
}


// Requests from the public feed carry no positive episode counts. Accept only a
// reviewer’s transcription of Queue season rows, with the screen's episode totals.
const updatesSchema=z.record(z.string().regex(/^tvmaze-\d+$/),z.strictObject({
  counts:z.array(z.int().nonnegative().nullable()).min(1),
  totals:z.array(z.int().positive()).min(1),
  watching:z.boolean().optional()
}));

export function mergeCounts(shows:Show[],current:Progress,updates:unknown){
  const result=progressSchema.parse(current);
  const skipped:string[]=[];
  for(const [id,update] of Object.entries(updatesSchema.parse(updates))){
    const show=shows.find(row=>row.id===id);
    if(!show?.seasons || update.totals.length!==update.counts.length ||
      update.totals.some((total,i)=>total!==show.seasons?.[i] || (update.counts[i]??0)>total)){
      throw Error("Check Queue and TVmaze season numbers and totals for "+id);
    }
    const old=result[id];
    const counts=[...old?.counts??[]];
    let changed=false;
    for(const [i,n] of update.counts.entries()){
      if(!n || n===counts[i])continue;
      if(n<(counts[i]??0)){
        skipped.push(show.title+" season "+(i+1)+" has a lower count. Confirm a rewind manually.");
        continue;
      }
      while(counts.length<=i)counts.push(null);
      counts[i]=n;
      changed=true;
    }
    if(!changed&&(!old || update.watching===undefined || !update.counts.some(Boolean)))continue;
    result[id]={...old,source:changed?"queue":old.source,counts,
      ...(update.watching===undefined?{}:{watching:update.watching})};
  }
  return {result,skipped};
}
