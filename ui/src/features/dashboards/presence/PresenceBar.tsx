import { useQueries } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { AvatarRow } from "../../../components/AvatarRow";
import { Hint } from "../../../components/Hint";
import { List, Row } from "../../../components/List";
import { Popover } from "../../../components/Popover";
import { useI18n } from "../../../i18n/i18n";
import { sizeObserver } from "../../../lib/quietResizeObserver";
import { formatDateTime } from "../../../lib/regionalFormat";
import { zoneOption } from "../../../lib/timeSettings";
import { showToast } from "../../../lib/toasts";
import { useTogether } from "../../../org/useTogether";
import { pictureUrl } from "../../../people/api";
import { PersonAvatar } from "../../../people/PersonAvatar";
import { personQuery } from "../../../people/people";
import { bubblesFor } from "./bubbles";
import { ShowMeRow } from "./ShowMe";
import type { PresenceSession, Present } from "./session";
import { doingWords } from "./words";
import "./presence.css";

export interface PresenceBarProps {
  session: PresenceSession;
  /** The person edits the dashboard themselves. */
  editing: boolean;
  /**
   * The titles of the panels the reader may know of: who edits knows the draft's, everyone else
   * the saved ones.
   */
  panels: readonly { id: string; title: string }[];
  /** In the top bar of a phone: two avatars and a number, and the list as a sheet. */
  phone: boolean;
}

/** Ticks while someone reads how long ago something was. */
function useMinute(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) {
      return;
    }
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}

/** How many avatars the dashboard's head has room for, by the width of the row they stand in. */
function useBubbles(element: HTMLElement | null, phone: boolean): number {
  const [count, setCount] = useState(3);
  useEffect(() => {
    const row = element?.closest(".dash-toolbar");
    if (phone || row === null || row === undefined || typeof ResizeObserver === "undefined") {
      return;
    }
    let frame = 0;
    const observer = sizeObserver(() => {
      cancelAnimationFrame(frame);
      // In the next frame: a count changed while the page lays out would change the row again.
      frame = requestAnimationFrame(() => setCount(bubblesFor(row.clientWidth)));
    });
    observer.observe(row);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [element, phone]);
  return phone ? 2 : count;
}

/**
 * Who has the dashboard open, in its head (board Together092, frames 5 to 7): their pictures, and
 * on a press the list with what each does. It follows the session itself, so nothing around it is
 * drawn again when someone comes or goes.
 */
export default function PresenceBar({ session, editing, panels, phone }: PresenceBarProps) {
  const { t } = useI18n();
  const present = useSyncExternalStore(session.watch, () => session.snapshot);
  useOthersEditing(present, editing);
  if (present.state === "tooMany" || present.state === "busy") {
    const text = t(present.state === "busy" ? "presence.busy" : "presence.tooMany");
    // A phone's title row has no room for a sentence; it is read out there.
    return (
      <span role="status" className={phone ? "visually-hidden" : "presence__note"}>
        {text}
      </span>
    );
  }
  if (present.others.length === 0) {
    return null;
  }
  return <People present={present} panels={panels} phone={phone} />;
}

function People({
  present,
  panels,
  phone,
}: {
  present: Present;
  panels: PresenceBarProps["panels"];
  phone: boolean;
}) {
  const { t, dateLocale, timeZone } = useI18n();
  const { pictures } = useTogether();
  const [element, setElement] = useState<HTMLFieldSetElement | null>(null);
  const anchorRef = useRef<HTMLFieldSetElement | null>(null);
  const [open, setOpen] = useState(false);
  const id = useId();
  const shown = useBubbles(element, phone);
  const now = useMinute(open || present.others.some((one) => one.idleSince !== undefined));
  const { others, total } = present;
  const details = useQueries({
    queries: pictures ? others.slice(0, shown).map((one) => personQuery(one.id)) : [],
  });
  const title = total === 1 ? t("presence.oneHere") : t("presence.here", { count: total });
  const words = (person: Present["others"][number]) =>
    doingWords(person, {
      t,
      now,
      time: (ms) =>
        formatDateTime(dateLocale, ms, {
          hour: "2-digit",
          minute: "2-digit",
          ...zoneOption(timeZone),
        }),
      panelTitle: (panelId) => {
        const panel = panels.find((one) => one.id === panelId);
        return panel === undefined || panel.title === "" ? undefined : panel.title;
      },
    });
  return (
    <>
      <AvatarRow
        ref={(node) => {
          anchorRef.current = node;
          setElement(node);
        }}
        className="presence"
        label={title}
        total={total}
        shown={shown}
        open={open}
        controls={open ? id : undefined}
        onOpen={() => setOpen((was) => !was)}
        people={others.slice(0, shown).map((one, index) => {
          const known = details[index]?.data;
          const job = known?.job ?? "";
          return {
            key: one.id,
            name: one.name,
            detail: job === "" ? words(one) : `${job} · ${words(one)}`,
            src:
              known === undefined || known.picture === null
                ? null
                : pictureUrl(one.id, known.picture, 64),
            editing: one.state === "editing",
            idle: one.idleSince !== undefined,
          };
        })}
      />
      <Popover
        open={open}
        onClose={() => setOpen(false)}
        anchorRef={anchorRef}
        title={title}
        headingLevel={2}
        id={id}
        sheet
        detached
        returnsToOpener
      >
        <List flush label={title} className="presence__list">
          {others.map((one) => (
            <Row
              key={one.id}
              leading={
                <PersonAvatar
                  id={one.id}
                  name={one.name}
                  size="large"
                  editing={one.state === "editing"}
                  idle={one.idleSince !== undefined}
                />
              }
              title={one.name}
              meta={words(one)}
            />
          ))}
        </List>
        {total > others.length ? (
          <Hint>{t("presence.more", { count: total - others.length })}</Hint>
        ) : null}
        <div className="presence__me">
          <ShowMeRow label={t("presence.showMe")} help={t("presence.showMeHint")} />
        </div>
      </Popover>
    </>
  );
}

/**
 * Says once per round of editing that others edit too, so nobody finds out on saving. It waits for
 * the first who does, and then stays quiet: the pens on the pictures say the rest.
 */
function useOthersEditing(present: Present, editing: boolean) {
  const { t } = useI18n();
  const told = useRef(false);
  const editors = present.others.filter((one) => one.state === "editing");
  const count = editors.length;
  const first = editors[0]?.name;
  useEffect(() => {
    if (!editing) {
      told.current = false;
    } else if (!told.current && first !== undefined) {
      told.current = true;
      showToast({
        message:
          count === 1
            ? t("presence.alsoEdits", { name: first })
            : t("presence.alsoEditMany", { name: first, count: count - 1 }),
      });
    }
  }, [editing, first, count, t]);
}
