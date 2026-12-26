import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowUpRight, CaretDown, Check, Eye, EyeSlash, Minus, Plus } from "@phosphor-icons/react/ssr";
import { asset, describe, type Work } from "@/library";
import { entryKey, type Beats, type Title } from "@/lib/recap/schema";
import { accessibleCount, compareEntries, groupKey, finished, isFilm } from "@/lib/recap/filter";
import { planRecap, readSection, type Section } from "@/lib/recap/assembler";
import type { Journal } from "./use-library";
import { lastEpisode, resolveEpisode, type Summary } from "@/lib/recap/episode";
import { Bookmark } from "./controls";

function WatchCount({entry,journal}:{entry:Title;journal:Journal}){
  const n=entry.last_watched_episode;
  const max=entry.total_episodes;
  const change=(v:number)=>journal.setCount(entry,v);
  if(isFilm(entry))return <button className="button secondary" aria-pressed={!!n} onClick={()=>change(n?0:1)}>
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
    <h4>Where things left off</h4>
    <p>{beats.where_things_left_off}</p>
    <h4>Key moments</h4>
    <div className={"events "+(images.length===1?"single":"")}>
      {images.length===1 && <img src={asset(images[0])} alt=""/>}
      {beats.key_events_and_twists.map((line,i)=><figure key={i}>
        {images.length>1 && images[i] && <img src={asset(images[i])} alt=""/>}
        <figcaption><b>{String(i+1).padStart(2,"0")}</b>{line}</figcaption>
      </figure>)}
    </div>
    <div className="grid gap-5 md:grid-cols-2">
      <div><h4>Who to remember</h4>{beats.active_characters_threads.map((line,i)=><p key={i}>{line}</p>)}</div>
      <div><h4>What to remember</h4>{beats.things_to_remember.map((line,i)=><p key={i}>{line}</p>)}</div>
    </div>
  </div>;
}

type Content=Awaited<ReturnType<typeof readSection>>;
function Story({section}:{section:Section}){
  const [data,setData]=useState<Content|null>(null);
  const [failed,setFailed]=useState(false);
  const [version,setVersion]=useState(0);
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
  return <BeatList beats={data.beats} images={data.records[0].stills??[]}/>;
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
  const {title}=section;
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
        <small>{title.media_type==="tv"?title.last_watched_episode+" episodes · ":title.year && title.year+" · "}Full spoilers</small>
      </span>
      <span className="button secondary reveal">{open?<EyeSlash/>:<Eye/>}{open?"Hide recap":"Reveal recap"}</span>
    </button>
    {open && <Story section={section}/>}
  </article>;
}
let noteIndex:Promise<string[]>|undefined;
async function readNote(key:string){
  if(!/^[1-9]\d*-[1-9]\d*$/.test(key))return;
  noteIndex??=fetch(asset("recaps/notes.json")).then(async r=>{
    if(!r.ok)throw Error();
    return r.json() as Promise<string[]>;
  }).catch(()=>{noteIndex=undefined;return [];});
  if(!(await noteIndex).includes(key))return;
  const result=await fetch(asset("recaps/notes/"+key+".json"));
  if(result.ok)return result.json();
}

