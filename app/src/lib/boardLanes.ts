// Rows on a board: the columns stay as they are (job type, status...), and the board is split into rows (by client, say), each row
// optionally split again into sub-rows. Each row shows the same columns, so a card's column means the same thing in every row.
// Pure: the page passes in how to split a list, so the Jobs and Tasks boards share this.

export type LaneGroup<T> = { key: string; label: string; items: T[] };
export type Lane<T> = LaneGroup<T> & { subs: LaneGroup<T>[] };
export type Splitter<T> = (items: T[]) => LaneGroup<T>[];

/** The rows and sub-rows for a board, or [] when the board has no rows. Empty rows are left out; a sub-row's key includes its row's. */
export function buildLanes<T>(items: T[], lane?: Splitter<T>, sub?: Splitter<T>): Lane<T>[] {
  if (!lane) return [];
  return lane(items).filter((g) => g.items.length > 0).map((g) => ({
    ...g,
    subs: sub ? sub(g.items).filter((s) => s.items.length > 0).map((s) => ({ ...s, key: `${g.key}/${s.key}` })) : [],
  }));
}

/** The "Then by" choice only counts when there are rows and it differs from the rows and the columns. */
export const subLaneOf = <K extends string>(lane: K, sub: K, columns: K | "", none: K): K => (lane === none || sub === lane || sub === columns ? none : sub);
