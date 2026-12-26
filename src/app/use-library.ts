import { useSyncExternalStore, useState } from "react";
import { z } from "zod";
import { trackedEntrySchema, entryKey, type TrackedEntry, type Title } from "@/lib/recap/schema";
import { asTitle, collect, originals, withProgress } from "@/library";

const localSchema = z.object({
  requests:z.array(z.string()).default([]),
  saved:z.array(z.string()),
  imports:z.array(trackedEntrySchema),
  counts:z.record(z.string(),z.number().int().nonnegative())
});
type Changes = z.infer<typeof localSchema>;
const initial:Changes = {requests:[],saved:[], imports:[], counts:{}};
const key = "last-frame:" + (process.env.NEXT_PUBLIC_BASE_PATH || "/");
function listen(callback:()=>void) {
  window.addEventListener("storage",callback);
  window.addEventListener("journal",callback);
  return () => {
    window.removeEventListener("storage",callback);
    window.removeEventListener("journal",callback);
  };
}
function read(){
  try { return localStorage.getItem(key); } catch { return null; }
}
function decode(raw:string|null){
  try {return localSchema.parse(JSON.parse(raw || "null"));} catch { return initial; }
}

export function useLibrary(){
  const [inMemory, setInMemory] = useState<Changes | null>(null);
  const saved = useSyncExternalStore(listen,read,()=>null);
  const changes = inMemory ?? decode(saved);
  const base = new Map(originals.map(item=>[entryKey(item),item]));
  for(const entry of changes.imports){
    const current = base.get(entryKey(entry));
    base.set(entryKey(entry),current ? withProgress(current,entry.last_watched_episode):asTitle(entry));
  }
  const titles = Array.from(base,([id,item])=>Object.hasOwn(changes.counts,id) ? withProgress(item,changes.counts[id]) : item);
  function update(value:Changes){
    try {
      localStorage.setItem(key,JSON.stringify(value));
      setInMemory(null);
      window.dispatchEvent(new Event("journal"));
    } catch { setInMemory(value); }
  }
  function setCount(item:Title, count:number) {
    update({...changes,counts:{...changes.counts,[entryKey(item)]:count}});
  }
  function importList(rows:TrackedEntry[]){
    const result = new Map(changes.imports.map(i=>[entryKey(i),i]));
    const counts = {...changes.counts};
    for(const row of rows){result.set(entryKey(row),row);delete counts[entryKey(row)];}
    update({...changes,imports:[...result.values()],counts});
  }
  function requestFilm(id:string) {
    const list=changes.requests;
    update({...changes,requests:list.includes(id)?list.filter(k=>k!==id):[...list,id]});
  }
  function bookmark(id:string) {
    const list = changes.saved;
    update({...changes,saved:list.includes(id)?list.filter(k=>k!==id):[...list,id]});
  }
  const imported = new Set(changes.imports.map(entryKey));
  const affected = titles.filter(t=>imported.has(entryKey(t)) || Object.hasOwn(changes.counts,entryKey(t)));
  return {titles,works:collect(titles),changes,affected,bookmark,requestFilm,setCount,importList,
    localOnly:!!inMemory,reset:()=>update(initial)};
}
export type Journal = ReturnType<typeof useLibrary>;
