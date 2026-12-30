import { type ReactNode, type Ref, useEffect, useId, useState } from "react";
import { useI18n } from "../i18n/i18n";
import { controlId, FieldError, useFieldControl } from "./Field";
import { Icon } from "./Icon";
import "./fileDrop.css";

export interface FileDropProps {
  /** The types the browser's picker offers, as the `accept` of a file input; no check. */
  accept: string;
  /** The chosen or dropped file; it may be of any type and size, so the caller checks it. */
  onFile: (file: File) => void;
  /** What to drop or choose; with the hint it is the control's name. */
  label: ReactNode;
  /** The types and the size that are taken, or how to choose another file. */
  hint?: ReactNode;
  /** Why the file was refused (its type, its size), under the box and read with the control. */
  error?: ReactNode;
  /** The file taken last, shown in place of the label. */
  file?: { name: string; detail?: ReactNode } | undefined;
  /** `large` for a page whose one task is the file. */
  size?: "medium" | "large";
  /** The icon in a tile and a taller target, for a card beside other content. */
  tile?: boolean;
  /** The file is on its way: takes no other one now, but keeps the focus. */
  busy?: boolean;
  /** Takes no file at all (not allowed, not possible here). */
  disabled?: boolean;
  /** The file input's id; inside a `Field` it is the field's. */
  id?: string | undefined;
  /** Further classes for the place it sits in (layout only). */
  className?: string | undefined;
  /** The file input, to bring the focus back to it. */
  ref?: Ref<HTMLInputElement> | undefined;
}

/**
 * While a drop target is on the page, a file dropped beside it does nothing; the browser would
 * open it in place of the page. A drop some other part takes is left alone.
 */
function ignoreStrayFile(event: DragEvent) {
  if (!event.defaultPrevented && event.dataTransfer?.types.includes("Files") === true) {
    event.preventDefault();
    event.dataTransfer.dropEffect = "none";
  }
}

/**
 * A target to drop a file on, or to click or press to choose one. The whole box is the label of
 * a file input, which keeps the keyboard and is read out as what it is. One file at a time:
 * several dropped ones are refused with a word, none of them is taken.
 */
export function FileDrop({
  accept,
  onFile,
  label,
  hint,
  error,
  file,
  size = "medium",
  tile = false,
  busy = false,
  disabled = false,
  id,
  className,
  ref,
}: FileDropProps) {
  const { t } = useI18n();
  const generated = useId();
  const field = useFieldControl();
  const inputId = controlId(field, id) ?? generated;
  const errorId = `${generated}-error`;
  const [over, setOver] = useState(false);
  const [several, setSeveral] = useState(false);
  const off = disabled || busy;

  useEffect(() => {
    window.addEventListener("dragover", ignoreStrayFile);
    window.addEventListener("drop", ignoreStrayFile);
    return () => {
      window.removeEventListener("dragover", ignoreStrayFile);
      window.removeEventListener("drop", ignoreStrayFile);
    };
  }, []);

  const take = (files: FileList | null) => {
    const first = files?.[0];
    if (first === undefined || off) {
      return;
    }
    const many = (files?.length ?? 0) > 1;
    setSeveral(many);
    if (!many) {
      onFile(first);
    }
  };
  const given = error !== undefined && error !== null && error !== false;
  const problem = several ? t("common.fileDrop.one") : given ? error : undefined;
  const classes = [
    "file-drop",
    size === "large" ? "file-drop--large" : null,
    tile ? "file-drop--tile" : null,
    className ?? null,
  ]
    .filter((name) => name !== null)
    .join(" ");
  return (
    <div className={classes}>
      <label
        htmlFor={inputId}
        className="file-drop__box"
        data-over={over && !off ? "" : undefined}
        data-disabled={off ? "" : undefined}
        // Also while it takes none: a file dropped here must not open in place of the page.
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
          {/* Busy, it turns, as the icon of a loading button. */}
          {busy ? <Icon name="refresh" className="icon--busy" /> : <Icon name="upload" />}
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
          {...field}
          ref={ref}
          id={inputId}
          type="file"
          className="visually-hidden"
          accept={accept}
          disabled={disabled}
          aria-disabled={busy ? true : undefined}
          aria-invalid={problem === undefined ? field?.["aria-invalid"] : true}
          aria-describedby={
            [problem === undefined ? null : errorId, field?.["aria-describedby"]]
              .filter(Boolean)
              .join(" ") || undefined
          }
          onClick={(event) => {
            // Busy: no picker opens, by click or key; the focus stays here.
            if (busy) {
              event.preventDefault();
            }
          }}
          onChange={(event) => {
            take(event.currentTarget.files);
            // Emptied, so the same file can be chosen again after it was corrected.
            event.currentTarget.value = "";
          }}
        />
      </label>
      {problem === undefined ? null : <FieldError id={errorId}>{problem}</FieldError>}
    </div>
  );
}
