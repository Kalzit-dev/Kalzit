import { useRef, useState } from "react";
import { Button } from "../components/Button";
import { Field, Input } from "../components/Field";
import { FilterChip, FilterChipPart, FilterChips } from "../components/FilterChip";
import { Popover } from "../components/Popover";
import { TagInput } from "../components/TagInput";
import type { TagInputDraft } from "../components/tagInputDraft";
import { Case, Group } from "./GalleryParts";
import { useGalleryText } from "./messages";
import "./kitGallery.css";

/*
 * The eighth part of the gallery: several free values in one field, and the filters that apply. A
 * group of its own, so the pictures of the other groups stay as they are.
 */

/** A field name of a data source, not a text of the UI. */
const RESTING_FIELD = "status";

const none = () => undefined;

export function TagInputs() {
  const g = useGalleryText();
  const [names, setNames] = useState<readonly string[]>(["iban", "customer.email"]);
  const [text, setText] = useState<TagInputDraft>("");
  const [open, setOpen] = useState(false);
  const [filters, setFilters] = useState<readonly string[]>(["eu", "us"]);
  const anchor = useRef<HTMLButtonElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const valueRef = useRef<HTMLInputElement>(null);
  const tag = (name: string) => ({
    key: name,
    text: name,
    removeLabel: `${g("kitGallery.remove")} ${name}`,
  });
  return (
    <Group id="kit-tag-inputs" title={g("kitGallery.severalFreeValues")}>
      <Case name="TagInput: names, a refused one, saving, read only, none">
        <div className="kit-gallery__fill">
          <Field label={g("kitGallery.hiddenFields")} hint={g("kitGallery.enterAddsAName")}>
            <TagInput
              label={g("kitGallery.hiddenFields")}
              tags={names.map(tag)}
              mono
              value={text}
              onValueChange={setText}
              placeholder={g("kitGallery.addAName")}
              onAdd={(added) => {
                setText("");
                setNames([...names.filter((other) => !added.includes(other)), ...added]);
              }}
              onRemove={(name) => setNames(names.filter((other) => other !== name))}
            />
          </Field>
          <Field label={g("kitGallery.sendTo")} error={g("kitGallery.oneAddressIsRefused")}>
            <TagInput
              label={g("kitGallery.sendTo")}
              tags={[
                { ...tag(g("kitGallery.ada")), lead: "AE", title: "ada@example.org" },
                {
                  ...tag("someone.with.a.very.long.address@department.example.org"),
                  lead: "@",
                  refused: g("kitGallery.refused"),
                },
              ]}
              value=""
              onValueChange={none}
              onAdd={none}
              onRemove={none}
              separators={[",", ";"]}
              suggestions={[{ value: "ben@example.org", label: g("kitGallery.ben") }]}
            />
          </Field>
          <Field label={g("kitGallery.beingSaved")}>
            <TagInput
              label={g("kitGallery.beingSaved")}
              tags={[tag("iban")]}
              value=""
              onValueChange={none}
              onAdd={none}
              onRemove={none}
              busy={g("kitGallery.beingSaved")}
            />
          </Field>
          <Field label={g("kitGallery.onlyToRead")} readOnlyValue>
            <TagInput
              label={g("kitGallery.onlyToRead")}
              tags={[tag("iban")]}
              value=""
              onValueChange={none}
              onAdd={none}
              onRemove={none}
              readOnly
            />
          </Field>
          <Field label={g("kitGallery.noFieldsHere")} readOnlyValue>
            <TagInput
              label={g("kitGallery.noFieldsHere")}
              tags={[]}
              value=""
              onValueChange={none}
              onAdd={none}
              onRemove={none}
              readOnly
              empty={g("kitGallery.none")}
            />
          </Field>
        </div>
      </Case>
      <Case name="FilterChips, FilterChip, FilterChipPart: parts, one part with a count, resting">
        <FilterChips label={g("kitGallery.filtersThatApply")} afterLast={addRef}>
          {filters.map((value) => (
            <FilterChip
              key={value}
              removeLabel={`${g("kitGallery.remove")} region = ${value}`}
              onRemove={() => setFilters(filters.filter((other) => other !== value))}
            >
              <FilterChipPart open={false} onClick={none}>
                region
              </FilterChipPart>
              <FilterChipPart open={false} tone="sign" aria-label={g("kitGallery.isEqualTo")}>
                =
              </FilterChipPart>
              <FilterChipPart
                open={open && value === "eu"}
                tone="value"
                onClick={(event) => {
                  anchor.current = event.currentTarget;
                  setOpen(!open);
                }}
              >
                {value}
              </FilterChipPart>
            </FilterChip>
          ))}
          <FilterChip removeLabel={`${g("kitGallery.remove")} amount`} onRemove={none}>
            <FilterChipPart open={false} count="12 / 40">
              amount: 10 – 99
            </FilterChipPart>
          </FilterChip>
          <FilterChip
            removeLabel={`${g("kitGallery.remove")} ${RESTING_FIELD}`}
            onRemove={none}
            resting
          >
            <FilterChipPart open={false}>
              <s>{RESTING_FIELD}</s>
            </FilterChipPart>
          </FilterChip>
        </FilterChips>
        <Button ref={addRef} variant="ghost" size="small" icon="plus">
          {g("kitGallery.addAFilter")}
        </Button>
        <Popover
          open={open}
          onClose={() => setOpen(false)}
          anchorRef={anchor}
          title={g("kitGallery.changeTheFilter")}
          align="start"
          hideTitle
          initialFocus={valueRef}
        >
          <Field label={g("kitGallery.filterValue")}>
            <Input ref={valueRef} defaultValue="eu" />
          </Field>
        </Popover>
      </Case>
    </Group>
  );
}
