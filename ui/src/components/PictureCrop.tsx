import { type KeyboardEvent, type PointerEvent, useLayoutEffect, useRef } from "react";
import { type CropSquare, movedSquare, type PictureSides, resizedSquare } from "./cropSquare";
import "./pictureCrop.css";

/** An arrow key moves the part by this share of its side; with Shift by five times as much. */
const MOVE = 0.02;
/** Page Up and Page Down change the side by this factor. */
const ZOOM = 1.1;

/** Lays the picture so that the square fills the box around it, whatever size the box has. */
function Laid({ src, sides, square }: CroppedProps) {
  const ref = useRef<HTMLImageElement>(null);
  const { x, y, size } = square;
  useLayoutEffect(() => {
    const share = (pixels: number) => `${(pixels / size) * 100}%`;
    const style = ref.current?.style;
    style?.setProperty("width", share(sides.width));
    style?.setProperty("height", share(sides.height));
    style?.setProperty("left", share(-x));
    style?.setProperty("top", share(-y));
  }, [sides.width, sides.height, x, y, size]);
  return <img ref={ref} className="picture-crop__picture" src={src} alt="" draggable={false} />;
}

interface CroppedProps {
  /** The address of the picture, such as the object URL of a chosen file. */
  src: string;
  /** The picture's sides in pixels, as it is shown (`naturalWidth`, `naturalHeight`). */
  sides: PictureSides;
  /** The chosen part (`middleSquare` to begin with). */
  square: CropSquare;
}

export interface PictureCropProps extends CroppedProps {
  /** Called with the new part while it is dragged, and for each key. */
  onChange: (square: CropSquare) => void;
  /** The shortest side the part may have, in pixels of the picture. */
  smallest: number;
  /** What the area is called ("Ausschnitt"). */
  label: string;
  /** The id of a text that says which keys work. */
  describedBy?: string | undefined;
}

/**
 * The round part of a picture that is kept: the picture moves under a fixed circle, dragged with
 * the pointer or moved with the arrow keys; Page Up and Page Down make it larger and smaller, as a `Slider`
 * beside it does (`resizedSquare`). What will show is what is inside the circle.
 */
export function PictureCrop({
  src,
  sides,
  square,
  onChange,
  smallest,
  label,
  describedBy,
}: PictureCropProps) {
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }
    const step = square.size * MOVE * (event.shiftKey ? 5 : 1);
    let next: CropSquare;
    if (event.key === "ArrowLeft") next = movedSquare(sides, square, -step, 0);
    else if (event.key === "ArrowRight") next = movedSquare(sides, square, step, 0);
    else if (event.key === "ArrowUp") next = movedSquare(sides, square, 0, -step);
    else if (event.key === "ArrowDown") next = movedSquare(sides, square, 0, step);
    else if (event.key === "PageUp")
      next = resizedSquare(sides, square, square.size / ZOOM, smallest);
    else if (event.key === "PageDown")
      next = resizedSquare(sides, square, square.size * ZOOM, smallest);
    else return;
    event.preventDefault();
    onChange(next);
  }

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) {
      return;
    }
    const stage = event.currentTarget;
    stage.setPointerCapture(event.pointerId);
    const from = { x: event.clientX, y: event.clientY };
    const perPixel = square.size / stage.getBoundingClientRect().width;
    const onMove = (move: globalThis.PointerEvent) => {
      if (move.pointerId === event.pointerId) {
        // The picture follows the pointer, so the part moves the other way.
        const dx = (from.x - move.clientX) * perPixel;
        const dy = (from.y - move.clientY) * perPixel;
        onChange(movedSquare(sides, square, dx, dy));
      }
    };
    const onUp = (up: globalThis.PointerEvent) => {
      if (up.pointerId === event.pointerId) {
        stage.removeEventListener("pointermove", onMove);
        stage.removeEventListener("pointerup", onUp);
        stage.removeEventListener("pointercancel", onUp);
      }
    };
    stage.addEventListener("pointermove", onMove);
    stage.addEventListener("pointerup", onUp);
    stage.addEventListener("pointercancel", onUp);
  }

  return (
    <div
      className="picture-crop"
      role="application"
      aria-label={label}
      aria-describedby={describedBy}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: the arrow keys move the part
      tabIndex={0}
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
    >
      <Laid src={src} sides={sides} square={square} />
      <span className="picture-crop__outside" aria-hidden="true" />
    </div>
  );
}

export interface CropPreviewProps extends CroppedProps {
  /** The sizes of an `Avatar`. */
  size: "small" | "large" | "xlarge";
}

/** The chosen part as an avatar will show it: decoration beside a `PictureCrop`. */
export function CropPreview({ src, sides, square, size }: CropPreviewProps) {
  return (
    <span className={`crop-preview crop-preview--${size}`} aria-hidden="true">
      <Laid src={src} sides={sides} square={square} />
    </span>
  );
}
