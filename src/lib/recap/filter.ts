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

export function episodeOf(path: string) {
  return Number(/\/episode-([1-9]\d*)\.json$/.exec(path)?.[1]) || 0;
}

// Only inspect the spoiler-free index here. Never fetch a file and redact it later.
export function eligiblePaths(item: Title, requested = accessibleCount(item)) {
  if (!Number.isInteger(requested) || requested < 1) return [];
  const limit = Math.min(requested, accessibleCount(item));
  if (!limit) return [];
  const complete = finished(item) && limit >= item.last_watched_episode;
  if (item.media_type === "movie") {
    return item.recap_paths.filter(path => complete && path === "movies/" + item.external_id + ".json");
  }
  const dir = "anime/" + item.external_id + "/";
  return item.recap_paths.filter(path => {
    if (path === dir + "season.json") return complete;
    const n = episodeOf(path);
    return n > 0 && n <= limit && path === dir + "episode-" + n + ".json";
  });
}
