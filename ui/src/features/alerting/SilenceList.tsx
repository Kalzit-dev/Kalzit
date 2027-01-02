import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useId, useState } from "react";
import { Badge } from "../../components/Badge";
import { Button } from "../../components/Button";
import { Dialog } from "../../components/Dialog";
import { EmptyState } from "../../components/EmptyState";
import { Field, FieldGroup, Input } from "../../components/Field";
import { FormAlert } from "../../components/FormAlert";
import { Hint } from "../../components/Hint";
import { Icon } from "../../components/Icon";
import { IconButton } from "../../components/IconButton";
import { List, Row } from "../../components/List";
import { Notice } from "../../components/Notice";
import { Select } from "../../components/Select";
import { Skeleton } from "../../components/Skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableScroll,
} from "../../components/Table";
import { Tag } from "../../components/Tag";
import { useI18n } from "../../i18n/i18n";
import { showToast } from "../../lib/toasts";
import { wallInput } from "../../lib/zonedTime";
import {
  ALERTING_KEY,
  createSilence,
  type Matcher,
  type MatcherOp,
  previewSilence,
  type Silence,
} from "./api";
import { alertingErrorText } from "./reasons";
import { labelPairs } from "./ruleModel";
import { Segmented, StateLabel, useAlertTime } from "./shared";
import {
  type DialogStart,
  DURATIONS,
  inputTime,
  leftText,
  MATCHER_OPS,
  MAX_COMMENT,
  MAX_DAYS,
  MAX_MATCHERS,
  matcherProblem,
  matcherText,
  PREVIEW_DELAY_MS,
  silenceEndsAt,
  startsInText,
  useDebounced,
  useMinuteClock,
} from "./silenceModel";
import "./silenceList.css";

export interface SilenceListProps {
  /** The state of the list's request. */
  load: { pending: boolean; error: unknown; retry: () => void };
  /** Showing the ended silences instead of the active and planned ones. */
  expired: boolean;
  shown: readonly Silence[];
  canWrite: boolean;
  /** How many instances each current silence holds back now; only for those who may write. */
  affected: ReadonlyMap<string, number>;
  onFilter: (expired: boolean) => void;
  onAdd: () => void;
  onAgain: (silence: Silence) => void;
  onEnd: (silence: Silence) => void;
}

/**
 * The silences with the alerting switch on (board Redesign089, frame 14 and the states of frame
 * 17): five columns, the state as a word, the conditions with the comment as their second line,
 * the period with how long it still holds or when it starts, how many instances it affects, who
 * made it. "Beenden" on a current one, "Neu anlegen" on an ended one. The page (SilencesPage)
 * keeps the data and the dialogs; this draws them.
 */
export function SilenceList(props: SilenceListProps) {
  const { t } = useI18n();
  // "noch 45 min" goes on counting while the page stands open.
  const now = useMinuteClock();
  const { load, expired, shown } = props;
  const filter = (
    <Segmented
      label={t("alerting.silences.filter")}
      value={expired ? "expired" : "current"}
      options={[
        { value: "current", label: t("alerting.silences.current") },
        { value: "expired", label: t("alerting.silences.expired") },
      ]}
      onChange={(value) => props.onFilter(value === "expired")}
    />
  );

  if (load.error !== null && load.error !== undefined) {
    return (
      <EmptyState
        icon="alert"
        title={t("alerting.silences.loadFailed")}
        action={{ label: t("common.retry"), onClick: load.retry }}
      >
        {`${alertingErrorText(t, load.error)} ${t("alerting.list.keepChecking")}`}
      </EmptyState>
    );
  }
  return (
    <div className="silence-list">
      {props.canWrite ? null : <Notice role="status">{t("alerting.silences.readOnly")}</Notice>}
      {filter}
      {load.pending ? (
        <div className="silence-list__loading" aria-busy="true">
          <Skeleton lines={3} />
        </div>
      ) : shown.length === 0 ? (
        <EmptyState
          icon="bellOff"
          title={t(expired ? "alerting.silences.noneExpired" : "alerting.silences.none")}
          action={
            props.canWrite && !expired
              ? { label: t("alerting.silences.add"), look: "secondary", onClick: props.onAdd }
              : undefined
          }
        >
          {t("alerting.silences.noneText")}
        </EmptyState>
      ) : (
        <TableScroll title={t("alerting.tab.silences")}>
          <Table stack shared className="silence-list__table">
            <TableHead>
              <TableRow>
                <TableHeader>{t("alerting.silences.column.status")}</TableHeader>
                <TableHeader>{t("alerting.silences.column.what")}</TableHeader>
                <TableHeader>{t("alerting.silences.column.window")}</TableHeader>
                <TableHeader>{t("alerting.silences.column.affects")}</TableHeader>
                <TableHeader>{t("alerting.silences.column.by")}</TableHeader>
                {props.canWrite ? (
                  <TableHeader actions>
                    <span className="visually-hidden">{t("alerting.rules.column.actions")}</span>
                  </TableHeader>
                ) : null}
              </TableRow>
            </TableHead>
            <TableBody>
              {shown.map((silence) => (
                <SilenceRow key={silence.id} silence={silence} now={now} {...props} />
              ))}
            </TableBody>
          </Table>
        </TableScroll>
      )}
      <Hint>{t("alerting.silences.footer")}</Hint>
    </div>
  );
}

