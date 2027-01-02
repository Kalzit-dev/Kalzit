import { type QueryKey, useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { isApiError } from "../../../api/client";
import { Button } from "../../../components/Button";
import { Dialog } from "../../../components/Dialog";
import { useI18n } from "../../../i18n/i18n";
import { rangeLabel } from "../../dashboards/rangeLabel";
import type { TextRange } from "../../dashboards/timeRange";
import { sourceToUndo } from "../../settings/api";
import { isLockedSetting, isSetting, type Setting } from "../api";
import { errorText } from "../errors";
import { SETTING_ERRORS, settingName } from "../settingTexts";
import { formatValue } from "./format";
import { useNotice } from "./Notice";
import "../admin.css";

interface SaveInput {
  key: string;
  value: unknown;
  previous: unknown;
  /** Where the value before this change came from; undo resets a `default`. */
  previousSource: string;
  version: number;
  /** Remove the stored value instead of writing `value` (the undo of such a change). */
  reset?: boolean;
}

/**
 * A save waiting its turn: a change made in the page (sent with the version current when it
 * starts), or a save whose version is already fixed (undo, "overwrite" in the conflict dialog).
 */
type Job = (
  | {
      kind: "change";
      key: string;
      value: unknown;
      reset?: boolean;
      /** The version the save it builds on was answered with; none when it builds on the stored value. */
      version?: number;
    }
  | { kind: "fixed"; input: SaveInput }
) & {
  done?: (outcome: ChangeOutcome) => void;
  /** Another save was on its way when it was made. */
  waited?: boolean;
};

/**
 * How a change ended. `refused`: the server does not take the value, which its row says;
 * `failed`: it was not saved for another reason, so the same value may be sent again;
 * `superseded`: a later change of the same setting took its place before it was sent.
 */
export type ChangeOutcome =
  | "saved"
  | "refused"
  | "failed"
  | "conflict"
  | "cancelled"
  | "superseded";

interface Conflict {
  key: string;
  mine: unknown;
  stored: unknown;
  storedSource: string;
  version: number;
}

/** Settings that hold a time range: chosen with the dashboards' time range picker, not as JSON. */
const TIME_RANGE_SETTINGS: ReadonlySet<string> = new Set(["dashboards.default_time_range"]);

function isTextRange(value: unknown): value is TextRange {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { from?: unknown }).from === "string" &&
    typeof (value as { to?: unknown }).to === "string"
  );
}

/** A value as the settings list shows it: a time range by its name, anything else as JSON. */
function useShownValue(): (key: string, value: unknown) => string {
  const { dateLocale, t, timeZone } = useI18n();
  return (key, value) =>
    TIME_RANGE_SETTINGS.has(key) && isTextRange(value)
      ? rangeLabel(t, dateLocale, value, timeZone)
      : formatValue(value);
}

/**
 * Settings apply as soon as a value is committed, with undo. Undo names the version the change
 * produced, so when someone else saved in between it ends in a version conflict like any other
 * change: the conflict dialog shows both values and lets the user keep the stored one or
 * overwrite it on purpose.
 */
/** A change the person called off before it was sent (a warning they did not confirm). */
export class ChangeCancelled extends Error {
  constructor() {
    super("change cancelled");
    this.name = "ChangeCancelled";
  }
}

