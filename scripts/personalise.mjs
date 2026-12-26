import { lstat, mkdir, mkdtemp, readFile, readdir, rename, writeFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const usage = 'npm run personalise -- --reset "Your Name" ["malHandle"] ["queueHandle"]';
const args = process.argv.slice(2);
const values = args.filter(arg => arg !== "--reset").map(arg => arg.trim());
const [name, mal = "", queue = ""] = values;

function profile() {
  if (!name || values.length > 3 || values.some(arg => arg.startsWith("--") || /[\r\n]/.test(arg))) {
    throw new Error("Usage: " + usage);
  }
  for (const handle of [mal, queue]) {
    if (handle && !/^[\w-][\w.-]{0,99}$/.test(handle)) throw new Error("Use profile handles, not URLs.");
  }
  return {
    name,
    handle: mal || queue || name.toLowerCase().replace(/\s+/g, "-"),
    site: "Last Frame",
    mal: mal ? "https://myanimelist.net/profile/" + mal : "",
    queue: queue ? "https://www.queue.co/users/" + queue : ""
  };
}

async function stat(path) {
  try {
    return await lstat(join(root, path));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}

async function check(path) {
  const info = await stat(path);
  if (info?.isSymbolicLink()) throw new Error("Refusing to change a symbolic link: " + path);
  return !!info;
}

// Retain credits for reusable artwork without copying either owner's activity URLs.
async function artworkCredits() {
  const read = async path => await stat(path) ? JSON.parse(await readFile(join(root, path), "utf8")) : {};
  const personal = await read("sources/personal.json");
  const vermilion = await read("sources/vermilion.json");
  const links = new Set();
  const add = url => {
    if (typeof url === "string" && /^https:\/\/(?:[\w-]+\.)*(?:tvmaze\.com|themoviedb\.org|tmdb\.org|metahub\.space|heroaca\.com)\//.test(url)) {
      const { origin, pathname } = new URL(url);
      links.add(origin + pathname);
    }
  };
  for (const item of [...(personal.anime?.hero_season_6 ?? []), ...(vermilion.episodes ?? [])]) {
    add(item.guide);
    add(item.page);
    add(item.still);
  }
  for (const film of personal.movies?.titles ?? []) {
    add(film.poster);
    add(film.backdrop);
  }
  return [...links].sort();
}

async function reset() {
  const owner = profile();
  for (const dir of [".local", "data", "data/imports", "sources"]) await check(dir);
  const imports = await readdir(join(root, "data/imports"), { withFileTypes: true });
  const paths = [
    "data/profile.json", "data/index.json", "data/state.json", "data/recaps",
    "sources/personal.json", "sources/vermilion.json", "sources/archive-anime.json", "sources/archive-queue.json",
    "sources/films.json", "data/queue-progress.json", "data/archive-anime.json", "data/archive-queue.json", "data/requests.json",
    ...imports.filter(item => !item.isDirectory() && /\.(json|csv)$/i.test(item.name) &&
      !/^example\./i.test(item.name)).map(item => "data/imports/" + item.name)
  ];
  const existing = [];
  for (const path of paths) if (await check(path)) existing.push(path);
  const credits = await artworkCredits();
  await mkdir(join(root, ".local"), { recursive: true });
  const backup = await mkdtemp(join(root, ".local", "backup-" + Date.now() + "-"));
  console.log("Backup folder: " + relative(root, backup));

  // Stage the replacement files before moving any existing data.
  const stage = join(backup, "new");
  const files = {
    "data/profile.json": owner,
    "data/index.json": { titles: [] },
    "data/state.json": { entries: {} },
    "data/imports/manual.json": [],
    "data/queue-progress.json": {},
    "data/archive-anime.json": [],
    "data/archive-queue.json": [],
    "data/requests.json": [],
    "data/recaps/anime/.gitkeep": null,
    "data/recaps/movies/.gitkeep": null
  };
  if (credits.length && !await check("sources/template-artwork.json")) files["sources/template-artwork.json"] = credits;
  for (const [path, value] of Object.entries(files)) {
    await mkdir(dirname(join(stage, path)), { recursive: true });
    await writeFile(join(stage, path), value === null ? "" : JSON.stringify(value, null, 2) + "\n");
  }

  const moved = [];
  const installed = [];
  try {
    for (const path of existing) {
      await mkdir(dirname(join(backup, path)), { recursive: true });
      await rename(join(root, path), join(backup, path));
      moved.push(path);
    }
    for (const path of [...Object.keys(files).filter(p => !p.endsWith(".gitkeep")), "data/recaps"]) {
      await rename(join(stage, path), join(root, path));
      installed.push(path);
    }
  } catch (error) {
    for (const path of installed.reverse()) await rename(join(root, path), join(stage, path));
    for (const path of moved.reverse()) await rename(join(backup, path), join(root, path));
    throw error;
  }
  console.log("Created " + owner.name + "’s empty journal. Add your own imports and run npm run sync.");
  console.log("To restore, move the backed-up files and recap directory back to their matching paths.");
}

console.warn("This resets the profile, watch progress, recap files and public imports. Existing files move to an ignored local backup.");
if (args.includes("--reset")) {
  await reset();
} else {
  console.log("No files changed. To continue, run " + usage);
  if (!args.includes("--help")) process.exitCode = 1;
}