function SilenceRow({
  silence,
  now,
  ...props
}: SilenceListProps & { silence: Silence; now: number }) {
  const { t } = useI18n();
  const time = useAlertTime();
  const count = props.affected.get(silence.id);
  const matchers = silence.matchers.map(matcherText).join(", ");
  return (
    <TableRow>
      <TableCell>
        <Badge tone={silence.status === "expired" ? "quiet" : "neutral"}>
          {t(`alerting.silences.status.${silence.status}`)}
        </Badge>
      </TableCell>
      <TableCell label={t("alerting.silences.column.what")}>
        <span className="silence-list__lines">
          <span className="silence-list__matchers">
            {silence.matchers.map((matcher) => (
              <Tag mono key={matcherText(matcher)} translate="no">
                {matcherText(matcher)}
              </Tag>
            ))}
          </span>
          <span className="silence-list__sub">{silence.comment}</span>
        </span>
      </TableCell>
      <TableCell label={t("alerting.silences.column.window")}>
        <span className="silence-list__lines">
          <span>
            {silence.status === "expired"
              ? t("alerting.silences.endedAt", { at: time(silence.endedAt ?? silence.endsAt) })
              : silence.status === "pending"
                ? t("alerting.silences.fromTo", {
                    from: time(silence.startsAt),
                    to: time(silence.endsAt),
                  })
                : t("alerting.silences.until", { at: time(silence.endsAt) })}
          </span>
          {silence.status === "expired" ? null : (
            <span className="silence-list__sub">
              {silence.status === "pending"
                ? startsInText(t, silence.startsAt - now)
                : leftText(t, silence.endsAt - now)}
            </span>
          )}
        </span>
      </TableCell>
      <TableCell label={t("alerting.silences.column.affects")}>
        {silence.status === "expired" || count === undefined ? (
          <span className="silence-list__sub">–</span>
        ) : silence.status === "pending" ? (
          t(count === 1 ? "alerting.silences.nowOne" : "alerting.silences.nowMany", { count })
        ) : (
          t(count === 1 ? "alerting.silences.instanceOne" : "alerting.silences.instanceMany", {
            count,
          })
        )}
      </TableCell>
      <TableCell label={t("alerting.silences.column.by")}>{silence.createdByName ?? "–"}</TableCell>
      {props.canWrite ? (
        <TableCell actions>
          {silence.status === "expired" ? (
            <Button
              variant="ghost"
              size="small"
              aria-label={t("alerting.silences.againNamed", { matchers })}
              onClick={() => props.onAgain(silence)}
            >
              {t("alerting.silences.again")}
            </Button>
          ) : (
            <Button
              variant="ghost"
              size="small"
              aria-label={t("alerting.silences.endNamed", { matchers })}
              onClick={() => props.onEnd(silence)}
            >
              {t("alerting.silences.end")}
            </Button>
          )}
        </TableCell>
      ) : null}
    </TableRow>
  );
}

/**
 * A link to silence one instance that is not there any more: says so, and the whole rule only at
 * the person's word.
 */
