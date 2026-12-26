import assert from "node:assert/strict";
import test from "node:test";
import { parseQueue } from "../src/lib/trackers/queue.ts";

test("Queue matches TV seasons by explicit ID, TVmaze, TMDB and then Queue", () => {
  const rows = [
    { type: "show", title: "Summer", tvmazeId: 10, tmdbId: 20, season: 1, watched: true, episodesWatched: 8 },
    { type: "series", title: "Summer", tvmaze_id: 10, season_number: 2, episodes_watched: 2 },
    { type: "tv", title: "Spring", tmdb_id: 30, status: "watchlist" },
    { show: { name: "Winter", tvmazeId: 40, id: 90 }, external_id: "custom", seriesId: "winter" },
    { title: "Autumn", url: "https://www.queue.co/shows/60", id: 60, season: 3 },
    { title: "Another autumn", type: "movie", external_id: "custom", watched: false }
  ];
  const entries = parseQueue(JSON.stringify(rows));
  assert.deepEqual(entries.map(x => [x.external_id, x.series_id]), [
    ["tvmaze-10-s1", "tvmaze-10"], ["tvmaze-10-s2", "tvmaze-10"], ["tmdb-30-s1", "tmdb-30"],
    ["custom", "winter"], ["queue-60-s3", "queue-60"], ["custom", undefined]
  ]);
  assert.equal(entries[0].tmdb_id, 20);
  assert.equal(entries[0].tvmaze_id, 10);
  assert.equal(entries[0].status, "completed");
  assert.equal(entries[1].status, "watching");
  assert.equal(entries[1].last_watched_episode, 2);
  assert.deepEqual(parseQueue(JSON.stringify(entries)), entries);
  assert.throws(() => parseQueue(JSON.stringify([rows[0], rows[0]])), /Duplicate/);
});

test("Queue never guesses episode counts from show-level flags, ratings or season lengths", () => {
  const rows = parseQueue(JSON.stringify({
    movies: ["Film"],
    shows: [
      { title: "One", watched: true, total_episodes: 8 },
      { title: "Two", rating: 3, season: 4 },
      { title: "Three", status: "completed", season: 4, total_episodes: 8, episodes_watched: 4 },
      { title: "Four", status: "completed", episodes_watched: 4 }
    ]
  }));
  assert.deepEqual(rows.map(x => [x.media_type, x.status, x.last_watched_episode]), [
    ["movie", "planned", 0], ["tv", "watching", 0], ["tv", "planned", 0],
    ["tv", "watching", 4], ["tv", "watching", 4]
  ]);
});

test("CSV accepts explicit TV progress and rejects inconsistent counts", () => {
  const header = "title,type,season_number,total_episodes,last_watched_episode,status\n";
  const [row] = parseQueue(header + "Sky,tv,3,8,8,completed");
  assert.equal(row.season_number, 3);
  assert.equal(row.last_watched_episode, 8);
  assert.equal(row.status, "completed");
  for (const values of ["0,8,8,completed", "1,8,9,watching", "1,8,-1,watching", "1,8,2,planned"]) {
    assert.throws(() => parseQueue(header + "Sky,tv," + values));
  }
});
