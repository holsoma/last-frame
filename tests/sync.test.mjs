import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { diffProgress, progressHash, syncProgress } from "../scripts/sync-progress.mjs";
import { planRecap, readSection } from "../src/lib/recap/assembler.ts";
import { JsonRecapStore } from "../scripts/recap-store.mjs";
import { generateRecap, runCodex } from "../scripts/update-recaps.mjs";

const anime = {
  title: "A summer", external_id: "907", media_type: "anime",
  series_id: "summer", season_number: 2, part_number: 1,
  status: "watching", total_episodes: 4, last_watched_episode: 2
};
const film = {
  title: "Another summer", external_id: "12", media_type: "movie",
  season_number: 0, status: "completed", total_episodes: 1, last_watched_episode: 1
};
const track = (...rows) => [{ fetchProgress: async () => rows }];
const beats = text => ({
  where_things_left_off: text,
  key_events_and_twists: ["The trial ended."],
  active_characters_threads: ["Sana waits at home."],
  things_to_remember: ["The keys are still missing."]
});
const answer = ({ story }) => ({
  beats: beats("Recap " + story.episode_number),
  ...(story.level === "episode" && { rolling: beats("Through " + story.episode_number) })
});

async function fixture(t) {
  const dataDir = await mkdtemp(join(tmpdir(), "last-frame-test-"));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  const events = [];
  const store = new JsonRecapStore(dataDir);
  const options = {
    dataDir, env: {}, store,
    metadata: {
      episode: async (entry, number) => {
        assert.ok(number <= entry.last_watched_episode);
        events.push(number);
        return { title: "Day " + number, episode_number: number, synopsis: "The trial ends." };
      },
      season: async entry => {
        assert.equal(entry.status, "completed");
        events.push("season");
        return { synopsis: "A trial concludes." };
      },
      movie: async entry => {
        assert.equal(entry.status, "completed");
        events.push("movie");
        return {
          tmdb_id: 12, collection_id: 52, collection_name: "Summers", synopsis: "The trial starts.",
          poster: "https://example.com/poster.webp", related: [{ title: "Do not expose the sequel" }]
        };
      }
    },
    runner: async prompt => {
      assert.doesNotMatch(JSON.stringify(prompt), /Do not expose/);
      events.push(prompt.story);
      return answer(prompt);
    }
  };
  return { ...options, events, run: (...entries) => syncProgress({ ...options, trackers: track(...entries) }) };
}

test("diff ignores cosmetic changes but recognises new watches, completion and rewind", () => {
  const old = { ...anime, content_hash: progressHash(anime) };
  const cosmetic = { ...anime, title: "New spelling", poster: "https://example.com/new.webp" };
  assert.equal(progressHash(old), progressHash(cosmetic));
  assert.equal(diffProgress(old, cosmetic), "unchanged");
  assert.equal(diffProgress(old, { ...anime, last_watched_episode: 3 }), "advance");
  assert.equal(diffProgress(old, { ...anime, last_watched_episode: 1 }), "regress");
  assert.equal(diffProgress(old, { ...anime, status: "completed", last_watched_episode: 4 }), "advance");
  assert.equal(diffProgress(undefined, { ...film, status: "planned", last_watched_episode: 0 }), "unchanged");
});

test("only missing episodes are fetched, with rolling context and no future season lookup", async t => {
  const f = await fixture(t);
  const future = { ...anime, external_id: "999", season_number: 3, last_watched_episode: 0, status: "planned" };
  await f.run(anime, future);
  assert.deepEqual(f.events.filter(Number.isInteger), [1, 2]);
  assert.equal(f.events[1].previous, undefined);
  assert.equal(f.events[3].previous.where_things_left_off, "Through 1");
  f.events.length = 0;
  await f.run({ ...anime, season_number: 1, last_watched_episode: 3 }, future);
  assert.equal(f.events.length, 2);
  assert.equal(f.events[0], 3);
  assert.equal(f.events[1].season_number, 2);
  assert.equal(f.events[1].previous.where_things_left_off, "Through 2");
  const { state, index } = await f.store.snapshot();
  assert.equal(state.entries["anime:907"].last_watched_episode, 3);
  assert.equal(index.titles.length, 1);
  assert.equal(index.titles[0].recap_paths.length, 3);
  assert.equal(index.titles[0].episode_number, 3);
  assert.equal((await f.store.readRecap("anime/907/episode-2.json")).rolling.where_things_left_off, "Through 2");
});

