import { type ReactNode, useId } from "react";
import { RowFrame } from "./rows";

/** What a row's control carries: its name (the row's title), hint and error, and validity. */
export interface Labelled {
  "aria-labelledby": string;
  "aria-describedby"?: string;
  "aria-invalid"?: true;
}

/**
 * One setting as a row of the settings pages, for a value that is not a stored setting (a team's
 * name, the person's own name or language): the title names the control, the hint and an error
 * describe it, a note stands under the hint.
 */
export function LabelledRow({
  label,
  hint,
  note,
  error,
  children,
}: {
  label: string;
  hint?: string | undefined;
  note?: ReactNode;
  error: string | undefined;
  children: (labelled: Labelled) => ReactNode;
}) {
  const id = useId();
  const titleId = `${id}-title`;
  const errorId = `${id}-error`;
  const described = [
    hint === undefined ? null : `${titleId}-description`,
    error === undefined ? null : errorId,
  ].filter((part): part is string => part !== null);
  const labelled: Labelled = {
    "aria-labelledby": titleId,
    ...(described.length === 0 ? {} : { "aria-describedby": described.join(" ") }),
    ...(error === undefined ? {} : { "aria-invalid": true }),
  };
  return (
    <RowFrame
      id={id}
      title={label}
      titleId={titleId}
      description={hint ?? null}
      note={note}
      error={error}
      errorId={errorId}
      found={false}
    >
      {children(labelled)}
    </RowFrame>
  );
}
