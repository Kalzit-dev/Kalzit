import { QueryClient, QueryClientProvider, queryOptions } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadAllPieces } from "../../../components/LazyPiece";
import { SHOP_SCHEMA, t } from "../../graphPatterns/test/fixtures";

const api = vi.hoisted(() => ({ parse: vi.fn(), compile: vi.fn() }));

vi.mock("../../graphPatterns/api", () => ({
  GRAPH_PATTERNS_KEY: "graphPatterns",
  graphSchemaQuery: (orgId: string, id: string) =>
    queryOptions({
      queryKey: ["graphPatterns", orgId, "schema", id],
      queryFn: async () => SHOP_SCHEMA,
    }),
  parsePattern: api.parse,
  compilePattern: api.compile,
  fetchGraphSchema: vi.fn(),
  countInSchema: vi.fn(),
  fetchPlan: vi.fn(),
  fetchChoices: vi.fn(),
}));

const { GraphModes } = await import("./GraphModes");
const { QueryEditorFrame, TextEditorShell } = await import("./EditorShell");

// The builder, the mode notes and "Was der Baukasten kann" are lazy pieces that import the pattern
// builder with its texts (GraphModes.tsx). Loaded here, before the tests, as renderApp does for
// the app (src/components/LazyPiece.tsx): drawn inside a test, the note's first mount waited on a
// cold import of the builder, and under load that ran past the one second of `findByText`.
await loadAllPieces();

function renderModes(query: unknown, onChange = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const text =
    typeof query === "object" && query !== null && "cypher" in query
      ? String((query as { cypher: string }).cypher)
      : "";
  render(
    <QueryClientProvider client={client}>
      <GraphModes
        orgId="org"
        datasource={{ id: "ds", kind: "neo4j" }}
        query={query}
        onChange={onChange}
        language="Cypher"
        text={text}
        textQuery={(cypher) => ({ cypher })}
        drawable
      >
        <p>text editor</p>
      </GraphModes>
    </QueryClientProvider>,
  );
  return onChange;
}

/** The editor in a frame, with the page's own field after it. */
function FramedEditor() {
  const [query, setQuery] = useState<unknown>({ pattern: { nodes: [{ id: "k" }] } });
  const { cypher = "" } = query as { cypher?: string };
  return (
    <>
      <QueryEditorFrame>
        <GraphModes
          orgId="org"
          datasource={{ id: "ds", kind: "neo4j" }}
          query={query}
          onChange={setQuery}
          language="Cypher"
          text={cypher}
          textQuery={(text) => ({ cypher: text })}
          drawable
        >
          <TextEditorShell>
            <p>text editor</p>
          </TextEditorShell>
        </GraphModes>
      </QueryEditorFrame>
      <input aria-label="Elsewhere" />
    </>
  );
}

/** Draws the framed editor; what it returns writes the text, as late as a test wants. */
function renderFramed() {
  let write: (compiled: object) => void = () => undefined;
  api.compile.mockReturnValue(
    new Promise((resolve) => {
      write = resolve;
    }),
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <FramedEditor />
    </QueryClientProvider>,
  );
  return () => write({ text: "MATCH (k) RETURN k", parameters: {}, limit: 500 });
}

const mode = () => screen.getByRole("radiogroup", { name: t("datasources.editor.pattern.mode") });

beforeEach(() => {
  api.parse.mockReset();
  api.compile.mockReset();
});

/** The editor over a text someone goes on writing. */
function WrittenEditor() {
  const [query, setQuery] = useState<unknown>({ cypher: "MATCH (k:Kunde) RETURN k" });
  const { cypher = "" } = query as { cypher?: string };
  return (
    <GraphModes
      orgId="org"
      datasource={{ id: "ds", kind: "neo4j" }}
      query={query}
      onChange={setQuery}
      language="Cypher"
      text={cypher}
      textQuery={(text) => ({ cypher: text })}
      drawable
    >
      <textarea
        aria-label="Text"
        value={cypher}
        onChange={(event) => setQuery({ cypher: event.currentTarget.value })}
      />
    </GraphModes>
  );
}

