import { Button } from "../../../../ui/src/components/Button";
import { showToast } from "../../../../ui/src/lib/toasts";
import { TOASTER_TEXT } from "./Toaster.spec";
import type { ExampleProps } from "./types";

/**
 * The page Toaster: a button shows the chosen kind of toast. The Toaster itself is already on the
 * example's page (ExampleRoot), as it is in the app shell.
 */
export default function ToasterExample({ locale, values }: ExampleProps) {
  const text = TOASTER_TEXT[locale];
  switch (values.kind) {
    case "undo":
      return (
        <Button
          variant="danger"
          onClick={() => showToast({ message: text.removed, undo: () => undefined })}
        >
          {text.remove}
        </Button>
      );
    case "error":
      return (
        <Button onClick={() => showToast({ message: text.failed, error: true })}>
          {text.fail}
        </Button>
      );
    default:
      return (
        <Button variant="primary" onClick={() => showToast({ message: text.saved })}>
          {text.save}
        </Button>
      );
  }
}
