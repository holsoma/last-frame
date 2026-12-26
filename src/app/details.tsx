import { useEffect, useRef, useState } from "react";
import { ArrowLeft, CaretDown, Check, Eye, EyeSlash, Minus, Plus } from "@phosphor-icons/react/ssr";
import { asset, describe, type Work } from "@/library";
import { entryKey, type Beats, type Title } from "@/lib/recap/schema";
import { accessibleCount, compareEntries, episodeOf, groupKey, finished } from "@/lib/recap/filter";
import { planRecap, readSection, type Section } from "@/lib/recap/assembler";
import type { Journal } from "./use-library";
import { Bookmark } from "./controls";

function WatchCount({entry,journal}:{entry:Title;journal:Journal}){
  const n=entry.last_watched_episode;
  const max=entry.total_episodes;
  const change=(v:number)=>journal.setCount(entry,v);
  if(entry.media_type==="movie")return <button className="button secondary" aria-pressed={!!n} onClick={()=>change(n?0:1)}>
    {n?<Check weight="bold"/>:<Plus/>}{n?"Watched":"Mark watched"}
  </button>;
  const limit=max || Math.max(n+20,100);
  return <div className="counter">
    <button disabled={n===0} aria-label="Subtract one episode" onClick={()=>change(n-1)}><Minus weight="bold"/></button>
    <label>{n} / {max||"?"}<CaretDown weight="bold"/>
      <select value={n} aria-label="Episodes watched" onChange={e=>change(Number(e.target.value))}>
        {Array.from({length:limit+1},(_,i)=><option value={i} key={i}>{i?i+" watched":"Not started"}</option>)}
      </select>
    </label>
    <button disabled={n===limit} aria-label="Add one episode" onClick={()=>change(n+1)}><Plus weight="bold"/></button>
  </div>;
}

function BeatList({beats,images}:{beats:Beats;images:string[]}){
  return <div className="story">
    <h4>Where Things Left Off</h4>
    <p>{beats.where_things_left_off}</p>
    <h4>Key Events &amp; Twists</h4>
    <div className={"events "+(images.length===1?"single":"")}>
      {images.length===1 && <img src={asset(images[0])} alt=""/>}
      {beats.key_events_and_twists.map((line,i)=><figure key={i}>
        {images.length>1 && images[i] && <img src={asset(images[i])} alt=""/>}
        <figcaption><b>{String(i+1).padStart(2,"0")}</b>{line}</figcaption>
      </figure>)}
    </div>
    <div className="grid gap-5 md:grid-cols-2">
      <div><h4>Active Characters/Threads</h4>{beats.active_characters_threads.map((line,i)=><p key={i}>{line}</p>)}</div>
      <div><h4>Things to Remember</h4>{beats.things_to_remember.map((line,i)=><p key={i}>{line}</p>)}</div>
    </div>
  </div>;
}

