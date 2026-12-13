import { useI18n } from "../i18n/i18n";
import de from "./messages/de.json";
import en from "./messages/en.json";

/**
 * The gallery's own texts, in German and English. They are not part of the app's catalogs: the
 * gallery shows the kit's states by their names ("Disabled", "Tiles"), words the glossary keeps
 * out of the UI, and a release build must hold no text of it (scripts/kit-gallery.mjs). The two
 * files have the same keys (gallery.test.tsx); the English text is what the visual baselines show.
 */
const MESSAGES = { de, en };

export type GalleryKey = keyof typeof en;
export type GalleryText = (key: GalleryKey) => string;

/** The text of a key in the language the page shows. */
export function useGalleryText(): GalleryText {
  const { language } = useI18n();
  return (key) => MESSAGES[language][key];
}
