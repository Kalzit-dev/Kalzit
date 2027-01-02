import { showErrorToast, showToast } from "./toasts";

/**
 * The clipboard, where the browser offers it. Over plain HTTP (no secure context) and in some
 * embedded browsers `navigator.clipboard` is missing; a denied permission rejects. Both answer
 * false or null here instead of throwing, so the caller can say so.
 */

export async function writeClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard === undefined) {
      return false;
    }
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * Copies `text` and says what came of it in the app's notifications; answers whether it worked. A
 * button that shows by itself that it copied (its word changes) gives no `done`, but a copy that
 * fails is always said: the person would paste what was in the clipboard before.
 */
export async function copyText(
  text: string,
  done: string | undefined,
  failed: string,
): Promise<boolean> {
  const copied = await writeClipboard(text);
  if (!copied) {
    showErrorToast(failed);
  } else if (done !== undefined) {
    showToast({ message: done });
  }
  return copied;
}

export async function readClipboard(): Promise<string | null> {
  try {
    if (navigator.clipboard === undefined) {
      return null;
    }
    return await navigator.clipboard.readText();
  } catch {
    return null;
  }
}
