import { z } from "zod";
import type { TrackedEntry } from "../trackers/types.ts";
import type { EpisodeMetadata, MetadataProvider, SeasonMetadata } from "./types.ts";

const jikanRecord = z.object({
  mal_id: z.number().int().optional(),
  title: z.string().nullish(),
  synopsis: z.string().nullish()
});
const aniMedia = z.object({
  id: z.number().int().positive(),
  title: z.object({ english: z.string().nullish(), romaji: z.string().nullish() }).optional(),
  description: z.string().nullish()
});
const aniEpisode = z.object({ episode: z.number().int(), airingAt: z.number().int() });
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

function malId(entry: TrackedEntry) {
  if (entry.media_type !== "anime" || !/^[1-9]\d*$/.test(entry.external_id))
    throw new Error("Expected a numeric anime MAL ID.");
  return Number(entry.external_id);
}

function plain(text?: string | null) {
  return (text ?? "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

export class JikanProvider implements MetadataProvider {
  private readonly request: typeof fetch;
  private readonly identities = new Map<number, z.infer<typeof aniMedia>>();
  private nextRequest = 0;
  constructor(request = fetch) {
    this.request = request;
  }

  private async get(url: string, init: RequestInit = {}) {
    const start = Math.max(this.nextRequest, Date.now());
    this.nextRequest = start + 1100;
    if (start > Date.now()) await wait(start - Date.now());
    const run = () => this.request(url, { ...init, signal: AbortSignal.timeout(20000) });
    let response = await run().catch(async () => {
      await wait(1500);
      return run();
    });
    if (response.status === 429) {
      const seconds = Number(response.headers.get("retry-after") || "3");
      if (Number.isFinite(seconds) && seconds <= 60) {
        await wait(Math.max(seconds, 1) * 1000);
        response = await run();
      }
    }
    if (!response.ok) throw new Error("Anime metadata service returned HTTP " + response.status);
    return (await response.json()).data;
  }

  private async jikan(path: string) {
    const data = await this.get("https://api.jikan.moe/v4/anime/" + path);
    return jikanRecord.parse(data);
  }

  private async anilist(query: string, variables: Record<string, number>) {
    return this.get("https://graphql.anilist.co", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query, variables })
    });
  }

  private async schedule(id: number, episode: number) {
    let identity = this.identities.get(id);
    if (!identity) {
      const data = await this.anilist("query($id:Int!){Media(idMal:$id,type:ANIME){id title{english romaji}}}", { id });
      identity = aniMedia.parse(data.Media);
      this.identities.set(id, identity);
    }
    // AniList cannot filter streamingEpisodes by number. Fetching that list
    // would disclose future titles. Request only the precise airing instead.
    const data = await this.anilist(
      "query($media:Int!,$episode:Int!){AiringSchedule(mediaId:$media,episode:$episode){episode airingAt}}",
      { media: identity.id, episode }
    ).catch(() => null);
    // Some older shows have no recorded airing calendar. Preserve the exact
    // title for identification, without supplying unaired plot details.
    const series = plain(identity.title?.english || identity.title?.romaji);
    if (!data?.AiringSchedule) return { series };
    const record = aniEpisode.parse(data.AiringSchedule);
    if (record.episode !== episode) throw new Error("AniList returned a different episode.");
    return { series, aired: new Date(record.airingAt * 1000).toISOString().slice(0, 10) };
  }

  async episode(entry: TrackedEntry, episode: number): Promise<EpisodeMetadata> {
    const id = malId(entry);
    if (entry.status === "planned" || !Number.isInteger(entry.last_watched_episode) ||
        !Number.isInteger(episode) || episode < 1 ||
        episode > entry.last_watched_episode || (entry.total_episodes && episode > entry.total_episodes))
      throw new Error("Episode is outside the watched range.");
    const record = await this.jikan(id + "/episodes/" + episode).catch(() => undefined);
    if (record?.mal_id !== undefined && record.mal_id !== episode)
      throw new Error("Jikan returned a different episode.");
    const synopsis = plain(record?.synopsis);
    const title = plain(record?.title) || "Episode " + episode;
    if (synopsis) return { episode_number: episode, title, synopsis, source: "jikan" };

    const fallback = await this.schedule(id, episode).catch(() => undefined);
    if (!fallback?.aired && !fallback?.series && !record?.title)
      throw new Error("No metadata for MAL " + id + " episode " + episode);
    const identity = !record?.title && fallback?.series ? fallback.series + ", " + title : title;
    // No AniList episode synopsis exists. Keep that field empty instead of
    // substituting a whole-season description for an unfinished season.
    return {
      episode_number: episode,
      title: fallback?.aired ? identity + " (aired " + fallback.aired + ")" : identity,
      synopsis: "", source: fallback ? "anilist" : "jikan"
    };
  }

  async season(entry: TrackedEntry): Promise<SeasonMetadata> {
    const id = malId(entry);
    if (entry.status !== "completed" || !entry.last_watched_episode ||
        (entry.total_episodes && entry.last_watched_episode < entry.total_episodes))
      throw new Error("A full season requires completed progress.");
    const record = await this.jikan(String(id)).catch(() => undefined);
    if (record?.mal_id !== undefined && record.mal_id !== id)
      throw new Error("Jikan returned a different season.");
    const synopsis = plain(record?.synopsis);
    if (synopsis) return { synopsis, source: "jikan" };
    const data = await this.anilist("query($id:Int!){Media(idMal:$id,type:ANIME){id description(asHtml:false)}}", { id });
    const description = plain(aniMedia.parse(data.Media).description);
    if (!description) throw new Error("No season metadata for MAL " + id);
    return { synopsis: description, source: "anilist" };
  }
}
