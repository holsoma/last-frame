import { createHash } from "node:crypto";
import { appendFile, readFile, readdir, realpath, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { MalAdapter } from "../src/lib/trackers/mal.ts";
import { QueueApiAdapter, QueueImportAdapter } from "../src/lib/trackers/queue.ts";
import { JikanProvider } from "../src/lib/metadata/jikan.ts";
import { TmdbProvider } from "../src/lib/metadata/tmdb.ts";
import {
  entryKey, recapSchema, titleSchema, trackedEntrySchema
} from "../src/lib/recap/schema.ts";
import { eligiblePaths, isFilm } from "../src/lib/recap/filter.ts";
import { JsonRecapStore } from "./recap-store.mjs";
import { generateRecap, runCodex } from "./update-recaps.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));

export function progressHash(entry) {
  // Tracker timestamps, poster changes and personal scores never trigger a rewrite.
  const fields = [entry.media_type, entry.external_id, entry.season_number, entry.status, entry.last_watched_episode];
  return createHash("sha256").update(JSON.stringify(fields)).digest("hex");
}

export function diffProgress(previous, entry) {
  const watched = entry.last_watched_episode;
  if (!previous) return watched ? "advance" : "status";
  const hash = progressHash(entry);
  // Check the explicit cutoff even if a manually edited manifest has a stale hash.
  if (previous.status === entry.status && watched === previous.last_watched_episode &&
      (previous.content_hash === hash || progressHash(previous) === hash)) return "unchanged";
  if (watched < previous.last_watched_episode ||
      (entry.status !== "completed" && previous.status === "completed")) return "regress";
  if (watched > previous.last_watched_episode || entry.status === "completed") return "advance";
  return "status";
}

async function saveRotation(token, destination) {
  if (!destination) {
    console.warn("MAL rotated its token. Configure MAL_REFRESH_TOKEN_FILE to save replacements.");
    return;
  }
  if (!isAbsolute(destination)) throw new Error("MAL_REFRESH_TOKEN_FILE must be absolute.");
  const parent = await realpath(dirname(destination));
  const path = relative(await realpath(root), parent);
  if (!isAbsolute(path) && path !== ".." && !path.startsWith(".." + sep)) {
    throw new Error("Save the rotated token outside the repository.");
  }
  // Refuse to overwrite a pre-existing file or follow a symbolic link.
  await writeFile(destination, token, { mode: 0o600, flag: "wx" });
}

export async function trackersFor(dataDir, env) {
  const trackers = [];
  if (env.MAL_CLIENT_ID || env.MAL_REFRESH_TOKEN) {
    if (!env.MAL_CLIENT_ID || !env.MAL_REFRESH_TOKEN) {
      throw new Error("Provide both MAL_CLIENT_ID and MAL_REFRESH_TOKEN or leave both unset.");
    }
    trackers.push(new MalAdapter({
      clientId: env.MAL_CLIENT_ID,
      clientSecret: env.MAL_CLIENT_SECRET || undefined,
      refreshToken: env.MAL_REFRESH_TOKEN,
      onRefreshToken: async token => {
        if (token !== env.MAL_REFRESH_TOKEN) await saveRotation(token, env.MAL_REFRESH_TOKEN_FILE);
      }
    }));
  }

  const imports = join(dataDir, "imports");
  const files = await readdir(imports).catch(error => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  // Git checkouts do not preserve modification times. Use YYYY-MM-DD in export names.
  const latest = files.filter(name =>
    !/^(example|manual|\.)/i.test(name) && /\.(json|csv)$/i.test(name)).sort().at(-1);
  if (latest) {
    const format = latest.split(".").at(-1).toLowerCase();
    trackers.push(new QueueImportAdapter(await readFile(join(imports, latest), "utf8"), format));
  }
  if (env.QUEUE_PROXY_URL) {
    trackers.push(new QueueApiAdapter({ url: env.QUEUE_PROXY_URL, token: env.QUEUE_PROXY_TOKEN }));
  }
  if (files.includes("manual.json")) {
    const rows = JSON.parse(await readFile(join(imports, "manual.json"), "utf8"));
    trackers.push({ fetchProgress: async () => trackedEntrySchema.array().parse(rows) });
  }
  return trackers;
}

async function readList(dataDir, filename) {
  const raw = await readFile(join(dataDir, filename), "utf8").catch(error => {
    if (error.code === "ENOENT") return "[]";
    throw error;
  });
  return z.array(z.unknown()).parse(JSON.parse(raw));
}

async function filmRequests(dataDir) {
  const keys = await readList(dataDir, "requests.json");
  return new Set(z.array(z.string().regex(/^(anime|movie):[A-Za-z0-9_-]{1,128}$/)).parse(keys));
}

async function archivedProgress(dataDir, missing) {
  const archive = new Map();
  for (const [media_type, file] of [["movie", "archive-queue.json"], ["anime", "archive-anime.json"]]) {
    const keys = new Set(missing.filter(key => key.startsWith(media_type + ":")));
    if (!keys.size) continue;
    for (const row of await readList(dataDir, file)) {
      const key = media_type + ":" + row.id;
      if (!keys.has(key)) continue;
      const common = { media_type, external_id: row.id, title: row.title, year: row.year, poster: row.poster };
      if (media_type === "movie" && row.film === true && typeof row.watched === "boolean") {
        archive.set(key, trackedEntrySchema.parse({
          ...common, season_number: 0, status: row.watched ? "completed" : "planned",
          last_watched_episode: Number(row.watched), total_episodes: 1, tmdb_id: row.tmdb,
          series_id: /^[A-Za-z0-9_-]{1,128}$/.test(row.series ?? "") ? row.series : undefined
        }));
      } else if (media_type === "anime") {
        archive.set(key, trackedEntrySchema.parse({
          ...common, season_number: 1, status: row.status, format: row.format?.toLowerCase(),
          last_watched_episode: row.watched, total_episodes: row.total
        }));
      }
    }
  }
  return archive;
}

function normalise(input, current) {
  const entry = trackedEntrySchema.parse(input);
  if (current) {
    // MAL identifiers normally denote individual parts. Keep editorial series grouping.
    entry.season_number = current.season_number;
    entry.title = current.title;
    entry.total_episodes ??= current.total_episodes;
    entry.format ??= current.format;
    for (const field of ["part_number", "series_id", "tmdb_id", "tvmaze_id", "imdb_id"]) {
      if (current[field] !== undefined) entry[field] = current[field];
    }
  }
  if (entry.status === "planned") entry.last_watched_episode = 0;
  if (entry.media_type === "movie") {
    if (entry.season_number !== 0 || entry.last_watched_episode !== Number(entry.status === "completed")) {
      throw new Error("A film requires season zero and a watched flag matching its completion status.");
    }
  } else if (!entry.season_number ||
      (entry.total_episodes && entry.last_watched_episode > entry.total_episodes) ||
      (entry.status === "completed" && (!entry.last_watched_episode ||
        (entry.total_episodes && entry.last_watched_episode < entry.total_episodes)))) {
    throw new Error("Inconsistent season or episode counts for " + entry.title);
  }
  return entry;
}

function completedPath(entry) {
  return entry.media_type === "movie" ? "movies/" + entry.external_id + ".json"
    : entry.media_type + "/" + entry.external_id + "/season.json";
}

async function updateTitle(job, { store, metadata, runner, recaps }) {
  const { current, entry, ending, generate } = job;
  const hash = progressHash(entry);
  const title = {
    ...job.details, ...current, ...entry, episode_number: entry.last_watched_episode, last_synced_hash: hash,
    ...(current?.poster && { poster: current.poster }),
    recap_paths: ending ? [ending] : []
  };
  // Episode links can be specific to the previous cutoff.
  if (current?.last_watched_episode !== entry.last_watched_episode && !entry.episode_url) delete title.episode_url;
  if (!generate) return titleSchema.parse(title);

  // Check the public reader's boundary before opening even a locally cached ending.
  if (!eligiblePaths(title).includes(ending)) throw new Error("Recap is outside the watched range.");
  const level = entry.media_type === "movie" ? "movie" : "season";
  const cached = await store.readRecap(ending);
  if (cached) {
    const recap = recapSchema.parse(cached);
    if (entryKey(recap) !== entryKey(entry) || recap.level !== level ||
        recap.season_number !== entry.season_number || recap.episode_number !== 0) {
      throw new Error("Mismatched cached recap at " + ending);
    }
  } else {
    const source = await metadata[level](entry);
    if (level === "movie") {
      title.tmdb_id = source.tmdb_id;
      title.poster ??= source.poster;
      title.year ??= source.year;
      if (source.collection_id) {
        title.series_id ??= "tmdb-collection-" + source.collection_id;
        title.series_title ??= source.collection_name;
      }
    }
    const output = await generateRecap({ entry, level, source }, runner);
    const stills = source.stills ?? (title.backdrop ? [title.backdrop] : undefined);
    recaps.set(ending, recapSchema.parse({
      media_type: entry.media_type, external_id: entry.external_id, season_number: entry.season_number,
      episode_number: 0, status: entry.status, last_synced_hash: hash, level, stills, ...output
    }));
  }
  return titleSchema.parse(title);
}

export async function syncProgress(options = {}) {
  const dataDir = options.dataDir ?? join(root, "data");
  const env = options.env ?? process.env;
  const store = options.store ?? new JsonRecapStore(dataDir);
  const trackers = options.trackers ?? await trackersFor(dataDir, env);
  const { index, state, series = {} } = await store.snapshot();
  const existing = new Map(index.titles.map(title => [entryKey(title), title]));
  const requests = await filmRequests(dataDir);
  const incoming = new Map();
  for (const tracker of trackers) {
    for (const input of await tracker.fetchProgress()) {
      const key = entryKey(input);
      // Explicit manual rows win over exports and remote sources.
      const entry = normalise({ ...input, ...series[key] }, existing.get(key));
      incoming.set(key, entry);
    }
  }

  // A film may be requested after its import file was replaced. A request alone
  // never establishes that the owner watched it, or overrides a live tracker.
  for (const key of requests) {
    const current = existing.get(key);
    if (incoming.has(key) || !current || !isFilm(current) || current.status !== "completed" ||
        current.episode_number !== current.last_watched_episode ||
        (state.entries[key] && diffProgress(state.entries[key], current) !== "unchanged")) continue;
    incoming.set(key, normalise(current, current));
  }

  // The first authenticated import must not generate a backlog of endings
  // for titles already recorded in the archive. Never override a newer rewind.
  const missing = [...new Set([...requests, ...incoming.keys()])].filter(key => !existing.has(key) && !state.entries[key]);
  const archive = await archivedProgress(dataDir, missing);
  for (const [key, entry] of archive) {
    if (incoming.has(key) || !requests.has(key) || !isFilm(entry) || entry.status !== "completed" ||
        !entry.last_watched_episode || (entry.total_episodes && entry.total_episodes !== entry.last_watched_episode)) continue;
    incoming.set(key, normalise({ ...entry, ...series[key] }));
  }

  const cap = Number(env.SYNC_MAX_TITLES || 10);
  if (!Number.isSafeInteger(cap) || cap < 1) throw new Error("SYNC_MAX_TITLES must be a positive integer.");
  let endings = 0;
  const jobs = [];
  for (const [key, entry] of incoming) {
    const current = existing.get(key);
    const archived = archive.get(key);
    if (archived) entry.format ??= archived.format;
    const previous = state.entries[key] ?? current ?? (archived && { ...archived, season_number: entry.season_number });
    const change = diffProgress(previous, entry);
    const completed = entry.status === "completed" && change !== "regress";
    const path = completedPath(entry);
    const available = completed && current && eligiblePaths(current).includes(path);
    const requested = isFilm(entry) ? requests.has(key) :
      change === "advance" && (entry.media_type !== "tv" || !!entry.tmdb_id);
    const generate = completed && !available && requested;
    if (change === "unchanged" && !generate) continue;
    // Only endings consume the budget. A long import cannot defer a lower cutoff.
    if (generate && ++endings > cap) continue;
    jobs.push({ key, entry, current, details: series[key], generate, ending: available || generate ? path : null });
  }
  if (endings > cap) console.log("Ending recaps deferred to the next sync: " + (endings - cap));
  if (!jobs.length) return { updated: false, titles: [] };

  const jikan = new JikanProvider();
  const tmdb = new TmdbProvider(env.TMDB_API_KEY);
  const metadata = options.metadata ?? {
    season: entry => entry.media_type === "tv" ? tmdb.season(entry) : jikan.season(entry),
    movie: entry => tmdb.movie(entry)
  };
  const runner = options.runner ?? (prompt => runCodex(prompt, env));
  const recaps = new Map();
  for (const job of jobs) {
    const next = await updateTitle(job, { store, metadata, runner, recaps });
    existing.set(job.key, next);
    state.entries[job.key] = { ...trackedEntrySchema.parse(next), content_hash: next.last_synced_hash };
  }
  await store.commit({ index: { titles: [...existing.values()] }, state, recaps });
  return { updated: true, titles: [...new Set(jobs.map(job => job.entry.title))] };
}

if (import.meta.main) {
  const { updated, titles } = await syncProgress();
  const summary = titles.join(", ").replace(/\s+/g, " ").slice(0, 180);
  const message = updated ? "Update recaps: " + summary : "No changes to watch progress.";
  console.log(message);
  if (process.env.GITHUB_OUTPUT) {
    await appendFile(process.env.GITHUB_OUTPUT, "updated=" + updated + "\nmessage=" + message + "\n");
  }
}
