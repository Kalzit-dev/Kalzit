import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { type DragEvent, useState } from "react";
import { Badge } from "../../../components/Badge";
import { Button } from "../../../components/Button";
import { FormDialog } from "../../../components/Dialog";
import { Hint } from "../../../components/Hint";
import { Icon } from "../../../components/Icon";
import { IconButton } from "../../../components/IconButton";
import { List, Row } from "../../../components/List";
import { Notice } from "../../../components/Notice";
import { SegmentedControl } from "../../../components/SegmentedControl";
import { SettingCard, SettingRow } from "../../../components/SettingRow";
import { Switch } from "../../../components/Switch";
import { type Language, type Translate, useI18n } from "../../../i18n/i18n";
import { withBase } from "../../../lib/basePath";
import { writeClipboard } from "../../../lib/clipboard";
import { useNotice } from "../../admin/components/Notice";
import { LoadState } from "../../admin/components/Section";
import { fetchLocalSignIn, ssoKeys } from "../../admin/sso/api";
import {
  getMethods,
  type MethodsInput,
  PASSWORD_FORMS,
  type PageMethod,
  type PageMethods,
  setMethods,
  signInPageKeys,
} from "./api";
import { LanguageFields } from "./LanguageFields";
import { type PageContext, pageError } from "./page";
import "./signInPage.css";

type MethodsChange = (now: PageMethods) => Partial<Omit<MethodsInput, "version">>;

export const METHODS_ROW = "signin.methods";
export const FORM_ROW = "signin.password_form";
const EMERGENCY_PATH = "/anmelden/lokal";

/** Whether visitors see it: what is set here, and not paused or turned off elsewhere. */
export function visible(method: PageMethod, page: PageMethods): boolean {
  if (method.kind === "password") {
    return page.passwordForm !== "hidden" && (page.localSignIn || page.directories.length > 0);
  }
  return method.enabled && method.shown;
}

function methodName(t: Translate, method: PageMethod): string {
  return method.kind === "passkey"
    ? t("signInPage.methods.passkey")
    : method.kind === "password"
      ? t("signInPage.methods.password")
      : method.name;
}

/** What the button says: the label written for it, else the usual words. */
export function buttonText(t: Translate, method: PageMethod, language: Language): string {
  const own = method.label[language].trim();
  if (own !== "") {
    return own;
  }
  return method.kind === "passkey"
    ? t("access.passkey.button")
    : method.kind === "password"
      ? t("access.sso.withPassword")
      : t("access.sso.button", { provider: method.name });
}

