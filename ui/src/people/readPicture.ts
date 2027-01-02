import { type CropSquare, middleSquare, type PictureSides } from "../components/cropSquare";

/** The sides a picture may have (docs/api/profiles.md, "Reasons"), as the server checks them. */
export const MIN_SIDE = 64;
const MAX_SIDE = 10_000;
const MAX_PIXELS = 40_000_000;

/** What the file picker offers. */
export const PICTURE_TYPES = "image/png,image/jpeg,image/webp";

/** A chosen file, ready to choose a part of. */
export interface ChosenPicture {
  file: File;
  /** An object URL of the file; whoever holds the picture revokes it. */
  url: string;
  sides: PictureSides;
  square: CropSquare;
}

/** Why a file cannot be a profile picture: the reasons the server gives for the same. */
export type PictureProblem =
  | { reason: "pictures.format" | "pictures.unreadable" }
  | { reason: "pictures.too_large"; size: number }
  | { reason: "pictures.pixels" }
  | { reason: "pictures.dimensions" };

/**
 * Opens a chosen file as far as the browser can judge it, so a file that cannot work says so at
 * once. The server checks everything again.
 */
export async function readPicture(
  file: File,
  maxBytes: number,
): Promise<ChosenPicture | PictureProblem> {
  if (!PICTURE_TYPES.split(",").includes(file.type)) {
    return { reason: "pictures.format" };
  }
  if (file.size > maxBytes) {
    return { reason: "pictures.too_large", size: file.size };
  }
  const url = URL.createObjectURL(file);
  const image = new Image();
  image.src = url;
  let problem: PictureProblem;
  try {
    await image.decode();
    // As the browser turns it by its Exif data, which is how the server counts too.
    const sides = { width: image.naturalWidth, height: image.naturalHeight };
    if (sides.width * sides.height > MAX_PIXELS) {
      problem = { reason: "pictures.pixels" };
    } else if (
      Math.min(sides.width, sides.height) < MIN_SIDE ||
      Math.max(sides.width, sides.height) > MAX_SIDE
    ) {
      problem = { reason: "pictures.dimensions" };
    } else {
      return { file, url, sides, square: middleSquare(sides) };
    }
  } catch {
    problem = { reason: "pictures.unreadable" };
  }
  URL.revokeObjectURL(url);
  return problem;
}
