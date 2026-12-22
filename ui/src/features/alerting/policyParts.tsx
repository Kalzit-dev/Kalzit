import { useEffect, useState } from "react";
import { Tag } from "../../components/Tag";
import { type Translate, useI18n } from "../../i18n/i18n";
import type { ContactKind, ContactPoint, Rule } from "./api";
import {
  blockedBy,
  EACH_INSTANCE,
  effectiveContactPoints,
  effectiveValue,
  findNode,
  type Policy,
  type PolicyMatcher,
  type PolicyNode,
  pathOf,
  policyMatches,
  shortDuration,
  walk,
} from "./policyModel";
import "./alerting.css";

/**
 * Pieces the policy pages, the rule editor and the rules list share: a contact point as a chip,
 * a way as "Standard › Lager › Lager kritisch", the times with inherited ones as a word, and the
 * route checker ("Weg prüfen").
 */

const KIND_LETTER: Record<ContactKind, string> = {
  mail: "M",
  webhook: "W",
  slack: "S",
  teams: "T",
  jira: "J",
};

/** A contact point with its kind as a letter; never recipients or URLs. */
export function ContactChip({ point }: { point: ContactPoint | undefined }) {
  const { t } = useI18n();
  if (point === undefined) {
    return <Tag>{t("alerting.policies.unknownContact")}</Tag>;
  }
  return (
    <Tag title={t(`alerting.contact.kind.${point.kind}`)}>
      <span className="alert-kind" aria-hidden="true">
        {KIND_LETTER[point.kind]}
      </span>
      {point.name}
      <span className="visually-hidden">({t(`alerting.contact.kind.${point.kind}`)})</span>
    </Tag>
  );
}

export function ContactChips({
  ids,
  points,
}: {
  ids: readonly string[];
  points: readonly ContactPoint[];
}) {
  return (
    <span className="alert-labels">
      {ids.map((id) => (
        <ContactChip key={id} point={points.find((point) => point.id === id)} />
      ))}
    </span>
  );
}

export function matcherText(matcher: PolicyMatcher): string {
  return `${matcher.label} ${matcher.op} ${matcher.value}`;
}

/** "Standard › Lager › Lager kritisch". */
export function wayText(node: PolicyNode): string {
  return pathOf(node)
    .map((policy) => policy.name)
    .join(" › ");
}

export function WayText({ node }: { node: PolicyNode }) {
  const path = pathOf(node);
  return (
    <span className="alert-way">
      {/* The separator is an item of its own: the row's gap spaces it evenly on both sides. */}
      {path.flatMap((policy, index) => [
        ...(index === 0
          ? []
          : [
              <span key={`${policy.id}-sep`} className="alert-way__sep" aria-hidden="true">
                ›
              </span>,
            ]),
        <span key={policy.id}>
          {index === 0 ? null : <span className="visually-hidden">, </span>}
          {policy.name}
        </span>,
      ])}
    </span>
  );
}

/** A duration in the tree's short form; 0 for the repeat is "aus". */
export function timeText(t: Translate, secs: number, repeat = false): string {
  return repeat && secs === 0 ? t("alerting.policies.off") : shortDuration(secs);
}

export function groupByText(t: Translate, groupBy: readonly string[]): string {
  if (groupBy.length === 0) return t("alerting.policies.group.all");
  if (groupBy.length === 1 && groupBy[0] === EACH_INSTANCE)
    return t("alerting.policies.group.each");
  return groupBy.join(", ");
}

/** The three times of a node as they apply: "30 s · 5 min · 4 h". */
export function effectiveTimesText(t: Translate, node: PolicyNode): string {
  return [
    timeText(t, effectiveValue(node, "groupWaitSecs").value),
    timeText(t, effectiveValue(node, "groupIntervalSecs").value),
    timeText(t, effectiveValue(node, "repeatIntervalSecs").value, true),
  ].join(" · ");
}