export function useSettingChanges({
  queryKey,
  patch,
  reset,
  reasonText,
}: {
  queryKey: QueryKey;
  patch: (key: string, value: unknown, version: number) => Promise<Setting>;
  /**
   * Removes the stored value so the default applies again. Undo of a change to a setting that
   * had no value of its own uses it, so undo does not store a copy of the default.
   */
  reset?: (key: string, version: number) => Promise<Setting>;
  /**
   * The text of a refusal that carries a reason (`ai.enable_needs_tested_provider`), shown at
   * the setting's field like a rejected value; undefined leaves the error to the generic text.
   */
  reasonText?: (error: unknown) => string | undefined;
}) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const notice = useNotice();
  const [conflict, setConflict] = useState<Conflict | null>(null);
  // A value the server rejected, shown at its setting's field.
  const [rejected, setRejected] = useState<{ key: string; message: string } | null>(null);
  // Every save goes through this queue, so only one runs at a time and each starts from the
  // versions the one before it left. A change committed while a save is on its way waits here
  // (the latest per setting) instead of being dropped; undo and "overwrite" wait their turn too.
  const queue = useRef<Job[]>([]);
  const running = useRef<Job | null>(null);
  // The value each setting gets once its save is through: a control shows it at once and a next
  // change builds on it, not on the stored value, which is older until the answer is there.
  const [waiting, setWaiting] = useState<ReadonlyMap<string, unknown>>(new Map());
  // Counts the values given up per setting, so its field shows the stored value again.
  const [discarded, setDiscarded] = useState<Readonly<Record<string, number>>>({});
  // A save can end after its page was left: its refusal has no row then.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  function enqueue(job: Job) {
    if (job.kind === "change") {
      forget(job.key, "superseded");
    }
    queue.current.push({ ...job, waited: running.current !== null });
    pump();
    showWaiting();
  }

  /**
   * Drops the changes still waiting for `key`: a newer one takes their place, or an error or a
   * conflict is about to be shown.
   */
  function forget(key: string, outcome: ChangeOutcome) {
    const dropped = queue.current.filter((j) => j.kind === "change" && j.key === key);
    queue.current = queue.current.filter((j) => !dropped.includes(j));
    for (const job of dropped) {
      job.done?.(outcome);
    }
  }

  function showWaiting() {
    const values = new Map<string, unknown>();
    for (const job of [running.current, ...queue.current]) {
      if (job !== null) {
        const { key, value } = job.kind === "change" ? job : job.input;
        values.set(key, value);
      }
    }
    setWaiting(values);
  }

  function pump() {
    if (running.current !== null) {
      return;
    }
    const job = queue.current.shift();
    if (job === undefined) {
      return;
    }
    let input: SaveInput;
    if (job.kind === "change") {
      // The version is read when the change is sent, after the save before it has settled.
      const setting = queryClient.getQueryData<Setting[]>(queryKey)?.find((s) => s.key === job.key);
      if (setting === undefined) {
        job.done?.("failed");
        pump();
        return;
      }
      // Changed and changed back before it was sent: there is nothing to save or to undo.
      if (
        job.waited === true &&
        job.reset !== true &&
        JSON.stringify(job.value) === JSON.stringify(setting.value)
      ) {
        job.done?.("saved");
        pump();
        return;
      }
      input = {
        key: job.key,
        value: job.value,
        previous: setting.value,
        previousSource: sourceToUndo(setting.source, setting.value, setting.default),
        // Not the one read again after the save before it: someone else's change that came between
        // the two is a conflict, for this value was made without it.
        version: job.version ?? setting.version,
        ...(job.reset === undefined ? {} : { reset: job.reset }),
      };
    } else {
      input = job.input;
    }
    running.current = job;
    void save
      .mutateAsync(input)
      // Errors are shown by the mutation's onError.
      .then((saved) => {
        for (const next of queue.current) {
          if (next.kind === "change" && next.key === saved.key) {
            next.version = saved.version;
          }
        }
        return "saved" as const;
      }, outcomeOf)
      .then((outcome) => {
        running.current = null;
        pump();
        showWaiting();
        job.done?.(outcome);
      });
  }

  function outcomeOf(error: unknown): ChangeOutcome {
    if (error instanceof ChangeCancelled) {
      return "cancelled";
    }
    if (isApiError(error, "version_conflict")) {
      return "conflict";
    }
    return (isApiError(error, "validation") && error.field === "value") ||
      reasonText?.(error) !== undefined
      ? "refused"
      : "failed";
  }

  /** The value a setting has, or gets with the saves that are on their way. */
  function current(setting: Setting): unknown {
    return waiting.has(setting.key) ? waiting.get(setting.key) : setting.value;
  }

  const save = useMutation({
    mutationFn: (input: SaveInput) =>
      input.reset === true && reset !== undefined
        ? reset(input.key, input.version)
        : patch(input.key, input.value, input.version),
    onSuccess: async (saved, { previous, previousSource }) => {
      setRejected(null);
      await queryClient.invalidateQueries({ queryKey });
      notice.show({
        message: t("admin.settings.saved", { name: settingName(t, saved.key) }),
        // A value that kalzit.toml or the environment sets in the meantime cannot be undone here.
        undo: isLockedSetting(saved)
          ? undefined
          : () =>
              enqueue({
                kind: "fixed",
                input: {
                  key: saved.key,
                  value: previous,
                  previous: saved.value,
                  previousSource: saved.source,
                  version: saved.version,
                  reset: previousSource === "default",
                },
              }),
      });
    },
    onError: (error, { key, value }) => {
      // A later change of the same setting would go over what this error (or the conflict
      // dialog) is about.
      forget(key, "failed");
      if (error instanceof ChangeCancelled) {
        return;
      }
      const reason = isApiError(error, "version_conflict") ? undefined : reasonText?.(error);
      const text = reason ?? errorText(t, error, SETTING_ERRORS);
      if (!mounted.current) {
        // The page was left: neither its row nor the conflict dialog can say it any more.
        notice.showError(t("admin.settings.notSaved", { name: settingName(t, key), reason: text }));
        return;
      }
      if (reason !== undefined || (isApiError(error, "validation") && error.field === "value")) {
        notice.clear();
        setRejected({ key, message: text });
        return;
      }
      if (!isApiError(error, "version_conflict")) {
        notice.showError(text);
        return;
      }
      // The conflict answer carries the stored setting as `current`.
      const stored = error.current;
      if (!isSetting(stored) || stored.key !== key) {
        // Without the stored value there is nothing to compare; say so instead.
        notice.showError(t("errors.invalid_response"));
        return;
      }
      notice.clear();
      // Show the stored value in the list at once, then refresh the rest in the background.
      queryClient.setQueryData<Setting[]>(queryKey, (settings) =>
        settings?.map((setting) => (setting.key === key ? stored : setting)),
      );
      void queryClient.invalidateQueries({ queryKey });
      setConflict({
        key,
        mine: value,
        stored: stored.value,
        storedSource: stored.source,
        version: stored.version,
      });
    },
  });

  return {
    notice,
    conflict,
    rejected,
    current,
    /** How often a typed value of the setting was given up for the stored one. */
    discarded: (key: string) => discarded[key] ?? 0,
    apply: (setting: Setting, value: unknown): Promise<ChangeOutcome> => {
      setRejected(null);
      return new Promise((done) => {
        enqueue({ kind: "change", key: setting.key, value, done });
      });
    },
    /** Takes the stored value away so the default applies again, with undo like any change. */
    reset: (setting: Setting) => {
      setRejected(null);
      enqueue({ kind: "change", key: setting.key, value: setting.default, reset: true });
    },
    /** The refused value was put back; its reason goes. */
    dismiss: () => setRejected(null),
    keepStored: () => {
      if (conflict !== null) {
        const { key } = conflict;
        setDiscarded((counts) => ({ ...counts, [key]: (counts[key] ?? 0) + 1 }));
      }
      setConflict(null);
    },
    overwrite: () => {
      if (conflict !== null) {
        setConflict(null);
        enqueue({
          kind: "fixed",
          input: {
            key: conflict.key,
            value: conflict.mine,
            previous: conflict.stored,
            previousSource: conflict.storedSource,
            version: conflict.version,
          },
        });
      }
    },
  };
}

