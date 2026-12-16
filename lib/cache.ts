// Cache windows for Centaur reads, in one place.
//
// They used to be a literal in lib/desk.ts and a second literal in lib/centaur.ts, and the UI copy
// quoting them ("cached for 60 seconds") went stale the moment lib/desk.ts moved to 5 minutes. The
// UI now reads these constants, so a retuned TTL can no longer make the page lie.

/** How long the last good answer keeps being served once a read starts failing. */
export const KEEP_LAST_GOOD_MS = 60_000

/** In-process TTL per read family. Long enough to absorb a traffic spike, short enough to stay live. */
export const TTL = {
  /** The asset map and class lookups: slow-moving, and the most expensive read to rebuild. */
  classes: 30 * 60_000,
  /** Board candidate lists, which move with the rankings. */
  candidates: 10 * 60_000,
  /** One composed desk, keyed by its three trader ids. */
  desk: 5 * 60_000,
} as const
