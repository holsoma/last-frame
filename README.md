# Last Frame

[Open the journal](https://holsoma.github.io/last-frame/) · [Use this template](https://github.com/holsoma/last-frame/generate) · [Set up a watch list](SETUP.md)

Last Frame helps you remember what happened before the next season starts. Pick a series, choose the last part you finished and reveal a short recap with stills from the episodes. If you stopped halfway through, you can read just the last episode’s synopsis.

## Using the journal

You can browse without signing in. The starting counts come from [Amos’s MyAnimeList](https://myanimelist.net/animelist/holsoma) and [Queue](https://www.queue.co/users/holsoma) history. **Your changes and bookmarks stay in this browser.** They do not change the published journal or either connected account. Clearing site data removes local changes.

| What you want to do | Where to go |
| --- | --- |
| Catch up before a new season | Open [Emily in Paris](https://holsoma.github.io/last-frame/#title/tv:emily), select Season 5 and choose **Reveal recap**. The banner shortcut opens the recap directly, including the ending. |
| Remember your last episode | Set the number of episodes you have finished and choose **Show synopsis**. Try [Blue Lock](https://holsoma.github.io/last-frame/#title/anime:49596) for an example. |
| Follow a split season | Open [Attack on Titan](https://holsoma.github.io/last-frame/#title/anime:titan) and choose a season and part. Episode numbers start again at 1 for each part. |
| Find older titles | Turn on **Show older titles** or press `/` to search the whole catalogue. Press `Esc` to clear the search. |
| Save a title for later | Select the bookmark on its poster. Open **Bookmarks** to find it again. |
| Check a release date | Open **Upcoming** for dates, release windows and links to announcements. A renewal can appear before a date is known. |

The **Anime** and **Western** tabs put series first. Films share the same tabs. Western also includes live-action series from outside the US and Europe. The avatar and handle in the header lead back to this repository.

### How spoilers work

- A season recap includes the ending. Each finished season or part has its own reveal button when a recap is available. Lowering your count hides the ending again.
- **Show synopsis** looks up the exact episode you recorded. A checked note fills known gaps. Otherwise the reader tries TVmaze, then Kitsu and Jikan for anime. If none has a matching description, the card says so. It never substitutes a later episode.
- **Watched on Queue** means Queue records the title but the journal has no confirmed episode count. Select the last episode you finished to see its synopsis.
- The spoiler controls protect the reading experience. Published recap files and repository history are public.

### Film requests

To suggest a film for this journal, [open a GitHub issue](https://github.com/holsoma/last-frame/issues/new). Include the title, release year and which film you finished. For a series, mention the sequel you are preparing for. Please leave spoilers and private account details out of the issue.

For example, [Jumanji: The Next Level](https://holsoma.github.io/last-frame/#title/movie:512200) covers the previous film before *Open World*. An issue is a suggestion. The owner reviews requests before adding a recap.

## Start your own journal

### 1. Run the sample

Choose [Use this template](https://github.com/holsoma/last-frame/generate), create your repository and clone it. Open a terminal in the clone with Node.js 22.18 or later installed. GitHub Actions uses Node 24.

```sh
npm ci
npm run dev
```

Open [localhost:4402](http://localhost:4402). Reading the sample needs no API keys. Stop the development server with `Ctrl+C` before replacing the sample data.

### 2. Add your identity

In your own copy, run the following once. The last two arguments are optional MyAnimeList and Queue handles.

```sh
npm run personalise -- --reset "Your Name" "yourMALhandle" "yourQueueHandle"
```

This moves the previous profile, imports, progress and personal recaps into an ignored backup under `.local/`. It keeps reusable guides, artwork, series mappings and release notes. The command sets profile links. Fetching lists is a separate step.

- Edit [data/profile.json](data/profile.json) to change the name, site title and watch list links.
- The header takes the GitHub owner from the Actions repository or your local GitHub remote named `origin`. It uses that owner’s avatar and links to the repository. To override it, set `NEXT_PUBLIC_REPOSITORY=owner/repository` in `.env.local` or your build environment and rebuild.
- Update the live journal, template and issue links in this README to point to your copy.

### 3. Choose a starting point

**One title, no account needed.** Put the following in [data/imports/manual.json](data/imports/manual.json) in your empty copy. This example records three watched episodes of the first season.

```json
[
  {
    "media_type": "anime",
    "external_id": "16498",
    "title": "Attack on Titan",
    "season_number": 1,
    "status": "watching",
    "last_watched_episode": 3,
    "total_episodes": 25
  }
]
```

Run `npm run sync` followed by `npm run dev`. Search for the title, then open its last episode. Keep existing rows when adding more titles. Manual records take priority over tracker updates for the same ID.

**A public watch list.** Replace the handles and run only the commands for the services you use. The Queue commands run as a pair.

```sh
node scripts/archive-anime.mjs yourMALhandle
node scripts/match-kitsu.mjs
node scripts/archive-queue.mjs yourQueueHandle
node scripts/catalogue-queue.mjs
npm run catalogue
```

The public Queue feed gives title-level status. The Watching tile shows the **next** episode. Use the watched totals under **Seasons & Episodes** when recording progress. [Preview and apply confirmed counts](SETUP.md#refresh-recorded-progress) to avoid overwriting a season with blank data.

## Maintain the catalogue

| Change | File or command |
| --- | --- |
| Check the catalogue without changing it | `npm run catalogue` checks episode mappings, season counts and guide artwork. |
| Add a new season or split an anime into parts | Update [TV season totals](data/queue-series.json) or [MAL part mappings](data/series.json). Follow the [episode mapping instructions](SETUP.md#add-a-guide-or-repair-an-episode). |
| Repair a missing synopsis | Add a sourced note for one MAL ID and episode in [data/episode-notes.json](data/episode-notes.json). |
| Write an illustrated recap | Follow the [guide format](SETUP.md#add-a-guide-or-repair-an-episode). Pair each key moment with a still from that season and record the credits in [sources](sources/). |
| Approve a film request | Add its exact key to [data/requests.json](data/requests.json). [Film setup](SETUP.md#tv-seasons-and-film-requests) explains the ID formats and watched requirement. |
| Change the opening banner or announce a release | Edit the order in [featured.tsx](src/app/featured.tsx) and the dates and sources in [releases.json](data/releases.json). |

The [Sync recaps workflow](.github/workflows/sync-recaps.yml) runs daily at 02:23 UTC or on manual dispatch. It compares configured sources with saved progress. It does not refresh the public archives or sign in to Queue. A count change alone needs no model call. Generating a new ending can incur API charges. See [credentials and generation](SETUP.md#generate-and-publish).

**Before publishing**, check the changes for personal information and spoilers. Keep credentials in `.env.local` or GitHub Actions secrets. Keep raw exports in the ignored `data/imports/private/` directory. Only commit records you intend to share.

### Check and publish

```sh
npm run catalogue
npm run typecheck
npm run lint
npm test
npm run build
```

For a local preview of the static build, run `npm start`. For **GitHub Pages**, select **Settings → Pages → Build and deployment → GitHub Actions** in your repository. Push to `main` or run **CI and Pages**. The workflow checks the journal and publishes the contents of `out/`.

For another static host, publish `out/`. Set `NEXT_PUBLIC_BASE_PATH` at build time when hosting under a subdirectory such as `/journal`. Use the same prefix for the local preview.

### A prompt for Codex

> Read README.md and SETUP.md. Configure this template copy for my watch lists. Keep the local backup, preserve confirmed episode counts, flag conflicting season numbers and leave unknown counts unset. Check the illustrated guides, run the tests and build the site. Show me which records would become public before publishing.

## Credits and reuse

The [MIT licence](LICENSE) covers the application code. Third-party artwork, logos and stills belong to their respective owners. Check [source records](sources/) and publication rights before reusing them.

[TVmaze](https://www.tvmaze.com/api#licensing) supplies episode data under [CC BY-SA](https://creativecommons.org/licenses/by-sa/4.0/). Other sources include official series sites, [Kitsu](https://kitsu.app/), [Jikan](https://jikan.moe/), [Fribb’s anime mappings](https://github.com/Fribb/anime-lists), MetaHub and TMDB.

This product uses the TMDB API but is not endorsed or certified by TMDB.
