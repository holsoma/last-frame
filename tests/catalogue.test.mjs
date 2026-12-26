import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import test from "node:test";

import { entryKey, indexSchema, stateSchema } from "../src/lib/recap/schema.ts";
import { eligiblePaths, finished } from "../src/lib/recap/filter.ts";
import { verifyRecap } from "../src/lib/recap/assembler.ts";

function json(path) {
  return JSON.parse(readFileSync(new URL("../data/" + path, import.meta.url), "utf8"));
}

const { titles } = indexSchema.parse(json("index.json"));
const { entries } = stateSchema.parse(json("state.json"));

test("the public index and progress manifest describe the same viewing boundaries", () => {
  const keys = titles.map(entryKey);
  assert.deepEqual(keys.sort(), Object.keys(entries).sort());
  for (const title of titles) {
    const key = entryKey(title);
    const state = entries[key];
    assert.equal(entryKey(state), key);
    assert.equal(title.last_synced_hash, state.content_hash, key);
    for (const field of ["season_number", "part_number", "status", "last_watched_episode", "total_episodes"]) {
      assert.equal(title[field], state[field], key + " " + field);
    }
    assert.ok(title.episode_number <= title.last_watched_episode, key);
    if (title.total_episodes) assert.ok(title.last_watched_episode <= title.total_episodes, key);
    if (title.status === "completed") assert.ok(finished(title), key);
    if (title.media_type === "movie") {
      assert.equal(title.season_number, 0, key);
      assert.equal(title.last_watched_episode, Number(title.status === "completed"), key);
    }
  }
});

function checkPicture(path) {
  if (!path) return;
  if (path.startsWith("https://")) {
    // Never make a network request in the catalogue tests.
    assert.equal(new URL(path).protocol, "https:");
    return;
  }
  const asset = statSync(new URL("../public/" + path.replace(/^\//, ""), import.meta.url));
  assert.ok(asset.isFile() && asset.size > 0, path);
}

test("each published recap matches its title, episode and path, with usable artwork", () => {
  const seen = new Set();
  for (const title of titles) {
    checkPicture(title.poster);
    checkPicture(title.backdrop);
    // Only read the files reachable from today's index. Older, rewound entries may
    // still be present in the Git store and must not be served or used as context.
    const paths = eligiblePaths(title);
    assert.deepEqual(paths, title.recap_paths, entryKey(title));
    for (const path of paths) {
      assert.ok(!seen.has(path), "Duplicate recap path: " + path);
      seen.add(path);
      const record = verifyRecap(title, path, json("recaps/" + path));
      const expected = record.level === "movie"
        ? "movies/" + record.external_id + ".json"
        : record.media_type + "/" + record.external_id + "/season.json";
      assert.equal(path, expected);
      record.stills?.forEach(checkPicture);
    }
  }
});

test("the published index contains completed seasons and films only as recap files", () => {
  for (const title of titles) {
    if (!finished(title)) assert.deepEqual(title.recap_paths, []);
    assert.ok(title.recap_paths.length <= 1);
    assert.ok(title.recap_paths.every(path => !path.includes("/episode-")));
  }
});
