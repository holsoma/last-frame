import assert from "node:assert/strict";
import test from "node:test";
import { MalAdapter } from "../src/lib/trackers/mal.ts";
import { parseQueue, QueueApiAdapter, QueueImportAdapter } from "../src/lib/trackers/queue.ts";
import { JikanProvider } from "../src/lib/metadata/jikan.ts";
import { TmdbProvider } from "../src/lib/metadata/tmdb.ts";

const options = { clientId: "example", refreshToken: "previous" };
const anime = {
  title: "Example", external_id: "16498", media_type: "anime", season_number: 1,
  status: "watching", last_watched_episode: 2, total_episodes: 25
};
const movie = parseQueue("title,year,tmdb_id,watched\nDune,2021,438631,true")[0];

function listItem(id, status, count) {
  return {
    node: { id, title: "Anime " + id, start_date: "2020-01-12", num_episodes: 12,
      main_picture: { large: "https://example.org/poster.jpg" } },
    list_status: { status, num_episodes_watched: count }
  };
}

test("MAL refreshes once, reports a rotated token and reads every v2 page", async () => {
  const instances = [];
  let rotated;
  const tracker = new MalAdapter({
    ...options, clientSecret: "test-only", onRefreshToken: async value => { rotated = value; }
  }, async (url, init) => {
    if (init.method === "POST") {
      assert.equal(url, "https://myanimelist.net/v1/oauth2/token");
      assert.deepEqual(Object.fromEntries(init.body), {
        grant_type: "refresh_token", refresh_token: "previous", client_id: "example", client_secret: "test-only"
      });
      return Response.json({ access_token: "test", refresh_token: "replacement" });
    }
    assert.equal(init.headers.Authorization, "Bearer test");
    assert.equal(init.redirect, "error");
    const page = new URL(url);
    assert.equal(page.pathname, "/v2/users/@me/animelist");
    assert.match(page.searchParams.get("fields"), /list_status/);
    instances.push(page.searchParams.get("offset"));
    return Response.json(instances.length === 1 ? {
      data: [listItem(123, "watching", 2), listItem(124, "completed", 12)],
      paging: { next: "https://api.myanimelist.net/v2/users/@me/animelist?offset=2" }
    } : { data: [
      listItem(456, "on_hold", 4), listItem(457, "dropped", 1),
      listItem(458, "plan_to_watch", 0), listItem(459, "completed", 6)
    ] });
  });
  const entries = await tracker.fetchProgress();
  assert.equal(rotated, "replacement");
  assert.deepEqual(instances, ["0", "2"]);
  assert.equal(entries[0].year, 2020);
  assert.equal(entries[0].poster, "https://example.org/poster.jpg");
  assert.deepEqual(entries.map(x => [x.external_id, x.status, x.last_watched_episode]), [
    ["123", "watching", 2], ["124", "completed", 12],
    ["456", "on_hold", 4], ["457", "dropped", 1], ["458", "planned", 0],
    ["459", "watching", 6]
  ]);
});

test("MAL rejects untrusted pagination without forwarding the bearer token", async () => {
  const tracker = new MalAdapter(options, async (url, init) => {
    if (init.method === "POST") return Response.json({ access_token: "test" });
    assert.equal(new URL(url).hostname, "api.myanimelist.net");
    return Response.json({ data: [listItem(42, "completed", 12)], paging: { next: "https://other.example/?offset=2" } });
  });
  await assert.rejects(tracker.fetchProgress(), /pagination/);
});

test("Queue parses quoted CSV with a BOM, commas, line breaks and escaped quotes", async () => {
  const text = '\uFEFFTitle,Year,Watched,TMDB ID\r\n"A, ""B""\nC",2025,yes,21\r\nOther,2024,no,\r\n';
  const imported = await new QueueImportAdapter(text).fetchProgress();
  assert.equal(imported[0].title, 'A, "B"\nC');
  assert.deepEqual(imported.map(entry => [entry.external_id, entry.status, entry.last_watched_episode]), [
    ["21", "completed", 1], ["queue-other-2024", "planned", 0]
  ]);
  assert.equal(imported[0].tmdb_id, 21);
  assert.equal(imported[0].season_number, 0);
});

test("Queue JSON accepts manual progress, skips TV and never assumes completion", () => {
  const items = [
    { movie: { title: "One", tmdbId: 123 }, status: "watched", seriesId: "saga" },
    { title: "Two", tmdb_id: 456, status: "watchlist" },
    { title: "Three", id: 789, rating: 5 },
    { title: "Show", type: "tv" },
    "Another"
  ];
  const entries = parseQueue(JSON.stringify({ items }));
  assert.equal(entries[0].series_id, "saga");
  assert.equal(entries[2].external_id, "queue-789");
  assert.deepEqual(entries.map(x => x.last_watched_episode), [1, 0, 0, 0]);
  assert.deepEqual(parseQueue(JSON.stringify(entries)), entries);
  assert.throws(() => parseQueue('title,watched\n"One,true'), /Unclosed/);
  assert.throws(() => parseQueue("title,watched,status\nOne,true,planned"), /contradicts/);
  assert.throws(() => parseQueue("title,watched\nOne,possibly"), /true or false/);
  assert.throws(() => parseQueue("title,tmdb_id\nOne,1\nTwo,1"), /Duplicate/);
});

