import type { ReactNode } from "react";
import type { Locale } from "../i18n/routes";

/**
 * A live example is two files in src/examples: `<Name>.spec.ts`, plain data the build and the
 * page read (its height, its options and the code they make), and `<Name>.example.tsx`, which
 * renders the real components from ui/src in the browser. The split keeps the kit out of the
 * build's own process: the kit's modules expect a browser when they load.
 */
export interface ExampleSpec {
  /** The height of the example's frame in pixels while it loads (it grows when it needs more). */
  height: number;
  /** Where the content sits: centered (default), from the top left, or as wide as the frame. */
  align?: "center" | "start" | "stretch";
  /** The options above the code line (board UiSite, frame 4); none for a plain example. */
  options?: readonly ExampleOption[];
  /** What to import, by kit file: `{ Button: ["Button"] }` → `import { Button } from "…/Button";`. */
  imports?: Readonly<Record<string, readonly string[]>>;
  /** The code line for the chosen values, in the page's language. */
  code?: (values: Readonly<Record<string, string>>, locale: Locale) => string;
}

/** One option of an example: a few values, one chosen. */
export interface ExampleOption {
  id: string;
  label: Text;
  values: readonly { value: string; label?: Text }[];
  default: string;
  /** `false`: left out of "Variants and states" (it opens something over the page). */
  cases?: false;
}

export interface Text {
  en: string;
  de: string;
}

export interface ExampleProps {
  locale: Locale;
  /** The chosen value of each option of the spec, by option id. */
  values: Readonly<Record<string, string>>;
}

export type ExampleComponent = (props: ExampleProps) => ReactNode;

/** The default value of every option. */
export function defaults(spec: ExampleSpec): Record<string, string> {
  return Object.fromEntries((spec.options ?? []).map((option) => [option.id, option.default]));
}

/**
 * The class that holds a state the options choose (“Hover”, “Focus”), so it shows without a
 * mouse; the example page copies the kit's :hover and :focus-visible rules onto these classes.
 */
export const HOLD = { hover: "s-hold-hover", focus: "s-hold-focus" } as const;

/** The code to show for a spec: the import lines, a blank line, then the code line. */
export function fullCode(
  spec: ExampleSpec,
  values: Readonly<Record<string, string>>,
  locale: Locale,
): string {
  const imports = Object.entries(spec.imports ?? {}).map(
    ([file, names]) => `import { ${names.join(", ")} } from "../components/${file}";`,
  );
  const line = spec.code?.(values, locale) ?? "";
  return imports.length > 0 ? `${imports.join("\n")}\n\n${line}` : line;
}
