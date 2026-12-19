import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { translate } from "../../i18n/i18n";
import { overrideSwitch } from "../../lib/switches";
import { installFakeServer, TEST_USER } from "../../test/fakeServer";
import { renderApp } from "../../test/renderApp";
import { leftText, spanParts, startsInText } from "./silenceModel";
import { FAKE_STATUS_ON } from "./test/fakeAlerting";

const t = (key: Parameters<typeof translate>[1], params?: Record<string, string | number>) =>
  translate("en", key, params ?? {});
const de = (key: Parameters<typeof translate>[1], params?: Record<string, string | number>) =>
  translate("de", key, params ?? {});

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

function silence(patch: Record<string, unknown>) {
  return {
    id: "s1",
    matchers: [{ label: "alertname", op: "=", value: "Warteschlange Lager" }],
    startsAt: Date.now() - HOUR,
    endsAt: Date.now() + 2 * HOUR + 10 * MINUTE + 30_000,
    comment: "Wartung am Lagerserver, Ticket BETR-212",
    status: "active",
    createdBy: "u1",
    createdByName: "Jonas Weber",
    createdAt: 0,
    endedBy: null,
    endedByName: null,
    endedAt: null,
    ...patch,
  };
}

function open(
  path: string,
  role: string,
  setup?: (server: ReturnType<typeof installFakeServer>) => void,
) {
  const server = installFakeServer({
    signedIn: true,
    user: { ...TEST_USER, isServerAdmin: false, orgs: [{ id: "o1", name: "MouseWerk", role }] },
  });
  server.areas.alerting.status = { ...FAKE_STATUS_ON };
  setup?.(server);
  return { server, ...renderApp(path) };
}

beforeEach(() => overrideSwitch("alerting", true));
afterEach(() => window.localStorage.clear());

describe("the time left of a silence (board Redesign089, frame 14)", () => {
  it("says hours and minutes within a day, whole days after, at least a minute", () => {
    expect(spanParts(2 * HOUR + 10 * MINUTE + 59_000)).toEqual({ hours: 2, minutes: 10 });
    expect(spanParts(45 * MINUTE)).toEqual({ hours: 0, minutes: 45 });
    expect(spanParts(5_000)).toEqual({ hours: 0, minutes: 1 });
    expect(spanParts(4 * DAY + 3 * HOUR)).toEqual({ days: 4 });
    expect(leftText(de, 2 * HOUR + 10 * MINUTE)).toBe("noch 2 h 10 Min.");
    expect(leftText(de, 3 * HOUR)).toBe("noch 3 h");
    expect(leftText(de, DAY)).toBe("noch 1 Tag");
    expect(startsInText(de, 4 * DAY)).toBe("beginnt in 4 Tagen");
    expect(startsInText(t, 45 * MINUTE)).toBe("starts in 45 min");
  });
});

