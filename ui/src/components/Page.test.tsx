import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Button } from "./Button";
import { Page, PageActions } from "./Page";

describe("Page", () => {
  it("shows its heading and lead, with the actions beside them", () => {
    render(
      <Page title="Dashboards" lead="All of them.">
        <PageActions>
          <Button>New</Button>
        </PageActions>
        <p>Content</p>
      </Page>,
    );
    const heading = screen.getByRole("heading", { name: "Dashboards", level: 1 });
    expect(heading.classList.contains("visually-hidden")).toBe(false);
    expect(heading.closest(".page__top")).not.toBeNull();
    expect(screen.getByText("All of them.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "New" }).closest(".page__actions")).not.toBeNull();
  });

  it("keeps one heading for screen readers when its name stands elsewhere", () => {
    const { container } = render(
      <Page title="Explore" titleHidden width="full">
        <p>Content</p>
      </Page>,
    );
    const headings = screen.getAllByRole("heading", { level: 1 });
    expect(headings.map((heading) => heading.textContent)).toEqual(["Explore"]);
    expect(headings[0]?.className).toBe("visually-hidden");
    expect(container.querySelector(".page__header")).toBeNull();
    // Nothing in the row, so it takes no room (components.css).
    expect(container.querySelector(".page__top--bare > .page__actions")?.childNodes.length).toBe(0);
  });

  it("still has a place for actions without a visible heading", () => {
    render(
      <Page title="Explore" titleHidden>
        <PageActions>
          <Button>New</Button>
        </PageActions>
      </Page>,
    );
    expect(screen.getByRole("button", { name: "New" }).closest(".page__top--bare")).not.toBeNull();
  });
});