/** What a way delivers: contact points, group, times, escalation. */
export function WayFacts({ node, points }: { node: PolicyNode; points: readonly ContactPoint[] }) {
  const { t } = useI18n();
  const contacts = effectiveContactPoints(node).value;
  const steps = node.policy.escalations;
  return (
    <dl className="alert-facts">
      <dt>{t("alerting.policies.column.contactPoints")}</dt>
      <dd>
        {contacts.length === 0 ? (
          <span className="alert-warn-text">{t("alerting.policies.notDelivered")}</span>
        ) : (
          <ContactChips ids={contacts} points={points} />
        )}
      </dd>
      <dt>{t("alerting.policies.facts.group")}</dt>
      <dd>{groupByText(t, effectiveValue(node, "groupBy").value)}</dd>
      <dt>{t("alerting.policies.facts.times")}</dt>
      <dd>{effectiveTimesText(t, node)}</dd>
      {steps.length === 0 ? null : (
        <>
          <dt>{t("alerting.policies.facts.escalation")}</dt>
          <dd>
            {steps
              .map((step) =>
                t("alerting.policies.facts.step", {
                  after: shortDuration(step.waitSecs),
                  names: step.contactPointIds
                    .map((id) => points.find((point) => point.id === id)?.name ?? "–")
                    .join(", "),
                }),
              )
              .join(" · ")}
          </dd>
        </>
      )}
    </dl>
  );
}

/** The value after it stayed the same for `ms`; compared by content, so a new object is fine. */
export function useDebounced<T>(value: T, ms: number): T {
  const key = JSON.stringify(value);
  const [shown, setShown] = useState({ key, value });
  useEffect(() => {
    if (key === shown.key) return;
    const timer = setTimeout(() => setShown({ key, value }), ms);
    return () => clearTimeout(timer);
  }, [key, value, ms, shown.key]);
  return shown.value;
}

export function parseLabelText(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of text.split(/[\n,]+/)) {
    const at = part.indexOf("=");
    if (at <= 0) continue;
    const key = part.slice(0, at).trim();
    if (key !== "") out[key] = part.slice(at + 1).trim();
  }
  return out;
}

/** An instance's labels as the tree sees them: the rule's, the instance's and the rule name. */
export function routingLabels(
  rule: Pick<Rule, "name" | "labels">,
  instance: Readonly<Record<string, string>> = {},
): Record<string, string> {
  return { ...rule.labels, ...instance, alertname: rule.name };
}

/** Why a policy whose own conditions hold is not reached: an earlier sibling stops the search. */
function blockedNotes(
  root: PolicyNode,
  routes: readonly PolicyNode[],
  labels: Readonly<Record<string, string>>,
): { policy: Policy; by: Policy }[] {
  const onWay = new Set<string>();
  for (const end of routes) for (const policy of pathOf(end)) onWay.add(policy.id);
  const out: { policy: Policy; by: Policy }[] = [];
  for (const node of walk(root)) {
    if (node.parent === null || onWay.has(node.policy.id) || !onWay.has(node.parent.policy.id)) {
      continue;
    }
    // Regular expressions are the server's to judge; a note never guesses about them.
    if (!exactOnly(node.policy) || !policyMatches(node.policy, labels)) continue;
    const by = blockedBy(node, labels);
    if (by !== null && exactOnly(by)) out.push({ policy: node.policy, by });
  }
  return out;
}

/** Whether a policy's conditions are only = and != (no regular expression). */
function exactOnly(policy: Policy): boolean {
  return policy.matchers.every((matcher) => matcher.op === "=" || matcher.op === "!=");
}

/** The ways of one set of labels as the server's route check answered them, as cards. */
export function Ways({
  root,
  labels,
  points,
  ends,
  explain = true,
}: {
  root: PolicyNode;
  labels: Readonly<Record<string, string>>;
  points: readonly ContactPoint[];
  /** The policies the ways end at, in the server's order. */
  ends: readonly string[];
  /** Whether to say why a matching policy is not reached (not for hidden labels). */
  explain?: boolean;
}) {
  const { t } = useI18n();
  const routes = ends.flatMap((id) => {
    const node = findNode(root, id);
    return node === undefined ? [] : [node];
  });
  const notes = explain ? blockedNotes(root, routes, labels) : [];
  return (
    <div className="alert-ways">
      <p className="alert-overline">
        {t("alerting.policies.check.ways", { count: routes.length })}
      </p>
      {routes.map((node) => (
        <section key={node.policy.id} className="alert-way-card">
          <p className="alert-way-card__head">
            <WayText node={node} />
            {node.policy.continue ? <Tag>{t("alerting.policies.continue")}</Tag> : null}
          </p>
          <WayFacts node={node} points={points} />
        </section>
      ))}
      {notes.map((note) => (
        <p key={note.policy.id} className="alert-hint">
          {t("alerting.policies.check.blocked", { name: note.policy.name, by: note.by.name })}
        </p>
      ))}
    </div>
  );
}
