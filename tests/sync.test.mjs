import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { diffProgress, progressHash, syncProgress } from "../scripts/sync-progress.mjs";
import { planRecap } from "../src/lib/recap/assembler.ts";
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
const complete = { ...anime, status: "completed", last_watched_episode: 4 };
const animeFilm = {
  ...film, media_type: "anime", format: "movie", title: "This summer", season_number: 1
};

async function fixture(t) {
  const dataDir = await mkdtemp(join(tmpdir(), "last-frame-test-"));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  const events = [];
  const store = new JsonRecapStore(dataDir);
  const options = {
    dataDir, env: {}, store,
    metadata: {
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
      return { beats: beats("Recap " + prompt.story.title) };
    }
  };
  return {
    ...options, events,
    request: (...keys) => writeFile(join(dataDir, "requests.json"), JSON.stringify(keys)),
    run: (...entries) => syncProgress({ ...options, trackers: track(...entries) })
  };
}

test("diff ignores cosmetic changes but recognises new watches, completion and rewind", () => {
  const old = { ...anime, content_hash: progressHash(anime) };
  const cosmetic = { ...anime, title: "New spelling", poster: "https://example.com/new.webp" };
  assert.equal(progressHash(old), progressHash(cosmetic));
  assert.equal(diffProgress(old, cosmetic), "unchanged");
  assert.equal(diffProgress(old, { ...anime, last_watched_episode: 3 }), "advance");
  assert.equal(diffProgress(old, { ...anime, last_watched_episode: 1 }), "regress");
  assert.equal(diffProgress(old, { ...anime, status: "completed", last_watched_episode: 4 }), "advance");
  assert.equal(diffProgress(undefined, { ...film, status: "planned", last_watched_episode: 0 }), "status");
});

test("planned rows and count changes need no story calls, reads or episode files", async t => {
  const f = await fixture(t);
  f.store.readRecap = () => assert.fail("No story reads for progress");
  const future = { ...anime, external_id: "999", season_number: 3, last_watched_episode: 0, status: "planned" };
  await f.run({ ...anime, episode_url: "https://example.org/episode/2" }, future);
  await f.run({ ...anime, season_number: 1, last_watched_episode: 3 }, future);
  const { state, index } = await f.store.snapshot();
  assert.equal(state.entries["anime:907"].last_watched_episode, 3);
  assert.equal(index.titles.length, 2);
  assert.equal(index.titles[1].status, "planned");
  assert.deepEqual(index.titles[0].recap_paths, []);
  assert.equal(index.titles[0].episode_number, 3);
  assert.equal(index.titles[0].season_number, 2);
  assert.equal(index.titles[0].episode_url, undefined);
  assert.deepEqual(f.events, []);
  assert.deepEqual((await readdir(f.dataDir)).sort(), ["index.json", "state.json"]);
});

test("film requests are opt-in, match media IDs and can be made after the source export changes", async t => {
  const f = await fixture(t);
  const unseen = { ...film, external_id: "13", last_watched_episode: 0, status: "planned" };
  await f.run(film, animeFilm, unseen);
  assert.deepEqual(f.events, []);
  assert.deepEqual((await f.store.snapshot()).index.titles.map(row => row.recap_paths), [[], [], []]);
  await f.request("movie:12", "movie:13", "movie:411");
  assert.deepEqual((await f.run(film, animeFilm, unseen)).titles, [film.title]);
  assert.equal(f.events[0], "movie");
  f.events.length = 0;
  await f.request("anime:12");
  assert.deepEqual((await f.run()).titles, [animeFilm.title]);
  assert.equal(f.events[0], "season");
  assert.equal(f.events[1].format, "movie");
  const { index } = await f.store.snapshot();
  assert.deepEqual(index.titles.map(row => row.recap_paths), [["movies/12.json"], ["anime/12/season.json"], []]);
  assert.equal((await f.run()).updated, false);
  assert.equal((await f.run(film, animeFilm, unseen)).updated, false);
  assert.equal(f.events.length, 2);
});

