import { type ReactNode, useEffect, useState } from "react";
import { getLanguage, loadLanguage } from "../../../../ui/src/i18n/i18n";

/**
 * The kit's components read their own few words ("Close", "Cancel") from Kalzit's catalogs. The
 * catalog of the page's language loads once per page (public/boot.js put the language where the
 * catalogs look for it), and a kit component renders only after it is there, so no raw key shows.
 */
const ready: Promise<unknown> = loadLanguage(getLanguage()).catch(() => undefined);

/** Renders its children once the kit's catalog is loaded. */
export function KitReady({ children }: { children: ReactNode }) {
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let alive = true;
    ready.then(() => {
      if (alive) setLoaded(true);
    });
    return () => {
      alive = false;
    };
  }, []);
  return loaded ? children : null;
}
