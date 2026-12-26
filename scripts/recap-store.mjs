import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { z } from "zod";
import { indexSchema, recapSchema, stateSchema, titleSchema } from "../src/lib/recap/schema.ts";

// A shared catalogue can label and illustrate new imports but cannot set a watch boundary.
const seriesSchema = z.record(z.string(), titleSchema.pick({
  series_id: true, season_number: true, part_number: true, series_title: true, label: true,
  order: true, tvmaze_id: true, poster: true, backdrop: true, genres: true, premise: true
}).partial());

async function readJson(path, fallback) {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT" && fallback !== undefined) return fallback;
    throw error;
  }
}

async function writeJson(path, value) {
  const temp = path + "." + randomUUID() + ".tmp";
  await mkdir(dirname(path), { recursive: true });
  try {
    await writeFile(temp, JSON.stringify(value, null, 2) + "\n", { flag: "wx" });
    await rename(temp, path);
  } finally {
    await rm(temp, { force: true });
  }
}

// A database implementation can replace these three operations and transact commit().
export class JsonRecapStore {
  constructor(dataDir) {
    this.dir = dataDir;
  }

  async snapshot() {
    return {
      series: seriesSchema.parse(await readJson(join(this.dir, "series.json"), {})),
      index: indexSchema.parse(await readJson(join(this.dir, "index.json"), { titles: [] })),
      state: stateSchema.parse(await readJson(join(this.dir, "state.json"), { entries: {} }))
    };
  }

  async readRecap(path) {
    const recap = await readJson(join(this.dir, "recaps", path), null);
    return recap === null ? null : recapSchema.parse(recap);
  }

  async commit({ index, state, recaps }) {
    // Validate the complete change set before the first write. Publish the manifest last.
    indexSchema.parse(index);
    stateSchema.parse(state);
    for (const recap of recaps.values()) recapSchema.parse(recap);
    for (const [path, recap] of recaps) {
      await writeJson(join(this.dir, "recaps", path), recap);
    }
    await writeJson(join(this.dir, "index.json"), index);
    await writeJson(join(this.dir, "state.json"), state);
  }
}
