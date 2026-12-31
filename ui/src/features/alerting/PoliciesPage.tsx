import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { type DragEvent, type KeyboardEvent, useRef, useState } from "react";
import { buttonClass } from "../../components/Button";
import { Card } from "../../components/Card";
import { ContextMenu, useRowContextMenu } from "../../components/ContextMenu";
import { ConfirmDialog } from "../../components/Dialog";
import { EmptyState } from "../../components/EmptyState";
import { Hint } from "../../components/Hint";
import { Icon } from "../../components/Icon";
import { Notice } from "../../components/Notice";
import { PageActions } from "../../components/Page";
import { Skeleton } from "../../components/Skeleton";
import type { ToolbarMenuEntry } from "../../components/ToolbarMenu";
import { type MessageKey, type Translate, useI18n } from "../../i18n/i18n";
import { isComposingKey } from "../../lib/ime";
import { showToast } from "../../lib/toasts";
import { matchesShortcut, type ShortcutId } from "../../shortcuts/registry";
import { ALERTING_KEY, contactPointsQuery, rulesQuery } from "./api";
import { PathCheck, PolicyTreeRow, useCheckedWays } from "./PolicyTree";
import {
  deletePolicy,
  groupsQuery,
  movePolicy,
  policiesQuery,
  policyKeys,
  policyLimits,
  routingAvailable,
} from "./policies";
import {
  applyMove,
  buildTree,
  canAddChild,
  descendants,
  type Move,
  type MoveTarget,
  moveTarget,
  type Policy,
  type PolicyNode,
  visibleRows,
} from "./policyModel";
import { alertingErrorText } from "./reasons";
import type { PoliciesSearch } from "./routes";
import { AlertingLayout, AlertingLoadFailed, useAlerting } from "./shared";
import "./policyTree.css";

const MOVED: Record<Move | "drag", MessageKey> = {
  up: "alerting.policies.moved.up",
  down: "alerting.policies.moved.down",
  indent: "alerting.policies.moved.indent",
  outdent: "alerting.policies.moved.outdent",
  drag: "alerting.policies.moved",
};

/** The registry's shortcut for each move; the keys themselves are defined there. */
const MOVE_SHORTCUTS: readonly (readonly [ShortcutId, Move])[] = [
  ["policies.moveUp", "up"],
  ["policies.moveDown", "down"],
  ["policies.indentIn", "indent"],
  ["policies.outdent", "outdent"],
];

/**
 * "Alerting > Richtlinien" (board Redesign089, frame 16): the tree of notification policies, each
 * with what it matches and whom it notifies and its times as a sentence, and "Weg prüfen" beside
 * it. Organization admins (`alerts:contacts`) add, move and delete policies; everyone else with
 * `alerts:read` sees the tree read-only.
 */
