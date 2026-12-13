import type { ReactNode } from "react";
import type { Locale } from "../i18n/routes";

/**
 * A live example is two files in src/examples: `<Name>.spec.ts`, plain data the build reads (its
 * height, its options and the code line), and `<Name>.example.tsx`, which renders the real
 * components from ui/src in the browser. The split keeps the kit out of the build's own process:
 * the kit's modules expect a browser when they load.
 */
export interface ExampleSpec {
  /** The fixed height of the example's frame in pixels, so nothing jumps while it loads. */
  height: number;
  /** Where the content sits: centered in the frame (default) or from the top left. */
  align?: "center" | "start";
}

export interface ExampleProps {
  locale: Locale;
}

export type ExampleComponent = (props: ExampleProps) => ReactNode;
