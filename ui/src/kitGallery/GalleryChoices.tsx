import { useState } from "react";
import { ActionTile } from "../components/ActionTile";
import { Avatar } from "../components/Avatar";
import { Badge } from "../components/Badge";
import { Button } from "../components/Button";
import { ChoiceCard, PictureTile } from "../components/ChoiceCard";
import { Icon } from "../components/Icon";
import { RadioGroup } from "../components/Radio";
import { Case, Group } from "./GalleryParts";
import { useGalleryText } from "./messages";
import "./kitGallery.css";

/*
 * The eighth part of the gallery: choices as cards and as pictures, and actions as tiles. A group
 * of its own, so the pictures of the other groups stay as they are.
 */

const none = () => undefined;

export function ChoiceCards() {
  const g = useGalleryText();
  const [way, setWay] = useState<"alpha" | "beta">("alpha");
  const [start, setStart] = useState<"alpha" | "beta" | "off">("beta");
  const [look, setLook] = useState<"north" | "checkout" | "production">("north");
  const [tile, setTile] = useState<"north" | "checkout">("north");
  const [row, setRow] = useState<"north" | "checkout">("north");
  return (
    <Group id="kit-choice-cards" title={g("kitGallery.choicesAsCards")}>
      <Case name="ChoiceCard: with a mark, a note and a sentence">
        <div className="kit-gallery__fill">
          <RadioGroup label={g("kitGallery.nodeType")} value={way} onChange={setWay}>
            <ChoiceCard
              value="alpha"
              label={g("kitGallery.alpha")}
              note={g("kitGallery.recommended")}
              description={g("kitGallery.typesHint")}
              mark={<Icon name="passkey" />}
              onConfirm={none}
            />
            <ChoiceCard
              value="beta"
              label={g("kitGallery.beta")}
              description={g("kitGallery.aSecondQuieterLine")}
              mark={<Icon name="phone" />}
            />
          </RadioGroup>
        </div>
      </Case>
      <Case name="ChoiceCard: with its radio button, one off">
        <div className="kit-gallery__fill">
          <RadioGroup label={g("kitGallery.nodeType")} value={start} onChange={setStart}>
            <ChoiceCard
              value="alpha"
              label={g("kitGallery.alpha")}
              description={g("kitGallery.typesHint")}
            />
            <ChoiceCard value="beta" label={g("kitGallery.beta")} />
            <ChoiceCard value="off" label={g("kitGallery.checkout")} disabled />
          </RadioGroup>
        </div>
      </Case>
      <Case name="PictureTile: with and without a second line">
        <div className="kit-gallery__fill">
          <RadioGroup columns={3} label={g("kitGallery.name")} value={look} onChange={setLook}>
            <PictureTile
              value="north"
              label={g("kitGallery.north")}
              hint={g("kitGallery.aSecondQuieterLine")}
              picture={<span className="kit-gallery__picture" />}
            />
            <PictureTile
              value="checkout"
              label={g("kitGallery.checkout")}
              picture={<span className="kit-gallery__picture" />}
            />
            <PictureTile
              value="production"
              label={g("kitGallery.production")}
              picture={<span className="kit-gallery__picture" />}
              disabled
            />
          </RadioGroup>
        </div>
      </Case>
      <Case name="PictureTile: with a badge, one unavailable with its reason and a way to it">
        <div className="kit-gallery__fill">
          <RadioGroup columns={3} label={g("kitGallery.name")} value={tile} onChange={setTile}>
            <PictureTile
              value="north"
              label={g("kitGallery.north")}
              badge={<Badge>{g("kitGallery.recommended")}</Badge>}
              hint={g("kitGallery.aSecondQuieterLine")}
              picture={<span className="kit-gallery__picture" />}
            />
            <PictureTile
              value="checkout"
              label={g("kitGallery.checkout")}
              hint={g("kitGallery.typesHint")}
              picture={<span className="kit-gallery__picture" />}
              unavailable
              action={
                <Button size="small" icon="plus">
                  {g("kitGallery.name")}
                </Button>
              }
            />
          </RadioGroup>
        </div>
      </Case>
      <Case name="PictureTile: as rows">
        <div className="kit-gallery__fill">
          <RadioGroup label={g("kitGallery.name")} value={row} onChange={setRow}>
            <PictureTile
              layout="row"
              value="north"
              label={g("kitGallery.north")}
              hint={g("kitGallery.aSecondQuieterLine")}
              picture={<span className="kit-gallery__picture" />}
            />
            <PictureTile
              layout="row"
              value="checkout"
              label={g("kitGallery.checkout")}
              hint={g("kitGallery.typesHint")}
              picture={<span className="kit-gallery__picture" />}
              unavailable
            />
          </RadioGroup>
        </div>
      </Case>
      <Case name="PictureTile: many small ones without a frame">
        <div className="kit-gallery__fill">
          <RadioGroup columns={8} label={g("kitGallery.name")} value={row} onChange={setRow}>
            <PictureTile
              layout="small"
              value="north"
              label={g("kitGallery.north")}
              picture={<Avatar name={g("kitGallery.north")} size="choice" />}
            />
            <PictureTile
              layout="small"
              value="checkout"
              label={g("kitGallery.checkout")}
              picture={<Avatar name={g("kitGallery.checkout")} size="choice" />}
            />
          </RadioGroup>
        </div>
      </Case>
      <Case name="ActionTile: plain, cut, off">
        <div className="kit-gallery__fill kit-gallery__tiles">
          <ActionTile icon="table" label={g("kitGallery.name")} onClick={none} />
          <ActionTile icon="barChart" label={g("kitGallery.typesHint")} onClick={none} />
          <ActionTile icon="gauge" label={g("kitGallery.checkout")} disabled />
        </div>
      </Case>
    </Group>
  );
}
