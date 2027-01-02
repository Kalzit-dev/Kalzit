import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { isApiError } from "../../api/client";
import { Badge } from "../../components/Badge";
import { Button } from "../../components/Button";
import { Card, CardBody } from "../../components/Card";
import { Field, FieldError, Input } from "../../components/Field";
import { FieldRow, FormCard } from "../../components/FormCard";
import { Hint } from "../../components/Hint";
import { Notice } from "../../components/Notice";
import { SettingCard, SettingRow } from "../../components/SettingRow";
import { Switch } from "../../components/Switch";
import { hasMessage, type MessageKey, type Translate, useI18n } from "../../i18n/i18n";
import { forgetsTyped } from "../../lib/forgetsTyped";
import { keepTyped } from "../../lib/keepTyped";
import { forgetMapInfo } from "../../panels/map/source";
import { unsavedText, useLeaveGuard } from "../../shell/useLeaveGuard";
import { formatDateTime } from "../admin/components/format";
import { useNotice } from "../admin/components/Notice";
import { LoadState } from "../admin/components/Section";
import { errorText } from "../admin/errors";
import { errorReason, type Reason, reasonText } from "../datasources/reasons";
import {
  getMapAdmin,
  type MapAdminView,
  type MapField,
  type MapTestResult,
  mapAdminKey,
  saveMapSource,
  switchMapImages,
  type TileSourceFields,
  testMapSource,
} from "./mapApi";
import "./mapSection.css";

/**
 * Verwaltung > Karte (board docs/design/blueprint/Graph081.dc.html, frame 17): the source of the
 * map images, for the whole server. Off after installation: maps then draw coordinates over the
 * bundled outlines and Kalzit asks no map service. Switching on opens a form of dependent fields
 * with a test and one explicit Save (as for the mail server); the server stores it only after it
 * loaded an image with exactly these values. Switching off applies at once, with undo.
 */
export function MapSection() {
  const view = useQuery({ queryKey: mapAdminKey, queryFn: getMapAdmin });
  if (view.data === undefined) {
    return <LoadState error={view.error} onRetry={() => void view.refetch()} />;
  }
  return <MapCards view={view.data} />;
}

interface Draft {
  urlTemplate: string;
  attribution: string;
  /** As typed. */
  maxZoom: string;
  cacheMaxMb: string;
  cacheTtlDays: string;
  /** Empty keeps the stored key (same host). */
  key: string;
}

const DEFAULTS: TileSourceFields = {
  urlTemplate: "",
  attribution: "",
  maxZoom: 14,
  cacheMaxMb: 2048,
  cacheTtlDays: 7,
};

function toDraft(source: TileSourceFields | null): Draft {
  const s = source ?? DEFAULTS;
  return {
    urlTemplate: s.urlTemplate,
    attribution: s.attribution,
    maxZoom: String(s.maxZoom),
    cacheMaxMb: String(s.cacheMaxMb),
    cacheTtlDays: String(s.cacheTtlDays),
    key: "",
  };
}

/** A whole number as typed; -1 for anything else, which the server refuses at its field. */
function whole(text: string): number {
  const trimmed = text.trim();
  return /^\d{1,9}$/.test(trimmed) ? Number(trimmed) : -1;
}

function fromDraft(draft: Draft): TileSourceFields {
  return {
    urlTemplate: draft.urlTemplate.trim(),
    attribution: draft.attribution.trim(),
    maxZoom: whole(draft.maxZoom),
    cacheMaxMb: whole(draft.cacheMaxMb),
    cacheTtlDays: whole(draft.cacheTtlDays),
  };
}

const FIELDS: readonly (keyof TileSourceFields)[] = [
  "urlTemplate",
  "attribution",
  "maxZoom",
  "cacheMaxMb",
  "cacheTtlDays",
];
const ERROR_FIELDS: readonly MapField[] = [...FIELDS, "key"];

/** Number fields the browser could not send as numbers are named by the request, not the field. */
const NUMBER_PROBLEMS: Partial<Record<keyof TileSourceFields, MessageKey>> = {
  maxZoom: "map.reason.map.max_zoom_invalid",
  cacheMaxMb: "map.reason.map.cache_size_invalid",
  cacheTtlDays: "map.reason.map.cache_ttl_invalid",
};
const NUMBER_RANGES: Record<string, { min: number; max: number }> = {
  maxZoom: { min: 0, max: 22 },
  cacheMaxMb: { min: 16, max: 102400 },
  cacheTtlDays: { min: 1, max: 365 },
};

