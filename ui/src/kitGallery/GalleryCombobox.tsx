import { useState } from "react";
import { Combobox, ComboboxField, ComboboxList, ComboboxPopup } from "../components/Combobox";
import { Hint } from "../components/Hint";
import { Kbd } from "../components/Kbd";
import { type ComboboxOption, useCombobox } from "../components/useCombobox";
import { Case, Group } from "./GalleryParts";
import { useGalleryText } from "./messages";
import "./kitGallery.css";

/*
 * The seventh part of the gallery: a search with its list, in a pane, beside a preview and as a
 * popup. A group of its own, so the pictures of the other groups stay as they are.
 */

const none = () => undefined;

interface Region extends ComboboxOption {
  name: string;
  about: string;
}

/** Two lines of an entry: its name and what it is. */
function Entry({ name, about }: { name: string; about: string }) {
  return (
    <>
      <span>{name}</span>
      <Hint>{about}</Hint>
    </>
  );
}

export function Comboboxes() {
  const g = useGalleryText();
  const [text, setText] = useState("");
  const [picked, setPicked] = useState("south");
  const [several, setSeveral] = useState<readonly string[]>(["north", "south"]);
  const [search, setSearch] = useState("");
  const regions: Region[] = [
    { key: "north", name: g("kitGallery.north"), about: g("kitGallery.twoServers") },
    { key: "east", name: g("kitGallery.east"), about: g("kitGallery.notYours"), disabled: true },
    { key: "south", name: g("kitGallery.south"), about: g("kitGallery.twoServers") },
    { key: "west", name: g("kitGallery.west"), about: g("kitGallery.doesNotFit"), dim: true },
  ];
  const matches = (value: string) =>
    regions.filter((region) => region.name.toLowerCase().includes(value.trim().toLowerCase()));
  const pane = useCombobox<Region>({
    groups: [
      { key: "regions", heading: g("kitGallery.regions"), options: matches(text) },
      {
        key: "teams",
        heading: g("kitGallery.team"),
        options: [
          { key: "ada", name: g("kitGallery.ada"), about: g("kitGallery.person") },
          { key: "ben", name: g("kitGallery.ben"), about: g("kitGallery.person") },
        ],
      },
    ],
    onChoose: none,
    search: text,
  });
  const choice = useCombobox({
    groups: [{ key: "regions", options: regions }],
    onChoose: (region) => setPicked(region.key),
    search: "",
    selected: picked,
  });
  const many = useCombobox<Region>({
    groups: [
      {
        key: "regions",
        heading: g("kitGallery.regions"),
        options: regions.map((region) => ({ ...region, chosen: several.includes(region.key) })),
      },
    ],
    onChoose: ({ key }) =>
      setSeveral(several.includes(key) ? several.filter((k) => k !== key) : [...several, key]),
    search: "",
    start: "south",
  });
  const open = search.trim() !== "";
  const found = matches(search);
  const popup = useCombobox({
    groups: [{ key: "regions", options: found }],
    onChoose: () => setSearch(""),
    search,
    open,
    onEscape: open ? () => setSearch("") : undefined,
  });
  const commands = useCombobox({
    groups: [{ key: "regions", heading: g("kitGallery.regions"), options: regions }],
    onChoose: none,
    search: "",
  });
  return (
    <Group id="kit-combobox" title={g("kitGallery.searchWithItsList")}>
      <Case name="ComboboxField, ComboboxList: groups, columns, disabled, does not fit">
        <div className="kit-gallery__fill">
          <ComboboxField
            combobox={pane}
            label={g("kitGallery.findARegion")}
            value={text}
            onValueChange={setText}
            clearable
          />
          <ComboboxList
            combobox={pane}
            label={g("kitGallery.regions")}
            layout="grid"
            renderOption={(region) => <Entry name={region.name} about={region.about} />}
          />
        </div>
      </Case>
      <Case name="ComboboxList: shows the choice, scrolls">
        <div className="kit-gallery__fill">
          <ComboboxField
            combobox={choice}
            label={g("kitGallery.chooseTheRegion")}
            value=""
            onValueChange={none}
          />
          <ComboboxList
            combobox={choice}
            label={g("kitGallery.theRegions")}
            scroll
            renderOption={(region) => <Entry name={region.name} about={region.about} />}
          />
        </div>
      </Case>
      <Case name="ComboboxList: several chosen">
        <div className="kit-gallery__fill">
          <ComboboxField
            combobox={many}
            label={g("kitGallery.chooseTheRegion")}
            value=""
            onValueChange={none}
          />
          <ComboboxList
            combobox={many}
            label={g("kitGallery.theRegions")}
            multiple
            scroll
            renderOption={(region) => <Entry name={region.name} about={region.about} />}
          />
        </div>
      </Case>
      <Case name="Combobox, ComboboxPopup: over the page, keys at the end of the field">
        <div className="kit-gallery__fill">
          <Combobox onLeave={() => setSearch("")}>
            <ComboboxField
              combobox={popup}
              label={g("kitGallery.searchTheRegions")}
              value={search}
              onValueChange={setSearch}
              end={<Kbd>/</Kbd>}
            />
            <ComboboxPopup open={open}>
              <ComboboxList
                combobox={popup}
                label={g("kitGallery.foundRegions")}
                renderOption={(region) => <Entry name={region.name} about={region.about} />}
              />
              {found.length === 0 ? <Hint>{g("kitGallery.noRegionFound")}</Hint> : null}
            </ComboboxPopup>
          </Combobox>
          <div className="kit-gallery__popup-room" />
        </div>
      </Case>
      <Case name="ComboboxField line, ComboboxList commands: the body of a command palette">
        <div className="kit-gallery__fill">
          <ComboboxField
            combobox={commands}
            look="line"
            type="text"
            label={g("kitGallery.findARegion")}
            value=""
            onValueChange={none}
          />
          <ComboboxList
            combobox={commands}
            label={g("kitGallery.foundRegions")}
            layout="commands"
            renderOption={(region) => <span>{region.name}</span>}
          />
        </div>
      </Case>
    </Group>
  );
}
