import { CaretLeft, CaretRight, Play } from "@phosphor-icons/react/ssr";
import { useRef, useState } from "react";
import { asset, describe } from "@/library";
import { Bookmark } from "./controls";
import type { Journal } from "./use-library";

const order=["emily","ginny","rookie","frieren","mushoku"];
export function Featured({journal}:{journal:Journal}){
  const [index,setIndex]=useState(0);
  const touch=useRef<[number,number]|null>(null);
  const candidates=journal.works.filter(w=>w.current && w.active.backdrop);
  const chosen=order.flatMap(slug=>candidates.filter(w=>w.slug===slug));
  const slides=chosen.length ? chosen : candidates.slice(0,5);
  if(!slides.length)return null;
  const work=slides[index%slides.length];
  const {active,slug,name}=work;
  const shift=(delta:number)=>setIndex(i=>(i+delta+slides.length)%slides.length);
  const movie=work.type==="movie";
  const useLogo=!movie && order.includes(slug);
  const tv=work.type==="tv";
  const release=work.recent ?? work.upcoming;
  const guide=tv && work.guide && !work.watched && !journal.affected.some(p=>p.series_id===slug) ? work.guide : null;
  const picture=active.backdrop || active.poster;
  return <section className="featured" aria-label="Featured recaps" aria-roledescription="carousel"
    onTouchStart={e=>{touch.current=[e.touches[0].clientX,e.touches[0].clientY];}}
    onTouchEnd={e=>{
      if(!touch.current)return;
      const dx=e.changedTouches[0].clientX-touch.current[0];
      const dy=e.changedTouches[0].clientY-touch.current[1];
      if(Math.abs(dx)>55 && Math.abs(dx)>2*Math.abs(dy))shift(dx<0?1:-1);
      touch.current=null;
    }}>
    <div className="backdrop" key={work.id}>{picture && <img alt="" className={slug} src={asset(picture)} fetchPriority="high"/>}</div>
    <div className="wrap feature-inner">
      <div className="feature-content" aria-live="polite">
        <div className="eyebrow"><i className="speed-lines"/> {work.recent?"New on Netflix":tv?"Returning soon":movie?"Film recap":"Pick up where you left off"}</div>
        <h1 className={useLogo?"series-logo "+slug:"poster-type"}>
          {useLogo?<img src={asset("art/"+slug+"-logo.webp")} alt={name} fetchPriority="high"/>:name}
        </h1>
        <div className="metadata">
          {tv && release?<><span>{release.name}</span><span>{release.date}</span></>:movie?<><span>{active.year ?? "Movie"}</span><span>Watched</span></>:<>
            <span>{describe(active)}</span><span>{work.watched}{work.total?" of "+work.total:""} watched</span>
          </>}
          {active.genres?.[0] && <span>{active.genres[0]}</span>}
        </div>
        {active.premise && <p>{active.premise}</p>}
        <div className="actions">
          <a className="button primary" href={(tv?"#title/":"#recap/")+work.id}><Play weight="fill"/>{guide?"Season "+guide.season+" recap":tv?"View episodes":"Read recap"}</a>
          <Bookmark work={work} journal={journal}/>
        </div>
      </div>
      {slides.length>1 && <div className="carousel-controls">
        <div className="dots">{slides.map((w,i)=><button key={w.id} aria-label={"Show "+w.name}
          aria-pressed={w.id===work.id} onClick={()=>setIndex(i)}/>)}</div>
        <div className="arrows">
          <button className="icon" aria-label="Previous featured recap" onClick={()=>shift(-1)}><CaretLeft weight="bold"/></button>
          <button className="icon" aria-label="Next featured recap" onClick={()=>shift(1)}><CaretRight weight="bold"/></button>
        </div>
      </div>}
    </div>
  </section>;
}
