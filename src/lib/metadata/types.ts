import type { TrackedEntry } from "../trackers/types.ts";

export interface SeasonMetadata {
  synopsis: string;
  source: "jikan" | "anilist" | "tmdb";
  stills?: string[];
}

export interface MovieMetadata {
  tmdb_id: number;
  title: string;
  year?: number;
  poster?: string;
  synopsis: string;
  collection_id?: number;
  collection_name?: string;
  stills?: string[];
}

export interface MetadataProvider {
  season?(entry: TrackedEntry): Promise<SeasonMetadata>;
  movie?(entry: TrackedEntry): Promise<MovieMetadata>;
}
