import { Avatar, type AvatarSize } from "../../../../ui/src/components/Avatar";
import { AVATAR_NAME, AVATAR_PERSON } from "./Avatar.spec";
import type { ExampleProps } from "./types";

/** The page Avatar: a person's initials in their tint next to the written name. */
export default function AvatarExample({ values }: ExampleProps) {
  return (
    <div className="s-row">
      <Avatar
        name={AVATAR_NAME}
        person={AVATAR_PERSON}
        size={(values.size ?? "medium") as AvatarSize}
        editing={values.state === "editing"}
        idle={values.state === "idle"}
      />
      <span>{AVATAR_NAME}</span>
    </div>
  );
}
