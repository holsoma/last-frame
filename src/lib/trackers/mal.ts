import { z } from "zod";
import { trackedEntrySchema } from "../recap/schema.ts";
import type { TrackerAdapter, TrackedEntry } from "./types.ts";

type Client = { clientId: string; clientSecret?: string };
type MalConfig = Client & {
  refreshToken: string;
  onRefreshToken?: (token: string) => Promise<void>;
};

const tokenSchema = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1).optional()
});

export async function malToken(client: Client, grant: Record<string, string>, request = fetch) {
  if (!client.clientId) throw new Error("MAL_CLIENT_ID is required.");
  const body = new URLSearchParams({ ...grant, client_id: client.clientId });
  if (client.clientSecret) body.set("client_secret", client.clientSecret);
  const response = await request("https://myanimelist.net/v1/oauth2/token", {
    method: "POST", body, signal: AbortSignal.timeout(30000), redirect: "error"
  });
  if (!response.ok) throw new Error("MAL token exchange failed with HTTP " + response.status);
  const parsed = tokenSchema.safeParse(await response.json());
  if (!parsed.success) throw new Error("Invalid MAL token response.");
  return parsed.data;
}

const statuses = {
  watching: "watching",
  completed: "completed",
  on_hold: "on_hold",
  dropped: "dropped",
  plan_to_watch: "planned"
} as const;

const listSchema = z.object({
  data: z.array(z.object({
    node: z.object({
      id: z.number().int().positive(), title: z.string(),
      media_type: z.string().nullish(),
      num_episodes: z.number().int().nonnegative().nullish(),
      start_date: z.string().nullish(),
      main_picture: z.object({ large: z.string().optional(), medium: z.string().optional() }).nullish()
    }),
    list_status: z.object({
      status: z.enum(["watching", "completed", "on_hold", "dropped", "plan_to_watch"]),
      num_episodes_watched: z.number().int().nonnegative(),
      is_rewatching: z.boolean().optional()
    })
  })),
  paging: z.object({ next: z.string().nullish() }).optional()
});

function normalise({ node, list_status: list }: z.infer<typeof listSchema>["data"][number]): TrackedEntry {
  const watched = list.status === "plan_to_watch" ? 0 : list.num_episodes_watched;
  const total = node.num_episodes || undefined;
  const poster = node.main_picture?.large ?? node.main_picture?.medium;
  const year = node.start_date?.match(/^\d{4}/)?.[0];
  // Never treat an inconsistent, partially watched list record as a full season.
  const partial = list.status === "completed" &&
    (!watched || list.is_rewatching || (total !== undefined && watched < total));
  return trackedEntrySchema.parse({
    media_type: "anime",
    external_id: String(node.id),
    title: node.title,
    ...(node.media_type && { format: node.media_type.toLowerCase() }),
    season_number: 1,
    status: partial ? "watching" : statuses[list.status],
    last_watched_episode: watched,
    ...(total && { total_episodes: total }),
    ...(poster && { poster }),
    ...(year && { year: Number(year) })
  });
}

export class MalAdapter implements TrackerAdapter {
  private readonly config: MalConfig;
  private readonly request: typeof fetch;

  constructor(config: MalConfig, request = fetch) {
    this.config = { ...config };
    this.request = request;
  }

  async fetchProgress(): Promise<TrackedEntry[]> {
    if (!this.config.refreshToken) throw new Error("MAL_REFRESH_TOKEN is required.");
    const token = await malToken(this.config, {
      grant_type: "refresh_token",
      refresh_token: this.config.refreshToken
    }, this.request);
    if (token.refresh_token && token.refresh_token !== this.config.refreshToken) {
      this.config.refreshToken = token.refresh_token;
      await this.config.onRefreshToken?.(token.refresh_token);
    }
    const entries: TrackedEntry[] = [];
    const url = new URL("https://api.myanimelist.net/v2/users/@me/animelist");
    url.searchParams.set("fields", "list_status,num_episodes,main_picture,start_date,media_type");
    url.searchParams.set("limit", "1000");
    let offset = 0;
    while (true) {
      url.searchParams.set("offset", String(offset));
      const response = await this.request(url.href, {
        headers: { Authorization: "Bearer " + token.access_token },
        signal: AbortSignal.timeout(30000), redirect: "error"
      });
      if (!response.ok) throw new Error("MAL list request failed with HTTP " + response.status);
      const page = listSchema.parse(await response.json());
      entries.push(...page.data.map(normalise));
      if (!page.paging?.next) break;
      // Only accept the offset. Keep the bearer token on the original API host.
      const next = new URL(page.paging.next, url);
      const nextOffset = Number(next.searchParams.get("offset"));
      if (next.origin !== url.origin || !page.data.length || !Number.isSafeInteger(nextOffset) || nextOffset <= offset)
        throw new Error("Invalid MAL pagination.");
      offset = nextOffset;
    }
    return entries;
  }
}
