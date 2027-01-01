import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PresentPerson } from "../../../api/generated/shapes";
import { HIDDEN_GRACE_MS, LiveClient } from "../../../live/client";
import { FakeSocket } from "../../../test/fakeLive";
import { FIRST_PAUSE_MS, HELD_MS, KEEP_MS, PresenceSession } from "./session";

let visibility: DocumentVisibilityState = "visible";

function setVisibility(state: DocumentVisibilityState) {
  visibility = state;
  document.dispatchEvent(new Event("visibilitychange"));
}

function person(id: string, more: Partial<PresentPerson> = {}): PresentPerson {
  return { id, name: id, state: "watching", since: 0, phone: false, ...more };
}

describe("PresenceSession", () => {
  let sockets: FakeSocket[];
  let client: LiveClient;
  let session: PresenceSession;
  const onOff = vi.fn();
  const last = () => sockets.at(-1) as FakeSocket;
  const joins = () => last().sent.filter((m) => m.type === "join");
  const doings = () => last().sent.filter((m) => m.type === "doing");
  const names = () => session.snapshot.others.map((one) => one.id);

  /** The server's answer to the join on the newest socket. */
  function present(people: PresentPerson[], total = people.length) {
    const id = joins().at(-1)?.id as string;
    last().receive({ type: "presence", id, people, total, hidden: false });
  }

  beforeEach(() => {
    vi.useFakeTimers();
    visibility = "visible";
    vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
    onOff.mockReset();
    sockets = [];
    client = new LiveClient("/live", {
      open: (path) => {
        const socket = new FakeSocket(path);
        sockets.push(socket);
        return socket;
      },
      random: () => 1,
    });
    session = new PresenceSession(client, "d1", "me", false, onOff);
    session.start();
    last().open();
    last().receive({ type: "joined", id: joins()[0]?.id as string, idleAfterMs: 60_000 });
  });

  afterEach(() => {
    session.end();
    client.dispose();
    vi.useRealTimers();
  });

  it("joins the dashboard and holds the others, without the caller", () => {
    expect(joins()).toEqual([
      { type: "join", id: "a1", dashboardId: "d1", phone: false, state: "watching", idle: false },
    ]);
    present([person("me"), person("jonas", { state: "editing" })], 61);
    expect(names()).toEqual(["jonas"]);
    expect(session.snapshot.total).toBe(60);
  });

  it("says what the person does, at most once a second and only when it changed", () => {
    vi.advanceTimersByTime(2_000);
    session.doing({ state: "editing" });
    vi.advanceTimersByTime(0);
    session.doing({ state: "editing", panelId: "p1" });
    session.doing({ state: "editing", panelId: "p2" });
    vi.advanceTimersByTime(999);
    expect(doings()).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(doings().at(-1)).toEqual({
      type: "doing",
      id: "a1",
      state: "editing",
      panelId: "p2",
      idle: false,
    });
    session.doing({ state: "editing", panelId: "p2" });
    vi.advanceTimersByTime(5_000);
    expect(doings()).toHaveLength(2);
  });

  it("is idle after the server's time without input, and back with the next one", () => {
    vi.advanceTimersByTime(59_000);
    window.dispatchEvent(new Event("keydown"));
    vi.advanceTimersByTime(59_000);
    expect(doings()).toHaveLength(0);
    vi.advanceTimersByTime(1_001);
    expect(doings().at(-1)).toMatchObject({ idle: true });
    window.dispatchEvent(new Event("pointermove"));
    vi.advanceTimersByTime(1_000);
    expect(doings().at(-1)).toMatchObject({ idle: false });
  });

  it("stays in a hidden tab, as idle", () => {
    setVisibility("hidden");
    vi.advanceTimersByTime(HIDDEN_GRACE_MS + 1_000);
    expect(last().closedWith).toBeUndefined();
    expect(doings().at(-1)).toMatchObject({ idle: true });
    setVisibility("visible");
    vi.advanceTimersByTime(1_000);
    expect(doings().at(-1)).toMatchObject({ idle: false });
  });

  it("shows several who come within a second together", () => {
    const seen = vi.fn();
    present([person("me"), person("a")]);
    const stop = session.watch(seen);
    present([person("me"), person("a"), person("b")]);
    present([person("me"), person("a"), person("b"), person("c")]);
    expect(names()).toEqual(["a"]);
    vi.advanceTimersByTime(1_000);
    expect(names()).toEqual(["a", "b", "c"]);
    expect(seen).toHaveBeenCalledTimes(1);
    stop();
  });

  it("keeps the others over a short drop, joins again, and lets them go after a longer one", () => {
    present([person("me"), person("a")]);
    session.doing({ state: "editing" });
    last().drop(1006);
    vi.advanceTimersByTime(1_000);
    expect(sockets).toHaveLength(2);
    last().open();
    expect(joins()).toEqual([expect.objectContaining({ state: "editing" })]);
    expect(names()).toEqual(["a"]);
    present([person("me"), person("b")]);
    vi.advanceTimersByTime(KEEP_MS);
    expect(names()).toEqual(["b"]);
    last().drop(1006);
    vi.advanceTimersByTime(KEEP_MS);
    expect(session.snapshot.state).toBe("off");
  });

  it("says when the person has too many windows open, or the server too many connections", () => {
    last().drop(4029, "live.too_many");
    expect(session.snapshot.state).toBe("tooMany");
    vi.advanceTimersByTime(1_000);
    last().open();
    expect(session.snapshot.state).toBe("tooMany");
    last().drop(4029, "live.server_busy");
    expect(session.snapshot.state).toBe("busy");
    vi.advanceTimersByTime(2_000);
    last().open();
    present([person("me"), person("a")]);
    expect(names()).toEqual(["a"]);
  });

  it("goes quietly when presence is switched off, and does not join again", () => {
    present([person("me"), person("a")]);
    last().receive({
      type: "error",
      id: "a1",
      error: { code: "forbidden", message: "off", reason: "live.presence_off" },
    });
    expect(session.snapshot.state).toBe("off");
    expect(onOff).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(60_000);
    expect(sockets).toHaveLength(1);
    expect(joins()).toHaveLength(1);
  });

  describe("after the server ended the join", () => {
    const endJoin = () =>
      last().receive({
        type: "error",
        id: joins().at(-1)?.id as string,
        error: { code: "busy", message: "busy", reason: "live.check_failed" },
      });
    const joined = () =>
      last().receive({ type: "joined", id: joins().at(-1)?.id as string, idleAfterMs: 60_000 });

    /** Every join of the session; without one the connection closes, and the next opens a new one. */
    const allJoins = () => {
      if (last().readyState === 0) {
        last().open();
      }
      return sockets.flatMap((socket) => socket.sent.filter((m) => m.type === "join"));
    };

    it("joins again when the dashboard was read or the window is back, not by itself", () => {
      present([person("me"), person("a")]);
      endJoin();
      expect(session.snapshot.state).toBe("off");
      vi.advanceTimersByTime(FIRST_PAUSE_MS);
      expect(allJoins()).toHaveLength(1);
      session.tryAgain();
      vi.advanceTimersByTime(0);
      expect(allJoins()).toHaveLength(2);
      joined();
      present([person("me"), person("b")]);
      expect(names()).toEqual(["b"]);
      session.tryAgain();
      vi.advanceTimersByTime(FIRST_PAUSE_MS);
      expect(allJoins()).toHaveLength(2);

      endJoin();
      vi.advanceTimersByTime(2 * FIRST_PAUSE_MS);
      setVisibility("hidden");
      setVisibility("visible");
      vi.advanceTimersByTime(0);
      expect(allJoins()).toHaveLength(3);
    });

    it("waits twice as long each time, and starts over once a join has held", () => {
      endJoin();
      session.tryAgain();
      session.tryAgain();
      vi.advanceTimersByTime(FIRST_PAUSE_MS - 1);
      expect(allJoins()).toHaveLength(1);
      vi.advanceTimersByTime(1);
      expect(allJoins()).toHaveLength(2);
      endJoin();
      session.tryAgain();
      vi.advanceTimersByTime(2 * FIRST_PAUSE_MS - 1);
      expect(allJoins()).toHaveLength(2);
      vi.advanceTimersByTime(1);
      expect(allJoins()).toHaveLength(3);
      joined();
      vi.advanceTimersByTime(HELD_MS);
      endJoin();
      session.tryAgain();
      vi.advanceTimersByTime(FIRST_PAUSE_MS);
      expect(allJoins()).toHaveLength(4);
    });

    it("does not join any more once the page is left", () => {
      endJoin();
      session.tryAgain();
      session.end();
      vi.advanceTimersByTime(FIRST_PAUSE_MS);
      expect(allJoins()).toHaveLength(1);
    });
  });

  it("leaves with the page", () => {
    session.end();
    expect(last().sent.at(-1)).toEqual({ type: "unsubscribe", id: "a1" });
  });
});
