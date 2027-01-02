import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { useId, useState } from "react";
import type { Announcement } from "../../../appearance/signInDesign";
import { Button } from "../../../components/Button";
import { Dialog } from "../../../components/Dialog";
import { Notice } from "../../../components/Notice";
import { TabPanel, Tabs } from "../../../components/Tabs";
import { type Language, type MessageKey, useI18n } from "../../../i18n/i18n";
import { usePhone } from "../../../styles/breakpoints";
import type { Setting } from "../../admin/api";
import { useNotice } from "../../admin/components/Notice";
import { ConflictDialog } from "../../admin/components/Settings";
import { ssoKeys } from "../../admin/sso/api";
import { applyBatch } from "../api";
import { type Changes, lockHint } from "../rows";
import { SectionActions } from "../SectionActions";
import {
  getMethods,
  getPictures,
  removePicture,
  restorePicture,
  setMethods,
  signInPageKeys,
} from "./api";
import { bannerFrom, ContentGroup, PAGES_ROW, readable } from "./ContentGroup";
import { LayoutGroup } from "./LayoutGroup";
import { FORM_ROW, METHODS_ROW, MethodsGroup } from "./MethodsGroup";
import { PictureGroup } from "./PictureGroup";
import { pageError, usePageChanges } from "./page";
import { SignInPreview } from "./SignInPreview";
import "./signInPage.css";

const GROUPS = ["picture", "layout", "content", "methods"] as const;
type Group = (typeof GROUPS)[number];

const GROUP_LABEL: Record<Group, MessageKey> = {
  picture: "signInPage.group.picture",
  layout: "signInPage.group.layout",
  content: "signInPage.group.content",
  methods: "signInPage.group.methods",
};

/** The settings each group shows; a link to a row (`#signin.links`) opens its group. */
const GROUP_ROWS: Record<Group, readonly string[]> = {
  picture: [
    "signin.picture",
    "signin.backdrop",
    "signin.picture_focus",
    "signin.picture_dim",
    "signin.scheme",
    "signin.accent",
  ],
  layout: ["signin.form_side", "signin.layout", "signin.logo_size", "signin.logo_position"],
  content: [
    "signin.links",
    PAGES_ROW,
    "signin.banner",
    "signin.texts",
    "signin.welcome",
    "signin.notice",
    "signin.organization",
    "signin.server_name",
    "signin.product_line",
  ],
  methods: [METHODS_ROW, FORM_ROW],
};

