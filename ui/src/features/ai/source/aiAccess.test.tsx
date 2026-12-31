import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { openAdmin } from "../../admin/test/openAdmin";
import { PG_ID } from "../../datasources/test/fakeDatasources";

const USABLE = {
  enabled: true,
  usable: true,
  noticeAcknowledged: true,
  provider: {
    id: "p1",
    name: "Local",
    kind: "openai",
    model: "m",
    host: "llm.internal",
    scope: "server",
  },
  maxRowsToModel: 150,
};

function puts(server: { calls: { method: string; path: string; body: unknown }[] }) {
  return server.calls
    .filter((call) => call.method === "PUT" && call.path.endsWith("/ai-access"))
    .map((call) => call.body);
}

/** The AI part of the source's settings, once its access has loaded. */
async function aiPart(): Promise<HTMLElement> {
  const part = await screen.findByRole("region", { name: "AI" });
  await within(part).findByRole("switch", { name: "AI may read" });
  return part;
}

describe("AI access of a data source", () => {
  it("is absent while AI is off, and the list shows no badge", async () => {
    const { server } = await openAdmin(`/data-sources/${PG_ID}`, {
      setupServer: (s) => {
        s.areas.aiAdmin.access[PG_ID] = { readable: true, excludedFields: ["email"] };
      },
    });
    expect(await screen.findByRole("heading", { level: 1, name: "Sales DB" })).toBeTruthy();
    await waitFor(() =>
      expect(server.calls.some((call) => call.path.endsWith("/ai/status"))).toBe(true),
    );
    expect(screen.queryByRole("region", { name: "AI" })).toBeNull();
    expect(screen.queryByText("AI may read")).toBeNull();
    expect(server.calls.some((call) => call.path.includes("/ai-access"))).toBe(false);
  });

  it("opens the source to AI and edits the excluded fields, with the row limit", async () => {
    const { user, server } = await openAdmin(`/data-sources/${PG_ID}`, {
      setupServer: (s) => {
        s.areas.aiAdmin.status = USABLE;
      },
    });
    const part = await aiPart();
    expect(within(part).getByText(/At most 150 rows, documents or nodes per result/)).toBeTruthy();
    const toggle = await within(part).findByRole("switch", { name: "AI may read" });
    expect((toggle as HTMLInputElement).checked).toBe(false);
    await user.click(toggle);
    await waitFor(() => expect(puts(server)).toEqual([{ readable: true, excludedFields: [] }]));
    await waitFor(() => expect((toggle as HTMLInputElement).checked).toBe(true));

    const field = within(part).getByRole("textbox", { name: "Excluded fields" });
    await user.type(field, "kunden.email{Enter}");
    await waitFor(() =>
      expect(puts(server).at(-1)).toEqual({ readable: true, excludedFields: ["kunden.email"] }),
    );
    expect(await within(part).findByText("kunden.email")).toBeTruthy();

    // A path with an empty part is refused at the field before anything is sent.
    await user.type(field, "kunden..iban{Enter}");
    const problem = await within(part).findByText(
      "Enter a name or dotted path of at most 256 characters, without empty parts.",
    );
    expect(problem.closest("[role=alert]")).toBeTruthy();
    expect(field.getAttribute("aria-invalid")).toBe("true");
    expect(puts(server)).toHaveLength(2);

    await user.click(within(part).getByRole("button", { name: "Remove kunden.email" }));
    await waitFor(() =>
      expect(puts(server).at(-1)).toEqual({ readable: true, excludedFields: [] }),
    );
    expect(server.areas.aiAdmin.access[PG_ID]).toEqual({ readable: true, excludedFields: [] });
  });

  it("adds a pasted list with one save and keeps what is no name in the input", async () => {
    const { user, server } = await openAdmin(`/data-sources/${PG_ID}`, {
      setupServer: (s) => {
        s.areas.aiAdmin.status = USABLE;
        s.areas.aiAdmin.access[PG_ID] = { readable: true, excludedFields: ["iban"] };
      },
    });
    const part = await aiPart();
    const field = within(part).getByRole<HTMLInputElement>("textbox", { name: "Excluded fields" });
    await user.click(field);
    await user.paste("IBAN\nemail\na..b\nphone");
    await waitFor(() =>
      expect(puts(server)).toEqual([
        { readable: true, excludedFields: ["iban", "email", "phone"] },
      ]),
    );
    expect(await within(part).findByText("phone")).toBeTruthy();
    expect(field.value).toBe("a..b");
    expect(field.getAttribute("aria-invalid")).toBe("true");
  });

  /** The source's AI part with `excludedFields`, its input, and a way to hold the next save. */
  async function withFields(excludedFields: string[]) {
    const opened = await openAdmin(`/data-sources/${PG_ID}`, {
      setupServer: (s) => {
        s.areas.aiAdmin.status = USABLE;
        s.areas.aiAdmin.access[PG_ID] = { readable: true, excludedFields };
      },
    });
    const part = await aiPart();
    const path = opened.server.calls.find((call) => call.path.endsWith("/ai-access"))?.path ?? "";
    return {
      ...opened,
      part,
      field: within(part).getByRole<HTMLInputElement>("textbox", { name: "Excluded fields" }),
      hold: () => opened.server.holdNext(path),
    };
  }

  it("excludes each name of a list that was pasted during a save", async () => {
    const { user, server, part, field, hold } = await withFields(["old"]);
    const release = hold();
    await user.click(within(part).getByRole("button", { name: "Remove old" }));
    await user.click(field);
    await user.paste("iban\nemail");
    expect(field.value).toBe("iban, email");
    release();
    await waitFor(() =>
      expect(puts(server)).toEqual([
        { readable: true, excludedFields: [] },
        { readable: true, excludedFields: ["iban", "email"] },
      ]),
    );
    await waitFor(() => expect(field.value).toBe(""));
  });

  it("keeps a list that is too long as single names for the next try", async () => {
    const full = Array.from({ length: 199 }, (_, i) => `f${i}`);
    const { user, server, part, field } = await withFields(full);
    await user.click(field);
    await user.paste("iban\nemail");
    expect(field.value).toBe("iban, email");
    expect(field.getAttribute("aria-invalid")).toBe("true");
    expect(puts(server)).toEqual([]);
    await user.click(within(part).getByRole("button", { name: "Remove f0" }));
    await waitFor(() =>
      expect(within(part).queryByRole("button", { name: "Remove f0" })).toBeNull(),
    );
    await user.type(field, "{Enter}");
    await waitFor(() =>
      expect(puts(server).at(-1)).toEqual({
        readable: true,
        excludedFields: [...full.slice(1), "iban", "email"],
      }),
    );
  });

  it("adds two refused names on their own once they are corrected", async () => {
    const { user, server, field } = await withFields([]);
    await user.click(field);
    await user.paste("a..b\nc..d");
    expect(field.value).toBe("a..b, c..d");
    await user.type(field, "{Backspace}", { initialSelectionStart: 3, initialSelectionEnd: 3 });
    await user.type(field, "{Backspace}", { initialSelectionStart: 8, initialSelectionEnd: 8 });
    expect(field.value).toBe("a.b, c.d");
    await user.keyboard("{Enter}");
    await waitFor(() =>
      expect(puts(server)).toEqual([{ readable: true, excludedFields: ["a.b", "c.d"] }]),
    );
  });

  it("does not bring back the error of a name that was changed during the save", async () => {
    const { user, server, part, field, hold } = await withFields([]);
    const release = hold();
    await user.click(field);
    await user.paste("iban\na..b");
    expect(field.getAttribute("aria-invalid")).toBe("true");
    await user.clear(field);
    expect(field.hasAttribute("aria-invalid")).toBe(false);
    release();
    expect(await within(part).findByRole("button", { name: "Remove iban" })).toBeTruthy();
    expect(field.hasAttribute("aria-invalid")).toBe(false);
    expect(puts(server)).toHaveLength(1);
  });

  it("puts names that were not saved back into the input, one by one", async () => {
    // An entry the server refuses, so the change is answered with an error.
    const { user, server, part, field } = await withFields(["f."]);
    await user.click(field);
    await user.paste("iban\nemail");
    await within(part).findByText(
      "Enter at most 200 fields, each a name or a dotted path without empty parts.",
    );
    expect(field.value).toBe("iban, email");
    await user.click(within(part).getByRole("button", { name: "Remove f." }));
    await waitFor(() =>
      expect(within(part).queryByRole("button", { name: "Remove f." })).toBeNull(),
    );
    await user.type(field, "{Enter}");
    await waitFor(() =>
      expect(puts(server).at(-1)).toEqual({ readable: true, excludedFields: ["iban", "email"] }),
    );
  });

  it("shows the remove buttons as off, and says why, while a change saves", async () => {
    const { user, server } = await openAdmin(`/data-sources/${PG_ID}`, {
      setupServer: (s) => {
        s.areas.aiAdmin.status = USABLE;
        s.areas.aiAdmin.access[PG_ID] = { readable: true, excludedFields: ["iban", "email"] };
      },
    });
    const part = await aiPart();
    const path = server.calls.find((call) => call.path.endsWith("/ai-access"))?.path ?? "";
    const release = server.holdNext(path);
    await user.click(within(part).getByRole("button", { name: "Remove iban" }));
    const email = within(part).getByRole("button", { name: "Remove email" });
    await waitFor(() => expect(email.getAttribute("aria-disabled")).toBe("true"));
    expect(email.title).toBe("Saving…");
    await user.click(email);
    release();
    await waitFor(() => expect(email.hasAttribute("aria-disabled")).toBe(false));
    expect(email.title).toBe("");
    expect(puts(server)).toEqual([{ readable: true, excludedFields: ["email"] }]);
  });

  it("warns that the chat runs only panel queries on a source that sends requests outward", async () => {
    await openAdmin(`/data-sources/${PG_ID}`, {
      setupServer: (s) => {
        s.areas.aiAdmin.status = USABLE;
        s.areas.aiAdmin.access[PG_ID] = { readable: true, excludedFields: [], outwardFacing: true };
      },
    });
    const part = await aiPart();
    expect(within(part).getByText("This source sends requests outward.")).toBeTruthy();
    expect(
      within(part).getByText(/Ask therefore runs only the stored queries of panels/),
    ).toBeTruthy();
  });

  it("gives no such warning for other sources", async () => {
    await openAdmin(`/data-sources/${PG_ID}`, {
      setupServer: (s) => {
        s.areas.aiAdmin.status = USABLE;
        s.areas.aiAdmin.access[PG_ID] = {
          readable: true,
          excludedFields: [],
          outwardFacing: false,
        };
      },
    });
    const part = await aiPart();
    expect(within(part).queryByText("This source sends requests outward.")).toBeNull();
  });

  it("says for a Jira source what an excluded project leaves", async () => {
    const hint = /In Jira, “project” leaves board names and issue keys/;
    const jira = "ds-jira";
    await openAdmin(`/data-sources/${jira}`, {
      setupServer: (s) => {
        s.areas.aiAdmin.status = USABLE;
        s.areas.aiAdmin.access[jira] = { readable: true, excludedFields: ["project"] };
        s.areas.datasources.pluginKinds.push({
          kind: "jira",
          name: "Jira",
          shapes: ["frame"],
          hintKey: "datasources.kinds.jira.hint",
          settings: [],
        });
        s.areas.datasources.datasources.push({
          id: jira,
          name: "Jira",
          kind: "jira",
          settings: {},
          secrets: {},
          createdAt: 1,
          updatedAt: 1,
        });
      },
    });
    const part = await aiPart();
    const field = within(part).getByRole("textbox", { name: "Excluded fields" });
    const text = within(part).getByText(hint);
    expect(field.getAttribute("aria-describedby")?.split(" ")).toContain(text.id);
  });

  it("has no such hint for other sources", async () => {
    await openAdmin(`/data-sources/${PG_ID}`, {
      setupServer: (s) => {
        s.areas.aiAdmin.status = USABLE;
        s.areas.aiAdmin.access[PG_ID] = { readable: true, excludedFields: [] };
      },
    });
    expect(within(await aiPart()).queryByText(/In Jira/)).toBeNull();
  });

  it("shows the server's reason at the field when it refuses the list", async () => {
    const { user } = await openAdmin(`/data-sources/${PG_ID}`, {
      setupServer: (s) => {
        s.areas.aiAdmin.status = USABLE;
        s.areas.aiAdmin.access[PG_ID] = {
          readable: true,
          excludedFields: Array.from({ length: 199 }, (_, i) => `f${i}`),
        };
        // An entry the server refuses, so the next change is answered with the reason.
        s.areas.aiAdmin.access[PG_ID].excludedFields.push("f.");
      },
    });
    const part = await aiPart();
    const field = within(part).getByRole("textbox", { name: "Excluded fields" });
    await user.click(within(part).getByRole("button", { name: "Remove f0" }));
    const reason = await within(part).findByText(
      "Enter at most 200 fields, each a name or a dotted path without empty parts.",
    );
    expect(reason.closest("[role=alert]")).toBeTruthy();
    expect(field.getAttribute("aria-invalid")).toBe("true");
  });

  it("is read-only with the reason for those who may not edit the source", async () => {
    const { server } = await openAdmin(`/data-sources/${PG_ID}`, {
      permissions: ["datasources:read", "datasources:query"],
      setupServer: (s) => {
        s.areas.aiAdmin.status = USABLE;
        s.areas.aiAdmin.access[PG_ID] = { readable: true, excludedFields: ["email"] };
      },
    });
    const part = await aiPart();
    expect(
      within(part).getByText("Only those who may edit this data source can open it to AI."),
    ).toBeTruthy();
    const toggle = await within(part).findByRole("switch", { name: "AI may read" });
    expect((toggle as HTMLInputElement).disabled).toBe(true);
    expect(within(part).getByText("email")).toBeTruthy();
    expect(within(part).queryByRole("textbox")).toBeNull();
    expect(within(part).queryByRole("button", { name: "Remove email" })).toBeNull();
    expect(puts(server)).toEqual([]);
  });

  it("marks opened sources in the list while AI is usable", async () => {
    await openAdmin("/data-sources", {
      setupServer: (s) => {
        s.areas.aiAdmin.status = USABLE;
        s.areas.aiAdmin.access[PG_ID] = { readable: true, excludedFields: [] };
      },
    });
    const table = await screen.findByRole("table");
    const row = (await within(table).findByRole("link", { name: "Sales DB" })).closest(
      "tr",
    ) as HTMLElement;
    expect(await within(row).findByText("AI may read")).toBeTruthy();
    expect(within(table).getAllByText("AI may read")).toHaveLength(1);
  });
});
