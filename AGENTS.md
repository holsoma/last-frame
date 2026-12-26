# Working on Last Frame

Use UK English and avoid em dashes. The public site is a static Next.js export. Keep credentials and private exports out of browser code, public files and commits.

## Helping a new owner

- Read README.md and SETUP.md. Check data/profile.json and the Git remote to distinguish the published journal from a new template copy.
- When asked to replace the sample journal, use the personalisation script described in the README. It makes an ignored backup. Keep any existing work the owner wants to retain.
- Use supplied watch lists and public profile links the owner identifies. Never invent progress or mark planned entries as watched. Keep unrelated profile information, scores and raw exports out of commits.
- Map MAL season and part IDs in data/series.json. A movie collection shares a series_id and uses release order. Prefer TMDB IDs over title matching.
- Check SETUP.md for the signed-in Queue refresh. Run npm run catalogue to validate the counts and guide artwork. Preserve unreported seasons and never infer a season from a watched flag. Run npm run sync for configured sources. Keep authentication local or in Actions secrets. New recaps require a configured runner. Check the changed files before publishing.

## Spoiler boundaries and checks

- Inspect progress before reading story material. Use eligiblePaths and planRecap to filter before fetching, including for older cutoffs. Never use an unfinished season’s full synopsis or an unwatched sequel as model input.
- Use on-demand episode lookups inside the journal. Add source-checked notes for gaps only. Store season endings only at completion. Film recaps require an explicit key in data/requests.json. Queue’s watched flag cannot establish an episode number.
- Pair original prose with relevant stills. Keep image sources and credits. Season endings are for completed seasons only.
- Keep data/index.json free of plot summaries and keep individual recap files under data/recaps. Do not edit generated files in out or public/recaps.
- Verify npm run typecheck, npm run lint, npm test and npm run build. Test both a project subpath and root hosting when changing URL handling. A no-change sync should leave the Git tree unchanged.
