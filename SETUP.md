# Connect your watch lists

You can browse the published recaps without any accounts or keys. Configure only the sources you use. Before syncing a public repository, check what you want to share. Git history will include imported files, watched titles, episode counts and generated recaps.

Run `npm ci` first. For local commands, copy [`.env.example`](.env.example) to `.env.local` and fill in the settings below. For scheduled runs, open **Settings → Secrets and variables → Actions** on your GitHub repository. Add each credential as a **repository secret** using the same name. Paste just the value, without surrounding quotes. Keep credentials out of Git, public build variables and watch list files.

## Refresh a public catalogue

Run only the steps for the services you use. Use your profile handle in place of `HANDLE`. Each import replaces that service’s archive, so review the changes before committing.

```sh
node scripts/archive-anime.mjs HANDLE
node scripts/archive-queue.mjs HANDLE
node scripts/catalogue-queue.mjs
```

The first command writes the MAL archive and source notes. The second fetches the public watched and queued pages into the ignored `.work/queue.json`. The third creates a smaller title index locally, removing action dates and merging duplicate anime films. No profile passwords are needed. Public endpoints can change. A CSV or JSON export is another way to add progress.

Review [the show mappings](data/queue-series.json) for new shows. Each Queue URL can have a TVmaze ID, a stable series ID and the number of episodes in each broadcast season. Zero means the total is unknown. Netflix sometimes numbers seasons differently from the broadcaster. The imported Queue watch flag never completes a season. Use TVmaze season numbers to match the episode guide. Add dates and links to [the release list](data/releases.json) only when announced. Check the [source notes](sources/) before publishing a refreshed snapshot.

## Refresh recorded progress

