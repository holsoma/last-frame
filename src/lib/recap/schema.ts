import { z } from "zod";

const id = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const count = z.number().int().nonnegative().max(100000);
const text = z.string().trim().min(1).max(2000);
const picture = z.string().max(1024).refine(value =>
  /^https:\/\/[^\s]+$/.test(value) ||
  (/^\/?[\w.\/-]+$/.test(value) && !value.includes("..") && !value.startsWith("//")));
const fields = {
  media_type: z.enum(["anime", "tv", "movie"]),
  external_id: id,
  season_number: count,
  status: z.enum(["watching", "completed", "planned", "on_hold", "dropped"])
};
export const trackedEntrySchema = z.object({
  ...fields,
  title: text,
  last_watched_episode: count,
  total_episodes: count.optional(),
  part_number: count.optional(),
  series_id: id.optional(),
  poster: picture.optional(),
  year: count.optional(),
  format: text.optional(),
  episode_url: z.url({ protocol: /^https$/ }).optional(),
  tvmaze_id: z.number().int().positive().optional(),
  imdb_id: z.string().regex(/^tt\d+$/).optional(),
  tmdb_id: z.number().int().positive().optional()
});
export type TrackedEntry = z.infer<typeof trackedEntrySchema>;
export const entryKey = (item: Pick<TrackedEntry, "media_type" | "external_id">) =>
  item.media_type + ":" + item.external_id;

export const titleSchema = trackedEntrySchema.extend({
  episode_number: count,
  last_synced_hash: text,
  recap_paths: z.array(z.string().regex(/^(anime|tv|movies)\/(?:[\w-]+\/)*[\w-]+\.json$/)),
  series_title: text.optional(),
  backdrop: picture.optional(),
  genres: z.array(text).optional(),
  premise: text.optional(),
  label: text.optional(),
  order: z.number().finite().optional()
});
export type Title = z.infer<typeof titleSchema>;
export const indexSchema = z.object({ titles: z.array(titleSchema) });
export const stateSchema = z.object({
  entries: z.record(z.string(), trackedEntrySchema.extend({ content_hash: text }))
});
export const beatsSchema = z.strictObject({
  where_things_left_off: text,
  key_events_and_twists: z.array(text).min(1).max(8),
  active_characters_threads: z.array(text).min(1).max(8),
  things_to_remember: z.array(text).min(1).max(8)
});
export type Beats = z.infer<typeof beatsSchema>;
export const recapSchema = z.strictObject({
  ...fields,
  episode_number: count,
  last_synced_hash: text,
  level: z.enum(["season", "movie"]),
  beats: beatsSchema,
  stills: z.array(picture).max(8).optional()
}).refine(r => r.status === "completed" && r.episode_number === 0 && (r.level === "movie") === (r.media_type === "movie"),
  "Recap type, progress or completion status is inconsistent");
export type Recap = z.infer<typeof recapSchema>;
