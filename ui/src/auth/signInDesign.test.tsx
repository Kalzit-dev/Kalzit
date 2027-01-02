import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { legalTarget } from "../appearance/LegalLinks";
import { LimitedMarkdown } from "../appearance/LimitedMarkdown";
import { applyLook, DEFAULT_LOOK } from "../appearance/look";
import { STANDARD_DESIGN, signInDesignFrom } from "../appearance/signInDesign";
import { sampleProvider } from "../features/admin/sso/test/fakeSso";
import { installFakeServer } from "../test/fakeServer";
import { renderApp } from "../test/renderApp";
import { SIGN_IN_SCHEME_CACHE_KEY, setTheme, showSignInScheme } from "../theme/theme";

/** The freely designed sign-in page (board SignIn09.dc.html, docs/api/sign-in-page.md). */

type Server = ReturnType<typeof installFakeServer>;

function design(server: Server, values: Record<string, unknown>) {
  server.state.branding = {
    ...server.state.branding,
    signIn: { ...(server.state.branding.signIn as Record<string, unknown>), ...values },
  };
}

const PICTURE = { contentType: "image/jpeg", sha256: "ab".repeat(32), x: 70, y: 35, dim: 40 };
const page = () => document.querySelector(".access") as HTMLElement;
const shownForm = () => screen.findByRole("form", { name: "Sign in" });

afterEach(() => {
  act(() => {
    showSignInScheme(null, false);
    setTheme("system");
  });
  window.localStorage.clear();
});

