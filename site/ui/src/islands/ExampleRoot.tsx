import "../../../../ui/src/styles/index.css";
import "../styles/example.css";

import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import {
  type ComponentType,
  createContext,
  type ReactNode,
  StrictMode,
  use,
  useEffect,
  useRef,
  useState,
} from "react";
import { Toaster } from "../../../../ui/src/components/Toaster";
import { DEFERRED_AREAS } from "../../../../ui/src/i18n/deferred";
import { getLanguage, loadAreas, loadLanguage } from "../../../../ui/src/i18n/i18n";
import { EXAMPLES, exampleName } from "../examples/registry";
import { casesOf } from "../examples/cases";
import { defaults, type ExampleProps, type ExampleSpec, HOLD } from "../examples/types";
import type { Locale } from "../i18n/routes";

const MODULES = import.meta.glob<{ default: ComponentType<ExampleProps> }>(
  "../examples/*.example.tsx",
);

type Align = "center" | "start" | "stretch";

/** public/boot.js: applies a theme, and holds one chosen at this example alone. */
interface Boot {
  apply: (choice: string) => void;
  hold: (choice: string) => void;
  release: () => void;
  isOwn: () => boolean;
}

/** What the page around the frame sends: a theme, or the values of the example's options. */
interface ParentMessage {
  kind?: string;
  choice?: string;
  /**
   * Set by the example's own theme control: true holds the choice for this example, false goes
   * back to the site's. Without it the message is the site's choice, which an own theme ignores.
   */
  own?: boolean;
  values?: Record<string, string>;
}

/** Tells the page around the frame how the example is doing. */
function tellParent(message: Record<string, unknown>) {
  if (window.parent !== window) {
    window.parent.postMessage({ source: "kalzit-ui-example", ...message }, window.location.origin);
  }
}

/** The selectors of a list, split at its top-level commas (not those inside `:not(a, b)`). */
function splitSelectors(list: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let at = 0; at < list.length; at += 1) {
    const char = list[at];
    if (char === "(") depth += 1;
    else if (char === ")") depth -= 1;
    else if (char === "," && depth === 0) {
      out.push(list.slice(start, at).trim());
      start = at + 1;
    }
  }
  out.push(list.slice(start).trim());
  return out.filter((selector) => selector !== "");
}

/**
 * Copies the kit's :hover and :focus-visible rules onto the classes of HOLD, so the options
 * “Hover” and “Focus” can hold that state without a mouse (board UiSite, frame 4). Each copy goes
 * next to its rule, in the same layer and media query, so it wins and loses like the original.
 */
function installHolds() {
  type Parent = CSSStyleSheet | CSSGroupingRule;
  const copies: { parent: Parent; index: number; text: string }[] = [];
  const visit = (parent: Parent) => {
    const rules = parent.cssRules;
    for (let index = 0; index < rules.length; index += 1) {
      const rule = rules[index];
      if (rule instanceof CSSStyleRule) {
        const selectors = splitSelectors(rule.selectorText)
          .filter((selector) => /:hover|:focus-visible/.test(selector))
          .map((selector) =>
            selector
              .replace(/:hover/g, `.${HOLD.hover}`)
              .replace(/:focus-visible/g, `.${HOLD.focus}`),
          );
        if (selectors.length > 0) {
          copies.push({ parent, index, text: `${selectors.join(",")}{${rule.style.cssText}}` });
        }
      } else if (rule instanceof CSSGroupingRule) {
        visit(rule);
      }
    }
  };
  for (const sheet of document.styleSheets) {
    try {
      visit(sheet);
    } catch {
      // A sheet the page may not read; the site serves none, so nothing is lost.
    }
  }
  // From the end, so the indexes of the rules still to copy stay right.
  for (const { parent, index, text } of copies.reverse()) {
    try {
      parent.insertRule(text, index + 1);
    } catch {
      // A selector this browser does not take; that state then shows only with the mouse.
    }
  }
}

const Values = createContext<Readonly<Record<string, string>>>({});

/**
 * The root of a live example page (/example/<name>/; board UiSite, frames 4 and 12). It loads the
 * kit's catalog for the language in the address, gives the example the small frame the kit needs
 * (an in-memory router for components that link, the toaster), and listens to the page around it:
 * a theme chosen there applies here unless this example has its own (?theme=), and the options
 * set the example's values. With ?cases=1 it shows every value of every option instead, each named
 * under it ("Variants and states").
 */
