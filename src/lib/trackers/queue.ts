import { entryKey, trackedEntrySchema } from "../recap/schema.ts";
import type { TrackedEntry, TrackerAdapter } from "./types.ts";

type Row = Record<string, unknown>;
type Format = "csv" | "json";

function fieldName(name: string) {
  return name.trim().replace(/([a-z])([A-Z])/g, "$1_$2").toLowerCase().replace(/[\s-]+/g, "_");
}

function csvRows(input: string): Row[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let afterQuote = false;
  // Quoted titles may contain commas, line breaks and escaped double quotes.
  for (let i = 0; i <= input.length; i++) {
    const char = input[i] ?? "\n";
    if (quoted) {
      if (char !== '"') field += char;
      else if (input[i + 1] === '"') { field += '"'; i++; }
      else { quoted = false; afterQuote = true; }
    } else if (char === "," || char === "\n" || char === "\r") {
      row.push(field.trim());
      field = "";
      afterQuote = false;
      if (char !== ",") {
        if (row.some(Boolean)) rows.push(row);
        row = [];
      }
    } else if (char === '"' && !field.trim() && !afterQuote) {
      quoted = true;
    } else if (char === '"' || (afterQuote && !/\s/.test(char))) {
      throw new Error("Unexpected character in a quoted CSV field.");
    } else {
      field += char;
    }
  }
  if (quoted) throw new Error("Unclosed CSV quote.");
  const headers = rows.shift()?.map(fieldName) ?? [];
  if (!headers.some(h => ["title", "name", "movie", "film", "show", "series", "tv"].includes(h)) ||
      headers.some(h => !h) || new Set(headers).size !== headers.length)
    throw new Error("Use unique CSV headers including title.");
  return rows.map((cells, i) => {
    if (cells.length !== headers.length) throw new Error("Wrong number of fields in CSV row " + (i + 2));
    return Object.fromEntries(headers.map((key, n) => [key, cells[n]]));
  });
}

function asRow(value: unknown): Row {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Expected a Queue record.");
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [fieldName(k), v]));
}

function jsonRows(text: string): Row[] {
  let contents: unknown;
  try { contents = JSON.parse(text); }
  catch { throw new Error("Invalid Queue JSON."); }
  if (!Array.isArray(contents)) {
    const obj = asRow(contents);
    if (Array.isArray(obj.shows) || Array.isArray(obj.series) || Array.isArray(obj.tv)) {
      return ["movies", "shows", "series", "tv"].flatMap(group => {
        const items = obj[group];
        if (!Array.isArray(items)) return [];
        return items.map(item => ({
          type: group === "movies" ? "movie" : "tv",
          ...(typeof item === "string" ? { title: item } : asRow(item))
        }));
      });
    }
    contents = obj.items ?? obj.movies ?? obj.watchlist ?? obj.entries ?? obj.data ?? obj.feed ?? obj.queue;
  }
  if (!Array.isArray(contents)) throw new Error("Expected a JSON array of titles or an items array.");
  return contents.map(item => typeof item === "string" ? { title: item } : asRow(item));
}

function str(value: unknown) {
  return typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
}

function watchStatus(row: Row, tv: boolean): TrackedEntry["status"] {
  const status = fieldName(str(row.status || row.watch_status));
  const watched = row.watched ?? row.is_watched ?? row.seen ?? (tv ? undefined : row.last_watched_episode);
  const flag = watched == null ? "" : String(watched).trim().toLowerCase();
  const marked = /^(1|true|yes|y|watched|completed)$/.test(flag);
  const unseen = /^(0|false|no|n|unwatched|planned)$/.test(flag);
  if (flag && !marked && !unseen) throw new Error("Use true or false for watched.");
  const statuses: Record<string, TrackedEntry["status"]> = {
    watched: "completed", completed: "completed", finished: "completed", seen: "completed",
    watching: "watching", in_progress: "watching", dropped: "dropped", on_hold: "on_hold",
    watchlist: "planned", queue: "planned", queued: "planned", planned: "planned",
    plan_to_watch: "planned", unwatched: "planned", want_to_watch: "planned"
  };
  if (status && !Object.hasOwn(statuses, status)) throw new Error("Unknown watch status.");
  if (status && flag && marked !== (statuses[status] === "completed"))
    throw new Error("Watch status contradicts watched.");
  if (status) return statuses[status];
  if (flag) return marked ? "completed" : "planned";
  // A date added or a rating alone is insufficient evidence of completion.
  const date = str(row.watched_at || row.watched_date || row.date_watched);
  return date && Number.isFinite(Date.parse(date)) ? "completed" : "planned";
}

function count(value: unknown, label: string) {
  const number = str(value);
  if (!number) return undefined;
  if (!/^\d+$/.test(number)) throw new Error("Use a non-negative integer for " + label + ".");
  return Number(number);
}

