import { z } from "zod";
import type { TrackedEntry } from "../trackers/types.ts";
import type { MetadataProvider, SeasonMetadata } from "./types.ts";

const jikanRecord = z.object({
  mal_id: z.number().int().optional(),
  synopsis: z.string().nullish()
});
const aniMedia = z.object({
  id: z.number().int().positive(),
  description: z.string().nullish()
});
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

  async season(entry: TrackedEntry): Promise<SeasonMetadata> {
    const id = malId(entry);
    if (entry.status !== "completed" || !entry.last_watched_episode ||
        (entry.total_episodes && entry.last_watched_episode !== entry.total_episodes))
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
