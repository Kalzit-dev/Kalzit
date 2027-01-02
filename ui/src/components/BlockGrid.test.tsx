import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { stubPhone } from "../test/matchMedia";
import { BlockGrid } from "./BlockGrid";

const BLOCKS = [
  { id: "low", grid: { x: 0, y: 5, w: 24, h: 3 } },
  { id: "right", grid: { x: 16, y: 0, w: 8, h: 5 } },
  { id: "left", grid: { x: 0, y: 0, w: 16, h: 5 } },
];

function texts(narrowOrder?: string[]): (string | null)[] {
  const { container } = render(
    <BlockGrid items={BLOCKS} narrowOrder={narrowOrder}>
      {(block) => <p>{block.id}</p>}
    </BlockGrid>,
  );
  return [...container.querySelectorAll("p")].map((block) => block.textContent);
}

describe("BlockGrid", () => {
  it("puts each block into its cells", () => {
    const { getByText } = render(
      <BlockGrid items={BLOCKS}>{(block) => <p>{block.id}</p>}</BlockGrid>,
    );
    const style = getByText("right").parentElement?.style;
    expect(["--col", "--row", "--w", "--h"].map((name) => style?.getPropertyValue(name))).toEqual([
      "17",
      "1",
      "8",
      "5",
    ]);
  });

  it("has the blocks in the page in the order one reads", () => {
    expect(texts(["low", "left", "right"])).toEqual(["left", "right", "low"]);
  });

  it("follows the order for a phone there, and what it does not name comes after", () => {
    stubPhone();
    expect(texts(["low", "gone"])).toEqual(["low", "left", "right"]);
  });

  it("keeps the reading order on a phone without an order of its own", () => {
    stubPhone();
    expect(texts()).toEqual(["left", "right", "low"]);
  });
});