test("archive requests only promote watched films and cannot undo a newer rewind", async t => {
  const f = await fixture(t);
  const queue = [
    { id: "12", tmdb: 12, title: film.title, series: "summer", watched: true, film: true },
    { id: "18", title: "Unseen", watched: false, film: true },
    { id: "19", title: "A TV show", watched: true, film: false },
    { id: "20", title: "Unrequested", watched: true, film: true }
  ];
  const mal = [
    { id: "12", title: animeFilm.title, format: "Movie", status: "completed", watched: 1, total: 1 },
    { id: "15", title: "A series", format: "tv", status: "completed", watched: 1 },
    { id: "16", title: "A partial film", format: "movie", status: "completed", watched: 1, total: 2 }
  ];
  await writeFile(join(f.dataDir, "archive-queue.json"), JSON.stringify(queue));
  await writeFile(join(f.dataDir, "archive-anime.json"), JSON.stringify(mal));
  assert.equal((await f.run()).updated, false);
  await f.request("anime:12", "movie:12", "anime:15", "anime:16", "movie:18", "movie:19");
  assert.deepEqual((await f.run()).titles, [film.title, animeFilm.title]);
  const { index } = await f.store.snapshot();
  assert.equal(index.titles[0].series_id, "summer");
  assert.deepEqual(index.titles.map(row => row.recap_paths), [["movies/12.json"], ["anime/12/season.json"]]);
  f.events.length = 0;
  await f.run({ ...film, status: "planned", last_watched_episode: 0 });
  assert.equal((await f.run()).updated, false);
  assert.deepEqual((await f.store.snapshot()).index.titles[0].recap_paths, []);
  assert.deepEqual(f.events, []);
});

test("the first MAL import skips archived endings and only generates fresh completions", async t => {
  const f = await fixture(t);
  await writeFile(join(f.dataDir, "archive-anime.json"), JSON.stringify([
    { id: "907", title: anime.title, format: "tv", status: "completed", watched: 4, total: 4 },
    { id: "908", title: "Summer two", format: "tv", status: "watching", watched: 2, total: 4 },
    { id: "12", title: animeFilm.title, format: "movie", status: "completed", watched: 1, total: 1 }
  ]));
  const second = { ...anime, title: "Summer two", external_id: "908" };
  assert.equal((await f.run(complete, second, animeFilm)).updated, false);
  assert.deepEqual(f.events, []);
  const finished = { ...second, status: "completed", last_watched_episode: 4 };
  assert.deepEqual((await f.run(complete, finished, animeFilm)).titles, [second.title]);
  assert.equal(f.events[0], "season");
  assert.equal(f.events[1].title, second.title);
  assert.equal((await f.run(complete, finished, animeFilm)).updated, false);
});

test("bulk manual imports need explicit film requests and a rewind overrides a pending request", async t => {
  const f = await fixture(t);
  await f.run(film, animeFilm);
  await f.request("movie:12");
  await mkdir(join(f.dataDir, "imports"));
  await writeFile(join(f.dataDir, "imports", "manual.json"), JSON.stringify([
    { ...film, status: "planned", last_watched_episode: 0 }, animeFilm
  ]));
  await syncProgress(f);
  assert.deepEqual(f.events, []);
  assert.deepEqual((await f.store.snapshot()).index.titles.map(row => row.recap_paths), [[], []]);
  await f.request("movie:12", "anime:12");
  await syncProgress(f);
  assert.deepEqual(f.events.filter(event => typeof event === "string"), ["season"]);
  const { index } = await f.store.snapshot();
  assert.deepEqual(index.titles.map(row => row.recap_paths), [[], ["anime/12/season.json"]]);
  assert.equal((await syncProgress(f)).updated, false);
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
  await f.request("movie:12");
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
  assert.deepEqual(after.index.titles.map(item => item.recap_paths), [[], []]);
  assert.deepEqual(f.events, []);
});

