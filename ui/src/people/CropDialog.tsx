import { useId, useState } from "react";
import { type CropSquare, resizedSquare } from "../components/cropSquare";
import { FormDialog } from "../components/Dialog";
import { Field } from "../components/Field";
import { Hint } from "../components/Hint";
import { CropPreview, PictureCrop } from "../components/PictureCrop";
import { Slider } from "../components/Slider";
import { useI18n } from "../i18n/i18n";
import { type ChosenPicture, MIN_SIDE } from "./readPicture";
import "./ownPicture.css";

/** How far the picture can be enlarged, in percent of the largest part. */
const MAX_ZOOM = 800;

export interface CropDialogProps {
  picture: ChosenPicture;
  busy: boolean;
  /** Why the last attempt to save failed. */
  error: string | null;
  onSave: (square: CropSquare) => void;
  onClose: () => void;
}

/** "Ausschnitt wählen" (board Together092, frame 2): the round part, its size and how it looks. */
export function CropDialog({ picture, busy, error, onSave, onClose }: CropDialogProps) {
  const { t } = useI18n();
  const keys = useId();
  const [square, setSquare] = useState(picture.square);
  const { url: src, sides } = picture;
  const largest = Math.min(sides.width, sides.height);
  const shown = { src, sides, square };
  return (
    <FormDialog
      title={t("people.picture.cropTitle")}
      submitLabel={t("people.picture.save")}
      size="small"
      busy={busy}
      error={error}
      onSubmit={() => onSave(square)}
      onClose={onClose}
    >
      <div className="crop-dialog">
        <PictureCrop
          {...shown}
          smallest={MIN_SIDE}
          label={t("people.picture.part")}
          describedBy={keys}
          onChange={setSquare}
        />
        <div className="crop-dialog__side">
          <Field label={t("people.picture.size")}>
            <Slider
              min={100}
              max={Math.max(100, Math.min(MAX_ZOOM, Math.floor((largest / MIN_SIDE) * 100)))}
              step={5}
              value={Math.round((largest / square.size) * 100)}
              valueText={`${Math.round((largest / square.size) * 100)} %`}
              onChange={(zoom) =>
                setSquare(resizedSquare(sides, square, (largest / zoom) * 100, MIN_SIDE))
              }
            />
          </Field>
          <div className="crop-dialog__previews" aria-hidden="true">
            <span className="crop-dialog__caption">{t("people.picture.preview")}</span>
            <CropPreview {...shown} size="xlarge" />
            <CropPreview {...shown} size="large" />
            <CropPreview {...shown} size="small" />
          </div>
          <Hint id={keys}>{t("people.picture.keys")}</Hint>
        </div>
      </div>
    </FormDialog>
  );
}