/** "Anmeldewege": order, label and whether a way stands on the page; hiding protects nothing. */
export function MethodsGroup({ page }: { page: PageContext }) {
  const { t, language } = useI18n();
  const queryClient = useQueryClient();
  const notice = useNotice();
  const query = useQuery({ queryKey: signInPageKeys.methods, queryFn: getMethods });
  const [editing, setEditing] = useState<PageMethod | null>(null);
  const [dragged, setDragged] = useState<string | null>(null);

  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ssoKeys.all }),
      queryClient.invalidateQueries({ queryKey: ["admin", "server", "settings"] }),
      queryClient.invalidateQueries({ queryKey: ["signInProviders"] }),
    ]);

  const change = useMutation({
    // One after the other: each works on what the one before it left.
    scope: { id: "signin-methods" },
    mutationFn: async ({ change: next }: { change: MethodsChange; undoable: boolean }) => {
      const before = queryClient.getQueryData<PageMethods>(signInPageKeys.methods);
      const now = before ?? (await getMethods());
      const { methods, passwordForm } = now;
      const saved = await setMethods({ methods, passwordForm, ...next(now), version: now.version });
      queryClient.setQueryData(signInPageKeys.methods, saved);
      return { before: now, saved };
    },
    onSuccess: async ({ before }, { undoable }) => {
      await refresh();
      notice.show({
        message: t("signInPage.methods.saved"),
        undo:
          !undoable
            ? undefined
            : () =>
                change.mutate({
                  change: () => ({
                    methods: before.arranged ? before.methods : [],
                    passwordForm: before.passwordForm,
                  }),
                  undoable: false,
                }),
      });
    },
    onError: () => void refresh(),
  });

  if (query.data === undefined) {
    return <LoadState error={query.error} onRetry={() => void query.refetch()} />;
  }
  const data = query.data;
  const { methods, passwordForm } = data;
  const off = data.readOnly;
  const error = change.error === null ? undefined : pageError(t, change.error);
  const firstShown = methods.find((method) => visible(method, data));

  function apply(next: MethodsChange) {
    if (!off) {
      change.mutate({ change: next, undoable: true });
    }
  }

  const replace = (id: string, part: Partial<PageMethod>) =>
    apply((now) => ({
      methods: now.methods.map((one) => (one.id === id ? { ...one, ...part } : one)),
    }));

  /** Puts a method in the place another one has. */
  function move(id: string, place: string | undefined) {
    if (place === undefined || place === id) {
      return;
    }
    apply((now) => {
      const from = now.methods.findIndex((method) => method.id === id);
      const to = now.methods.findIndex((method) => method.id === place);
      const method = now.methods[from];
      return method === undefined || to < 0
        ? {}
        : { methods: now.methods.toSpliced(from, 1).toSpliced(to, 0, method) };
    });
  }

  function facts(method: PageMethod): string {
    if (method.kind === "password" && !data.localSignIn && data.directories.length === 0) {
      return t("signInPage.methods.passwordOff");
    }
    if (!method.enabled) {
      return t(
        method.kind === "passkey" ? "signInPage.methods.passkeyOff" : "signInPage.methods.paused",
      );
    }
    if (!visible(method, data)) {
      return t("signInPage.methods.hidden", { path: `/anmelden?weg=${method.slug}` });
    }
    return t("signInPage.methods.button", { label: buttonText(t, method, language) });
  }

  return (
    <SettingCard>
      <SettingRow
        id={METHODS_ROW}
        label={t("signInPage.methods.label")}
        help={t("signInPage.methods.help")}
        note={<HidingNote />}
        error={error}
        found={page.found === METHODS_ROW}
        layout="stacked"
      >
        {() => (
          <div className="signin-page__stack">
            {data.readOnly ? <Notice icon="lock">{t("signInPage.methods.readOnly")}</Notice> : null}
            <List label={t("signInPage.methods.label")}>
              {methods.map((method, index) => {
                const name = methodName(t, method);
                return (
                  <Row
                    key={method.id}
                    draggable={!off}
                    onDragStart={(event: DragEvent) => {
                      event.dataTransfer.effectAllowed = "move";
                      event.dataTransfer.setData("text/plain", name);
                      setDragged(method.id);
                    }}
                    onDragEnd={() => setDragged(null)}
                    onDragOver={(event: DragEvent) => {
                      if (dragged !== null) {
                        event.preventDefault();
                      }
                    }}
                    onDrop={(event: DragEvent) => {
                      event.preventDefault();
                      if (dragged !== null) {
                        move(dragged, method.id);
                      }
                      setDragged(null);
                    }}
                    leading={<Icon name="grip" />}
                    title={
                      <span className="signin-page__name">
                        {name}
                        {method === firstShown ? (
                          <Badge>{t("signInPage.methods.main")}</Badge>
                        ) : null}
                      </span>
                    }
                    meta={facts(method)}
                    actions={
                      <>
                        <IconButton
                          icon="arrowUp"
                          label={t("signInPage.methods.up", { name })}
                          disabled={off || index === 0}
                          onClick={() => move(method.id, methods[index - 1]?.id)}
                        />
                        <IconButton
                          icon="arrowDown"
                          label={t("signInPage.methods.down", { name })}
                          disabled={off || index === methods.length - 1}
                          onClick={() => move(method.id, methods[index + 1]?.id)}
                        />
                        <IconButton
                          icon="edit"
                          label={t("signInPage.methods.rename", { name })}
                          disabled={off}
                          onClick={() => setEditing(method)}
                        />
                        {method.kind === "password" ? null : (
                          <Switch
                            checked={method.shown}
                            aria-label={t("signInPage.links.show", { name })}
                            disabled={data.readOnly}
                            onChange={(event) =>
                              replace(method.id, { shown: event.currentTarget.checked })
                            }
                          />
                        )}
                      </>
                    }
                  />
                );
              })}
            </List>
            {data.directories.length === 0 ? null : (
              <Hint>
                {t("signInPage.methods.directories", {
                  names: data.directories.join(", "),
                })}
              </Hint>
            )}
          </div>
        )}
      </SettingRow>
      <SettingRow
        id={FORM_ROW}
        label={t("signInPage.methods.form")}
        help={t("signInPage.methods.formHelp")}
        found={page.found === FORM_ROW}
      >
        <SegmentedControl
          value={passwordForm}
          disabled={data.readOnly}
          options={PASSWORD_FORMS.map((value) => ({
            value,
            label: t(`signInPage.methods.form.${value}`),
          }))}
          onChange={(value) => apply(() => ({ passwordForm: value }))}
        />
      </SettingRow>
      <EmergencyRow />
      {editing === null ? null : (
        <LabelDialog
          method={editing}
          onClose={() => setEditing(null)}
          onSave={(label) => {
            setEditing(null);
            replace(editing.id, { label });
          }}
        />
      )}
    </SettingCard>
  );
}

