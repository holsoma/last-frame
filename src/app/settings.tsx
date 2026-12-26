import { useState, type FormEvent } from "react";
import { ArrowUpRight, DownloadSimple, FileArrowUp, Plus } from "@phosphor-icons/react/ssr";
import existingRequests from "../../data/requests.json";
import { asset, owner } from "@/library";
import { entryKey, trackedEntrySchema, type TrackedEntry } from "@/lib/recap/schema";
import { parseQueue } from "@/lib/trackers/queue";
import type { Journal } from "./use-library";

function download(rows:TrackedEntry[]|string[],filename="manual.json"){
  const url=URL.createObjectURL(new Blob([JSON.stringify(rows,null,2)+"\n"],{type:"application/json"}));
  const link=document.createElement("a");
  link.href=url; link.download=filename; link.click();
  setTimeout(()=>URL.revokeObjectURL(url),5000);
}
export function Settings({journal}:{journal:Journal}){
  const [preview,setPreview]=useState<TrackedEntry[]>([]);
  const [message,setMessage]=useState("");
  const [media,setMedia]=useState("anime");
  const [reset,setReset]=useState(false);
  async function select(file?:File){
    setMessage("");setPreview([]);
    if(!file)return;
    try{
      if(file.size>5000000)throw new Error("Choose a file smaller than 5 MB.");
      const rows=parseQueue(await file.text(),file.name.toLowerCase().endsWith(".csv")?"csv":"json");
      if(!rows.length)throw new Error("No titles found. Check the column headings.");
      setPreview(rows);
    }catch(e){setMessage(e instanceof Error?e.message:"Could not read this export.");}
  }
  function add(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    const values=new FormData(event.currentTarget);
    const title=String(values.get("title")).trim();
    const id=String(values.get("id")).trim();
    const watched=Number(values.get("watched")||0);
    const total=Number(values.get("total")||1);
    if(!title || !id || watched>total){setMessage("Enter a title, ID and a count within the episode total.");return;}
    const season=Number(values.get("season"));
    const row=trackedEntrySchema.safeParse({
      media_type:media,title,external_id:media==="tv"?"tvmaze-"+id+"-s"+season:id,season_number:media==="movie"?0:season,
      last_watched_episode:watched,total_episodes:total,status:watched===total?"completed":watched?"watching":"planned",
      ...(media==="movie"&&{tmdb_id:Number(id)}),
      ...(media==="tv"&&{tvmaze_id:Number(id),series_id:"tvmaze-"+id}),
      ...(values.get("series")&&{series_id:values.get("series")})
    });
    if(!row.success){setMessage("Check the entry. Group names can use letters, numbers, hyphens and underscores.");return;}
    journal.importList([row.data]);setPreview([]);setMessage(title+" saved in this browser.");
    event.currentTarget.reset();
  }
  return <section className="wrap separate settings">
    <h1>Import &amp; settings</h1>
    <p className="muted mt-3">This is {owner.name}’s public journal. Your changes stay in this browser.</p>
    <div className="grid gap-9 lg:grid-cols-2">
      <div>
        <h2>Import from Queue</h2>
        <p>Choose a JSON or CSV export with titles and watch status. Include TMDB film IDs, or TVmaze show IDs with season and episode counts.</p>
        <label className="file-picker">
          <FileArrowUp size={26}/>Choose a JSON or CSV file
          <input type="file" accept=".json,.csv" aria-label="Choose Queue export" onChange={e=>void select(e.target.files?.[0])}/>
        </label>
        {preview.length>0 && <div className="preview-list">
          <h3>{preview.length} titles · {preview.filter(i=>i.status==="completed").length} watched</h3>
          <ul>{preview.slice(0,5).map(item=><li key={entryKey(item)}>{item.title}</li>)}</ul>
          <button className="button primary" onClick={()=>{
            journal.importList(preview);setMessage("Imported "+preview.length+" titles in this browser.");setPreview([]);
          }}>Apply import</button>
        </div>}
        <h2>Film requests</h2>
        {journal.changes.requests.length?<><ul>{journal.changes.requests.map(id=><li key={id}>
          {journal.titles.find(t=>entryKey(t)===id)?.title??id} · <button type="button" className="underline" onClick={()=>journal.requestFilm(id)}>Remove</button>
        </li>)}</ul>
        <p>Save this file in <code>data/</code> in your copy of Last Frame. Run Sync recaps to process watched films. Save any local watch changes too.</p>
        <button className="button secondary mt-4" onClick={()=>download([...new Set([...existingRequests,...journal.changes.requests])],"requests.json")}><DownloadSimple/>Save requests.json</button></>:
        <p>Open a watched film and add it to your request list. Requests stay in this browser until you download the list.</p>}
        <h2>Local changes</h2>
        <p>{journal.affected.length} progress updates and {journal.changes.saved.length} bookmarks. To generate recaps in your own repository, put the download in <code>data/imports/</code> and run Sync recaps.</p>
        <div className="flex flex-wrap gap-3 mt-4">
          <button disabled={!journal.affected.length} onClick={()=>download(journal.affected.map(i=>trackedEntrySchema.parse(i)))} className="button secondary"><DownloadSimple/>Save manual.json</button>
          <button className="button secondary" disabled={!journal.affected.length&&!journal.changes.saved.length&&!journal.changes.requests.length} onClick={()=>setReset(!reset)}>{reset?"Cancel":"Reset"}</button>
        </div>
        {reset && <p>Remove local updates, requests and bookmarks? <button className="underline" onClick={()=>{journal.reset();setReset(false);setMessage("Restored the published watch list.");}}>Confirm reset</button></p>}
      </div>
      <form onSubmit={add}>
        <h2>Record progress</h2>
        <p>Use a MyAnimeList ID for anime, a TVmaze show ID for Western series or a TMDB ID for films.</p>
        <div className="view-mode mt-4">
          <button type="button" aria-pressed={media==="anime"} onClick={()=>setMedia("anime")}>Anime</button>
          <button type="button" aria-pressed={media==="tv"} onClick={()=>setMedia("tv")}>Western TV</button>
          <button type="button" aria-pressed={media==="movie"} onClick={()=>setMedia("movie")}>Film</button>
        </div>
        <div className="grid grid-cols-2 gap-4 my-5" key={media}>
          <label className="col-span-2">Title<input name="title" required maxLength={180}/></label>
          <label>{media==="movie"?"TMDB":media==="tv"?"TVmaze":"MAL"} ID<input name="id" required pattern="[1-9][0-9]*" inputMode="numeric" maxLength={12}/></label>
          <label>Group (optional)<input name="series" placeholder="e.g. titan"/></label>
          {media!=="movie"?<>
            <label>Season<input type="number" name="season" required min={1} max={1000} defaultValue={1}/></label>
            <label>Total episodes<input type="number" name="total" required min={1} max={10000}/></label>
            <label>Episodes watched<input type="number" name="watched" required min={0} defaultValue={0}/></label>
          </>:<label className="flex items-center gap-2"><input type="checkbox" name="watched" value={1}/>Watched</label>}
        </div>
        <button className="button primary"><Plus weight="bold"/>Save progress</button>
      </form>
    </div>
    {message&&<p className="feedback" role="status">{message} <a href="#home">Open library</a></p>}
    <div className="credits">
      <h2>Sources &amp; hosting</h2>
      <div className="flex flex-wrap gap-5 my-5">
        {owner.mal&&<a href={owner.mal} rel="noreferrer" target="_blank">MyAnimeList <ArrowUpRight/></a>}
        {owner.queue&&<a href={owner.queue} rel="noreferrer" target="_blank">Queue <ArrowUpRight/></a>}
        <a href="https://github.com/holsoma/last-frame/generate" target="_blank" rel="noreferrer">Use this template <ArrowUpRight/></a>
        <a href="https://github.com/holsoma/last-frame/blob/main/SETUP.md" rel="noreferrer" target="_blank">Sync setup <ArrowUpRight/></a>
      </div>
      <p>Anime episode details from Kitsu and MyAnimeList via Jikan. Episode stills and data from <a href="https://www.tvmaze.com/api#licensing">TVmaze</a> and official series sites. Artwork via MetaHub and TMDB.</p>
      <a href="https://www.themoviedb.org/" className="mt-6"><img alt="TMDB" width="108" height="14" src={asset("tmdb.svg")}/></a>
      <p>This product uses the TMDB API but is not endorsed or certified by TMDB.</p>
    </div>
  </section>;
}