export function PoliciesPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { orgId, canContacts, status, statusFailure } = useAlerting();
  const available = routingAvailable(status);
  const policies = useQuery({ ...policiesQuery(orgId), enabled: orgId !== "" && available });
  const points = useQuery({ ...contactPointsQuery(orgId), enabled: orgId !== "" });
  const rules = useQuery({ ...rulesQuery(orgId), enabled: orgId !== "" });
  const groups = useQuery({
    ...groupsQuery(orgId, undefined),
    enabled: orgId !== "" && available,
  });
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [focused, setFocused] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<PolicyNode | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const rowRefs = useRef(new Map<string, HTMLDivElement>());
  const limits = policyLimits(status);
  const search = useSearch({ from: "/_app/alerting/policies" }) as PoliciesSearch;
  // "Weg prüfen" beside the tree (frame 16): a rule from the address (`check=`) or typed labels.
  const [checkRule, setCheckRule] = useState(search.check ?? "");
  const [checkText, setCheckText] = useState("");

  const list = policies.data ?? [];
  const root = buildTree(list);
  const rows = visibleRows(root, collapsed);
  const contactList = points.data ?? [];
  const ruleList = rules.data ?? [];
  const directRules = ruleList.filter((rule) => rule.routing === "direct");
  // Rules with a way that has no contact point: "Wird nicht zugestellt".
  const undelivered = ruleList.filter(
    (rule) => rule.routing !== "direct" && (rule.routes ?? []).some((route) => !route.delivers),
  ).length;
  const crowded = (groups.data?.items ?? []).filter(
    (group) => group.catchAll && group.policyId !== null,
  );
  // Groups with data the person may not read: one total, never tied to a policy.
  const hiddenGroups = groups.data?.hiddenGroups ?? 0;

  const move = useMutation({
    mutationFn: (input: { node: PolicyNode; target: MoveTarget; move: Move | null }) =>
      movePolicy(orgId, input.node.policy.id, input.target),
    // The tree shows the move at once; the server's answer (the whole tree) replaces it.
    onMutate: async ({ node, target }) => {
      await queryClient.cancelQueries({ queryKey: policyKeys.list(orgId) });
      queryClient.setQueryData<Policy[]>(policyKeys.list(orgId), (old) =>
        old === undefined ? old : applyMove(old, node.policy.id, target),
      );
    },
    onSuccess: (tree, { node, move: kind }) => {
      queryClient.setQueryData(policyKeys.list(orgId), tree);
      const back: MoveTarget = {
        parentId: node.parent?.policy.id ?? "",
        position: node.parent?.children.indexOf(node) ?? 0,
      };
      showToast({
        message: t(MOVED[kind ?? "drag"], { name: node.policy.name }),
        undo: () => undoMove.mutate({ id: node.policy.id, target: back }),
      });
    },
    onError: (error) => showToast({ message: alertingErrorText(t, error), error: true }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: policyKeys.list(orgId) }),
  });
  const undoMove = useMutation({
    mutationFn: (input: { id: string; target: MoveTarget }) =>
      movePolicy(orgId, input.id, input.target),
    onError: (error) => showToast({ message: alertingErrorText(t, error), error: true }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: policyKeys.list(orgId) }),
  });
  const remove = useMutation({
    // The server deletes the policies below it in the same call.
    mutationFn: (node: PolicyNode) => deletePolicy(orgId, node.policy.id),
    onSuccess: async (_, node) => {
      setDeleting(null);
      // The deleted row held the tree's tab stop: it moves to the parent, so the tree stays
      // reachable by keyboard.
      if (focused !== null && [node, ...descendants(node)].some((n) => n.policy.id === focused)) {
        setFocused(node.parent?.policy.id ?? null);
      }
      showToast({ message: t("alerting.policies.deleted", { name: node.policy.name }) });
      await queryClient.invalidateQueries({ queryKey: [ALERTING_KEY, orgId] });
    },
  });

  function doMove(node: PolicyNode, kind: Move) {
    const target = moveTarget(node, kind, limits.maxDepth);
    if (target === null || move.isPending) return;
    move.mutate({ node, target, move: kind });
    setFocused(node.policy.id);
    requestAnimationFrame(() => rowRefs.current.get(node.policy.id)?.focus());
  }

  function focusRow(id: string | undefined) {
    if (id === undefined) return;
    setFocused(id);
    rowRefs.current.get(id)?.focus();
  }

  function toggle(id: string, open: boolean) {
    setCollapsed((current) => {
      const next = new Set(current);
      if (open) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function onRowKeyDown(event: KeyboardEvent<HTMLDivElement>, node: PolicyNode, index: number) {
    if (event.target !== event.currentTarget || isComposingKey(event)) return;
    if (event.altKey && canContacts) {
      const kind = MOVE_SHORTCUTS.find(([id]) => matchesShortcut(id, event))?.[1];
      if (kind !== undefined) {
        event.preventDefault();
        doMove(node, kind);
      }
      return;
    }
    const open = node.children.length > 0 && !collapsed.has(node.policy.id);
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        focusRow(rows[index + 1]?.policy.id);
        break;
      case "ArrowUp":
        event.preventDefault();
        focusRow(rows[index - 1]?.policy.id);
        break;
      case "Home":
        event.preventDefault();
        focusRow(rows[0]?.policy.id);
        break;
      case "End":
        event.preventDefault();
        focusRow(rows.at(-1)?.policy.id);
        break;
      case "ArrowRight":
        event.preventDefault();
        if (node.children.length === 0) break;
        if (open) focusRow(node.children[0]?.policy.id);
        else toggle(node.policy.id, true);
        break;
      case "ArrowLeft":
        event.preventDefault();
        if (open) toggle(node.policy.id, false);
        else focusRow(node.parent?.policy.id);
        break;
      case "Enter":
        event.preventDefault();
        void navigate({ to: "/alerting/policies/$policyId", params: { policyId: node.policy.id } });
        break;
    }
  }

  function onDrop(event: DragEvent<HTMLDivElement>, over: PolicyNode) {
    event.preventDefault();
    const id = dragging;
    setDragging(null);
    if (id === null || id === over.policy.id || over.parent === null || root === null) return;
    const node = rows.find((row) => row.policy.id === id);
    if (node === undefined || descendants(node).includes(over)) return;
    const box = event.currentTarget.getBoundingClientRect();
    const after = event.clientY > box.top + box.height / 2;
    const siblings = over.parent.children.filter((child) => child !== node);
    const position = siblings.indexOf(over) + (after ? 1 : 0);
    move.mutate({ node, target: { parentId: over.parent.policy.id, position }, move: null });
  }

  const tabStop = focused ?? root?.policy.id ?? null;
  // A policy's "…" on a right click, a long press or the menu key in its row (D5).
  const rowMenu = useRowContextMenu((id) => {
    const node = rows.find((each) => each.policy.id === id);
    return node === undefined || !canContacts
      ? null
      : {
          title: node.policy.name,
          entries: policyEntries(
            t,
            (to) => void navigate(to),
            node,
            limits.maxDepth,
            (kind) => doMove(node, kind),
            () => setDeleting(node),
          ),
        };
  });

  const checked = useCheckedWays(
    orgId,
    root,
    ruleList.find((rule) => rule.id === checkRule),
    checkText,
  );

  // The policies on the checked way are tinted; where it ends carries "Ziel".
  const onWay = new Set<string>();
  const ends = new Set<string>();
  for (const end of checked.ways?.ends ?? []) {
    ends.add(end.policy.id);
    for (let at: PolicyNode | null = end; at !== null; at = at.parent) onWay.add(at.policy.id);
  }
  const entriesOf = (node: PolicyNode) =>
    policyEntries(
      t,
      (to) => void navigate(to),
      node,
      limits.maxDepth,
      (kind) => doMove(node, kind),
      () => setDeleting(node),
    );
  return (
    <AlertingLayout
      tab="policies"
      lead={t(canContacts ? "alerting.policies.leadAdmin" : "alerting.policies.lead")}
      actions={
        canContacts && root !== null ? (
          <PageActions>
            <Link
              to="/alerting/policies/new"
              search={{ parent: root.policy.id }}
              className={buttonClass({ variant: "primary" })}
            >
              <Icon name="plus" />
              {t("alerting.policies.newTitle")}
            </Link>
          </PageActions>
        ) : null
      }
    >
      {!available && status !== undefined ? (
        <EmptyState icon="info" title={t("alerting.policies.missing.title")}>
          {t("alerting.policies.missing.text")}
        </EmptyState>
      ) : statusFailure !== null ? (
        // The policies wait for the status, which says whether this server has them.
        <AlertingLoadFailed
          title={t("alerting.policyTree.loadFailed")}
          error={statusFailure.error}
          onRetry={statusFailure.retry}
        />
      ) : policies.isError ? (
        <AlertingLoadFailed
          title={t("alerting.policyTree.loadFailed")}
          error={policies.error}
          onRetry={() => void policies.refetch()}
        />
      ) : policies.isPending ? (
        <div aria-busy="true">
          <Skeleton lines={4} />
        </div>
      ) : root === null ? null : (
        <div className="policy-page">
          <div className="policy-page__tree">
            {canContacts ? null : <Notice role="status">{t("alerting.policies.readOnly")}</Notice>}
            {root.policy.contactPointIds.length === 0 ? (
              <Notice
                tone="warning"
                actions={
                  canContacts ? (
                    <Link
                      to="/alerting/policies/$policyId"
                      params={{ policyId: root.policy.id }}
                      className="policy-tree__link"
                    >
                      {t("alerting.policies.pickContact")}
                    </Link>
                  ) : undefined
                }
              >
                {undelivered === 1
                  ? t("alerting.policies.rootEmptyOne")
                  : t("alerting.policies.rootEmpty", { count: undelivered })}
              </Notice>
            ) : null}
            {crowded.map((group, index) => (
              <Notice key={group.id ?? `crowded-${index}`} tone="warning">
                {t("alerting.policies.crowded", {
                  name: list.find((policy) => policy.id === group.policyId)?.name ?? "",
                  max: status?.limits.maxActiveGroupsPerOrg ?? 1000,
                })}
              </Notice>
            ))}
            <Card>
              <ContextMenu {...rowMenu.props} />
              <div className="policy-tree">
                <div className="policy-tree__head" aria-hidden="true">
                  <span>{t("alerting.policies.column.policy")}</span>
                  <span>{t("alerting.policyTree.matches")}</span>
                  <span>{t("alerting.policyTree.notifies")}</span>
                  <span />
                </div>
                <div
                  role="tree"
                  aria-label={t("alerting.policies.treeLabel")}
                  data-shortcuts="policies"
                  {...rowMenu.trigger}
                >
                  {rows.map((node, index) => (
                    <PolicyTreeRow
                      key={node.policy.id}
                      node={node}
                      points={contactList}
                      canEdit={canContacts}
                      open={!collapsed.has(node.policy.id)}
                      tabbable={tabStop === node.policy.id}
                      dragging={dragging === node.policy.id}
                      way={
                        ends.has(node.policy.id) ? "end" : onWay.has(node.policy.id) ? "on" : "none"
                      }
                      entries={canContacts ? entriesOf(node) : []}
                      menuRow={rowMenu.row(node.policy.id)}
                      rowRef={(element) => {
                        if (element === null) rowRefs.current.delete(node.policy.id);
                        else rowRefs.current.set(node.policy.id, element);
                      }}
                      onFocus={() => setFocused(node.policy.id)}
                      onKeyDown={(event) => onRowKeyDown(event, node, index)}
                      onToggle={() => toggle(node.policy.id, collapsed.has(node.policy.id))}
                      onDragStart={() => setDragging(node.policy.id)}
                      onDragEnd={() => setDragging(null)}
                      onDrop={(event) => onDrop(event, node)}
                    />
                  ))}
                </div>
              </div>
            </Card>
            {directRules.length === 0 ? null : (
              <Notice actions={<Link to="/alerting">{t("alerting.policies.directShow")}</Link>}>
                {directRules.length === 1
                  ? t("alerting.policies.directNoteOne")
                  : t("alerting.policies.directNote", { count: directRules.length })}
              </Notice>
            )}
            {hiddenGroups === 0 ? null : (
              <Hint>
                {hiddenGroups === 1
                  ? t("alerting.policies.hiddenGroupsOne")
                  : t("alerting.policies.hiddenGroups", { count: hiddenGroups })}
              </Hint>
            )}
            <Hint>{t("alerting.policies.explain")}</Hint>
          </div>
          <div className="policy-page__check">
            <PathCheck
              rules={ruleList}
              ruleId={checkRule}
              onRule={(id) => {
                setCheckRule(id);
                void navigate({
                  to: "/alerting/policies",
                  search: id === "" ? {} : { check: id },
                  replace: true,
                });
              }}
              text={checkText}
              onText={setCheckText}
              checked={checked}
              points={contactList}
            />
          </div>
        </div>
      )}
      <ConfirmDialog
        open={deleting !== null}
        title={t("alerting.policies.deleteTitle", { name: deleting?.policy.name ?? "" })}
        confirmLabel={t("alerting.policies.menu.delete")}
        busy={remove.isPending}
        error={remove.isError ? alertingErrorText(t, remove.error) : null}
        onConfirm={() => deleting !== null && remove.mutate(deleting)}
        onCancel={() => {
          setDeleting(null);
          remove.reset();
        }}
      >
        {deleting === null ? null : deleteText(t, deleting)}
      </ConfirmDialog>
    </AlertingLayout>
  );
}

/**
 * What deleting a policy does: the policies below it go with it; their groups end, and the
 * contact points that had their instances get a resolve unless the new way reaches them too.
 */
export function deleteText(t: Translate, node: PolicyNode): string {
  const below = descendants(node);
  const groups = [node, ...below].reduce((sum, at) => sum + at.policy.activeGroups, 0);
  const parent = node.parent?.policy.name ?? "";
  return [
    below.length === 0
      ? null
      : below.length === 1
        ? t("alerting.policies.deleteChild")
        : t("alerting.policies.deleteChildren", { count: below.length }),
    groups === 0
      ? t("alerting.policies.deleteText", { parent })
      : t("alerting.policies.deleteGroups", { count: groups, parent }),
  ]
    .filter((part) => part !== null)
    .join(" ");
}

/** Where a policy's menu entry leads. */
type PolicyTarget =
  | { to: "/alerting/policies/$policyId"; params: { policyId: string } }
  | { to: "/alerting/policies/new"; search: { parent: string; from?: string } };

/**
 * What a policy's "…" holds, and its context menu on a right click, a long press or the menu key
 * (board ContextMenus086, D5).
 */
function policyEntries(
  t: Translate,
  go: (target: PolicyTarget) => void,
  node: PolicyNode,
  maxDepth: number,
  onMove: (move: Move) => void,
  onDelete: () => void,
): ToolbarMenuEntry[] {
  const { policy } = node;
  const isRoot = node.parent === null;
  const can = (move: Move) => moveTarget(node, move, maxDepth) !== null;
  return [
    {
      key: "edit",
      label: t("alerting.policies.menu.edit"),
      icon: "edit",
      shortcut: "policies.open",
      onSelect: () => go({ to: "/alerting/policies/$policyId", params: { policyId: policy.id } }),
    },
    {
      key: "child",
      label: t("alerting.policies.menu.child"),
      icon: "plus",
      disabled: !canAddChild(node, maxDepth),
      onSelect: () => go({ to: "/alerting/policies/new", search: { parent: policy.id } }),
    },
    ...(isRoot
      ? []
      : ([
          {
            key: "duplicate",
            label: t("alerting.policies.menu.duplicate"),
            icon: "copy",
            onSelect: () =>
              go({
                to: "/alerting/policies/new",
                search: { parent: node.parent?.policy.id ?? "", from: policy.id },
              }),
          },
          { kind: "separator", key: "sep1" },
          {
            key: "up",
            label: t("alerting.policies.menu.up"),
            icon: "arrowUp",
            shortcut: "policies.moveUp",
            disabled: !can("up"),
            onSelect: () => onMove("up"),
          },
          {
            key: "down",
            label: t("alerting.policies.menu.down"),
            icon: "arrowDown",
            shortcut: "policies.moveDown",
            disabled: !can("down"),
            onSelect: () => onMove("down"),
          },
          {
            key: "indent",
            label: t("alerting.policies.menu.indent"),
            icon: "arrowRight",
            shortcut: "policies.indentIn",
            disabled: !can("indent"),
            onSelect: () => onMove("indent"),
          },
          {
            key: "outdent",
            label: t("alerting.policies.menu.outdent"),
            icon: "back",
            shortcut: "policies.outdent",
            disabled: !can("outdent"),
            onSelect: () => onMove("outdent"),
          },
          { kind: "separator", key: "sep2" },
          {
            key: "delete",
            label: t("alerting.policies.menu.delete"),
            icon: "trash",
            danger: true,
            onSelect: onDelete,
          },
        ] satisfies ToolbarMenuEntry[])),
  ];
}
