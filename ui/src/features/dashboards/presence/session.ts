import type { LiveMessage, PresenceState, PresentPerson } from "../../../api/generated/shapes";
import { type Attachment, HIDDEN_GRACE_MS, type LiveClient } from "../../../live/client";

/** What the person does in this window, as the others see it. */
export interface Activity {
  state: PresenceState;
  panelId?: string | undefined;
}

/** Who has the dashboard open, as one window knows it. */
export interface Present {
  /**
   * `on`; `tooMany`: the person has too many windows open, `busy`: the server holds no more
   * connections, so this window got none; `off`: nobody is shown (not connected yet, or presence
   * is off).
   */
  state: "on" | "tooMany" | "busy" | "off";
  /** The others: who edits first, then the latest arrivals; the caller is not among them. */
  others: readonly PresentPerson[];
  /** How many others, those the server does not name included. */
  total: number;
  /** The caller does not want to be shown, and so sees nobody either. */
  hidden: boolean;
}

export const NOBODY: Present = { state: "off", others: [], total: 0, hidden: false };

/** The bubbles stay this long without a connection, so a short drop or a restart shows nothing. */
export const KEEP_MS = 10_000;
/** At most one change a second reaches the others; what changes faster is said once, at the end. */
const SAY_EVERY_MS = 1_000;
/** What changes within this time is shown at once. */
const TOGETHER_MS = 1_000;
/** A refusal for joining too fast passes after a moment. */
const JOIN_AGAIN_MS = 3_000;
/**
 * After the server ended a join, the next one waits at least this long, twice as long each time
 * up to the longest, and starts over once a join has held for `HELD_MS`.
 */
export const FIRST_PAUSE_MS = 5_000;
export const LONGEST_PAUSE_MS = 5 * 60_000;
export const HELD_MS = 60_000;
/** What counts as doing something in the window. */
const INPUT_EVENTS = ["pointermove", "pointerdown", "keydown", "wheel"] as const;

/** Why the connection was refused, where the page says so in place of the people. */
const REFUSED: ReadonlyMap<string, Present["state"]> = new Map([
  ["live.too_many", "tooMany"],
  ["live.server_busy", "busy"],
]);

/**
 * One window's presence on a dashboard (docs/api/live.md, "Presence"): says that it is open and
 * what the person does, and holds who else is there. It lives outside React, so a person who
 * comes, goes or edits redraws the bubbles and never the dashboard.
 */
export class PresenceSession {
  private present: Present = NOBODY;
  private readonly watchers = new Set<() => void>();
  private activity: Activity = { state: "watching" };
  private idle = false;
  private idleAfterMs = 5 * 60_000;
  private lastInput = Date.now();
  private said = "";
  private saidAt = 0;
  private attachment: Attachment | undefined;
  private unwatch: (() => void) | undefined;
  private sayTimer: ReturnType<typeof setTimeout> | undefined;
  private idleTimer: ReturnType<typeof setTimeout> | undefined;
  private keepTimer: ReturnType<typeof setTimeout> | undefined;
  private againTimer: ReturnType<typeof setTimeout> | undefined;
  /** When the server ended the join, while there is no other; and the pause after that. */
  private endedAt: number | undefined;
  private pauseMs = 0;
  private joinedAt: number | undefined;
  /** What comes within a second of the last change waits and is shown together. */
  private togetherTimer: ReturnType<typeof setTimeout> | undefined;
  private waiting: Present | undefined;
  private shownAt = 0;

  constructor(
    private readonly client: LiveClient,
    private readonly dashboardId: string,
    private readonly meId: string,
    private readonly phone: boolean,
    /** Presence was switched off, on the server or in the organization. */
    private readonly onOff: () => void,
  ) {}

  get snapshot(): Present {
    return this.present;
  }

  readonly watch = (onChange: () => void): (() => void) => {
    this.watchers.add(onChange);
    return () => {
      this.watchers.delete(onChange);
    };
  };

  start(): void {
    this.unwatch = this.client.watch(this.onConnection);
    this.lastInput = Date.now();
    this.idle = document.visibilityState === "hidden";
    for (const name of INPUT_EVENTS) {
      window.addEventListener(name, this.onInput, { passive: true, capture: true });
    }
    document.addEventListener("visibilitychange", this.onVisibility);
    this.join();
    this.waitForIdle();
  }

  end(): void {
    this.attachment?.end();
    this.attachment = undefined;
    this.unwatch?.();
    for (const name of INPUT_EVENTS) {
      window.removeEventListener(name, this.onInput, { capture: true });
    }
    document.removeEventListener("visibilitychange", this.onVisibility);
    for (const timer of [this.sayTimer, this.idleTimer, this.keepTimer, this.againTimer]) {
      clearTimeout(timer);
    }
    this.sayTimer = undefined;
    this.idleTimer = undefined;
    this.keepTimer = undefined;
    this.againTimer = undefined;
    this.endedAt = undefined;
    this.show(NOBODY);
  }

  /**
   * Joins again after the server ended the join (a check that failed, rights lost and given back):
   * called when something says it may work again, the dashboard read once more or the window back.
   */
  tryAgain(): void {
    if (this.endedAt !== undefined && this.againTimer === undefined) {
      this.joinIn(Math.max(0, this.endedAt + this.pauseMs - Date.now()));
    }
  }

