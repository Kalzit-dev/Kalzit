import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { BRANDING_KEY } from "../../../appearance/api";
import { accentShowsOn, checkAccent, isHexColor } from "../../../appearance/contrast";
import { signInPictureUrl } from "../../../appearance/signInDesign";
import { Button } from "../../../components/Button";
import { FileDrop } from "../../../components/FileDrop";
import { type FocusPoint, FocusPointField } from "../../../components/FocusPointField";
import { Notice } from "../../../components/Notice";
import { SegmentedControl } from "../../../components/SegmentedControl";
import { SettingCard, SettingRow } from "../../../components/SettingRow";
import { Slider } from "../../../components/Slider";
import { useI18n } from "../../../i18n/i18n";
import { withBase } from "../../../lib/basePath";
import { formatBytes } from "../../../lib/bytes";
import { formatDateTime } from "../../../lib/regionalFormat";
import { isRecord } from "../../../api/client";
import type { Setting } from "../../admin/api";
import { useNotice } from "../../admin/components/Notice";
import { LoadState } from "../../admin/components/Section";
import { AccentPicker, contrastText, INHERIT, RegistrySettingRow } from "../rows";
import {
  getPictures,
  isGone,
  MAX_PICTURE_BYTES,
  PICTURE_TYPES,
  removePicture,
  restorePicture,
  SMALL_PICTURE,
  signInPageKeys,
  uploadPicture,
} from "./api";
import { closerAccent } from "./closerAccent";
import { type PageContext, PageRow, pageError } from "./page";

export const PICTURE_ROW = "signin.picture";

function pointFrom(value: unknown): FocusPoint {
  return isRecord(value) && typeof value.x === "number" && typeof value.y === "number"
    ? { x: value.x, y: value.y }
    : { x: 50, y: 50 };
}

/** "Bild und Farben": the picture with its focus point and dimming, light or dark, the accent. */
export function PictureGroup({ page }: { page: PageContext }) {
  const pictures = useQuery({ queryKey: signInPageKeys.pictures, queryFn: getPictures });
  const { t } = useI18n();
  if (pictures.data === undefined) {
    return <LoadState error={pictures.error} onRetry={() => void pictures.refetch()} />;
  }
  const { current } = pictures.data;
  const drawing = page.byKey.get("signin.backdrop");
  return (
    <SettingCard>
      <PictureRow page={page} />
      {current === null ? (
        drawing === undefined ? null : (
          <RegistrySettingRow
            setting={drawing}
            rowId={drawing.key}
            changes={page.changes}
            canWrite
            inheritable={false}
            found={page.found === drawing.key}
          />
        )
      ) : (
        <>
          <PageRow
            page={page}
            name="signin.picture_focus"
            layout="stacked"
            shown={() => t("settings.signInPage.focus.middle")}
          >
            {(setting, locked) => {
              const point = pointFrom(setting.value);
              return () => (
                <FocusPointField
                  src={withBase(signInPictureUrl(current.sha256))}
                  value={point}
                  disabled={locked}
                  areaLabel={t("settings.signInPage.focus.area", { ...point })}
                  numbersLabel={t("settings.signInPage.focus.numbers")}
                  xLabel={t("settings.signInPage.focus.x")}
                  yLabel={t("settings.signInPage.focus.y")}
                  onChange={(value) => void page.save(setting.key, [{ setting, value }])}
                />
              );
            }}
          </PageRow>
          <PageRow
            page={page}
            name="signin.picture_dim"
            width="field"
            shown={(value) => t("settings.signInPage.percent", { value: String(value) })}
          >
            {(setting, locked) => (
              <DimSlider
                key={String(setting.value)}
                stored={typeof setting.value === "number" ? setting.value : 30}
                disabled={locked}
                onCommit={(value) => void page.save(setting.key, [{ setting, value }])}
              />
            )}
          </PageRow>
        </>
      )}
      <PageRow page={page} name="signin.scheme" shown={(value) => schemeText(value)}>
        {(setting, locked) => (
          <SegmentedControl
            value={schemeOf(setting.value)}
            disabled={locked}
            options={SCHEMES.map((value) => ({ value, label: schemeText(value) }))}
            onChange={(value) => void page.save(setting.key, [{ setting, value }])}
          />
        )}
      </PageRow>
      <AccentRow page={page} />
    </SettingCard>
  );

  function schemeText(value: unknown): string {
    return t(`settings.signInPage.scheme.${schemeOf(value)}`);
  }
}

const SCHEMES = ["visitor", "light", "dark"] as const;
type Scheme = (typeof SCHEMES)[number];
const schemeOf = (value: unknown): Scheme => SCHEMES.find((known) => known === value) ?? "visitor";

/** Follows the handle at once and saves when it is let go, so a drag is one change. */
function DimSlider({
  stored,
  disabled,
  onCommit,
}: {
  stored: number;
  disabled: boolean;
  onCommit: (value: number) => void;
}) {
  const { t } = useI18n();
  const [value, setValue] = useState(stored);
  const commit = () => {
    if (value !== stored) {
      onCommit(value);
    }
  };
  return (
    <Slider
      min={0}
      max={80}
      step={5}
      value={value}
      valueText={t("settings.signInPage.percent", { value })}
      disabled={disabled}
      onChange={setValue}
      onPointerUp={commit}
      onKeyUp={commit}
      onBlur={commit}
    />
  );
}

