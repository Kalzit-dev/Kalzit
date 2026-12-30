import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type ReactNode, useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { Button } from "../../../components/Button";
import { loadAllPieces } from "../../../components/LazyPiece";
import { en } from "../../../i18n/catalogs";
import type { MessageKey } from "../../../i18n/i18n";
import { QueryEditorFrame } from "./EditorShell";
import { QueryEditor } from "./QueryEditor";

vi.mock("../api", async (original) => ({
  ...(await original<typeof import("../api")>()),
  schemaQuery: (orgId: string, id: string) => ({
    queryKey: ["schema", orgId, id],
    queryFn: async () => ({ kind: "none" }),
  }),
}));

await loadAllPieces();

const t = (key: MessageKey) => en[key];
const macros = () => screen.queryByRole("button", { name: t("datasources.editor.macros") });
const help = () => screen.queryByRole("button", { name: t("datasources.editor.help") });

function Editor({ kind, start }: { kind: string; start: unknown }) {
  const [query, setQuery] = useState(start);
  return (
    <QueryEditor
      orgId="org"
      datasource={{ id: "ds", kind }}
      query={query}
      onChange={setQuery}
      onSaveTemplate={() => undefined}
    />
  );
}

function show(kind: string, start: unknown, frame?: (editor: ReactNode) => ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const editor = <Editor kind={kind} start={start} />;
  return render(
    <QueryClientProvider client={client}>
      {frame === undefined ? editor : frame(editor)}
    </QueryClientProvider>,
  );
}

const inFrame = (editor: ReactNode) => <QueryEditorFrame>{editor}</QueryEditorFrame>;

const KINDS: readonly [string, unknown][] = [
  ["postgres", { sql: "SELECT 1" }],
  ["prometheus", { expr: "up" }],
  ["loki", { logql: '{app="web"}' }],
  ["influxdb", { flux: "from(bucket: 1)" }],
  ["neo4j", { cypher: "MATCH (n) RETURN n" }],
  ["graphite", { target: "a.b" }],
  ["redis", { command: "PING" }],
  ["mongodb", { collection: "orders", pipeline: "[]" }],
  ["zabbix", { key: "agent.ping" }],
];

describe("the query editors on a page without a frame", () => {
  it.each(KINDS)("%s keeps its hint and its macros under the editor", (kind, query) => {
    const { container } = show(kind, query);
    expect(container.querySelector(".editor-frame")).toBeNull();
    expect(help()).toBeNull();
    expect(macros()).toBeNull();
    expect(container.querySelector(".field__hint, .hint")).not.toBeNull();
  });
});

describe("the query editors in a frame", () => {
  it.each(KINDS)("%s has one frame, its state and its help in the foot", (kind, query) => {
    const { container } = show(kind, query, inFrame);
    expect(container.querySelectorAll(".editor-frame")).toHaveLength(1);
    expect(screen.getByText(t("datasources.editor.readOnly"))).toBeTruthy();
    expect(help()).not.toBeNull();
    expect(container.querySelector("details.query-editor__help")).toBeNull();
  });

  it("describes the text by the help", () => {
    show("postgres", { sql: "SELECT 1" }, inFrame);
    const id = screen.getByRole("textbox").getAttribute("aria-describedby") ?? "";
    expect(document.getElementById(id)?.textContent).toContain(t("datasources.editor.sqlHint"));
    expect(help()?.getAttribute("aria-describedby")).toBe(id);
  });

  it("opens the macros over the page, and Escape gives the focus back", async () => {
    const user = userEvent.setup();
    show("postgres", { sql: "SELECT 1" }, inFrame);
    await user.click(macros() as HTMLElement);
    const box = screen.getByRole("dialog", { name: t("datasources.editor.macros") });
    expect(box.textContent).toContain("$__timeFilter");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(macros());
  });

  it("has the page's buttons in the head and what they open under it", () => {
    const { container } = show("postgres", { sql: "SELECT 1" }, (editor) => (
      <QueryEditorFrame headEnd={<Button>Explain</Button>} assist={<p>Answer</p>}>
        {editor}
      </QueryEditorFrame>
    ));
    const head = container.querySelector(".editor-frame__head");
    expect(head?.contains(screen.getByRole("button", { name: "Explain" }))).toBe(true);
    expect(container.querySelector(".editor-frame__assist")?.textContent).toBe("Answer");
  });

  it("has no empty strip where the page has nothing to show under the head", () => {
    const { container } = show("postgres", { sql: "SELECT 1" }, (editor) => (
      <QueryEditorFrame headEnd={<Button>Explain</Button>} assist={false}>
        {editor}
      </QueryEditorFrame>
    ));
    expect(container.querySelector(".editor-frame__head")).not.toBeNull();
    expect(container.querySelector(".editor-frame__assist")).toBeNull();
  });

  it("switches a graph source between pattern and text in the head, and keeps the focus", async () => {
    const user = userEvent.setup();
    show("neo4j", { cypher: "" }, inFrame);
    const text = screen.getByRole("radio", { name: "Cypher" });
    expect(text.getAttribute("aria-checked")).toBe("true");
    text.focus();
    await user.keyboard("{ArrowLeft}");
    const pattern = await screen.findByRole("radio", {
      name: t("datasources.editor.pattern.pattern"),
      checked: true,
    });
    expect(document.activeElement).toBe(pattern);
    expect(screen.getByRole("button", { name: t("datasources.editor.saveTemplate") })).toBeTruthy();
    await user.keyboard("{ArrowRight}");
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("radio", { name: "Cypher", checked: true }),
      ),
    );
  });
});
