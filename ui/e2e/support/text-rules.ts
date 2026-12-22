import type { Page } from "@playwright/test";
import type { Finding, Severity } from "./audit";
import { stableText } from "./glitches";
import { catalogs, type Language } from "./i18n";

/**
 * What a page says, judged against the app's own texts (`npm run e2e:sweep`, report only): keys
 * and placeholders that reached the screen, values that are none, wrong plurals, words of the
 * other language and raw codes or server errors. `readTexts` collects the texts in the browser,
 * `checkTexts` judges them here (unit tests in text-rules.test.ts); known exceptions with their
 * reasons are in e2e/sweep/allow-texts.ts.
 */

export type TextRule =
  | "raw-key"
  | "placeholder"
  | "bad-value"
  | "plural"
  | "language"
  | "raw-code"
  | "server-error";

export interface PageText {
  text: string;
  /** Set in code: a query, an address, a value in the code font. Only broken values count there. */
  mono: boolean;
  /** Where it comes from: the page's text or an attribute (`aria-label`, `title`, ...). */
  source: string;
  element: string;
  /** The element in the page (support/audit.ts), for the picture. */
  ref: number;
  /** The allowlist's selectors that match it, by index. */
  selectors: readonly number[];
}

export interface TextProblem {
  rule: TextRule;
  /** The word or value it is about. */
  match: string;
}

export interface AllowedText {
  rule: TextRule;
  /** The match (`TextProblem.match`) or, for `language`, the whole text. */
  pattern?: RegExp;
  /** A CSS selector the text's element, or one it lies in, matches. */
  selector?: string;
  /** The pages it holds for, by name; every page when absent. */
  page?: RegExp;
  language?: Language;
  reason: string;
}

const SEVERITY: Record<TextRule, Severity> = {
  "raw-key": "broken",
  placeholder: "broken",
  "bad-value": "broken",
  "server-error": "broken",
  language: "off",
  plural: "off",
  "raw-code": "off",
};

const KIND: Record<TextRule, string> = {
  "raw-key": "a message key instead of its text",
  placeholder: "a placeholder nobody filled",
  "bad-value": "a value that is none",
  plural: "the wrong number form",
  language: "a text in the other language",
  "raw-code": "a raw code or field name",
  "server-error": "a raw server error",
};

const other = (language: Language): Language => (language === "de" ? "en" : "de");

/** A text with its numbers and placeholders evened out: "3 rows", "{count} rows" are "# rows". */
const shape = (text: string) =>
  text
    .replace(/\{\w+\}/g, "#")
    .replace(/\d[\d.,]*/g, "#")
    .replace(/\s+/g, " ")
    .trim();

const PLACEHOLDERS = new Set(
  Object.values(catalogs.en).flatMap((message) =>
    [...message.matchAll(/\{(\w+)\}/g)].map((found) => found[1] ?? ""),
  ),
);

const shapes: Record<Language, ReadonlySet<string>> = {
  de: new Set(Object.values(catalogs.de).map((message) => shape(message).toLowerCase())),
  en: new Set(Object.values(catalogs.en).map((message) => shape(message).toLowerCase())),
};

/** English words on -s that are no plurals, or the same for one and many. */
const NO_PLURAL = new Set(
  "is was has does this its as us ms ns plus minus less always status access process series".split(
    " ",
  ),
);

/**
 * The nouns the catalogs count with, from the messages that come in a pair ("{count} Zeile",
 * "{count} Zeilen"). In German only capitalized words, as an adjective takes other endings. In
 * English also the ones that never had a form for one, which is how "1 rows" comes about.
 */
function countedNouns(language: Language): { one: ReadonlySet<string>; many: ReadonlySet<string> } {
  const messages = catalogs[language];
  const word = language === "de" ? "(\\p{Lu}[\\p{L}-]+)" : "([a-z]+)";
  const single = new RegExp(`(?:\\{\\w+\\}|\\b1) ${word}`, "u");
  const several = new RegExp(`\\{\\w+\\} ${word}`, "u");
  const one = new Set<string>();
  const many = new Set<string>();
  for (const [key, message] of Object.entries(messages)) {
    const stem = /^(.*?)(?:One|\.one)$/.exec(key)?.[1];
    if (stem === undefined) continue;
    const plural = ["Many", "Other", ".many", ".other", ""]
      .map((end) => messages[`${stem}${end}`])
      .find((text) => text !== undefined);
    const a = single.exec(message)?.[1];
    const b = plural === undefined ? undefined : several.exec(plural)?.[1];
    // The same noun: "row" and "rows", not "hidden" and "elements".
    if (a === undefined || b === undefined || a === b || a.slice(0, 3) !== b.slice(0, 3)) continue;
    one.add(a);
    many.add(b);
  }
  if (language === "en") {
    for (const message of Object.values(messages)) {
      for (const found of message.matchAll(/\{count\} ([a-z]{2,}s)\b/g)) {
        const noun = found[1] ?? "";
        if (!NO_PLURAL.has(noun)) many.add(noun);
      }
    }
  }
  // A word that is both (another noun's plural) says nothing.
  const both = [...one].filter((noun) => many.has(noun));
  for (const noun of both) {
    one.delete(noun);
    many.delete(noun);
  }
  return { one, many };
}