test("no metadata, model, cache reads or writes when progress is unchanged", async t => {
  const f = await fixture(t);
  await f.run(anime, film);
  f.events.length = 0;
  f.store.commit = () => assert.fail("Unexpected write");
  f.store.readRecap = () => assert.fail("Unexpected read");
  assert.deepEqual(await f.run({ ...anime, year: 2025 }, film), { updated: false, titles: [] });
  assert.deepEqual(f.events, []);
});

test("completion caches the ending, regression hides later material without reading it", async t => {
  const f = await fixture(t);
  await f.run(anime);
  f.events.length = 0;
  const complete = { ...anime, status: "completed", last_watched_episode: 4 };
  await f.run(complete, film);
  assert.deepEqual(f.events.filter(event => typeof event === "string"), ["season", "movie"]);
  const { index } = await f.store.snapshot();
  assert.ok(index.titles[0].recap_paths.includes("anime/907/season.json"));
  assert.equal(index.titles[1].series_id, "tmdb-collection-52");
  assert.deepEqual(index.titles[1].recap_paths, ["movies/12.json"]);
  assert.equal((await f.store.readRecap("movies/12.json")).episode_number, 0);
  f.events.length = 0;
  f.store.readRecap = () => assert.fail("No need to retrieve material on regression");
  await f.run({ ...anime, last_watched_episode: 1 }, { ...film, status: "planned", last_watched_episode: 0 });
  const after = await f.store.snapshot();
  assert.deepEqual(after.index.titles.map(item => item.recap_paths), [["anime/907/episode-1.json"], []]);
  assert.deepEqual(f.events, []);
});

test("a validation failure or model abstention leaves all files untouched", async t => {
  const f = await fixture(t);
  for (const runner of [() => ({ beats: null, rolling: null }), () => ({ beats: beats("A"), level: "season" })]) {
    await assert.rejects(syncProgress({ ...f, trackers: track(anime), runner }));
    assert.deepEqual(await readdir(f.dataDir), []);
  }
  const wrongEpisode = { ...f.metadata, episode: async () => ({ episode_number: 3, synopsis: "Future" }) };
  await assert.rejects(syncProgress({ ...f, trackers: track(anime), metadata: wrongEpisode }), /outside/);
  assert.deepEqual(await readdir(f.dataDir), []);
});

test("latest dated Queue export and manual fallback merge without touching examples or older exports", async t => {
  const f = await fixture(t);
  const imports = join(f.dataDir, "imports");
  await mkdir(imports);
  await writeFile(join(imports, "2025.csv"), "not a valid export");
  await writeFile(join(imports, "example.json"), "not JSON");
  await writeFile(join(imports, "2026.csv"), "title,tmdb_id,watched\nAnother summer,12,true\nLater,13,false\n");
  await writeFile(join(imports, "manual.json"), JSON.stringify([anime]));
  const result = await syncProgress(f);
  assert.deepEqual(result, { updated: true, titles: [film.title, anime.title] });
  assert.deepEqual((await f.store.snapshot()).index.titles.map(row => row.external_id), ["12", "907"]);
  const before = await readFile(join(f.dataDir, "state.json"), "utf8");
  assert.equal((await syncProgress(f)).updated, false);
  assert.equal(await readFile(join(f.dataDir, "state.json"), "utf8"), before);
});

test("configured runner receives a single JSON document and no tracker credentials", async t => {
  const { dataDir } = await fixture(t);
  const file = join(dataDir, "runner.mjs");
  await writeFile(file, [
    'import assert from "node:assert/strict";',
    'let text = ""; for await (const chunk of process.stdin) text += chunk;',
    'const { story, output_schema } = JSON.parse(text);',
    'assert.equal(story.title, "Another summer");',
    'assert.equal(story.level, "movie");',
    'assert.equal(output_schema.additionalProperties, false);',
    'assert.equal(process.env.MAL_REFRESH_TOKEN, undefined);',
    'assert.equal(process.env.GITHUB_TOKEN, undefined);',
    'console.log(JSON.stringify(' + JSON.stringify({ beats: beats("Complete") }) + '));'
  ].join("\n"));
  const result = await generateRecap({ entry: film, episode: 0, level: "movie", source: { synopsis: "The trial." } },
    prompt => runCodex(prompt, { CODEX_RUNNER: file, MAL_REFRESH_TOKEN: "fake", GITHUB_TOKEN: "fake" }));
  assert.equal(result.beats.where_things_left_off, "Complete");
});

