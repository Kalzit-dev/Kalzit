import { useQuery } from "@tanstack/react-query";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { useId, useState } from "react";
import { Button, buttonClass } from "../../components/Button";
import { LabelledSelect, ListSearch, ListToolbar } from "../../components/ListToolbar";
import { STACK_ROLES } from "../../components/stackTable";
import { TabPanel, Tabs } from "../../components/Tabs";
import { type MessageKey, type Translate, useI18n } from "../../i18n/i18n";
import { LoadState } from "../admin/components/Section";
import { SectionActions } from "../settings/SectionActions";
import { listKeys, type Plugin, type PluginList, pluginKeys } from "./api";
import { CatalogTab } from "./CatalogTab";
import { type CatalogItem, type CatalogView, catalogKeys, getCatalog } from "./catalogApi";
import { useHostSwitch } from "./hooks";
import { InstallDialog } from "./InstallDialog";
import {
  anyWaiting,
  PluginId,
  PluginMark,
  PluginStatusLabel,
  PublisherBadge,
  ROW_HEADER,
  SignatureLabel,
  TableScroll,
  UnsignedBanner,
  useNow,
  usePlugins,
} from "./parts";
import { permissionText, pluginStatus } from "./status";
import { TrustTab } from "./TrustTab";
import "./plugins.css";

export const PLUGIN_TABS = ["installed", "catalog", "trust"] as const;
export type PluginTab = (typeof PLUGIN_TABS)[number];

const TAB_LABEL: Record<PluginTab, MessageKey> = {
  installed: "plugins.tab.installed",
  catalog: "plugins.tab.catalog",
  trust: "plugins.tab.trust",
};

