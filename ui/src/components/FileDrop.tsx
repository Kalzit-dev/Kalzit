import { type ReactNode, useId, useState } from "react";
import { Icon } from "./Icon";
import "./fileDrop.css";

export interface FileDropProps {
  /** The types the browser's picker offers, as the `accept` of a file input. */
  accept: string;
  /** The chosen or dropped file; a dropped one may be of any type, so the caller checks it. */
  onFile: (file: File) => void;
  /** What to drop or choose; with the hint it is the control's name. */
  label: ReactNode;
  /** The types and the size that are taken, or how to choose another file. */
  hint?: ReactNode;
  /** The file taken last, shown in place of the label. */
  file?: { name: string; detail?: ReactNode } | undefined;
  /** `large` for a page whose one task is the file. */
  size?: "medium" | "large";
  /** The icon in a tile and a taller target, for a card beside other content. */
  tile?: boolean;
  /** Takes no file now (an upload is running). */
  disabled?: boolean;
  /** Further classes for the place it sits in (layout only). */
  className?: string | undefined;
}

/**
 * A target to drop a file on, or to click or press to choose one. The whole box is the label of
 * a file input, which keeps the keyboard and is read out as what it is. One file at a time: of
 * several dropped ones the first is taken.
 */
export function FileDrop({
  accept,
  onFile,
  label,
  hint,
  file,
  size = "medium",
  tile = false,
  disabled = false,
  className,
}: FileDropProps) {
  const inputId = useId();
  const [over, setOver] = useState(false);
  const take = (files: FileList | null) => {
    const first = files?.[0];
    if (first !== undefined && !disabled) {
      onFile(first);
    }
  };
  const classes = [
    "file-drop",
    size === "large" ? "file-drop--large" : null,
    tile ? "file-drop--tile" : null,
    className ?? null,
  ]
    .filter((name) => name !== null)
    .join(" ");
  return (
    <label
      htmlFor={inputId}
      className={classes}
      data-over={over && !disabled ? "" : undefined}
      data-disabled={disabled ? "" : undefined}
      // Also while disabled: a file dropped here must not open in place of the page.
      onDragOver={(event) => {
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={(event) => {
        // Moving onto the icon or a text inside is no leaving.
        const next = event.relatedTarget;
        if (!(next instanceof Node && event.currentTarget.contains(next))) {
          setOver(false);
        }
      }}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        take(event.dataTransfer.files);
      }}
    >
      <span className="file-drop__icon">
        <Icon name="upload" />
      </span>
      {file === undefined ? (
        <span className="file-drop__label">{label}</span>
      ) : (
        <span className="file-drop__file">
          <strong>{file.name}</strong>
          {file.detail === undefined ? null : (
            <span className="file-drop__detail">{file.detail}</span>
          )}
        </span>
      )}
      {hint === undefined ? null : <span className="file-drop__hint">{hint}</span>}
      <input
        id={inputId}
        type="file"
        className="visually-hidden"
        accept={accept}
        disabled={disabled}
        onChange={(event) => {
          take(event.currentTarget.files);
          // Emptied, so the same file can be chosen again after it was corrected.
          event.currentTarget.value = "";
        }}
      />
    </label>
  );
}
