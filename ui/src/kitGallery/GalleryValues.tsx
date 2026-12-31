import { useState } from "react";
import { Icon } from "../components/Icon";
import { SortButton, type TableSort } from "../components/SortButton";
import { ValueButton } from "../components/ValueButton";
import { Case, Group } from "./GalleryParts";
import { useGalleryText } from "./messages";
import "./kitGallery.css";

/*
 * The sixth part of the gallery: values and names that are buttons, and the head of a column that
 * sorts. A group of its own, so the pictures of the other groups stay as they are.
 */

const none = () => undefined;

const NEXT: Readonly<Record<TableSort, TableSort>> = {
  none: "ascending",
  ascending: "descending",
  descending: "none",
};

export function Values() {
  const g = useGalleryText();
  const [chosen, setChosen] = useState(true);
  const [sort, setSort] = useState<TableSort>("ascending");
  return (
    <Group id="kit-values" title={g("kitGallery.valuesAndSorting")}>
      <Case name="ValueButton: a name, chosen, current, with an icon, a key">
        <ValueButton target="line" onClick={none}>
          {g("kitGallery.ada")}
        </ValueButton>
        <ValueButton target="line" pressed={chosen} onClick={() => setChosen(!chosen)}>
          {g("kitGallery.ben")}
        </ValueButton>
        <ValueButton target="line" current onClick={none}>
          {g("kitGallery.checkout")}
        </ValueButton>
        <ValueButton target="line" strong onClick={none}>
          <Icon name="robot" />
          {g("kitGallery.production")}
        </ValueButton>
        <ValueButton target="pad" mono onClick={none}>
          4f3a91c2
        </ValueButton>
      </Case>
      <Case name="ValueButton: a value that sets something, and one cut in its place">
        <ValueButton target="line" look="value" onClick={none}>
          {g("kitGallery.north")}
        </ValueButton>
        <div className="kit-gallery__narrow">
          <ValueButton
            target="line"
            look="value"
            cut
            title={g("kitGallery.aSecondQuieterLine")}
            onClick={none}
          >
            {g("kitGallery.aSecondQuieterLine")}
          </ValueButton>
        </div>
      </Case>
      <Case name="SortButton: unsorted, sorted, with the small mark">
        <SortButton target="pad" sort="none" onClick={none}>
          {g("kitGallery.name")}
        </SortButton>
        <SortButton target="pad" sort={sort} onClick={() => setSort(NEXT[sort])}>
          {g("kitGallery.amount")}
        </SortButton>
        <SortButton target="pad" sort="descending" mark="chevron" onClick={none}>
          {g("kitGallery.created")}
        </SortButton>
      </Case>
      <Case name="SortButton: fills the head cell of a data grid, over text, numbers and cut">
        <div className="kit-gallery__narrow">
          <SortButton look="fill" sort="ascending" onClick={none}>
            {g("kitGallery.name")}
          </SortButton>
        </div>
        <div className="kit-gallery__narrow">
          <SortButton look="fill" end sort="descending" onClick={none}>
            {g("kitGallery.amount")}
          </SortButton>
        </div>
        <div className="kit-gallery__narrow">
          <SortButton look="fill" sort="descending" onClick={none}>
            {g("kitGallery.aSecondQuieterLine")}
          </SortButton>
        </div>
      </Case>
    </Group>
  );
}