const NOUNS: Record<Language, ReturnType<typeof countedNouns>> = {
  de: countedNouns("de"),
  en: countedNouns("en"),
};

/** Words only one of the two languages has; a text of two others and none of its own is foreign. */
const WORDS: Record<Language, ReadonlySet<string>> = {
  en: new Set(
    "the and is are this that with your you for from has have it of to can or which when they be by does isn't can't don't there their no yes".split(
      " ",
    ),
  ),
  de: new Set(
    "der das und ist sind nicht mit für ein eine einen einem einer dem den des auf von zu du dein deine deinen wird werden im oder keine kein keinen aus bei auch noch nur wenn dass hier zum zur nach über".split(
      " ",
    ),
  ),
};

const BAD_VALUE = /\bundefined\b|\bNaN\b|\bInvalid Date\b|\[object \w+\]/;
/** As a value of its own ("Owner: null"); in a sentence it is a word, in German the number. */
const BAD_NULL = /(?:^|[:(]\s?)(null)(?=$|[),])/;
const SERVER_ERROR =
  /\bInternal Server Error\b|\binternal error\b|\bstatus code \d{3}\b|\bHTTP [45]\d\d\b|\bSQLSTATE\b|\bno such (?:table|column)\b|\bpanicked at\b|\berror sending request\b|\bexpected .{1,40} at line \d+|\bTypeError\b|\bCannot read propert/i;
const SNAKE = /(?<![\w./$@-])[a-z][a-z0-9]*(?:_[a-z0-9]+)+(?![\w/@-])/;
const CAMEL = /(?<![\w./$@-])[a-z]+[A-Z][a-z]\w*(?![\w/@-])/;

/** The field names and codes the app's own messages speak of ("refId", "pg_dump"). */
const SPOKEN_CODES = new Set(
  Object.values(catalogs.en).flatMap((message) =>
    [SNAKE, CAMEL].flatMap((form) => message.match(new RegExp(form, "g")) ?? []),
  ),
);

function rawCode(text: string): string | undefined {
  return [SNAKE, CAMEL]
    .flatMap((form) => text.match(new RegExp(form, "g")) ?? [])
    .find((code) => !SPOKEN_CODES.has(code));
}

function pluralProblem(text: string, language: Language): string | undefined {
  // "1 rows", not "1.5", "11", "10:01" or "2–1".
  for (const found of text.matchAll(/(?<![\p{L}\d.,:/–-])1[ \u00a0\u202f]([\p{L}]+)/gu)) {
    const noun = found[1] ?? "";
    if (NOUNS[language].many.has(noun)) return `1 ${noun}`;
  }
  // "3 row" where the noun ends its phrase; "a 3 row limit" is fine.
  for (const found of text.matchAll(
    /(?<![\p{L}\d.,:/–-])(\d+)[ \u00a0\u202f]([\p{L}-]+)(?=$|[,.;)·])/gu,
  )) {
    const noun = found[2] ?? "";
    if (Number(found[1]) !== 1 && NOUNS[language].one.has(noun)) return `# ${noun}`;
  }
  return undefined;
}

