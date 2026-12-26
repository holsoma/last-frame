import { ArrowUpRight, BookmarkSimple, CheckCircle, FilmSlate, MagnifyingGlass, SlidersHorizontal, SortAscending } from "@phosphor-icons/react/ssr";
import { useState } from "react";
import { asset, status, type Work } from "@/library";
import { Bookmark, Picker } from "./controls";
import type { Journal } from "./use-library";

const sorts = ["Featured", "A to Z", "Newest", "Most watched"];
const clean = (value:string) => value.toLowerCase().replace(/[\s.,'’:\-]/g,"");
type Props={journal:Journal;query:string;saved:boolean;clear:()=>void};
function Card({work,journal,clear}:{work:Work;journal:Journal;clear:()=>void}){
  const {name,active,watched,total}=work;
  const complete=status(work)==="Caught up";
  return <article className="series-card">
    <a href={"#title/"+work.id} onClick={clear}>
      <div className="cover">
        {active.poster ? <img src={asset(active.poster)} alt="" width={500} height={750} loading="lazy"/>:
          <div className="no-cover"><FilmSlate/>{name}</div>}
        {!complete && !!watched && total>0 && <progress value={watched} max={total} aria-label="Episodes watched"/>}
      </div>
      <h3>{name}</h3>
      <div className="card-meta">
        {complete && <CheckCircle weight="fill"/>}
        {work.type==="movie" ? <>{active.year || "Movie"} · {complete?"Watched":"Unwatched"}</> :
          complete ? <>Caught up · {watched} eps</> :
          watched ? <>{watched}{total?" of "+total:""} episodes</> : <>{status(work)}{total?" · "+total+" eps":""}</>}
      </div>
    </a>
    <Bookmark work={work} journal={journal} compact/>
  </article>;
}
export function Collection({journal,query,saved,clear}:Props){
  const [type,setType]=useState("All");
  const [sort,setSort]=useState(sorts[0]);
  const [filter,setFilter]=useState("All statuses");
  const filtered=journal.works.filter(work=>{
    if(saved && !journal.changes.saved.includes(work.id)) return false;
    if(type!=="All" && ((type==="Movies")!==(work.type==="movie"))) return false;
    if(filter!=="All statuses" && filter!==status(work)) return false;
    return !query || [work.name,...work.aliases,...work.parts.map(i=>i.title)].some(t=>clean(t).includes(clean(query)));
  });
  if(sort==="A to Z")filtered.sort((a,b)=>a.name.localeCompare(b.name));
  if(sort==="Newest")filtered.sort((a,b)=>(b.active.year||0)-(a.active.year||0));
  if(sort==="Most watched")filtered.sort((a,b)=>b.watched-a.watched);
  const noSaved=saved&&!journal.changes.saved.length;
  const noData=journal.works.length===0;
  const Header=saved||query||noData?"h1":"h2";
  return <section className={"wrap collection "+(saved||query||noData?"separate":"")}>
    <div className="section-head">
      <Header>{query?"Search results":saved?"Bookmarks":"Watch journal"}</Header>
      <div className="media-tabs" aria-label="Media type">
        {["All","Anime","Movies"].map(t=><button key={t} aria-pressed={type===t} onClick={()=>setType(t)}>{t}</button>)}
      </div>
      <div className="filters">
        <Picker label="Watch status" options={["All statuses","Watching","On hold","Caught up","Planned","Dropped"]} value={filter} set={setFilter} icon={<SlidersHorizontal weight="bold"/>}/>
        <Picker label="Sort by" value={sort} set={setSort} options={sorts} icon={<SortAscending weight="bold"/>}/>
      </div>
    </div>
    {filtered.length?<div className="grid">
      {filtered.map(w=><Card key={w.id} work={w} journal={journal} clear={clear}/>)}
    </div>:<div className="empty">
      {noSaved?<BookmarkSimple/>:<MagnifyingGlass/>}
      <h3>{noData?"Start your journal":noSaved?"No bookmarks yet":"No matching titles"}</h3>
      <p>{noData?"Add a list or record a film or series by hand.":noSaved?"Use the bookmark on any poster to keep it here.":"Try a different title or filter."}</p>
      {noData||noSaved?<a href={noData?"#settings":"#home"} className="button primary">{noData?"Import a list":"Open library"}</a>:
        <button className="button secondary" onClick={()=>{setType("All");setFilter("All statuses");clear();}}>Reset filters</button>}
    </div>}
  </section>;
}

function releaseOrder(work:Work){
  const date=work.upcoming!.date.toLowerCase();
  const m=["jan","feb","mar","apr","may","jun","jul","summer","aug","sep","oct","nov","dec"].findIndex(s=>date.includes(s));
  return Number(date.match(/\d{4}/)?.[0]??9999)*20+(m<0?15:m);
}
export function Upcoming({journal}:{journal:Journal}){
  const releases=journal.works.filter(w=>w.upcoming).sort((a,b)=>releaseOrder(a)-releaseOrder(b));
  return <section className="wrap separate releases">
    <h1>Upcoming releases</h1>
    <p>Announced Japanese premieres and release windows for titles in this journal.</p>
    {releases.map(work=><article className="release" key={work.id}>
      <a href={"#title/"+work.id} className="release-link">
        {work.active.poster && <img alt="" src={asset(work.active.poster)}/>}
        <div><span>{work.upcoming!.date}</span><h2>{work.name}</h2><p>{work.upcoming!.name}</p>
          {work.upcoming!.note && <small>{work.upcoming!.note}</small>}
        </div>
      </a>
      <a className="source" href={work.upcoming!.source} target="_blank" rel="noreferrer">Announcement <ArrowUpRight/></a>
      <Bookmark work={work} journal={journal} compact/>
    </article>)}
    {!releases.length && <div className="empty"><h3>No release dates yet</h3><a className="button secondary mt-5" href="#home">Open library</a></div>}
  </section>;
}
