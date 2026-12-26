import assert from "node:assert/strict";
import test from "node:test";

import { titleSchema } from "../src/lib/recap/schema.ts";
import { accessibleCount, eligiblePaths, finished } from "../src/lib/recap/filter.ts";
import { planRecap, readSection, verifyRecap } from "../src/lib/recap/assembler.ts";

function anime(id, season, options = {}) {
  return titleSchema.parse({
    media_type: "anime", external_id: id, series_id: "islands", title: "Island " + id,
    season_number: season, status: "completed", last_watched_episode: 4,
    total_episodes: 4, episode_number: 4, last_synced_hash: "fixture",
    recap_paths: ["anime/" + id + "/season.json"], ...options
  });
}

function movie(id, order, options = {}) {
  return titleSchema.parse({
    media_type: "movie", external_id: id, series_id: "islands", title: "Movie " + id,
    order, season_number: 0, status: "completed", last_watched_episode: 1,
    total_episodes: 1, episode_number: 1, last_synced_hash: "fixture",
    recap_paths: ["movies/" + id + ".json"], ...options
  });
}

function beats(summary) {
  return {
    where_things_left_off: summary,
    key_events_and_twists: ["The ship arrives."],
    active_characters_threads: ["The captain is missing."],
    things_to_remember: ["There are three islands."]
  };
}

function record(title, episode = 0) {
  const { media_type, external_id, season_number, status, last_synced_hash } = title;
  return {
    media_type, external_id, season_number, status, last_synced_hash, episode_number: episode,
    level: episode ? "episode" : media_type === "movie" ? "movie" : "season",
    beats: beats(episode ? "Episode " + episode : "Ending"),
    ...(episode ? { rolling: beats("Through " + episode) } : {})
  };
}

// Deliberately include stale endings and episodes beyond the viewer's last watch.
const active = anime("story", 2, {
  status: "watching", part_number: 2, episode_number: 4, last_watched_episode: 3,
  recap_paths: ["anime/story/season.json", ...[3, 1, 4, 2].map(n => "anime/story/episode-" + n + ".json")]
});
const previous = anime("before", 1);
const partOne = anime("first", 2, { part_number: 1 });
const seasons = [anime("future", 3), active, anime("other", 1, { series_id: "another" }),
  anime("later", 2, { part_number: 3 }), partOne, previous, movie("adaptation", 1)];

test("the earlier of the viewer progress, requested cutoff and available episodes wins", () => {
  assert.equal(accessibleCount(active), 3);
  assert.equal(accessibleCount({ ...active, episode_number: 1 }), 1);
  for (const n of [-1, 0, NaN, 1.5, Infinity]) assert.deepEqual(eligiblePaths(active, n), []);
  for (const status of ["watching", "on_hold", "dropped"]) {
    assert.deepEqual(eligiblePaths({ ...active, status }, 1), ["anime/story/episode-1.json"]);
  }
  assert.deepEqual(eligiblePaths({ ...active, status: "planned" }), []);
  assert.deepEqual(eligiblePaths({ ...active, last_watched_episode: 0 }), []);
  assert.deepEqual(eligiblePaths(active, 999).sort(), [
    "anime/story/episode-1.json", "anime/story/episode-2.json", "anime/story/episode-3.json"
  ]);
});

test("the reader only receives approved paths, and returns the rolling recap at the chosen cutoff", async () => {
  const available = new Map([
    ["anime/before/season.json", record(previous)],
    ["anime/first/season.json", record(partOne)],
    ["anime/story/episode-1.json", record(active, 1)],
    ["anime/story/episode-2.json", record(active, 2)]
  ]);
  const calls = [];
  const sections = planRecap(seasons, active, 2, true);
  const results = [];
  for (const section of sections) {
    results.push(await readSection(section, async path => {
      calls.push(path);
      assert.ok(available.has(path), "Unexpected read: " + path);
      return available.get(path);
    }));
  }
  assert.deepEqual(calls, [...available.keys()]);
  assert.deepEqual(results.map(result => result.beats.where_things_left_off), ["Ending", "Ending", "Through 2"]);
  assert.deepEqual(results.at(-1).records.map(item => item.episode_number), [1, 2]);
});

test("starting or hiding a part includes only finished earlier seasons and parts", () => {
  const past = [["anime/before/season.json"], ["anime/first/season.json"]];
  assert.deepEqual(planRecap(seasons, active, 3, false).map(s => s.paths), past);
  assert.deepEqual(planRecap(seasons, active, 0, true).map(s => s.paths), past);
  const interrupted = { ...partOne, status: "on_hold", last_watched_episode: 2 };
  const inconsistent = { ...partOne, last_watched_episode: 2 };
  for (const incomplete of [interrupted, inconsistent]) {
    assert.equal(finished(incomplete), false);
    assert.deepEqual(planRecap([incomplete, active], active, 2, false), []);
  }
});

test("an ending is available at completion, but not when revisiting an earlier episode", () => {
  const done = { ...active, status: "completed", last_watched_episode: 4 };
  assert.deepEqual(planRecap([done], done, 4, true)[0].paths, ["anime/story/season.json"]);
  assert.deepEqual(planRecap([done], done, 1, true)[0].paths, ["anime/story/episode-1.json"]);
  assert.deepEqual(planRecap([previous], previous, 2, true), []);
});

test("a film recap includes watched predecessors, excludes unviewed entries and respects franchise order", async () => {
  const first = movie("origin", 1);
  const sequel = movie("return", 3);
  const films = [sequel, movie("future", 4), movie("side", 2, { status: "planned" }),
    movie("unrelated", 1, { series_id: "elsewhere" }), previous, first];
  const calls = [];
  for (const section of planRecap(films, sequel, 1, false)) {
    await readSection(section, async path => {
      calls.push(path);
      return record(first);
    });
  }
  assert.deepEqual(calls, ["movies/origin.json"]);
  assert.deepEqual(planRecap(films, sequel, 1, true).flatMap(s => s.paths),
    ["movies/origin.json", "movies/return.json"]);
  const unwatched = { ...sequel, status: "watching", last_watched_episode: 0 };
  assert.deepEqual(planRecap([unwatched, first], unwatched, 1, true).flatMap(s => s.paths),
    ["movies/origin.json"]);
});

test("the reader rejects forged paths before retrieval and mismatched contents after retrieval", async () => {
  const calls = [];
  for (const path of ["anime/story/episode-4.json", "anime/story/season.json", "anime/first/episode-1.json",
    "anime/story/episode-01.json", "movies/story.json"]) {
    const title = { ...active, recap_paths: [path] };
    await assert.rejects(readSection({ title, paths: [path] }, async name => {
      calls.push(name);
      return record(active, 1);
    }), /Outside the watched range/);
  }
  assert.deepEqual(calls, []);
  const actual = record(active, 1);
  for (const mutation of [{ external_id: "other" }, { season_number: 3 }, { episode_number: 2 }, { beats: {} }]) {
    assert.throws(() => verifyRecap(active, "anime/story/episode-1.json", { ...actual, ...mutation }));
  }
});