export function SilenceGoneDialog({
  rule,
  hidden,
  onWholeRule,
  onClose,
}: {
  rule: string;
  /** The instance's data is hidden from the person, so whether it still exists is not known. */
  hidden: boolean;
  onWholeRule: () => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  return (
    <Dialog
      open
      size="medium"
      title={t("alerting.silences.dialogTitle")}
      onClose={onClose}
      footer={<Button onClick={onWholeRule}>{t("alerting.silences.wholeRule")}</Button>}
    >
      <p>
        {t(hidden ? "alerting.silences.instanceHidden" : "alerting.silences.instanceGone", {
          rule,
        })}
      </p>
    </Dialog>
  );
}

type Problem = { field: "what" | "howLong" | "why" | "form"; text: string };

/**
 * "Stummschalten" with the alerting switch on (board Redesign089, frame 14, D15): the dialog
 * asks three questions, what (conditions that all must match, each comparison with its words),
 * how long (1 hour, 4 hours, 1 day or until a time, at most 90 days) and why (required), and
 * shows the instances it affects now, updated while typing. One close, the X in the title; the
 * footer holds only "Stummschalten". A mistake stands at its question. On a phone it fills the
 * screen.
 */
export function SilenceDialogRedesign({
  orgId,
  start,
  onClose,
}: {
  orgId: string;
  start: DialogStart;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const ids = useId();
  const queryClient = useQueryClient();
  const time = useAlertTime();
  const [matchers, setMatchers] = useState<Matcher[]>(start.matchers);
  const [duration, setDuration] = useState<string>("3600");
  const [until, setUntil] = useState(() => wallInput(Date.now() + 86_400_000));
  const [comment, setComment] = useState("");
  const [problem, setProblem] = useState<Problem | null>(null);
  const now = useMinuteClock();
  // The hint's end, from the clock; the saved one is worked out again at the click (submit).
  const endsAt = silenceEndsAt(duration, inputTime(until), now);
  const filled = matchers.filter((m) => m.label.trim() !== "");
  const valid = filled.filter((m) => !matcherProblem(m));
  // A new value only when the conditions really changed, then after a short pause in typing.
  const settled = useDebounced(JSON.stringify(valid), PREVIEW_DELAY_MS);
  const deferred = JSON.parse(settled) as Matcher[];
  const affected = useQuery({
    queryKey: [ALERTING_KEY, orgId, "silence-preview", deferred],
    queryFn: ({ signal }) => previewSilence(orgId, deferred, signal),
    enabled: deferred.length > 0,
  });

  const save = useMutation({
    mutationFn: (end: number) =>
      createSilence(orgId, {
        matchers: valid.map((m) => ({ ...m, label: m.label.trim() })),
        endsAt: end,
        comment: comment.trim(),
      }),
    onSuccess: async () => {
      showToast({ message: t("alerting.silences.created") });
      await queryClient.invalidateQueries({ queryKey: [ALERTING_KEY, orgId] });
      onClose();
    },
    onError: (error) => setProblem({ field: "form", text: alertingErrorText(t, error) }),
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (save.isPending) return;
    if (valid.length === 0 || valid.length !== filled.length) {
      setProblem({ field: "what", text: t("alerting.reason.alerts.matchers_invalid") });
      return;
    }
    // "1 Stunde" means an hour from saving, however long the dialog stood open.
    const savedAt = Date.now();
    const end = silenceEndsAt(duration, inputTime(until), savedAt);
    if (!Number.isFinite(end) || end <= savedAt || end - savedAt > MAX_DAYS * 86_400_000) {
      setProblem({ field: "howLong", text: t("alerting.reason.alerts.silence_window_invalid") });
      return;
    }
    if (comment.trim() === "") {
      setProblem({ field: "why", text: t("alerting.reason.alerts.comment_required") });
      document.getElementById(`${ids}-why`)?.focus();
      return;
    }
    setProblem(null);
    save.mutate(end);
  }

  const errorAt = (field: Problem["field"]) =>
    problem !== null && problem.field === field ? problem.text : undefined;
  const update = (index: number, patch: Partial<Matcher>) =>
    setMatchers(matchers.map((m, i) => (i === index ? { ...m, ...patch } : m)));
  const list = affected.data;
  return (
    <Dialog
      open
      size="medium"
      title={t("alerting.silences.dialogTitle")}
      onClose={onClose}
      onSubmit={submit}
      footer={
        <Button type="submit" variant="primary" loading={save.isPending}>
          {t("alerting.silences.save")}
        </Button>
      }
    >
      <FieldGroup
        label={t("alerting.silences.q.what")}
        hint={
          start.from === undefined
            ? t("alerting.silences.whatHint")
            : t("alerting.silences.whatHintFrom")
        }
        error={errorAt("what")}
      >
        {matchers.map((matcher, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: rows are edited in place
          <div key={index} className="silence-matcher">
            <Input
              mono
              className="silence-matcher__label"
              value={matcher.label}
              placeholder={t("alerting.silences.label")}
              aria-label={t("alerting.silences.labelNamed", { index: index + 1 })}
              aria-invalid={
                matcher.label.trim() !== "" && matcherProblem(matcher) ? true : undefined
              }
              onChange={(event) => update(index, { label: event.target.value })}
            />
            <Select
              className="silence-matcher__op"
              value={matcher.op}
              aria-label={t("alerting.silences.opLabel", { index: index + 1 })}
              onChange={(op) => update(index, { op: op as MatcherOp })}
            >
              {MATCHER_OPS.map((item) => (
                <option key={item.op} value={item.op}>
                  {t(item.key)}
                </option>
              ))}
            </Select>
            <Input
              mono
              className="silence-matcher__value"
              value={matcher.value}
              placeholder={t("alerting.silences.value")}
              aria-label={t("alerting.silences.valueNamed", { index: index + 1 })}
              onChange={(event) => update(index, { value: event.target.value })}
            />
            <IconButton
              icon="close"
              className="silence-matcher__remove"
              label={t("alerting.silences.removeMatcher", { index: index + 1 })}
              disabled={matchers.length === 1}
              onClick={() => setMatchers(matchers.filter((_, i) => i !== index))}
            />
          </div>
        ))}
        {matchers.length >= MAX_MATCHERS ? null : (
          <span>
            <Button
              size="small"
              onClick={() => setMatchers([...matchers, { label: "", op: "=", value: "" }])}
            >
              <Icon name="plus" />
              {t("alerting.silences.addMatcher")}
            </Button>
          </span>
        )}
      </FieldGroup>
      <FieldGroup
        label={t("alerting.silences.q.howLong")}
        hint={
          Number.isFinite(endsAt)
            ? t("alerting.silences.window", { from: time(now), to: time(endsAt), days: MAX_DAYS })
            : undefined
        }
        error={errorAt("howLong")}
      >
        <Segmented
          label={t("alerting.silences.q.howLong")}
          value={duration}
          options={DURATIONS.map((item) => ({ value: item.value, label: t(item.key) }))}
          onChange={setDuration}
        />
        {duration === "until" ? (
          <Input
            type="datetime-local"
            className="silence-dialog__until"
            value={until}
            aria-label={t("alerting.silences.untilLabel")}
            onChange={(event) => setUntil(event.target.value)}
          />
        ) : null}
      </FieldGroup>
      <Field
        id={`${ids}-why`}
        label={t("alerting.silences.q.why")}
        hint={t("alerting.silences.whyHint")}
        error={errorAt("why")}
        required
      >
        <Input
          value={comment}
          maxLength={MAX_COMMENT}
          onChange={(event) => setComment(event.target.value)}
        />
      </Field>
      <section className="silence-dialog__affected" aria-live="polite">
        {valid.length === 0 ? (
          <Hint>{t("alerting.silences.affectedNone")}</Hint>
        ) : list === undefined ? (
          affected.isError ? (
            <Notice
              tone="warning"
              actions={
                <Button size="small" onClick={() => void affected.refetch()}>
                  {t("common.retry")}
                </Button>
              }
            >
              {t("alerting.silences.affectedFailed")}
            </Notice>
          ) : (
            <Hint>{t("alerting.silences.affectedLoading")}</Hint>
          )
        ) : list.length === 0 ? (
          <Hint>{t("alerting.silences.affectedZero")}</Hint>
        ) : (
          <>
            <h3 className="silence-dialog__heading">
              {t(
                list.length === 1
                  ? "alerting.silences.affectsNowOne"
                  : "alerting.silences.affectsNowMany",
                { count: list.length },
              )}
            </h3>
            <List flush>
              {list.slice(0, 5).map((instance) => (
                <Row
                  key={instance.fingerprint}
                  title={
                    instance.dataHidden === true
                      ? t("alerting.dataHidden.labels")
                      : labelPairs(instance.labels).join(", ") || instance.ruleName
                  }
                  meta={instance.ruleName}
                  detail={<StateLabel state={instance.state} quiet />}
                />
              ))}
            </List>
            {list.length > 5 ? (
              <Hint>{t("alerting.silences.affectsMore", { count: list.length - 5 })}</Hint>
            ) : null}
          </>
        )}
      </section>
      <FormAlert>{errorAt("form")}</FormAlert>
    </Dialog>
  );
}
