import { BookmarkSimple, CaretDown, Check, Rewind } from "@phosphor-icons/react/ssr";
import { owner, type Work } from "@/library";
import type { Journal } from "./use-library";

export function Brand() {
  const words=owner.site.split(" ");
  return <a href="#home" className="brand" aria-label={owner.site+" home"}>
    <Rewind weight="fill" aria-hidden="true" />
    <span>{words[0]}<b>{words.slice(1).join(" ")}</b></span>
  </a>;
}

export function Bookmark({ work, journal, compact=false }: {work:Work;journal:Journal;compact?:boolean}){
  const saved = journal.changes.saved.includes(work.id);
  const label = saved ? "Remove "+work.name+" from bookmarks":"Bookmark "+work.name;
  return <button type="button" className={compact?"bookmark":"button secondary"} aria-pressed={saved}
    aria-label={label} title={label} onClick={()=>journal.bookmark(work.id)}>
    {saved&&!compact ? <Check weight="bold"/> : <BookmarkSimple weight={saved?"fill":"bold"}/>}
    {!compact && (saved?"Saved":"Save")}
  </button>;
}

export function Picker({label,value,set,options,icon}:{label:string;value:string;set:(s:string)=>void;options:string[];icon?:React.ReactNode}){
  return <label className="select">
    {icon}{value}<CaretDown weight="bold"/>
    <select value={value} aria-label={label} onChange={event=>set(event.target.value)}>
      {options.map(item=><option key={item}>{item}</option>)}
    </select>
  </label>;
}
