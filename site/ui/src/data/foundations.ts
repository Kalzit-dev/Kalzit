import { t } from "../i18n";
import type { FoundationId, Locale } from "../i18n/routes";
import { TOKEN_GROUPS } from "./tokens";

/** A section of a foundations page: its anchor and heading, for "On this page" and the search. */
export interface FoundationSection {
  id: string;
  label: string;
}

/** The sections of a foundations page in their order (board UiSite, frame 7). */
export function sectionsOf(page: FoundationId, locale: Locale): FoundationSection[] {
  const text = t(locale).foundations;
  switch (page) {
    case "tokens":
      return TOKEN_GROUPS.map((group) => ({ id: group, label: text.tokens.groups[group] }));
    case "colors":
      return [
        { id: "themes", label: text.colors.themes },
        { id: "status", label: text.colors.status },
        { id: "series", label: text.colors.series },
        { id: "selected", label: text.colors.selected },
      ];
    case "type":
      return [
        { id: "sizes", label: text.type.sizes },
        { id: "weights", label: text.type.weights },
        { id: "line-heights", label: text.type.lineHeights },
        { id: "faces", label: text.type.faces },
      ];
    case "spacing":
      return [
        { id: "grid", label: text.spacing.grid },
        { id: "radii", label: text.spacing.radii },
        { id: "heights", label: text.spacing.heights },
        { id: "layers", label: text.spacing.layers },
      ];
    case "motion":
      return [
        { id: "durations", label: text.motion.durations },
        { id: "curve", label: text.motion.curve },
        { id: "icon-motion", label: text.motion.icons },
        { id: "less-motion", label: text.motion.reduced },
      ];
    case "icons":
      return [];
  }
}
