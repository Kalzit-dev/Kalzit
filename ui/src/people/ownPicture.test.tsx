import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as client from "../api/client";
import { openAdmin } from "../features/admin/test/openAdmin";
import * as api from "./api";
import { readPicture } from "./readPicture";

const NONE: api.OwnPicture = {
  enabled: true,
  picture: null,
  origin: null,
  removedAt: null,
  maxBytes: 5 * 1024 * 1024,
  maxUploadsPerHour: 10,
  uploadsLeft: 10,
};
const MINE: api.OwnPicture = { ...NONE, picture: "v1", origin: "own" };

/** A picture of these sides, as the browser would open it. */
function pictureOf(width: number, height: number) {
  vi.stubGlobal(
    "Image",
    class {
      src = "";
      naturalWidth = width;
      naturalHeight = height;
      decode = () => Promise.resolve();
    },
  );
}

const file = (type = "image/png", size = 10) => new File([new Uint8Array(size)], "me", { type });

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => "blob:me");
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function openCard(own: api.OwnPicture) {
  vi.spyOn(api, "fetchOwnPicture").mockResolvedValue(own);
  const opened = await openAdmin("/account/profile");
  const card = await screen.findByRole("region", { name: "Profile picture" });
  return { ...opened, card };
}

async function choose(card: HTMLElement, chosen: File) {
  const input = card.querySelector<HTMLInputElement>('input[type="file"]');
  Object.defineProperty(input, "files", { value: [chosen], configurable: true });
  input?.dispatchEvent(new Event("change", { bubbles: true }));
}

describe("the own picture", () => {
  it("is uploaded with the chosen part, and Undo removes it again", async () => {
    pictureOf(400, 200);
    const upload = vi.spyOn(api, "uploadPicture").mockResolvedValue(MINE);
    const remove = vi.spyOn(api, "removePicture").mockResolvedValue(NONE);
    const { user, card } = await openCard(NONE);
    await within(card).findByRole("button", { name: "Upload picture" });
    expect(within(card).queryByRole("button", { name: "Remove" })).toBeNull();

    const chosen = file();
    await choose(card, chosen);
    const dialog = await screen.findByRole("dialog", { name: "Choose the part that shows" });
    within(dialog).getByRole("application", { name: "Part that shows" }).focus();
    await user.keyboard("{ArrowRight}");
    await user.click(within(dialog).getByRole("button", { name: "Save picture" }));
    await waitFor(() => expect(upload).toHaveBeenCalledWith(chosen, { x: 104, y: 0, size: 200 }));
    expect(await screen.findByText("Picture saved.")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(card.querySelector(".avatar img")?.getAttribute("src")).toContain("size=256&v=v1");

    await user.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(remove).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(card.querySelector(".avatar img")).toBeNull());
  });

  it("says before the last upload that the picture of now cannot come back, and offers no Undo", async () => {
    pictureOf(400, 200);
    vi.spyOn(client, "fetchOwnFile").mockResolvedValue(new Blob());
    vi.spyOn(api, "uploadPicture").mockResolvedValue({ ...MINE, picture: "v2", uploadsLeft: 0 });
    const { user, card } = await openCard({ ...MINE, uploadsLeft: 1 });
    expect(await within(card).findByText(/You can upload one more picture for now/)).toBeTruthy();
    await choose(card, file());
    const dialog = await screen.findByRole("dialog", { name: "Choose the part that shows" });
    await user.click(within(dialog).getByRole("button", { name: "Save picture" }));
    expect(await screen.findByText("Picture saved.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
    expect(
      within(card).getByText(/uploaded 10 pictures in an hour.*cannot come back/),
    ).toBeTruthy();
  });

  it("says before removing that it is final while no upload is left", async () => {
    vi.spyOn(client, "fetchOwnFile").mockResolvedValue(new Blob());
    const remove = vi.spyOn(api, "removePicture").mockResolvedValue({ ...NONE, uploadsLeft: 0 });
    const { user, card } = await openCard({ ...MINE, uploadsLeft: 0 });
    expect(
      await within(card).findByText(/If you remove yours now, it cannot come back/),
    ).toBeTruthy();
    await user.click(within(card).getByRole("button", { name: "Remove" }));
    expect(await screen.findByText("Picture removed.")).toBeTruthy();
    expect(remove).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
    expect(within(card).queryByText(/cannot come back/)).toBeNull();
  });

  it("offers Undo while an upload is left for it", async () => {
    vi.spyOn(client, "fetchOwnFile").mockResolvedValue(new Blob());
    vi.spyOn(api, "removePicture").mockResolvedValue({ ...NONE, uploadsLeft: 1 });
    const upload = vi.spyOn(api, "uploadPicture").mockResolvedValue({ ...MINE, uploadsLeft: 0 });
    const { user, card } = await openCard({ ...MINE, uploadsLeft: 2 });
    await user.click(await within(card).findByRole("button", { name: "Remove" }));
    await user.click(await screen.findByRole("button", { name: "Undo" }));
    await waitFor(() => expect(upload).toHaveBeenCalledTimes(1));
  });

  it("says why a file cannot be used, without asking the server", async () => {
    const upload = vi.spyOn(api, "uploadPicture");
    const { card } = await openCard(NONE);
    await within(card).findByRole("button", { name: "Upload picture" });
    await choose(card, file("image/gif"));
    expect(await within(card).findByText(/This format does not work/)).toBeTruthy();
    await choose(card, file("image/png", 6 * 1024 * 1024));
    expect(await within(card).findByText(/At most 5 MB; yours has 6 MB/)).toBeTruthy();
    expect(upload).not.toHaveBeenCalled();
  });

  it("shows only the initials and a sentence while pictures are off", async () => {
    const { card } = await openCard({ ...MINE, enabled: false });
    expect(await within(card).findByText(/Profile pictures are off on this server/)).toBeTruthy();
    expect(within(card).queryByRole("button")).toBeNull();
    expect(card.querySelector(".avatar img")).toBeNull();
  });

  it("says where a picture came from, or that an administrator removed it", async () => {
    const { card } = await openCard({ ...MINE, origin: "provider" });
    expect(await within(card).findByText(/comes from your sign-in service/)).toBeTruthy();
    expect(within(card).queryByRole("button", { name: "Remove" })).toBeNull();
  });

  it("says when an administrator removed it", async () => {
    const { card } = await openCard({ ...NONE, removedAt: Date.UTC(2026, 11, 30) });
    expect(await within(card).findByText(/An administrator removed your picture on/)).toBeTruthy();
  });
});

describe("readPicture", () => {
  it("starts with the largest part in the middle", async () => {
    pictureOf(300, 100);
    expect(await readPicture(file(), 100)).toMatchObject({
      sides: { width: 300, height: 100 },
      square: { x: 100, y: 0, size: 100 },
    });
  });

  it.each([
    [32, 400, "pictures.dimensions"],
    [9000, 9000, "pictures.pixels"],
    [20_000, 100, "pictures.dimensions"],
  ])("refuses %d by %d pixels and lets go of the file", async (width, height, reason) => {
    pictureOf(width, height);
    expect(await readPicture(file(), 100)).toEqual({ reason });
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:me");
  });
});
