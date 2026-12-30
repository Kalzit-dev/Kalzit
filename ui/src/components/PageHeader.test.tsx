import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { Button } from "./Button";
import { Page, PageActions } from "./Page";
import { PageHeader } from "./PageHeader";

describe("PageHeader", () => {
  it("is a heading with one sentence and the handbook link at its end", () => {
    render(
      <PageHeader
        title="Provisioning"
        titleId="title"
        lead="What comes from files."
        help={<a href="/handbook/provisioning">In the handbook</a>}
      />,
    );
    const heading = screen.getByRole("heading", { level: 1, name: "Provisioning" });
    expect(heading.id).toBe("title");
    const link = screen.getByRole("link", { name: "In the handbook" });
    // Part of the lead's sentence, not a button beside the title.
    expect(link.closest("p")?.textContent).toBe("What comes from files. In the handbook");
    expect(link.className).toBe("");
    expect(document.querySelector('[data-layout-part="actions"]')).toBeNull();
  });

  it("holds the main action and puts the rest into a menu before it", async () => {
    const onExport = vi.fn();
    render(
      <PageHeader
        title="Members"
        action={<Button variant="primary">Invite</Button>}
        menu={[{ key: "export", label: "Export", onSelect: onExport }]}
      />,
    );
    const names = screen.getAllByRole("button").map((button) => button.textContent);
    expect(names.at(-1)).toBe("Invite");
    const more = screen.getByRole("button", { name: "More actions" });
    more.focus();
    await userEvent.keyboard("{Enter}");
    await userEvent.click(screen.getByRole("menuitem", { name: "Export" }));
    expect(onExport).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(more);
  });

  it("shows no menu without entries and no empty paragraph without a lead", () => {
    const { container } = render(<PageHeader title="Teams" menu={[]} />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(container.querySelector("p")).toBeNull();
  });

  it("keeps the way back over the title", () => {
    const { container } = render(<PageHeader title="Ops" back={<a href="/teams">Teams</a>} />);
    const back = screen.getByRole("link", { name: "Teams" });
    const heading = screen.getByRole("heading", { level: 1 });
    expect(back.compareDocumentPosition(heading)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(container.querySelector(".page__top")?.contains(back)).toBe(false);
  });
});

describe("Page", () => {
  it("takes the content's actions next to its own", () => {
    render(
      <Page
        title="Reports"
        action={<Button variant="primary">New report</Button>}
        menu={[{ key: "trash", label: "Trash", onSelect: () => undefined }]}
      >
        <PageActions>
          <Button>Refresh</Button>
        </PageActions>
      </Page>,
    );
    const actions = document.querySelector<HTMLElement>('[data-layout-part="actions"]');
    expect(actions).not.toBeNull();
    const buttons = within(actions as HTMLElement).getAllByRole("button");
    expect(buttons.map((b) => b.getAttribute("aria-label") ?? b.textContent)).toEqual([
      "More actions",
      "Refresh",
      "New report",
    ]);
  });

  it("puts the content's actions into the header without any of its own", () => {
    render(
      <Page title="Reports" lead="All reports.">
        <PageActions>
          <Button>Refresh</Button>
        </PageActions>
      </Page>,
    );
    const actions = document.querySelector<HTMLElement>(".page__actions");
    expect(actions?.contains(screen.getByRole("button", { name: "Refresh" }))).toBe(true);
    expect(screen.getByText("All reports.").className).toBe("page__lead");
  });

  it("keeps the content's actions when a menu or an action comes later", () => {
    const page = (action?: ReactNode) => (
      <Page title="Reports" action={action}>
        <PageActions>
          <Button>Refresh</Button>
        </PageActions>
      </Page>
    );
    const { rerender } = render(page());
    const refresh = screen.getByRole("button", { name: "Refresh" });
    refresh.focus();
    rerender(page(<Button variant="primary">New report</Button>));
    expect(screen.getByRole("button", { name: "Refresh" })).toBe(refresh);
    expect(document.activeElement).toBe(refresh);
    rerender(page());
    expect(screen.getByRole("button", { name: "Refresh" })).toBe(refresh);
  });
});
