import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { Badge } from "./Badge";
import { Button } from "./Button";
import { List, Row, useRowKeys } from "./List";

function Sessions({ names }: { names: string[] }) {
  const keys = useRowKeys(names.length);
  return (
    <List label="Sitzungen" {...keys.listProps}>
      {names.map((name, index) => (
        <Row
          key={name}
          {...keys.rowProps(index)}
          title={name}
          meta="Zuletzt aktiv heute"
          actions={<Button size="small">Abmelden</Button>}
        />
      ))}
    </List>
  );
}

describe("List and Row", () => {
  it("is a named list of records with title, meta and actions", () => {
    render(<Sessions names={["Firefox", "Chrome"]} />);
    const list = screen.getByRole("list", { name: "Sitzungen" });
    const rows = screen.getAllByRole("listitem");
    expect(list.className).toBe("list");
    expect(rows).toHaveLength(2);
    expect(rows[0]?.className).toBe("list__row");
    expect(rows[0]?.querySelector(".list__title")?.textContent).toBe("Firefox");
    expect(rows[0]?.querySelector(".list__meta")?.textContent).toBe("Zuletzt aktiv heute");
    expect(rows[0]?.querySelector(".list__actions button")?.textContent).toBe("Abmelden");
  });

  it("opens what else a record holds with the row itself", async () => {
    const user = userEvent.setup();
    render(
      <List label="Protokoll">
        <Row title="Team angelegt" meta="Ada" detail="Heute" more="team t1" />
        <Row title="Angemeldet" />
      </List>,
    );
    const [first, second] = screen.getAllByRole("listitem");
    const fold = first?.querySelector("details");
    expect(fold?.open).toBe(false);
    expect(fold?.querySelector("summary")?.textContent).toBe("Team angelegtAdaHeute");
    await user.click(screen.getByText("Ada"));
    expect(fold?.open).toBe(true);
    expect(fold?.querySelector(".list__more")?.textContent).toBe("team t1");
    expect(second?.querySelector("details")).toBeNull();
  });

  it("puts one row in the tab order and moves with the arrow keys, Home and End", async () => {
    const user = userEvent.setup();
    render(<Sessions names={["A", "B", "C"]} />);
    const rows = screen.getAllByRole("listitem");
    expect(rows.map((row) => row.tabIndex)).toEqual([0, -1, -1]);
    await user.tab();
    expect(document.activeElement).toBe(rows[0]);
    await user.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(rows[1]);
    await user.keyboard("{End}");
    expect(document.activeElement).toBe(rows[2]);
    await user.keyboard("{Home}");
    expect(document.activeElement).toBe(rows[0]);
    await user.keyboard("{ArrowUp}");
    expect(document.activeElement).toBe(rows[0]);
    // The row that had focus last is the one Tab comes back to.
    await user.keyboard("{ArrowDown}");
    expect(rows.map((row) => row.tabIndex)).toEqual([-1, 0, -1]);
  });

  it("takes the hover tint only when the row is a link or button as a whole", () => {
    render(
      <List>
        <Row title="Eintrag" />
        <Row title="Verwaltung" interactive />
        <Row title="Gefunden" found density="comfortable" />
      </List>,
    );
    const [record, link, found] = screen.getAllByRole("listitem");
    expect(record?.className).toBe("list__row");
    expect(link?.className).toBe("list__row list__row--interactive");
    expect(found?.className).toBe("list__row list__row--comfortable list__row--found");
  });

  it("renders a heading as the title where rows are the sections of a card", () => {
    render(
      <List flush>
        <Row title="Passkeys" titleAs="h4" leading={<Badge>2</Badge>}>
          <p>Weitere Angaben</p>
        </Row>
      </List>,
    );
    expect(screen.getByRole("heading", { level: 4, name: "Passkeys" })).toBeTruthy();
    expect(screen.getByRole("list").className).toBe("list list--flush");
    expect(screen.getByText("Weitere Angaben")).toBeTruthy();
  });

  it("is a compact entry whose title link and actions stay separate controls", () => {
    render(
      <List>
        <Row
          entry
          title={<a href="/teams/t1">Analyse</a>}
          meta="12 Mitglieder · Team-Admin: Grace Hopper"
          actions={<Button>Entfernen</Button>}
        />
        <Row entry title="Betrieb" meta={<Badge>Neu</Badge>} />
      </List>,
    );
    const [entry, other] = screen.getAllByRole("listitem");
    expect(entry?.className).toBe("list__row list__row--entry");
    expect(screen.getByRole("link", { name: "Analyse" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Entfernen" })).toBeTruthy();
    expect(screen.getByText("12 Mitglieder · Team-Admin: Grace Hopper").className).toBe(
      "list__meta",
    );
    expect(other?.querySelector(".list__meta .badge")).not.toBeNull();
  });

  it("keeps each of its facts whole, the dot with the one after it", () => {
    render(
      <List>
        <Row
          title="Ada"
          facts={[
            { text: "Kein zweiter Faktor", strong: true },
            "ada@example.com",
            { text: "heute", node: <time dateTime="2026-12-30">heute</time> },
          ]}
        />
      </List>,
    );
    const row = screen.getByRole("listitem");
    expect(row.querySelector(".list__meta")?.textContent).toBe(
      "Kein zweiter Faktor · ada@example.com · heute",
    );
    const facts = [...row.querySelectorAll(".list__fact")];
    expect(facts.map((fact) => fact.textContent)).toEqual([
      "Kein zweiter Faktor",
      " · ada@example.com",
      " · heute",
    ]);
    expect(facts.map((fact) => fact.classList.contains("list__fact--strong"))).toEqual([
      true,
      false,
      false,
    ]);
    expect(row.querySelector("time")).not.toBeNull();
  });

  it("draws two facts that say the same", () => {
    render(
      <List>
        <Row title="Rolle geändert" facts={["Ada", "Ada"]} />
      </List>,
    );
    // React's warning about equal keys would fail the test (src/test/console.ts).
    const facts = screen.getByRole("listitem").querySelector(".list__meta");
    expect(facts?.textContent).toBe("Ada · Ada");
  });
});