test("Queue proxy hook uses the supplied HTTPS endpoint and shared parser", async () => {
  const tracker = new QueueApiAdapter({ url: "https://proxy.example/list", token: "fixture" }, async (url, init) => {
    assert.equal(url.href, "https://proxy.example/list");
    assert.equal(init.headers.Authorization, "Bearer fixture");
    return Response.json([movie]);
  });
  assert.deepEqual(await tracker.fetchProgress(), [movie]);
  await assert.rejects(new QueueApiAdapter({ url: "http://proxy.example/" }).fetchProgress(), /HTTPS/);
});

test("metadata providers reject future episodes, unfinished seasons and unseen films before any request", async () => {
  let count = 0;
  const request = async () => { count++; throw new Error("Unexpected fetch"); };
  const jikan = new JikanProvider(request);
  for (const number of [0, 3, 1.5, NaN]) await assert.rejects(jikan.episode(anime, number), /watched range/);
  await assert.rejects(jikan.episode({ ...anime, status: "planned" }, 1), /watched range/);
  await assert.rejects(jikan.season(anime), /completed/);
  await assert.rejects(jikan.season({ ...anime, status: "completed" }), /completed/);
  const tmdb = new TmdbProvider("key", request);
  await assert.rejects(tmdb.movie({ ...movie, status: "planned" }), /watched film/);
  await assert.rejects(tmdb.movie({ ...movie, last_watched_episode: 0 }), /watched film/);
  assert.equal(count, 0);
});

test("Jikan fetches a single exact episode and omits unrelated response properties", async () => {
  const urls = [];
  const provider = new JikanProvider(async url => {
    urls.push(url);
    return Response.json({ data: { mal_id: 2, title: "Two", synopsis: "Second episode.", unused: "ignored" } });
  });
  assert.deepEqual(await provider.episode(anime, 2), {
    title: "Two", episode_number: 2, synopsis: "Second episode.", source: "jikan"
  });
  assert.deepEqual(urls, ["https://api.jikan.moe/v4/anime/16498/episodes/2"]);
});

test("AniList episode fallback requests only the given episode and never a full description", async () => {
  const queries = [];
  const provider = new JikanProvider(async (url, init) => {
    if (url.includes("jikan")) return new Response(null, { status: 503 });
    const body = JSON.parse(init.body);
    queries.push(body);
    return Response.json({ data: queries.length === 1 ? { Media: { id: 55 } } :
      { AiringSchedule: { episode: 2, airingAt: 1365897600 } } });
  });
  const episode = await provider.episode(anime, 2);
  assert.equal(episode.source, "anilist");
  assert.equal(episode.episode_number, 2);
  assert.equal(episode.synopsis, "");
  assert.deepEqual(queries.map(x => x.variables), [{ id: 16498 }, { media: 55, episode: 2 }]);
  for (const { query } of queries) assert.doesNotMatch(query, /streamingEpisodes|description|relations/);
});

test("AniList full synopsis is available for completed seasons", async () => {
  const provider = new JikanProvider(async url => url.includes("jikan") ?
    Response.json({ data: { synopsis: null } }) :
    Response.json({ data: { Media: { id: 55, description: "<b>Season summary.</b>" } } }));
  assert.deepEqual(await provider.season({ ...anime, status: "completed", last_watched_episode: 25 }),
    { source: "anilist", synopsis: "Season summary." });
});

test("TMDB resolves a unique title and year, retrieves no sequel and exposes the collection ID", async () => {
  const calls = [];
  const dune = { id: 438631, title: "Dune", release_date: "2021-10-22" };
  const provider = new TmdbProvider("fixture", async url => {
    const request = new URL(url);
    calls.push(request.pathname);
    if (url.includes("search")) {
      assert.equal(request.searchParams.get("primary_release_year"), "2021");
      return Response.json({ results: [dune, { ...dune, id: 2, title: "Dune 2", overview: "spoiler" }] });
    }
    return Response.json({ ...dune, overview: "A desert planet.", poster_path: "/poster.jpg",
      belongs_to_collection: { id: 4, name: "Dune Collection" } });
  });
  const entry = parseQueue("title,watched,year\nDune,true,2021")[0];
  assert.deepEqual(await provider.movie(entry), {
    tmdb_id: 438631, title: "Dune", year: 2021, synopsis: "A desert planet.",
    poster: "https://image.tmdb.org/t/p/w500/poster.jpg", collection_id: 4, collection_name: "Dune Collection"
  });
  assert.deepEqual(calls, ["/3/search/movie", "/3/movie/438631"]);
});


test("AniList can identify older shows without a calendar and never invents a synopsis", async () => {
  const provider = new JikanProvider(async (url, init) => {
    if (url.includes("jikan")) return new Response(null, { status: 404 });
    if (JSON.parse(init.body).variables.episode) return new Response(null, { status: 404 });
    return Response.json({ data: { Media: { id: 16498, title: { english: "Attack on Titan" } } } });
  });
  const result = await provider.episode(anime, 2);
  assert.deepEqual(result, {
    source: "anilist", episode_number: 2, title: "Attack on Titan, Episode 2", synopsis: ""
  });
});