test("a validation failure or model abstention leaves all files untouched", async t => {
  const f = await fixture(t);
  for (const runner of [() => ({ beats: null }), () => ({ beats: beats("A"), level: "season" })]) {
    await assert.rejects(syncProgress({ ...f, trackers: track(complete), runner }));
    assert.deepEqual(await readdir(f.dataDir), []);
  }
  for (const [entry, level] of [[complete, "episode"], [anime, "season"], [film, "season"],
    [{ ...complete, last_watched_episode: 2 }, "season"]]) {
    await assert.rejects(generateRecap({ entry, level, source: { synopsis: "Future" } }, f.runner), /finished/);
  }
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
  assert.deepEqual(result, { updated: true, titles: [film.title, "Later", anime.title] });
  assert.deepEqual(f.events, []);
  assert.deepEqual((await f.store.snapshot()).index.titles.map(row => row.external_id), ["12", "13", "907"]);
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
  const result = await generateRecap({ entry: film, level: "movie", source: { synopsis: "The trial." } },
    prompt => runCodex(prompt, { CODEX_RUNNER: file, MAL_REFRESH_TOKEN: "fake", GITHUB_TOKEN: "fake" }));
  assert.equal(result.beats.where_things_left_off, "Complete");
});

test("a rewind never reads the ending and completing again reuses it without regenerating", async t => {
  const f = await fixture(t);
  await f.run(complete);
  f.events.length = 0;
  const read = f.store.readRecap.bind(f.store);
  const fetched = [];
  f.store.readRecap = path => { fetched.push(path); return read(path); };
  await f.run(anime);
  assert.deepEqual(fetched, []);
  const { index } = await f.store.snapshot();
  assert.deepEqual(planRecap(index.titles, index.titles[0], 999, true), []);
  await f.run(complete);
  assert.deepEqual(fetched, ["anime/907/season.json"]);
  assert.deepEqual(f.events, []);
});

test("TV without TMDB tracks progress only, while a completed TMDB season receives a recap", async t => {
  const f = await fixture(t);
  const tv = { ...anime, media_type: "tv", tmdb_id: 5, external_id: "tmdb-5-s2" };
  const other = { ...complete, media_type: "tv", external_id: "tvmaze-1-s1" };
  await writeFile(join(f.dataDir, "series.json"), JSON.stringify({
    "tv:tmdb-5-s2": { tvmaze_id: 323 }
  }));
  await f.run(tv, other);
  assert.deepEqual(f.events, []);
  assert.equal((await f.store.snapshot()).index.titles[0].tvmaze_id, 323);
  await writeFile(join(f.dataDir, "series.json"), "{}");
  await f.run({ ...tv, status: "completed", last_watched_episode: 4 }, other);
  const { index } = await f.store.snapshot();
  assert.equal(index.titles[0].tvmaze_id, 323);
  assert.deepEqual(index.titles.map(row => row.recap_paths), [["tv/tmdb-5-s2/season.json"], []]);
  assert.equal(f.events[0], "season");
  assert.equal(f.events[1].season_number, 2);
});

test("batch limits defer new work and still apply every cutoff reduction", async t => {
  const f = await fixture(t);
  await f.run(anime);
  const sequel = { ...film, title: "New winter", external_id: "13" };
  const rewind = { ...anime, last_watched_episode: 1 };
  f.env.SYNC_MAX_TITLES = "1";
  await f.request("movie:12", "movie:13");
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
    ["anime/609/season.json"]
  ]);
});

test("films in a shared TMDB collection fall back to release year for sequel order", async t => {
  const f = await fixture(t);
  await f.request("movie:12", "movie:13");
  await f.run({ ...film, external_id: "13", year: 2024 }, { ...film, year: 2019 });
  const { index } = await f.store.snapshot();
  assert.deepEqual(planRecap(index.titles, index.titles[0], 1, false).map(s => s.paths), [["movies/12.json"]]);
});