/** Taking a way off the page is not turning it off; where that is done. */
function HidingNote() {
  const { t } = useI18n();
  return (
    <>
      {t("signInPage.methods.noProtection")}{" "}
      <Link to="/admin/server/$section" params={{ section: "signin" }}>
        {t("signInPage.methods.noProtectionLink")}
      </Link>
    </>
  );
}

/** The way in that always exists, in the standard look, whatever is arranged here. */
function EmergencyRow() {
  const { t } = useI18n();
  const notice = useNotice();
  const local = useQuery({ queryKey: ssoKeys.local, queryFn: fetchLocalSignIn });
  const address = `${window.location.origin}${withBase(EMERGENCY_PATH)}`;
  const admin = local.data?.breakGlass?.name;
  return (
    <SettingRow
      label={t("signInPage.emergency.label")}
      help={t("signInPage.emergency.help")}
      note={
        <>
          <span className="signin-page__address">{address}</span>
          {admin === undefined ? null : ` · ${t("signInPage.emergency.admin", { name: admin })}`}
        </>
      }
    >
      {() => (
        <Button
          onClick={() => {
            void writeClipboard(address).then((copied) =>
              copied
                ? notice.show({ message: t("signInPage.emergency.copied") })
                : notice.showError(t("signInPage.emergency.notCopied")),
            );
          }}
        >
          {t("signInPage.emergency.copy")}
        </Button>
      )}
    </SettingRow>
  );
}

function LabelDialog({
  method,
  onSave,
  onClose,
}: {
  method: PageMethod;
  onSave: (label: PageMethod["label"]) => void;
  onClose: () => void;
}) {
  const { t, language } = useI18n();
  const [label, setLabel] = useState(method.label);
  const usual = buttonText(t, { ...method, label: { de: "", en: "" } }, language);
  return (
    <FormDialog
      title={t("signInPage.methods.rename", { name: methodName(t, method) })}
      submitLabel={t("signInPage.save")}
      onClose={onClose}
      onSubmit={() => onSave({ de: label.de.trim(), en: label.en.trim() })}
    >
      <LanguageFields
        label={t("signInPage.methods.labelField")}
        value={label}
        onChange={setLabel}
        max={60}
      />
      <Hint>{t("signInPage.methods.labelHint", { label: usual })}</Hint>
    </FormDialog>
  );
}
