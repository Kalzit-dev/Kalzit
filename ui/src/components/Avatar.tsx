import { useState } from "react";
import { avatarTone } from "./avatarTone";
import { Icon } from "./Icon";
import { initialsOf } from "./initials";
import "./avatar.css";

/**
 * 1.25rem inside a line, 1.5rem by default (lists of people), 1.75rem on a card's head and in the
 * row of who is here, 2rem beside two lines of text, 3.5rem for a picture to choose, 6rem for the
 * person's own profile.
 */
export type AvatarSize = "small" | "medium" | "large" | "xlarge" | "choice" | "profile";

export interface AvatarProps {
  /** The person's or team's name; the avatar shows its initials where there is no picture. */
  name: string;
  /**
   * The person's id: it gives the initials one of eight quiet tints, always the same for the same
   * person. Without it (a team, a mail address) the badge is neutral.
   */
  person?: string | undefined;
  /**
   * The address of the picture, on Kalzit's own server. The initials stand behind it, so nothing
   * is missing while it loads or when it does not.
   */
  src?: string | null | undefined;
  size?: AvatarSize;
  /** A small pen at the corner: the person is editing. Say it in words beside or in the name too. */
  editing?: boolean;
  /** Half faded: nothing done for a while. Say it in words beside or in the name too. */
  idle?: boolean;
  /** A person whose account was deleted: a neutral "?" in place of initials. */
  gone?: boolean;
  /**
   * Whether the avatar stands alone: then it is an image named by `name`. Next to the written
   * name (the default) it is decoration and hidden from screen readers, which read the name.
   */
  alone?: boolean;
  /** A few more words on hover, such as what the person does. */
  title?: string | undefined;
  /** Further classes for the place it sits in (layout only). */
  className?: string | undefined;
}

/**
 * A person's picture, or their initials in a round badge (board Together092, frame 3). The tint
 * belongs to the person and never shows a state; a picture has no ring. What the person does is
 * the pen or the fading.
 */
export function Avatar({
  name,
  person,
  src,
  size = "medium",
  editing = false,
  idle = false,
  gone = false,
  alone = false,
  title,
  className,
}: AvatarProps) {
  // An address that did not load (removed a moment ago) leaves the initials; a new one is tried.
  const [failed, setFailed] = useState<string | null>(null);
  const picture = gone || src === undefined || src === null || src === failed ? null : src;
  const classes = ["avatar", size === "medium" ? null : `avatar--${size}`]
    .concat(gone || person === undefined ? null : `avatar--tone-${avatarTone(person)}`)
    .concat(idle ? "avatar--idle" : null, className ?? null)
    .filter((part) => part !== null)
    .join(" ");
  const content = (
    <>
      {gone ? "?" : initialsOf(name)}
      {picture === null ? null : (
        <img
          key={picture}
          className="avatar__picture"
          src={picture}
          alt=""
          decoding="async"
          draggable={false}
          onError={() => setFailed(picture)}
        />
      )}
      {editing ? (
        <span className="avatar__pen">
          <Icon name="edit" />
        </span>
      ) : null}
    </>
  );
  return alone ? (
    <span className={classes} role="img" aria-label={name} title={title}>
      {content}
    </span>
  ) : (
    <span className={classes} title={title} aria-hidden="true">
      {content}
    </span>
  );
}