1. Open [My Queue](https://www.queue.co/my-queue) and sign in with the Queue app. Check both **Watching** and **Watched**. The Watching tile shows the next episode. Open **Seasons & Episodes** to read each season’s watched count and total. Leave Queue itself unchanged.
2. Match the show’s Queue URL to [data/queue-series.json](data/queue-series.json). Confirm the series, season order and totals. When a service bundles two seasons together, reconcile the episode order first. For example, Lupin and Money Heist use different groupings in Queue and TVmaze. Do not use ratings or the date a show was marked watched to infer progress.
3. Record only changed series in an ignored local file such as `.work/progress.json`. The first array position means Season 1. Use `null` for unknown progress. Use `watching` when the show is in Queue’s Watching list, including between seasons. This example illustrates the format.

```json
{
  "tvmaze-41632": {
    "counts": [10, 10, 10, 10, 10, null],
    "totals": [10, 10, 10, 10, 10, 10],
    "watching": false
  }
}
```

4. Preview the differences. Save them after checking the numbers. The final command checks the catalogue without changing it.

```sh
npm run catalogue -- --progress .work/progress.json
npm run catalogue -- --progress .work/progress.json --apply
npm run catalogue
```

The importer rejects mismatched totals and preserves existing counts when new rows are empty, zero or lower. To correct a genuine rewind, edit that season’s count directly in [data/queue-progress.json](data/queue-progress.json). Keep the matching guide listed so it becomes available again on completion. Browser overrides apply only on that device. Check `data/imports/manual.json` for overrides if the site shows an older value.

**Privacy.** The signed-in list is a manual source. Do not put a login, QR code, cookies, raw account export, scores or reviews in GitHub. Publish only counts the owner has chosen to share. The scheduled workflow reads configured imports and trackers. It cannot sign in to the Queue website. Public refreshes do not replace the signed-in counts.

## Add a guide or repair an episode

1. Add newly aired season totals to `data/queue-series.json` and rebuild the Queue archive from the public list. Keep IDs stable. For anime, map each MAL ID to its parent show in `data/series.json`. Check broadcast dates before adding a TVmaze mapping. Use `data/episode-map.json` for the main titles or `data/episode-map-archive.json` for archive titles. The offset is added to the part’s own episode number. An array with `from` values supports a part spanning two broadcast seasons.
2. After a MAL import, run `node scripts/match-kitsu.mjs` to update [Kitsu IDs](https://github.com/Fribb/anime-lists). The command downloads the public identifier list and keeps unique matches only. The browser checks the exact episode on TVmaze, then Kitsu and Jikan. A verified note takes precedence over provider text. No synopsis or still appears before reveal.
3. For a missing episode, add a short original summary in `data/episode-notes.json` under `MALID-EPISODE` with `text`, an HTTPS `source` and an optional HTTPS `image`. Check the image against that episode. The export excludes entries above the published count. There is no need to write a file for every episode.
4. For a finished Western season, follow [this illustrated guide](data/guides/tvmaze-41632-s5.json). Name the file `data/guides/tvmaze-SHOWID-sSEASON.json`. Give each key event a matching still under `public/stills/` and record the episode, image credit and source in `sources/`. Add the season number to `guides` in its progress record. A guide is eligible only after the full episode count is recorded. The reader opens it within Last Frame.
5. Update the announcement in [data/releases.json](data/releases.json) when a premiere moves or airs. Change the featured order in [src/app/featured.tsx](src/app/featured.tsx). Review `npm run catalogue`, `npm run typecheck`, `npm run lint`, `npm test` and `npm run build`. Inspect a recent episode and a split season, then review the changed files before publishing.

## MyAnimeList

1. [Register an API client](https://myanimelist.net/apiconfig). Set its redirect URI to `http://localhost:8787/callback`. For a different loopback port, set the matching `MAL_REDIRECT_URI` in `.env.local`.
2. Set `MAL_CLIENT_ID` and, if issued, `MAL_CLIENT_SECRET` in `.env.local`.
3. Run `npm run mal:auth`. Open the private link on the same computer and authorise Last Frame within five minutes. The helper checks the callback, exchanges the code using [OAuth with PKCE](https://myanimelist.net/apiconfig/references/authorization) and saves `MAL_REFRESH_TOKEN` in `.env.local`.
4. Add the client ID, client secret if issued, and refresh token to GitHub Actions. Leave all three unset if you only track films.

**Token rotation.** For unattended updates, optionally create a [fine-grained GitHub token](https://github.com/settings/personal-access-tokens/new) limited to this repository with [Secrets read and write permission](https://docs.github.com/en/rest/actions/secrets#create-or-update-a-repository-secret). Store it as `MAL_SECRET_UPDATE_TOKEN`. It can replace any Actions secret in this repository. The workflow uses it to replace `MAL_REFRESH_TOKEN` when MAL issues a new one. Without it, watch for a rotation warning and repeat authorisation if the old token expires.

Locally, `MAL_REFRESH_TOKEN_FILE` can point to an unused absolute filename outside the repository in an existing private directory. Copy any replacement into `.env.local` before the next run. The command will not overwrite a previous token file.

MAL often assigns separate IDs to split seasons. Group new parts in [`data/series.json`](data/series.json) with a common `series_id` and distinct season and part numbers before their first sync. The reader uses the MAL ID and its part number to retrieve one episode inside Last Frame. For completed seasons the sync can use [Jikan](https://docs.api.jikan.moe/) and [AniList](https://anilist.gitbook.io/anilist-apiv2-docs/docs/reference/query).

## Queue and TMDB

Place a dated CSV or JSON export in `data/imports/`, for example `2027-01-09.csv`. The sync reads the last filename alphabetically, skipping hidden files and names beginning with `example` or `manual`. Commit only the fields you want public.

```csv
title,tmdb_id,year,watched,series_id
Ted,72105,2012,true,ted
Ted 2,214756,2015,false,ted
```

JSON accepts an array of the same records or an object with an `items` array. You can use `status` values such as `completed` and `planned` instead of `watched`. Entries without completion evidence default to planned. An optional HTTPS proxy at `QUEUE_PROXY_URL` can return the same format. Set `QUEUE_PROXY_TOKEN` if it requires a bearer token.

[Register for a TMDB key](https://www.themoviedb.org/settings/api) and set `TMDB_API_KEY` to the API key or read access token. Include `tmdb_id` to avoid ambiguous title matches. The sync uses a watched film’s metadata and collection ID to link films. Keep the [approved logo and attribution](https://developer.themoviedb.org/docs/faq) visible in your app.

> This product uses the TMDB API but is not endorsed or certified by TMDB.

## TV seasons and film requests

For a TV import include `media_type`, a TVmaze show ID, the season number and progress. A TMDB show ID is optional and allows the sync to prepare a full recap at completion.

```csv
media_type,title,tvmaze_id,season_number,last_watched_episode,total_episodes,status
tv,Emily in Paris,41632,5,4,10,watching
```

Viewers can [suggest films in the repository](README.md#film-requests). To approve a request, confirm the film’s watched status and append its key to [data/requests.json](data/requests.json). Keep the surrounding JSON array and the other requests.

- A film with a TMDB ID uses a key such as `movie:512200`.
- A Queue film without a verified TMDB ID retains the `queue-` prefix from its `id` in [the archive](data/archive-queue.json).
- An anime film uses its MAL ID, for example `anime:48561`.

Run `npm run sync` with generation configured. A film must be both requested and marked watched. Removing a request leaves any existing recap intact. For records missing from the catalogue, add the watched film to a dated export or to `data/imports/manual.json` first.

## Manual progress

Edit `data/imports/manual.json` to supply or override records. For matching media types and IDs, manual records take priority over the proxy, export and MAL. Remove the override to follow the tracker again.

```json
[
  {"media_type":"anime","external_id":"16498","title":"Attack on Titan","season_number":1,"status":"watching","last_watched_episode":3,"total_episodes":25},
  {"media_type":"movie","external_id":"72105","title":"Ted","season_number":0,"status":"completed","last_watched_episode":1}
]
```

## Generate and publish

Set [`OPENAI_API_KEY`](https://platform.openai.com/api-keys) for [Codex](https://developers.openai.com/codex/noninteractive/). The workflow installs the CLI. For local generation, install it with `npm install -g @openai/codex` and run `npm run sync`. Generation sends the relevant story context to the model and can incur API charges.

Optional Actions **variables** include `CODEX_MODEL` and `SYNC_MAX_TITLES`. The default cap is ten new ending recaps per run. Updating episode counts does not use the generation budget. Locally, `CODEX_RUNNER` can point to a trusted executable or Node script that reads one JSON request from standard input and writes JSON matching its `output_schema` to standard output. See [the runner](scripts/update-recaps.mjs).

Run **Actions → Sync recaps → Run workflow** on `main` or wait for the daily 02:23 UTC run. The [workflow](.github/workflows/sync-recaps.yml) compares progress against `data/state.json` before requesting new metadata. Unchanged titles skip generation. The script validates generated recaps with Zod. The workflow tests and builds changed data, pushes it to `main` and triggers **CI and Pages**. Repository rules must allow the workflow to push for automatic publishing.
