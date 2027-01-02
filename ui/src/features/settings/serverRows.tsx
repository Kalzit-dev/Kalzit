import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { Button } from "../../components/Button";
import { Input } from "../../components/Field";
import { IconButton } from "../../components/IconButton";
import { SettingRow } from "../../components/SettingRow";
import { useI18n } from "../../i18n/i18n";
import { isComposingKey } from "../../lib/ime";
import { adminKeys, listServerSettings, type Setting, updateServerSetting } from "../admin/api";
import { ConflictDialog, useSettingChanges } from "../admin/components/Settings";
import { settingText } from "../admin/settingTexts";
import { resetSetting } from "./api";
import {
  type Changes,
  LockedControl,
  lockHint,
  RegistrySettingRow,
  settingState,
  shownValue,
} from "./rows";
import { useFoundRow } from "./SectionPage";
import "./settings.css";
import "./settings075.css";

/**
 * The server's settings with their changes, for a section that draws some rows itself: every
 * change applies at once with undo, a value from kalzit.toml or the environment is locked, and a
 * refusal shows at its row (the same as the plain sections of `SectionPage`).
 */
export function useServerRows() {
  const queryKey = adminKeys.serverSettings;
  const settings = useQuery({ queryKey, queryFn: listServerSettings });
  const changes = useSettingChanges({
    queryKey,
    patch: (key, value, version) => updateServerSetting(key, value, version),
    reset: (key, version) => resetSetting({ kind: "server" }, key, version),
  });
  const byKey = new Map((settings.data ?? []).map((setting) => [setting.key, setting]));
  return { settings, changes, byKey, queryClient: useQueryClient() };
}

/** A plain row of a setting, as the plain sections draw it. */
export function PlainRow({
  setting,
  changes,
  note,
}: {
  setting: Setting | undefined;
  changes: Changes;
  note?: ReactNode;
}) {
  const found = useFoundRow();
  if (setting === undefined) {
    return null;
  }
  return (
    <RegistrySettingRow
      setting={setting}
      rowId={setting.key}
      changes={changes}
      canWrite
      inheritable={false}
      found={found === setting.key}
      note={note}
    />
  );
}

/** The conflict dialog of a section's changes, once per section. */
export function RowsConflict({ changes }: { changes: Changes }) {
  return (
    <ConflictDialog
      conflict={changes.conflict}
      onKeepStored={changes.keepStored}
      onOverwrite={changes.overwrite}
    />
  );
}

/**
 * A setting that is a list of short texts (origins, header names, domains): the entries, each
 * with a button to take it out, and one field to add another. An entry the page knows the server
 * would refuse is not sent; the reason stands under the field.
 */
export function EntriesRow({
  setting,
  changes,
  placeholder,
  check,
  normalize = (text) => text,
  note,
}: {
  setting: Setting | undefined;
  changes: Changes;
  placeholder: string;
  /** Why the entry cannot be added; null when it can. */
  check: (entry: string) => string | null;
  /** The entry as it is stored (a domain in lower case). */
  normalize?: (entry: string) => string;
  note?: ReactNode;
}) {
  const { t, language, timeZone } = useI18n();
  const found = useFoundRow();
  const [draft, setDraft] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  if (setting === undefined) {
    return null;
  }
  // With what is still being saved: the next entry goes on top of it, not in its place.
  const value = changes.current(setting);
  const items = Array.isArray(value) ? (value as unknown[]).map(String) : [];
  const text = settingText(t, setting);
  const locked = lockHint(t, setting) !== undefined;
  const rejected = changes.rejected?.key === setting.key ? changes.rejected.message : undefined;
  const error = problem ?? rejected;
  function add() {
    const entry = normalize(draft.trim());
    if (entry === "" || setting === undefined) {
      return;
    }
    const refused = check(entry);
    setProblem(refused);
    if (refused !== null) {
      return;
    }
    setDraft("");
    if (!items.includes(entry)) {
      void changes.apply(setting, [...items, entry]).then((outcome) => {
        // Not stored: it comes back for another try, unless the next one is being typed.
        if (outcome === "failed" || outcome === "refused") {
          setDraft((typed) => (typed === "" ? entry : typed));
        }
      });
    }
  }
  return (
    <SettingRow
      id={setting.key}
      label={text.label ?? setting.key}
      help={text.description}
      note={note}
      state={settingState(t, setting, changes, (value) =>
        shownValue(t, setting.key, value, { language, timeZone }),
      )}
      error={locked ? undefined : error}
      layout="stacked"
      found={found === setting.key}
    >
      {(labelled) => {
        const body = (
          <div className="s75-entries">
            {items.length === 0 ? null : (
              <ul className="s75-entries__list" aria-labelledby={labelled["aria-labelledby"]}>
                {items.map((item) => (
                  <li key={item} className="s75-entry">
                    <span className="s75-entry__text">{item}</span>
                    {locked ? null : (
                      <IconButton
                        icon="close"
                        label={t("ai.chat.removeSource", { name: item })}
                        onClick={() =>
                          void changes.apply(
                            setting,
                            items.filter((other) => other !== item),
                          )
                        }
                      />
                    )}
                  </li>
                ))}
              </ul>
            )}
            <span className="s75-entries__add">
              <Input
                mono
                value={draft}
                placeholder={placeholder}
                spellCheck={false}
                autoComplete="off"
                {...labelled}
                onChange={(event) => {
                  setDraft(event.currentTarget.value);
                  setProblem(null);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !isComposingKey(event)) {
                    event.preventDefault();
                    add();
                  }
                }}
              />
              <Button disabled={draft.trim() === ""} onClick={add}>
                {t("admin.members.addSubmit")}
              </Button>
            </span>
          </div>
        );
        return locked ? <LockedControl>{body}</LockedControl> : body;
      }}
    </SettingRow>
  );
}
