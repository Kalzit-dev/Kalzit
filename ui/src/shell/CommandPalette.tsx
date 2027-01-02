import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { getRouteApi, useNavigate } from "@tanstack/react-router";
import { type KeyboardEvent, useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ComboboxField, ComboboxList } from "../components/Combobox";
import { Icon, type IconName } from "../components/Icon";
import { type ComboboxGroup, type ComboboxOption, useCombobox } from "../components/useCombobox";
import { ADMIN_PAGES } from "../features/admin/sections";
import { ANALYSES_KEY, fetchAnalyses } from "../features/analyses/api";
import { NAV_ITEMS, seesEntry, useNavGrants } from "../features/nav";
import { LANGUAGES, type MessageKey, useI18n } from "../i18n/i18n";
import { isComposingKey } from "../lib/ime";
import { useEscapeLayer } from "../lib/layers";
import { SEARCH_DELAY_MS } from "../lib/searchDelay";
import { showErrorToast } from "../lib/toasts";
import { useCurrentOrg, useOrgPermissions } from "../org/useOrg";
import { usePreferenceChange } from "../preferences/preferences";
import { Keys } from "../shortcuts/Keys";
import { type ShortcutId, shortcutAria } from "../shortcuts/registry";
import { usePhone } from "../styles/breakpoints";
import { THEMES, useTheme } from "../theme/theme";
import { fuzzyScore } from "./fuzzy";
import { recentsQuery, type SearchHit, search } from "./homeApi";
import { apiErrorText } from "./shellErrors";
import "./shellUx.css";

const appRoute = getRouteApi("/_app");

const PAGE_SIZE = 20;
const RECENT_LIMIT = 5;
const ANALYSIS_LIMIT = 5;

type Group = "recent" | "results" | "create" | "pages" | "appearance" | "language" | "help";

interface PaletteItem {
  key: string;
  label: string;
  /** Where it lives or what it is, read after the label. */
  detail?: string | undefined;
  /** What kind of thing it is (Dashboard, Folder, ...), shown quietly on the right. */
  kind?: string | undefined;
  /** The registry's shortcut that does the same, shown as key caps. */
  shortcut?: ShortcutId | undefined;
  /** The current theme or language: marked with a check. */
  current?: boolean | undefined;
  icon: IconName;
  group: Group;
  score: number;
  run: () => void;
}

/** An entry of the list; the one without an item loads more results. */
interface PaletteOption extends ComboboxOption {
  item?: PaletteItem | undefined;
}

const GROUP_LABEL: Record<Group, MessageKey> = {
  recent: "shell.palette.group.recent",
  results: "shell.palette.group.results",
  create: "shell.palette.group.create",
  pages: "shell.palette.group.pages",
  appearance: "shell.palette.group.appearance",
  language: "shell.palette.group.language",
  help: "shell.palette.group.help",
};

const THEME_ICON: Record<(typeof THEMES)[number], IconName> = {
  system: "screen",
  light: "sun",
  dark: "moon",
  contrast: "contrast",
};

const KIND_ICON: Record<SearchHit["kind"], IconName> = {
  dashboard: "dashboards",
  folder: "dashboards",
  datasource: "dataSources",
};

const KIND_LABEL: Record<SearchHit["kind"], MessageKey> = {
  dashboard: "shell.palette.kind.dashboard",
  folder: "shell.palette.kind.folder",
  datasource: "shell.palette.kind.datasource",
};

/**
 * The command palette (Ctrl+K, Cmd+K on macOS): one text field that finds dashboards, folders and
 * data sources on the server (only what the user may open), the pages of the navigation and
 * administration the user may see, recently opened dashboards and actions. A combobox with a
 * listbox after the WAI-ARIA pattern: focus stays in the field, the arrow keys move the active
 * option, Enter runs it and Escape closes.
 */