function tabOf(hash: string): PluginTab {
  const name = decodeURIComponent(hash.replace(/^#/, ""));
  // A search result for a catalog setting (`#plugins.catalog_url`) opens the catalog.
  if (name.startsWith("plugins.catalog")) {
    return "catalog";
  }
  return (PLUGIN_TABS as readonly string[]).includes(name) ? (name as PluginTab) : "installed";
}

/** The catalog as the tab and the strip show it: the shared first page of the catalog tab. */
function useCatalogSummary() {
  return useQuery({
    queryKey: catalogKeys.view("", "", ""),
    queryFn: ({ signal }) => getCatalog("", "", "", signal),
  });
}

/** The catalog tab's count: `off`, or the number of plugins it lists. */
function catalogCount(t: (key: "plugins.tab.catalogOff") => string, view: CatalogView | undefined) {
  if (view === undefined || view.state === "off") {
    return t("plugins.tab.catalogOff");
  }
  return view.state === "ready" || view.state === "expired" || view.state === "untrusted"
    ? view.counts.all
    : null;
}

/**
 * The trust tab's count: the keys it lists, Kalzit's own built-in key with the added ones (the
 * tab lists it first, so "0 keys" over one listed key never shows).
 */
function keysText(t: Translate, added: number): string {
  const all = added + 1;
  return all === 1 ? t("plugins.tab.keysOne") : t("plugins.tab.keys", { count: all });
}

/**
 * Verwaltung > Plugins (board docs/design/blueprint/Plugins.dc.html, frames 1, 5 and 6): the
 * installed plugins, the catalog and the trusted keys as tabs, each with its own address
 * (`#catalog`, `#trust`); the plugin log and "Install from file" stand in the page's header.
 * While unsigned plugins are allowed, a band says so above everything.
 */
export function PluginsSection() {
  const { t } = useI18n();
  const plugins = usePlugins();
  const { hash } = useLocation();
  const navigate = useNavigate();
  const tabsId = useId();
  const tab = tabOf(hash);
  const [installing, setInstalling] = useState(false);
  /** A catalog entry whose install was asked for. */
  const [fromCatalog, setFromCatalog] = useState<CatalogItem | null>(null);
  const catalog = useCatalogSummary();
  // The trust tab's count; the tab itself reads the same list.
  const keys = useQuery({ queryKey: pluginKeys.keys, queryFn: ({ signal }) => listKeys(signal) });
  /** A key id to compare when "Check key and trust" opened the trust tab from a refused package. */
  const [trustKeyId, setTrustKeyId] = useState<string | null>(null);
  const hostSwitch = useHostSwitch();

  function choose(next: PluginTab) {
    void navigate({
      to: "/admin/server/$section",
      params: { section: "plugins" },
      hash: next === "installed" ? "" : next,
      // Kept: the way back to the phone's list of sections (SettingsLayout.tsx).
      state: true,
      replace: true,
    });
  }

  if (plugins.data === undefined) {
    return <LoadState error={plugins.error} onRetry={() => void plugins.refetch()} />;
  }
  const list = plugins.data;
  return (
    <div className="plugins">
      <SectionActions
        frequent={[
          {
            key: "log",
            label: t("plugins.log.link"),
            icon: "checklist",
            onSelect: () =>
              void navigate({ to: "/admin/server/audit", search: { action: "plugins." } }),
            link: (className, content) => (
              <Link to="/admin/server/audit" search={{ action: "plugins." }} className={className}>
                {content}
              </Link>
            ),
          },
        ]}
      >
        <Button variant="primary" icon="upload" onClick={() => setInstalling(true)}>
          {t("plugins.install.open")}
        </Button>
      </SectionActions>
      <UnsignedBanner
        list={list}
        busy={hostSwitch.isPending}
        onTurnOff={() => hostSwitch.mutate({ allowUnsigned: false })}
      />
      <Tabs
        label={t("plugins.tabs")}
        idBase={tabsId}
        value={tab}
        onChange={choose}
        tabs={PLUGIN_TABS.map((name) => ({
          key: name,
          label: t(TAB_LABEL[name]),
          count:
            name === "installed"
              ? list.items.length
              : name === "catalog"
                ? (catalogCount(t, catalog.data) ?? undefined)
                : keys.data === undefined
                  ? undefined
                  : keysText(t, keys.data.length),
        }))}
      />
      <TabPanel idBase={tabsId} value={tab}>
        {tab === "installed" ? (
          <InstalledTab list={list} catalog={catalog.data} />
        ) : tab === "catalog" ? (
          <CatalogTab
            onInstallFile={() => setInstalling(true)}
            onInstall={setFromCatalog}
            onCheckKey={(keyId) => {
              setTrustKeyId(keyId);
              choose("trust");
            }}
          />
        ) : (
          <TrustTab list={list} compareKeyId={trustKeyId} onCompared={() => setTrustKeyId(null)} />
        )}
      </TabPanel>
      {installing || fromCatalog !== null ? (
        <InstallDialog
          key={fromCatalog === null ? "file" : `${fromCatalog.id}@${fromCatalog.version}`}
          list={list}
          catalogEntry={fromCatalog ?? undefined}
          onClose={() => {
            setInstalling(false);
            setFromCatalog(null);
          }}
          onTrustKey={(keyId) => {
            setInstalling(false);
            setFromCatalog(null);
            setTrustKeyId(keyId);
            choose("trust");
          }}
          onAllowUnsigned={() => {
            setInstalling(false);
            setFromCatalog(null);
            choose("trust");
          }}
        />
      ) : null}
    </div>
  );
}

type KindFilter = "all" | "datasource" | "panel" | "app";

/** A plugin without a process on the server: a panel or an app, drawn in the browser. */
export const inBrowser = (plugin: Pick<Plugin, "kind">) =>
  plugin.kind === "panel" || plugin.kind === "app";
type StatusFilter = "all" | "problems" | "updates";

/** The words of a problem in the strip ("1 crashed"), by the status label it shows. */
const PROBLEM_COUNT: Partial<Record<MessageKey, MessageKey>> = {
  "plugins.status.crashed": "plugins.strip.problem.crashed",
  "plugins.status.stopped": "plugins.strip.problem.stopped",
  "plugins.status.notLoaded": "plugins.strip.problem.notLoaded",
  "plugins.status.untrusted": "plugins.strip.problem.untrusted",
};

/** Whether a plugin matches the search: its name, id or publisher, ignoring case. */
function matches(plugin: Plugin, search: string): boolean {
  const needle = search.trim().toLocaleLowerCase();
  return (
    needle === "" ||
    [plugin.name, plugin.id, plugin.publisher ?? ""].some((text) =>
      text.toLocaleLowerCase().includes(needle),
    )
  );
}

/** The status strip and the table of installed plugins (board frame 1). */
function InstalledTab({ list, catalog }: { list: PluginList; catalog: CatalogView | undefined }) {
  const { t } = useI18n();
  const now = useNow(anyWaiting(list));
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState<KindFilter>("all");
  const [status, setStatus] = useState<StatusFilter>("all");
  const items = list.items;
  const statuses = new Map(items.map((plugin) => [plugin.id, pluginStatus(t, plugin, now)]));
  const isProblem = (plugin: Plugin) => statuses.get(plugin.id)?.problem === true;
  const problems = items.filter(isProblem);
  const updates = items.filter((plugin) => plugin.pending !== undefined);
  // Panel plugins have no process to run; they are not counted here.
  const runnable = items.filter(
    (plugin) => plugin.approved && plugin.enabled && !inBrowser(plugin),
  );
  const running = runnable.filter((plugin) => plugin.process?.state === "running");
  const shown = items.filter(
    (plugin) =>
      (kind === "all" || kind === (inBrowser(plugin) ? plugin.kind : "datasource")) &&
      (status === "all" ||
        (status === "problems" ? isProblem(plugin) : plugin.pending !== undefined)) &&
      matches(plugin, search),
  );
  const sources = items.filter((plugin) => !inBrowser(plugin)).length;
  const apps = items.filter((plugin) => plugin.kind === "app").length;
  const panels = items.length - sources - apps;
  // "1 crashed, 1 not loaded": the problems by what they are, the most frequent first.
  const problemKinds = new Map<MessageKey, number>();
  for (const plugin of problems) {
    const key = PROBLEM_COUNT[statuses.get(plugin.id)?.label ?? "plugins.status.notLoaded"];
    if (key !== undefined) problemKinds.set(key, (problemKinds.get(key) ?? 0) + 1);
  }
  const problemText = [...problemKinds]
    .sort((a, b) => b[1] - a[1])
    .map(([key, count]) => t(key, { count }))
    .join(", ");
  const kinds: readonly (readonly [KindFilter, MessageKey, number])[] = [
    ["all", "plugins.filter.all", items.length],
    ["datasource", "plugins.filter.datasources", sources],
    ["panel", "plugins.filter.panels", panels],
    // Apps are listed once one is installed.
    ...(apps > 0 ? [["app", "plugins.filter.apps", apps] as const] : []),
  ];
  const states: readonly (readonly [StatusFilter, MessageKey, number | null])[] = [
    ["all", "plugins.filter.anyStatus", null],
    ["problems", "plugins.filter.problems", problems.length],
    ["updates", "plugins.filter.updates", updates.length],
  ];
  // The filters that are set, by name: a phone's button shows the one or their number.
  const chosen = [
    ...kinds.filter(([value]) => value === kind && value !== "all"),
    ...states.filter(([value]) => value === status && value !== "all"),
  ].map(([, label]) => t(label));

  return (
    <div className="plugins">
      {/* Nothing installed: no row of zeros and nothing to search, only what to do next. */}
      {items.length === 0 ? null : (
        <>
          <section className="plugins-strip" aria-label={t("plugins.strip.label")}>
            <div className="plugins-strip__cell">
              <span className="plugins-strip__label">{t("plugins.strip.installed")}</span>
              <span className="plugins-strip__value">{items.length}</span>
              <span className="plugins-strip__sub">
                {t("plugins.strip.kinds", {
                  datasources: t(
                    sources === 1 ? "plugins.strip.datasourcesOne" : "plugins.strip.datasources",
                    {
                      count: sources,
                    },
                  ),
                  panels: t(panels === 1 ? "plugins.strip.panelsOne" : "plugins.strip.panels", {
                    count: panels,
                  }),
                })}
              </span>
            </div>
            <div className="plugins-strip__cell">
              <span className="plugins-strip__label">{t("plugins.strip.running")}</span>
              <span className="plugins-strip__value">{running.length}</span>
              <span className="plugins-strip__sub">
                {t(
                  runnable.length === 1 ? "plugins.strip.runningOfOne" : "plugins.strip.runningOf",
                  { total: runnable.length },
                )}
              </span>
            </div>
            <div className="plugins-strip__cell">
              <span className="plugins-strip__label">{t("plugins.strip.problems")}</span>
              <span className="plugins-strip__value">{problems.length}</span>
              {problemText === "" ? null : (
                <span className="plugins-strip__sub">{problemText}</span>
              )}
            </div>
            <div className="plugins-strip__cell">
              <span className="plugins-strip__label">{t("plugins.strip.updates")}</span>
              <span className="plugins-strip__value">{updates.length}</span>
              {updates[0] === undefined ? null : (
                <span className="plugins-strip__sub">
                  {updates[0].name} {updates[0].pending?.version}
                </span>
              )}
            </div>
            <div className="plugins-strip__cell">
              <span className="plugins-strip__label">{t("plugins.strip.catalog")}</span>
              <span className="plugins-strip__value">
                {catalog === undefined || catalog.state === "off"
                  ? t("plugins.strip.off")
                  : t("plugins.strip.on")}
              </span>
              <span className="plugins-strip__sub">
                {catalog?.state === "ready"
                  ? t("plugins.strip.catalogUpdates", {
                      count: catalog.items.filter((item) => item.action === "update").length,
                    })
                  : t("plugins.strip.fromFile")}
              </span>
            </div>
            <div className="plugins-strip__cell">
              <span className="plugins-strip__label">{t("plugins.strip.unsigned")}</span>
              <span className="plugins-strip__value">
                {list.allowUnsigned ? t("plugins.strip.allowed") : t("plugins.strip.notAllowed")}
              </span>
              {list.allowUnsigned ? null : (
                <span className="plugins-strip__sub">{t("plugins.strip.default")}</span>
              )}
            </div>
          </section>
          <ListToolbar
            filters={{
              count: chosen.length,
              chosen: chosen[0],
              onReset: () => {
                setKind("all");
                setStatus("all");
              },
              controls: (
                <>
                  <LabelledSelect
                    label={t("plugins.column.kind")}
                    value={kind}
                    onChange={(next) =>
                      setKind(kinds.find(([value]) => value === next)?.[0] ?? "all")
                    }
                  >
                    {kinds.map(([value, label, count]) => (
                      <option key={value} value={value}>
                        {`${t(label)} (${count})`}
                      </option>
                    ))}
                  </LabelledSelect>
                  <LabelledSelect
                    label={t("plugins.column.status")}
                    value={status}
                    onChange={(next) =>
                      setStatus(states.find(([value]) => value === next)?.[0] ?? "all")
                    }
                  >
                    {states.map(([value, label, count]) => (
                      <option key={value} value={value}>
                        {count === null ? t(label) : `${t(label)} (${count})`}
                      </option>
                    ))}
                  </LabelledSelect>
                </>
              ),
            }}
          >
            <ListSearch
              label={t("plugins.search.label")}
              placeholder={t("plugins.search.placeholder")}
              value={search}
              onChange={setSearch}
            />
          </ListToolbar>
        </>
      )}
      <div className="plugins-card">
        {items.length === 0 ? (
          <div className="plugins-card__body">
            <p className="plugins-hint">{t("plugins.empty")}</p>
          </div>
        ) : shown.length === 0 ? (
          <div className="plugins-card__body">
            <p className="plugins-hint">{t("plugins.filter.none")}</p>
          </div>
        ) : (
          <TableScroll title={t("plugins.table.label")}>
            <table className="plugins-table plugins-table--stack" {...STACK_ROLES.table}>
              <thead {...STACK_ROLES.rowgroup}>
                <tr {...STACK_ROLES.row}>
                  <th scope="col" {...STACK_ROLES.columnheader}>
                    {t("plugins.column.plugin")}
                  </th>
                  <th scope="col" {...STACK_ROLES.columnheader}>
                    {t("plugins.column.kind")}
                  </th>
                  <th scope="col" {...STACK_ROLES.columnheader}>
                    {t("plugins.column.publisher")}
                  </th>
                  <th scope="col" {...STACK_ROLES.columnheader}>
                    {t("plugins.column.version")}
                  </th>
                  <th scope="col" {...STACK_ROLES.columnheader}>
                    {t("plugins.column.permissions")}
                  </th>
                  <th scope="col" {...STACK_ROLES.columnheader}>
                    {t("plugins.column.status")}
                  </th>
                  <th scope="col" className="plugins-table__actions" {...STACK_ROLES.columnheader}>
                    <span className="visually-hidden">{t("plugins.column.actions")}</span>
                  </th>
                </tr>
              </thead>
              <tbody {...STACK_ROLES.rowgroup}>
                {shown.map((plugin) => (
                  <PluginRow key={plugin.id} plugin={plugin} now={now} />
                ))}
              </tbody>
            </table>
          </TableScroll>
        )}
      </div>
      <p className="plugins-hint">{t("plugins.isolation")}</p>
      <p className="plugins-hint">{t("plugins.allOrgs")}</p>
      {list.platform === undefined ? null : (
        <p className="plugins-hint">{t("plugins.platform", { platform: list.platform })}</p>
      )}
    </div>
  );
}

function PluginRow({ plugin, now }: { plugin: Plugin; now: number }) {
  const { t } = useI18n();
  const permissions = plugin.permissions;
  return (
    <tr {...STACK_ROLES.row}>
      <th scope="row" {...ROW_HEADER}>
        <span className="plugins-name">
          <PluginMark name={plugin.name} />
          <span className="plugins-name__text">
            <Link
              to="/admin/server/plugins/$pluginId"
              params={{ pluginId: plugin.id }}
              className="plugins-name__link"
            >
              {plugin.name}
            </Link>
            <PluginId id={plugin.id} muted />
          </span>
        </span>
      </th>
      <td data-label={t("plugins.column.kind")} {...STACK_ROLES.cell}>
        <span className="plugins-chip">{t(kindLabel(plugin.kind))}</span>
      </td>
      <td data-label={t("plugins.column.publisher")} {...STACK_ROLES.cell}>
        <span className="plugins-stack">
          <PublisherBadge publisher={plugin.publisher} />
          <SignatureLabel plugin={plugin} />
        </span>
      </td>
      <td data-label={t("plugins.column.version")} {...STACK_ROLES.cell}>
        <span className="plugins-stack">
          <span className="plugins-mono">{plugin.version}</span>
          {plugin.pending === undefined ? null : (
            <span className="plugins-chip plugins-chip--strong">
              {t("plugins.update.waiting", { version: plugin.pending.version })}
            </span>
          )}
        </span>
      </td>
      <td data-label={t("plugins.column.permissions")} {...STACK_ROLES.cell}>
        {permissions.length === 0 ? (
          <span className="plugins-muted">{t("plugins.permission.none")}</span>
        ) : (
          <span className="plugins-stack">
            {permissions.map((line) => (
              <span key={JSON.stringify(line)} className="plugins-small">
                {permissionText(t, line)}
              </span>
            ))}
          </span>
        )}
        {plugin.sandboxWarning === "landlock_missing_allowed" ? (
          <span className="plugins-small plugins-muted">
            {t("plugins.sandbox.withoutLandlock")}
          </span>
        ) : null}
      </td>
      <td data-label={t("plugins.column.status")} {...STACK_ROLES.cell}>
        <PluginStatusLabel plugin={plugin} now={now} />
      </td>
      <td className="plugins-table__actions" {...STACK_ROLES.cell}>
        <Link
          to="/admin/server/plugins/$pluginId"
          params={{ pluginId: plugin.id }}
          className={buttonClass({ variant: "ghost", size: "small" })}
          aria-label={t("plugins.openNamed", { name: plugin.name })}
        >
          {t("plugins.open")}
        </Link>
      </td>
    </tr>
  );
}

export function kindLabel(kind: string): MessageKey {
  return kind === "panel"
    ? "plugins.kind.panel"
    : kind === "app"
      ? "plugins.kind.app"
      : "plugins.kind.datasource";
}
