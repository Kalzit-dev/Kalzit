import { oneOf, WORDS } from "./options";
import type { ExampleSpec } from "./types";

export const PICTURE_CROP_TEXT = {
  en: {
    label: "Visible part",
    size: "Size",
    keys: "Drag the picture, or use the arrow keys. Page Up and Page Down change the size.",
  },
  de: {
    label: "Ausschnitt",
    size: "Größe",
    keys: "Zieh das Bild oder nimm die Pfeiltasten. Bild auf und Bild ab ändern die Größe.",
  },
};

export const spec: ExampleSpec = {
  height: 400,
  options: [
    oneOf(
      "kind",
      WORDS.kind,
      ["alone", "the area", "die Fläche"],
      ["previews", "with previews", "mit Vorschau"],
    ),
  ],
  imports: { PictureCrop: ["PictureCrop", "CropPreview"] },
  code: (values, locale) =>
    [
      `<PictureCrop src={url} sides={sides} square={square} smallest={64} label="${PICTURE_CROP_TEXT[locale].label}" describedBy={keysId} onChange={setSquare} />`,
      ...(values.kind === "previews"
        ? ['<CropPreview src={url} sides={sides} square={square} size="large" />']
        : []),
    ].join("\n"),
};
