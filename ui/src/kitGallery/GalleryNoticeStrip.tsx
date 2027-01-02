import { Notice } from "../components/Notice";
import { Case, Group } from "./GalleryParts";
import { useGalleryText } from "./messages";
import "./kitGallery.css";

/** A notice as one strip from edge to edge, in a group of its own near the end of the page. */
export function NoticeStrips() {
  const g = useGalleryText();
  return (
    <Group id="kit-notice-strip" title={g("kitGallery.noticeStrip")}>
      <Case name="Notice strip: info, warning">
        <div className="kit-gallery__fill">
          <Notice strip>{g("kitGallery.yourChangesAreSaved")}</Notice>
          <Notice strip tone="warning">
            {g("kitGallery.theSourceAnswersSlowly")}
          </Notice>
        </div>
      </Case>
    </Group>
  );
}
