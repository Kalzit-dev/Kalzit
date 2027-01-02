import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Marked } from "marked";
import type { Locale } from "../i18n/routes";
import { guideSources } from "./guide";
import { COMPONENTS_DIR, UI_SRC } from "./kit";

/**
 * The page Accessibility (board UiSite, frame 10). Its parts come from the kit's files, never
 * typed twice: the keyboard rows from the guide's section "Keyboard and screen readers" (and its
 * German translation), the sheets with a forced-colors block from ui/src, and the known gaps from
 * docs/quality/ui/kit-gaps.md.
 */
export const GAPS_FILE = resolve(UI_SRC, "../../docs/quality/ui/kit-gaps.md");

const KEYBOARD_HEADING = "Keyboard and screen readers";

/**
 * The live example for each keyboard row, by the row's English name. A row without one fails the
 * build: every row can be tried out (frame 10).
 */
export const KEYBOARD_EXAMPLES: Readonly<Record<string, string>> = {
  Composer: "composer",
  "IconButton with `disabledReason`": "icon-button",
  'Disclosure, `variant="line"`': "disclosure",
  StepList: "step-list",
  "Dialogs, drawers": "dialog",
  Popover: "popover",
  "Drawer with `docked`": "drawer",
  FloatingAction: "floating-action",
  Menus: "toolbar-menu",
  MenuTrigger: "menu-anchor",
  NavToggle: "nav-toggle",
  Toolbar: "toolbar",
  SplitButton: "split-button",
  Tabs: "tabs",
  Row: "list",
  SegmentedControl: "segmented-control",
  MultiSelect: "multi-select",
  PagedSelect: "paged-select",
  RadioGroup: "radio",
  Combobox: "combobox",
  ListSearch: "list-toolbar",
  InputWithButton: "input-with-button",
  SkipLink: "skip-link",
  Slider: "slider",
  PictureCrop: "picture-crop",
  AvatarRow: "avatar-row",
  FocusPointField: "focus-point-field",
  RangeSlider: "range-slider",
  "NumberStepper, **NumberInput**": "number-stepper",
  useNumberText: "text-field",
  "Input of type number": "text-field",
  "ValueButton, **LegendKey**": "value-button",
  "ChoiceCard, **PictureTile**": "choice-card",
  "RowButton, **BadgeButton**, **AddPlace**, **NextStepButton**": "row-button",
  TreeToggle: "tree-toggle",
  DisclosureButton: "disclosure",
  Form: "form",
  Calendar: "calendar",
  SwatchGroup: "swatch-group",
  FileDrop: "file-drop",
  'Prose with `announce="sentences"`': "prose",
  Prose: "prose",
  CodeBlock: "code-block",
  Tag: "tag",
  TagInput: "tag-input",
  FilterChips: "filter-chip",
  Toggletip: "toggletip",
};

export interface KeyboardRow {
  /** The row's name in the page's language, as HTML. */
  name: string;
  /** Its text, as HTML. */
  html: string;
  /** The live example to try it in. */
  example: string;
}

const marked = new Marked({ gfm: true });

/** The bullet items of a Markdown section: `- **Name** (more): text`, continuation lines joined. */
export function boldItems(markdown: string): { name: string; text: string }[] {
  const items: string[] = [];
  for (const line of markdown.replace(/\r\n/g, "\n").split("\n")) {
    if (line.startsWith("- ")) items.push(line.slice(2).trim());
    else if (line.trim() !== "" && items.length > 0 && /^\s/.test(line)) {
      items[items.length - 1] = `${items[items.length - 1]} ${line.trim()}`;
    }
  }
  return items.map((item) => {
    const match = /^\*\*(.+?)\*\*(.*?):\s*(.*)$/.exec(item);
    if (match === null) throw new Error(`Guide: a keyboard row without a bold name: ${item}`);
    return { name: `${match[1]}${match[2] ?? ""}`.trim(), text: match[3] ?? "" };
  });
}

/** The text with its first letter capitalized. */
export function capitalized(text: string): string {
  return text.charAt(0).toLocaleUpperCase() + text.slice(1);
}

/** The section of a guide text at a position, as Markdown without its heading. */
function sectionAt(markdown: string, index: number): string {
  const part = markdown.split(/^## /m).slice(1)[index];
  if (part === undefined) throw new Error("The kit's guide has fewer sections than expected");
  return part.slice(part.indexOf("\n") + 1).split(/^### /m)[0] ?? "";
}

/**
 * The keyboard rows in a language. The English section is found by its heading; the German
 * translation has the same sections in the same order (tests/guide.test.ts holds them together).
 */
export function keyboardRows(locale: Locale): KeyboardRow[] {
  const sources = guideSources();
  const titles = sources.en
    .split(/^## /m)
    .slice(1)
    .map((part) => part.slice(0, part.indexOf("\n")).trim());
  const index = titles.indexOf(KEYBOARD_HEADING);
  if (index === -1) throw new Error(`The kit's guide has no section "${KEYBOARD_HEADING}"`);
  const english = boldItems(sectionAt(sources.en, index));
  const own = locale === "en" ? english : boldItems(sectionAt(sources.de, index));
  if (own.length !== english.length) {
    throw new Error("The German guide's keyboard rows do not match the English ones");
  }
  return english.map((row, at) => {
    const name = row.name.replace(/\s*\(.*\)$/, "");
    const example = KEYBOARD_EXAMPLES[name];
    if (example === undefined) throw new Error(`No live example for the keyboard row "${name}"`);
    const mine = own[at] ?? row;
    return {
      name: marked.parseInline(mine.name, { async: false }),
      // The guide's rows go on after their name ("**Tabs**: one tab stop"); here the text
      // stands as a sentence of its own.
      html: marked.parseInline(capitalized(mine.text), { async: false }),
      example,
    };
  });
}

/** The kit's sheets with a `forced-colors` block, as paths below ui/src. */
export function forcedColorSheets(): string[] {
  const sheets: string[] = [];
  for (const folder of ["components", "styles"]) {
    const dir = folder === "components" ? COMPONENTS_DIR : resolve(UI_SRC, folder);
    for (const name of readdirSync(dir).sort()) {
      if (!name.endsWith(".css")) continue;
      if (/forced-colors\s*:\s*active/.test(readFileSync(resolve(dir, name), "utf8"))) {
        sheets.push(`ui/src/${folder}/${name}`);
      }
    }
  }
  return sheets;
}

export interface Gap {
  id: string;
  where: string;
  severity: string;
  gap: string;
  fix: string;
  status: string;
}

/** The rows of the findings table that are not fixed. */
export function knownGaps(markdown: string = readFileSync(GAPS_FILE, "utf8")): Gap[] {
  const rows = markdown
    .replace(/\r\n/g, "\n")
    .split("\n")
    .filter((line) => line.startsWith("|"))
    .map((line) =>
      line
        .slice(1, line.endsWith("|") ? -1 : undefined)
        .split("|")
        .map((cell) => cell.trim()),
    );
  // The head and its rule.
  return rows
    .slice(2)
    .filter((cells) => cells.length >= 6)
    .map(([id = "", where = "", severity = "", gap = "", fix = "", status = ""]) => ({
      id,
      where,
      severity,
      gap,
      fix,
      status,
    }))
    .filter((row) => !/^fixed\b/i.test(row.status));
}
