import { Avatar, type AvatarSize } from "../../../../ui/src/components/Avatar";
import { AVATAR_NAME } from "./Avatar.spec";
import type { ExampleProps } from "./types";

/** The page Avatar: a person's initials next to the written name. */
export default function AvatarExample({ values }: ExampleProps) {
  return (
    <div className="s-row">
      <Avatar name={AVATAR_NAME} size={(values.size ?? "medium") as AvatarSize} />
      <span>{AVATAR_NAME}</span>
    </div>
  );
}
