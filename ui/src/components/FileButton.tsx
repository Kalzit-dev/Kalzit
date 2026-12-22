import { useRef } from "react";
import { Button, type ButtonProps } from "./Button";

export interface FileButtonProps extends Omit<ButtonProps, "onClick" | "type"> {
  /** The types the browser's picker offers, as the `accept` of a file input. */
  accept: string;
  /** The chosen file. Choosing the same file again calls it again. */
  onFile: (file: File) => void;
}

/**
 * A button that opens the browser's file picker ("Datei wählen", "Logo ersetzen"), for a row or a
 * form; a large target that also takes a dropped file is `FileDrop`. The button is the control:
 * it has the name, the focus and the description, the file input behind it is not shown at all.
 * `accept` is no check: the picker can be switched to all files, so the caller looks at the file.
 */
export function FileButton({ accept, onFile, children, ...rest }: FileButtonProps) {
  const input = useRef<HTMLInputElement>(null);
  const off = rest["aria-disabled"] === true || rest["aria-disabled"] === "true";
  return (
    <>
      <input
        ref={input}
        type="file"
        accept={accept}
        hidden
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          // Emptied, so the same file can be chosen again after it was corrected.
          event.currentTarget.value = "";
          if (file !== undefined) {
            onFile(file);
          }
        }}
      />
      <Button
        {...rest}
        onClick={() => {
          if (!off) {
            input.current?.click();
          }
        }}
      >
        {children}
      </Button>
    </>
  );
}
