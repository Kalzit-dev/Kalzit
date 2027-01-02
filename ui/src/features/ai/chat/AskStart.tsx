import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { buttonClass } from "../../../components/Button";
import { RowButton } from "../../../components/RowButton";
import { SourceMark } from "../../../components/SourceMark";
import { Toggletip } from "../../../components/Toggletip";
import { type Translate, useI18n } from "../../../i18n/i18n";
import { kindFamily } from "../../../lib/sourceKinds";
import { useOrgPermissions } from "../../../org/useOrg";
import { chatsQuery } from "./api";
import type { ChatContext } from "./ContextButton";
import type { AskSource } from "./sources";
import { useWhen } from "./when";
import "./ask.css";

/** Questions offered at most, and chats to go on with. */
const QUESTIONS = 6;
const RECENT = 3;

/** Questions that fit what can be asked: the dashboard, then each source after its kind. */
export function startQuestions(
  t: Translate,
  sources: readonly AskSource[],
  context: ChatContext | null,
): string[] {
  const questions =
    context === null ? [] : [t("ai.chat.suggestion.dashboard", { title: context.title })];
  for (const { name, kind } of sources.slice(0, 3)) {
    const family = kindFamily(kind);
    questions.push(t("ai.chat.suggestion.source", { name }));
    questions.push(
      t(
        family === "graph"
          ? "ai.chat.suggestion.graph"
          : family === "metrics"
            ? "ai.chat.suggestion.metrics"
            : "ai.chat.suggestion.changed",
        { name },
      ),
    );
  }
  return [...questions.slice(0, QUESTIONS - 1), t("ai.chat.suggestion.panels")];
}

/**
 * A new chat (board Ask091, frame 1): what can be asked, of which sources, and the chats of last
 * time. A question goes into the field to be read and changed first, it is never sent by itself.
 */
export function AskStart({
  orgId,
  sources,
  loaded,
  recent,
  context,
  onPick,
}: {
  orgId: string;
  sources: readonly AskSource[];
  /** The sources are there; before that nothing says that there are none. */
  loaded: boolean;
  /** Offers the chats of last time; not where the history stands beside it or has no room. */
  recent: boolean;
  context: ChatContext | null;
  onPick: (question: string) => void;
}) {
  const { t } = useI18n();
  const permissions = useOrgPermissions();
  const when = useWhen();
  const chats = useQuery(chatsQuery(orgId));
  const open = sources.filter((source) => source.open);
  const closed = sources.filter((source) => !source.open);
  const kept = recent && (chats.data?.retentionDays ?? 0) > 0 ? (chats.data?.items ?? []) : [];
  return (
    <div className="ask-start">
      <header className="ask-start__head">
        <h2 className="ask-start__title">{t("ai.chat.empty.title")}</h2>
        <p className="ask-start__lead">{t("ai.chat.empty.text")}</p>
      </header>
      {loaded && open.length === 0 ? (
        <section className="ask-start__part" aria-label={t("ai.chat.empty.noSource")}>
          <h3 className="ask-label">{t("ai.chat.empty.noSource")}</h3>
          <p>
            {t(
              permissions.has("datasources:write")
                ? "ai.chat.empty.noSourceEditor"
                : "ai.chat.empty.noSourceText",
            )}
          </p>
          {permissions.has("datasources:write") ? (
            <div className="ask-row">
              <Link to="/data-sources" className={buttonClass({ variant: "secondary" })}>
                {t("ai.chat.empty.toSources")}
              </Link>
            </div>
          ) : null}
        </section>
      ) : null}
      <section className="ask-start__part" aria-label={t("ai.chat.suggestions")}>
        <h3 className="ask-label">{t("ai.chat.suggestions")}</h3>
        <ul className="ask-start__cards">
          {startQuestions(t, open, context).map((question) => (
            <li key={question}>
              <RowButton framed icon="ask" onClick={() => onPick(question)}>
                {question}
              </RowButton>
            </li>
          ))}
        </ul>
      </section>
      {open.length === 0 ? null : (
        <section className="ask-start__part" aria-label={t("ai.chat.empty.sources")}>
          <h3 className="ask-label">{t("ai.chat.empty.sources")}</h3>
          <ul className="ask-start__sources">
            {open.map((source) => (
              <li key={source.id}>
                <SourceMark type={source.kind} size="small" />
                <span>{source.name}</span>
              </li>
            ))}
          </ul>
          {closed.length === 0 ? null : (
            <div className="ask-quiet ask-start__closed">
              {t(closed.length === 1 ? "ai.chat.empty.closedOne" : "ai.chat.empty.closedMany", {
                count: closed.length,
              })}
              <Toggletip label={t("ai.chat.empty.closedWhy")}>
                <p>{closed.map((source) => source.name).join(", ")}</p>
                <p>{t("ai.chat.empty.closedText")}</p>
              </Toggletip>
            </div>
          )}
        </section>
      )}
      {kept.length === 0 ? null : (
        <section className="ask-start__part" aria-label={t("ai.chat.recent")}>
          <h3 className="ask-label">{t("ai.chat.recent")}</h3>
          <ul className="ask-start__recent">
            {kept.slice(0, RECENT).map((chat) => (
              <li key={chat.id} className="ask-item">
                <div className="ask-item__text">
                  <Link to="/ask" search={{ chat: chat.id }}>
                    {chat.title || t("ai.chat.newChat")}
                  </Link>
                  <p className="ask-quiet">{when.long(chat.updatedAt)}</p>
                </div>
              </li>
            ))}
          </ul>
          <Link to="/ask/history">{t("ai.chat.historyAll")}</Link>
        </section>
      )}
    </div>
  );
}
