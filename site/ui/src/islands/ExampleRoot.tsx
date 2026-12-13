import "../../../../ui/src/styles/index.css";
import "../styles/example.css";

import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { type ComponentType, type ReactNode, StrictMode, useEffect, useRef, useState } from "react";
import { Toaster } from "../../../../ui/src/components/Toaster";
import { DEFERRED_AREAS } from "../../../../ui/src/i18n/deferred";
import { getLanguage, loadAreas, loadLanguage } from "../../../../ui/src/i18n/i18n";
import type { ExampleProps } from "../examples/types";
import type { Locale } from "../i18n/routes";

const MODULES = import.meta.glob<{ default: ComponentType<ExampleProps> }>(
  "../examples/*.example.tsx",
);

interface Boot {
  apply: (choice: string) => void;
  CHOICES: readonly string[];
}

/** Tells the page around the frame how the example is doing. */
function tellParent(message: Record<string, unknown>) {
  if (window.parent !== window) {
    window.parent.postMessage({ source: "kalzit-ui-example", ...message }, window.location.origin);
  }
}

/**
 * The root of a live example page (/example/<name>/; board UiSite, frames 4 and 12). It loads the
 * kit's catalog for the language in the address, gives the example the small frame the kit needs
 * (an in-memory router for components that link, the toaster), and listens to the page around it:
 * a theme chosen there applies here unless this example has its own (?theme=).
 */
export function ExampleRoot({ file, align }: { file: string; align: "center" | "start" }) {
  const [Example, setExample] = useState<ComponentType<ExampleProps> | null>(null);
  const [failed, setFailed] = useState(false);
  const locale: Locale = getLanguage() === "de" ? "de" : "en";

  useEffect(() => {
    const load = MODULES[`../examples/${file}.example.tsx`];
    if (load === undefined) {
      setFailed(true);
      return;
    }
    Promise.all([load(), loadLanguage(locale).then(() => loadAreas(...DEFERRED_AREAS))])
      .then(([module]) => setExample(() => module.default))
      .catch(() => setFailed(true));
  }, [file, locale]);

  useEffect(() => {
    const own = new URLSearchParams(window.location.search).has("theme");
    const boot = (window as unknown as { kalzitUiTheme?: Boot }).kalzitUiTheme;
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const data = event.data as { kind?: string; choice?: string } | null;
      if (data?.kind === "theme" && !own && typeof data.choice === "string") {
        if (boot?.CHOICES.includes(data.choice)) boot.apply(data.choice);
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
  return <Stage Example={Example} locale={locale} align={align} />;
}

/** The stage: it tells the page around the frame its height whenever that changes. */
function Measured({ className, children }: { className: string; children: ReactNode }) {
  const stage = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = stage.current;
    if (element === null) return;
    const observer = new ResizeObserver(() => {
      tellParent({ kind: "size", height: element.getBoundingClientRect().height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={stage} className={className}>
      {children}
    </div>
  );
}

/** The example with the kit's frame around it: the router (made once) and the toaster. */
function Stage({
  Example,
  locale,
  align,
}: {
  Example: ComponentType<ExampleProps>;
  locale: Locale;
  align: "center" | "start";
}) {
  const [router] = useState(() =>
    createRouter({
      routeTree: createRootRoute({
        component: () => (
          <>
            <Measured className={`s-stage s-stage--${align}`}>
              <Example locale={locale} />
            </Measured>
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
