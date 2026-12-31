import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Badge, BadgeButton, BadgeItem, BadgeList } from "./Badge";

describe("Badge", () => {
  it("is its word in a pill, in each tone", () => {
    render(
      <>
        <Badge>Dieser Browser</Badge>
        <Badge tone="quiet">3</Badge>
        <Badge tone="outlined">Aktiv</Badge>
        <Badge tone="danger">Feuert</Badge>
        <Badge tone="warning">Fehler</Badge>
      </>,
    );
    expect(screen.getByText("Dieser Browser").className).toBe("badge");
    expect(screen.getByText("3").className).toBe("badge badge--quiet");
    expect(screen.getByText("Aktiv").className).toBe("badge badge--outlined");
    expect(screen.getByText("Feuert").className).toBe("badge badge--danger");
    expect(screen.getByText("Fehler").className).toBe("badge badge--warning");
  });

  it("lists badges as a named list", () => {
    render(
      <BadgeList label="Rollen">
        <BadgeItem>Admin</BadgeItem>
        <BadgeItem tone="quiet">Bearbeiter</BadgeItem>
      </BadgeList>,
    );
    const list = screen.getByRole("list", { name: "Rollen" });
    expect(list.querySelectorAll("li")).toHaveLength(2);
  });
});

describe("BadgeButton", () => {
  it("is a button with its words, in each tone and with either target", () => {
    render(
      <>
        <BadgeButton>12</BadgeButton>
        <BadgeButton tone="danger" target="pad" aria-haspopup="dialog">
          Firing
        </BadgeButton>
        <BadgeButton tone="quiet" aria-label="OK">
          <i />
        </BadgeButton>
        <BadgeButton tone="outlined" target="control">
          From files
        </BadgeButton>
        <BadgeButton tone="warning" target="text" bare>
          As of 09:41
        </BadgeButton>
      </>,
    );
    const classOf = (name: string) => screen.getByRole("button", { name }).className;
    expect(classOf("12")).toBe("badge badge-button badge-button--line");
    expect(classOf("Firing")).toBe("badge badge-button badge--danger badge-button--pad target-pad");
    expect(classOf("OK")).toBe("badge badge-button badge--quiet badge-button--line");
    expect(classOf("From files")).toBe("badge badge-button badge--outlined badge-button--control");
    expect(classOf("As of 09:41")).toBe(
      "badge badge-button badge--warning badge-button--bare badge-button--text",
    );
    expect(screen.getByRole("button", { name: "Firing" }).getAttribute("aria-haspopup")).toBe(
      "dialog",
    );
  });

  it("answers a click, Enter and Space", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(<BadgeButton onClick={onClick}>12</BadgeButton>);
    await user.click(screen.getByRole("button", { name: "12" }));
    await user.keyboard("{Enter}");
    await user.keyboard(" ");
    expect(onClick).toHaveBeenCalledTimes(3);
  });
});
