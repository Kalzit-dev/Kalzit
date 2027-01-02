import { Avatar, type AvatarProps, type AvatarSize } from "../components/Avatar";
import { useTogether } from "../org/useTogether";
import { type PictureSize, pictureUrl } from "./api";
import { usePerson } from "./people";

/** The smallest stored copy that is sharp at this size, also on a screen with more pixels. */
function copyFor(size: AvatarSize): PictureSize {
  if (size === "profile") {
    return 256;
  }
  return window.devicePixelRatio > 2 ? 128 : 64;
}

export interface PersonAvatarProps extends Omit<AvatarProps, "person" | "src" | "gone"> {
  /** The person's id. Of a deleted person nothing is left to show: the kit's `Avatar gone`. */
  id: string;
}

/**
 * A person wherever Kalzit shows one: their picture, or their initials in their own tint. Pass the
 * id and the name; the picture is looked up here, for all people on a page in one request, and
 * never while pictures are off.
 */
export function PersonAvatar({ id, size = "medium", title, ...rest }: PersonAvatarProps) {
  const { pictures } = useTogether();
  const person = usePerson(pictures ? id : undefined);
  const version = pictures ? (person?.picture ?? null) : null;
  return (
    <Avatar
      {...rest}
      size={size}
      person={id}
      // What they do, in their own words, for whoever points at them (board Together092, frame 1).
      title={title ?? (person?.job === "" ? undefined : person?.job)}
      src={version === null ? null : pictureUrl(id, version, copyFor(size))}
    />
  );
}
