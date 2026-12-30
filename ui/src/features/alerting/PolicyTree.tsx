import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { type DragEvent, type KeyboardEvent, useId } from "react";
import { Card, CardBody } from "../../components/Card";
import type { useRowContextMenu } from "../../components/ContextMenu";
import { Field, FieldError, Input } from "../../components/Field";
import { Hint } from "../../components/Hint";
import { IconButton } from "../../components/IconButton";
import { Notice } from "../../components/Notice";
import { Select } from "../../components/Select";
import { Tag } from "../../components/Tag";
import { ToolbarMenu, type ToolbarMenuEntry } from "../../components/ToolbarMenu";
import { type Translate, useI18n } from "../../i18n/i18n";
import type { ContactPoint, Rule } from "./api";
import { type CheckedInstance, checkRoutes, policyKeys } from "./policies";
import {
  EACH_INSTANCE,
  effectiveContactPoints,
  findNode,
  type Policy,
  type PolicyNode,
  pathOf,
  shortDuration,
} from "./policyModel";
import {
  ContactChips,
  matcherText,
  parseLabelText,
  routingLabels,
  useDebounced,
} from "./policyParts";
import { alertingErrorText } from "./reasons";
import { labelPairs } from "./ruleModel";
import "./policyTree.css";

/**
 * The tree of notification policies with the alerting switch on (board Redesign089, frame 16,
 * D16): an indented list with three facts per policy (name, what it matches, whom it notifies),
 * the times as a sentence in the second line only where they differ from the parent, and "Weg
 * prüfen" beside it, which tints the policies on a rule's way neutrally and marks the last one
 * "Ziel". The page (PoliciesPage) keeps the data, the keyboard and the moves.
 */

/** A time as the sentence says it: "30 s", "5 min", "4 h". */
function span(secs: number): string {
  return shortDuration(secs);
}

/** How a policy groups: "nach Regel", "nach Regel und Region", "alle zusammen", "jede einzeln". */
function groupText(t: Translate, groupBy: readonly string[]): string {
  if (groupBy.length === 0) return t("alerting.policyTree.groupAll");
  if (groupBy.length === 1 && groupBy[0] === EACH_INSTANCE)
    return t("alerting.policyTree.groupEach");
  const names = groupBy.map((label) =>
    label === "alertname" ? t("alerting.policyTree.rule") : label,
  );
  return t("alerting.policyTree.groupBy", { labels: names.join(", ") });
}

/**
 * The second line of a policy: how it groups and its own times as one sentence ("Gebündelt nach
 * Regel · erste Nachricht nach 30 s, weitere alle 5 min, Wiederholung alle 4 h"), or "Zeiten wie
 * „Standard“" when it sets neither; then its active groups and escalation steps.
 */
export function timingSentence(
  t: Translate,
  node: PolicyNode,
  points: readonly ContactPoint[],
): string {
  const { policy } = node;
  const grouping = policy.groupBy === null ? null : groupText(t, policy.groupBy);
  const times: string[] = [];
  if (policy.groupWaitSecs !== null) {
    times.push(t("alerting.policyTree.wait", { time: span(policy.groupWaitSecs) }));
  }
  if (policy.groupIntervalSecs !== null) {
    times.push(t("alerting.policyTree.interval", { time: span(policy.groupIntervalSecs) }));
  }
  if (policy.repeatIntervalSecs !== null) {
    times.push(
      policy.repeatIntervalSecs === 0
        ? t("alerting.policyTree.noRepeat")
        : t("alerting.policyTree.repeat", { time: span(policy.repeatIntervalSecs) }),
    );
  }
  const like =
    grouping === null && times.length === 0 && node.parent !== null
      ? t("alerting.policyTree.timesLike", { name: node.parent.policy.name })
      : null;
  const groups =
    policy.activeGroups === 0
      ? null
      : policy.activeGroups === 1
        ? t("alerting.policyTree.groupsOne")
        : t("alerting.policyTree.groupsMany", { count: policy.activeGroups });
  const steps = policy.escalations.map((step) =>
    t("alerting.policyTree.escalates", {
      after: span(step.waitSecs),
      names: step.contactPointIds
        .map((id) => points.find((point) => point.id === id)?.name ?? "–")
        .join(", "),
    }),
  );
  const parts = [like, grouping, times.length === 0 ? null : times.join(", "), groups, ...steps];
  return capitalize(parts.filter((part) => part !== null).join(" · "));
}

function capitalize(text: string): string {
  return text.charAt(0).toLocaleUpperCase() + text.slice(1);
}

