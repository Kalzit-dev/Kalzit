import { useQuery } from "@tanstack/react-query";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Button } from "../../components/Button";
import { Field } from "../../components/Field";
import { TagInput } from "../../components/TagInput";
import { draftValues, type TagInputDraft } from "../../components/tagInputDraft";
import { useI18n } from "../../i18n/i18n";
import { useOrgPermissions } from "../../org/useOrg";
import { listPickableMembers, MAX_PAGE_SIZE } from "../admin/api";
import { REPORTS_KEY, type ReportsStatus } from "./api";
import { type DraftRecipient, initials, looksLikeEmail } from "./model";
import "./reports.css";

/** What ends an address besides Enter; the comma comes last, a name may have one ("Hopper, Grace"). */
const SEPARATORS = [";", ","] as const;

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
  error,
  errorIndex,
  status,
  disabled,
}: {
  id: string;
  orgId: string;
  recipients: readonly DraftRecipient[];
  onChange: (recipients: DraftRecipient[]) => void;
  /** The field's error: the browser's own check or the server's refusal. */
  error: string | undefined;
  /** The recipient the server's refusal names. */
  errorIndex: number | undefined;
  status: ReportsStatus | undefined;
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
  // What was to be added before the members were here, as it stands in the input since.
  const waiting = useRef<TagInputDraft | null>(null);
  const chosen = new Set(recipients.map((recipient) => recipient.userId ?? recipient.email));
  const everyone = members.data ?? [];
  const open = everyone.filter((member) => !chosen.has(member.userId));
  // Until the members are here, a comma may stand in one of their names.
  const namesKnown = !canList || !members.isPending;

  function memberFor(value: string) {
    const needle = value.trim().toLowerCase();
    return open.find(
      (member) => member.email.toLowerCase() === needle || member.name.toLowerCase() === needle,
    );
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
   */
  function add(texts: readonly string[]) {
    const added: DraftRecipient[] = [];
    const refused: string[] = [];
    let waits = false;
    let reason: string | undefined;
    const taken = new Set(chosen);
    for (const value of texts.flatMap((entry) => valuesIn(entry))) {
      const member = memberFor(value);
      const address = value.toLowerCase();
      const problem =
        member !== undefined
          ? taken.has(member.userId)
            ? t("reports.reason.recipient_duplicate")
            : undefined
          : taken.has(address)
            ? t("reports.reason.recipient_duplicate")
            : !looksLikeEmail(value)
              ? t("reports.reason.recipient_email_invalid")
              : status !== undefined && !status.allowExternalRecipients
                ? t("reports.reason.external_not_allowed")
                : undefined;
      if (problem !== undefined) {
        refused.push(value);
        if (!namesKnown && !taken.has(address)) {
          waits = true;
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
    waiting.current = waits ? refused : null;
    setText(refused);
    setOwn(reason);
  }

  const membersCame = useEffectEvent(() => {
    const held = waiting.current;
    waiting.current = null;
    // Not when something else was typed since.
    if (held !== null && held === text) {
      add(draftValues(held));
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
                lead: recipient.userId === undefined ? "@" : initials(name),
                refused: index === errorIndex ? t("reports.recipients.refused") : undefined,
                removeLabel: t("reports.recipients.remove", { name }),
              };
            })}
            value={text}
            onValueChange={(value) => {
              setText(value);
              setOwn(undefined);
            }}
            onAdd={add}
            onRemove={(key) => {
              onChange(recipients.filter((recipient) => keyOf(recipient) !== key));
              setOwn(undefined);
            }}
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
        <Button onClick={() => add(draftValues(text))}>{t("reports.recipients.addButton")}</Button>
      </div>
    </Field>
  );
}
