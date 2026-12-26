# Last Frame

[Read Amos’s journal](https://holsoma.github.io/last-frame/) · [Use this template](https://github.com/holsoma/last-frame/generate) · [Set up automatic updates](SETUP.md)

Last Frame is a personal watch journal for **Anime** and **Western** series. Select a season or part and set the number of episodes you finished. Open **Show synopsis** for the last episode. Episode text and available stills appear in the journal. Full recaps have separate spoiler controls.

The default view shows returning series, selected new releases, titles in progress and requested films. **Show older titles** brings the archive to the front. Search and bookmarks always include it. Films stay in their respective categories. The Western tab also holds international Queue titles outside anime.

This edition uses [my public MAL list](https://myanimelist.net/animelist/holsoma) and [Queue](https://www.queue.co/users/holsoma). As of 27 December 2026 the journal covers 322 MAL entries with progress and 480 Queue titles. Four anime films appear on both lists and have a single card each. MAL entries are individual seasons, parts, specials or films. Five Rx entries and records without progress were left out of the MAL archive. The public Queue feed lists series without episode counts. Confirmed season counts are stored separately.

The 27 December edition has 28 illustrated anime recaps, 20 illustrated Western season recaps and eight film recaps. The Emily in Paris banner opens Season 5 within Last Frame. The edition includes 92 short notes for individual anime episodes or specials. Other episodes use on-demand lookups.

## Start your own journal

1. Choose **Use this template → Create a new repository**. Clone the new repository and install Node.js 22.18 or later. The workflows use Node 24.
2. Run `npm ci`. To see the sample journal immediately, run `npm run dev` and open [localhost:4402](http://localhost:4402).
3. To replace the example profile and history, run the following in the new clone. The two profile handles are optional. Keep the quotes if your name has spaces.

   ```sh
   npm run personalise -- --reset "Your Name" "yourMALhandle" "yourQueueHandle"
   ```

   This backs up the previous journal under the ignored `.local/` directory. It keeps reusable artwork, series mappings and release notes. Edit [data/profile.json](data/profile.json) to change the display name or site name.
4. Follow [SETUP.md](SETUP.md) to add your own lists and automation credentials. For a manual start, use the settings icon beside your name, import a Queue export or record progress, and download `manual.json`. Copy it into `data/imports/` in your clone. Local changes and bookmarks stay in the browser until you deliberately transfer a file.
5. Review the files before committing. **A public repository publishes its history, including imports and spoiler text.** Never put tokens in the data files. Push your changed profile and data to `main`, then run **Actions → Sync recaps**.

### A prompt for Codex

> Read README.md and SETUP.md. Configure this clone of Last Frame for my own watch lists. Start with the personalisation command and keep the local backup. Use my exported lists, map MAL parts with the same series ID, group movie sequels in watch order, and keep unknown progress at zero. Keep credentials in local environment files and Actions secrets. Run tests and a static build. Show me the proposed public data before publishing.

## Hosting

For **GitHub Pages**, open **Settings → Pages → Build and deployment** and select **GitHub Actions**. Run **CI and Pages** on `main` or push a change. The workflow obtains the repository prefix from Pages, validates the journal and deploys the contents of `out/`. Pull requests run the checks without publishing. A template copy may need workflows enabled under the Actions tab.

For **another static host**, run `npm run build` and publish `out/`. Set `NEXT_PUBLIC_BASE_PATH` at build time only for a subdirectory, for example `/journal`. Run `npm start` to serve the export locally. Use the same prefix for the preview. No server, login, API key or database is required to read committed recaps.

## How spoilers and updates work

- The [reader](src/lib/recap/assembler.ts) checks viewing progress before requesting a file. Marking a season or film unfinished hides its ending. Episode lookups request just the last recorded episode after the viewer chooses to see it. The reader uses TVmaze, Kitsu, Jikan and exact episode notes. An unavailable episode never falls back to a later episode or an entire season.
- [Series mappings](data/series.json) group MAL IDs. [TV records](data/queue-series.json) map Queue links to TVmaze broadcast seasons. [Release notes](data/releases.json) include the announcement or release source. Review them as new seasons arrive.
- A daily workflow at 02:23 UTC or a manual run compares tracker counts and status with saved progress. An episode count change requires no new artwork, model call or story file. Generation is limited to completed seasons and [requested films](data/requests.json). Public archives are separate snapshots. Refresh those with the [setup instructions](SETUP.md).
- Changes are tested and built before the workflow publishes them. The static export contains only eligible recap files. Older versions remain in the Git history.
- [TrackerAdapter](src/lib/trackers/types.ts) separates list sources from [MetadataProvider](src/lib/metadata/types.ts). A self-hosted integration can replace [JsonRecapStore](scripts/recap-store.mjs) with a SQLite or Drizzle implementation of `snapshot`, `readRecap` and `commit`. Materialise a JSON snapshot for a static build.

### Maintaining the catalogue

Use `npm run catalogue` to check season counts, missing mappings and illustrated guides. The [update instructions](SETUP.md#refresh-recorded-progress) explain how to preview signed-in Queue counts, preserve owner corrections, add a new season and supply a missing synopsis. Keep credentials out of the repository.

### Checks

```sh
npm run catalogue
npm run typecheck
npm run lint
npm test
npm run build
```

Tests use fixtures and the current journal. They check the exact paths read at each cutoff, season and franchise order, partial progress, no-change runs, rollback, response validation and credential isolation. They do not require paid API calls.

## Credits and reuse

The [MIT licence](LICENSE) covers the application code. It does not grant rights to third-party artwork, logos, anime stills or film images. Source records are in [sources](sources/). Use images you have permission to publish. [TVmaze](https://www.tvmaze.com/api#licensing) supplies episode data under [CC BY-SA](https://creativecommons.org/licenses/by-sa/4.0/). Images also come from official anime sites, MetaHub and TMDB.

This product uses the TMDB API but is not endorsed or certified by TMDB.
