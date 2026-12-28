/**
 * How long a panel's queries on a public page may run before the page's own refresh replaces them
 * after all: the connection may be lost, and then no answer ever comes. A visitor is not told how
 * long the server lets a query run, so the time follows what the panel's runs did.
 */
export const RUN_LOST_AFTER_MS = 5 * 60_000;
/** Never more: the longest an answer takes with the highest time limit (an hour's wait, an hour's
 * run) and 10 s for its way. */
export const LONGEST_PATIENCE_MS = (2 * 3600 + 10) * 1000;

const within = (ms: number) => Math.min(LONGEST_PATIENCE_MS, Math.max(RUN_LOST_AFTER_MS, ms));

/** After a run given up: twice the time, so a query that only takes long answers in the end. */
export const patienceAfterLost = (patience: number) => within(patience * 2);

/**
 * After a run that ended: twice what it took. A quick panel is back at the shortest time, however
 * many connections were lost before, and a slow one is not cut the next time.
 */
export const patienceAfterAnswer = (tookMs: number) => within(tookMs * 2);
