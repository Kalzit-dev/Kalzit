import { useState } from "react";
import { AddPlace } from "../components/AddPlace";
import { BadgeButton } from "../components/Badge";
import { DisclosureButton } from "../components/Disclosure";
import { Icon } from "../components/Icon";
import { NextStepButton, NextStepContent, nextStepClass } from "../components/NextStep";
import { RowButton } from "../components/RowButton";
import { TreeLeaf, TreeToggle } from "../components/TreeToggle";
import { Case, Group } from "./GalleryParts";
import { useGalleryText } from "./messages";
import "./kitGallery.css";

/*
 * The ninth part of the gallery: rows and badges that are buttons, the line that opens a part and
 * the place to add to. A group of its own, so the pictures of the other groups stay as they are.
 */

const none = () => undefined;

export function Rows() {
  const g = useGalleryText();
  const [chosen, setChosen] = useState<"alpha" | "beta">("beta");
  const [open, setOpen] = useState(true);
  return (
    <Group id="kit-rows" title={g("kitGallery.rowsAsButtons")}>
      <Case name="RowButton: plain, chosen, deeper, off">
        <div className="kit-gallery__fill">
          <RowButton pressed={chosen === "alpha"} onClick={() => setChosen("alpha")}>
            {g("kitGallery.alpha")}
          </RowButton>
          <RowButton
            className="kit-gallery__deeper"
            pressed={chosen === "beta"}
            onClick={() => setChosen("beta")}
          >
            {g("kitGallery.beta")}
          </RowButton>
          <RowButton disabled>{g("kitGallery.checkout")}</RowButton>
        </div>
      </Case>
      <Case name="RowButton: an icon, beside links with an icon">
        <div className="kit-gallery__fill">
          <RowButton icon="plus" onClick={none}>
            {g("kitGallery.addAnother")}
          </RowButton>
        </div>
      </Case>
      <Case name="RowButton: in a frame, for a few suggestions beside each other">
        <div className="kit-gallery__fill">
          <RowButton framed icon="ask" onClick={none}>
            {g("kitGallery.askSomething")}
          </RowButton>
        </div>
      </Case>
      <Case name="RowButton: several lines">
        <div className="kit-gallery__fill">
          <RowButton layout="stack" onClick={none}>
            <span>{g("kitGallery.production")}</span> <span>{g("kitGallery.typesHint")}</span>
          </RowButton>
        </div>
      </Case>
      <Case name="RowButton: an entry with an icon">
        <div className="kit-gallery__fill">
          <RowButton layout="entry" onClick={none}>
            <Icon name="rows" />
            <span>{g("kitGallery.addAnother")}</span>
          </RowButton>
          <RowButton layout="entry" tone="danger" onClick={none}>
            <Icon name="trash" />
            <span>{g("kitGallery.checkout")}</span>
          </RowButton>
        </div>
      </Case>
      <Case name="TreeToggle: open, closed; TreeLeaf">
        <span className="kit-gallery__tree-row">
          <TreeToggle open label={g("kitGallery.closeTheRow")} onToggle={none} />
          {g("kitGallery.production")}
        </span>
        <span className="kit-gallery__tree-row">
          <TreeToggle open={false} label={g("kitGallery.openTheRow")} onToggle={none} />
          {g("kitGallery.checkout")}
        </span>
        <span className="kit-gallery__tree-row">
          <TreeLeaf />
          {g("kitGallery.north")}
        </span>
      </Case>
      <Case name="NextStepButton: plain, loading; NextStepContent in a link">
        <div className="kit-gallery__fill">
          <NextStepButton
            icon="explore"
            title={g("kitGallery.production")}
            text={g("kitGallery.typesHint")}
            onClick={none}
          />
          <NextStepButton
            icon="explore"
            title={g("kitGallery.checkout")}
            text={g("kitGallery.typesHint")}
            loading
          />
          <a href="#kit-rows" className={nextStepClass}>
            <NextStepContent
              icon="members"
              title={g("kitGallery.north")}
              text={g("kitGallery.typesHint")}
            />
          </a>
        </div>
      </Case>
      <Case name="BadgeButton: neutral, danger, warning, quiet, with a rim">
        <BadgeButton onClick={none}>×12</BadgeButton>
        <BadgeButton tone="danger" onClick={none}>
          <Icon name="bell" />
          {g("kitGallery.firing")}
        </BadgeButton>
        <BadgeButton tone="warning" onClick={none}>
          <Icon name="bell" />
          {g("kitGallery.north")}
        </BadgeButton>
        <BadgeButton tone="quiet" aria-label={g("kitGallery.firing")} onClick={none}>
          <Icon name="bell" />
        </BadgeButton>
        <BadgeButton target="pad" onClick={none}>
          {g("kitGallery.production")}
        </BadgeButton>
      </Case>
      <Case name="BadgeButton: outlined beside text and as high as a control, bare">
        <BadgeButton tone="outlined" target="text" onClick={none}>
          <Icon name="file" />
          {g("kitGallery.north")}
        </BadgeButton>
        <BadgeButton tone="outlined" target="control" onClick={none}>
          <Icon name="file" />
          {g("kitGallery.production")}
        </BadgeButton>
        <BadgeButton tone="warning" target="text" bare onClick={none}>
          <Icon name="alert" />
          <span className="truncate" title={g("kitGallery.firing")}>
            {g("kitGallery.firing")}
          </span>
        </BadgeButton>
      </Case>
      <Case name="DisclosureButton: open, closed, without a count, with its menu open">
        <div className="kit-gallery__fill">
          <DisclosureButton
            title={g("kitGallery.production")}
            count={4}
            open={open}
            onToggle={setOpen}
          />
          <DisclosureButton
            title={g("kitGallery.checkout")}
            count={2}
            open={false}
            onToggle={none}
          />
          <DisclosureButton title={g("kitGallery.north")} open={false} onToggle={none} />
          <DisclosureButton title={g("kitGallery.name")} open={false} menuOpen onToggle={none} />
        </div>
      </Case>
      <Case name="AddPlace: at the end of a canvas">
        <div className="kit-gallery__fill">
          <AddPlace size="area" onClick={none}>
            {g("kitGallery.addAnother")}
          </AddPlace>
        </div>
      </Case>
      <Case name="AddPlace: plain, off">
        <AddPlace onClick={none}>{g("kitGallery.addAnother")}</AddPlace>
        <AddPlace disabled>{g("kitGallery.addAnother")}</AddPlace>
      </Case>
    </Group>
  );
}
