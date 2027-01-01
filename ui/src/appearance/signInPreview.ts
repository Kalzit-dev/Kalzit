import { createContext } from "react";
import type { Language } from "../i18n/i18n";

/**
 * The preview of the sign-in page in the settings (docs/api/sign-in-page.md): the same components
 * as `/anmelden`, drawn without what they do to the page around them. Inside this context they
 * leave the window's title, theme and brand alone and start no passkey; the frame is `inert` and
 * its data is given to it, so nothing in it asks the server either.
 */
export const PREVIEW_STATES = [
  "normal",
  "banner",
  "wrong",
  "secondFactor",
  "unavailable",
  "signedOut",
] as const;
export type PreviewState = (typeof PREVIEW_STATES)[number];

export interface SignInPreviewState {
  state: PreviewState;
  language: Language;
  /** Which side of the design it shows; the control in its corner names it. */
  scheme: "light" | "dark";
  /** A phone's width: language, theme and help are icons, as a narrow window makes them. */
  narrow: boolean;
}

export const SignInPreviewContext = createContext<SignInPreviewState | null>(null);
