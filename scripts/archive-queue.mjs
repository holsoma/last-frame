// Run with node scripts/archive-queue.mjs HANDLE. This saves a local catalogue only.
import { mkdir, writeFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";

const origin = "https://www.queue.co";
const lists = {
  watched: { title_action: "WATCHED", watched_latest_action: "true", include_watched_neutral: "true" },
  queued: { title_action: "QUEUED", latest_action: "true" }
};

function catalogueItem({ title, timestamp }, status) {
  const idSource = Buffer.from(title.id, "base64url").toString();
  // A plain Show/123 or Movie/123 identifies a Queue record, not a TMDB title.
  const tmdb = /^TMDB\/(?:Show|Movie)\/(\d+)$/.exec(idSource);
  const image = Buffer.from(title.posterImage?.id ?? "", "base64url").toString();
  const poster = /^TMDB,(\/[\w-]+\.(?:png|jpg|webp))$/.exec(image);
  if (!title.title || !["SHOW", "MOVIE"].includes(title.type) ||
      !/^(?:tv|movies)\/[\w.-]+$/.test(title.slug) || !idSource) {
    throw new Error("Unrecognised title in Queue's public feed.");
  }
  return {
    title: title.title,
    type: title.type,
    status,
    // The public action date does not establish season or episode progress.
    date: new Date(timestamp).toISOString().slice(0, 10),
    url: origin + "/" + title.slug,
    year: title.releaseYear,
    idSource,
    ...(tmdb && { tmdbId: Number(tmdb[1]) }),
    ...(poster && { poster: "https://image.tmdb.org/t/p/w342" + poster[1] })
  };
}

async function readList(handle, status, request) {
  const url = new URL("/api/cache/public/feed", origin);
  url.search = new URLSearchParams({ user_handle: handle, limit: "28", ...lists[status] });
  const items = new Map();
  const tokens = new Set();
  for (;;) {
    const response = await request(url.href, { signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw new Error("Queue returned HTTP " + response.status);
    const { data, meta } = await response.json();
    if (!Array.isArray(data) || !meta) throw new Error("Unexpected Queue feed format.");
    for (const row of data) {
      const item = catalogueItem(row, status);
      items.set(item.idSource, item);
    }
    if (meta.last === true) {
      if (Number.isInteger(meta.total) && items.size !== meta.total) {
        throw new Error("Queue's " + status + " list changed during import. Try again.");
      }
      return [...items.values()];
    }
    if (!meta.next || tokens.has(meta.next) || !data.length) {
      throw new Error("Queue stopped returning new pages for the " + status + " list.");
    }
    tokens.add(meta.next);
    url.searchParams.set("page_token", meta.next);
    await delay(250);
  }
}

export async function archiveQueue(handle, request = fetch) {
  if (!/^[\w-][\w.-]{0,99}$/.test(handle ?? "")) {
    throw new Error("Usage: node scripts/archive-queue.mjs HANDLE");
  }
  const watched = await readList(handle, "watched", request);
  const queued = await readList(handle, "queued", request);
  return { items: [...watched, ...queued] };
}

if (import.meta.main) {
  const archive = await archiveQueue(process.argv[2]);
  const directory = new URL("../.work/", import.meta.url);
  await mkdir(directory, { recursive: true });
  await writeFile(new URL("queue.json", directory), JSON.stringify(archive, null, 2) + "\n");
  console.log("Saved " + archive.items.length + " public titles to .work/queue.json");
}
