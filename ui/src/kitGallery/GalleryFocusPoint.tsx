import { useState } from "react";
import { FocusPointField } from "../components/FocusPointField";
import { withBase } from "../lib/basePath";
import { Case, Group } from "./GalleryParts";
import { useGalleryText } from "./messages";
import "./kitGallery.css";

/*
 * The point of a picture that stays visible. A group of its own at the end of the page, so the
 * pictures of the other groups stay as they are.
 */
export function FocusPoints() {
  const g = useGalleryText();
  const [point, setPoint] = useState({ x: 70, y: 35 });
  return (
    <Group id="kit-focus-point" title={g("kitGallery.focusPoint")}>
      <Case name="FocusPointField: the point of a picture that stays visible, off">
        {[false, true].map((off) => (
          <FocusPointField
            key={String(off)}
            src={withBase("/favicon.svg")}
            value={point}
            disabled={off}
            areaLabel={g("kitGallery.focusPoint")}
            numbersLabel={g("kitGallery.focusPoint")}
            xLabel="X"
            yLabel="Y"
            onChange={setPoint}
          />
        ))}
      </Case>
    </Group>
  );
}
