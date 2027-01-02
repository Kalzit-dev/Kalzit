import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { FakeServer } from "../../../test/fakeServer";
import { sampleProvider } from "../../admin/sso/test/fakeSso";
import type { FakeAdminState } from "../../admin/test/fakeAdmin";
import { openAdmin, sent } from "../../admin/test/openAdmin";
import { pageMethod } from "../test/fakeSignInPage";
import { targetReads } from "./links";
import { TEXT_ROWS, textEdits, textsOf } from "./texts";

/** Verwaltung > Anmeldeseite (board SignIn09.dc.html, frames 2 to 9; docs/api/sign-in-page.md). */

const DEFAULTS: Record<string, unknown> = {
  "signin.backdrop": true,
  "signin.picture_focus": { x: 50, y: 50 },
  "signin.picture_dim": 30,
  "signin.scheme": "visitor",
  "signin.accent": "",
  "signin.form_side": "left",
  "signin.layout": "split",
  "signin.logo_size": "small",
  "signin.logo_position": "form",
  "signin.links": {},
  "signin.banner": {},
  "signin.texts": {},
  "signin.welcome": "",
  "signin.notice": "",
  "signin.organization": "",
  "signin.server_name": "",
  "signin.product_line": true,
};

async function open(
  hash = "",
  values: Record<string, unknown> = {},
  setupServer: (server: FakeServer) => void = () => undefined,
) {
  return openAdmin(`/admin/server/signin-page${hash}`, {
    isServerAdmin: true,
    setup: (admin: FakeAdminState) => {
      for (const [key, standard] of Object.entries(DEFAULTS)) {
        const setting = {
          key,
          scope: "server" as const,
          value: values[key] ?? standard,
          default: standard,
          source: key in values ? ("database" as const) : ("default" as const),
          editable: true,
          version: key in values ? 1 : 0,
          description: `The setting ${key}`,
          updatedAt: null,
          updatedBy: null,
        };
        const at = admin.serverSettings.findIndex((setting) => setting.key === key);
        admin.serverSettings.splice(
          at < 0 ? admin.serverSettings.length : at,
          at < 0 ? 0 : 1,
          setting,
        );
      }
    },
    setupServer,
  });
}

const row = (id: string) =>
  waitFor(() => {
    const element = document.getElementById(id);
    if (element === null) {
      throw new Error(`no row ${id}`);
    }
    return within(element);
  });

const stored = (admin: FakeAdminState, key: string) =>
  admin.serverSettings.find((setting) => setting.key === key)?.value;

