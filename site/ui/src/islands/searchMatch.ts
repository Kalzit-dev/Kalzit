/**
 * The site's search (board UiSite, frame 9, D8): a small index per language that the build writes
 * (/search.en.json, /search.de.json) and the browser searches. No service, no WebAssembly. This
 * file is the part both share: the shape of an entry and the matching.
 */

/** The kinds of entries, in the order the results show them. */
export const KINDS = ["component", "prop", "token", "icon", "page"] as const;
export type Kind = (typeof KINDS)[number];

export interface Entry {
  /** The kind. */
  k: Kind;
  /** The title: a component, `loading · Button`, a token, an icon, a page or heading. */
  t: string;
  /** One line under the title. */
  d: string;
  /** The address. */
  h: string;
  /** Further words that find it, from its page and the guide: "Laden" finds Skeleton. */
  w: string;
}

export interface Hit {
  entry: Entry;
  /** The word of `w` that found it, when the title did not. */
  via: string | null;
  score: number;
}

/** Lower case without accents, so "Schaltflache" finds "Schaltfläche". */
export function fold(text: string): string {
  return text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
}

/** The words of a text: split at anything but letters and digits, and at camelCase. */
export function wordsOf(text: string): string[] {
  return text
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

/** An entry prepared for matching once, when the index has loaded. */
export interface Prepared {
  entry: Entry;
  title: string;
  titleWords: string[];
  /** `lead`: the word stands in the line under the title too, so it says more about the entry. */
  words: { folded: string; word: string; lead: boolean }[];
}

export function prepare(entries: readonly Entry[]): Prepared[] {
  return entries.map((entry) => {
    const lead = new Set(wordsOf(entry.d).map(fold));
    return {
      entry,
      title: fold(entry.t),
      titleWords: wordsOf(entry.t).map(fold),
      words: entry.w
        .split(" ")
        .filter(Boolean)
        .map((word) => ({ folded: fold(word), word, lead: lead.has(fold(word)) })),
    };
  });
}

/**
 * The entries a query finds, best first. Every word of the query must match: a match in the
 * title counts most (the whole title, then its start, then the start of one of its words), a
 * word of the page or the guide less. Each kind keeps at most `perKind` hits.
 */
export function search(index: readonly Prepared[], query: string, perKind = 6): Hit[] {
  const terms = wordsOf(query).map(fold);
  const whole = fold(query.trim());
  if (terms.length === 0 && whole === "") return [];
  const hits: Hit[] = [];
  for (const item of index) {
    let score = 0;
    let via: string | null = null;
    let all = true;
    if (item.title === whole) score += 100;
    else if (whole !== "" && item.title.startsWith(whole)) score += 60;
    else if (whole.length > 1 && item.title.includes(whole)) score += 40;
    for (const term of terms) {
      if (item.titleWords.some((word) => word === term)) score += 30;
      else if (item.titleWords.some((word) => word.startsWith(term))) score += 20;
      else if (item.title.includes(term)) score += 10;
      else {
        // The word itself before a longer one it starts ("Laden" before "ladende").
        const found =
          item.words.find((word) => word.folded === term) ??
          item.words.find((word) => word.folded.startsWith(term));
        if (found === undefined) {
          all = false;
          break;
        }
        score += (found.folded === term ? 6 : 4) + (found.lead ? 3 : 0);
        via ??= found.word;
      }
    }
    // A query of signs only ("--") still finds tokens by their title.
    if (terms.length === 0 && score === 0) all = false;
    if (all && score > 0) hits.push({ entry: item.entry, via, score });
  }
  hits.sort(
    (a, b) =>
      b.score - a.score ||
      KINDS.indexOf(a.entry.k) - KINDS.indexOf(b.entry.k) ||
      a.entry.t.localeCompare(b.entry.t),
  );
  const counts = new Map<Kind, number>();
  return hits.filter((hit) => {
    const count = counts.get(hit.entry.k) ?? 0;
    counts.set(hit.entry.k, count + 1);
    return count < perKind;
  });
}

/** Hits in groups by kind, in the order of KINDS. */
export function grouped(hits: readonly Hit[]): { kind: Kind; hits: Hit[] }[] {
  return KINDS.map((kind) => ({ kind, hits: hits.filter((hit) => hit.entry.k === kind) })).filter(
    (group) => group.hits.length > 0,
  );
}
