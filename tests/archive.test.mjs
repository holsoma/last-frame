import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { catalogue } from "../scripts/catalogue-queue.mjs";
import { archiveQueue } from "../scripts/archive-queue.mjs";

const json=name=>JSON.parse(readFileSync(new URL("../data/"+name+".json",import.meta.url),"utf8"));

test("Queue title-level flags preserve uncertainty about the last episode",()=>{
  const url="https://www.queue.co/tv/demo";
  const rows=catalogue([{type:"SHOW",url,idSource:"Show/12",title:"Demo",year:2024,status:"watched",
    date:"2025-10-12",rating:5}],{[url]:{tvmaze:33,seasons:[10,12]}},[],{titles:[]});
  assert.equal(rows[0].id,"tvmaze-33");
  assert.equal(rows[0].watched,true);
  for(const field of ["last_watched_episode","rating","date"]) assert.ok(!(field in rows[0]));
});

test("a MAL film shared with Queue keeps one card and separate films keep their own IDs",()=>{
  const items=["Belle","Enola Holmes","Enola Holmes 2"].map((title,i)=>({
    title,type:"MOVIE",status:"watched",year:2021,idSource:"Movie/"+(3+i)}));
  const films=catalogue(items,{},[{title:"Belle",year:2021,format:"movie"}],{titles:[]});
  assert.deepEqual(films.map(f=>f.id),["queue-4","queue-5"]);
  assert.deepEqual(films.map(f=>f.series),["enola-holmes","enola-holmes"]);
  assert.equal(catalogue(items,{},[],{titles:[]})[0].anime,true);
});

test("a new public list cannot redirect a request with an unchecked handle",async()=>{
  await assert.rejects(archiveQueue("invalid?other",()=>assert.fail()),/Usage/);
});

test("archive keys, TVmaze numbering, part order and source links are valid",()=>{
  const anime=json("archive-anime"), queue=json("archive-queue");
  assert.equal(new Set(anime.map(a=>a.id)).size,anime.length);
  assert.equal(new Set(queue.map(q=>q.film+":"+q.id)).size,queue.length);
  for(const item of queue){
    assert.match(item.url,/^https:\/\/www\.queue\.co\/(movies|tv)\//);
    if(item.tvmaze){
      assert.equal(item.id,"tvmaze-"+item.tvmaze);
      assert.ok(item.seasons.every(n=>Number.isInteger(n)&&n>=0));
    }
    assert.ok(!("date" in item || "rating" in item));
  }
  const parts=new Set();
  for(const row of Object.values(json("series"))){
    const key=[row.series_id,row.season_number,row.part_number].join("/");
    assert.ok(!parts.has(key),key);
    parts.add(key);
  }
  for(const entry of Object.values(json("releases"))){
    for(const source of [entry.upcoming?.source,entry.recent?.source,entry.guide?.url,...entry.guides?.map(g=>g.url)??[]]){
      if(source)assert.equal(new URL(source).protocol,"https:");
    }
  }
});