export interface PolicyTreeRowProps {
  node: PolicyNode;
  points: readonly ContactPoint[];
  canEdit: boolean;
  open: boolean;
  tabbable: boolean;
  dragging: boolean;
  /** On the way "Weg prüfen" shows: tinted; `end` marks where it ends ("Ziel"). */
  way: "none" | "on" | "end";
  entries: ToolbarMenuEntry[];
  menuRow: ReturnType<ReturnType<typeof useRowContextMenu>["row"]>;
  rowRef: (element: HTMLDivElement | null) => void;
  onFocus: () => void;
  onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void;
  onToggle: () => void;
  onDragStart: () => void;
  onDragEnd: () => void;
  onDrop: (event: DragEvent<HTMLDivElement>) => void;
}

/**
 * The tree indents at most four levels (board Redesign089, frames 16 and 18); the server allows
 * up to 20 below the root (`alerting.max_policy_depth`, server/src/settings.rs).
 */
export const SHOWN_DEPTH = 4;

/**
 * The way down to a policy deeper than the indented levels, "Standard › … › Lager › Nachts":
 * the root, then its parent and itself. Null for a policy the indent shows.
 */
export function pathLine(node: PolicyNode): string | null {
  if (node.depth <= SHOWN_DEPTH) return null;
  const names: string[] = [];
  for (let at: PolicyNode | null = node; at !== null; at = at.parent) {
    names.unshift(at.policy.name);
  }
  const root = names[0] ?? "";
  const parent = names[names.length - 2] ?? "";
  return [root, "…", parent, node.policy.name].join(" › ");
}

/** One policy of the tree: name with its line, what it matches, whom it notifies, its menu. */
export function PolicyTreeRow(props: PolicyTreeRowProps) {
  const { t } = useI18n();
  const { node, points, canEdit } = props;
  const { policy } = node;
  const isRoot = node.parent === null;
  const siblings = node.parent?.children.length ?? 1;
  const position = (node.parent?.children.indexOf(node) ?? 0) + 1;
  const contacts = effectiveContactPoints(node);
  const line = timingSentence(t, node, points);
  const path = pathLine(node);
  const id = useId();
  // The row is named by the name it shows; its tags, lines and cells follow as its description.
  const ends = props.way === "end";
  const details = [
    ends ? `${id}-end` : null,
    policy.continue ? `${id}-continue` : null,
    path === null ? null : `${id}-path`,
    line === "" ? null : `${id}-line`,
    `${id}-matches`,
    `${id}-notifies`,
  ].filter((part) => part !== null);
  return (
    <div
      ref={props.rowRef}
      role="treeitem"
      aria-level={node.depth + 1}
      aria-setsize={siblings}
      aria-posinset={position}
      aria-expanded={node.children.length === 0 ? undefined : props.open}
      aria-labelledby={`${id}-name`}
      aria-describedby={details.join(" ")}
      tabIndex={props.tabbable ? 0 : -1}
      className="policy-tree__row"
      data-depth={Math.min(node.depth, SHOWN_DEPTH + 1)}
      data-way={props.way === "none" ? undefined : props.way}
      data-dragging={props.dragging || undefined}
      {...props.menuRow}
      draggable={canEdit && !isRoot}
      onDragStart={(event) => {
        if (event.target !== event.currentTarget) return;
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", policy.id);
        props.onDragStart();
      }}
      onDragEnd={props.onDragEnd}
      onFocus={(event) => event.target === event.currentTarget && props.onFocus()}
      onKeyDown={props.onKeyDown}
      onDragOver={(event) => canEdit && !isRoot && event.preventDefault()}
      onDrop={props.onDrop}
    >
      <span className="policy-tree__name">
        {/* The elbow and the toggle stand before the text, so the name and its second line
            share one edge. */}
        {isRoot ? null : (
          <span className="policy-tree__elbow" aria-hidden="true">
            └
          </span>
        )}
        {/* Every row keeps the toggle's room, so a policy's name stands one step right of its
            parent's, with or without policies below it. */}
        <span className="policy-tree__toggle">
          {node.children.length === 0 ? null : (
            <IconButton
              icon={props.open ? "chevronDown" : "chevron"}
              tabIndex={-1}
              label={t("alerting.policies.toggle", { name: policy.name })}
              aria-expanded={props.open}
              onClick={props.onToggle}
            />
          )}
        </span>
        <span className="policy-tree__body">
          <span className="policy-tree__title">
            <Link
              id={`${id}-name`}
              to="/alerting/policies/$policyId"
              params={{ policyId: policy.id }}
              tabIndex={-1}
            >
              {policy.name}
            </Link>
            {ends ? <Tag id={`${id}-end`}>{t("alerting.policyTree.end")}</Tag> : null}
            {policy.continue ? (
              <Tag id={`${id}-continue`}>{t("alerting.policies.continue")}</Tag>
            ) : null}
          </span>
          {path === null ? null : (
            <span id={`${id}-path`} className="policy-tree__path">
              {path}
            </span>
          )}
          {line === "" ? null : (
            <span id={`${id}-line`} className="policy-tree__sub">
              {line}
            </span>
          )}
        </span>
      </span>
      <span
        id={`${id}-matches`}
        className="policy-tree__cell"
        data-label={t("alerting.policyTree.matches")}
      >
        <span className="visually-hidden">{`${t("alerting.policyTree.matches")}: `}</span>
        {isRoot ? (
          <span className="policy-tree__sub">{t("alerting.policyTree.rootMatches")}</span>
        ) : (
          <span className="policy-tree__chips">
            {policy.matchers.map((matcher) => (
              <Tag mono key={matcherText(matcher)} translate="no">
                {matcherText(matcher)}
              </Tag>
            ))}
          </span>
        )}
      </span>
      <span
        id={`${id}-notifies`}
        className="policy-tree__cell"
        data-label={t("alerting.policyTree.notifies")}
      >
        <span className="visually-hidden">{`${t("alerting.policyTree.notifies")}: `}</span>
        {contacts.value.length === 0 ? (
          <span className="policy-tree__nobody">{t("alerting.policyTree.nobody")}</span>
        ) : (
          <span className="policy-tree__chips">
            <ContactChips ids={contacts.value} points={points} />
            {contacts.from === null ? null : (
              <span className="policy-tree__sub">{t("alerting.policies.inherited")}</span>
            )}
          </span>
        )}
      </span>
      <span className="policy-tree__end">
        {canEdit ? (
          <ToolbarMenu
            label={t("alerting.policies.menu.label", { name: policy.name })}
            icon="more"
            entries={props.entries}
          />
        ) : null}
      </span>
    </div>
  );
}