export function ConflictDialog({
  conflict,
  onKeepStored,
  onOverwrite,
}: {
  conflict: Conflict | null;
  onKeepStored: () => void;
  onOverwrite: () => void;
}) {
  const { t } = useI18n();
  const shown = useShownValue();
  const keepRef = useRef<HTMLButtonElement>(null);
  return (
    <Dialog
      open={conflict !== null}
      title={t("admin.conflict.title")}
      onClose={onKeepStored}
      initialFocus={keepRef}
      footer={
        <>
          <Button ref={keepRef} onClick={onKeepStored}>
            {t("admin.conflict.keepStored")}
          </Button>
          <Button variant="primary" onClick={onOverwrite}>
            {t("admin.conflict.overwrite")}
          </Button>
        </>
      }
    >
      <p>
        {t("admin.conflict.text", { name: conflict === null ? "" : settingName(t, conflict.key) })}
      </p>
      <dl className="admin-conflict">
        <dt>{t("admin.conflict.stored")}</dt>
        <dd>
          <code>{conflict === null ? "" : shown(conflict.key, conflict.stored)}</code>
        </dd>
        <dt>{t("admin.conflict.mine")}</dt>
        <dd>
          <code>{conflict === null ? "" : shown(conflict.key, conflict.mine)}</code>
        </dd>
      </dl>
    </Dialog>
  );
}
