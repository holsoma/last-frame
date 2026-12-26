import { z } from "zod";
import type { TrackedEntry } from "../trackers/types.ts";
import type { MetadataProvider, MovieMetadata, SeasonMetadata } from "./types.ts";

const identity = z.object({
  id: z.number().int().positive(),
  title: z.string().trim().min(1),
  release_date: z.string().nullish()
});
const movieSchema = identity.extend({
  overview: z.string().trim().min(1),
  poster_path: z.string().nullish(),
  backdrop_path: z.string().nullish(),
  belongs_to_collection: z.object({ id: z.number().int().positive(), name: z.string() }).nullish()
});

const seasonSchema = z.object({
  season_number: z.number().int().positive(),
  overview: z.string().nullish(),
  episodes: z.array(z.object({
    episode_number: z.number().int().positive(),
    overview: z.string().nullish(),
    still_path: z.string().nullish()
  }))
});

function still(path: string) {
  return "https://image.tmdb.org/t/p/w780" + path;
}

export class TmdbProvider implements MetadataProvider {
  private readonly apiKey: string;
  private readonly request: typeof fetch;

  constructor(apiKey: string, request = fetch) {
    this.apiKey = apiKey;
    this.request = request;
  }

  private async get(path: string, params: Record<string, string> = {}) {
    if (!this.apiKey) throw new Error("TMDB_API_KEY is required for TV and film recaps.");
    const url = new URL("https://api.themoviedb.org/3/" + path);
    url.search = new URLSearchParams({ language: "en-US", ...params }).toString();
    const headers = new Headers();
    if (this.apiKey.includes(".")) headers.set("Authorization", "Bearer " + this.apiKey);
    else url.searchParams.set("api_key", this.apiKey);
    const response = await this.request(url.href, {
      headers, redirect: "error", signal: AbortSignal.timeout(25000)
    }).catch(() => { throw new Error("TMDB request failed."); });
    if (!response.ok) throw new Error("TMDB returned HTTP " + response.status);
    return response.json();
  }

  private async resolve(entry: TrackedEntry) {
    if (entry.tmdb_id) return entry.tmdb_id;
    if (/^[1-9]\d*$/.test(entry.external_id)) return Number(entry.external_id);
    const data = await this.get("search/movie", {
      query: entry.title,
      ...(entry.year && { primary_release_year: String(entry.year) })
    });
    // Only compare identity fields. Do not pass possible sequels or remakes to Codex.
    const candidates = z.array(identity).parse(data.results).filter(result =>
      result.title.toLowerCase() === entry.title.trim().toLowerCase() &&
      (!entry.year || result.release_date?.startsWith(entry.year + "-")));
    if (candidates.length !== 1 || data.total_pages > 1)
      throw new Error("Provide tmdb_id for an unambiguous match to " + entry.title);
    return candidates[0].id;
  }

  async season(entry: TrackedEntry): Promise<SeasonMetadata> {
    if (entry.media_type !== "tv" || !entry.tmdb_id || !entry.season_number ||
        entry.status !== "completed" || !entry.last_watched_episode ||
        (entry.total_episodes && entry.last_watched_episode !== entry.total_episodes))
      throw new Error("TV metadata requires a completed season and a TMDB show ID.");
    const data = seasonSchema.parse(await this.get("tv/" + entry.tmdb_id + "/season/" + entry.season_number));
    if (data.season_number !== entry.season_number || data.episodes.length !== entry.last_watched_episode ||
        data.episodes.some((episode, i) => episode.episode_number !== i + 1))
      throw new Error("TMDB returned a different season or episode count.");
    const plot = data.episodes.map(episode => episode.overview?.trim()).filter(Boolean);
    const synopsis = plot.join("\n") || data.overview?.trim();
    if (!synopsis) throw new Error("No TMDB season synopsis for " + entry.title);
    const stills = data.episodes.flatMap(episode => episode.still_path ? [still(episode.still_path)] : []).slice(-4);
    return { source: "tmdb", synopsis, ...(stills.length && { stills }) };
  }

  async movie(entry: TrackedEntry): Promise<MovieMetadata> {
    if (entry.media_type !== "movie" || entry.status !== "completed" || entry.last_watched_episode !== 1)
      throw new Error("Movie metadata requires a watched film.");
    const id = await this.resolve(entry);
    const data = movieSchema.parse(await this.get("movie/" + id));
    if (data.id !== id) throw new Error("TMDB returned a different movie.");
    const year = data.release_date?.match(/^\d{4}/)?.[0];
    // Joining on this ID connects watched films without fetching a collection
    // response, which would include synopses for unwatched sequels.
    const collection = data.belongs_to_collection;
    return {
      tmdb_id: id, title: data.title, synopsis: data.overview,
      ...(year && { year: Number(year) }),
      ...(data.poster_path && { poster: "https://image.tmdb.org/t/p/w500" + data.poster_path }),
      ...(data.backdrop_path && { stills: [still(data.backdrop_path)] }),
      ...(collection && { collection_id: collection.id, collection_name: collection.name })
    };
  }
}
