import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getRouteApi, Link } from "@tanstack/react-router";
import { useState } from "react";
import { isApiError } from "../../api/client";
import { BRANDING_KEY, useBranding } from "../../appearance/api";
import { LogoImage } from "../../appearance/BrandMark";
import { logoUrlFor } from "../../appearance/brand";
import { isAccentName } from "../../appearance/contrast";
import { applyLook, lookFrom } from "../../appearance/look";
import { Button, buttonClass } from "../../components/Button";
import { FileButton } from "../../components/FileButton";
import { SettingCard, SettingRow } from "../../components/SettingRow";
import { useI18n } from "../../i18n/i18n";
import { withBase } from "../../lib/basePath";
import { preferencesQuery } from "../../preferences/preferences";
import type { Setting } from "../admin/api";
import { useNotice } from "../admin/components/Notice";
import { ConflictDialog } from "../admin/components/Settings";
import { errorText } from "../admin/errors";
import {
  fileToBase64,
  LOGO_TYPES,
  MAX_LOGO_BYTES,
  removeLogo,
  restoreLogo,
  uploadLogo,
} from "./api";
import { type Changes, contrastText, RegistrySettingRow } from "./rows";
import { useFoundRow } from "./SectionPage";
import { APPEARANCE_ROWS, LOGO_ROW, SIGN_IN_ROW } from "./sections";
import "../../appearance/appearance.css";
import "./settings.css";
import "../admin/admin.css";

const appRoute = getRouteApi("/_app");

/**
 * "Appearance and brand": theme, accent, logo and name, density, font size and language, and the way
 * to the sign-in page's own settings, with a live preview of the look in light and dark beside the card.
 */
export function AppearanceSection({
  settings,
  changes,
}: {
  settings: readonly Setting[];
  changes: Changes;
}) {
  const found = useFoundRow();
  const byKey = new Map(settings.map((setting) => [setting.key, setting]));
  const value = (key: string) => byKey.get(key)?.value;
  return (
    // The frame is the container the layout below asks for its width.
    <div className="settings-appearance-frame">
      <div className="settings-appearance">
        <SettingCard>
          {APPEARANCE_ROWS.map((row) => {
            if (row === LOGO_ROW) {
              return <LogoRow key={row} found={found === row} />;
            }
            if (row === SIGN_IN_ROW) {
              return <SignInRow key={row} found={found === row} />;
            }
            const setting = byKey.get(row);
            return setting === undefined ? null : (
              <RegistrySettingRow
                key={row}
                setting={setting}
                note={row === "appearance.default_theme_dark" ? <OwnThemeNote /> : undefined}
                rowId={row}
                changes={changes}
                canWrite
                inheritable={false}
                found={found === row}
              />
            );
          })}
          <ConflictDialog
            conflict={changes.conflict}
            onKeepStored={changes.keepStored}
            onOverwrite={changes.overwrite}
          />
        </SettingCard>
        <LookPreview
          accent={value("appearance.accent")}
          density={value("appearance.density")}
          fontSize={value("appearance.font_size")}
        />
      </div>
    </div>
  );
}

/**
 * A theme or variant chosen in the profile wins over the default, so changing the default does
 * nothing for its owner; this says so, under the last of the three theme rows (board Themes,
 * frame 7), instead of letting the controls seem broken.
 */
function OwnThemeNote() {
  const { t } = useI18n();
  const { me } = appRoute.useRouteContext();
  const preferences = useQuery(preferencesQuery(me.id));
  const own = preferences.data;
  if (own === undefined || (own.theme ?? own.themeLight ?? own.themeDark) === null) {
    return null;
  }
  return (
    <>
      {t("settings.theme.own")} (
      <Link to="/account/$section" params={{ section: "profile" }}>
        {t("settings.theme.ownLink")}
      </Link>
      ). {t("settings.theme.ownHint")}
    </>
  );
}

