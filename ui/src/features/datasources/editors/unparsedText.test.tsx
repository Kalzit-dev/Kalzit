import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, it } from "vitest";
import { installFakeServer } from "../../../test/fakeServer";
import { addMongoSource } from "../test/fakeDatasources";
import { QueryEditor } from "./QueryEditor";
import { NO_WAY_BACK, UnparsedText } from "./unparsedText";

/** Text the query does not hold: what the page hears of it, and how it comes back. */

beforeEach(() => {
  const server = installFakeServer({ signedIn: true });
  addMongoSource(server.areas.datasources);
});

/** The editor as a page holds it: what it changes comes back to it. */
function Editor({ kind, start }: { kind: string; start: unknown }) {
  const [query, setQuery] = useState(start);
  return (
    <QueryEditor orgId="o1" datasource={{ id: "ds-1", kind }} query={query} onChange={setQuery} />
  );
}

const rendered = (kind: string, query: unknown, restored?: Record<string, string>) => {
  const texts: Record<string, string> = {};
  const view = render(
    <QueryClientProvider client={new QueryClient()}>
      <UnparsedText
        source="ds-1"
        restored={restored}
        onText={(_source, field, text) => {
          if (text === null) {
            delete texts[field];
          } else {
            texts[field] = text;
          }
        }}
      >
        <Editor kind={kind} start={query} />
      </UnparsedText>
    </QueryClientProvider>,
  );
  return { texts, view };
};

const field = (label: string) => screen.findByLabelText<HTMLTextAreaElement>(label);

describe("text a query cannot take", () => {
  it.each([
    ["mongodb", { collection: "orders", pipeline: '[{"$limit": 1}]' }, "Stage 1", '{"$match": {'],
    ["mongodb", { collection: "orders" }, "Filter", '{"status": '],
    ["mongodb", { collection: "orders" }, "Limit", "ten"],
    ["elasticsearch", { dsl: { query: { match_all: {} } } }, "Query", '{"query": '],
    ["elasticsearch", { lucene: "status:paid" }, "Index or pattern", "logs /x"],
    ["elasticsearch", { lucene: "status:paid" }, "Number of hits", "many"],
    ["http_json", {}, "Path", "/orders?"],
    ["http_json", { params: { from: "a" } }, "Name of parameter 1", ""],
    ["tigergraph", { installed: "similar" }, "Parameters (optional)", '{"v": '],
    ["prometheus", { promql: "up" }, "Minimum step in seconds (optional)", "ten"],
    ["loki", { logql: '{app="a"}' }, "Line limit (optional)", "ten"],
  ])("of %s %j: %s is told, and starts with it again", async (kind, query, label, typed) => {
    const first = rendered(kind, query);
    fireEvent.change(await field(label), { target: { value: typed } });
    await waitFor(() => expect(Object.keys(first.texts)).toHaveLength(1));
    const kept = { ...first.texts };
    first.view.unmount();
    // Gone with its field: nothing is left to keep.
    expect(first.texts).toEqual({});

    const again = rendered(kind, query, kept);
    expect((await field(label)).value).toBe(typed);
    expect(again.texts).toEqual(kept);
  });

  it("comes back in the raw view of a pipeline where it was typed", async () => {
    rendered("mongodb", { collection: "orders", pipeline: "[]" }, { pipeline: '[{"$match": ' });
    const raw = await screen.findByRole<HTMLTextAreaElement>("textbox", { name: "Raw pipeline" });
    expect(raw.value).toBe('[{"$match": ');
  });

  it("has no way back in a stage that is switched off", async () => {
    const { texts } = rendered("mongodb", { collection: "orders", pipeline: '[{"$limit": 1}]' });
    fireEvent.click(await screen.findByLabelText("Run this stage"));
    fireEvent.change(await field("Stage 1"), { target: { value: "{" } });
    await waitFor(() =>
      expect(Object.keys(texts).map((name) => name.startsWith(NO_WAY_BACK))).toEqual([true]),
    );
  });

  it("is left where the query took it meanwhile", async () => {
    const query = { collection: "orders", pipeline: '[{"$limit": 1}]' };
    const { texts } = rendered("mongodb", query, { "stage:0": '{"$limit": 2}' });
    expect((await field("Stage 1")).value).toBe('{"$limit": 1}');
    expect(texts).toEqual({});
  });
});