export function CommandPalette({
  onClose,
  onShowShortcuts,
  focusMode,
  onToggleFocusMode,
}: {
  onClose: () => void;
  onShowShortcuts: () => void;
  /** Whether focus mode hides the sidebar; undefined where the sidebar cannot hide (narrow). */
  focusMode?: boolean | undefined;
  onToggleFocusMode?: () => void;
}) {
  const { t, language } = useI18n();
  const org = useCurrentOrg();
  const permissions = useOrgPermissions();
  const grants = useNavGrants();
  const navigate = useNavigate();
  const theme = useTheme();
  const narrow = usePhone();
  const inputRef = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  // Enter pressed before the list fits what was typed: its first entry runs once it does.
  const [entering, setEntering] = useState(false);
  const { me } = appRoute.useRouteContext();
  const change = usePreferenceChange(me.id, {
    onFailed: (error) => showErrorToast(apiErrorText(t, error)),
  });
  useEscapeLayer(true, onClose);

  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(text.trim()), SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [text]);

  const focusOnOpen = useEffectEvent(() => inputRef.current?.focus());
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    focusOnOpen();
    return () => {
      if (opener?.isConnected === true) {
        opener.focus();
      }
    };
  }, []);

  const orgId = org?.id ?? "";
  const recents = useQuery({ ...recentsQuery(orgId), enabled: org !== undefined });
  const results = useInfiniteQuery({
    queryKey: ["palette", orgId, query],
    queryFn: ({ pageParam, signal }) =>
      search(orgId, { q: query, cursor: pageParam, limit: PAGE_SIZE }, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    enabled: org !== undefined && query !== "",
  });
  // Saved analyses are found through their own list route; the server's search leaves them out.
  const analyses = useQuery({
    queryKey: [ANALYSES_KEY, orgId, "palette", query],
    queryFn: ({ signal }) => fetchAnalyses(orgId, { q: query, limit: ANALYSIS_LIMIT }, signal),
    enabled: org !== undefined && query !== "" && permissions.has("analyses:read"),
  });

  function go(run: () => void) {
    onClose();
    run();
  }

  const goTo = (to: string) => () => {
    void navigate({ to });
  };

  // Pages the user may open: the navigation (Konto among it) and the administration's sections.
  const pages: PaletteItem[] = [];
  for (const item of NAV_ITEMS) {
    if (seesEntry(item, permissions, grants)) {
      pages.push({
        key: `page:${item.to}`,
        label: t(item.label),
        icon: item.icon,
        group: "pages",
        score: 0,
        run: goTo(item.to),
      });
    }
  }
  for (const section of ADMIN_PAGES) {
    if (section.visible(permissions) && (permissions.isServerAdmin || org !== undefined)) {
      pages.push({
        key: `page:${section.to}`,
        label: t(section.label),
        detail: t("admin.nav"),
        icon: "shieldCheck",
        group: "pages",
        score: 0,
        run: goTo(section.to),
      });
    }
  }

  const actions: PaletteItem[] = [];
  if (org !== undefined && permissions.has("dashboards:write")) {
    actions.push({
      key: "action:new-dashboard",
      label: t("shell.palette.action.newDashboard"),
      icon: "plus",
      group: "create",
      score: 0,
      run: () => void navigate({ to: "/dashboards", search: { create: "dashboard" } }),
    });
  }
  if (org !== undefined && permissions.has("datasources:query")) {
    actions.push({
      key: "action:explore",
      label: t("shell.palette.action.explore"),
      icon: "explore",
      group: "pages",
      score: 0,
      run: goTo("/explore"),
    });
  }
  if (org !== undefined && permissions.has("analyses:read")) {
    pages.push({
      key: "page:/explore/saved",
      label: t("analyses.list.title"),
      detail: t("explore.nav"),
      icon: "explore",
      group: "pages",
      score: 0,
      run: goTo("/explore/saved"),
    });
  }
  if (org !== undefined && permissions.has("datasources:write")) {
    actions.push({
      key: "action:new-datasource",
      label: t("shell.palette.action.newDatasource"),
      icon: "plus",
      group: "create",
      score: 0,
      run: () => void navigate({ to: "/data-sources/new", search: {} }),
    });
  }
  for (const option of THEMES) {
    actions.push({
      key: `action:theme:${option}`,
      label: t("shell.palette.action.theme", { theme: t(`theme.${option}`) }),
      icon: THEME_ICON[option],
      group: "appearance",
      current: option === theme,
      score: 0,
      run: () => change.mutate({ theme: option }),
    });
  }
  for (const option of LANGUAGES) {
    actions.push({
      key: `action:language:${option}`,
      label: t("shell.palette.action.language", { language: t(`language.${option}`) }),
      icon: "globe",
      group: "language",
      current: option === language,
      score: 0,
      run: () => change.mutate({ language: option }),
    });
  }
  if (focusMode !== undefined && onToggleFocusMode !== undefined) {
    actions.push({
      key: "action:focus-mode",
      label: t(focusMode ? "shell.palette.action.focusOff" : "shell.palette.action.focusOn"),
      icon: "sidebar",
      group: "appearance",
      shortcut: "sidebar.focus",
      score: 0,
      run: onToggleFocusMode,
    });
  }
  actions.push({
    key: "action:shortcuts",
    label: t("shell.palette.action.shortcuts"),
    icon: "keyboard",
    group: "help",
    shortcut: "help.toggle",
    score: 0,
    run: onShowShortcuts,
  });

  const recentItems: PaletteItem[] = (recents.data?.items ?? []).map((entry) => ({
    key: `dashboard:${entry.id}`,
    label: entry.title,
    detail: entry.path.join(" / ") || undefined,
    kind: t(KIND_LABEL.dashboard),
    icon: "dashboards",
    group: "recent",
    score: 0,
    run: () => void navigate({ to: "/dashboards/$dashboardId", params: { dashboardId: entry.id } }),
  }));

  let items: PaletteItem[];
  if (query === "") {
    // The explore action and the pages share a group; the groups follow one fixed order.
    const order: Group[] = ["recent", "create", "pages", "appearance", "language", "help"];
    items = [...recentItems.slice(0, RECENT_LIMIT), ...actions, ...pages].sort(
      (a, b) => order.indexOf(a.group) - order.indexOf(b.group),
    );
  } else {
    const hits: PaletteItem[] = (results.data?.pages ?? []).flatMap((page) =>
      page.items.map((hit) => ({
        key: `${hit.kind}:${hit.id}`,
        label: hit.title,
        detail: hit.path.join(" / ") || undefined,
        kind: t(KIND_LABEL[hit.kind]),
        icon: KIND_ICON[hit.kind],
        group: "results" as const,
        score: hit.score,
        run: hitTarget(hit),
      })),
    );
    for (const analysis of analyses.data?.items ?? []) {
      hits.push({
        key: `analysis:${analysis.id}`,
        label: analysis.title,
        kind: t("shell.palette.kind.analysis"),
        icon: "explore",
        group: "results",
        score: fuzzyScore(query, analysis.title) ?? 0,
        run: () =>
          void (analysis.mayQuery
            ? navigate({ to: "/explore", search: { analysis: analysis.id } })
            : navigate({ to: "/explore/saved", search: { q: analysis.title } })),
      });
    }
    const seen = new Set(hits.map((hit) => hit.key));
    const local = [...recentItems.filter((item) => !seen.has(item.key)), ...actions, ...pages]
      .map((item) => ({ ...item, score: fuzzyScore(query, item.label) ?? -1 }))
      .filter((item) => item.score >= 0);
    // Best match first; equal scores keep the server's order, then the local one.
    items = [...hits, ...local]
      .map((item, index) => ({ item, index }))
      .sort((a, b) => b.item.score - a.item.score || a.index - b.index)
      .map(({ item }) => item);
  }

  function hitTarget(hit: SearchHit): () => void {
    switch (hit.kind) {
      case "dashboard":
        return () =>
          void navigate({ to: "/dashboards/$dashboardId", params: { dashboardId: hit.id } });
      case "folder":
        return () => void navigate({ to: "/dashboards", search: { folder: hit.id } });
      case "datasource":
        return () =>
          void navigate({ to: "/data-sources/$datasourceId", params: { datasourceId: hit.id } });
    }
  }

  const more = query !== "" && results.hasNextPage;
  const count = items.length + (more ? 1 : 0);

  // Without a query the options are grouped (recent, actions, pages); results are one ranked list.
  const toOption = (item: PaletteItem): PaletteOption => ({
    key: item.key,
    item,
    keyshortcuts: item.shortcut === undefined ? undefined : shortcutAria(item.shortcut),
  });
  let groups: ComboboxGroup<PaletteOption>[];
  if (query === "") {
    const names = [...new Set(items.map((item) => item.group))];
    groups = names.map((name) => ({
      key: name,
      heading: t(GROUP_LABEL[name]),
      options: items.filter((item) => item.group === name).map(toOption),
    }));
  } else {
    const options = items.map(toOption);
    // A key per page: once the next one is here, the mark takes the place the line had.
    const next = { key: `more:${results.data?.pages.length ?? 0}`, dim: true };
    groups = [{ key: "results", options: more ? [...options, next] : options }];
  }
  const entries = groups.flatMap((group) => group.options);
  const typed = text.trim();
  const searching = query !== "" && results.isFetching && results.data === undefined;
  const behind = typed !== query;
  // A moved mark stays with its entry while late results come in, and goes back with typing.
  const combobox = useCombobox<PaletteOption>({
    groups,
    search: text,
    open: count > 0,
    holds: "place",
    onChoose: ({ item }) => {
      if (item === undefined) {
        void results.fetchNextPage();
      } else {
        go(item.run);
      }
    },
  });
  const current = combobox.active === undefined ? -1 : entries.indexOf(combobox.active);

  useEffect(() => {
    if (current < 0) {
      return;
    }
    const list = document.getElementById(combobox.listId);
    list?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: "nearest" });
  }, [current, combobox.listId]);

  const settled = !behind && !searching && !(query !== "" && analyses.isLoading);
  const enter = useEffectEvent(() => {
    setEntering(false);
    if (combobox.active !== undefined) {
      combobox.choose(combobox.active);
    }
  });
  useEffect(() => {
    if (entering && settled) {
      enter();
    }
  }, [entering, settled]);

  // What this field adds to the keys of a combobox.
  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (isComposingKey(event)) {
      return;
    }
    switch (event.key) {
      case "Enter":
        // The list is not the answer to what was typed yet: asked at once, and its first entry
        // runs when it is. An entry somebody moved to runs as it stands.
        if (behind || (!settled && current <= 0)) {
          event.preventDefault();
          setQuery(typed);
          setEntering(true);
        }
        break;
      case "ArrowDown":
      case "ArrowUp":
        // With nothing to move through the caret stays where it is.
        if (count === 0) {
          event.preventDefault();
        }
        break;
      case "PageDown":
      case "PageUp": {
        event.preventDefault();
        const to = current + (event.key === "PageDown" ? 8 : -8);
        const entry = entries[Math.max(0, Math.min(count - 1, to))];
        if (entry !== undefined) {
          combobox.point(entry);
        }
        break;
      }
      case "Tab":
        // The field is the only stop; the options are reached with the arrow keys.
        event.preventDefault();
        break;
      default:
    }
  }

  let status = "";
  if (typed !== "" && behind) {
    status = "";
  } else if (searching) {
    status = t("shell.palette.searching");
  } else if (results.isError && query !== "") {
    status = apiErrorText(t, results.error);
  } else if (query !== "") {
    status =
      items.length === 0
        ? t("shell.palette.noResults")
        : t("shell.palette.resultCount", { count: items.length });
  }

  function option({ item }: PaletteOption) {
    if (item === undefined) {
      return (
        <span className="palette__label">
          {results.isFetchingNextPage ? t("common.loading") : t("shell.palette.more")}
        </span>
      );
    }
    return (
      <>
        <span className="palette__icon">
          <Icon name={item.icon} />
        </span>
        <span className="palette__label truncate" title={item.label}>
          {item.label}
        </span>
        {item.detail === undefined ? null : (
          <span className="palette__detail truncate" title={item.detail}>
            {item.detail}
          </span>
        )}
        <span className="palette__meta">
          {item.kind === undefined ? null : <span className="palette__kind">{item.kind}</span>}
          {item.shortcut === undefined ? null : <Keys id={item.shortcut} />}
          {item.current === true ? (
            <>
              <span className="palette__check">
                <Icon name="check" />
              </span>
              <span className="visually-hidden">{t("shell.palette.current")}</span>
            </>
          ) : null}
        </span>
      </>
    );
  }

  // A press on the backdrop closes, as Escape does.
  return createPortal(
    <div
      className="palette__backdrop"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="palette" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <h2 id={titleId} className="visually-hidden">
          {t("shell.palette.title")}
        </h2>
        <ComboboxField
          combobox={combobox}
          look="line"
          type="text"
          ref={inputRef}
          label={t("shell.palette.label")}
          placeholder={t(narrow ? "shell.palette.placeholderShort" : "shell.palette.placeholder")}
          value={text}
          onValueChange={(value) => {
            setText(value);
            setEntering(false);
            combobox.rest();
          }}
          onKeyDown={onKeyDown}
          end={<Keys id="layer.close" className="palette__esc keyboard-only" />}
        />
        <ComboboxList
          combobox={combobox}
          label={t("shell.palette.results")}
          layout="commands"
          renderOption={option}
        />
        <p className="palette__status" role="status" aria-live="polite">
          {status}
        </p>
        <p className="palette__hint keyboard-only" aria-hidden="true">
          <span className="palette__hint-part">
            <Keys id="palette.move" />
            {t("shell.palette.hintMove")}
          </span>
          <span className="palette__hint-part">
            <Keys id="palette.run" />
            {t("shell.palette.hintOpen")}
          </span>
          <span className="palette__hint-part">
            <Keys id="layer.close" />
            {t("shell.palette.hintClose")}
          </span>
        </p>
      </div>
    </div>,
    document.body,
  );
}
