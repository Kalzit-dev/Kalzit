import { useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useRef, useState } from "react";
import { BRANDING_KEY } from "../../../appearance/api";
import { SettingRow, type SettingRowProps } from "../../../components/SettingRow";
import { hasMessage, type Translate, useI18n } from "../../../i18n/i18n";
import { settingText } from "../../admin/adminTexts";
import { adminKeys, type Setting } from "../../admin/api";
import { useNotice } from "../../admin/components/Notice";
import { errorText } from "../../admin/errors";
import { errorReason, reasonText } from "../../datasources/reasons";
import { applyBatch, type BatchChange, undoChange } from "../api";
import { type Changes, lockHint, settingState } from "../rows";

const OWN_REASONS = "sign_in_page.";

/** A refusal in its own words where the server names a reason (contrast, the last method). */
export function pageError(t: Translate, error: unknown): string {
  const reason = errorReason(error);
  if (reason === undefined) {
    return errorText(t, error);
  }
  // The page's own reasons load with it, not with the shared ones of the start catalog.
  if (reason.reason.startsWith(OWN_REASONS)) {
    const key = `signInPage.reason.${reason.reason.slice(OWN_REASONS.length)}`;
    if (hasMessage(key)) {
      return t(key, reason.params);
    }
  }
  return reasonText(t, reason) ?? errorText(t, error);
}

/** A new value for a setting, or `reset` for its default. */
export type Edit = { setting: Setting; value: unknown } | { setting: Setting; reset: true };

type Edits = readonly Edit[] | ((current: Current) => readonly Edit[]);

/** The settings as they are stored now, by their key. */
export type Current = ReadonlyMap<string, Setting>;

const byKeyOf = (settings: readonly Setting[]): Current =>
  new Map(settings.map((setting) => [setting.key, setting]));

/** What every group of the page works with. */
export interface PageContext {
  byKey: Current;
  changes: Changes;
  /** The row a search or a link led to. */
  found: string | null;
  /** The refusal of the last change, at the row it was made in. */
  problem: { row: string; message: string } | null;
  /**
   * Applies the edits together, or none of them, and offers Undo. False when the server refused:
   * the reason then stands at `row`. Changes made while another is saving wait for it; one that
   * changes a part of a value works it out from what is stored by then.
   */
  save: (row: string, edits: Edits, message?: string) => Promise<boolean>;
}

/** The page's changes: several settings that belong together are one step, also for Undo. */
export function usePageChanges(
  settings: readonly Setting[],
  changes: Changes,
  found: string | null,
): PageContext {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const notice = useNotice();
  const [problem, setProblem] = useState<PageContext["problem"]>(null);

  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: adminKeys.serverSettings }),
      queryClient.invalidateQueries({ queryKey: BRANDING_KEY }),
    ]);

  const queue = useRef<Promise<unknown>>(Promise.resolve());
  function save(row: string, edits: Edits, message?: string): Promise<boolean> {
    const turn = queue.current.then(() => apply(row, edits, message));
    queue.current = turn;
    return turn;
  }

  async function apply(row: string, edits: Edits, message?: string): Promise<boolean> {
    const current = byKeyOf(
      queryClient.getQueryData<readonly Setting[]>(adminKeys.serverSettings) ?? settings,
    );
    const asked =
      typeof edits === "function"
        ? edits(current)
        : edits.map((edit) => ({
            ...edit,
            setting: current.get(edit.setting.key) ?? edit.setting,
          }));
    const real = asked.filter(
      (edit) =>
        "reset" in edit || JSON.stringify(edit.value) !== JSON.stringify(edit.setting.value),
    );
    const [first] = real;
    if (first === undefined) {
      setProblem(null);
      return true;
    }
    try {
      const saved = await applyBatch(
        { kind: "server" },
        real.map((edit): BatchChange => {
          const { key, version } = edit.setting;
          return "reset" in edit
            ? { key, reset: true, version }
            : { key, value: edit.value, version };
        }),
      );
      setProblem(null);
      await refresh();
      const undo = () => {
        const back = saved.flatMap((setting) => {
          const before = real.find((edit) => edit.setting.key === setting.key)?.setting;
          return before === undefined ? [] : [undoChange(setting.key, before, setting.version)];
        });
        void applyBatch({ kind: "server" }, back).then(refresh, (failure: unknown) =>
          notice.showError(pageError(t, failure)),
        );
      };
      const name = settingText(t, first.setting).label ?? first.setting.key;
      notice.show({ message: message ?? t("admin.settings.saved", { name }), undo });
      return true;
    } catch (failure) {
      setProblem({ row, message: pageError(t, failure) });
      // Someone else may have changed it: show what is stored now.
      void refresh();
      return false;
    }
  }

  return {
    byKey: byKeyOf(settings),
    changes,
    found,
    problem,
    save,
  };
}

/** One setting of the page as a row: its words, its state, and the refusal of the last change. */
export function PageRow({
  page,
  name,
  shown = String,
  label,
  help,
  error,
  children,
  ...rest
}: {
  page: PageContext;
  /** The setting's key; also the row's id. */
  name: string;
  /** The value in words, for "Default: …". */
  shown?: (value: unknown) => string;
  label?: string;
  help?: ReactNode;
  /** A problem the page itself found. */
  error?: string | undefined;
  /** The control, given the setting and whether the configuration holds it. */
  children: (setting: Setting, locked: boolean) => SettingRowProps["children"];
} & Pick<SettingRowProps, "layout" | "width" | "note">) {
  const { t } = useI18n();
  const setting = page.byKey.get(name);
  if (setting === undefined) {
    return null;
  }
  const texts = settingText(t, setting);
  const refused = page.problem?.row === name ? page.problem.message : undefined;
  return (
    <SettingRow
      id={name}
      label={label ?? texts.label}
      help={help ?? texts.description}
      state={settingState(t, setting, page.changes, shown)}
      error={error ?? refused}
      found={page.found === name}
      {...rest}
    >
      {children(setting, lockHint(t, setting) !== undefined)}
    </SettingRow>
  );
}