describe("the silences with the alerting switch (board Redesign089, frame 14)", () => {
  it("lists what and why, the time left or until it starts, and who made it", async () => {
    open("/alerting/silences", "editor", (s) => {
      s.areas.alerting.silences = [
        silence({}),
        silence({
          id: "s2",
          matchers: [
            { label: "team", op: "=", value: "lager" },
            { label: "region", op: "=~", value: "nord|ost" },
          ],
          comment: "Umzug Lager Nord",
          status: "pending",
          startsAt: Date.now() + 4 * DAY + HOUR,
          endsAt: Date.now() + 4 * DAY + 7 * HOUR,
          createdByName: "Mira Okafor",
        }),
      ];
    });
    expect(await screen.findByText(t("alerting.silences.leadRedesign"))).toBeTruthy();
    const table = await screen.findByRole("table");
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((cell) => cell.textContent),
    ).toEqual([
      t("alerting.silences.column.status"),
      t("alerting.silences.column.what"),
      t("alerting.silences.column.window"),
      t("alerting.silences.column.affects"),
      t("alerting.silences.column.by"),
      t("alerting.rules.column.actions"),
    ]);
    expect(within(table).getByText("Wartung am Lagerserver, Ticket BETR-212")).toBeTruthy();
    expect(within(table).getByText("2 h 10 min left")).toBeTruthy();
    expect(within(table).getByText("starts in 4 days")).toBeTruthy();
    expect(within(table).getByText("region=~nord|ost")).toBeTruthy();
    expect(within(table).getByText("Mira Okafor")).toBeTruthy();
    // The fake previews affect no instance: each current silence shows its count.
    await waitFor(() => expect(within(table).getByText("0 instances")).toBeTruthy());
    expect(within(table).getByText("0 instances now")).toBeTruthy();
    expect(
      within(table).getByRole("button", { name: "End silence alertname=Warteschlange Lager" }),
    ).toBeTruthy();
  });

  it("offers the ended ones again, and shows a viewer the list without actions", async () => {
    const ended = silence({ status: "expired", endedAt: Date.now() - HOUR });
    const editor = open("/alerting/silences?expired=true", "editor", (s) => {
      s.areas.alerting.silences = [ended];
    });
    expect(
      await screen.findByRole("button", {
        name: "Create again: silence alertname=Warteschlange Lager",
      }),
    ).toBeTruthy();
    editor.view.unmount();
    open("/alerting/silences", "viewer", (s) => {
      s.areas.alerting.silences = [silence({})];
    });
    expect(await screen.findByText(t("alerting.silences.readOnly"))).toBeTruthy();
    expect(screen.queryByRole("button", { name: t("alerting.silences.add") })).toBeNull();
    expect(screen.queryByRole("button", { name: /^End silence/ })).toBeNull();
  });

  it("says when there is none, with the action to add one", async () => {
    open("/alerting/silences", "editor");
    expect(await screen.findByText(t("alerting.silences.none"))).toBeTruthy();
    expect(screen.getAllByRole("button", { name: t("alerting.silences.add") })).toHaveLength(2);
  });

  it("asks what, how long and why, with one action and the mistake at its question", async () => {
    const { user, server } = open("/alerting/silences?create=true", "editor");
    const dialog = await screen.findByRole("dialog", { name: t("alerting.silences.dialogTitle") });
    for (const question of ["what", "howLong"] as const) {
      expect(within(dialog).getByRole("group", { name: t(`alerting.silences.q.${question}`) }));
    }
    // One close (the X in the title), and the footer holds only the action.
    expect(within(dialog).getAllByRole("button", { name: t("common.dialog.close") })).toHaveLength(
      1,
    );
    expect(within(dialog).queryByRole("button", { name: t("common.dialog.cancel") })).toBeNull();
    // The comparison says its words.
    await user.click(within(dialog).getByRole("combobox", { name: "Comparison of condition 1" }));
    expect(await screen.findByRole("option", { name: t("alerting.silences.op.re") })).toBeTruthy();
    await user.keyboard("{Escape}");

    await user.type(within(dialog).getByLabelText("Label of condition 1"), "team");
    await user.type(within(dialog).getByLabelText("Value of condition 1"), "lager");
    await user.click(within(dialog).getByRole("button", { name: t("alerting.silences.save") }));
    const why = within(dialog).getByRole("textbox", {
      name: new RegExp(t("alerting.silences.q.why")),
    });
    await waitFor(() => expect(why.getAttribute("aria-invalid")).toBe("true"));
    expect(within(dialog).getByText(t("alerting.reason.alerts.comment_required"))).toBeTruthy();
    await user.type(why, "Umzug");
    await user.click(within(dialog).getByRole("button", { name: t("alerting.silences.save") }));
    await waitFor(() => expect(server.areas.alerting.silences).toHaveLength(1));
    expect(server.areas.alerting.silences[0]).toMatchObject({
      matchers: [{ label: "team", op: "=", value: "lager" }],
      comment: "Umzug",
    });
  });

  it("keeps the old list and dialog without the switch", async () => {
    overrideSwitch("alerting", false);
    open("/alerting/silences?create=true", "editor");
    const dialog = await screen.findByRole("dialog", { name: t("alerting.silences.dialogTitle") });
    expect(within(dialog).getByRole("button", { name: t("alerting.editor.cancel") })).toBeTruthy();
    expect(screen.getByText(t("alerting.silences.lead"))).toBeTruthy();
  });
});