describe("the layout of the pages before sign-in", () => {
  it("is the standard page without a choice", async () => {
    installFakeServer();
    renderApp("/login");
    await shownForm();
    expect(page().className).toBe("access access--split access--left");
    expect(document.querySelector(".access__top .access__brand--small")).toBeTruthy();
    expect(document.querySelector(".access-photo")).toBeNull();
    expect(screen.queryByRole("navigation", { name: "Legal" })).toBeNull();
  });

  it("puts the form on a card over the admin's picture, with the notice in the column", async () => {
    const server = installFakeServer();
    design(server, {
      layout: "full",
      formSide: "center",
      picture: PICTURE,
      logoSize: "large",
      notice: "**New here?** Ask your team.",
    });
    renderApp("/login");
    const form = await shownForm();
    expect(page().className).toBe("access access--full access--center access--photo");
    const photo = document.querySelector(".access-photo") as HTMLElement;
    expect(photo.getAttribute("aria-hidden")).toBe("true");
    expect(photo.style.getPropertyValue("--access-photo-x")).toBe("70%");
    expect(photo.style.getPropertyValue("--access-photo-veil")).toBe("40%");
    expect(photo.querySelector("img")?.getAttribute("src")).toBe(
      "/api/branding/sign-in-picture?v=abababababababab",
    );
    // Kalzit's own drawing and its line stay away from the organization's picture.
    expect(document.querySelector(".access-bd, .access__say")).toBeNull();
    const column = screen.getByRole("main");
    expect(column.querySelector(".access__brand--column.access__brand--large")).toBeTruthy();
    expect(document.querySelector(".access__top .access__brand")).toBeNull();
    const notice = within(column).getByRole("note");
    expect(notice.textContent).toContain("New here?");
    expect(notice.compareDocumentPosition(form) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Taken away or replaced since the page asked: the plain surface, never a broken picture.
    fireEvent.error(photo.querySelector("img") as HTMLImageElement);
    expect(document.querySelector(".access-photo")).toBeNull();
    expect(document.contains(form)).toBe(true);
  });

  it("shows no panel where the admin wants none", async () => {
    const server = installFakeServer();
    design(server, { layout: "none", formSide: "right", picture: PICTURE });
    renderApp("/login");
    await shownForm();
    expect(page().className).toBe("access access--none access--right");
    expect(document.querySelector(".access__panel, .access-photo")).toBeNull();
  });

  it("keeps the emergency sign-in in the standard look, with the footer's links", async () => {
    const server = installFakeServer();
    design(server, {
      layout: "full",
      picture: PICTURE,
      accent: "#e0a14a",
      scheme: "dark",
      banner: { text: "Maintenance on Saturday", kind: "warning" },
      links: [{ kind: "imprint", label: "", target: "https://nordheim.example/imprint" }],
    });
    renderApp("/anmelden/lokal");
    await screen.findByLabelText("Email address");
    await waitFor(() => expect(screen.getByRole("link", { name: "Imprint" })).toBeTruthy());
    expect(page().className).toBe("access access--split access--left");
    expect(document.querySelector(".access-photo")).toBeNull();
    expect(screen.queryByText("Maintenance on Saturday")).toBeNull();
    expect(document.documentElement.dataset.theme).toBe("system");
    expect(document.documentElement.dataset.accent).toBe("copper");
  });

  it("falls back to the standard for values it does not know", () => {
    expect(
      signInDesignFrom({ layout: "spiral", formSide: 3, scheme: null, links: [{ kind: "x" }, 4] }),
    ).toEqual(STANDARD_DESIGN);
    expect(signInDesignFrom({ layout: "split", formSide: "center" }).formSide).toBe("left");
  });
});

describe("the colors of the pages before sign-in", () => {
  it("is always dark where the admin says so, and leaves high contrast to the visitor", async () => {
    const server = installFakeServer();
    design(server, { scheme: "dark" });
    const { user } = renderApp("/login");
    await shownForm();
    const root = document.documentElement;
    await waitFor(() => expect(root.dataset.theme).toBe("dark"));
    // Seen on the next visit from the first frame; the visitor's own choice is untouched.
    expect(window.localStorage.getItem(SIGN_IN_SCHEME_CACHE_KEY)).toBe("dark");
    expect(window.localStorage.getItem("kalzit.theme")).toBeNull();
    await user.click(screen.getByRole("button", { name: /^Theme:/ }));
    const names = screen.getAllByRole("menuitemradio").map((entry) => entry.textContent);
    expect(names).toEqual(["Dark", "High contrast"]);
    await user.click(screen.getByRole("menuitemradio", { name: "High contrast" }));
    expect(root.dataset.theme).toBe("contrast");
    await user.click(screen.getByRole("button", { name: /^Theme:/ }));
    await user.click(screen.getByRole("menuitemradio", { name: "Dark" }));
    expect(root.dataset.theme).toBe("dark");
  });

  it("applies the accent of these pages without remembering it for the app", async () => {
    const server = installFakeServer();
    design(server, { accent: "teal" });
    renderApp("/login");
    await shownForm();
    await waitFor(() => expect(document.documentElement.dataset.accent).toBe("teal"));
    expect(window.localStorage.getItem("kalzit.look") ?? "").not.toContain("teal");
  });

  it("takes an accent that reads on the one side the page shows", () => {
    const element = document.createElement("div");
    const look = { ...DEFAULT_LOOK, accent: "#f4e27a" };
    applyLook(element, look);
    expect(element.dataset.accent).toBe("copper");
    applyLook(element, look, "dark");
    expect([element.dataset.accent, element.dataset.accentOn]).toEqual(["custom", "dark"]);
    applyLook(element, look, "light");
    expect(element.dataset.accent).toBe("copper");
  });
});

describe("the announcement and the footer", () => {
  it("stands above the sign-in page only", async () => {
    const server = installFakeServer();
    design(server, { banner: { text: "**Maintenance** on Saturday", kind: "warning" } });
    const { app } = renderApp("/login");
    await shownForm();
    const banner = screen.getByRole("region", { name: "Announcement" });
    expect(banner.querySelector("strong")?.textContent).toBe("Maintenance");
    expect(within(banner).queryByRole("button")).toBeNull();
    await act(() => app.router.navigate({ to: "/reset-password" }));
    await screen.findByRole("heading", { level: 1, name: /password/i });
    expect(screen.queryByRole("region", { name: "Announcement" })).toBeNull();
  });

  it("opens websites in a new window that learns nothing, and own pages here", async () => {
    const server = installFakeServer();
    design(server, {
      links: [
        { kind: "imprint", label: "", target: "/seite/imprint" },
        { kind: "privacy", label: "", target: "https://nordheim.example/privacy" },
        { kind: "support", label: "", target: "mailto:help@nordheim.example" },
        { kind: "own", label: "House rules", target: "/seite/rules" },
        { kind: "own", label: "Bad", target: "javascript:alert(1)" },
      ],
    });
    renderApp("/login");
    await shownForm();
    const links = within(screen.getByRole("navigation", { name: "Legal" })).getAllByRole("link");
    expect(links.map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["Imprint", "/seite/imprint"],
      ["Privacy", "https://nordheim.example/privacy"],
      ["Support", "mailto:help@nordheim.example"],
      ["House rules", "/seite/rules"],
    ]);
    expect(links.map((link) => link.getAttribute("rel"))).toEqual([
      null,
      "noopener noreferrer",
      null,
      null,
    ]);
  });

  it("follows no target that leaves for another scheme or host unseen", () => {
    for (const bad of [
      "javascript:alert(1)",
      "data:text/html,x",
      "//evil.example",
      "/\\evil",
      "",
    ]) {
      expect(legalTarget(bad), bad).toBeNull();
    }
    expect(legalTarget("/seite/../admin")).toBeNull();
    expect(legalTarget("/docs")).toEqual({ kind: "path", href: "/docs" });
  });
});