  /** What the person does now; said once it differs from what was said before. */
  doing(activity: Activity): void {
    this.activity = activity;
    this.say();
  }

  private joinIn(ms: number): void {
    this.againTimer = setTimeout(() => {
      this.againTimer = undefined;
      this.endedAt = undefined;
      this.join();
    }, ms);
  }

  private ended(): void {
    const held = this.joinedAt !== undefined && Date.now() - this.joinedAt >= HELD_MS;
    this.pauseMs =
      held || this.pauseMs === 0 ? FIRST_PAUSE_MS : Math.min(this.pauseMs * 2, LONGEST_PAUSE_MS);
    this.joinedAt = undefined;
    this.endedAt = Date.now();
  }

  private join(): void {
    this.attachment = this.client.attach(
      () => {
        this.said = this.doingText();
        this.saidAt = Date.now();
        return {
          type: "join",
          dashboardId: this.dashboardId,
          phone: this.phone,
          ...this.now(),
        };
      },
      {
        onMessage: this.onMessage,
        onError: (error) => {
          if (this.client.state.state === "stopped") {
            // The session or the membership ended; who starts live again is there again.
            this.show(NOBODY);
            return;
          }
          this.attachment?.end();
          this.attachment = undefined;
          if (error.reason === "live.joins_too_fast") {
            this.joinIn(JOIN_AGAIN_MS);
            return;
          }
          this.ended();
          this.show(NOBODY);
          if (error.reason === "live.presence_off") {
            this.onOff();
          }
        },
      },
      { whileHidden: true },
    );
  }

  private now() {
    const { state, panelId } = this.activity;
    return { state, idle: this.idle, ...(panelId === undefined ? {} : { panelId }) };
  }

  private doingText(): string {
    return JSON.stringify(this.now());
  }

  private say(): void {
    if (this.sayTimer !== undefined || this.doingText() === this.said) {
      return;
    }
    const wait = Math.max(0, this.saidAt + SAY_EVERY_MS - Date.now());
    this.sayTimer = setTimeout(() => {
      this.sayTimer = undefined;
      const text = this.doingText();
      if (text !== this.said) {
        this.said = text;
        this.saidAt = Date.now();
        this.attachment?.send({ type: "doing", ...this.now() });
      }
    }, wait);
  }

  private readonly onMessage = (message: LiveMessage) => {
    if (message.type === "joined") {
      this.joinedAt = Date.now();
      this.idleAfterMs = message.idleAfterMs;
      this.waitForIdle();
    } else if (message.type === "presence") {
      this.stopKeeping();
      const others = message.people.filter((person) => person.id !== this.meId);
      this.showTogether({
        state: "on",
        others,
        total: message.total - (message.people.length - others.length),
        hidden: message.hidden,
      });
    }
  };

  private readonly onConnection = () => {
    const { state, reason } = this.client.state;
    if (state === "open") {
      return;
    }
    const refused = reason === undefined ? undefined : REFUSED.get(reason);
    if (refused !== undefined) {
      this.stopKeeping();
      this.show({ ...NOBODY, state: refused });
    } else if (this.present.state === "on" && this.keepTimer === undefined) {
      this.keepTimer = setTimeout(() => {
        this.keepTimer = undefined;
        this.show(NOBODY);
      }, KEEP_MS);
    }
  };

  private stopKeeping(): void {
    clearTimeout(this.keepTimer);
    this.keepTimer = undefined;
  }

  private readonly onInput = () => {
    this.lastInput = Date.now();
    if (this.idle && document.visibilityState !== "hidden") {
      this.setIdle(false);
    }
  };

  private readonly onVisibility = () => {
    this.lastInput = Date.now();
    if (document.visibilityState !== "hidden") {
      this.setIdle(false);
      this.tryAgain();
    }
    this.waitForIdle();
  };

  private setIdle(idle: boolean): void {
    if (idle !== this.idle) {
      this.idle = idle;
      this.say();
    }
    if (!idle) {
      this.waitForIdle();
    }
  }

  /** One timer instead of one per movement of the pointer: it looks again when it runs out. */
  private waitForIdle(): void {
    clearTimeout(this.idleTimer);
    if (this.idle) {
      return;
    }
    const limit = document.visibilityState === "hidden" ? HIDDEN_GRACE_MS : this.idleAfterMs;
    const left = this.lastInput + limit - Date.now();
    if (left <= 0) {
      this.setIdle(true);
      return;
    }
    this.idleTimer = setTimeout(() => this.waitForIdle(), left);
  }

  /** Several who come within a second appear together, so the row moves once. */
  private showTogether(next: Present): void {
    const wait = this.shownAt + TOGETHER_MS - Date.now();
    if (this.present.state !== "on" || wait <= 0) {
      this.show(next);
      return;
    }
    this.waiting = next;
    this.togetherTimer ??= setTimeout(() => this.show(this.waiting ?? next), wait);
  }

  private show(next: Present): void {
    clearTimeout(this.togetherTimer);
    this.togetherTimer = undefined;
    this.waiting = undefined;
    if (next === this.present || (next.state === this.present.state && next.state !== "on")) {
      return;
    }
    this.present = next;
    this.shownAt = Date.now();
    for (const watcher of this.watchers) {
      watcher();
    }
  }
}
