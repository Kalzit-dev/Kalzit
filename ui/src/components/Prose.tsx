import { type ReactNode, useEffect, useRef, useState } from "react";
import { useI18n } from "../i18n/i18n";
import { nextAnnouncement, spoken, withoutCode } from "../lib/readAloud";
import { markdown, type PeopleText } from "./markdown";
import { Skeleton } from "./Skeleton";
import "./prose.css";

interface ProseLook {
  /** More is on its way: a mark at the end of the text, bars while there is none yet. */
  streaming?: boolean;
  /** Quieter: text beside the matter (what a step read). */
  muted?: boolean;
}

export type ProseProps = ProseLook &
  (
    | {
        /** Our own text, as elements. */
        children: ReactNode;
        text?: undefined;
        announce?: undefined;
        mention?: undefined;
      }
    | {
        /** Text nobody here wrote (a model's answer), as Markdown. See the rules below. */
        text: string;
        children?: undefined;
        /**
         * `sentences` reads the text out politely as it arrives, sentence by sentence and never
         * by token, without code; `off` (default) where the page announces it itself.
         */
        announce?: "sentences" | "off";
        /**
         * For what people write to each other (a comment): names who `@[user:<id>]` and
         * `@[team:<id>]` mention. Line breaks stay then, and links open in a new tab.
         */
        mention?: PeopleText["mention"] | undefined;
      }
  );

/**
 * Running text to read (board Ask091, K2): one measure, one size, quiet lists and code.
 *
 * `text` is shown as elements and never as HTML: markup in it stands there as the characters it
 * is, no picture is loaded, and only a link that stays on this server can be followed. One that
 * leaves it is plain text with its host, so an answer cannot carry data away with a click. With
 * `mention` a person wrote it and another chooses to follow: links open in a new tab.
 */
export function Prose({
  children,
  text,
  streaming = false,
  muted = false,
  announce,
  mention,
}: ProseProps) {
  const { t } = useI18n();
  const classes = ["prose", streaming ? "prose--streaming" : null, muted ? "prose--muted" : null]
    .filter((part) => part !== null)
    .join(" ");
  const names = { code: t("common.prose.code"), table: t("common.prose.table") };
  const people =
    mention === undefined ? undefined : { mention, newTab: t("common.prose.newTab") };
  const links = people === undefined ? "external-as-text" : "new-tab";
  const empty = text !== undefined && text.trim() === "";
  return (
    <div className={classes}>
      {empty ? (
        streaming ? (
          <Skeleton lines={3} />
        ) : null
      ) : (
        <div className="prose__text">
          {text === undefined ? children : markdown(text, {}, 2, links, names, people)}
        </div>
      )}
      {/* In place of the blinking mark where the person asked for less motion (prose.css). */}
      {streaming && !empty ? (
        <p className="prose__writing" aria-hidden="true">
          {t("common.prose.writing")}
        </p>
      ) : null}
      {text !== undefined && announce === "sentences" ? (
        <Sentences text={text} streaming={streaming} />
      ) : null}
    </div>
  );
}

/** The live region of a text that arrives: each batch of finished sentences, the rest at the end. */
function Sentences({ text, streaming }: { text: string; streaming: boolean }) {
  const [said, setSaid] = useState("");
  // Text that stood there from the start (a chat that is opened again) is not read out.
  const announced = useRef(streaming ? 0 : text.length);
  useEffect(() => {
    if (text.length < announced.current) {
      // Another text in the same place.
      announced.current = 0;
    }
    const { say, upTo } = nextAnnouncement(withoutCode(text), announced.current, !streaming);
    announced.current = upTo;
    const words = spoken(say);
    if (words !== "") {
      setSaid(words);
    }
  }, [text, streaming]);
  return (
    <span className="visually-hidden" role="status">
      {said}
    </span>
  );
}
