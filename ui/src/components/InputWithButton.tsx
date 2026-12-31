import { useId } from "react";
import { controlId, Input, type InputProps, useFieldControl } from "./Field";
import { Icon, type IconName } from "./Icon";
import "./inputWithButton.css";

export interface InputWithButtonProps extends InputProps {
  /** The button's icon. */
  icon: IconName;
  /** The button's name ("Show password"). */
  buttonLabel: string;
  /** For a button that turns something on and off: its state. The name stays the same. */
  pressed?: boolean | undefined;
  /** The button was pressed, by pointer or keyboard. The focus stays on it. */
  onPress: () => void;
}

/**
 * A text input with one small action at its end, inside its frame (show the password, clear the
 * date): the text never runs under the button. Inside a `<Field>` the label names the input. A
 * disabled input takes its button along. `className` places the whole control. Room for more at
 * the end (a password manager's own icon) comes from `--input-button-room`.
 */
export function InputWithButton({
  icon,
  buttonLabel,
  pressed,
  onPress,
  className,
  id,
  standalone = false,
  disabled,
  ...rest
}: InputWithButtonProps) {
  const field = useFieldControl();
  const generated = useId();
  const own = id ?? generated;
  // In a field the input takes the field's id; the button points at the same one.
  const inputId = field === null || standalone ? own : controlId(field, id);
  return (
    <div
      className={className === undefined ? "input-with-button" : `input-with-button ${className}`}
    >
      <Input {...rest} id={inputId} standalone={standalone} disabled={disabled} />
      <button
        type="button"
        className="input-with-button__button"
        aria-controls={inputId}
        aria-label={buttonLabel}
        aria-pressed={pressed}
        disabled={disabled}
        onClick={onPress}
      >
        <Icon name={icon} />
      </button>
    </div>
  );
}
