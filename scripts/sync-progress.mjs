import { createHash } from "node:crypto";
import { appendFile, readFile, readdir, realpath, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { MalAdapter } from "../src/lib/trackers/mal.ts";
import { QueueApiAdapter, QueueImportAdapter } from "../src/lib/trackers/queue.ts";
import { JikanProvider } from "../src/lib/metadata/jikan.ts";
import { TmdbProvider } from "../src/lib/metadata/tmdb.ts";
import {
  entryKey, recapSchema, titleSchema, trackedEntrySchema
} from "../src/lib/recap/schema.ts";
import { eligiblePaths } from "../src/lib/recap/filter.ts";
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
  if (!previous && !watched) return "unchanged";
  if (!previous) return "advance";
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

function normalise(input, current) {
  const entry = trackedEntrySchema.parse(input);
  if (current) {
    // MAL identifiers normally denote individual parts. Keep editorial series grouping.
    entry.season_number = current.season_number;
    entry.title = current.title;
    for (const field of ["part_number", "series_id", "tmdb_id"]) {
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

function episodePath(entry, number) {
  return "anime/" + entry.external_id + "/episode-" + number + ".json";
}

function completedPath(entry) {
  return entry.media_type === "movie" ? "movies/" + entry.external_id + ".json"
    : "anime/" + entry.external_id + "/season.json";
}

async function cached(store, entry, path, level, episode) {
  const value = await store.readRecap(path);
  if (!value) return null;
  const recap = recapSchema.parse(value);
  if (entryKey(recap) !== entryKey(entry) || recap.level !== level ||
      recap.season_number !== entry.season_number || recap.episode_number !== episode) {
    throw new Error("Mismatched cached recap at " + path);
  }
  return recap;
}

async function updateTitle(job, { store, metadata, runner, recaps }) {
  const { current, entry, change } = job;
  const hash = progressHash(entry);
  const title = {
    ...job.details, ...current, ...entry, episode_number: entry.last_watched_episode, last_synced_hash: hash,
    // Never replace a curated poster, synopsis or backdrop with brief tracker metadata.
    ...(current?.poster && { poster: current.poster }),
    recap_paths: current?.recap_paths ?? []
  };
  const paths = new Set(eligiblePaths(title));

  async function generate(path, level, episode, source, previous) {
    const output = await generateRecap({ entry, level, episode, source, previous }, runner);
    const recap = recapSchema.parse({
      media_type: entry.media_type, external_id: entry.external_id, season_number: entry.season_number,
      episode_number: episode, status: entry.status, last_synced_hash: hash, level, ...output
    });
    recaps.set(path, recap);
    return recap;
  }

  if (change === "advance" && entry.status === "completed") {
    const level = entry.media_type === "movie" ? "movie" : "season";
    const path = completedPath(entry);
    if (!await cached(store, entry, path, level, 0)) {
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
      await generate(path, level, 0, source);
    }
    paths.add(path);
  } else if (entry.media_type === "anime" &&
      (change === "advance" || (change === "regress" && paths.size < entry.last_watched_episode))) {
    let previous;
    // The loop bound applies to both local reads and remote requests. Never load a
    // season recap or a later episode as context for an earlier episode.
    for (let episode = 1; episode <= entry.last_watched_episode; episode++) {
      const path = episodePath(entry, episode);
      const value = await cached(store, entry, path, "episode", episode) ??
        await generate(path, "episode", episode, await metadata.episode(entry, episode), previous);
      previous = value.rolling ?? value.beats;
      paths.add(path);
    }
  }
  return titleSchema.parse({ ...title, recap_paths: [...paths] });
}

export async function syncProgress(options = {}) {
  const dataDir = options.dataDir ?? join(root, "data");
  const env = options.env ?? process.env;
  const store = options.store ?? new JsonRecapStore(dataDir);
  const trackers = options.trackers ?? await trackersFor(dataDir, env);
  const { index, state, series = {} } = await store.snapshot();
  const existing = new Map(index.titles.map(title => [entryKey(title), title]));
  const incoming = new Map();
  for (const tracker of trackers) {
    for (const input of await tracker.fetchProgress()) {
      const key = entryKey(input);
      // Explicit manual rows win over exports and remote sources.
      incoming.set(key, normalise({ ...input, ...series[key] }, existing.get(key)));
    }
  }

  const cap = Number(env.SYNC_MAX_TITLES || 10);
  if (!Number.isSafeInteger(cap) || cap < 1) throw new Error("SYNC_MAX_TITLES must be a positive integer.");
  let advances = 0;
  const jobs = [];
  for (const [key, entry] of incoming) {
    const current = existing.get(key);
    const change = diffProgress(state.entries[key] ?? current, entry);
    // Leave deferred manifest rows untouched. The next cron run sees their original diff.
    // Cutoff reductions always take effect, even when a large import fills this batch.
    if (change === "advance" && ++advances > cap) continue;
    if (change !== "unchanged") jobs.push({ key, entry, current, change, details: series[key] });
  }
  if (advances > cap) console.log("Watched titles deferred to the next sync: " + (advances - cap));
  if (!jobs.length) return { updated: false, titles: [] };

  const jikan = new JikanProvider();
  const metadata = options.metadata ?? {
    episode: (entry, n) => jikan.episode(entry, n),
    season: entry => jikan.season(entry),
    movie: entry => new TmdbProvider(env.TMDB_API_KEY).movie(entry)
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
