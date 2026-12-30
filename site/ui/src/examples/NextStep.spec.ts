import { attrs, onOff, WORDS } from "./options";
import type { ExampleSpec } from "./types";

export const NEXT_STEP_TEXT = {
  en: {
    explore: "Look at your data",
    exploreText: "Open the new source in Explore",
    invite: "Invite people",
    inviteText: "Send an invitation by mail",
  },
  de: {
    explore: "Sieh dir deine Daten an",
    exploreText: "Öffne die neue Quelle in Explore",
    invite: "Lade Leute ein",
    inviteText: "Schicke eine Einladung per Mail",
  },
};

export const spec: ExampleSpec = {
  height: 190,
  align: "stretch",
  options: [onOff("loading", WORDS.loading)],
  imports: { NextStep: ["NextStepButton", "NextStepContent", "nextStepClass"] },
  code: (values, locale) => {
    const text = NEXT_STEP_TEXT[locale];
    return [
      `<NextStepButton${attrs({
        icon: "explore",
        title: text.explore,
        text: text.exploreText,
        loading: values.loading === "on",
      })} onClick={openExplore} />`,
      `<Link to="/admin/members" className={nextStepClass}>`,
      `  <NextStepContent${attrs({ icon: "members", title: text.invite, text: text.inviteText })} />`,
      "</Link>",
    ].join("\n");
  },
};
