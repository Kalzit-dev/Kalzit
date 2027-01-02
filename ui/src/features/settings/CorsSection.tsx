import { Fragment, useId, useState } from "react";
import { Button } from "../../components/Button";
import { Checkbox } from "../../components/Checkbox";
import { Field, Input } from "../../components/Field";
import { Icon } from "../../components/Icon";
import { Select } from "../../components/Select";
import { SettingCard, SettingRow } from "../../components/SettingRow";
import { useI18n } from "../../i18n/i18n";
import { codeParts } from "../../lib/codeBreaks";
import type { Setting } from "../admin/api";
import { LoadState } from "../admin/components/Section";
import { settingText } from "../admin/settingTexts";
import {
  CORS_METHODS,
  type CorsAnswer,
  type CorsSettings,
  checkOrigin,
  originProblem,
  validHeaderName,
} from "./corsCheck";
import { type Changes, LockedControl, lockHint, settingState } from "./rows";
import { useFoundRow } from "./SectionPage";
import { EntriesRow, PlainRow, RowsConflict, useServerRows } from "./serverRows";

/** A header name as an example in the field; a name of the protocol, the same in every language. */
const HEADER_EXAMPLE = "X-Request-Id";

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? (value as unknown[]).map(String) : [];

/**
 * Verwaltung > CORS (board Settings075.dc.html, frames 1 and 2): which other web pages may call
 * the API from a browser. Off by default; every change applies at once, with undo. An entry the
 * server would refuse is not sent and says why under its field; values from kalzit.toml or the
 * environment are locked and name their source. On the side, an origin is checked against the
 * settings as they are, without a request leaving the page.
 */
export function CorsSection() {
  const { t } = useI18n();
  const { settings, changes, byKey } = useServerRows();
  if (settings.data === undefined) {
    return <LoadState error={settings.error} onRetry={() => void settings.refetch()} />;
  }
  const origins = strings(byKey.get("cors.allowed_origins")?.value);
  const credentials = byKey.get("cors.allow_credentials")?.value === true;
  const current: CorsSettings = {
    enabled: byKey.get("cors.enabled")?.value === true,
    origins,
    methods: strings(byKey.get("cors.allowed_methods")?.value),
    headers: strings(byKey.get("cors.allowed_headers")?.value),
    credentials,
    maxAgeSecs: Number(byKey.get("cors.max_age_secs")?.value ?? 0),
  };
  const originCheck = (entry: string): string | null => {
    const problem = originProblem(entry);
    if (problem === null) return null;
    return problem.reason === "path" || problem.reason === "http"
      ? t(`serverAdmin.cors.${problem.reason}`, { origin: problem.origin })
      : t(`serverAdmin.cors.${problem.reason}`);
  };
  return (
    <div className="s75-wrap">
      <div className="s75-split">
        <SettingCard>
          <PlainRow setting={byKey.get("cors.enabled")} changes={changes} />
          <EntriesRow
            setting={byKey.get("cors.allowed_origins")}
            changes={changes}
            placeholder="https://"
            check={originCheck}
          />
          <MethodsRow setting={byKey.get("cors.allowed_methods")} changes={changes} />
          <EntriesRow
            setting={byKey.get("cors.allowed_headers")}
            changes={changes}
            placeholder={HEADER_EXAMPLE}
            check={(entry) => (validHeaderName(entry) ? null : t("serverAdmin.cors.header"))}
          />
          <PlainRow
            setting={byKey.get("cors.allow_credentials")}
            changes={changes}
            note={
              credentials && origins.some((origin) => origin.includes("*"))
                ? t("serverAdmin.cors.starOff")
                : undefined
            }
          />
          <PlainRow setting={byKey.get("cors.max_age_secs")} changes={changes} />
          <RowsConflict changes={changes} />
        </SettingCard>
        <OriginCheck settings={current} />
      </div>
    </div>
  );
}

