import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import type { Locale } from "../i18n/routes";
import { UI_SRC } from "./kit";

/**
 * “Used in Kalzit” (board UiSite, frame 4): the files of the app that use a component, counted at
 * build time from the same commit, without tests, the kit gallery and the component's own file.
 * They are grouped by area: a folder of ui/src/features or ui/src/panels, else the top folder of
 * ui/src.
 */
export interface UsageArea {
  /** The folder in the repository, such as `ui/src/features/admin`. */
  folder: string;
  /** The area's name in Kalzit where there is one (glossary), else null. */
  label: string | null;
  files: number;
}

export interface Usage {
  total: number;
  areas: UsageArea[];
}

/** The names of the areas as Kalzit's UI calls them (docs/glossary.md). */
const LABELS: Record<string, { en: string; de: string }> = {
  "features/admin": { en: "Administration", de: "Verwaltung" },
  "features/ai": { en: "AI", de: "KI" },
  "features/alerting": { en: "Alerting", de: "Alerting" },
  "features/dashboards": { en: "Dashboards", de: "Dashboards" },
  "features/datasources": { en: "Data sources", de: "Datenquellen" },
  "features/explore": { en: "Explore", de: "Explore" },
  "features/reports": { en: "Reports", de: "Berichte" },
  "features/settings": { en: "Settings", de: "Einstellungen" },
  "features/usage": { en: "Usage", de: "Nutzung" },
  "panels/graph": { en: "Graph panel", de: "Graph-Panel" },
  components: { en: "The kit itself", de: "Das Kit selbst" },
};

let files: { path: string; text: string }[] | null = null;

function appFiles(): { path: string; text: string }[] {
  if (files !== null) return files;
  const found: { path: string; text: string }[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) {
        if (name === "kitGallery" || name === "test" || name === "node_modules") continue;
        walk(path);
      } else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) && !name.endsWith(".d.ts")) {
        found.push({
          path: relative(UI_SRC, path).replace(/\\/g, "/"),
          text: readFileSync(path, "utf8"),
        });
      }
    }
  };
  walk(UI_SRC);
  files = found;
  return found;
}

/** The area of a file below ui/src: `features/admin/Users.tsx` → `features/admin`. */
export function areaOf(path: string): string {
  const parts = path.split("/");
  if ((parts[0] === "features" || parts[0] === "panels") && parts.length > 2) {
    return `${parts[0]}/${parts[1]}`;
  }
  return parts.length > 1 ? (parts[0] ?? path) : ".";
}

/** Where `<Name …>` is used, from the component file `file` (`Button`). */
export function usageOf(file: string, name: string, locale: Locale): Usage {
  const own = `components/${file}.tsx`;
  const tag = new RegExp(`<${name}[\\s/>]`);
  const counts = new Map<string, number>();
  let total = 0;
  for (const { path, text } of appFiles()) {
    if (path === own || !tag.test(text)) continue;
    total += 1;
    const area = areaOf(path);
    counts.set(area, (counts.get(area) ?? 0) + 1);
  }
  const areas = [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([area, count]) => ({
      folder: area === "." ? "ui/src" : `ui/src/${area}`,
      label: LABELS[area]?.[locale] ?? null,
      files: count,
    }));
  return { total, areas };
}
