import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { PresentPerson } from "../../../api/generated/shapes";
import { Toaster } from "../../../components/Toaster";
import PresenceBar from "./PresenceBar";
import { NOBODY, type PresenceSession, type Present } from "./session";

// What is on comes from the organization, which needs the app's routes; pictures are off here.
vi.mock("../../../org/useTogether", () => ({
  useTogether: () => ({ pictures: false, presence: true, comments: false }),
}));

const person = (name: string, more: Partial<PresentPerson> = {}): PresentPerson => ({
  id: name,
  name,
  state: "watching",
  since: 0,
  phone: false,
  ...more,
});

/** A session whose people the test sets. */
function fakeSession(first: Present) {
  let present = first;
  const watchers = new Set<() => void>();
  const session = {
    get snapshot() {
      return present;
    },
    watch: (onChange: () => void) => {
      watchers.add(onChange);
      return () => watchers.delete(onChange);
    },
  } as unknown as PresenceSession;
  return {
    session,
    set: (next: Present) =>
      act(() => {
        present = next;
        for (const watcher of watchers) watcher();
      }),
  };
}

const on = (...others: PresentPerson[]): Present => ({
  state: "on",
  others,
  total: others.length,
  hidden: false,
});

function bar(session: PresenceSession, editing = false, phone = false) {
  return (
    <QueryClientProvider client={new QueryClient()}>
      <PresenceBar session={session} editing={editing} panels={[]} phone={phone} />
      <Toaster />
    </QueryClientProvider>
  );
}

it("shows nobody where nobody else is, and says so where the window has no presence", () => {
  const fake = fakeSession(NOBODY);
  render(bar(fake.session));
  expect(screen.queryByRole("group")).toBeNull();
  fake.set({ ...NOBODY, state: "tooMany" });
  expect(screen.getByText("Too many windows open: no presence here")).toBeTruthy();
  fake.set({ ...NOBODY, state: "busy" });
  expect(screen.getByText(/The server is at its limit/)).toBeTruthy();
  fake.set(on(person("Ben Berger")));
  expect(screen.getByRole("button", { name: /^Ben Berger, watching since/ })).toBeTruthy();
  expect(screen.queryByText(/no presence here/)).toBeNull();
});

it("shows two on a phone and counts the others", () => {
  const fake = fakeSession({ ...on(person("A A"), person("B B"), person("C C")), total: 8 });
  render(bar(fake.session, false, true));
  expect(
    screen.getByRole("group", { name: "8 other people have this dashboard open" }),
  ).toBeTruthy();
  expect(screen.getByText("+6")).toBeTruthy();
});

it("tells once per round of editing that someone else edits", async () => {
  const fake = fakeSession(on(person("Ben Berger", { state: "editing" })));
  const { rerender } = render(bar(fake.session));
  expect(screen.queryByText("Ben Berger is editing this dashboard")).toBeNull();
  rerender(bar(fake.session, true));
  expect(await screen.findByText("Ben Berger is editing this dashboard")).toBeTruthy();
  fake.set(on(person("Cem Can", { state: "editing" }), person("Ben Berger", { state: "editing" })));
  expect(screen.queryByText(/Cem Can and/)).toBeNull();
});
