import { entryKey, type Title } from "./schema.ts";

export function groupKey(item: Title) {
  return item.series_id ? item.media_type + ":" + item.series_id : entryKey(item);
}

export function compareEntries(a: Title, b: Title) {
  if (a.media_type === "movie") return (a.order ?? a.year ?? 0) - (b.order ?? b.year ?? 0);
  return a.season_number - b.season_number || (a.part_number ?? 1) - (b.part_number ?? 1);
}

export function finished(item: Title) {
  return item.status === "completed" && item.last_watched_episode > 0 &&
    (!item.total_episodes || item.last_watched_episode >= item.total_episodes);
}

export function accessibleCount(item: Title) {
  if (item.status === "planned" || item.media_type === "movie" && !finished(item)) return 0;
  return Math.min(item.episode_number, item.last_watched_episode);
}

// A MAL film retains its MAL ID and anime category.
export function isFilm(item: Pick<Title,"media_type"|"format">) {
  return item.media_type === "movie" || item.format?.toLowerCase() === "movie";
}

export function eligiblePaths(item: Title, requested = accessibleCount(item)) {
  if (!Number.isInteger(requested) || !finished(item) ||
      Math.min(requested, accessibleCount(item)) < item.last_watched_episode) return [];
  const path = item.media_type === "movie" ? "movies/" + item.external_id + ".json" :
    item.media_type + "/" + item.external_id + "/season.json";
  return item.recap_paths.includes(path) ? [path] : [];
}