/** The ways of one checked instance: each end with the policies on the way to it. */
export interface CheckedWays {
  labels: Record<string, string>;
  hidden: boolean;
  ends: PolicyNode[];
}

function waysOf(root: PolicyNode, item: CheckedInstance): CheckedWays {
  return {
    labels: item.labels,
    hidden: item.dataHidden,
    ends: item.routes.flatMap((route) => {
      const node = findNode(root, route.policyId);
      return node === undefined ? [] : [node];
    }),
  };
}

/**
 * What "Weg prüfen" found for the chosen rule or the typed labels: the first instance's ways, and
 * how many instances there are (the card says it shows the first of them).
 * Null while nothing is chosen or typed, or the answer is on its way.
 */
export function useCheckedWays(
  orgId: string,
  root: PolicyNode | null,
  rule: Rule | undefined,
  text: string,
): { ways: CheckedWays | null; error: unknown; truncated: boolean; count: number } {
  const typed = useDebounced(parseLabelText(text), 300);
  const hasTyped = Object.keys(typed).length > 0;
  // A stored rule's instances are checked on the server, which has their labels; a rule without
  // instances goes by its own labels and name.
  const byRule = useQuery({
    queryKey: [...policyKeys.list(orgId), "route", rule?.id ?? ""],
    queryFn: ({ signal }) => checkRoutes(orgId, { ruleId: rule?.id ?? "" }, signal),
    enabled: rule !== undefined && orgId !== "",
  });
  const ruleEmpty = byRule.data !== undefined && byRule.data.items.length === 0;
  const labels =
    rule !== undefined ? (ruleEmpty ? routingLabels(rule) : null) : hasTyped ? typed : null;
  const byLabels = useQuery({
    queryKey: [...policyKeys.list(orgId), "route-typed", JSON.stringify(labels)],
    queryFn: ({ signal }) => checkRoutes(orgId, { labels: [labels ?? {}] }, signal),
    enabled: labels !== null && orgId !== "",
    staleTime: 10_000,
  });
  const answer = rule !== undefined && !ruleEmpty ? byRule : byLabels;
  const first = answer.data?.items[0];
  return {
    ways: root === null || first === undefined ? null : waysOf(root, first),
    error: answer.isError ? answer.error : null,
    truncated: answer.data?.truncated === true,
    // How many instances the answer holds; the ways shown are the first one's.
    count: answer.data?.items.length ?? 0,
  };
}

/**
 * "Weg prüfen" beside the tree (frame 16): a rule or typed labels, the labels it goes by, and the
 * way as numbered sentences for keyboard and screen readers; the tree tints the same way.
 */
