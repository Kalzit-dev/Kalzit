import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Prose } from "./Prose";

const status = () => screen.getByRole("status").textContent;

describe("Prose", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("gives a mention a look that a name typed in bold cannot have", () => {
    const id = "0b7c1f3e-5a77-4a53-9d0e-1f2a3b4c5d6e";
    const { container } = render(
      <Prose text={`@[user:${id}] **@Jonas Brandt**`} mention={() => "Jonas Brandt"} />,
    );
    expect(container.querySelector("strong")?.textContent).toBe("@Jonas Brandt");
    expect(container.querySelectorAll(".md-mention")).toHaveLength(1);
    const css = readFileSync(resolve(import.meta.dirname, "markdown.css"), "utf8");
    expect(/\.md-mention \{[^}]*background: var\(--bg-active\)/.test(css)).toBe(true);
  });

  it("lets Tab reach code and a table by name while they are wider than the text", () => {
    const reports: (() => void)[] = [];
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          reports.push(callback);
        }
        observe() {}
        disconnect() {}
      },
    );
    const { container } = render(
      <Prose text={"```\nSELECT 1\n```\n\n| Hall | Rack |\n|---|---|\n| B | B2-06 |"} />,
    );
    expect(screen.queryByRole("group")).toBeNull();
    for (const box of container.querySelectorAll("pre, .md-table")) {
      Object.defineProperty(box, "scrollWidth", { configurable: true, value: 900 });
      Object.defineProperty(box, "clientWidth", { configurable: true, value: 300 });
    }
    act(() => {
      for (const report of reports) {
        report();
      }
    });
    expect(screen.getByRole("group", { name: "Code" }).tagName).toBe("PRE");
    expect(screen.getByRole("group", { name: "Code" }).tabIndex).toBe(0);
    const table = screen.getByRole("group", { name: "Table" });
    expect(table.tabIndex).toBe(0);
    expect(table.contains(screen.getByRole("table"))).toBe(true);
  });

  it("names who a person mentions, keeps their lines and opens links in a new tab", () => {
    const id = "0b7c1f3e-5a77-4a53-9d0e-1f2a3b4c5d6e";
    const { container } = render(
      <Prose
        text={`@[user:${id}] look\nat \`@[team:${id}]\`: [runbook](https://wiki.example/x) ![p](https://evil.example/p.png)`}
        mention={(kind) => (kind === "user" ? "**Eve** [x](https://evil.example)" : "Ops")}
      />,
    );
    // A name is text: it adds neither markup nor a link.
    expect(container.querySelector(".md-mention")?.textContent).toBe(
      "@**Eve** [x](https://evil.example)",
    );
    expect(container.querySelector("strong, img")).toBeNull();
    expect(container.querySelector("code")?.textContent).toBe("@Ops");
    expect(container.querySelectorAll("br")).toHaveLength(1);
    const link = screen.getByRole("link", { name: /^runbook ?\(opens in a new tab\)$/ });
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
  });

  it("leaves a mention as typed in text that is not from people", () => {
    const text = "@[user:0b7c1f3e-5a77-4a53-9d0e-1f2a3b4c5d6e] hi";
    const { container } = render(<Prose text={text} />);
    expect(container.textContent).toBe(text);
  });

  it("shows Markdown as elements and markup as the characters it is, never as HTML", () => {
    const { container } = render(
      <Prose
        text={[
          "**Hall B** is the warmest, see `B2-06`.",
          "",
          "- first",
          "- second",
          "",
          '<img src="https://evil.example/x.png" onerror="alert(1)"><script>alert(2)</script>',
          "",
          '<a href="https://evil.example/">here</a> <iframe src="//evil.example"></iframe>',
        ].join("\n")}
      />,
    );
    expect(screen.getByText("Hall B").tagName).toBe("STRONG");
    expect(screen.getByText("B2-06").tagName).toBe("CODE");
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(container.querySelector("img, script, iframe, a, [onerror]")).toBeNull();
    expect(screen.getByText(/<img src="https:\/\/evil\.example/)).toBeTruthy();
    expect(screen.getByText(/<iframe src=/)).toBeTruthy();
  });

  it("loads no picture and nothing else from an address in the text", () => {
    const { container } = render(
      <Prose
        text={
          "![chart](https://evil.example/p.png?d=secret) ![own](/api/x.png)\n\n[ref]: https://evil.example/r"
        }
      />,
    );
    expect(container.querySelector("img, picture, video, audio, object, embed, link")).toBeNull();
    expect(container.querySelector("[src], [srcset], [style]")).toBeNull();
    expect(container.textContent).toContain("chart (evil.example)");
  });

  it("keeps a link only inside this server; one that leaves it is text with its host", () => {
    render(
      <Prose
        text={[
          "[Report](https://evil.example/x?d=1)",
          "[Mail](mailto:a@evil.example)",
          "[Script](javascript:alert(1))",
          "[Data](data:text/html,x)",
          "[Slashes](//evil.example/y)",
          "[Backslash](/\\evil.example/z)",
          "[Start](/dashboards)",
        ].join(" and ")}
      />,
    );
    const links = screen.getAllByRole("link");
    expect(links.map((link) => link.getAttribute("href"))).toEqual(["/dashboards"]);
    expect(links[0]?.getAttribute("rel")).toBe("noopener noreferrer");
    expect(screen.getByText("(evil.example)")).toBeTruthy();
    expect(screen.getByText("(a@evil.example)")).toBeTruthy();
  });

  it("shows bars before the first word, then the text, and a word where motion is unwanted", () => {
    const { container, rerender } = render(<Prose text="" streaming />);
    expect(container.querySelector(".skeleton-group")).not.toBeNull();
    expect(container.querySelector(".prose__text")).toBeNull();
    rerender(<Prose text="Hall" streaming />);
    expect(container.querySelector(".skeleton-group")).toBeNull();
    expect(container.querySelector(".prose--streaming")).not.toBeNull();
    // The word is only for the eye (prose.css shows it); the text itself is announced.
    expect(screen.getByText("writing…").getAttribute("aria-hidden")).toBe("true");
    rerender(<Prose text="Hall B." />);
    expect(container.querySelector(".prose--streaming")).toBeNull();
    expect(screen.queryByText("writing…")).toBeNull();
    rerender(<Prose text="" />);
    expect(container.querySelector(".prose")?.childElementCount).toBe(0);
  });

  it("announces a text that arrives by sentence, never by token, and leaves code out", () => {
    const at = (text: string, streaming = true) => (
      <Prose text={text} streaming={streaming} announce="sentences" />
    );
    const { rerender } = render(at(""));
    expect(status()).toBe("");
    rerender(at("**Hall"));
    rerender(at("**Hall B** is"));
    expect(status()).toBe("");
    rerender(at("**Hall B** is warm. The"));
    expect(status()).toBe("Hall B is warm.");
    rerender(at("**Hall B** is warm. The query"));
    expect(status()).toBe("Hall B is warm.");
    const code = "**Hall B** is warm. The query: ```sql\nSELECT 1. FROM a\n```";
    rerender(at(code));
    expect(status()).toBe("The query:");
    rerender(at(`${code} It ran`, false));
    expect(status()).toBe("It ran");
  });

  it("does not read out a text that was there from the start, and nothing without being asked", () => {
    const { unmount } = render(<Prose text="Hall B is warm. Done." announce="sentences" />);
    expect(status()).toBe("");
    unmount();
    render(<Prose text="Hall B is warm. Done." streaming />);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("takes our own elements, and a quieter tone", () => {
    const { container } = render(
      <Prose muted>
        <p>Own words</p>
      </Prose>,
    );
    expect(screen.getByText("Own words").tagName).toBe("P");
    expect(container.querySelector(".prose")?.className).toBe("prose prose--muted");
  });
});
