import type { Ref } from "react";
import type { AiStatus } from "../../../api/generated/shapes";
import { Composer } from "../../../components/Composer";
import { MultiSelect } from "../../../components/MultiSelect";
import { SourceMark } from "../../../components/SourceMark";
import { useI18n } from "../../../i18n/i18n";
import { shortcutText } from "../../../shortcuts/registry";
import { usePhone } from "../../../styles/breakpoints";
import { type ChatContext, ContextButton } from "./ContextButton";
import { ModelFacts } from "./ModelFacts";
import type { AskSource } from "./sources";

/** The longest question, as the server takes it. */
export const MAX_QUESTION = 4000;
/** From this share of the day's requests on the composer says how many are left. */
const SAY_LEFT_FROM = 0.8;

/**
 * Where a question is written (board Ask091, frame 8): the field, the sources and the dashboard it
 * is about, and one quiet line with the rights it runs with and where its data goes.
 */
export function AskComposer({
  orgId,
  value,
  onChange,
  onSubmit,
  compact,
  busy,
  onStop,
  limitReached,
  sources,
  chosen,
  onSources,
  context,
  onContext,
  status,
  fieldRef,
}: {
  orgId: string;
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  /** On a phone one line until it is used: an answer stands above it. */
  compact: boolean;
  busy: boolean;
  onStop: () => void;
  /** Why no question can be sent today; the notice above says it in full. */
  limitReached: string | undefined;
  sources: readonly AskSource[];
  /** The ids of the sources the next question goes to. */
  chosen: readonly string[];
  onSources: (ids: string[]) => void;
  context: ChatContext | null;
  onContext: (context: ChatContext | null) => void;
  status: AiStatus | undefined;
  fieldRef: Ref<HTMLTextAreaElement>;
}) {
  const { t } = useI18n();
  const phone = usePhone();
  const open = sources.filter((source) => source.open);
  const usage = status?.usage;
  const left = usage === undefined ? 0 : Math.max(0, usage.requestsLimit - usage.requests);
  const saysLeft =
    usage !== undefined &&
    usage.requestsLimit > 0 &&
    left > 0 &&
    usage.requests >= usage.requestsLimit * SAY_LEFT_FROM;
  return (
    <Composer
      fieldRef={fieldRef}
      label={t("ai.chat.question")}
      placeholder={t("ai.chat.placeholder")}
      value={value}
      onChange={onChange}
      onSubmit={onSubmit}
      compact={phone && compact}
      busy={busy}
      onStop={onStop}
      submitLabel={t("ai.chat.send")}
      stopLabel={t("ai.chat.stop")}
      submitShortcut="ask.send"
      stopShortcut="ask.stop"
      submitDetail={t("ai.chat.newlineHint", { newline: shortcutText("ask.newline") })}
      maxLength={MAX_QUESTION}
      disabledReason={
        limitReached ??
        (open.length > 0 && chosen.length === 0 ? t("ai.chat.chooseSource") : undefined)
      }
      controls={
        <>
          {open.length === 0 ? null : (
            <MultiSelect
              label={t("ai.chat.sourcesLabel")}
              appearance="inline"
              soleAsText
              value={chosen}
              onChange={(ids) => onSources([...ids])}
              summary={
                open.length > 1 && chosen.length === open.length
                  ? t("ai.chat.allSources")
                  : undefined
              }
              options={[...open, ...sources.filter((source) => !source.open)].map((source) => ({
                value: source.id,
                label: source.name,
                leading: <SourceMark type={source.kind} size="small" />,
                disabledReason: source.open ? undefined : t("ai.chat.notOpen"),
              }))}
            />
          )}
          <ContextButton orgId={orgId} value={context} onChange={onContext} />
        </>
      }
      note={
        saysLeft
          ? t(left === 1 ? "ai.chat.oneLeft" : "ai.chat.requestsLeft", { count: left })
          : undefined
      }
      footerStart={t(phone ? "ai.chat.readOnlyShort" : "ai.chat.readOnlyQueries")}
      footerEnd={<ModelFacts status={status} />}
    />
  );
}
