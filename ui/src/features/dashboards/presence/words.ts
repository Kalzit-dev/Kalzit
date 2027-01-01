import type { PresentPerson } from "../../../api/generated/shapes";
import type { Translate } from "../../../i18n/i18n";

/** What the words need beside the person: how to write a time of day, now, and a panel's title. */
export interface WordsContext {
  t: Translate;
  time: (ms: number) => string;
  now: number;
  /** Undefined for a panel the reader does not know: the words leave it out. */
  panelTitle: (id: string) => string | undefined;
}

/** What a person does, as their row in the list says it. */
export function doingWords(person: PresentPerson, context: WordsContext): string {
  const { t, time, now, panelTitle } = context;
  const parts: string[] = [];
  if (person.idleSince !== undefined) {
    const minutes = Math.max(1, Math.round((now - person.idleSince) / 60_000));
    parts.push(
      minutes < 60
        ? t("presence.idleMinutes", { count: minutes })
        : t("presence.idleSince", { time: time(person.idleSince) }),
    );
  } else if (person.state === "watching") {
    parts.push(t("presence.watchingSince", { time: time(person.since) }));
  }
  if (person.state === "editing") {
    parts.unshift(t("presence.editingSince", { time: time(person.since) }));
    const title = person.panelId === undefined ? undefined : panelTitle(person.panelId);
    if (title !== undefined) {
      parts.push(t("presence.panel", { title }));
    }
  }
  if (person.phone) {
    parts.push(t("presence.onPhone"));
  }
  return parts.join(" · ");
}
