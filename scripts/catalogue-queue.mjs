import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

const read=path=>JSON.parse(readFileSync(new URL("../"+path,import.meta.url),"utf8"));
const norm=s=>s.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]/g,"");
const anime = new Set(["Uzumaki","The Wind Rises","Tokyo Godfathers","Scarlet","Altered Carbon: Resleeved",
  "The Lord of the Rings: The War of the Rohirrim","Violet Evergarden: The Movie","Belle",
  "Demon Slayer: Kimetsu no Yaiba Infinity Castle","Jujutsu Kaisen 0"]);
const franchises = {
  "now-you-see-me": /^Now You See Me/, "pitch-perfect": /^Pitch Perfect/, creed:/^Creed\b/,
  "enola-holmes":/^Enola Holmes/, it:/^IT( Chapter Two)?$/, "death-whisperer":/^Death Whisperer/,
  smile:/^Smile\b/, "black-phone":/^(The )?Black Phone/, annabelle:/^Annabelle/, avatar:/^Avatar:/,
  beetlejuice:/^Beetlejuice/, "mission-impossible":/^Mission: Impossible/, "the-platform":/^The Platform/,
  "escape-room":/^Escape Room/, "jack-reacher":/^Jack Reacher/, "quiet-place":/^A Quiet Place/,
  wicked:/^Wicked/, "devil-wears-prada":/^The Devil Wears Prada/, fall:/^Fall( 2:.*)?$/,
  "28-days":/^28 (Days|Years) Later/, oceans:/^Ocean's /, zootopia:/^Zootopia/, gladiator:/^Gladiator/,
  scream:/^Scream\b/, "x-films":/^(X|MaXXXine)$/, "conjuring":/^(The Nun|The Conjuring: Last Rites)$/
};
export function catalogue(items, series, mal, index) {
  const movies = index.titles.filter(t=>t.media_type==="movie");
  const overlap = new Set(mal.filter(t=>t.format.toLowerCase()==="movie").map(t=>norm(t.title)+t.year));
  const ids = new Set();
  const result = [];
  for(const item of items){
    const {title,year,poster,url}=item;
    const film=item.type==="MOVIE";
    const name = title==="Demon Slayer: Kimetsu no Yaiba Infinity Castle" ? title+" I" : title;
    if(film && anime.has(title) && overlap.has(norm(name)+year))continue;
    const original=film && movies.find(t=>item.tmdbId && t.tmdb_id===item.tmdbId ||
      t.year===year && norm(t.title)===norm(title));
    const match=film?undefined:series[url];
    const tmdb=item.tmdbId||original?.tmdb_id;
    const id=original?.external_id || (match?.tvmaze?"tvmaze-"+match.tvmaze:
      tmdb?(film?String(tmdb):"tmdb-"+tmdb):"queue-"+item.idSource.split("/").at(-1));
    const group=film ? original?.series_id || Object.keys(franchises).find(key=>franchises[key].test(title)) : undefined;
    const key=item.type+":"+id;
    if(ids.has(key))throw Error("Check duplicate "+key);
    ids.add(key);
    result.push({id,title,year,film,watched:item.status==="watched",poster,url,tmdb,
      ...(group&&{series:group}),...(anime.has(title)&&{anime:true}), ...match});
  }
  return result;
}
if(process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)){
  const {items}=read(".work/queue.json");
  const data=catalogue(items,read("data/queue-series.json"),read("data/archive-anime.json"),read("data/index.json"));
  if(!data.length) throw Error("Empty Queue export");
  for(const key of Object.keys(read("data/queue-progress.json"))){
    if(!data.some(t=>!t.film && t.id===key))throw Error("Missing tracked series "+key+". Review the mapping before replacing the archive.");
  }
  writeFileSync(new URL("../data/archive-queue.json",import.meta.url),"[\n"+data.map(i=>"  "+JSON.stringify(i)).join(",\n")+"\n]\n");
  console.log(data.length+" Queue records after matching anime films.");
}
