import { useState } from "react";
import { Button } from "../components/Button";
import { ColorInput } from "../components/ColorInput";
import { FileButton } from "../components/FileButton";
import { FileDrop } from "../components/FileDrop";
import { SwatchGroup } from "../components/SwatchGroup";
import { Case, Group } from "./GalleryParts";
import { useGalleryText } from "./messages";
import "./kitGallery.css";

/*
 * The third part of the gallery: a colour and a file. Groups of their own, so the pictures of the
 * other groups stay as they are.
 */

const none = () => undefined;

type Shade = "2" | "5" | "8" | "own";

export function Colors() {
  const g = useGalleryText();
  const [shade, setShade] = useState<Shade>("5");
  const [own, setOwn] = useState<Shade>("own");
  const [color, setColor] = useState("#6aa3d8");
  const chip = (step: string) => (
    <span className={`kit-gallery__chip kit-gallery__chip--${step}`} />
  );
  const shades = [
    { value: "2" as const, label: g("kitGallery.blueLight"), swatch: chip("2") },
    { value: "5" as const, label: g("kitGallery.blue"), swatch: chip("5") },
    { value: "8" as const, label: g("kitGallery.blueDark"), swatch: chip("8") },
    {
      value: "own" as const,
      label: g("kitGallery.ownColor"),
      swatch: chip("own"),
      icon: "plus" as const,
    },
  ];
  return (
    <Group id="kit-colors" title={g("kitGallery.colors")}>
      <Case name="SwatchGroup: chosen, compact with an own color, none chosen with an action">
        <SwatchGroup
          label={g("kitGallery.color")}
          value={shade}
          onChange={setShade}
          options={shades}
        />
        <SwatchGroup
          label={g("kitGallery.steps")}
          value={own}
          onChange={setOwn}
          options={shades}
          compact
        >
          {own === "own" ? (
            <ColorInput
              value={color}
              onChange={(next) => setColor(next ?? color)}
              pickerLabel={g("kitGallery.pickAColor")}
              hexLabel={g("kitGallery.hexValue")}
            />
          ) : null}
        </SwatchGroup>
        <SwatchGroup
          label={g("kitGallery.color")}
          hideLabel
          value={null}
          onChange={none}
          options={shades.slice(0, 3)}
          action={
            <Button size="small" aria-pressed>
              {g("kitGallery.ownColor")}
            </Button>
          }
        />
      </Case>
      <Case name="ColorInput: labelled, wrong value, none yet, disabled">
        <ColorInput
          labelled
          hashOptional
          value={color}
          onChange={(next) => setColor(next ?? color)}
          pickerLabel={g("kitGallery.pickAColor")}
          hexLabel={g("kitGallery.hexValue")}
          status={({ invalid }) => ({
            text: invalid ? g("kitGallery.hexWrong") : g("kitGallery.hexHint"),
            problem: invalid,
          })}
        />
        <ColorInput
          value="#12"
          onChange={none}
          pickerLabel={g("kitGallery.pickAColor")}
          hexLabel={g("kitGallery.hexValue")}
        />
        <ColorInput
          value={null}
          onChange={none}
          pickerLabel={g("kitGallery.pickAColor")}
          hexLabel={g("kitGallery.hexValue")}
        />
        <ColorInput
          value="#6aa3d8"
          onChange={none}
          pickerLabel={g("kitGallery.pickAColor")}
          hexLabel={g("kitGallery.hexValue")}
          disabled
        />
      </Case>
    </Group>
  );
}

export function Files() {
  const g = useGalleryText();
  return (
    <Group id="kit-files" title={g("kitGallery.files")}>
      <Case name="FileDrop: empty, with a file, refused, busy, disabled">
        <div className="kit-gallery__fill">
          <FileDrop
            accept=".json"
            onFile={none}
            label={g("kitGallery.dropAFile")}
            hint={g("kitGallery.jsonUpTo")}
          />
          <FileDrop
            accept=".json"
            onFile={none}
            label={g("kitGallery.dropAFile")}
            hint={g("kitGallery.chooseAnother")}
            file={{ name: "dashboard.json", detail: g("kitGallery.fileSize") }}
          />
          <FileDrop
            accept=".json"
            onFile={none}
            label={g("kitGallery.dropAFile")}
            hint={g("kitGallery.jsonUpTo")}
            error={g("kitGallery.fileTooLarge")}
          />
          <FileDrop
            accept=".json"
            onFile={none}
            label={g("kitGallery.dropAFile")}
            hint={g("kitGallery.jsonUpTo")}
            busy
          />
          <FileDrop
            accept=".json"
            onFile={none}
            label={g("kitGallery.dropAFile")}
            hint={g("kitGallery.jsonUpTo")}
            disabled
          />
        </div>
      </Case>
      <Case name="FileDrop: large, tile">
        <div className="kit-gallery__fill">
          <FileDrop
            accept=".json"
            onFile={none}
            size="large"
            label={g("kitGallery.dropAFile")}
            hint={g("kitGallery.jsonUpTo")}
          />
          <FileDrop
            accept=".json"
            onFile={none}
            tile
            label={g("kitGallery.dropAFile")}
            hint={g("kitGallery.jsonUpTo")}
          />
        </div>
      </Case>
      <Case name="FileButton: ready, disabled, loading">
        <FileButton accept=".json" icon="upload" onFile={none}>
          {g("kitGallery.chooseAFile")}
        </FileButton>
        <FileButton accept=".json" icon="upload" onFile={none} disabled>
          {g("kitGallery.chooseAFile")}
        </FileButton>
        <FileButton accept=".json" icon="upload" onFile={none} loading>
          {g("kitGallery.chooseAFile")}
        </FileButton>
      </Case>
    </Group>
  );
}
