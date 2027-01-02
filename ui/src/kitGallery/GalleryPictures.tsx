import { useId, useState } from "react";
import { Avatar } from "../components/Avatar";
import { AvatarRow } from "../components/AvatarRow";
import { middleSquare } from "../components/cropSquare";
import { Hint } from "../components/Hint";
import { CropPreview, PictureCrop } from "../components/PictureCrop";
import { Case, Group } from "./GalleryParts";
import { useGalleryText } from "./messages";
import "./kitGallery.css";

/** A drawn picture, so the gallery needs no file. */
const PICTURE = `data:image/svg+xml,${encodeURIComponent(
  '<svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 240" width="320" height="240"><rect width="320" height="240" fill="#8fa6b8"/><circle cx="190" cy="95" r="46" fill="#f0e4d6"/><path d="M100 240c8-60 46-84 90-84s82 24 90 84z" fill="#4c5f70"/></svg>',
)}`;
/** One name per tint (`avatarTone`). */
const PEOPLE = [
  "Lea Sommer",
  "Mira Hansen",
  "Paul Haas",
  "Jonas Brandt",
  "Tom Ost",
  "Nina Graf",
  "Ole Kern",
  "Ada King",
];

const SIDES = { width: 320, height: 240 };

/** People's pictures and choosing the part of one. A group of its own, so the pictures of the others stay. */
export function Pictures() {
  const g = useGalleryText();
  const keys = useId();
  const [square, setSquare] = useState(() => middleSquare(SIDES));
  const shown = { src: PICTURE, sides: SIDES, square };
  return (
    <Group id="kit-pictures" title={g("kitGallery.pictures")}>
      <Case name="Avatar: the larger sizes">
        <Avatar name="Maurice Kleindienst" size="xlarge" />
        <Avatar name="Maurice Kleindienst" size="profile" />
      </Case>
      <Case name="Avatar: tints, picture, editing, idle, deleted">
        {PEOPLE.map((name) => (
          <Avatar key={name} name={name} person={name} size="large" />
        ))}
        <Avatar name="Mira Hansen" src={PICTURE} size="large" />
        <Avatar name="Mira Hansen" person="Mira Hansen" size="large" editing />
        <Avatar name="Mira Hansen" src={PICTURE} size="large" idle />
        <Avatar name="Mira Hansen" gone size="large" />
      </Case>
      <Case name="AvatarRow">
        <AvatarRow
          label={g("kitGallery.peopleHere")}
          people={PEOPLE.map((name, index) => ({
            key: name,
            name,
            detail: index < 2 ? g("kitGallery.edits") : g("kitGallery.watches"),
            editing: index < 2,
            idle: index === 4,
          }))}
          shown={5}
          open={false}
          onOpen={() => undefined}
        />
      </Case>
      <Case name="PictureCrop and CropPreview">
        <PictureCrop
          {...shown}
          smallest={64}
          label={g("kitGallery.visiblePart")}
          describedBy={keys}
          onChange={setSquare}
        />
        <Hint id={keys}>{g("kitGallery.cropKeys")}</Hint>
        <CropPreview {...shown} size="xlarge" />
        <CropPreview {...shown} size="large" />
        <CropPreview {...shown} size="small" />
      </Case>
    </Group>
  );
}