describe("own text pages", () => {
  it("shows the text in the layout of the sign-in page, with the way back", async () => {
    const server = installFakeServer();
    server.state.signedIn = false;
    design(server, { layout: "none" });
    server.state.pages.imprint = {
      slug: "imprint",
      title: "Imprint",
      text: "# Address\n\nNordheim <b>GmbH</b>\n\n- Phone\n- Mail",
    };
    renderApp("/seite/imprint");
    expect(await screen.findByRole("heading", { level: 1, name: "Imprint" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: "Address" })).toBeTruthy();
    expect(screen.getByText("Nordheim <b>GmbH</b>")).toBeTruthy();
    expect(screen.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "Phone",
      "Mail",
    ]);
    expect(page().className).toContain("access--none");
    expect(screen.getByRole("link", { name: "Back to sign-in" }).getAttribute("href")).toBe(
      "/login",
    );
    await waitFor(() => expect(document.title).toBe("Imprint – Kalzit"));
  });

  it("does not find a page that is not there", async () => {
    installFakeServer();
    renderApp("/seite/nothing");
    expect(await screen.findByRole("heading", { level: 1, name: "Page not found" })).toBeTruthy();
  });

  it("leads from the address without a page to the sign-in", async () => {
    installFakeServer();
    const { location } = renderApp("/seite");
    expect(await screen.findByRole("heading", { level: 1, name: "Sign in" })).toBeTruthy();
    expect(location().pathname).toBe("/login");
  });

  it("marks lists everywhere and headings only on own pages", () => {
    const { container } = render(<LimitedMarkdown text={"# One\n1. a\n2. *b*\n- c\nend"} />);
    expect(container.innerHTML).toBe(
      "<div><p># One</p><ol><li>a</li><li><em>b</em></li></ol><ul><li>c</li></ul><p>end</p></div>",
    );
  });

  it("reads the marks around a link and inside its text", () => {
    const html = (text: string) => {
      const { container, unmount } = render(<LimitedMarkdown text={text} />);
      const line = container.querySelector("p")?.innerHTML;
      unmount();
      return line;
    };
    const link = (text: string, href = "https://status.test/a*b") =>
      `<a href="${href}" rel="noopener noreferrer" target="_blank">${text}</a>`;
    expect(html("**[Status](https://status.test/a*b)**")).toBe(
      `<strong>${link("Status")}</strong>`,
    );
    expect(html("*[Status](https://status.test/a*b)*")).toBe(`<em>${link("Status")}</em>`);
    expect(html("***[Status](https://status.test/a*b)***")).toBe(
      `<em><strong>${link("Status")}</strong></em>`,
    );
    expect(html("See **our [Status](https://status.test/a*b) page**, *now*.")).toBe(
      `See <strong>our ${link("Status")} page</strong>, <em>now</em>.`,
    );
    expect(html("[**Status** of *all*](https://status.test/a*b)")).toBe(
      link("<strong>Status</strong> of <em>all</em>"),
    );
    // Marks that do not belong together across a link's edge stay as typed.
    expect(html("**a [b** c](mailto:it@status.test)")).toBe(
      `**a ${link("b** c", "mailto:it@status.test")}`,
    );
  });

  it("makes no link of another scheme, with marks around it or not", () => {
    const { container } = render(
      <LimitedMarkdown text={"**[a](javascript:alert(1))** [*b*](data:text/html,x) <b>c</b>"} />,
    );
    expect(container.querySelector("a")).toBeNull();
    expect(container.querySelector("b")).toBeNull();
    expect(container.textContent).toBe("[a](javascript:alert(1)) [*b*](data:text/html,x) <b>c</b>");
  });
});

describe("the ways to sign in, in the admin's order", () => {
  function arranged(
    server: Server,
    publicMethods: { kind: string; slug?: string; label: string }[],
  ) {
    server.areas.sso.providers = [
      sampleProvider(),
      sampleProvider({ id: "p2", slug: "partner", name: "Partner" }),
    ];
    server.areas.sso.publicMethods = publicMethods;
  }

  it("shows them in that order with their labels; the first is the main button", async () => {
    const server = installFakeServer();
    arranged(server, [
      { kind: "password", label: "With your password" },
      { kind: "provider", slug: "partner", label: "Partners this way" },
      { kind: "provider", slug: "mueller-sso", label: "" },
    ]);
    const { user } = renderApp("/login");
    const form = await shownForm();
    const names = () =>
      [...form.querySelectorAll(".access__sso > *")].map((button) => button.textContent);
    expect(names()).toEqual(["With your password", "Partners this way", "Sign in with Müller SSO"]);
    const password = screen.getByRole("button", { name: "With your password" });
    expect(password.className).toContain("button--primary");
    expect(screen.getByRole("link", { name: "Partners this way" }).className).not.toContain(
      "button--primary",
    );
    // Open, the form stands at its place, before the others.
    await user.click(password);
    const email = await screen.findByLabelText("Email address");
    const partner = screen.getByRole("link", { name: "Partners this way" });
    expect(email.compareDocumentPosition(partner) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sign in" }).className).toContain("button--primary");
  });

  it("asks for a way that is not on the page by its address", async () => {
    const server = installFakeServer();
    renderApp("/anmelden?weg=partner");
    await shownForm();
    const asked = server.calls.filter((call) => call.path.startsWith("/api/auth/providers"));
    expect(asked.length).toBeGreaterThan(0);
    expect(asked.every((call) => call.path.endsWith("lang=en&way=partner"))).toBe(true);
  });
});
