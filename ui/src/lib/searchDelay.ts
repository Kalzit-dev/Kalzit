/**
 * How long a search field waits after the last key before the server is asked. Between two keys of
 * fast typing lie under 120 ms, so a word is one request, and the list follows without a pause that
 * is noticed (docs/quality/performance/snappy-092.md, SN-8).
 */
export const SEARCH_DELAY_MS = 150;
