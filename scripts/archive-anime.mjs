// Run with node scripts/archive-anime.mjs USERNAME. No credentials or raw exports are saved.
// Only entries with recorded progress belong here. Recaps are managed separately by sync.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";

const statuses = { 1: "watching", 2: "completed", 3: "on_hold", 4: "dropped" };
const pageSize = 300;
const profileBase = "https://myanimelist.net/animelist/";
const cover = /^https:\/\/cdn\.myanimelist\.net\/(?:r\/\d+x\d+\/)?images\/anime\/\d+\/\d+\.(?:jpg|webp|png)(?:\?s=[a-f0-9]+)?$/;

// The public feed uses MM-DD-YY for the original broadcast date.
function startYear(date) {
  const match = /^\d{2}-\d{2}-(\d{2})$/.exec(date ?? "");
  if (!match) return;
  const year = 2000 + Number(match[1]);
  return year > new Date().getUTCFullYear() ? year - 100 : year;
}

function catalogueItem(row) {
  const original = row.anime_title?.trim();
  const title = row.anime_title_eng?.trim() || original;
  const format = row.anime_media_type_string?.trim().toLowerCase().replaceAll(" ", "_");
  const total = row.anime_num_episodes;
  if (!title || !format || !statuses[row.status] ||
      (total != null && (!Number.isInteger(total) || total < 0))) {
    throw new Error("Unrecognised title in MyAnimeList's public feed.");
  }
  return {
    id: String(row.anime_id),
    title,
    ...(original && original !== title && { aliases: [original] }),
    watched: row.num_watched_episodes,
    ...(total > 0 && { total }),
    status: statuses[row.status],
    year: startYear(row.anime_start_date_string),
    ...(cover.test(row.anime_image_path) && { poster: row.anime_image_path }),
    format
  };
}

export async function archiveAnime(username, titles, request = fetch) {
  if (!/^[\w-]{1,32}$/.test(username ?? "")) {
    throw new Error("Usage: node scripts/archive-anime.mjs USERNAME");
  }
  const profile = profileBase + username;
  const existing = new Set(titles.filter(t => t.media_type === "anime").map(t => String(t.external_id)));
  const ids = new Set();
  const items = [];
  const excluded = { plannedOrUnstarted: 0, adult: 0, alreadyInIndex: 0 };
  for (;;) {
    const url = profile + "/load.json?status=7&offset=" + ids.size;
    const response = await request(url, { signal: AbortSignal.timeout(45000) });
    if (!response.ok) throw new Error("MyAnimeList returned HTTP " + response.status);
    const rows = await response.json();
    if (!Array.isArray(rows) || rows.length > pageSize) {
      throw new Error("Unexpected MyAnimeList feed format.");
    }
    for (const row of rows) {
      if (!Number.isInteger(row.anime_id) || row.anime_id < 1 ||
          !Number.isInteger(row.num_watched_episodes) || row.num_watched_episodes < 0) {
        throw new Error("Invalid MyAnimeList entry or progress.");
      }
      if (ids.has(row.anime_id)) throw new Error("MyAnimeList changed during import. Try again.");
      ids.add(row.anime_id);
      if (row.status === 6 || row.num_watched_episodes === 0) {
        excluded.plannedOrUnstarted++;
      } else if (row.anime_mpaa_rating_string === "Rx" || row.genres?.some(g => g.name === "Hentai")) {
        excluded.adult++;
      } else if (existing.has(String(row.anime_id))) {
        excluded.alreadyInIndex++;
      } else {
        items.push(catalogueItem(row));
      }
    }
    if (rows.length < pageSize) break;
    await delay(500);
  }
  if (!ids.size) throw new Error("No public MyAnimeList entries found. The archive was left unchanged.");
  items.sort((a, b) => Number(a.id) - Number(b.id));
  const source = {
    profile,
    source: profile + "/load.json?status=7&offset=0",
    scope: "Public entries with watched episodes, including films. Excludes plans, unstarted entries, Rx or Hentai titles and MAL IDs already in data/index.json.",
    entries: ids.size,
    excluded,
    archived: items.length,
    movies: items.filter(item => item.format === "movie").length
  };
  return { items, source };
}

if (import.meta.main) {
  const root = new URL("../", import.meta.url);
  const { titles } = JSON.parse(await readFile(new URL("data/index.json", root), "utf8"));
  const { items, source } = await archiveAnime(process.argv[2], titles);
  await mkdir(new URL("sources/", root), { recursive: true });
  const compact = items.map(item => JSON.stringify(item)).join(",\n");
  await writeFile(new URL("data/archive-anime.json", root), "[\n" + compact + "\n]\n");
  await writeFile(new URL("sources/archive-anime.json", root), JSON.stringify(source, null, 2) + "\n");
  console.log("Archived " + items.length + " of " + source.entries + " MyAnimeList entries.");
}
