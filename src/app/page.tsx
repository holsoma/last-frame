"use client";

import { MagnifyingGlass, X } from "@phosphor-icons/react/ssr";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { asset, githubOwner, owner, repository } from "@/library";
import { useLibrary } from "./use-library";
import { Brand } from "./controls";
import { Featured } from "./featured";
import { Collection, Upcoming } from "./collection";
import { Details } from "./details";

function onRoute(callback:()=>void) {
  window.addEventListener("hashchange",callback);
  return ()=>window.removeEventListener("hashchange",callback);
}
const routes = [["home","Library"],["bookmarks","Bookmarks"],["upcoming","Upcoming"]];
export default function Home(){
  const journal=useLibrary();
  const route=useSyncExternalStore(onRoute,()=>location.hash.slice(1)||"home",()=>"home");
  const [category,setCategory]=useState<"Anime"|"Western">("Western");
  const [older,setOlder]=useState(false);
  const [query,setQuery]=useState("");
  const [searching,setSearching]=useState(false);
  const [avatarFailed,setAvatarFailed]=useState(false);
  const input=useRef<HTMLInputElement>(null);
  const [segment,id]=route.split("/");
  const path=["home","bookmarks","upcoming","title","recap"].includes(segment)?segment:"home";
  const work=path==="title"||path==="recap"?journal.works.find(w=>w.id===id):undefined;
  const term=query.trim();
  function closeSearch(){
    setQuery(""); setSearching(false); input.current?.blur();
  }
  useEffect(()=>{
    if(searching)input.current?.focus();
  },[searching]);
  useEffect(()=>{
    function key(e:KeyboardEvent){
      if(e.key==="Escape")closeSearch();
      if(e.key==="/" && !e.ctrlKey && !e.metaKey && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)){
        e.preventDefault();setSearching(true);input.current?.focus();
      }
    }
    const unsubscribe=onRoute(()=>{closeSearch();window.scrollTo(0,0);});
    window.addEventListener("keydown",key);
    return ()=>{unsubscribe();window.removeEventListener("keydown",key);};
  },[]);
  useEffect(()=>{
    document.title=(work?.name || routes.find(([r])=>r===path)?.[1] || "Journal")+" | "+owner.site;
  },[work?.name,path]);

  return <>
    <header>
      <div className={"wrap header-inner"+(searching?" searching":"")}>
        <div onClick={closeSearch}><Brand/></div>
        <nav aria-label="Main">
          {routes.map(([slug,title])=><a key={slug} href={"#"+slug}
            aria-current={!term && (path===slug||work && slug==="home")?"page":undefined} onClick={closeSearch}>{title}</a>)}
        </nav>
        <div className="tools">
          <button className="icon mobile-search" aria-label="Open search" onClick={()=>setSearching(true)}><MagnifyingGlass weight="bold"/></button>
          <div className="search" role="search">
            <MagnifyingGlass weight="bold"/>
            <input type="search" placeholder="Search titles..." aria-label="Search titles" ref={input} value={query}
              onChange={e=>{setQuery(e.target.value);window.scrollTo(0,0);}}/>
            {query||searching?<button aria-label="Clear search" onClick={closeSearch}><X weight="bold"/></button>:<kbd>/</kbd>}
          </div>
          <a href={repository} className="user-link" title={"View "+owner.site+" on GitHub"}
            aria-label={"@"+githubOwner+" · Open the "+owner.site+" repository on GitHub"}>
            {avatarFailed?<span aria-hidden="true">{githubOwner[0].toUpperCase()}</span>:
              <img src={"https://github.com/"+githubOwner+".png?size=96"} alt="" width={34} height={34}
                referrerPolicy="no-referrer" onError={()=>setAvatarFailed(true)}/>}
            <b>@{githubOwner}</b>
          </a>
        </div>
      </div>
    </header>
    <main>
      {journal.localOnly && <div className="notice">Browser storage is unavailable. Changes will last until you reload.</div>}
      {term ? <Collection category={category} setCategory={setCategory} older={older} setOlder={setOlder} key="find" journal={journal} saved={false} query={term} clear={closeSearch}/>:
       work ? <Details key={route} journal={journal} work={work} startOpen={path==="recap"}/>:
       path==="upcoming" ? <Upcoming journal={journal}/>:
       <>
         {path!=="bookmarks" && <Featured journal={journal}/>}
         <Collection category={category} setCategory={setCategory} older={older} setOlder={setOlder} key={path} journal={journal} saved={path==="bookmarks"} query="" clear={closeSearch}/>
       </>}
    </main>
    <footer className="wrap">
      <Brand/>
      <div>
        <p>{owner.name}’s journal · <a href={repository+"#readme"}>About Last Frame</a> · <a href={repository+"/generate"}>Use this template</a></p>
        <p>Stills and episode details from <a href="https://www.tvmaze.com/api#licensing">TVmaze</a>, Kitsu, MyAnimeList and official series sites.</p>
        <p className="attribution"><a href="https://www.themoviedb.org/"><img src={asset("tmdb.svg")} width={76} height={10} alt="TMDB"/></a>
          This product uses the TMDB API but is not endorsed or certified by TMDB.</p>
      </div>
    </footer>
  </>;
}