/** The text of a reason of the map routes, else of the shared ones (targets, connections). */
function mapReasonText(t: Translate, reason: Reason): string | undefined {
  const key = `map.reason.${reason.reason}`;
  if (hasMessage(key)) {
    return t(key as MessageKey, reason.params ?? {});
  }
  return reasonText(t, reason);
}

interface Problem {
  field: MapField | undefined;
  text: string;
  /** Someone else saved in between: no test failed. */
  conflict?: boolean;
}

function problemOf(t: Translate, error: unknown): Problem {
  const reason = errorReason(error);
  const text = (reason === undefined ? undefined : mapReasonText(t, reason)) ?? errorText(t, error);
  const field = isApiError(error) ? ERROR_FIELDS.find((f) => f === error.field) : undefined;
  return { field, text };
}

/** A number the form cannot send: answered here with the words of the server's own check. */
function numberProblem(t: Translate, fields: TileSourceFields): Problem | null {
  for (const field of ["maxZoom", "cacheMaxMb", "cacheTtlDays"] as const) {
    const range = NUMBER_RANGES[field];
    const key = NUMBER_PROBLEMS[field];
    if (range !== undefined && key !== undefined && fields[field] < 0) {
      return { field, text: t(key, { min: String(range.min), max: String(range.max) }) };
    }
  }
  return null;
}

function bytesText(bytes: number, language: string): string {
  const [value, unit] =
    bytes >= 1024 * 1024 ? [bytes / (1024 * 1024), "megabyte"] : [bytes / 1024, "kilobyte"];
  return new Intl.NumberFormat(language, {
    style: "unit",
    unit,
    unitDisplay: "short",
    maximumFractionDigits: value < 10 ? 1 : 0,
  }).format(value);
}