export function ExampleRoot({ file, align }: { file: string; align: Align }) {
  const [Example, setExample] = useState<ComponentType<ExampleProps> | null>(null);
  const [failed, setFailed] = useState(false);
  const spec = EXAMPLES.get(exampleName(file))?.spec;
  const [values, setValues] = useState<Record<string, string>>(() =>
    spec === undefined ? {} : defaults(spec),
  );
  const locale: Locale = getLanguage() === "de" ? "de" : "en";
  const cases = spec !== undefined && new URLSearchParams(window.location.search).has("cases");

  useEffect(() => {
    const load = MODULES[`../examples/${file}.example.tsx`];
    if (load === undefined) {
      setFailed(true);
      return;
    }
    Promise.all([load(), loadLanguage(locale).then(() => loadAreas(...DEFERRED_AREAS))])
      .then(([module]) => {
        installHolds();
        setExample(() => module.default);
      })
      .catch(() => setFailed(true));
  }, [file, locale]);

  useEffect(() => {
    const boot = (window as unknown as { kalzitUiTheme?: Boot }).kalzitUiTheme;
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const data = event.data as ParentMessage | null;
      if (data?.kind === "theme" && typeof data.choice === "string") {
        if (data.own === true) boot?.hold(data.choice);
        else if (data.own === false) boot?.release();
        else if (!boot?.isOwn()) boot?.apply(data.choice);
      } else if (data?.kind === "options" && data.values !== undefined) {
        setValues({ ...data.values });
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  useEffect(() => {
    if (failed) tellParent({ kind: "failed" });
    else if (Example !== null) tellParent({ kind: "ready" });
  }, [Example, failed]);

  if (failed || Example === null) {
    return null;
  }
  return (
    <Values value={values}>
      <Stage align={cases ? "stretch" : align}>
        {cases ? (
          <CasesOfExample Example={Example} locale={locale} spec={spec} align={align} />
        ) : (
          <WithValues Example={Example} locale={locale} />
        )}
      </Stage>
    </Values>
  );
}

/** The height the frame needs: the stage, or an open dialog that sits above it. */
function neededHeight(stage: HTMLElement): number {
  let height = stage.getBoundingClientRect().height;
  for (const dialog of document.querySelectorAll<HTMLElement>(
    "dialog[open], [role='dialog'], [role='alertdialog']",
  )) {
    // The dialog's whole content, not its height clipped to the frame as it stands.
    let content = 0;
    for (const part of dialog.children) content += part.scrollHeight;
    height = Math.max(height, Math.max(dialog.getBoundingClientRect().height, content) + 64);
  }
  return height;
}

/** The stage: it tells the page around the frame its height whenever that changes. */
function Measured({ className, children }: { className: string; children: ReactNode }) {
  const stage = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = stage.current;
    if (element === null) return;
    const report = () => tellParent({ kind: "size", height: neededHeight(element) });
    const resize = new ResizeObserver(report);
    resize.observe(element);
    // A dialog that opens or closes changes what the frame must hold.
    const mutation = new MutationObserver(report);
    mutation.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["open"],
    });
    return () => {
      resize.disconnect();
      mutation.disconnect();
    };
  }, []);
  return (
    <div ref={stage} className={className}>
      {children}
    </div>
  );
}

/** The example with the kit's frame around it: the router (made once) and the toaster. */
function Stage({ align, children }: { align: Align; children: ReactNode }) {
  const [router] = useState(() =>
    createRouter({
      routeTree: createRootRoute({
        component: () => (
          <>
            <Measured className={`s-stage s-stage--${align}`}>{children}</Measured>
            <Toaster />
          </>
        ),
      }),
      history: createMemoryHistory({ initialEntries: ["/"] }),
    }),
  );
  return (
    <StrictMode>
      <RouterProvider router={router} />
    </StrictMode>
  );
}

function WithValues({ Example, locale }: { Example: ComponentType<ExampleProps>; locale: Locale }) {
  const values = use(Values);
  return <Example locale={locale} values={values} />;
}

/** Every value of every option side by side, each a real component with its name under it. */
function CasesOfExample({
  Example,
  locale,
  spec,
  align,
}: {
  Example: ComponentType<ExampleProps>;
  locale: Locale;
  spec: ExampleSpec;
  align: Align;
}) {
  return casesOf(spec, locale).map((group) => (
    <section key={group.id} className="s-cases-group">
      {group.title === null ? null : <p className="s-cases__title">{group.title}</p>}
      <ul className={`s-cases s-cases--${align}`}>
        {group.cases.map((entry) => (
          <li key={entry.name} className="s-case">
            <div className="s-case__show">
              <Example locale={locale} values={entry.values} />
            </div>
            <span className="s-case__name">{entry.name}</span>
          </li>
        ))}
      </ul>
    </section>
  ));
}
