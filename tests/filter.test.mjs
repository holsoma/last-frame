import assert from "node:assert/strict";
import test from "node:test";

import { lastEpisode, synopsis } from "../src/lib/recap/episode.ts";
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

function record(title) {
  const { media_type, external_id, season_number, status, last_synced_hash } = title;
  return { media_type, external_id, season_number, status, last_synced_hash, episode_number: 0,
    level: media_type === "movie" ? "movie" : "season", beats: beats("Ending") };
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

test("a partial season never loads an episode file or the season ending", async () => {
  assert.equal(accessibleCount(active), 3);
  for (const status of ["watching","on_hold","dropped","planned"]) {
    for (const n of [-1,0,1,3,Infinity,999]) assert.deepEqual(eligiblePaths({...active,status}, n), []);
  }
  const calls = [];
  for (const section of planRecap(seasons,active,3,true)) {
    await readSection(section, async path => {
      calls.push(path);
      return record(section.title);
    });
  }
  assert.deepEqual(calls, ["anime/before/season.json", "anime/first/season.json"]);
});

test("only the last watched episode can be looked up, with no blind substitution", () => {
  const anime = {...active,external_id:"49918"};
  const ep = lastEpisode(anime);
  assert.equal(ep.url,"https://api.tvmaze.com/shows/13615/episodebynumber?season=6&number=3");
  assert.equal(ep.key,"49918-3");
  for (const i of [{...anime,last_watched_episode:0}, {...anime,status:"planned"}, {...anime,format:"movie"},movie("film",1)]) {
    assert.equal(lastEpisode(i), undefined);
  }
  const tv = lastEpisode({...active,media_type:"tv",tvmaze_id:41632});
  assert.equal(tv.url,"https://api.tvmaze.com/shows/41632/episodebynumber?season=2&number=3");
  assert.equal(synopsis(tv,{season:3,number:3,summary:"later"}),undefined);
  const result=synopsis(tv,{season:2,number:3,summary:"<p>OK</p>",url:"javascript:void(0)"});
  assert.equal(result.text,"OK");
  assert.equal(result.source,undefined);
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
  assert.deepEqual(planRecap([done], done, 1, true), []);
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
      return record(previous);
    }), /Outside the watched range/);
  }
  assert.deepEqual(calls, []);
  const actual = record(previous);
  for (const mutation of [{ external_id: "other" }, { season_number: 3 }, { episode_number: 2 }, { beats: {} }]) {
    assert.throws(() => verifyRecap(previous, "anime/before/season.json", { ...actual, ...mutation }));
  }
});
