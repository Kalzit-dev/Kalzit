import { ICON_NAMES, iconMotion } from "../../../../ui/src/components/Icon";
import { t } from "../i18n";
import { FOUNDATION_IDS, type Locale, PATTERN_IDS, pathFor } from "../i18n/routes";
import type { Entry } from "../islands/searchMatch";
import { wordsOf } from "../islands/searchMatch";
import { pageText } from "./components";
import { sectionsOf } from "./foundations";
import { GROUPS, slugOf } from "./groups";
import { guideSections } from "./guide";
import { internalComponents } from "./internal";
import { componentPages } from "./pages";
import { patternText } from "./patterns";
import { propsOf } from "./props";
import { tokenAnchor, tokens } from "./tokens";

/**
 * The search index of a language (board UiSite, frame 9), written by the build as
 * /search.<locale>.json: the components with their further parts, their props, the tokens, the
 * icons, and the pages with their headings. Each entry carries the words of its page and the
 * guide as well, so "Laden" finds Skeleton. Nothing is typed twice: everything comes from the
 * same sources as the pages.
 */
export function searchIndex(locale: Locale): Entry[] {
  const text = t(locale);
  const internal = internalComponents();
  const entries: Entry[] = [];

  for (const file of componentPages()) {
    const content = pageText(file, locale);
    if (content === null) continue;
    const href = pathFor(`component:${slugOf(file)}`, locale);
    const group = GROUPS.find((entry) => entry.files.includes(file));
    const pageWords = [
      content.lead,
      group?.title[locale] ?? "",
      ...(content.accessibility ?? []).flatMap((row) => [row.term, row.text]),
      ...(content.rules ?? []).flatMap((rule) => [rule.do.text, rule.dont.text]),
    ].join(" ");
    entries.push({ k: "component", t: file, d: content.lead, h: href, w: words(pageWords, file) });

    const docs = propsOf(file).filter((doc) => !internal.has(doc.name));
    for (const doc of docs) {
      if (doc.name !== file) {
        const part = content.parts[doc.name] ?? "";
        entries.push({
          k: "component",
          t: doc.name,
          d: plain(part) || file,
          h: `${href}#${slugOf(doc.name)}`,
          w: words(`${file} ${part}`, doc.name),
        });
      }
      const anchor = docs.length > 1 ? slugOf(doc.name) : "props";
      for (const prop of doc.props) {
        entries.push({
          k: "prop",
          t: `${prop.name} · ${doc.name}`,
          d: prop.description || prop.type,
          h: `${href}#${anchor}`,
          w: words(prop.description, `${prop.name} ${doc.name}`),
        });
      }
    }
  }

  const tokensPage = pathFor("foundation:tokens", locale);
  for (const entry of tokens()) {
    entries.push({
      k: "token",
      t: entry.name,
      d: entry.comment === "" ? entry.value : shorten(entry.comment),
      h: `${tokensPage}#${tokenAnchor(entry.name)}`,
      w: words(`${text.foundations.tokens.groups[entry.group]} ${entry.comment}`, entry.name),
    });
  }

  const iconsPage = pathFor("foundation:icons", locale);
  for (const name of ICON_NAMES) {
    const motion = iconMotion(name)?.motion;
    entries.push({
      k: "icon",
      t: name,
      d: `<Icon name="${name}" />`,
      h: `${iconsPage}?icon=${encodeURIComponent(name)}`,
      w: motion === undefined ? "" : motion,
    });
  }

  const pages: Entry[] = [
    page(
      text.gettingStarted.title,
      text.gettingStarted.description,
      pathFor("getting-started", locale),
    ),
    ...guideSections(locale).map((section) =>
      page(
        section.title,
        text.gettingStarted.title,
        `${pathFor("getting-started", locale)}#${section.id}`,
      ),
    ),
    page(text.foundations.title, text.foundations.description, pathFor("foundations", locale)),
    ...FOUNDATION_IDS.flatMap((id) => {
      const href = pathFor(`foundation:${id}`, locale);
      const title = text.foundations.pages[id].title;
      return [
        page(title, text.foundations.pages[id].text, href),
        ...sectionsOf(id, locale)
          // The tokens page's sections are the groups, which the tokens find themselves.
          .filter(() => id !== "tokens")
          .map((section) => page(section.label, title, `${href}#${section.id}`)),
      ];
    }),
    page(text.components.title, text.components.description, pathFor("components", locale)),
    ...GROUPS.map((group) =>
      page(
        group.title[locale],
        text.components.title,
        `${pathFor("components", locale)}#${group.id}`,
      ),
    ),
    page(text.patterns.title, text.patterns.description, pathFor("patterns", locale)),
    ...PATTERN_IDS.flatMap((id) => {
      const href = pathFor(`pattern:${id}`, locale);
      const title = text.patterns.pages[id].title;
      const content = patternText(id, locale);
      return [
        page(title, `${content.lead} ${content.rule}`, href),
        ...content.sections.map((section) =>
          page(section.title, `${title} ${section.text}`, `${href}#${section.id}`),
        ),
        ...(content.table === undefined
          ? []
          : [page(content.table.title, title, `${href}#${content.table.id}`)]),
      ];
    }),
    page(
      text.accessibility.title,
      text.accessibility.description,
      pathFor("accessibility", locale),
    ),
    ...(
      [
        ["checks", "checksTitle", "checks"],
        ["keyboard", "keyboardTitle", "keyboardSource"],
        ["focus", "focusTitle", "focus"],
        ["color", "colorTitle", "color"],
        ["forced-colors", "forcedTitle", "forced"],
        ["motion", "motionTitle", "motion"],
        ["gaps", "gapsTitle", "noGaps"],
      ] as const
    ).map(([anchor, title, detail]) =>
      page(
        text.accessibility[title],
        `${text.accessibility.title} ${text.accessibility[detail]}`,
        `${pathFor("accessibility", locale)}#${anchor}`,
      ),
    ),
    page(text.changes.title, text.changes.description, pathFor("changes", locale)),
  ];
  entries.push(...pages);
  return entries;
}

function page(title: string, detail: string, href: string): Entry {
  return { k: "page", t: title, d: detail, h: href, w: words(detail, title) };
}

/** The distinct words of a text that are not already in the title, for the index's `w`. */
function words(textOf: string, title: string): string {
  const seen = new Set(wordsOf(title).map((word) => word.toLowerCase()));
  const out: string[] = [];
  for (const word of wordsOf(plain(textOf))) {
    const key = word.toLowerCase();
    // Short words find too much; numbers are not what anyone searches for here.
    if (key.length < 3 || /^\d+$/.test(key) || seen.has(key)) continue;
    seen.add(key);
    out.push(word);
  }
  return out.join(" ");
}

/** Markdown in a line as plain text. */
function plain(markdown: string): string {
  return markdown
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[`*_]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** A long comment cut after its first sentence, so a result stays one line. */
function shorten(comment: string): string {
  const first = /^(.+?[.:])(\s|$)/.exec(comment)?.[1] ?? comment;
  return first.length > 140 ? `${first.slice(0, 139)}…` : first;
}
