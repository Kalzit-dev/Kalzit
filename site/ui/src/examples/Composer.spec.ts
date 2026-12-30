import { attrs, oneOf } from "./options";
import type { ExampleSpec } from "./types";

export const COMPOSER_TEXT = {
  en: {
    label: "Ask your data",
    placeholder: "Which orders are still open today?",
    send: "Send",
    stop: "Stop",
    source: "Orders",
    note: "12 requests left today",
    limit: "You have no requests left today.",
    footer: "Runs with your rights, read-only.",
  },
  de: {
    label: "Frage deine Daten",
    placeholder: "Welche Bestellungen sind heute noch offen?",
    send: "Senden",
    stop: "Stopp",
    source: "Bestellungen",
    note: "Heute noch 12 Anfragen",
    limit: "Du hast heute keine Anfragen mehr.",
    footer: "Läuft mit deinen Rechten, nur lesend.",
  },
};

export const spec: ExampleSpec = {
  height: 200,
  align: "stretch",
  options: [
    oneOf(
      "state",
      { en: "State", de: "Zustand" },
      ["ready", "Ready", "Bereit"],
      ["busy", "An answer is running", "Eine Antwort läuft"],
      ["blocked", "Limit reached", "Grenze erreicht"],
    ),
  ],
  imports: { Composer: ["Composer"] },
  code: (values, locale) => {
    const text = COMPOSER_TEXT[locale];
    return `<Composer${attrs({
      label: text.label,
      placeholder: text.placeholder,
      submitLabel: text.send,
      stopLabel: text.stop,
      note: text.note,
      busy: values.state === "busy",
      disabledReason: values.state === "blocked" ? text.limit : null,
    })} value={question} onChange={setQuestion} onSubmit={ask} onStop={stop} controls={<Sources />} />`;
  },
};