function LookPreview({
  accent,
  density,
  fontSize,
}: {
  accent: unknown;
  density: unknown;
  fontSize: unknown;
}) {
  const { t, language } = useI18n();
  const look = lookFrom({ accent, density, fontSize });
  const apply = (element: HTMLElement | null) => {
    if (element !== null) {
      applyLook(element, look);
    }
  };
  return (
    <aside className="settings-preview" aria-label={t("settings.preview.label")}>
      <h3 className="settings-preview__title">{t("settings.preview.title")}</h3>
      <div
        key={`${look.accent}-${look.density}`}
        className="look-preview"
        ref={apply}
        aria-hidden="true"
      >
        <div className="look-preview__rail">
          <span className="look-preview__bar look-preview__bar--strong" />
          <span className="look-preview__bar" />
          <span className="look-preview__bar" />
        </div>
        <div className="look-preview__main">
          <span className="look-preview__heading" />
          <div className="look-preview__card">
            <span className="look-preview__link">{t("settings.preview.link")}</span>
          </div>
          <span className="look-preview__button">{t("settings.preview.button")}</span>
        </div>
      </div>
      <p className="settings-hint">
        {isAccentName(look.accent)
          ? t("settings.preview.vetted")
          : contrastText(t, language, look.accent, "settings.preview.contrast")}
      </p>
    </aside>
  );
}

function LogoRow({ found }: { found: boolean }) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const branding = useBranding();
  const notice = useNotice();
  const [error, setError] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const logo = branding.data?.logo ?? null;

  /** The server keeps the logo before the last change; undo swaps it back. */
  function undoLogo() {
    void restoreLogo().then(
      async () => {
        await queryClient.invalidateQueries({ queryKey: BRANDING_KEY });
        notice.show({ message: t("settings.logo.restored") });
      },
      (failure: unknown) => notice.showError(errorText(t, failure)),
    );
  }

  async function choose(file: File) {
    setError(undefined);
    if (!(LOGO_TYPES as readonly string[]).includes(file.type)) {
      setError(t("settings.logo.wrongType"));
      return;
    }
    if (file.size > MAX_LOGO_BYTES) {
      setError(t("settings.logo.tooLarge"));
      return;
    }
    setBusy(true);
    try {
      await uploadLogo(file.type, await fileToBase64(file));
      await queryClient.invalidateQueries({ queryKey: BRANDING_KEY });
      notice.show({ message: t("settings.logo.saved"), undo: undoLogo });
    } catch (failure) {
      setError(errorText(t, failure));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    try {
      await removeLogo();
      await queryClient.invalidateQueries({ queryKey: BRANDING_KEY });
      notice.show({ message: t("settings.logo.removed"), undo: undoLogo });
    } catch (failure) {
      if (!isApiError(failure, "not_found")) {
        setError(errorText(t, failure));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <SettingRow
      id={LOGO_ROW}
      label={t("settings.logo.label")}
      help={t("settings.logo.description")}
      error={error}
      found={found}
    >
      {() => (
        <div className="settings-logo">
          {logo === null ? null : (
            <span className="settings-logo__tile brand-tile">
              <LogoImage src={withBase(logoUrlFor(logo.sha256))} alt={t("settings.logo.current")} />
            </span>
          )}
          <FileButton
            accept={LOGO_TYPES.join(",")}
            aria-disabled={busy}
            onFile={(file) => void choose(file)}
          >
            {t(logo === null ? "settings.logo.upload" : "settings.logo.replace")}
          </FileButton>
          {logo === null ? null : (
            <Button
              variant="ghost"
              aria-disabled={busy}
              onClick={() => {
                if (!busy) {
                  void remove();
                }
              }}
            >
              {t("settings.logo.remove")}
            </Button>
          )}
        </div>
      )}
    </SettingRow>
  );
}

/** Where the sign-in page is arranged: a page of its own, with a preview. */
function SignInRow({ found }: { found: boolean }) {
  const { t } = useI18n();
  return (
    <SettingRow
      id={SIGN_IN_ROW}
      label={t("settings.signInPage.label")}
      help={t("settings.signInPage.description")}
      found={found}
    >
      {() => (
        <Link
          to="/admin/server/$section"
          params={{ section: "signin-page" }}
          className={buttonClass()}
        >
          {t("settings.signInPage.arrange")}
        </Link>
      )}
    </SettingRow>
  );
}
