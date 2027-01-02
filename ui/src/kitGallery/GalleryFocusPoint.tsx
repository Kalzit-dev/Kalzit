import { useState } from "react";
import { FocusPointField } from "../components/FocusPointField";
import { Case, Group } from "./GalleryParts";
import { useGalleryText } from "./messages";
import "./kitGallery.css";

/** A drawn landscape: the gallery has no pictures of its own to load. */
const PICTURE = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" aria-hidden="true"><path fill="silver" d="M0 0h640v360H0z"/><circle cx="448" cy="126" r="38" fill="white"/><path fill="gray" d="M0 300l220-60 180 50 240-40v110H0z"/></svg>',
)}`;

/*
 * The point of a picture that stays visible. A group of its own, second to last: only the
 * popovers, which need the end of the page, come after it.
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
            src={PICTURE}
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
