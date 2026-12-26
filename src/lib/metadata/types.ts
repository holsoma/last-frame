import type { TrackedEntry } from "../trackers/types.ts";

export interface SeasonMetadata {
  synopsis: string;
  source: "jikan" | "anilist";
}

export interface EpisodeMetadata extends SeasonMetadata {
  episode_number: number;
  title: string;
}

export interface MovieMetadata {
  tmdb_id: number;
  title: string;
  year?: number;
  poster?: string;
  synopsis: string;
  collection_id?: number;
  collection_name?: string;
  related?: { tmdb_id: number; title: string; year?: number }[];
}

export interface MetadataProvider {
  episode?(entry: TrackedEntry, number: number): Promise<EpisodeMetadata>;
  season?(entry: TrackedEntry): Promise<SeasonMetadata>;
  movie?(entry: TrackedEntry): Promise<MovieMetadata>;
}