function isForeign(text: string, language: Language): boolean {
  const foreign = other(language);
  const plain = shape(text).toLowerCase();
  if (/\p{L}{3}/u.test(plain) && shapes[foreign].has(plain) && !shapes[language].has(plain)) {
    return true;
  }
  const words = new Set(text.toLowerCase().match(/[\p{L}']+/gu) ?? []);
  const count = (list: ReadonlySet<string>) => [...words].filter((word) => list.has(word)).length;
  return count(WORDS[foreign]) >= 2 && count(WORDS[language]) === 0;
}

/** Everything wrong with one text on a page in this language. */
export function textProblems(
  { text, mono }: Pick<PageText, "text" | "mono">,
  language: Language,
): TextProblem[] {
  const problems: TextProblem[] = [];
  const add = (rule: TextRule, match: string | undefined) => {
    if (match !== undefined) problems.push({ rule, match });
  };
  add("bad-value", BAD_VALUE.exec(text)?.[0]);
  if (mono) return problems;
  add("bad-value", BAD_NULL.exec(text)?.[1]);
  const key = (text.match(/[A-Za-z][\w-]*(?:\.[\w-]+)+/g) ?? []).find((token) =>
    Object.hasOwn(catalogs.en, token),
  );
  add("raw-key", key);
  const placeholder = [...text.matchAll(/(?<![{$])\{(\w+)\}(?!\})/g)].find((found) =>
    PLACEHOLDERS.has(found[1] ?? ""),
  );
  add("placeholder", placeholder?.[0]);
  add("server-error", SERVER_ERROR.exec(text)?.[0]);
  add("plural", pluralProblem(text, language));
  if (key === undefined) add("raw-code", rawCode(text));
  if (isForeign(text, language)) add("language", stableText(text));
  return problems;
}

/**
 * A text with the names people gave their things taken out (each with the suffix `unique` in
 * support/api.ts adds, by which they are told from the app's own words), so a German dashboard
 * name does not make an English page German. A suffix without a digit is told by its length.
 */
export function withoutNames(text: string, names: readonly string[]): string {
  return names.reduce((rest, name) => {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const suffix = "(?:(?=[a-z]*\\d)[a-z0-9]{4,14}|[a-z]{12})\\b";
    return rest.replace(new RegExp(`${escaped} ${suffix}`, "g"), "#");
  }, text);
}

/** The findings of a page's texts, the allowed ones with their reason. */
export function checkTexts(
  texts: readonly PageText[],
  pageName: string,
  language: Language,
  allowed: readonly AllowedText[],
): Finding[] {
  const findings: Finding[] = [];
  const seen = new Set<string>();
  for (const text of texts) {
    for (const { rule, match } of textProblems(text, language)) {
      const key = `${rule}|${match}`;
      if (seen.has(key)) continue;
      const reason = allowed.find(
        (one, index) =>
          one.rule === rule &&
          (one.language === undefined || one.language === language) &&
          (one.page === undefined || one.page.test(pageName)) &&
          (one.pattern === undefined ||
            one.pattern.test(rule === "language" ? text.text : match)) &&
          (one.selector === undefined || text.selectors.includes(index)),
      )?.reason;
      // An allowed place does not hide the same word somewhere else.
      if (reason === undefined) seen.add(key);
      findings.push({
        check: "text",
        severity: SEVERITY[rule],
        element: text.element,
        label: text.text.slice(0, 120),
        kind: `${KIND[rule]}: ${match}`,
        detail: `${rule}, ${language}, in ${text.source}: "${text.text.slice(0, 240)}"`,
        ref: text.ref,
        ...(reason === undefined ? {} : { allowed: reason }),
      });
    }
  }
  return findings;
}

/** Runs in the page: every text a person can read or hear there. */
function textsInPage(selectors: string[]): PageText[] {
  const store = window as unknown as { __kalzitSweep?: Element[] };
  store.__kalzitSweep ??= [];
  const refs = store.__kalzitSweep;
  const texts: PageText[] = [];
  const nameOf = (element: Element) => {
    const own = (one: Element) =>
      `${one.tagName.toLowerCase()}${[...one.classList]
        .filter((name) => !/^(is|has)-/.test(name))
        .slice(0, 2)
        .map((name) => `.${name}`)
        .join("")}`;
    const parent = element.parentElement;
    return parent === null ? own(element) : `${own(parent)} > ${own(element)}`;
  };
  const isCode = (element: Element) =>
    element.closest("code, pre, kbd, samp, .cm-editor") !== null ||
    /mono|consol|courier/i.test(getComputedStyle(element).fontFamily.split(",")[0] ?? "");
  const add = (element: Element, text: string, mono: boolean, source: string) => {
    const said = text.replace(/\s+/g, " ").trim();
    if (said === "") return;
    texts.push({
      text: said,
      mono,
      source,
      element: nameOf(element),
      ref: refs.push(element) - 1,
      selectors: selectors.flatMap((selector, index) =>
        selector !== "" && element.closest(selector) !== null ? [index] : [],
      ),
    });
  };
  const shown = (element: Element) => element.checkVisibility({ visibilityProperty: true });

  // Text by its block, so a sentence with a link or a bold word is one text.
  const blocks = new Map<Element, string>();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const parent = node.parentElement;
    const text = node.textContent ?? "";
    if (parent === null) continue;
    if (parent.closest("script, style, noscript, template") !== null || !shown(parent)) continue;
    if (isCode(parent) && text.trim() !== "") {
      add(parent, text, true, "code");
      continue;
    }
    let block = parent;
    while (getComputedStyle(block).display === "inline" && block.parentElement !== null) {
      block = block.parentElement;
    }
    blocks.set(block, `${blocks.get(block) ?? ""}${text}`);
  }
  for (const [block, text] of blocks) add(block, text, false, "text");
  for (const element of document.querySelectorAll("[aria-label], [title], [placeholder], [alt]")) {
    if (!shown(element)) continue;
    for (const name of ["aria-label", "title", "placeholder", "alt"]) {
      const value = element.getAttribute(name);
      if (value !== null) {
        // A title that repeats a value in code is that value.
        add(element, value, name === "title" && isCode(element), name);
      }
    }
  }
  add(document.documentElement, document.title, false, "the document's title");
  return texts;
}

/** The page's texts, checked against the rules. */
export async function auditTexts(
  page: Page,
  pageName: string,
  language: Language,
  allowed: readonly AllowedText[],
  names: readonly string[],
): Promise<Finding[]> {
  const texts = await page.evaluate(
    textsInPage,
    allowed.map((one) => one.selector ?? ""),
  );
  return checkTexts(
    texts.map((one) => ({ ...one, text: withoutNames(one.text, names) })),
    pageName,
    language,
    allowed,
  );
}
