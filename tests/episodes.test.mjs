import assert from "node:assert/strict";
import test from "node:test";
import { lastEpisode, resolveEpisode, synopsis } from "../src/lib/recap/episode.ts";
import { broadcastSeasons, mergeCounts } from "../src/lib/trackers/watch.ts";
import { eligiblePaths } from "../src/lib/recap/filter.ts";

const row={media_type:"anime",last_watched_episode:1,status:"watching",season_number:1};
const ep=(id,n=1)=>lastEpisode({...row,external_id:id,last_watched_episode:n});
const signal=()=>new AbortController().signal;
const empty=async()=>undefined;

test("parts use the right broadcast numbers, while other providers get the MAL-local number",()=>{
  for(const [id,n,s,b] of [["38524",1,3,13],["51535",2,4,30],["45576",4,1,15],["55888",12,2,24],["34443",14,2,1]]){
    const x=ep(id,n);
    assert.deepEqual([x.season,x.broadcast],[s,b]);
    assert.ok(x.jikan.endsWith("/"+id+"/episodes/"+n));
    assert.ok(x.kitsu.includes("="+n+"&"));
  }
});

test("blank TVmaze descriptions can still provide the matching episode still",async()=>{
  const x=ep("49596",13);
  const pic="https://static.tvmaze.com/uploads/images/a.jpg";
  const result=await resolveEpisode(x,signal(),async key=>{
    assert.equal(key,"49596-13");
    return {text:"Verified note",source:"https://example.com"};
  },async url=>{
    assert.equal(url,x.url);
    return Response.json({season:1,number:13,summary:null,image:{medium:pic}});
  });
  assert.equal(result.text,"Verified note");
  assert.equal(result.image,pic);
});
test("empty or wrong provider responses advance only to the same episode",async()=>{
  const x=ep("38524",2);
  const calls=[];
  const result=await resolveEpisode(x,signal(),empty,async url=>{
    calls.push(url);
    if(url===x.url)return Response.json({season:3,number:14,summary:"No synopsis yet"});
    if(url===x.kitsu)return Response.json({data:[{type:"episodes",attributes:{number:3,synopsis:"later"}}]});
    return Response.json({data:{mal_id:2,synopsis:"The right one"}});
  });
  assert.deepEqual(calls,[x.url,x.kitsu,x.jikan]);
  assert.equal(result.text,"The right one");
  assert.equal(synopsis(x,{data:{mal_id:3,synopsis:"later"}},"Jikan"),undefined);
});
test("provider failure and cancellation never expose another episode",async()=>{
  const x=ep("16498",3);
  const result=await resolveEpisode(x,signal(),empty,async url=>{
    if(url!==x.kitsu)throw Error();
    return Response.json({data:[{type:"episodes",attributes:{number:3,synopsis:"Fallback"}}]});
  });
  assert.equal(result.text,"Fallback");
  const c=new AbortController();c.abort();
  assert.equal(await resolveEpisode(x,c.signal,empty,async()=>assert.fail()),undefined);
});
test("signed-in counts and guides are per season, and rewinds suppress season files",()=>{
  const show={id:"tvmaze-77",tvmaze:77,title:"Example",seasons:[6,10],watched:true};
  assert.deepEqual(broadcastSeasons(show,{}).map(t=>t.last_watched_episode),[0,0]);
  const profile={"tvmaze-77":{source:"owner",counts:[6,4],guides:[1,2]}};
  const [s1,s2]=broadcastSeasons(show,profile);
  assert.deepEqual(eligiblePaths(s1),["tv/tvmaze-77-s1/season.json"]);
  assert.deepEqual(eligiblePaths(s2),[]);
  assert.deepEqual(eligiblePaths({...s1,status:"watching",last_watched_episode:4}),[]);
  assert.throws(()=>broadcastSeasons({...show,seasons:[5,10]},profile),/total/);
});


test("Queue refresh preserves owner counts, ignores blanks and flags inconsistent numbering",()=>{
  const key="tvmaze-42";
  const shows=[{id:key,title:"Demo",seasons:[10,10]}];
  const initial={[key]:{source:"owner",counts:[10,0],guides:[1]}};
  const patch=(counts,totals=[10,10])=>mergeCounts(shows,initial,{[key]:{counts,totals}});
  assert.deepEqual(patch([null,0]).result,initial);
  assert.deepEqual(patch([0,0]).result,initial);
  assert.equal(patch([4,null]).skipped.length,1);
  assert.deepEqual(patch([10,3]).result[key].counts,[10,3]);
  assert.deepEqual(patch([10,3]).result[key].guides,[1]);
  assert.throws(()=>patch([10,6],[10,8]),/totals/);
  assert.throws(()=>patch([10,11]),/totals/);
  assert.deepEqual(initial[key].counts,[10,0]);
});