function MapCards({ view }: { view: MapAdminView }) {
  const { dateLocale, t, language, timeZone } = useI18n();
  const queryClient = useQueryClient();
  const notice = useNotice();
  const on = view.source?.enabled === true;
  const [version, setVersion] = useState(view.version);
  const [editing, setEditing] = useState(on);
  const [draft, setDraft] = useState(() => toDraft(view.source));
  const [problem, setProblem] = useState<Problem | null>(null);
  const [tested, setTested] = useState<{ values: string; result: MapTestResult } | null>(null);
  /** What was typed beyond this outlives the next stored version: a save ended, or was refused. */
  const [base, setBase] = useState<Draft | null>(null);
  // Saved or switched, here or elsewhere: the form shows what is stored now.
  if (version !== view.version) {
    const next = toDraft(view.source);
    const kept = base === null ? next : keepTyped(draft, base, next);
    setVersion(view.version);
    setDraft(kept);
    setEditing(on || JSON.stringify(kept) !== JSON.stringify(next));
    setTested(null);
    setBase(null);
    // A refused save says so above the new values, until the next change.
    if (base === null) {
      setProblem(null);
    }
  }
  const current = fromDraft(draft);
  const stored = fromDraft(toDraft(view.source));
  const key = draft.key === "" ? undefined : draft.key;
  const changes =
    FIELDS.filter((field) => current[field] !== stored[field]).length + (key === undefined ? 0 : 1);
  const dirty = !on || changes > 0;
  // A form that was only opened loses nothing.
  const leave = useLeaveGuard(changes > 0, unsavedText(t, changes));
  const values = JSON.stringify({ ...current, key: draft.key });

  const apply = (saved: MapAdminView) => {
    queryClient.setQueryData(mapAdminKey, saved);
    // Maps on this page ask again whether there are map images.
    forgetMapInfo();
  };
  const failed = (error: unknown) => {
    if (isApiError(error, "version_conflict")) {
      setBase(toDraft(view.source));
      void queryClient.invalidateQueries({ queryKey: mapAdminKey });
      setProblem({ field: undefined, text: t("map.admin.conflict"), conflict: true });
      return;
    }
    setProblem(problemOf(t, error));
  };
  const save = useMutation({
    mutationFn: (_sent: Draft) => saveMapSource(current, key, view.version),
    ...forgetsTyped,
    onSettled: () => {
      save.reset();
    },
    onSuccess: (saved, sent) => {
      setBase(sent);
      setProblem(null);
      apply(saved);
      notice.show({ message: t("map.admin.saved") });
    },
    onError: failed,
  });
  // The test names the values it ran with: a change while it runs is not what was tested.
  const test = useMutation({
    mutationFn: (_tested: string) => testMapSource(current, key),
    ...forgetsTyped,
    onSettled: () => {
      test.reset();
    },
    onMutate: () => {
      setTested(null);
      setProblem(null);
    },
    onSuccess: (result, tested) => setTested({ values: tested, result }),
    onError: (error) => setProblem(problemOf(t, error)),
  });
  const turn = useMutation({
    mutationFn: (enabled: boolean) => switchMapImages(enabled, view.version),
    onSuccess: (saved, enabled) => {
      apply(saved);
      if (enabled) {
        notice.show({ message: t("map.admin.switchedOn") });
      } else {
        notice.show({
          message: t("map.admin.switchedOff"),
          undo: () => void switchMapImages(true, saved.version).then(apply, failed),
        });
      }
    },
    onError: failed,
  });
  const busy = save.isPending || test.isPending || turn.isPending;

  function change(next: Partial<Draft>) {
    setDraft((now) => ({ ...now, ...next }));
    setProblem(null);
  }
  function checked(run: () => void) {
    if (busy) return;
    const wrong = numberProblem(t, current);
    if (wrong !== null) {
      setProblem(wrong);
      return;
    }
    run();
  }
  const errorFor = (field: MapField) => (problem?.field === field ? problem.text : undefined);

  function onSwitch(next: boolean) {
    if (busy) return;
    if (!next && on) {
      turn.mutate(false);
    } else if (!next) {
      // The form was only opened, nothing is stored as on.
      setEditing(false);
      setDraft(toDraft(view.source));
      setProblem(null);
      setTested(null);
    } else {
      setEditing(true);
    }
  }

  const images = (
    <SettingCard>
      <SettingRow
        label={t("map.admin.images")}
        help={t(editing ? "map.admin.imagesOn" : "map.admin.imagesOff")}
      >
        <Switch checked={editing} onChange={(event) => onSwitch(event.currentTarget.checked)} />
      </SettingRow>
      {/* The bundled outlines: always there, no setting. */}
      <SettingRow label={t("map.admin.outlines")} help={t("map.admin.outlinesText")}>
        {() => <Badge tone="quiet">{t("map.admin.builtIn")}</Badge>}
      </SettingRow>
    </SettingCard>
  );

  if (!editing) {
    return (
      <>
        {images}
        <Notice>
          <b>{t("map.admin.whyOffTitle")}</b> {t("map.admin.whyOff")}
        </Notice>
        <Way />
      </>
    );
  }

  return (
    <>
      {leave.dialog}
      {images}
      <FormCard
        title={t("map.admin.way.source")}
        onSubmit={() => {
          if (dirty) checked(() => save.mutate(draft));
        }}
        result={
          problem !== null ? (
            <FieldError announce={false}>
              {problem.conflict === true
                ? problem.text
                : problem.field === undefined
                  ? `${t("map.admin.testFailed")} ${problem.text} ${t("map.admin.nothingSaved")}`
                  : t("map.admin.checkField")}
            </FieldError>
          ) : tested !== null && tested.values === values ? (
            <Notice tone="success">
              {t(tested.result.viaProxy ? "map.admin.testedProxy" : "map.admin.tested", {
                tile: `${tested.result.z}/${tested.result.x}/${tested.result.y}`,
                size: bytesText(tested.result.bytes, language),
                type: tested.result.contentType,
                ms: String(tested.result.elapsedMs),
              })}
            </Notice>
          ) : (
            <Hint>{t("map.admin.saveTests")}</Hint>
          )
        }
        actions={
          <>
            <Button aria-disabled={busy} onClick={() => checked(() => test.mutate(values))}>
              {test.isPending ? t("map.admin.testing") : t("map.admin.test")}
            </Button>
            <Button
              variant="ghost"
              disabled={!dirty}
              onClick={() => {
                setDraft(toDraft(view.source));
                setEditing(on);
                setProblem(null);
                setTested(null);
              }}
            >
              {t("map.admin.discard")}
            </Button>
            <Button variant="primary" type="submit" aria-disabled={busy} disabled={!dirty}>
              {save.isPending ? t("map.admin.saving") : t("map.admin.save")}
            </Button>
          </>
        }
      >
        <Field
          label={t("map.admin.url")}
          hint={t("map.admin.urlHint")}
          error={errorFor("urlTemplate")}
        >
          <Input
            mono
            spellCheck={false}
            autoComplete="off"
            placeholder="https://karten.example.org/tiles/{z}/{x}/{y}.png"
            value={draft.urlTemplate}
            onChange={(event) => change({ urlTemplate: event.currentTarget.value })}
          />
        </Field>
        <Field
          label={t("map.admin.attribution")}
          hint={t("map.admin.attributionHint")}
          error={errorFor("attribution")}
        >
          <Input
            autoComplete="off"
            value={draft.attribution}
            onChange={(event) => change({ attribution: event.currentTarget.value })}
          />
        </Field>
        <FieldRow>
          <Field
            label={t("map.admin.key")}
            hint={t(view.hasKey ? "map.admin.keyStored" : "map.admin.keyHint")}
            error={errorFor("key")}
          >
            <Input
              type="password"
              autoComplete="new-password"
              placeholder={view.hasKey ? "••••••••••••" : ""}
              value={draft.key}
              onChange={(event) => change({ key: event.currentTarget.value })}
            />
          </Field>
          <Field
            label={t("map.admin.maxZoom")}
            hint={t("map.admin.maxZoomHint")}
            error={errorFor("maxZoom")}
          >
            <Input
              mono
              inputMode="numeric"
              autoComplete="off"
              value={draft.maxZoom}
              onChange={(event) => change({ maxZoom: event.currentTarget.value })}
            />
          </Field>
        </FieldRow>
        <FieldRow>
          <Field
            label={t("map.admin.cacheSize")}
            hint={t("map.admin.cacheSizeHint")}
            error={errorFor("cacheMaxMb")}
          >
            <Input
              mono
              inputMode="numeric"
              autoComplete="off"
              value={draft.cacheMaxMb}
              onChange={(event) => change({ cacheMaxMb: event.currentTarget.value })}
            />
          </Field>
          <Field
            label={t("map.admin.cacheDays")}
            hint={t("map.admin.cacheDaysHint")}
            error={errorFor("cacheTtlDays")}
          >
            <Input
              mono
              inputMode="numeric"
              autoComplete="off"
              value={draft.cacheTtlDays}
              onChange={(event) => change({ cacheTtlDays: event.currentTarget.value })}
            />
          </Field>
        </FieldRow>
        <Notice>
          <b>{t("map.admin.proxyTitle")}</b>{" "}
          {view.proxy === null
            ? t("map.admin.proxyNone")
            : t("map.admin.proxyUsed", { proxy: view.proxy })}
        </Notice>
      </FormCard>
      {on ? (
        <Card title={t("map.admin.stateTitle")}>
          <CardBody>
            <Hint>
              {t("map.admin.cacheUsage", {
                count: new Intl.NumberFormat(language).format(view.cache.tiles),
                size: bytesText(view.cache.bytes, language),
              })}
            </Hint>
            {view.lastError === null ? null : (
              <Notice icon="alert">
                <b>
                  {t("map.admin.lastError", {
                    time: formatDateTime(view.lastError.at, dateLocale, timeZone),
                  })}
                </b>{" "}
                {mapReasonText(t, {
                  reason: view.lastError.reason,
                  params: view.lastError.params,
                  fallback: view.lastError.message,
                }) ?? view.lastError.message}
              </Notice>
            )}
          </CardBody>
        </Card>
      ) : null}
      <Way />
    </>
  );
}

/** The way of a map image, from the browser to the source (frame 17, bottom left). */
function Way() {
  const { t } = useI18n();
  const steps: string[] = [
    t("map.admin.way.browser"),
    "/api/map/tiles/{z}/{x}/{y}",
    t("map.admin.way.cache"),
    t("map.admin.way.proxy"),
    t("map.admin.way.source"),
  ];
  return (
    <Card title={t("map.admin.way.title")}>
      <CardBody>
        <ol className="map-admin__way">
          {steps.map((step) => (
            <li key={step} className="map-admin__step">
              {step}
            </li>
          ))}
        </ol>
        <Hint>{t("map.admin.way.text")}</Hint>
      </CardBody>
    </Card>
  );
}
