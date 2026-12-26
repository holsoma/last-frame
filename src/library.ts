import index from "../data/index.json";
import releases from "../data/releases.json";
import { indexSchema, entryKey, type Title, type TrackedEntry } from "./lib/recap/schema.ts";
import { compareEntries, groupKey } from "./lib/recap/filter.ts";
export { default as owner } from "../data/profile.json";

export const prefix = process.env.NEXT_PUBLIC_BASE_PATH || "";
export const asset = (path: string) => path.startsWith("https://") ? path : prefix + "/" + path.replace(/^\//,"");
export const originals = indexSchema.parse(index).titles;
type Release = { name: string; date: string; source: string; note?: string };
const extras: Record<string, {aliases: string[]; upcoming?: Release}> = releases;

export type Work = {
  id: string;
  slug: string;
  name: string;
  type: "anime" | "movie";
  parts: Title[];
  active: Title;
  watched: number;
  total: number;
  upcoming?: Release;
  aliases: string[];
};

export const describe = (entry: Title) => entry.media_type === "movie" ? entry.title :
  entry.label ?? "Season " + entry.season_number + (entry.part_number && entry.part_number > 1 ? " · Part " + entry.part_number : "");
export function asTitle(row: TrackedEntry): Title {
  return {...row, episode_number:row.last_watched_episode, last_synced_hash:"local",recap_paths:[]};
}
export function withProgress(original: Title, value: number): Title {
  const count = Math.min(original.total_episodes || 100000, Math.max(0,Math.trunc(value)));
  return {...original, last_watched_episode: count,
    status: !count ? "planned" : count === original.total_episodes ? "completed" : "watching"};
}
export function collect(titles: Title[]): Work[] {
  const groups = new Map<string,Title[]>();
  for (const entry of titles) {
    const key = entry.media_type === "movie" ? entryKey(entry) : groupKey(entry);
    const group = groups.get(key) ?? [];
    group.push(entry);
    groups.set(key,group);
  }
  return Array.from(groups, ([id,parts]) => {
    parts.sort(compareEntries);
    const first = parts[0];
    const slug = first.series_id ?? first.external_id;
    const active = parts.findLast(p => p.last_watched_episode > 0) ?? first;
    const watched = parts.reduce((total,p)=>total+p.last_watched_episode,0);
    const total = parts.reduce((sum,p)=>sum+(p.total_episodes || 0),0);
    const extra = first.media_type === "anime" ? extras[slug] : undefined;
    return {id, slug, name:first.media_type === "anime" ? first.series_title || first.title : first.title,
      type:first.media_type, parts, active, watched, total, aliases:extra?.aliases ?? [], upcoming:extra?.upcoming};
  });
}
export function status(work: Work) {
  if (work.parts.every(p => p.status === "completed")) return "Caught up";
  if (work.active.status === "on_hold") return "On hold";
  if (work.active.status === "dropped") return "Dropped";
  return work.watched ? "Watching" : "Planned";
}