function EpisodeCard({active}:{active:Title}){
  const [open,setOpen]=useState(false);
  const [data,setData]=useState<Summary>();
  const [failed,setFailed]=useState(false);
  const [broken,setBroken]=useState(false);
  const [version,setVersion]=useState(0);
  const episode=lastEpisode(active);
  const source=JSON.stringify(episode);
  useEffect(()=>{
    if(!open||!source)return;
    const controller=new AbortController();
    resolveEpisode(JSON.parse(source),controller.signal,readNote).then(result=>{
      if(controller.signal.aborted)return;
      if(result?.text)setData(result);
      else setFailed(true);
    }).catch(()=>{if(!controller.signal.aborted)setFailed(true);});
    return ()=>controller.abort();
  },[open,source,version]);
  if(!episode)return null;
  return <article className="part episode-card">
    <button className="part-head" onClick={()=>{setOpen(!open);setFailed(false);}} aria-expanded={open}>
      <span className="part-title"><strong>Last watched · Episode {episode.number}</strong>
        <small>{describe(active)} · Spoilers for this episode</small></span>
      <span className="button secondary reveal">{open?<EyeSlash/>:<Eye/>}{open?"Hide synopsis":"Show synopsis"}</span>
    </button>
    {open&&<div className="synopsis">
      {data?.image&&!broken&&<img src={data.image} alt="" referrerPolicy="no-referrer" onError={()=>setBroken(true)}/>}
      <div>
        {data?.title&&<h3>{data.title}</h3>}
        {failed?<p role="status">There’s no verified synopsis for this episode yet.
          {finished(active)&&!!active.recap_paths.length&&" The season recap below covers the ending."}
          {" "}<button className="underline" onClick={()=>{setFailed(false);setVersion(version+1);}}>Try again</button>
        </p>:<p role="status">{data?.text??"Loading synopsis…"}</p>}
        {data&&<small>{data.provider}{data.provider==="TVmaze"&&<> · <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer">CC BY-SA 4.0</a></>}</small>}
      </div>
    </div>}
  </article>;
}
function Reader({active,journal,startOpen,work}:{active:Title;journal:Journal;startOpen:boolean;work:Work}){
  const movie=isFilm(active);
  const key=entryKey(active);
  const plan=planRecap(journal.titles,active,accessibleCount(active),true);
  const unknown=work.seen && !work.watched && !work.parts.some(p=>journal.affected.some(i=>entryKey(i)===entryKey(p)));
  const request=journal.changes.requests.includes(key);
  const noRecap=!active.recap_paths.length;
  return <>
    {!movie&&!active.last_watched_episode&&<p className="note">{unknown?
      "Queue marks this series as watched without an episode number. Choose the last episode you finished for its synopsis.":
      "Set the number of episodes you’ve finished to see your last episode’s synopsis."}</p>}
    {!movie && <EpisodeCard active={active}/>}
    {!!plan.length&&<p className="warning"><EyeSlash/> Recaps include the ending. Reveal only the parts you’ve finished.</p>}
    {plan.toReversed().map((section,i)=><Panel key={entryKey(section.title)} section={section} defaultOpen={startOpen&&i===0}/>)}
    {movie&&noRecap&&<div className="note">
      {finished(active)?<>
        <p>{request?"Saved in your local request list. Download requests.json from Import & settings.":"Film recaps are available on request."}</p>
        <div className="flex flex-wrap gap-3 mt-4">
          <button className="button secondary" aria-pressed={request} onClick={()=>journal.requestFilm(key)}>
            {request?<Check/>:<Plus/>}{request?"Remove request":"Add to recap requests"}
          </button>
          {request&&<a className="button secondary" href="#settings">Import &amp; settings</a>}
        </div></>:<p>Mark this film as watched to request its recap.</p>}
    </div>}
    {work.url && <a href={work.url} className="source journal-link" rel="noreferrer" target="_blank">View on Queue <ArrowUpRight/></a>}
  </>;
}
export function Details({journal,work,startOpen}:{journal:Journal;work:Work;startOpen:boolean}){
  const movie=work.type==="movie";
  const [choice,setChoice]=useState(entryKey(work.active));
  const parts=journal.titles.filter(t=>groupKey(t)===groupKey(work.active)).sort(compareEntries);
  const active=parts.find(t=>entryKey(t)===choice)??work.active;
  const picture=active.backdrop??active.poster?.replace(/\/r\/\d+x\d+\//,"/").split("?s=")[0];
  const focus=journal.works.find(w=>w.parts.some(p=>entryKey(p)===choice))??work;
  const release=focus.upcoming??focus.recent;
  const label=movie?active.title:work.name;
  return <>
    <div className="detail-intro">
      <div className="backdrop">{picture && <img src={asset(picture)} alt="" onError={e=>{
        if(active.poster && !e.currentTarget.src.endsWith(active.poster))e.currentTarget.src=asset(active.poster);
      }}/>}</div>
      <div className="wrap">
        <a className="back" href="#home"><ArrowLeft weight="bold"/>Library</a>
        <h1>{label}</h1>
        <div className="metadata">
          {active.year && <span>{active.year}</span>}<span>{movie?"Film":work.category+" series"}</span>
          {active.genres?.length && <span>{active.genres.join(", ")}</span>}
        </div>
        {active.premise && <p>{active.premise}</p>}
        <div className="actions">
          <Bookmark work={focus} journal={journal}/>
          {!movie && work.seen && !work.watched?<span className="muted">Watched on Queue · Episode unknown</span>:!movie && <div className="watch-total"><span>{work.watched}{work.total?" of "+work.total:""} episodes watched</span>
            <progress max={work.total||Math.max(1,work.watched)} value={work.watched} aria-label="Series progress"/>
          </div>}
        </div>
      </div>
    </div>
    <section className="wrap seasons">
      <h2>{movie?"Film recap":"Season recaps"}</h2>
      <div className="progress-tools flex flex-wrap items-center gap-3">
        <label className="select season-picker">
          {describe(active)}<CaretDown weight="bold"/>
          <select aria-label={movie?"Film in collection":"Season or part"} value={choice} onChange={e=>setChoice(e.target.value)}>
            {parts.map(p=><option key={entryKey(p)} value={entryKey(p)}>{describe(p)} · {finished(p)?"Watched":p.last_watched_episode?"Episode "+p.last_watched_episode:work.seen?"No count":"Not started"}</option>)}
          </select>
        </label>
        <WatchCount entry={active} journal={journal}/>
        {!movie && <span className="muted">episodes watched</span>}
        {!movie && !!active.total_episodes && !finished(active) && <button className="button secondary finish" onClick={()=>journal.setCount(active,active.total_episodes!)}><Check/>Mark finished</button>}
      </div>
      <Reader key={choice+":"+active.last_watched_episode} active={active} journal={journal} work={focus} startOpen={startOpen && choice===entryKey(work.active)}/>
      {focus.note && <p className="note">{focus.note}</p>}
      {release && <aside className="next-up">
        <h3>{work.upcoming?"Coming up":"New release"}</h3>
        <p>{release.name} · <a href={release.source} target="_blank" rel="noreferrer">{release.date}</a></p>
        {release.note && <small>{release.note}</small>}
      </aside>}
    </section>
  </>;
}