/** The methods as boxes: only the six the server knows can be chosen. */
function MethodsRow({ setting, changes }: { setting: Setting | undefined; changes: Changes }) {
  const { t } = useI18n();
  const found = useFoundRow();
  if (setting === undefined) {
    return null;
  }
  // With what is still being saved: the next box goes on top of it, not in its place.
  const chosen = strings(changes.current(setting)).map((method) => method.toUpperCase());
  const text = settingText(t, setting);
  return (
    <SettingRow
      id={setting.key}
      label={text.label ?? setting.key}
      help={text.description}
      state={settingState(t, setting, changes, (value) => strings(value).join(", "))}
      error={changes.rejected?.key === setting.key ? changes.rejected.message : undefined}
      found={found === setting.key}
    >
      {({ "aria-invalid": _invalid, ...labelled }) => {
        const boxes = (
          <fieldset className="settings-checks" {...labelled}>
            {CORS_METHODS.map((method) => (
              <Checkbox
                key={method}
                label={method}
                checked={chosen.includes(method)}
                onChange={(event) =>
                  void changes.apply(
                    setting,
                    CORS_METHODS.filter((name) =>
                      name === method ? event.currentTarget.checked : chosen.includes(name),
                    ),
                  )
                }
              />
            ))}
          </fieldset>
        );
        return lockHint(t, setting) === undefined ? boxes : <LockedControl>{boxes}</LockedControl>;
      }}
    </SettingRow>
  );
}

function OriginCheck({ settings }: { settings: CorsSettings }) {
  const { t } = useI18n();
  const id = useId();
  const [origin, setOrigin] = useState("");
  const [method, setMethod] = useState("GET");
  const [asked, setAsked] = useState<{ origin: string; method: string } | null>(null);
  // The answer follows the settings: a change on the left shows here without asking again.
  const answer: CorsAnswer | null =
    asked === null ? null : checkOrigin(settings, asked.origin, asked.method);
  return (
    <form
      className="s75-side"
      aria-labelledby={`${id}-title`}
      onSubmit={(event) => {
        event.preventDefault();
        if (origin.trim() !== "") setAsked({ origin: origin.trim(), method });
      }}
    >
      <h3 id={`${id}-title`}>{t("serverAdmin.cors.check")}</h3>
      <Field id={`${id}-origin`} label={t("serverAdmin.cors.origin")}>
        <Input
          mono
          value={origin}
          placeholder="https://app.example.com"
          spellCheck={false}
          autoComplete="off"
          onChange={(event) => setOrigin(event.currentTarget.value)}
        />
      </Field>
      <Field id={`${id}-method`} label={t("serverAdmin.cors.method")}>
        <Select value={method} onChange={setMethod}>
          {CORS_METHODS.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </Select>
      </Field>
      <div>
        <Button type="submit" disabled={origin.trim() === ""}>
          {t("admin.updates.step.verify")}
        </Button>
      </div>
      <div role="status" aria-live="polite">
        {answer === null ? null : answer.allowed ? (
          <div className="s75-answer s75-answer--ok">
            <p>
              <Icon name="check" />
              <span>{t("serverAdmin.cors.allowed", { entry: answer.entry })}</span>
            </p>
            {/* Each header on its line; a long one breaks after a comma, never inside a word. */}
            <pre className="s75-code">
              {answer.headers.map(([name, value], index) => (
                <Fragment key={name}>
                  {index === 0 ? null : "\n"}
                  {codeParts(`${name}: ${value}`)}
                </Fragment>
              ))}
            </pre>
          </div>
        ) : (
          <div className="s75-answer">
            <p>
              <Icon name="alert" />
              <span>
                {t(`serverAdmin.cors.refused.${answer.reason}`, { method: asked?.method ?? "" })}
              </span>
            </p>
          </div>
        )}
      </div>
      <p className="s75-muted">{t("serverAdmin.cors.note")}</p>
    </form>
  );
}
