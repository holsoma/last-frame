import type { Title } from "./schema.ts";
import { isFilm } from "./filter.ts";

export function lastEpisode(item: Title) {
  const n = item.last_watched_episode;
  if (!n || isFilm(item) || item.status === "planned" || (item.total_episodes && n > item.total_episodes)) return;
  const season = item.season_number;
  if (item.tvmaze_id) {
    return {
      provider: "TVmaze",
      url: "https://api.tvmaze.com/shows/" + item.tvmaze_id + "/episodebynumber?season=" + season + "&number=" + n,
      fallback: "https://www.tvmaze.com/shows/" + item.tvmaze_id + "/_/episodes#S" + season,
      number: n, season
    };
  }
  if (item.media_type === "anime" && /^\d+$/.test(item.external_id)) {
    return {
      provider: "MyAnimeList",
      fallback: "https://myanimelist.net/anime/" + item.external_id + "/_/episode/" + n,
      number: n, season
    };
  }
}

type Episode = NonNullable<ReturnType<typeof lastEpisode>>;

// Discard a response for a different episode. Never use a series summary as a substitute.
export function synopsis(episode: Episode, value: unknown) {
  if(episode.provider!=="TVmaze" || !value || typeof value !== "object") return;
  const row = value as Record<string, unknown>;
  if (row.number !== episode.number || row.season !== episode.season) return;
  const url = typeof row.url === "string" && /^https:\/\/www\.tvmaze\.com\/episodes\/\d+\//.test(row.url)
    ? row.url : episode.fallback;
  const text = row.summary;
  return {url, text: typeof text === "string" ? text.replace(/<[^>]*>/g, " ").replace(/\s+/g," ").trim() : ""};
}
