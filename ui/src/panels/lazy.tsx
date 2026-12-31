import { type ComponentType, type ReactNode, Suspense, useLayoutEffect, useState } from "react";
import { useI18n } from "../i18n/i18n";
import "./panels.css";

function Loading() {
  const { t } = useI18n();
  return <p className="panel-empty">{t("common.loading")}</p>;
}

/** A panel component that loads with its first use, and `preload` to load it ahead of that. */
export type LazyPanel<P extends object> = ((props: P) => ReactNode) & {
  preload: () => Promise<unknown>;
};

/**
 * A panel component that loads with its first use. The registry lists every panel type, and is
 * part of every dashboard; panels with heavy code (the graph panels and their renderer) keep it
 * out of dashboards that do not show them. `preload` starts the same load ahead of time.
 */
export function lazyPanel<P extends object>(load: () => Promise<ComponentType<P>>): LazyPanel<P> {
  let loading: Promise<ComponentType<P>> | null = null;
  // The component once its code arrived (a preload or an earlier panel): drawn at once.
  let loaded: ComponentType<P> | null = null;
  const once = () => {
    loading ??= load().then((component) => {
      loaded = component;
      return component;
    });
    return loading;
  };
  // biome-ignore lint/correctness/noComponentHookFactories: the factory exists to create one lazy component per panel
  function LazyPanel(props: P) {
    // The panel is mounted when its code arrives; suspended through React's `lazy`, it would be
    // held back for up to 300 ms (`FALLBACK_THROTTLE_MS`) after that.
    const [arrived, setArrived] = useState<{ Panel: ComponentType<P> } | { failure: unknown } | null>(
      () => (loaded === null ? null : { Panel: loaded }),
    );
    const waiting = arrived === null;
    useLayoutEffect(() => {
      if (!waiting) return;
      let live = true;
      once().then(
        (Panel) => {
          if (live) setArrived({ Panel });
        },
        (failure: unknown) => {
          if (live) setArrived({ failure });
        },
      );
      return () => {
        live = false;
      };
    }, [waiting]);
    if (arrived === null) {
      return <Loading />;
    }
    if ("failure" in arrived) {
      // For the panel's own error boundary (PanelErrorBoundary.tsx).
      throw arrived.failure;
    }
    const { Panel } = arrived;
    return (
      <Suspense fallback={<Loading />}>
        <Panel {...props} />
      </Suspense>
    );
  }
  return Object.assign(LazyPanel, { preload: once });
}
