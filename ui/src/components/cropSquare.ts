/** A square part of a picture, in the picture's own pixels; `x` and `y` are its top left corner. */
export interface CropSquare {
  x: number;
  y: number;
  size: number;
}

/** A picture's sides, in pixels. */
export interface PictureSides {
  width: number;
  height: number;
}

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

/** The largest square in the middle: what a picture starts with. */
export function middleSquare({ width, height }: PictureSides): CropSquare {
  const size = Math.min(width, height);
  return { x: Math.round((width - size) / 2), y: Math.round((height - size) / 2), size };
}

/** The square moved by so many pixels, inside the picture. */
export function movedSquare(
  sides: PictureSides,
  square: CropSquare,
  dx: number,
  dy: number,
): CropSquare {
  return {
    x: Math.round(clamp(square.x + dx, 0, sides.width - square.size)),
    y: Math.round(clamp(square.y + dy, 0, sides.height - square.size)),
    size: square.size,
  };
}

/** The square with another side around the same middle, inside the picture. */
export function resizedSquare(
  sides: PictureSides,
  square: CropSquare,
  size: number,
  smallest: number,
): CropSquare {
  const largest = Math.min(sides.width, sides.height);
  const next = Math.round(clamp(size, Math.min(smallest, largest), largest));
  const middle = { x: square.x + square.size / 2, y: square.y + square.size / 2 };
  return movedSquare(sides, { x: middle.x - next / 2, y: middle.y - next / 2, size: next }, 0, 0);
}
