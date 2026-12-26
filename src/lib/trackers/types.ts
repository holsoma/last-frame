import type { TrackedEntry } from "../recap/schema.ts";

export interface TrackerAdapter {
  fetchProgress(): Promise<TrackedEntry[]>;
}

export type { TrackedEntry };