type Content=Awaited<ReturnType<typeof readSection>>;
function Story({section}:{section:Section}){
  const [data,setData]=useState<Content|null>(null);
  const [failed,setFailed]=useState(false);
  const [version,setVersion]=useState(0);
  const [single,setSingle]=useState(false);
  const stable=JSON.stringify(section);
  useEffect(()=>{
    const abort=new AbortController();
    readSection(JSON.parse(stable),async path=>{
      const res=await fetch(asset("recaps/"+path),{signal:abort.signal});
      if(!res.ok)throw Error();
      return res.json();
    }).then(result=>{if(!abort.signal.aborted)setData(result);})
      .catch(()=>{if(!abort.signal.aborted)setFailed(true);});
    return ()=>abort.abort();
  },[stable,version]);
  if(failed)return <p className="note" role="alert">This recap could not load. <button onClick={()=>{setFailed(false);setVersion(version+1);}}>Try again</button></p>;
  if(!data)return <p className="note" role="status">Loading recap…</p>;
  const latest=data.records.at(-1)!;
  const all=data.records;
  const stills=single||all.length===1 ? latest.stills??[] :
    Array.from(new Set([0,Math.floor((all.length-1)/2),all.length-1])).flatMap(i=>all[i].stills?.slice(0,1)??[]);
  return <>
    {latest.episode_number>1 && latest.rolling && <div className="view-mode">
      <button aria-pressed={!single} onClick={()=>setSingle(false)}>Episodes 1–{latest.episode_number}</button>
      <button aria-pressed={single} onClick={()=>setSingle(true)}>Episode {latest.episode_number} only</button>
    </div>}
    <BeatList beats={single?latest.beats:data.beats} images={stills}/>
  </>;
}
function Panel({section,defaultOpen}:{section:Section;defaultOpen:boolean}){
  const [open,setOpen]=useState(defaultOpen);
  const panel=useRef<HTMLElement>(null);
  useEffect(()=>{
    if (!defaultOpen) return;
    const frame=requestAnimationFrame(()=>{
      panel.current?.scrollIntoView({block:"start"});
      panel.current?.querySelector("button")?.focus({preventScroll:true});
    });
    return ()=>cancelAnimationFrame(frame);
  },[defaultOpen]);
  const {title,paths}=section;
  const last=episodeOf(paths.at(-1)!);
  const name=describe(title);
  return <article ref={panel} className={"part "+(open?"revealed":"")} aria-label={name}>
    <button className="part-head" onClick={()=>setOpen(!open)} aria-expanded={open}
      aria-label={(open?"Hide":"Reveal")+" recap for "+name}>
      <span className="preview" aria-hidden="true">
        {(title.backdrop||title.poster) && <img src={asset(title.backdrop||title.poster!)} loading="lazy" alt=""/>}
        {!open && <EyeSlash weight="bold"/>}
      </span>
      <span className="part-title">
        <strong>{name}</strong>
        <small>{title.year && title.year+" · "}{last?"Through episode "+last:"Full spoilers"}</small>
      </span>
      <span className="button secondary reveal">{open?<EyeSlash/>:<Eye/>}{open?"Hide recap":"Reveal recap"}</span>
    </button>
    {open && <Story section={section}/>}
  </article>;
}
function Reader({active,journal,startOpen}:{active:Title;journal:Journal;startOpen:boolean}){
  const movie=active.media_type==="movie";
  const available=accessibleCount(active);
  const [cutoff,setCutoff]=useState(available);
  const [include,setInclude]=useState(!!available);
  const plan=planRecap(journal.titles,active,cutoff,include);
  const selected=plan.find(s=>entryKey(s.title)===entryKey(active));
  const latest=selected?.paths.at(-1);
  const full=latest && !episodeOf(latest);
  const missing=include && (!latest || !full && episodeOf(latest)!==cutoff);
  return <>
    <div className="reader-tools flex flex-wrap items-center gap-3">
      <div className="view-mode">
        <button aria-pressed={!include} onClick={()=>setInclude(false)}>{movie?"Earlier films only":"Past seasons only"}</button>
        <button disabled={!available} aria-pressed={include} onClick={()=>setInclude(true)}>{movie?"Include this film":"Include current season"}</button>
      </div>
      {!movie && !!available && <label className="select cutoff">
        Through episode {cutoff}<CaretDown/>
        <select aria-label="Episode cutoff" value={cutoff} onChange={e=>{setCutoff(Number(e.target.value));setInclude(true);}}>
          {Array.from({length:available},(_,i)=><option key={i} value={i+1}>Through episode {i+1}</option>)}
        </select>
      </label>}
    </div>
    <p className="warning"><EyeSlash/> {movie ?
      "Only films marked watched are eligible. Recaps include the ending." :
      "Finished parts can reveal the ending. The episode cutoff applies to the selected part."}</p>
    {!!missing && <p className="note">{active.recap_paths.length && finished(active) ?
      "This part has a full recap only. Select its final episode to see the ending." :
      "No recap has been published for this point yet. Local progress does not generate new summaries."}</p>}
    {!plan.length && !missing && <p className="note">{movie?"No earlier watched films in this collection.":"No completed earlier seasons in this journal."}</p>}
    <div key={String(include)+"/"+cutoff}>
      {plan.map((section,i)=><Panel key={entryKey(section.title)} section={section} defaultOpen={startOpen&&i===plan.length-1}/>)}
    </div>
  </>;
}
export function Details({journal,work,startOpen}:{journal:Journal;work:Work;startOpen:boolean}){
  const movie=work.type==="movie";
  const [choice,setChoice]=useState(entryKey(work.active));
  const parts=journal.titles.filter(t=>groupKey(t)===groupKey(work.active)).sort(compareEntries);
  const active=parts.find(t=>entryKey(t)===choice)??work.active;
  const picture=active.backdrop??active.poster;
  const label=movie?active.title:work.name;
  return <>
    <div className="detail-intro">
      <div className="backdrop">{picture && <img src={asset(picture)} alt=""/>}</div>
      <div className="wrap">
        <a className="back" href="#home"><ArrowLeft weight="bold"/>Library</a>
        <h1>{label}</h1>
        <div className="metadata">
          {active.year && <span>{active.year}</span>}<span>{movie?"Movie":"Anime"}</span>
          {active.genres?.length && <span>{active.genres.join(", ")}</span>}
        </div>
        {active.premise && <p>{active.premise}</p>}
        <div className="actions">
          <Bookmark work={journal.works.find(w=>w.parts.some(p=>entryKey(p)===choice))??work} journal={journal}/>
          {!movie && <div className="watch-total"><span>{work.watched}{work.total?" of "+work.total:""} episodes watched</span>
            <progress max={work.total||Math.max(1,work.watched)} value={work.watched} aria-label="Series progress"/>
          </div>}
        </div>
      </div>
    </div>
    <section className="wrap seasons">
      <h2>{movie?"Movie recap":"Season recaps"}</h2>
      <div className="progress-tools flex flex-wrap items-center gap-3">
        <label className="select season-picker">
          {describe(active)}<CaretDown weight="bold"/>
          <select aria-label={movie?"Film in collection":"Season or part"} value={choice} onChange={e=>setChoice(e.target.value)}>
            {parts.map(p=><option key={entryKey(p)} value={entryKey(p)}>{describe(p)} · {finished(p)?"Watched":p.last_watched_episode?"Episode "+p.last_watched_episode:"Not started"}</option>)}
          </select>
        </label>
        <WatchCount entry={active} journal={journal}/>
        {!movie && <span className="muted">episodes watched in this part</span>}
      </div>
      <Reader key={choice+":"+active.last_watched_episode} active={active} journal={journal} startOpen={startOpen && choice===entryKey(work.active)}/>
      {work.upcoming && <aside className="next-up">
        <h3>Coming up</h3>
        <p>{work.upcoming.name} · <a href={work.upcoming.source} target="_blank" rel="noreferrer">{work.upcoming.date}</a></p>
        {work.upcoming.note && <small>{work.upcoming.note}</small>}
      </aside>}
    </section>
  </>;
}