function groupOf(hash: string): Group {
  const name = decodeURIComponent(hash.replace(/^#/, ""));
  return GROUPS.find((group) => group === name || GROUP_ROWS[group].includes(name)) ?? "picture";
}

/** What "Alles auf Standard zurücksetzen" resets; the own pages stay, and so do the methods' setup. */
const RESET_KEYS = [
  ...GROUP_ROWS.picture.filter((key) => key !== "signin.picture"),
  ...GROUP_ROWS.layout,
  ...GROUP_ROWS.content.filter((key) => key !== PAGES_ROW),
];

/**
 * Verwaltung > Anmeldeseite (docs/api/sign-in-page.md): how the pages before sign-in look and what
 * they say, in four groups with their own address, and the page itself beside them as a preview.
 * Everything applies at once with undo. A narrow page has the preview below, a phone in a sheet.
 */
export function SignInPageSection({
  settings,
  changes,
  found,
}: {
  settings: readonly Setting[];
  changes: Changes;
  found: string | null;
}) {
  const { t } = useI18n();
  const phone = usePhone();
  const { hash } = useLocation();
  const navigate = useNavigate();
  const tabsId = useId();
  const group = groupOf(hash);
  const page = usePageChanges(settings, changes, found);
  const methods = useQuery({ queryKey: signInPageKeys.methods, queryFn: getMethods });
  const [previewing, setPreviewing] = useState(false);
  const banner = bannerFrom(page.byKey.get("signin.banner")?.value);
  const announce = (language: Language): Announcement => ({
    text: banner === null ? "" : readable(banner.text, language),
    kind: banner?.kind ?? "note",
  });
  const announcement = banner === null ? null : { de: announce("de"), en: announce("en") };

  return (
    <div className="signin-page__body">
      <ResetAll settings={settings} />
      {methods.data?.ignored === true ? (
        <Notice tone="warning">{t("signInPage.ignored")}</Notice>
      ) : null}
      <Tabs
        label={t("signInPage.groups")}
        idBase={tabsId}
        tabs={GROUPS.map((key) => ({ key, label: t(GROUP_LABEL[key]) }))}
        value={group}
        onChange={(next: Group) =>
          void navigate({
            to: "/admin/server/$section",
            params: { section: "signin-page" },
            hash: next === "picture" ? "" : next,
            // Kept: the way back to the phone's list of sections (SettingsLayout.tsx).
            state: true,
            replace: true,
          })
        }
      />
      {phone ? (
        <Button block onClick={() => setPreviewing(true)}>
          {t("signInPage.preview.show")}
        </Button>
      ) : null}
      <div className="signin-page__columns">
        <TabPanel idBase={tabsId} value={group}>
          <div className="signin-page__groups">
            {group === "picture" ? (
              <PictureGroup page={page} />
            ) : group === "layout" ? (
              <LayoutGroup page={page} />
            ) : group === "content" ? (
              <ContentGroup page={page} />
            ) : (
              <MethodsGroup page={page} />
            )}
          </div>
        </TabPanel>
        {phone ? null : <SignInPreview announcement={announcement} />}
      </div>
      {phone && previewing ? (
        <Dialog
          size="large"
          title={t("signInPage.preview.region")}
          onClose={() => setPreviewing(false)}
        >
          <SignInPreview announcement={announcement} phoneFirst />
        </Dialog>
      ) : null}
      <ConflictDialog
        conflict={changes.conflict}
        onKeepStored={changes.keepStored}
        onOverwrite={changes.overwrite}
      />
    </div>
  );
}

/**
 * "Alles auf Standard zurücksetzen": the settings, the order of the methods and the picture, as
 * one step with one Undo. What kalzit.toml or the environment sets stays.
 */
function ResetAll({ settings }: { settings: readonly Setting[] }) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const notice = useNotice();
  const [busy, setBusy] = useState(false);

  const refresh = () =>
    Promise.all(
      [["admin"], ["branding"], ["signInProviders"], ssoKeys.all].map((queryKey) =>
        queryClient.invalidateQueries({ queryKey }),
      ),
    );

  async function reset() {
    setBusy(true);
    const undo: (() => Promise<unknown>)[] = [];
    const back = () => {
      void inTurn(undo)
        .catch((failure: unknown) => notice.showError(pageError(t, failure)))
        .then(refresh);
    };
    try {
      const own = settings.filter(
        (setting) =>
          RESET_KEYS.includes(setting.key) &&
          setting.source === "database" &&
          lockHint(t, setting) === undefined,
      );
      if (own.length > 0) {
        const saved = await applyBatch(
          { kind: "server" },
          own.map(({ key, version }) => ({ key, reset: true, version })),
        );
        undo.push(() =>
          applyBatch(
            { kind: "server" },
            saved.flatMap(({ key, version }) => {
              const before = own.find((setting) => setting.key === key);
              return before === undefined ? [] : [{ key, value: before.value, version }];
            }),
          ),
        );
      }
      const before = await getMethods();
      if (!before.readOnly && (before.arranged || before.passwordForm !== "collapsed")) {
        const saved = await setMethods({
          methods: [],
          passwordForm: "collapsed",
          version: before.version,
        });
        undo.push(() =>
          setMethods({
            methods: before.arranged ? before.methods : [],
            passwordForm: before.passwordForm,
            version: saved.version,
          }),
        );
      }
      if ((await getPictures()).current !== null) {
        await removePicture();
        undo.push(restorePicture);
      }
      notice.show({
        message: t("signInPage.reset.done"),
        undo: undo.length === 0 ? undefined : back,
      });
    } catch (failure) {
      const reason = pageError(t, failure);
      // What was reset before the refusal can still be taken back.
      if (undo.length === 0) {
        notice.showError(reason);
      } else {
        notice.show({ message: t("signInPage.reset.partly", { reason }), undo: back, error: true });
      }
    } finally {
      await refresh();
      setBusy(false);
    }
  }

  return (
    <SectionActions>
      <Button loading={busy} onClick={() => void reset()}>
        {t("signInPage.reset")}
      </Button>
    </SectionActions>
  );
}

async function inTurn(steps: readonly (() => Promise<unknown>)[]): Promise<void> {
  for (const step of steps) {
    await step();
  }
}