export function PathCheck({
  rules,
  ruleId,
  onRule,
  text,
  onText,
  checked,
  points,
}: {
  rules: readonly Rule[];
  ruleId: string;
  onRule: (id: string) => void;
  text: string;
  onText: (text: string) => void;
  checked: ReturnType<typeof useCheckedWays>;
  points: readonly ContactPoint[];
}) {
  const { t } = useI18n();
  const rule = rules.find((each) => each.id === ruleId);
  const { ways } = checked;
  return (
    <Card title={t("alerting.policyTree.check")} titleAs="h2" id="route-checker" tabIndex={-1}>
      <CardBody>
        <div className="policy-check">
          <Field
            label={t("alerting.policyTree.ruleOrLabels")}
            hint={t("alerting.policyTree.typeHint")}
          >
            <Select value={ruleId} onChange={onRule}>
              <option value="">{t("alerting.policies.check.pickRule")}</option>
              {rules.map((each) => (
                <option key={each.id} value={each.id}>
                  {each.name}
                </option>
              ))}
            </Select>
          </Field>
          {rule === undefined ? (
            <Field label={t("alerting.policies.check.labels")}>
              <Input
                mono
                value={text}
                spellCheck={false}
                placeholder={t("alerting.policyTree.placeholder")}
                onChange={(event) => onText(event.target.value)}
              />
            </Field>
          ) : null}
          <div className="policy-check__result" aria-live="polite">
            {rule?.routing === "direct" ? (
              <Notice>{t("alerting.policies.check.direct")}</Notice>
            ) : checked.error !== null ? (
              <FieldError announce={false}>{alertingErrorText(t, checked.error)}</FieldError>
            ) : ways === null ? (
              <Hint>
                {t(
                  rule === undefined
                    ? "alerting.policies.check.empty"
                    : "alerting.policyTree.checking",
                )}
              </Hint>
            ) : (
              <>
                {checked.count > 1 ? (
                  <Hint>{t("alerting.policyTree.firstOf", { count: checked.count })}</Hint>
                ) : null}
                <WaySentences ways={ways} points={points} />
              </>
            )}
            {checked.truncated ? <Hint>{t("alerting.routing.truncated")}</Hint> : null}
          </div>
        </div>
      </CardBody>
    </Card>
  );
}

function WaySentences({ ways, points }: { ways: CheckedWays; points: readonly ContactPoint[] }) {
  const { t } = useI18n();
  return (
    <>
      {ways.hidden ? (
        <Hint>{t("alerting.policies.check.hidden")}</Hint>
      ) : (
        <span className="policy-tree__chips">
          {labelPairs(ways.labels).map((pair) => (
            <Tag mono key={pair} translate="no">
              {pair}
            </Tag>
          ))}
        </span>
      )}
      {ways.ends.length === 0 ? <Hint>{t("alerting.policyTree.noWay")}</Hint> : null}
      {ways.ends.map((end) => (
        <ol key={end.policy.id} className="policy-check__way">
          {pathOf(end).map((policy, index, path) => (
            <li key={policy.id}>
              <strong>{policy.name}</strong>
              {": "}
              {stepText(t, policy, index === 0, index < path.length - 1)}
            </li>
          ))}
          <li>{endText(t, end, points)}</li>
        </ol>
      ))}
    </>
  );
}

function stepText(t: Translate, policy: Policy, isRoot: boolean, goesOn: boolean): string {
  if (isRoot) {
    return t(goesOn ? "alerting.policyTree.stepRootOn" : "alerting.policyTree.stepRoot");
  }
  return t("alerting.policyTree.stepMatch", {
    matchers: policy.matchers.map(matcherText).join(", "),
  });
}

/** "Hier endet der Weg. Gemeldet wird an …; nach 30 min ohne Stummschaltung auch an …". */
export function endText(t: Translate, end: PolicyNode, points: readonly ContactPoint[]): string {
  const name = (id: string) => points.find((point) => point.id === id)?.name ?? "–";
  const contacts = effectiveContactPoints(end).value;
  const parts = [
    t("alerting.policyTree.endsHere"),
    contacts.length === 0
      ? t("alerting.policyTree.toNobody")
      : t("alerting.policyTree.notifiesTo", { names: contacts.map(name).join(", ") }),
    ...end.policy.escalations.map((step) =>
      t("alerting.policyTree.alsoAfter", {
        after: span(step.waitSecs),
        names: step.contactPointIds.map(name).join(", "),
      }),
    ),
  ];
  return parts.join(" ");
}