test("rewinding a completed season with no episode cache generates only the new range", async t => {
  const f = await fixture(t);
  await f.run({ ...anime, status: "completed", last_watched_episode: 4 });
  f.events.length = 0;
  const read = f.store.readRecap.bind(f.store);
  const fetched = [];
  f.store.readRecap = path => { fetched.push(path); return read(path); };
  await f.run(anime);
  assert.deepEqual(fetched, ["anime/907/episode-1.json", "anime/907/episode-2.json"]);
  assert.deepEqual(f.events.filter(Number.isInteger), [1, 2]);
  const { index } = await f.store.snapshot();
  const [section] = planRecap(index.titles, index.titles[0], 999, true);
  const { beats: rolling } = await readSection(section, read);
  assert.equal(rolling.where_things_left_off, "Through 2");
  assert.equal(section.paths.some(path => path.endsWith("season.json")), false);
});

test("batch limits defer new work and still apply every cutoff reduction", async t => {
  const f = await fixture(t);
  await f.run(anime);
  const sequel = { ...film, title: "New winter", external_id: "13" };
  const rewind = { ...anime, last_watched_episode: 1 };
  f.env.SYNC_MAX_TITLES = "1";
  const first = await f.run(film, sequel, rewind);
  assert.deepEqual(first.titles, [film.title, anime.title]);
  const { state } = await f.store.snapshot();
  assert.equal(state.entries["movie:13"], undefined);
  assert.equal(state.entries["anime:907"].last_watched_episode, 1);
  assert.deepEqual((await f.run(film, sequel, rewind)).titles, [sequel.title]);
  assert.equal((await f.run(film, sequel, rewind)).updated, false);
});

test("shared series mapping illustrates and groups a fresh list without raising its watched limits", async t => {
  const f = await fixture(t);
  await writeFile(join(f.dataDir, "series.json"), JSON.stringify({
    "anime:609": { series_id: "story", season_number: 1, series_title: "A year" },
    "anime:907": {
      series_id: "story", season_number: 2, part_number: 2, label: "Season 2 · Part 2",
      series_title: "A year", poster: "/art/story.webp", backdrop: "/art/scene.webp",
      genres: ["Drama"], premise: "A story told over one year.",
      status: "completed", last_watched_episode: 4, recap_paths: ["anime/907/season.json"]
    }
  }));
  const raw = { ...anime, series_id: undefined, season_number: 1, part_number: undefined };
  await f.run({ ...raw, external_id: "609", last_watched_episode: 4, status: "completed" }, raw);
  const { index } = await f.store.snapshot();
  const current = index.titles[1];
  assert.equal(current.series_title, "A year");
  assert.equal(current.label, "Season 2 · Part 2");
  assert.equal(current.poster, "/art/story.webp");
  assert.equal(current.backdrop, "/art/scene.webp");
  assert.equal(current.status, "watching");
  assert.equal(current.last_watched_episode, 2);
  assert.equal(current.season_number, 2);
  assert.equal(current.part_number, 2);
  assert.deepEqual(planRecap(index.titles, current, 2, true).map(s => s.paths), [
    ["anime/609/season.json"], ["anime/907/episode-1.json", "anime/907/episode-2.json"]
  ]);
});

test("films in a shared TMDB collection fall back to release year for sequel order", async t => {
  const f = await fixture(t);
  await f.run({ ...film, external_id: "13", year: 2024 }, { ...film, year: 2019 });
  const { index } = await f.store.snapshot();
  assert.deepEqual(planRecap(index.titles, index.titles[0], 1, false).map(s => s.paths), [["movies/12.json"]]);
});
