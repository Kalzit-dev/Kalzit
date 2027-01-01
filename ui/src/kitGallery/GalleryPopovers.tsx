import { useRef, useState } from "react";
import { Button } from "../components/Button";
import { Field, Input } from "../components/Field";
import { Hint } from "../components/Hint";
import { Popover } from "../components/Popover";
import { Case, Group } from "./GalleryParts";
import { useGalleryText } from "./messages";
import "./kitGallery.css";

/*
 * Popovers drawn at the end of the page: the large one, whose search has the focus, and one that
 * opens while the pointer rests on its button. A group of its own, so the pictures of the other
 * groups stay as they are.
 */

function LargePopover() {
  const g = useGalleryText();
  const anchor = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        ref={anchor}
        variant="secondary"
        aria-expanded={open}
        aria-controls="kit-popover-large"
        onClick={() => setOpen(!open)}
      >
        {g("kitGallery.openLargePopover")}
      </Button>
      <Popover
        id="kit-popover-large"
        open={open}
        onClose={() => setOpen(false)}
        anchorRef={anchor}
        title={g("kitGallery.largePopover")}
        align="start"
        size="large"
        detached
        initialFocus={search}
      >
        <Field label={g("kitGallery.name")}>
          <Input ref={search} defaultValue={g("kitGallery.production")} />
        </Field>
        <Hint>{g("kitGallery.aWideBoxFor")}</Hint>
      </Popover>
    </>
  );
}

function HoverPopover() {
  const g = useGalleryText();
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  function close() {
    setOpen(false);
    setPinned(false);
  }
  return (
    <>
      <Button
        ref={anchor}
        variant="secondary"
        aria-expanded={open}
        aria-controls="kit-popover-hover"
        onPointerEnter={() => setOpen(true)}
        onClick={() => {
          setOpen(true);
          setPinned(true);
        }}
      >
        {g("kitGallery.restHere")}
      </Button>
      <Popover
        id="kit-popover-hover"
        open={open}
        onClose={close}
        anchorRef={anchor}
        title={g("kitGallery.openedByHover")}
        align="start"
        detached
        closesOnMove
        takesFocus={pinned}
        onPointerLeave={() => (pinned ? undefined : close())}
      >
        <Hint>{g("kitGallery.theFocusStays")}</Hint>
      </Popover>
    </>
  );
}

export function Popovers() {
  const g = useGalleryText();
  return (
    <Group id="kit-popovers" title={g("kitGallery.popovers")}>
      <Case name="Popover: large, detached, focus on a control">
        <LargePopover />
      </Case>
      <Case name="Popover: opened by hover, the focus stays">
        <HoverPopover />
      </Case>
    </Group>
  );
}