describe("the settings of the sign-in page", () => {
  it("opens the group a link to a row leads to", async () => {
    await open("#signin.links");
    const tab = await screen.findByRole("tab", { name: "Content and links" });
    expect(tab.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText(/Everything here is visible to the public/)).toBeTruthy();
  });

  it("changes the layout at once, with undo, and blocks what does not go together", async () => {
    const { user, admin } = await open("#layout");
    const side = await row("signin.form_side");
    expect((side.getByRole("radio", { name: "Centered" }) as HTMLInputElement).disabled).toBe(true);
    expect(side.getByText(/does not go with “Split”/)).toBeTruthy();
    const layout = await row("signin.layout");
    await user.click(layout.getByRole("radio", { name: "Full screen" }));
    await waitFor(() => expect(stored(admin, "signin.layout")).toBe("full"));
    await user.click(await screen.findByRole("button", { name: "Undo" }));
    await waitFor(() => expect(stored(admin, "signin.layout")).toBe("split"));
  });

  it("says that a weak accent is applied, and offers a clearer tone for every kind of page", async () => {
    for (const scheme of ["light", "visitor"]) {
      const { user, admin, view } = await open("#signin.accent", {
        "signin.accent": "#7a8f3a",
        "signin.scheme": scheme,
      });
      const accent = await row("signin.accent");
      expect(accent.getByText(/the color is applied but hard to see/)).toBeTruthy();
      expect(accent.queryByText(/is not applied/)).toBeNull();
      await user.click(accent.getByRole("button", { name: /^Use #/ }));
      await waitFor(() => expect(stored(admin, "signin.accent")).not.toBe("#7a8f3a"));
      expect(stored(admin, "signin.accent")).toMatch(/^#[0-9a-f]{6}$/);
      view.unmount();
    }
  });

  it("turns the picture next to the form off at once, with undo", async () => {
    const { user, admin } = await open();
    const picture = await row("signin.backdrop");
    expect(
      picture.getByText(/The calcite crystal with a table, a document and a graph/),
    ).toBeTruthy();
    await user.click(picture.getByRole("switch", { name: "Picture next to the sign-in form" }));
    expect(await screen.findByText("“Picture next to the sign-in form” was saved.")).toBeTruthy();
    expect(stored(admin, "signin.backdrop")).toBe(false);
    await user.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(stored(admin, "signin.backdrop")).toBe(true));
  });

  it("saves a text again after someone else saved it first", async () => {
    const { user, admin } = await open("#content");
    const [name] = (await row("signin.server_name")).getAllByRole("textbox");
    if (name === undefined) throw new Error("no field");
    await user.type(name, "Betrieb");
    Object.assign(admin.serverSettings.find((s) => s.key === "signin.server_name") ?? {}, {
      value: "Werk",
      version: 4,
    });
    await user.tab();
    expect(await screen.findByText(/Someone else saved a newer version/)).toBeTruthy();
    // What was typed stays, and goes through now that the stored version was read again.
    expect(name).toHaveProperty("value", "Betrieb");
    await user.type(name, " Nord");
    await user.tab();
    await waitFor(() =>
      expect(JSON.stringify(stored(admin, "signin.texts"))).toContain("Betrieb Nord"),
    );
  });

  it("turns the line on the product off at once, with undo", async () => {
    const { user, admin } = await open("#content");
    const line = await row("signin.product_line");
    await user.click(line.getByRole("switch", { name: "Product line before sign-in" }));
    expect(await screen.findByText("“Product line before sign-in” was saved.")).toBeTruthy();
    expect(stored(admin, "signin.product_line")).toBe(false);
    await user.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(stored(admin, "signin.product_line")).toBe(true));
  });

  it("points out a missing imprint or privacy link, each on its own", async () => {
    const link = { target: "https://nordheim.example/x", shown: true };
    for (const [links, title] of [
      [{}, "No imprint and no privacy notice."],
      [{ imprint: link }, "No privacy notice."],
      [{ privacy: link }, "No imprint."],
    ] as const) {
      const { view } = await open("#content", { "signin.links": links });
      expect((await row("signin.links")).getByText(title)).toBeTruthy();
      view.unmount();
    }
    await open("#content", { "signin.links": { imprint: link, privacy: link } });
    expect((await row("signin.links")).queryByText(/usually needs both/)).toBeNull();
  });

  it("uploads a picture, then offers its focus point, and takes it back", async () => {
    const { user, server } = await open();
    const picture = await row("signin.picture");
    const input = await waitFor(() => {
      const field = document.querySelector<HTMLInputElement>('input[type="file"]');
      if (field === null) {
        throw new Error("no file field");
      }
      return field;
    });
    fireEvent.change(input, {
      target: { files: [new File(["<svg/>"], "harbor.svg", { type: "image/svg+xml" })] },
    });
    expect(await picture.findByText(/“harbor.svg” is not a PNG, JPEG or WebP/)).toBeTruthy();
    expect(sent(server, "PUT")).toEqual([]);
    fireEvent.change(input, {
      target: { files: [new File(["x"], "harbor.png", { type: "image/png" })] },
    });
    expect(await picture.findByText("harbor.png")).toBeTruthy();
    expect(await screen.findByRole("button", { name: /^Focus point/ })).toBeTruthy();
    await user.click(picture.getByRole("button", { name: "Remove picture" }));
    await waitFor(() => expect(server.areas.signInPage.pictures.current).toBeNull());
    expect(await picture.findByRole("button", { name: /Bring back/ })).toBeTruthy();
  });

  it("saves a text per language, and the text for all languages with it", async () => {
    const { user, admin } = await open("#content", { "signin.welcome": "Hallo zusammen" });
    const welcome = await row("signin.welcome");
    const german = welcome.getByRole("textbox", { name: "Deutsch" });
    const english = welcome.getByRole("textbox", { name: "English" });
    // Written by an older version: it counts for the server's default language.
    const values = [german, english].map((field) => (field as HTMLTextAreaElement).value);
    expect(values.toSorted()).toEqual(["", "Hallo zusammen"]);
    await user.clear(german);
    await user.type(german, "Moin");
    await user.clear(english);
    await user.type(english, "Hello");
    await user.tab();
    await waitFor(() =>
      expect(stored(admin, "signin.texts")).toMatchObject({
        welcome: { de: "Moin", en: "Hello" },
      }),
    );
    expect(["Moin", "Hello"]).toContain(stored(admin, "signin.welcome"));
  });

  it("asks for a target before a footer link shows, and refuses an unsafe one", async () => {
    const { user, admin } = await open("#content");
    const links = await row("signin.links");
    const show = links.getByRole("switch", { name: "Show Privacy" }) as HTMLInputElement;
    expect(show.disabled).toBe(true);
    await user.click(links.getByRole("button", { name: "Edit Privacy" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Edit Privacy" }));
    const address = dialog.getByRole("textbox", { name: "Address" });
    await user.type(address, "javascript:alert(1)");
    await user.click(dialog.getByRole("button", { name: "Save" }));
    expect(await dialog.findByText(/Enter an address with https/)).toBeTruthy();
    await user.clear(address);
    await user.type(address, "https://example.org/privacy");
    await user.click(dialog.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(stored(admin, "signin.links")).toMatchObject({
        privacy: { target: "https://example.org/privacy", shown: true },
      }),
    );
  });

  it("writes an own page and says that it is public", async () => {
    const { user, server } = await open("#content");
    const pages = await row("signin.pages");
    await user.click(pages.getByRole("button", { name: "Create text page" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Create text page" }));
    expect(dialog.getByText(/public as soon as you save it/)).toBeTruthy();
    const [title, text] = dialog.getAllByRole("textbox", { name: "Deutsch" });
    await user.type(title as HTMLElement, "Über uns");
    expect((dialog.getByRole("textbox", { name: "Address" }) as HTMLInputElement).value).toBe(
      "ueber-uns",
    );
    await user.type(text as HTMLElement, "Basalt GmbH");
    await user.click(dialog.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(server.areas.signInPage.pages).toMatchObject([
        { slug: "ueber-uns", title: { de: "Über uns", en: "" }, version: 1 },
      ]),
    );
  });

  it("wants an end for an announcement and clears it", async () => {
    const { user, admin } = await open("#content");
    const banner = await row("signin.banner");
    await user.click(banner.getByRole("button", { name: "Write announcement" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Announcement" }));
    await user.type(dialog.getByRole("textbox", { name: "English" }), "Maintenance");
    await user.click(dialog.getByRole("button", { name: "Save" }));
    expect(await dialog.findByText("Choose when the announcement ends.")).toBeTruthy();
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 16);
    fireEvent.change(dialog.getByLabelText(/Visible until/), { target: { value: tomorrow } });
    await user.click(dialog.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(stored(admin, "signin.banner")).toMatchObject({
        text: { de: "", en: "Maintenance" },
        kind: "note",
      }),
    );
    expect(await banner.findByText(/^Visible until/)).toBeTruthy();
    await user.click(banner.getByRole("button", { name: "Clear" }));
    expect(await banner.findByText("No announcement.")).toBeTruthy();
  });

  it("says when an announcement is over", async () => {
    await open("#content", {
      "signin.banner": { text: { de: "**Wartung** heute", en: "" }, kind: "warning", until: 1_000 },
    });
    const banner = await row("signin.banner");
    expect(await banner.findByText(/^Expired since/)).toBeTruthy();
    // Drawn as visitors see it, not with its marks.
    expect(banner.getByText("Wartung").tagName).toBe("STRONG");
  });

  it("orders, hides and brings back the methods, and never takes the last one", async () => {
    const { user, server } = await open("#methods", {}, (server) => {
      server.areas.signInPage.methods.methods.unshift(
        pageMethod({ id: "p1", slug: "corp", name: "Corp" }),
      );
    });
    const methods = await row("signin.methods");
    const names = () =>
      methods
        .getAllByRole("listitem")
        .map((item) => item.querySelector(".list__title")?.textContent);
    await waitFor(() => expect(names()[0]).toBe("CorpMain method"));
    expect(methods.getByText(/Hiding is no protection/)).toBeTruthy();
    await user.click(methods.getByRole("button", { name: "Move Corp down" }));
    await waitFor(() => expect(names()[1]).toContain("Corp"));
    await user.click(await screen.findByRole("button", { name: "Undo" }));
    await waitFor(() => expect(names()[0]).toContain("Corp"));
    expect(server.areas.signInPage.methods.arranged).toBe(false);

    await user.click(methods.getByRole("switch", { name: "Show Corp" }));
    expect(
      await methods.findByText("Not on the page · reached at /anmelden?weg=corp"),
    ).toBeTruthy();
    const form = await row("signin.password_form");
    await user.click(form.getByRole("radio", { name: "Only by link" }));
    expect(await methods.findByRole("alert")).toBeTruthy();
    expect(server.areas.signInPage.methods.passwordForm).toBe("collapsed");
  });

  it("shows the emergency address whatever is set", async () => {
    await open("#methods");
    expect(await screen.findByText(/\/anmelden\/lokal/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Copy address" })).toBeTruthy();
  });

  it("resets everything in one step and brings it back", async () => {
    const { user, admin, server } = await open("", { "signin.layout": "full" }, (server) => {
      server.areas.signInPage.methods.arranged = true;
      server.areas.signInPage.methods.version = 3;
    });
    await user.click(await screen.findByRole("button", { name: "Reset everything to default" }));
    expect(await screen.findByText(/back to its default/)).toBeTruthy();
    expect(stored(admin, "signin.layout")).toBe("split");
    expect(server.areas.signInPage.methods.arranged).toBe(false);
    await user.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(stored(admin, "signin.layout")).toBe("full"));
    await waitFor(() => expect(server.areas.signInPage.methods.arranged).toBe(true));
  });

  it("offers Undo for what was reset before a step failed", async () => {
    const { user, admin, server } = await open("", { "signin.layout": "full" }, (server) => {
      server.areas.signInPage.methods.arranged = true;
      server.areas.signInPage.methods.version = 3;
    });
    server.failNext("/api/admin/sign-in/methods", 500, "internal", "PUT");
    await user.click(await screen.findByRole("button", { name: "Reset everything to default" }));
    expect(await screen.findByText(/^Only partly reset\./)).toBeTruthy();
    expect(stored(admin, "signin.layout")).toBe("split");
    expect(server.areas.signInPage.methods.arranged).toBe(true);
    await user.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(stored(admin, "signin.layout")).toBe("full"));
  });
});

describe("the preview of the sign-in page", () => {
  it("shows the page out of reach of keyboard and screen reader, with a sentence", async () => {
    const { user, server } = await open();
    const preview = within(
      await screen.findByRole("region", { name: "Preview of the sign-in page" }),
    );
    expect(await preview.findByText(/^Form: Left\. Picture area: Split/)).toBeTruthy();
    const stage = document.querySelector(".signin-preview__stage") as HTMLElement;
    expect(stage.getAttribute("aria-hidden")).toBe("true");
    expect(stage.hasAttribute("inert")).toBe(true);
    await waitFor(() => expect(stage.querySelector(".access form")).toBeTruthy());

    // Another language and state are drawn here only; nothing is sent for them but texts.
    await user.click(preview.getByRole("radio", { name: "Deutsch" }));
    await waitFor(() =>
      expect(document.querySelector(".signin-preview__stage")?.textContent).toContain("Passwort"),
    );
    expect(document.documentElement.lang).toBe("en");
    expect(screen.getByRole("tab", { name: "Picture and colors" })).toBeTruthy();
    expect(server.calls.filter((call) => call.path.includes("/auth/login"))).toEqual([]);
  });

  it("shows the ways in and the password form as the page has them now", async () => {
    const { user, server } = await open("", {}, (server) => {
      server.areas.sso.providers = [sampleProvider()];
      server.areas.sso.passwordForm = "expanded";
    });
    const preview = within(
      await screen.findByRole("region", { name: "Preview of the sign-in page" }),
    );
    const stage = () => document.querySelector(".signin-preview__stage");
    const password = () => stage()?.querySelector('input[type="password"]') ?? null;
    await waitFor(() => expect(stage()?.textContent).toContain("Müller SSO"));
    expect(password()).not.toBeNull();

    // Changed on another page meanwhile: the answer of a moment ago is not enough.
    server.areas.sso.passwordForm = "collapsed";
    await user.click(preview.getByRole("radio", { name: "Deutsch" }));
    await waitFor(() => expect(stage()?.textContent).toContain("Mit Müller SSO anmelden"));
    await user.click(preview.getByRole("radio", { name: "English" }));
    await waitFor(() => expect(stage()?.textContent).toContain("Sign in with Müller SSO"));
    await waitFor(() => expect(password()).toBeNull());
  });
});

describe("the texts and targets", () => {
  const [welcome] = TEXT_ROWS;
  const setting = (value: unknown) => ({ value, source: "database" }) as never;

  it("takes a single text changed on its own for the default language", () => {
    const both = setting({ welcome: { de: "Hallo", en: "Hello" } });
    expect(textsOf(welcome, both, setting("Hello"), "de")).toEqual({ de: "Hallo", en: "Hello" });
    expect(textsOf(welcome, both, setting("Neu"), "de")).toEqual({ de: "Neu", en: "" });
  });

  it("writes the single text along, from the other language where the default has none", () => {
    const edits = textEdits(welcome, { de: "", en: "Hello" }, setting({}), setting(""), "de");
    expect(edits.map((edit) => ("value" in edit ? edit.value : null))).toEqual([
      { welcome: { de: "", en: "Hello" } },
      "Hello",
    ]);
  });

  it("takes websites, mail and paths, and nothing that runs", () => {
    for (const good of ["https://a.example/x", "mailto:a@b.example", "/seite/impressum"]) {
      expect(targetReads(good), good).toBe(true);
    }
    for (const bad of [
      "javascript:alert(1)",
      "data:text/html,x",
      "//evil.example",
      "https://user:pw@a.example",
      "example.org",
      "mailto:nobody",
    ]) {
      expect(targetReads(bad), bad).toBe(false);
    }
  });
});
