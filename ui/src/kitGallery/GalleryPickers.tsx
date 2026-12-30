import { useState } from "react";
import { Field } from "../components/Field";
import { MultiSelect } from "../components/MultiSelect";
import { PagedSelect } from "../components/PagedSelect";
import { Case, Group } from "./GalleryParts";
import { useGalleryText } from "./messages";
import "./kitGallery.css";

/*
 * The fourth part of the gallery: several values out of a list, and one value of a list that comes
 * in pages. A group of its own, so the pictures of the other groups stay as they are. The open
 * menus are taken by the visual comparison (e2e/visual/kitGallery.ts).
 */

const none = () => undefined;

export function Pickers() {
  const g = useGalleryText();
  const regions = [
    { value: "north", label: g("kitGallery.north") },
    { value: "east", label: g("kitGallery.east") },
    { value: "south", label: g("kitGallery.south") },
    { value: "west", label: g("kitGallery.west") },
  ];
  // Long enough for the search, and for the sheet on a phone.
  const servers = Array.from({ length: 12 }, (_, index) => {
    const name = `server-${String(index + 1).padStart(2, "0")}`;
    return { value: name, label: name };
  });
  const [picked, setPicked] = useState<string[]>(["server-01"]);
  const people = [
    { id: "ada", label: g("kitGallery.ada") },
    { id: "ben", label: g("kitGallery.ben") },
  ];
  const [some, setSome] = useState<string[]>(["north", "east"]);
  const [missing, setMissing] = useState<string[]>([]);
  const [person, setPerson] = useState("ada");
  const paged = {
    onRetry: none,
    onMore: none,
    hasMore: false,
    loadingMore: false,
    value: person,
    onChange: setPerson,
  };
  return (
    <Group id="kit-pickers" title={g("kitGallery.pickers")}>
      <Case name="MultiSelect: some, a long list cut short, no option, disabled, inline with all">
        <Field label={g("kitGallery.regions")}>
          <MultiSelect
            label={g("kitGallery.regions")}
            value={some}
            onChange={setSome}
            options={regions}
          />
        </Field>
        <Field label={g("kitGallery.servers")}>
          <MultiSelect
            label={g("kitGallery.servers")}
            value={picked}
            onChange={setPicked}
            options={servers}
            truncated
            allowCustom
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
          value={["*"]}
          onChange={none}
          options={regions}
          all={{ value: "*", label: g("kitGallery.anyone") }}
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
      <Case name="PagedSelect: more to load, on a later page, as a filter, nothing chosen, no entry">
        <Field label={g("kitGallery.person")}>
          <PagedSelect {...paged} options={people} hasMore />
        </Field>
        <Field label={g("kitGallery.person")}>
          <PagedSelect {...paged} value="zoe" options={people} hasMore />
        </Field>
        <Field label={g("kitGallery.person")}>
          <PagedSelect {...paged} value="" options={people} anyLabel={g("kitGallery.anyone")} />
        </Field>
        <Field label={g("kitGallery.person")}>
          <PagedSelect {...paged} value="" options={people} />
        </Field>
        <Field label={g("kitGallery.team")}>
          <PagedSelect {...paged} value="" options={[]} />
        </Field>
      </Case>
      <Case name="PagedSelect: loading, more loading, error, next page failed">
        <Field label={g("kitGallery.person")}>
          <PagedSelect {...paged} options={undefined} />
        </Field>
        <Field label={g("kitGallery.person")}>
          <PagedSelect {...paged} options={people} hasMore loadingMore />
        </Field>
        <div className="kit-gallery__fill">
          <PagedSelect {...paged} options={undefined} error={g("kitGallery.theListCouldNot")} />
          <Field label={g("kitGallery.person")}>
            <PagedSelect
              {...paged}
              options={people}
              hasMore
              error={g("kitGallery.theListCouldNot")}
            />
          </Field>
        </div>
      </Case>
    </Group>
  );
}
