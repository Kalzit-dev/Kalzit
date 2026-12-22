import { useState } from "react";
import { ColorInput } from "../components/ColorInput";
import { Field } from "../components/Field";
import { FileButton } from "../components/FileButton";
import { FileDrop } from "../components/FileDrop";
import { MultiSelect } from "../components/MultiSelect";
import { PagedSelect } from "../components/PagedSelect";
import { SwatchGroup } from "../components/SwatchGroup";
import { Case, Group } from "./GalleryParts";
import { useGalleryText } from "./messages";
import "./kitGallery.css";

/*
 * The third part of the gallery: choosing several values, a value of a list that comes in pages,
 * a colour and a file. A group of its own, so the pictures of the other groups stay as they are.
 * The empty lists and the open menus are taken by the visual comparison (e2e/visual/kitGallery.ts).
 */

const none = () => undefined;

type Shade = "2" | "5" | "8" | "own";

export function Pickers() {
  const g = useGalleryText();
  const regions = [
    { value: "north", label: g("kitGallery.north") },
    { value: "east", label: g("kitGallery.east") },
    { value: "south", label: g("kitGallery.south") },
    { value: "west", label: g("kitGallery.west") },
  ];
  const people = [
    { id: "ada", label: g("kitGallery.ada") },
    { id: "ben", label: g("kitGallery.ben") },
  ];
  const [some, setSome] = useState<string[]>(["north", "east"]);
  const [missing, setMissing] = useState<string[]>([]);
  const [person, setPerson] = useState("ada");
  const [shade, setShade] = useState<Shade>("5");
  const [own, setOwn] = useState<Shade>("own");
  const [color, setColor] = useState("#6aa3d8");
  const paged = {
    onRetry: none,
    onMore: none,
    hasMore: false,
    loadingMore: false,
    value: person,
    onChange: setPerson,
  };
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
    <Group id="kit-pickers" title={g("kitGallery.pickers")}>
      <Case name="MultiSelect: some, no option, disabled, inline">
        <Field label={g("kitGallery.regions")}>
          <MultiSelect
            label={g("kitGallery.regions")}
            value={some}
            onChange={setSome}
            options={regions}
          />
        </Field>
        <Field label={g("kitGallery.hosts")}>
          <MultiSelect label={g("kitGallery.hosts")} value={[]} onChange={none} options={[]} />
        </Field>
        <Field label={g("kitGallery.team")}>
          <MultiSelect
            label={g("kitGallery.team")}
            value={["north"]}
            onChange={none}
            options={regions}
            disabled
          />
        </Field>
        <MultiSelect
          appearance="inline"
          label={g("kitGallery.person")}
          value={["north", "east", "south"]}
          onChange={none}
          options={regions}
        />
      </Case>
      <Case name="MultiSelect: error">
        <Field
          label={g("kitGallery.regions")}
          error={missing.length === 0 ? g("kitGallery.chooseARegion") : undefined}
        >
          <MultiSelect
            label={g("kitGallery.regions")}
            value={missing}
            onChange={setMissing}
            options={regions}
          />
        </Field>
      </Case>
      <Case name="PagedSelect: more to load, as a filter, no entry">
        <Field label={g("kitGallery.person")}>
          <PagedSelect {...paged} options={people} hasMore />
        </Field>
        <Field label={g("kitGallery.person")}>
          <PagedSelect {...paged} value="" options={people} anyLabel={g("kitGallery.anyone")} />
        </Field>
        <Field label={g("kitGallery.team")}>
          <PagedSelect {...paged} value="" options={[]} />
        </Field>
      </Case>
      <Case name="PagedSelect: loading, error">
        <PagedSelect {...paged} options={undefined} />
        <div className="kit-gallery__fill">
          <PagedSelect {...paged} options={undefined} error={g("kitGallery.theListCouldNot")} />
        </div>
      </Case>
      <Case name="SwatchGroup: chosen, compact with an own color">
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
      </Case>
      <Case name="ColorInput: labelled, wrong value">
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
          status={() => ({ text: g("kitGallery.hexWrong"), problem: true })}
        />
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
      <Case name="FileDrop: empty, with a file, disabled">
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
    </Group>
  );
}
