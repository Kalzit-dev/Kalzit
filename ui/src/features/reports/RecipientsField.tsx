import { useQuery } from "@tanstack/react-query";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Button } from "../../components/Button";
import { Field } from "../../components/Field";
import { TagInput } from "../../components/TagInput";
import { draftValues, type TagInputDraft } from "../../components/tagInputDraft";
import { useI18n } from "../../i18n/i18n";
import { useOrgPermissions } from "../../org/useOrg";
import { PersonAvatar } from "../../people/PersonAvatar";
import { listPickableMembers, MAX_PAGE_SIZE } from "../admin/api";
import { REPORTS_KEY, type ReportsStatus } from "./api";
import { type DraftRecipient, looksLikeEmail } from "./model";
import "./reports.css";

/** What ends an address besides Enter; the comma comes last, a name may have one ("Hopper, Grace"). */
const SEPARATORS = [";", ","] as const;

/**
 * What was entered and still stands in the input: it waits for the members, or it was refused.
 * `null` when nothing was entered that is not on the list.
 */
export type RecipientEntry = "waits" | "refused" | null;

/** Tells the recipients of one report apart. */
const keyOf = (recipient: DraftRecipient) => recipient.userId ?? recipient.key ?? recipient.email;

/** Every member of the organization, for the picker; read page by page. */
async function allMembers(orgId: string, signal: AbortSignal) {
  const all: { userId: string; name: string; email: string }[] = [];
  let cursor: string | undefined;
  do {
    const page = await listPickableMembers(orgId, cursor, MAX_PAGE_SIZE, signal);
    all.push(...page.items.map(({ userId, name, email }) => ({ userId, name, email })));
    cursor = page.nextCursor ?? undefined;
  } while (cursor !== undefined);
  return all;
}

/**
 * The recipients of a report (board Reports.dc.html, frames 2 and 3): members and outside
 * addresses as tags in one field that takes a person's name or an address, or a pasted list of
 * them. The server decides who may receive the report; its refusal shows here, at the tag it
 * names.
 */
