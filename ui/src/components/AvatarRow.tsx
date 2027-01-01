import { type Ref, useEffect, useState } from "react";
import { Avatar } from "./Avatar";
import { WithTooltip } from "./IconButton";
import { type Placed, placed } from "./rowOfPeople";
import "./avatarRow.css";

export interface RowPerson {
  /** The person's id: it stays with them while they are in the row, and gives the tint. */
  key: string;
  name: string;
  /** What they do, in words: on hover and on focus, and part of the button's name. */
  detail: string;
  /** The address of their picture, on Kalzit's own server. */
  src?: string | null | undefined;
  editing?: boolean;
  idle?: boolean;
}

export interface AvatarRowProps {
  /** Names the group and the button that opens the list: how many people there are. */
  label: string;
  /** Everyone to show, the first ones first. */
  people: readonly RowPerson[];
  /** How many there are, where not all are in `people`. */
  total?: number | undefined;
  /** How many avatars stand in the row; the others are behind "+n". */
  shown: number;
  /** A press on an avatar or on "+n": opens the list of everyone. */
  onOpen: () => void;
  /** Whether that list is open. */
  open: boolean;
  /** The id of that list while it is open. */
  controls?: string | undefined;
  /** The element the list belongs to. */
  ref?: Ref<HTMLFieldSetElement>;
  /** Further classes for the place it sits in (layout only). */
  className?: string | undefined;
}

/** A little longer than the fading (avatarRow.css), which a hidden tab may never run. */
const GONE_MS = 250;

/**
 * People side by side, overlapping, for who is here now (board Together092, frames 5 and 7). Each
 * is a button with its tooltip; what does not fit is "+n". A new one slides in from the end side
 * and the others make room; who leaves fades. Nothing moves for who asked for less motion.
 */
export function AvatarRow({
  label,
  people,
  total = people.length,
  shown,
  onOpen,
  open,
  controls,
  ref,
  className,
}: AvatarRowProps) {
  const visible = people.slice(0, shown);
  const [row, setRow] = useState<{ of: readonly RowPerson[]; placed: Placed<RowPerson>[] }>(() => ({
    of: visible,
    placed: visible.map((item) => ({ item, phase: "here" })),
  }));
  let current = row.placed;
  if (!same(row.of, visible)) {
    current = placed(row.placed, visible);
    setRow({ of: visible, placed: current });
  }
  const leaving = current.some((one) => one.phase === "gone");
  useEffect(() => {
    if (!leaving) {
      return;
    }
    const timer = setTimeout(() => {
      setRow((now) => ({ ...now, placed: now.placed.filter((one) => one.phase !== "gone") }));
    }, GONE_MS);
    return () => clearTimeout(timer);
  }, [leaving]);
  const more = total - visible.length;
  const opens = {
    "aria-haspopup": "dialog",
    "aria-expanded": open,
    "aria-controls": controls,
  } as const;
  return (
    <fieldset
      ref={ref}
      className={className === undefined ? "avatar-row" : `avatar-row ${className}`}
      aria-label={label}
    >
      {current.map(({ item, phase }) =>
        phase === "gone" ? (
          <span
            key={item.key}
            className="avatar-row__item avatar-row__item--gone"
            aria-hidden="true"
          >
            <Face person={item} />
          </span>
        ) : (
          <span
            key={item.key}
            className={
              phase === "new" ? "avatar-row__item avatar-row__item--new" : "avatar-row__item"
            }
          >
            <WithTooltip label={item.name} detail={item.detail}>
              <button
                type="button"
                className="avatar-row__button"
                aria-label={`${item.name}, ${item.detail}`}
                {...opens}
                onClick={onOpen}
              >
                <Face person={item} />
              </button>
            </WithTooltip>
          </span>
        ),
      )}
      {more > 0 ? (
        <button
          type="button"
          className="avatar-row__more"
          aria-label={label}
          {...opens}
          onClick={onOpen}
        >
          {`+${more}`}
        </button>
      ) : null}
    </fieldset>
  );
}

function Face({ person }: { person: RowPerson }) {
  return (
    <Avatar
      name={person.name}
      person={person.key}
      src={person.src}
      size="large"
      editing={person.editing ?? false}
      idle={person.idle ?? false}
    />
  );
}

function same(a: readonly RowPerson[], b: readonly RowPerson[]): boolean {
  return (
    a.length === b.length &&
    a.every((one, index) => {
      const other = b[index];
      return (
        other !== undefined &&
        one.key === other.key &&
        one.name === other.name &&
        one.detail === other.detail &&
        one.src === other.src &&
        one.editing === other.editing &&
        one.idle === other.idle
      );
    })
  );
}