function parseTitle(input: Row): TrackedEntry | null {
  const show = input.show || input.series || input.tv;
  const nested = show || input.movie || input.film || input.title;
  const row = typeof nested === "object" && nested ? { ...input, ...asRow(nested) } : input;
  const type = fieldName(str(row.media_type || row.type));
  if (type === "anime" || type === "episode") return null;
  const tv = Boolean(show) || /^(tv|series|show|tv_show|tv_series|television)$/.test(type) ||
    /queue\.co\/(shows|tv)\//.test(str(row.url));
  const title = str(row.title) || str(row.name) || str(nested);
  if (!title) throw new Error("Missing title.");
  const tmdb = str(row.tmdb_id || row.tmdb || (tv ? row.tmdb_tv_id : row.tmdb_movie_id));
  if (tmdb && !/^[1-9]\d*$/.test(tmdb)) throw new Error("Use a numeric TMDB ID.");
  const year = str(row.year || row.release_year) || str(row.release_date).slice(0, 4);
  if (year && !/^\d{4}$/.test(year)) throw new Error("Use a four-digit release year.");
  const status = watchStatus(row, tv);
  // Prefix Queue IDs to keep them distinct from TMDB IDs for the same number.
  const id = str(row.queue_id || row.id);
  const slug = Array.from(title.toLowerCase().normalize("NFC"), c =>
    /[a-z0-9]/.test(c) ? c : "_" + c.codePointAt(0)!.toString(16) + "_").join("");
  const fallback = "queue-" + (id || (slug + "-" + year));
  const shared = {
    title,
    ...(tmdb && { tmdb_id: Number(tmdb) }),
    ...(year && { year: Number(year) }),
    ...(str(row.poster) && { poster: str(row.poster) }),
    ...(str(row.imdb_id) && { imdb_id: str(row.imdb_id) })
  };
  if (!tv) {
    const external_id = str(row.external_id) || tmdb || fallback;
    if (external_id.length > 128) throw new Error("Supply a shorter external_id or a tmdb_id.");
    return trackedEntrySchema.parse({
      ...shared, media_type: "movie", external_id, season_number: 0, status,
      last_watched_episode: status === "completed" ? 1 : 0, total_episodes: 1,
      ...(str(row.series_id) && { series_id: str(row.series_id) })
    });
  }

  const maze = str(row.tvmaze_id || row.tv_maze_id);
  if (maze && !/^[1-9]\d*$/.test(maze)) throw new Error("Use a numeric TVmaze ID.");
  const season = count(row.season_number ?? row.season, "season");
  const watched = count(row.last_watched_episode ?? row.episodes_watched ?? row.num_episodes_watched, "episodes watched") ?? 0;
  const total = count(row.total_episodes ?? row.num_episodes ?? row.episode_count, "total episodes");
  if (season === 0 || (total && watched > total)) throw new Error("Inconsistent season or episode counts.");
  const series = maze ? "tvmaze-" + maze : tmdb ? "tmdb-" + tmdb : fallback;
  // Show-level flags alone cannot identify a completed season. Keep the row
  // in the watchlist and require an explicit season and count for an ending.
  let progress = status;
  if (status === "completed" && (!season || !watched || (total && watched < total))) progress = "watching";
  if (status === "planned" && watched) {
    if (str(row.status || row.watch_status)) throw new Error("Planned TV has episodes watched.");
    progress = "watching";
  }
  return trackedEntrySchema.parse({
    ...shared, media_type: "tv",
    external_id: str(row.external_id) || series + "-s" + (season ?? 1),
    series_id: str(row.series_id) || series,
    season_number: season ?? 1, status: progress, last_watched_episode: watched,
    ...(maze && { tvmaze_id: Number(maze) }),
    ...(total && { total_episodes: total }),
    ...(str(row.episode_url) && { episode_url: str(row.episode_url) })
  });
}

/** Shared between the browser preview, the manual editor and the sync job. */
export function parseQueue(text: string, format?: Format): TrackedEntry[] {
  const body = text.trim();
  const kind = format ?? (/^[[{]/.test(body) ? "json" : "csv");
  const rows = kind === "json" ? jsonRows(body) : csvRows(body);
  const records = new Map<string, TrackedEntry>();
  for (const row of rows) {
    const title = parseTitle(row);
    if (!title) continue;
    const key = entryKey(title);
    if (records.has(key)) throw new Error("Duplicate Queue ID. Keep one row per film or TV season.");
    records.set(key, title);
  }
  return [...records.values()];
}

export class QueueImportAdapter implements TrackerAdapter {
  private readonly text: string;
  private readonly format?: Format;
  constructor(text: string, format?: Format) {
    this.text = text;
    this.format = format;
  }
  async fetchProgress() { return parseQueue(this.text, this.format); }
}

/** Optional proxy hook. Queue does not expose a supported watch list API. */
export class QueueApiAdapter implements TrackerAdapter {
  private readonly config: { url: string; token?: string };
  private readonly request: typeof fetch;
  constructor(config: { url: string; token?: string }, request = fetch) {
    this.config = config;
    this.request = request;
  }
  async fetchProgress() {
    const url = new URL(this.config.url);
    if (url.protocol !== "https:" || url.username || url.password)
      throw new Error("Use an HTTPS proxy URL without embedded credentials.");
    const response = await this.request(url, {
      headers: this.config.token ? { Authorization: "Bearer " + this.config.token } : {},
      signal: AbortSignal.timeout(30000), redirect: "error"
    });
    if (!response.ok) throw new Error("Queue proxy failed with HTTP " + response.status);
    return parseQueue(await response.text());
  }
}