export function RecipientsField({
  id,
  orgId,
  recipients,
  onChange,
  onEntry,
  onTyping,
  error,
  errorIndex,
  status,
  saving,
  disabled,
}: {
  id: string;
  orgId: string;
  recipients: readonly DraftRecipient[];
  onChange: (recipients: DraftRecipient[]) => void;
  /** What became of the last entry. */
  onEntry: (entry: RecipientEntry) => void;
  /** Something else is typed: nothing entered stands in the input any more. */
  onTyping: () => void;
  /** The field's error: the browser's own check or the server's refusal. */
  error: string | undefined;
  /** The recipient the server's refusal names. */
  errorIndex: number | undefined;
  status: ReportsStatus | undefined;
  /** The report is being saved: nothing is added or removed meanwhile. */
  saving: boolean;
  disabled: boolean;
}) {
  const { t } = useI18n();
  const permissions = useOrgPermissions();
  const canList = permissions.has("users:read");
  const members = useQuery({
    queryKey: [REPORTS_KEY, orgId, "members"],
    queryFn: ({ signal }) => allMembers(orgId, signal),
    enabled: canList && orgId !== "" && !disabled,
    staleTime: 60_000,
  });
  const [text, setText] = useState<TagInputDraft>("");
  const [own, setOwn] = useState<string | undefined>(undefined);
  // What was to be added before the members were here; it stands in the input since.
  const waiting = useRef<readonly string[] | null>(null);
  const chosen = new Set(recipients.map((recipient) => recipient.userId ?? recipient.email));
  const everyone = members.data ?? [];
  const open = everyone.filter((member) => !chosen.has(member.userId));
  // Until the members are here, a comma may stand in one of their names.
  const namesKnown = !canList || !members.isPending;
  const membersFailed = members.isError && members.data === undefined;

  /** Of two people with one name the one who is not on the list yet. */
  function memberFor(value: string) {
    const needle = value.trim().toLowerCase();
    const called = ({ email, name }: { email: string; name: string }) =>
      email.toLowerCase() === needle || name.toLowerCase() === needle;
    return open.find(called) ?? everyone.find(called);
  }

  /** The people and addresses in a text: a member's name stays whole, also one with a comma. */
  function valuesIn(given: string, separators: readonly string[] = SEPARATORS): string[] {
    const entry = given.trim();
    const needle = entry.toLowerCase();
    const [separator, ...weaker] = separators;
    if (entry === "") {
      return [];
    }
    if (
      separator === undefined ||
      everyone.some((member) => member.name.toLowerCase() === needle)
    ) {
      return [entry];
    }
    const parts = entry.split(separator);
    // Perhaps a name whose member is not here yet: it stays whole for the next try.
    if (separator === "," && !namesKnown && !parts.every((part) => looksLikeEmail(part.trim()))) {
      return [entry];
    }
    return parts.flatMap((part) => valuesIn(part, weaker));
  }

  /**
   * Adds what may be added in one change; the rest stays in the input with the first reason. Until
   * the members are here, a text may be one of them: it waits in the input without a reason.
   * `waits` says that they are not, also when they are only about to be read again.
   */
  function add(texts: readonly string[], waits = !namesKnown) {
    const added: DraftRecipient[] = [];
    const refused: string[] = [];
    let held = false;
    let reason: string | undefined;
    // The people on the list by their address too: none comes in again as an outside one.
    const taken = new Set([
      ...chosen,
      ...recipients.flatMap(({ email }) => (email ? [email.toLowerCase()] : [])),
    ]);
    // Their names, for whoever may not list the members or while the list is on its way.
    const named = new Set(recipients.flatMap(({ name }) => (name ? [name.toLowerCase()] : [])));
    for (const value of texts.flatMap((entry) => valuesIn(entry))) {
      const member = memberFor(value);
      const address = value.toLowerCase();
      const outside = status === undefined || status.allowExternalRecipients;
      const problem =
        member !== undefined
          ? taken.has(member.userId) || taken.has(member.email.toLowerCase())
            ? t("reports.reason.recipient_duplicate")
            : undefined
          : taken.has(address) || named.has(address)
            ? t("reports.reason.recipient_duplicate")
            : looksLikeEmail(value) && outside
              ? undefined
              : membersFailed
                ? // Perhaps a member: nobody knows without the list.
                  t("reports.recipients.membersFailed")
                : looksLikeEmail(value)
                  ? t("reports.reason.external_not_allowed")
                  : t("reports.reason.recipient_email_invalid");
      if (problem !== undefined) {
        refused.push(value);
        if (waits && !taken.has(address)) {
          held = true;
        } else {
          reason ??= problem;
        }
      } else {
        added.push(member ?? { email: address });
        taken.add(member?.userId ?? address);
      }
    }
    if (added.length > 0) {
      onChange([...recipients, ...added]);
    }
    waiting.current = held ? refused : null;
    setText(refused);
    setOwn(reason);
    onEntry(held ? "waits" : refused.length > 0 ? "refused" : null);
  }

  /** Enter or the button: after a failure the members are read again first. */
  function enter(texts: readonly string[]) {
    add(texts, !namesKnown || membersFailed);
    if (membersFailed && waiting.current !== null) {
      void members.refetch();
    }
  }

  const membersCame = useEffectEvent(() => {
    const held = waiting.current;
    if (held !== null) {
      add(held);
    }
  });
  useEffect(() => {
    if (namesKnown) {
      membersCame();
    }
  }, [namesKnown]);

  return (
    <Field id={id} label={t("reports.recipients.add")} error={own ?? error} announceError>
      <div className="report-recipients">
        <div className="report-recipients__field">
          <TagInput
            label={t("reports.col.recipients")}
            tags={recipients.map((recipient, index) => {
              const name = recipient.name ?? recipient.email;
              return {
                key: keyOf(recipient),
                text: name,
                title: recipient.email || undefined,
                lead:
                  recipient.userId === undefined ? (
                    "@"
                  ) : (
                    <PersonAvatar id={recipient.userId} name={name} size="small" />
                  ),
                refused: index === errorIndex ? t("reports.recipients.refused") : undefined,
                removeLabel: t("reports.recipients.remove", { name }),
              };
            })}
            value={text}
            onValueChange={(value) => {
              setText(value);
              setOwn(undefined);
              // No longer what was entered.
              waiting.current = null;
              onTyping();
            }}
            onAdd={enter}
            onRemove={(key) => {
              onChange(recipients.filter((recipient) => keyOf(recipient) !== key));
              // The one it was twice may be gone now; any other reason still stands.
              if (own === t("reports.reason.recipient_duplicate")) {
                setOwn(undefined);
                onTyping();
              }
            }}
            busy={saving ? t("common.setting.saving") : undefined}
            // A name with a comma in it can only be typed where a comma does not end it.
            separators={SEPARATORS.filter(
              (separator) =>
                (separator === ";" || namesKnown) &&
                !everyone.some(({ name }) => name.includes(separator)),
            )}
            suggestions={open
              .filter(({ email }) => email !== "")
              .map(({ email, name }) => ({ value: email, label: name }))}
          />
        </div>
        <Button disabled={saving} onClick={() => enter(draftValues(text))}>
          {t("reports.recipients.addButton")}
        </Button>
      </div>
    </Field>
  );
}
