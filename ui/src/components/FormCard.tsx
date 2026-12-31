import { type ReactNode, useId } from "react";
import { Card } from "./Card";
import { Form, type FormProps } from "./Form";
import "./formCard.css";
import "./settingRow.css";

export interface FormCardProps extends Omit<FormProps, "title" | "className"> {
  /** What the form sets up; it names the form too. */
  title: ReactNode;
  /** The level of its heading; `h3` when left out. */
  titleAs?: "h2" | "h3" | "h4";
  /** At the end of the title line: a badge with where the values come from. */
  headerEnd?: ReactNode;
  /**
   * What the last test or save said, or what is still to do, before the actions: a `Notice`, a
   * `FieldError` or a `Hint`. It is announced politely, so leave `role` off it.
   */
  result?: ReactNode;
  /** The buttons, quiet ones first, the submit last; left out where nothing can be saved. */
  actions?: ReactNode;
  /**
   * `rows` where the page's other cards are setting rows: the children are `SettingRow`s, with a
   * check box or a notice between them in a `FormLine`. Left out, the fields stand under each
   * other.
   */
  layout?: "fields" | "rows";
  /** `Field`s, `Checkbox`es and `RadioGroup`s; short pairs in a `FieldRow`. */
  children: ReactNode;
}

/**
 * Settings that depend on each other and are kept together with one Save (board
 * SettingsRedesign2, frame 7, D6): a card with its fields and, in the last line, its buttons,
 * which the rows that apply at once (`SettingCard`) do not have.
 */
export function FormCard({
  title,
  titleAs = "h3",
  headerEnd,
  result,
  actions,
  layout = "fields",
  children,
  ...form
}: FormCardProps) {
  const titleId = useId();
  return (
    <Form aria-labelledby={titleId} {...form}>
      {/* The form carries the name; the card inside is no landmark of its own. */}
      <Card
        title={<span id={titleId}>{title}</span>}
        titleAs={titleAs}
        headerEnd={headerEnd}
        aria-labelledby={undefined}
      >
        <div
          className={layout === "rows" ? "setting-rows setting-rows--card" : "form-card__fields"}
        >
          {children}
        </div>
        <div className="form-card__footer">
          <div className="form-card__result" aria-live="polite">
            {result}
          </div>
          {actions === undefined ? null : <div className="form-card__actions">{actions}</div>}
        </div>
      </Card>
    </Form>
  );
}

/** In a `FormCard` with `rows`: what is no setting row, such as a check box with its own label. */
export function FormLine({ children }: { children: ReactNode }) {
  return <div className="form-card__line">{children}</div>;
}

/**
 * Two short controls of a form side by side, under each other where there is no room: two
 * `Field`s, or inside one `Field` its control and a button.
 */
export function FieldRow({
  layout = "even",
  children,
}: {
  /** Equal widths, or the first takes the room the second leaves (a host and its port). */
  layout?: "even" | "lead" | undefined;
  children: ReactNode;
}) {
  return (
    <div className={layout === "lead" ? "field-row field-row--lead" : "field-row"}>{children}</div>
  );
}
