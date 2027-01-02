import { afterEach, describe, expect, it, vi } from "vitest";
import { copyText } from "./clipboard";
import * as toasts from "./toasts";

function clipboard(writeText: (() => Promise<void>) | undefined) {
  vi.stubGlobal("navigator", { clipboard: writeText === undefined ? undefined : { writeText } });
}

describe("copyText", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("says what it copied, or nothing where the button says it", async () => {
    const said = vi.spyOn(toasts, "showToast").mockImplementation(() => 0 as never);
    const failed = vi.spyOn(toasts, "showErrorToast").mockImplementation(() => 0 as never);
    clipboard(() => Promise.resolve());
    expect(await copyText("a", "Copied.", "Not copied.")).toBe(true);
    expect(said).toHaveBeenCalledWith({ message: "Copied." });
    expect(await copyText("a", undefined, "Not copied.")).toBe(true);
    expect(said).toHaveBeenCalledTimes(1);
    expect(failed).not.toHaveBeenCalled();
  });

  it("always says that it could not copy, refused or without a clipboard", async () => {
    const said = vi.spyOn(toasts, "showToast").mockImplementation(() => 0 as never);
    const failed = vi.spyOn(toasts, "showErrorToast").mockImplementation(() => 0 as never);
    clipboard(() => Promise.reject(new Error("denied")));
    expect(await copyText("a", "Copied.", "Not copied.")).toBe(false);
    clipboard(undefined);
    expect(await copyText("a", undefined, "Not copied.")).toBe(false);
    expect(failed.mock.calls).toEqual([["Not copied."], ["Not copied."]]);
    expect(said).not.toHaveBeenCalled();
  });
});
