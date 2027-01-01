import { useId, useState } from "react";
import { middleSquare, resizedSquare } from "../../../../ui/src/components/cropSquare";
import { Field } from "../../../../ui/src/components/Field";
import { Hint } from "../../../../ui/src/components/Hint";
import { CropPreview, PictureCrop } from "../../../../ui/src/components/PictureCrop";
import { Slider } from "../../../../ui/src/components/Slider";
import { PICTURE_CROP_TEXT } from "./PictureCrop.spec";
import type { ExampleProps } from "./types";

const SIDES = { width: 320, height: 240 };

const PICTURE = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 240" width="320" height="240"><rect width="320" height="240" fill="#8fa6b8"/><circle cx="190" cy="95" r="46" fill="#f0e4d6"/><path d="M100 240c8-60 46-84 90-84s82 24 90 84z" fill="#4c5f70"/></svg>',
)}`;

/** The page PictureCrop: the round part of a drawn picture, moved and zoomed. */
export default function PictureCropExample({ locale, values }: ExampleProps) {
  const text = PICTURE_CROP_TEXT[locale];
  const keys = useId();
  const [square, setSquare] = useState(() => middleSquare(SIDES));
  const shown = { src: PICTURE, sides: SIDES, square };
  return (
    <div className="s-field">
      <PictureCrop
        {...shown}
        smallest={64}
        label={text.label}
        describedBy={keys}
        onChange={setSquare}
      />
      <Hint id={keys}>{text.keys}</Hint>
      {values.kind === "previews" ? (
        <div className="s-row">
          <CropPreview {...shown} size="xlarge" />
          <CropPreview {...shown} size="large" />
          <CropPreview {...shown} size="small" />
        </div>
      ) : (
        <Field label={text.size}>
          <Slider
            min={100}
            max={375}
            value={Math.round((SIDES.height / square.size) * 100)}
            onChange={(zoom) =>
              setSquare(resizedSquare(SIDES, square, (SIDES.height / zoom) * 100, 64))
            }
          />
        </Field>
      )}
    </div>
  );
}