describe("the two forms of a graph query", () => {
  it("keeps what was typed while the text was read back into a pattern", async () => {
    let answer: (parsed: object) => void = () => undefined;
    api.parse.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <WrittenEditor />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: t("datasources.editor.pattern.open") }));
    await waitFor(() => expect(api.parse).toHaveBeenCalledTimes(1));
    const typed = "MATCH (p:Produkt) WHERE p.preis > 5 RETURN p";
    fireEvent.change(screen.getByRole("textbox", { name: "Text" }), { target: { value: typed } });
    await act(async () =>
      answer({ representable: true, pattern: { nodes: [{ id: "k", labels: ["Kunde"] }] } }),
    );
    expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Text" }).value).toBe(typed);
  });

  it("opens the empty builder from an empty text", () => {
    const onChange = renderModes({ cypher: "" });
    expect(screen.getByText("text editor")).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: t("datasources.editor.pattern.pattern") }));
    expect(onChange).toHaveBeenCalledWith({ pattern: { nodes: [] } });
    expect(mode()).toBeTruthy();
  });

  it("reads a text back into a pattern when it can be drawn", async () => {
    const pattern = { nodes: [{ id: "k", labels: ["Kunde"] }] };
    api.parse.mockResolvedValue({ representable: true, pattern });
    const onChange = renderModes({ cypher: "MATCH (k:Kunde) RETURN k" });
    fireEvent.click(screen.getByRole("button", { name: t("datasources.editor.pattern.open") }));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith({ pattern }));
    expect(api.parse).toHaveBeenCalledWith("org", "ds", "MATCH (k:Kunde) RETURN k", {});
  });

  it("says why a text cannot be drawn and leaves it as it is", async () => {
    api.parse.mockResolvedValue({
      representable: false,
      reason: "pattern.not_representable",
      params: { part: "WITH" },
      message: "not representable as a pattern: WITH",
    });
    const onChange = renderModes({ cypher: "MATCH (k) WITH k RETURN k" });
    fireEvent.click(screen.getByRole("button", { name: t("datasources.editor.pattern.open") }));
    expect(
      await screen.findByText(t("datasources.reason.pattern.not_representable", { part: "WITH" })),
    ).toBeTruthy();
    expect(onChange).not.toHaveBeenCalled();
    // Clicking "Pattern" on a text that is not empty shows the text is in force.
    fireEvent.click(screen.getByRole("radio", { name: t("datasources.editor.pattern.pattern") }));
    expect(await screen.findByText(t("graphPatterns.modes.textOnly"))).toBeTruthy();
  });

  it("takes the generated query into the text, with Kalzit's literals written out", async () => {
    api.compile.mockResolvedValue({
      text: "MATCH kz_p0 = (k:Kunde)\nWHERE k.name = $kz_v0\nRETURN kz_p0\nLIMIT 500",
      parameters: { kz_v0: "Tom" },
      limit: 500,
    });
    const pattern = {
      nodes: [
        {
          id: "k",
          labels: ["Kunde"],
          conditions: [{ property: "name", op: "eq", value: { value: "Tom" } }],
        },
      ],
    };
    const onChange = renderModes({ pattern });
    fireEvent.click(screen.getByRole("radio", { name: "Cypher" }));
    await waitFor(() =>
      expect(onChange).toHaveBeenCalledWith({
        cypher: "MATCH kz_p0 = (k:Kunde)\nWHERE k.name = 'Tom'\nRETURN kz_p0\nLIMIT 500",
      }),
    );
  });
});

describe("the focus after a switch in a frame", () => {
  it("comes back to the switch, whose frame is another one", async () => {
    const write = renderFramed();
    const cypher = screen.getByRole("radio", { name: "Cypher" });
    cypher.focus();
    fireEvent.click(cypher);
    write();
    await screen.findByText("text editor");
    expect(document.activeElement).toBe(
      screen.getByRole("radio", { name: "Cypher", checked: true }),
    );
  });

  it("stays where the person went while the text was being written", async () => {
    const write = renderFramed();
    fireEvent.click(screen.getByRole("radio", { name: "Cypher" }));
    const elsewhere = screen.getByRole("textbox", { name: "Elsewhere" });
    elsewhere.focus();
    write();
    await screen.findByText("text editor");
    expect(document.activeElement).toBe(elsewhere);
  });
});
