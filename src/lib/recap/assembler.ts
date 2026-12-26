import { eligiblePaths, episodeOf, compareEntries, groupKey, finished } from "./filter.ts";
import { entryKey, recapSchema, type Recap, type Title } from "./schema.ts";

export type Section = { title: Title; paths: string[] };
export function planRecap(titles: Title[], active: Title, cutoff: number, includeCurrent: boolean): Section[] {
  const plan: Section[] = [];
  for (const title of titles.filter(t => groupKey(t) === groupKey(active)).sort(compareEntries)) {
    const current = entryKey(title) === entryKey(active);
    if (current ? !includeCurrent : compareEntries(title, active) >= 0 || !finished(title)) continue;
    const paths = eligiblePaths(title, current ? cutoff : undefined);
    const full = paths.find(path => !episodeOf(path));
    if (full) plan.push({ title, paths: [full] });
    else if (current && paths.length) {
      paths.sort((a, b) => episodeOf(a) - episodeOf(b));
      plan.push({ title, paths });
    }
  }
  return plan;
}

export function verifyRecap(title: Title, path: string, data: unknown): Recap {
  const item = recapSchema.parse(data);
  if (entryKey(item) !== entryKey(title) || item.season_number !== title.season_number ||
      item.episode_number !== episodeOf(path) || !eligiblePaths(title).includes(path)) {
    throw new Error("This recap does not match the selected title or episode.");
  }
  return item;
}

export async function readSection(section: Section, read: (path: string) => Promise<unknown>) {
  const records = await Promise.all(section.paths.map(async path => {
    if (!eligiblePaths(section.title).includes(path)) throw new Error("Outside the watched range.");
    return verifyRecap(section.title, path, await read(path));
  }));
  const latest = records.at(-1);
  if (!latest) throw new Error("No recap is available for this cutoff.");
  return { records, beats: latest.rolling ?? latest.beats };
}