/** The accent of these pages alone, with a word when it is only just readable. */
function AccentRow({ page }: { page: PageContext }) {
  const { t, language } = useI18n();
  const scheme = schemeOf(page.byKey.get("signin.scheme")?.value);
  const accent = page.byKey.get("signin.accent")?.value;
  const own = typeof accent === "string" && isHexColor(accent) ? accent : null;
  const check = own === null ? null : checkAccent(own);
  const weakest =
    check === null
      ? null
      : scheme === "light"
        ? check.onLight
        : scheme === "dark"
          ? check.onDark
          : Math.min(check.onLight, check.onDark);
  const weak = weakest !== null && weakest < 4.5;
  const better = weak && own !== null && scheme !== "visitor" ? closerAccent(own, scheme) : null;
  const name = (value: unknown) =>
    value === "" ? t("settings.signInPage.accentServer") : String(value);
  return (
    <PageRow
      page={page}
      name="signin.accent"
      shown={name}
      note={
        own === null ? undefined : (
          <>
            {weak ? `${t("settings.signInPage.accentWeak")} ` : null}
            {contrastText(t, language, own, "settings.preview.contrast")}
          </>
        )
      }
    >
      {(setting: Setting, locked) =>
        (labelled) => (
          <>
            <AccentPicker
              value={setting.value === "" ? INHERIT : String(setting.value)}
              inheritable
              labelled={labelled}
              disabled={locked}
              accepts={(hex) =>
                scheme === "visitor"
                  ? checkAccent(hex)?.passes === true
                  : accentShowsOn(hex, scheme)
              }
              onChange={(value) =>
                void page.save(setting.key, [{ setting, value: value === INHERIT ? "" : value }])
              }
            />
            {better === null ? null : (
              <Button
                size="small"
                onClick={() => void page.save(setting.key, [{ setting, value: better }])}
              >
                {t("settings.signInPage.accentBetter", { color: better })}
              </Button>
            )}
          </>
        )}
    </PageRow>
  );
}

/** The organization's own picture: upload, replace, remove; the one before comes back with Undo. */
function PictureRow({ page }: { page: PageContext }) {
  const { t, language, dateLocale } = useI18n();
  const queryClient = useQueryClient();
  const notice = useNotice();
  const pictures = useQuery({ queryKey: signInPageKeys.pictures, queryFn: getPictures });
  const [error, setError] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const current = pictures.data?.current ?? null;
  const previous = pictures.data?.previous ?? null;

  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: signInPageKeys.pictures }),
      queryClient.invalidateQueries({ queryKey: BRANDING_KEY }),
    ]);

  async function run(work: () => Promise<unknown>, message: string) {
    setError(undefined);
    setBusy(true);
    try {
      await work();
      await refresh();
      notice.show({
        message,
        undo: () => {
          void restorePicture().then(refresh, (failure: unknown) =>
            notice.showError(pageError(t, failure)),
          );
        },
      });
    } catch (failure) {
      if (isGone(failure)) {
        // Someone else took it away first.
        await refresh();
      } else {
        setError(pageError(t, failure));
      }
    } finally {
      setBusy(false);
    }
  }

  function choose(file: File) {
    if (!(PICTURE_TYPES as readonly string[]).includes(file.type)) {
      setError(t("settings.signInPage.picture.wrongType", { name: file.name }));
    } else if (file.size > MAX_PICTURE_BYTES) {
      setError(
        t("settings.signInPage.picture.tooLarge", {
          name: file.name,
          size: formatBytes(file.size, language),
        }),
      );
    } else {
      void run(() => uploadPicture(file), t("settings.signInPage.picture.saved"));
    }
  }

  const small =
    current !== null &&
    (current.width < SMALL_PICTURE.width || current.height < SMALL_PICTURE.height);
  return (
    <SettingRow
      id={PICTURE_ROW}
      label={t("settings.signInPage.picture.label")}
      help={t("settings.signInPage.picture.help")}
      found={page.found === PICTURE_ROW}
      layout="stacked"
    >
      {() => (
        <div className="signin-page__picture">
          <FileDrop
            accept={PICTURE_TYPES.join(",")}
            label={t("settings.signInPage.picture.drop")}
            hint={t("settings.signInPage.picture.limits")}
            busy={busy}
            error={error}
            file={
              current === null
                ? undefined
                : {
                    name:
                      current.fileName === ""
                        ? t("settings.signInPage.picture.unnamed")
                        : current.fileName,
                    detail: t("settings.signInPage.picture.facts", {
                      width: current.width,
                      height: current.height,
                      size: formatBytes(current.bytes, language),
                      date: formatDateTime(dateLocale, current.updatedAt, { dateStyle: "medium" }),
                    }),
                  }
            }
            onFile={choose}
          />
          {current === null && previous === null ? null : (
            <div className="signin-page__actions">
              {current === null ? null : (
                <Button
                  variant="ghost"
                  aria-disabled={busy}
                  onClick={() => {
                    if (!busy) {
                      void run(removePicture, t("settings.signInPage.picture.removed"));
                    }
                  }}
                >
                  {t("settings.signInPage.picture.remove")}
                </Button>
              )}
              {previous === null ? null : (
                <Button
                  variant="ghost"
                  aria-disabled={busy}
                  onClick={() => {
                    if (!busy) {
                      void run(restorePicture, t("settings.signInPage.picture.restored"));
                    }
                  }}
                >
                  {t("settings.signInPage.picture.restore")}
                </Button>
              )}
            </div>
          )}
          {small ? (
            <Notice tone="warning">
              {t("settings.signInPage.picture.small", {
                width: current.width,
                height: current.height,
              })}
            </Notice>
          ) : null}
        </div>
      )}
    </SettingRow>
  );
}
