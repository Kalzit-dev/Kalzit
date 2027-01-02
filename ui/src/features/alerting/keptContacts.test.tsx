import { act, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { translate } from "../../i18n/i18n";
import { failWhile } from "../../test/failWhile";
import { installFakeServer, TEST_USER } from "../../test/fakeServer";
import { renderApp } from "../../test/renderApp";
import { FAKE_STATUS_ROUTING, fakePolicy, fakeRoot } from "./test/fakeAlerting";

/**
 * What a person types for a contact point or a policy stays, and a newer version saved by someone
 * else, or by renewing the secret, has a way out on the page (bug hunt 0.9.2; the ids are those of
 * its findings).
 */

const t = (key: Parameters<typeof translate>[1], params?: Record<string, string | number>) =>
  translate("en", key, params ?? {});

const WEBHOOK = {
  id: "hook",
  name: "Leitstand",
  kind: "webhook",
  language: "en",
  url: "https://hooks.example.test/a",
  host: "hooks.example.test",
  lastDelivery: null,
  rules: 0,
  policies: 0,
  version: 1,
  updatedAt: 0,
};
const HOOK = "/api/orgs/o1/alerting/contact-points/hook";

function open(path: string, point: Record<string, unknown> = {}) {
  const server = installFakeServer({
    signedIn: true,
    user: {
      ...TEST_USER,
      isServerAdmin: false,
      orgs: [{ id: "o1", name: "MouseWerk", role: "admin" }],
    },
  });
  const alerting = server.areas.alerting;
  alerting.status = { ...FAKE_STATUS_ROUTING };
  alerting.contactPoints = [{ ...WEBHOOK, ...point }];
  alerting.policies = [
    fakeRoot({ contactPointIds: ["hook"] }),
    fakePolicy("p-lager", "org-root", 0, {
      name: "Lager",
      matchers: [{ label: "team", op: "=", value: "lager" }],
    }),
  ];
  const shown = renderApp(path);
  /** What a reconnect does: everything on screen is read again. */
  const readAgain = () =>
    act(async () => {
      await shown.app.queryClient.refetchQueries({ queryKey: ["alerting"], type: "active" });
    });
  const hook = () => alerting.contactPoints[0] as typeof WEBHOOK;
  const lager = () => alerting.policies.find((policy) => policy.id === "p-lager");
  /** Someone else saves the contact point, or the policy. */
  const colleague = {
    hook: (patch: Record<string, unknown>) => {
      alerting.contactPoints = [{ ...hook(), ...patch, version: hook().version + 1 }];
    },
    lager: (name: string) => {
      alerting.policies = alerting.policies.map((policy) =>
        policy.id === "p-lager"
          ? { ...policy, name, version: Number(policy.version) + 1, updatedByName: "Lea Hoffmann" }
          : policy,
      );
    },
  };
  return { server, readAgain, hook, lager, colleague, ...shown };
}

const name = () => screen.findByLabelText<HTMLInputElement>(t("alerting.editor.name"));
const url = () => screen.findByLabelText<HTMLInputElement>(t("alerting.contact.url"));
const barButton = async (key: "save" | "discard") =>
  within(await screen.findByRole("region", { name: t("common.saveBar.label") })).getByRole(
    "button",
    { name: t(`common.saveBar.${key}`) },
  );
const choice = (key: "conflictLoad" | "conflictOverwrite") =>
  screen.findByRole("button", { name: t(`alerting.editor.${key}`) });

async function fill(user: ReturnType<typeof open>["user"], input: HTMLElement, text: string) {
  await user.clear(input);
  await user.type(input, text);
}

afterEach(() => window.localStorage.clear());

describe("a contact point", () => {
  const PATH = "/alerting/contact-points/hook";

  it("is saved after its secret was renewed (ALERTS-30)", async () => {
    const { user, hook } = open(PATH);
    await user.click(await screen.findByRole("button", { name: t("alerting.contact.rotate") }));
    await user.click(await screen.findByRole("button", { name: t("alerting.contact.secretDone") }));
    await fill(user, await name(), "Umbenannt");
    await user.click(await barButton("save"));
    await waitFor(() => expect(hook().name).toBe("Umbenannt"));
  });

  it("offers the saved version and one's own after a conflict (ALERTS-31)", async () => {
    const { user, hook, colleague } = open(PATH);
    await fill(user, await name(), "Erst");
    colleague.hook({ name: "Von der Kollegin" });
    await user.click(await barButton("save"));
    await user.click(await choice("conflictLoad"));
    expect((await name()).value).toBe("Von der Kollegin");
    expect(screen.queryByText(t("alerting.contactPage.conflict"))).toBeNull();
    await fill(user, await name(), "Meins");
    await user.click(await barButton("save"));
    await waitFor(() => expect(hook().name).toBe("Meins"));
    colleague.hook({ name: "Noch einmal" });
    await fill(user, await name(), "Doch meins");
    await user.click(await barButton("save"));
    await user.click(await choice("conflictOverwrite"));
    await waitFor(() => expect(hook().name).toBe("Doch meins"));
  });

  it("goes back to the newest version with Discard (ALERTS-31)", async () => {
    const { user, colleague, hook } = open(PATH);
    await fill(user, await name(), "Erst");
    colleague.hook({ name: "Von der Kollegin" });
    await user.click(await barButton("save"));
    await choice("conflictLoad");
    await user.click(await barButton("discard"));
    expect((await name()).value).toBe("Von der Kollegin");
    await fill(user, await name(), "Meins");
    await user.click(await barButton("save"));
    await waitFor(() => expect(hook().name).toBe("Meins"));
  });

  it("shows what is stored now, though the list was read before (ALERTS-32)", async () => {
    const { readAgain, colleague } = open(PATH);
    await name();
    colleague.hook({ name: "Neuer Name" });
    await readAgain();
    await waitFor(async () => expect((await name()).value).toBe("Neuer Name"));
    expect(screen.queryByRole("region", { name: t("common.saveBar.label") })).toBeNull();
  });

  it("keeps what is typed while it is saved (ALERTS-33)", async () => {
    const { user, server, hook } = open(PATH);
    await fill(user, await name(), "Eins");
    const answer = server.holdNext(HOOK);
    await user.click(await barButton("save"));
    await fill(user, await url(), "https://hooks.example.test/neu");
    answer();
    await waitFor(() => expect(hook().name).toBe("Eins"));
    expect(
      await screen.findByText(t("common.saveBar.one", { fields: t("alerting.contact.url") })),
    ).toBeTruthy();
    expect((await url()).value).toBe("https://hooks.example.test/neu");
    await waitFor(async () =>
      expect((await barButton("save")).getAttribute("aria-busy")).not.toBe("true"),
    );
    await user.click(await barButton("save"));
    await waitFor(() => expect(hook().url).toBe("https://hooks.example.test/neu"));
  });
});

describe("a secret typed for a contact point", () => {
  const PATH = "/alerting/contact-points/hook";
  const JIRA = {
    kind: "jira",
    url: undefined,
    jira: {
      deployment: "datacenter",
      url: "https://jira.lager.test",
      project: "OPS",
      issueType: "10001",
      summary: "[Kalzit] {alertname}",
    },
  };
  const CHAT = { kind: "slack", url: undefined, host: "hooks.slack.com" };

  it("is no quiet replacement of a token someone saved meanwhile", async () => {
    const { user, server, readAgain, colleague, hook } = open(PATH, JIRA);
    await user.click(await screen.findByRole("button", { name: t("alerting.contact.replace") }));
    await user.type(await screen.findByLabelText("Jira personal access token"), "mein-token");
    // Another token was saved: nothing the server answers looks any different.
    colleague.hook({});
    await readAgain();
    expect(await screen.findByText(t("alerting.contactPage.conflict"))).toBeTruthy();
    await user.click(await barButton("save"));
    await waitFor(() => expect(server.areas.alerting.contactSaves).toHaveLength(1));
    expect(hook()).not.toHaveProperty("token");
    await user.click(await choice("conflictOverwrite"));
    await waitFor(() => expect(hook()).toHaveProperty("token", "mein-token"));
  });

  it("goes with the saved version, whose labels the form then shows", async () => {
    const { user, readAgain, colleague } = open(PATH, JIRA);
    await user.click(await screen.findByRole("button", { name: t("alerting.contact.replace") }));
    await user.type(await screen.findByLabelText("Jira personal access token"), "mein-token");
    colleague.hook({ jira: { ...JIRA.jira, labels: ["lager"] } });
    await readAgain();
    await user.click(await choice("conflictLoad"));
    const labels = await screen.findByLabelText<HTMLInputElement>(t("jira.contact.labels"));
    expect(labels.value).toBe("lager");
    expect(screen.queryByLabelText("Jira personal access token")).toBeNull();
  });

  it("is no quiet replacement of a chat address someone saved meanwhile", async () => {
    const { user, readAgain, colleague } = open(PATH, CHAT);
    await user.click(await screen.findByRole("button", { name: t("alerting.contact.replace") }));
    await user.type(await url(), "https://hooks.slack.com/services/neu");
    colleague.hook({});
    await readAgain();
    expect(await screen.findByText(t("alerting.contactPage.conflict"))).toBeTruthy();
    expect((await url()).value).toBe("https://hooks.slack.com/services/neu");
  });

  it("is let go once it was sent", async () => {
    const { user, server, app, hook } = open(PATH);
    const sent = () => app.queryClient.getMutationCache().getAll();
    await fill(user, await url(), "https://hooks.example.test/neu");
    await user.click(
      await screen.findByRole("button", { name: t("alerting.contactPage.runTest") }),
    );
    await waitFor(() => expect(server.areas.alerting.contactFormTests).toHaveLength(1));
    await screen.findByRole("button", { name: t("alerting.contactPage.again") });
    await waitFor(() => expect(sent()).toHaveLength(0));
    await user.click(await barButton("save"));
    await waitFor(() => expect(hook().url).toBe("https://hooks.example.test/neu"));
    await waitFor(() => expect(sent()).toHaveLength(0));
  });
});

describe("the page of a contact point", () => {
  const PATH = "/alerting/contact-points/hook";
  const LIST = /\/alerting\/contact-points$/;

  it("stays when reading it again fails", async () => {
    const { user, readAgain, hook } = open(PATH);
    await fill(user, await name(), "Getippt");
    const { mend } = failWhile(LIST);
    await readAgain();
    expect(screen.queryByText(t("alerting.contactPage.loadFailed"))).toBeNull();
    expect((await name()).value).toBe("Getippt");
    mend();
    await user.click(await barButton("save"));
    await waitFor(() => expect(hook().name).toBe("Getippt"));
  });

  it("goes on showing a new secret when the list does not come after it", async () => {
    const { user } = open(PATH);
    const rotate = await screen.findByRole("button", { name: t("alerting.contact.rotate") });
    failWhile(LIST);
    await user.click(rotate);
    const done = await screen.findByRole("button", { name: t("alerting.contact.secretDone") });
    await waitFor(() => expect(rotate.getAttribute("aria-busy")).not.toBe("true"));
    expect(done.isConnected).toBe(true);
  });

  it("is read anew when it opens, however fresh the list is (ALERTS-32)", async () => {
    const { user, colleague } = open("/alerting/contact-points");
    const link = await screen.findByRole("link", { name: WEBHOOK.name });
    colleague.hook({ name: "Neuer Name" });
    await user.click(link);
    await waitFor(async () => expect((await name()).value).toBe("Neuer Name"));
  });

  it("shows that one's own version is being saved over the other", async () => {
    const { user, server, colleague, hook } = open(PATH);
    await fill(user, await name(), "Meins");
    colleague.hook({ name: "Von der Kollegin" });
    await user.click(await barButton("save"));
    const mine = await choice("conflictOverwrite");
    const answer = server.holdNext(HOOK);
    await user.click(mine);
    await waitFor(() => expect(mine.getAttribute("aria-busy")).toBe("true"));
    answer();
    await waitFor(() => expect(hook().name).toBe("Meins"));
  });
});

describe("what is typed while something new is created", () => {
  const create = async () => screen.findByRole("button", { name: t("common.saveBar.save") });

  it("stays as a change of the new contact point", async () => {
    const { user, server, app } = open("/alerting/contact-points/new?kind=webhook");
    await user.type(await name(), "Neu");
    await user.type(await url(), "https://hooks.example.test/b");
    const answer = server.holdNext("/api/orgs/o1/alerting/contact-points");
    await user.click(await create());
    await user.type(await name(), " zwei");
    answer();
    // Its secret is shown, and closing it leaves the form.
    await user.click(await screen.findByRole("button", { name: t("alerting.contact.secretDone") }));
    expect((await name()).value).toBe("Neu zwei");
    const made = () =>
      server.areas.alerting.contactPoints.filter((point) => point.id !== WEBHOOK.id);
    expect(made()).toMatchObject([{ name: "Neu", version: 1 }]);
    await waitFor(async () => expect((await create()).getAttribute("aria-busy")).not.toBe("true"));
    await user.click(await create());
    await waitFor(() => expect(made()).toMatchObject([{ name: "Neu zwei", version: 2 }]));
    await waitFor(() =>
      expect(app.router.state.location.pathname).toBe(`/alerting/contact-points/${made()[0]?.id}`),
    );
  });

  it("stays as a change of the new policy", async () => {
    const { user, server, app } = open("/alerting/policies/new?parent=org-root&from=p-lager");
    await fill(user, await name(), "Neu");
    const answer = server.holdNext("/api/orgs/o1/alerting/policies");
    await user.click(await screen.findByRole("button", { name: t("alerting.policies.create") }));
    await user.type(await name(), " zwei");
    answer();
    const made = () =>
      server.areas.alerting.policies.filter(
        (one) => !["org-root", "p-lager"].includes(`${one.id}`),
      );
    await waitFor(() => expect(made()).toMatchObject([{ name: "Neu", version: 1 }]));
    expect((await name()).value).toBe("Neu zwei");
    await waitFor(async () =>
      expect((await barButton("save")).getAttribute("aria-busy")).not.toBe("true"),
    );
    await user.click(await barButton("save"));
    await waitFor(() => expect(made()).toMatchObject([{ name: "Neu zwei", version: 2 }]));
    await waitFor(() =>
      expect(app.router.state.location.pathname).toBe(`/alerting/policies/${made()[0]?.id}`),
    );
  });
});

describe("a policy", () => {
  const PATH = "/alerting/policies/p-lager";

  it("takes a comma typed in 'group by' back with Backspace (ALERTS-34)", async () => {
    const { user, lager } = open(PATH);
    await user.click(
      await screen.findByRole("radio", { name: t("alerting.policies.group.labels") }),
    );
    const box = screen.getByLabelText<HTMLInputElement>(t("alerting.policies.groupByLabels"));
    await user.type(box, "team, ");
    expect(box.value).toBe("team, ");
    await user.keyboard("{Backspace}{Backspace}{Backspace}");
    expect(box.value).toBe("tea");
    await user.type(box, "m,, region ,");
    await user.click(await barButton("save"));
    await waitFor(() => expect(lager()?.groupBy).toEqual(["team", "region"]));
    await waitFor(() => expect(box.value).toBe("team, region"));
  });

  it("lets the next save through after the saved version was loaded (ALERTS-35)", async () => {
    const { user, lager, colleague } = open(PATH);
    await fill(user, await name(), "Erst");
    colleague.lager("Von der Kollegin");
    await user.click(await barButton("save"));
    await user.click(await choice("conflictLoad"));
    expect((await name()).value).toBe("Von der Kollegin");
    await fill(user, await name(), "Meine");
    await user.click(await barButton("save"));
    await waitFor(() => expect(lager()?.name).toBe("Meine"));
  });

  it("keeps the typed name when it is read again after a colleague's save (ALERTS-36)", async () => {
    const { user, lager, readAgain, colleague } = open(PATH);
    await fill(user, await name(), "Meine");
    colleague.lager("Von der Kollegin");
    await readAgain();
    expect((await name()).value).toBe("Meine");
    await user.click(await choice("conflictOverwrite"));
    await waitFor(() => expect(lager()?.name).toBe("Meine"));
  });
});
