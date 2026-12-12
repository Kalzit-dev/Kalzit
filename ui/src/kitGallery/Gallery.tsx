import { type ReactNode, useRef, useState } from "react";
import { Avatar } from "../components/Avatar";
import { Badge, BadgeItem, BadgeList } from "../components/Badge";
import { Breadcrumbs } from "../components/Breadcrumbs";
import { Button, LinkButton } from "../components/Button";
import { Card, CardBody, CardGrid } from "../components/Card";
import { Checkbox } from "../components/Checkbox";
import { ContextMenu, useContextMenu, withTrigger } from "../components/ContextMenu";
import { CutText } from "../components/CutText";
import { ConfirmDialog, Dialog } from "../components/Dialog";
import { Disclosure } from "../components/Disclosure";
import { Drawer } from "../components/Drawer";
import { EmptyState } from "../components/EmptyState";
import { Field, Input, NativeSelect, Textarea } from "../components/Field";
import { FigureTile, FigureTiles } from "../components/FigureTile";
import { FormAlert } from "../components/FormAlert";
import { Hint } from "../components/Hint";
import { Icon } from "../components/Icon";
import { IconButton } from "../components/IconButton";
import { Kbd } from "../components/Kbd";
import { List, Row } from "../components/List";
import { LabelledSelect, ListSearch, ListToolbar, ListToolbarEnd } from "../components/ListToolbar";
import { Menu, MenuEntries, type MenuEntry } from "../components/Menu";
import { Notice } from "../components/Notice";
import { Pagination } from "../components/Pagination";
import { Popover } from "../components/Popover";
import { Progress } from "../components/Progress";
import { QueryPreview } from "../components/QueryPreview";
import { SegmentedControl } from "../components/SegmentedControl";
import { Select } from "../components/Select";
import { Skeleton } from "../components/Skeleton";
import { Switch } from "../components/Switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  type TableSort,
} from "../components/Table";
import { TabPanel, Tabs } from "../components/Tabs";
import { Tag } from "../components/Tag";
import { TextField } from "../components/TextField";
import { ToolbarMenu } from "../components/ToolbarMenu";
import { showErrorToast, showToast } from "../lib/toasts";
import { type GalleryText, useGalleryText } from "./messages";
import "./kitGallery.css";

/**
 * The kit gallery (board KitCss087, frame 13): every component of components/ in every variant and
 * state, so the visual comparison sees what the screens of the app do not show at one time:
 * hover and focus (taken by e2e/visual/kitGallery.visual.ts), open and closed, disabled,
 * selected, error, a table stacked on a phone, sorting, a popover, a drawer, the ends of the
 * pagination. Only the development server and a build with KALZIT_KIT_GALLERY=1 have this page.
 *
 * The gallery is plain on purpose: components only, no raw kit classes, the page's own classes for
 * the layout. The e2e step names (the group ids and the labels the steps click) are in
 * e2e/visual/kitGallery.ts.
 */

/** A group of the page: the unit of a picture. */
function Group({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="kit-gallery__group" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="kit-gallery__title">
        {title}
      </h2>
      {children}
    </section>
  );
}

/** One component or state with the name of what it shows. */
function Case({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="kit-gallery__case">
      <p className="kit-gallery__caption">{name}</p>
      <div className="kit-gallery__row">{children}</div>
    </div>
  );
}

function Buttons() {
  const t = useGalleryText();
  return (
    <Group id="kit-buttons" title={t("kitGallery.buttonsAndLinks")}>
      <Case name="Button, medium">
        <Button variant="primary">{t("kitGallery.primary")}</Button>
        <Button variant="secondary">{t("kitGallery.secondary")}</Button>
        <Button variant="ghost">{t("kitGallery.ghost")}</Button>
        <Button variant="danger">{t("kitGallery.danger")}</Button>
        <Button variant="ghost-danger">{t("kitGallery.ghostDanger")}</Button>
        <Button variant="link">{t("kitGallery.link")}</Button>
      </Case>
      <Case name="Button, small">
        <Button variant="primary" size="small">
          {t("kitGallery.primary")}
        </Button>
        <Button variant="secondary" size="small">
          {t("kitGallery.secondary")}
        </Button>
        <Button variant="ghost" size="small">
          {t("kitGallery.ghost")}
        </Button>
        <Button variant="danger" size="small">
          {t("kitGallery.danger")}
        </Button>
      </Case>
      <Case name="Button, disabled">
        <Button variant="primary" disabled>
          {t("kitGallery.primary")}
        </Button>
        <Button variant="secondary" disabled>
          {t("kitGallery.secondary")}
        </Button>
        <Button variant="ghost" disabled>
          {t("kitGallery.ghost")}
        </Button>
        <Button variant="danger" disabled>
          {t("kitGallery.danger")}
        </Button>
      </Case>
      <Case name="Button, with icons and loading">
        <Button variant="primary" icon="plus">
          {t("kitGallery.new")}
        </Button>
        <Button variant="secondary" iconEnd="arrowRight">
          {t("kitGallery.next")}
        </Button>
        <Button variant="secondary" loading>
          {t("kitGallery.saving")}
        </Button>
      </Case>
      <Case name="LinkButton">
        <LinkButton variant="primary" href="#kit-buttons">
          {t("kitGallery.primaryLink")}
        </LinkButton>
        <LinkButton variant="secondary" href="#kit-buttons">
          {t("kitGallery.secondaryLink")}
        </LinkButton>
      </Case>
      <Case name="IconButton">
        <IconButton icon="edit" label={t("kitGallery.edit")} />
        <IconButton icon="trash" label={t("kitGallery.delete")} />
        <IconButton icon="more" label={t("kitGallery.more")} disabled />
        <IconButton icon="plus" label={t("kitGallery.new")} text={t("kitGallery.new")} />
      </Case>
    </Group>
  );
}

function Fields() {
  const t = useGalleryText();
  const [name, setName] = useState("Sales");
  const [broken, setBroken] = useState("not a number");
  return (
    <Group id="kit-fields" title={t("kitGallery.fields")}>
      <Case name="Field with Input">
        <Field label={t("kitGallery.name")} hint={t("kitGallery.shownInLists")}>
          <Input value="Sales" readOnly />
        </Field>
        <Field label={t("kitGallery.query")} hint={t("kitGallery.monospace")}>
          <Input mono value="SELECT 1" readOnly />
        </Field>
      </Case>
      <Case name="Field, required, error, read only value">
        <Field label={t("kitGallery.port")} required error={t("kitGallery.enterANumberBetween")}>
          <Input value="99999" readOnly />
        </Field>
        <Field label={t("kitGallery.created")} readOnlyValue>
          18 Jun 2025
        </Field>
      </Case>
      <Case name="Input, disabled, Textarea, NativeSelect">
        <Field label={t("kitGallery.disabled")}>
          <Input value="Cannot change" disabled />
        </Field>
        <Field label={t("kitGallery.notes")}>
          <Textarea rows={3} defaultValue="Several lines of notes." />
        </Field>
        <Field label={t("kitGallery.kind")}>
          <NativeSelect defaultValue="b">
            <option value="a">{t("kitGallery.alpha")}</option>
            <option value="b">{t("kitGallery.beta")}</option>
          </NativeSelect>
        </Field>
      </Case>
      <Case name="TextField">
        <TextField
          label={t("kitGallery.title")}
          value={name}
          onValueChange={setName}
          hint={t("kitGallery.upTo80Characters")}
        />
        <TextField
          label={t("kitGallery.amount")}
          value={broken}
          onValueChange={setBroken}
          error={t("kitGallery.notANumber")}
        />
      </Case>
      <Case name="Hint and FormAlert">
        <Hint>{t("kitGallery.aQuietLineThat")}</Hint>
        <FormAlert>{t("kitGallery.theFormCouldNot")}</FormAlert>
      </Case>
    </Group>
  );
}

function Choices() {
  const t = useGalleryText();
  const [checked, setChecked] = useState(true);
  const [on, setOn] = useState(true);
  const [mode, setMode] = useState("list");
  const [pick, setPick] = useState("b");
  return (
    <Group id="kit-choices" title={t("kitGallery.choices")}>
      <Case name="Checkbox: off, on, mixed, disabled, with description">
        <Checkbox label={t("kitGallery.off")} checked={false} readOnly />
        <Checkbox
          label={t("kitGallery.on")}
          checked={checked}
          onChange={() => setChecked(!checked)}
        />
        <Checkbox label={t("kitGallery.mixed")} checked={false} indeterminate readOnly />
        <Checkbox label={t("kitGallery.disabled")} checked disabled readOnly />
        <Checkbox
          label={t("kitGallery.withText")}
          description={t("kitGallery.aSecondQuieterLine")}
          checked={false}
          readOnly
        />
      </Case>
      <Case name="Switch: off, on, disabled">
        <Switch aria-label={t("kitGallery.off")} checked={false} readOnly />
        <Switch aria-label={t("kitGallery.on")} checked={on} onChange={() => setOn(!on)} />
        <Switch aria-label={t("kitGallery.disabledOn")} checked disabled readOnly />
        <Switch aria-label={t("kitGallery.disabledOff")} checked={false} disabled readOnly />
      </Case>
      <Case name="SegmentedControl: selected, disabled option">
        <div className="kit-gallery__cell">
          <SegmentedControl
            label={t("kitGallery.view")}
            value={mode}
            onChange={setMode}
            options={[
              { value: "list", label: t("kitGallery.list") },
              { value: "tiles", label: t("kitGallery.tiles") },
              { value: "map", label: t("kitGallery.map"), disabled: true },
            ]}
          />
        </div>
        <div className="kit-gallery__cell">
          <SegmentedControl
            label={t("kitGallery.locked")}
            value="list"
            disabled
            onChange={() => undefined}
            options={[
              { value: "list", label: t("kitGallery.list") },
              { value: "tiles", label: t("kitGallery.tiles") },
            ]}
          />
        </div>
      </Case>
      <Case name="Select: closed, disabled">
        <Select value={pick} onChange={setPick} aria-label={t("kitGallery.kind")}>
          <option value="a">{t("kitGallery.alpha")}</option>
          <option value="b">{t("kitGallery.beta")}</option>
          <option value="c">{t("kitGallery.gamma")}</option>
        </Select>
        <Select
          value="a"
          onChange={() => undefined}
          disabled
          aria-label={t("kitGallery.disabledKind")}
        >
          <option value="a">{t("kitGallery.alpha")}</option>
        </Select>
      </Case>
    </Group>
  );
}

const menuEntries = (t: GalleryText): readonly MenuEntry[] => [
  { key: "open", label: t("kitGallery.open"), icon: "star", onSelect: () => undefined },
  { key: "copy", label: t("kitGallery.copyLink"), icon: "copy", onSelect: () => undefined },
  {
    key: "gone",
    label: t("kitGallery.notAllowed"),
    disabled: true,
    reason: t("kitGallery.needsTheEditorRole"),
    onSelect: () => undefined,
  },
  { kind: "separator", key: "s1" },
  {
    kind: "radio",
    key: "r1",
    label: t("kitGallery.compact"),
    checked: true,
    onSelect: () => undefined,
  },
  {
    kind: "radio",
    key: "r2",
    label: t("kitGallery.comfortable"),
    checked: false,
    onSelect: () => undefined,
  },
  { kind: "separator", key: "s2" },
  {
    key: "delete",
    label: t("kitGallery.delete"),
    icon: "trash",
    danger: true,
    onSelect: () => undefined,
  },
];

function Menus() {
  const t = useGalleryText();
  const entries = menuEntries(t);
  const menu = useContextMenu({ title: t("kitGallery.row"), entries });
  return (
    <Group id="kit-menus" title={t("kitGallery.menus")}>
      <Case name="Menu, inline">
        <Menu label={t("kitGallery.entries")}>
          <MenuEntries entries={entries} onChosen={() => undefined} />
        </Menu>
      </Case>
      <Case name="ToolbarMenu: icon and button">
        <ToolbarMenu label={t("kitGallery.actions")} icon="more" entries={entries} />
        <ToolbarMenu
          label={t("kitGallery.create")}
          icon="plus"
          text={t("kitGallery.create")}
          appearance="button"
          entries={entries}
        />
      </Case>
      <Case name="ContextMenu: right click the row">
        <List label={t("kitGallery.rowsWithAContext")}>
          <Row
            id="kit-context-row"
            interactive
            title={t("kitGallery.rightClickHere")}
            meta={t("kitGallery.orLongPress")}
            {...withTrigger({}, menu.trigger)}
          />
        </List>
        <ContextMenu {...menu.props} />
      </Case>
    </Group>
  );
}

const tabsOf = (t: GalleryText) =>
  [
    { key: "query", label: t("kitGallery.query") },
    { key: "display", label: t("kitGallery.display") },
    { key: "alerts", label: t("kitGallery.alerts") },
  ] as const;

type TabKey = ReturnType<typeof tabsOf>[number]["key"];

function Navigation() {
  const t = useGalleryText();
  const [tab, setTab] = useState<TabKey>("query");
  const [page, setPage] = useState(2);
  return (
    <Group id="kit-navigation" title={t("kitGallery.navigation")}>
      <Case name="Tabs">
        <div className="kit-gallery__fill">
          <Tabs
            label={t("kitGallery.panel")}
            idBase="kit-tabs"
            tabs={tabsOf(t)}
            value={tab}
            onChange={setTab}
          />
          <TabPanel idBase="kit-tabs" value={tab}>
            <Hint>{t("kitGallery.thePanelOfThe")}</Hint>
          </TabPanel>
        </div>
      </Case>
      <Case name="Breadcrumbs">
        <Breadcrumbs
          crumbs={[
            { label: t("kitGallery.dashboards"), link: { to: "/" } },
            { label: t("kitGallery.operations"), link: { to: "/" } },
            { label: t("kitGallery.checkout") },
          ]}
        />
      </Case>
      <Case name="Pagination: first page">
        <Pagination
          label={t("kitGallery.pages1")}
          page={1}
          pageCount={9}
          onPrevious={() => undefined}
          onNext={() => undefined}
        />
      </Case>
      <Case name="Pagination: middle, live">
        <Pagination
          label={t("kitGallery.pages2")}
          page={page}
          pageCount={9}
          onPrevious={() => setPage(page - 1)}
          onNext={() => setPage(page + 1)}
        />
      </Case>
      <Case name="Pagination: last page, and without a count">
        <Pagination
          label={t("kitGallery.pages3")}
          page={9}
          pageCount={9}
          onPrevious={() => undefined}
          onNext={() => undefined}
        />
        <Pagination
          label={t("kitGallery.pages4")}
          page={3}
          hasNext={false}
          onPrevious={() => undefined}
          onNext={() => undefined}
        />
        <Pagination
          label={t("kitGallery.pages5")}
          page={2}
          pageCount={9}
          disabled
          onPrevious={() => undefined}
          onNext={() => undefined}
        />
      </Case>
    </Group>
  );
}

function Overlays() {
  const t = useGalleryText();
  const [popover, setPopover] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [dialog, setDialog] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  return (
    <Group id="kit-overlays" title={t("kitGallery.overlays")}>
      <Case name="Popover, Drawer, Dialog, ConfirmDialog: open them">
        <Button
          ref={anchor}
          variant="secondary"
          aria-expanded={popover}
          aria-controls="kit-popover"
          onClick={() => setPopover(!popover)}
        >
          {t("kitGallery.openPopover")}
        </Button>
        <Popover
          id="kit-popover"
          open={popover}
          onClose={() => setPopover(false)}
          anchorRef={anchor}
          title={t("kitGallery.popover")}
        >
          <Hint>{t("kitGallery.aSmallBoxOf")}</Hint>
        </Popover>
        <Button variant="secondary" onClick={() => setDrawer(true)}>
          {t("kitGallery.openDrawer")}
        </Button>
        <Button variant="secondary" onClick={() => setDialog(true)}>
          {t("kitGallery.openDialog")}
        </Button>
        <Button variant="danger" onClick={() => setConfirm(true)}>
          {t("kitGallery.openConfirmation")}
        </Button>
      </Case>
      <Case name="Tooltip: hover the icon button">
        <IconButton icon="help" label={t("kitGallery.helpForThisPage")} />
      </Case>
      <Drawer title={t("kitGallery.drawer")} open={drawer} onClose={() => setDrawer(false)}>
        <Hint>{t("kitGallery.theDrawerHoldsA")}</Hint>
        <Field label={t("kitGallery.name")}>
          <Input value="Sales" readOnly />
        </Field>
      </Drawer>
      <Dialog
        title={t("kitGallery.dialog")}
        open={dialog}
        onClose={() => setDialog(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setDialog(false)}>
              {t("kitGallery.cancel")}
            </Button>
            <Button variant="primary" onClick={() => setDialog(false)}>
              {t("kitGallery.save")}
            </Button>
          </>
        }
      >
        <Field label={t("kitGallery.name")}>
          <Input value="Sales" readOnly />
        </Field>
      </Dialog>
      <ConfirmDialog
        title={t("kitGallery.deleteTheDashboard")}
        open={confirm}
        confirmLabel={t("kitGallery.delete")}
        onConfirm={() => setConfirm(false)}
        onCancel={() => setConfirm(false)}
      >
        {t("kitGallery.thisCannotBeUndone")}
      </ConfirmDialog>
    </Group>
  );
}

function Feedback() {
  const t = useGalleryText();
  return (
    <Group id="kit-feedback" title={t("kitGallery.feedbackAndStatus")}>
      <Case name="Notice: info, warning, danger, with actions">
        <div className="kit-gallery__fill">
          <Notice tone="info">{t("kitGallery.yourChangesAreSaved")}</Notice>
          <Notice tone="warning">{t("kitGallery.theSourceAnswersSlowly")}</Notice>
          <Notice
            tone="danger"
            actions={
              <Button variant="secondary" size="small">
                {t("kitGallery.retry")}
              </Button>
            }
          >
            {t("kitGallery.theQueryFailed")}
          </Notice>
        </div>
      </Case>
      <Case name="Badge and Tag">
        <Badge>{t("kitGallery.neutral")}</Badge>
        <Badge tone="quiet">{t("kitGallery.quiet")}</Badge>
        <Badge tone="outlined" icon="plus">
          {t("kitGallery.outlined")}
        </Badge>
        <BadgeList label={t("kitGallery.roles")}>
          <BadgeItem>{t("kitGallery.admin")}</BadgeItem>
          <BadgeItem tone="quiet">{t("kitGallery.editor")}</BadgeItem>
        </BadgeList>
        <Tag>{t("kitGallery.envProd")}</Tag>
        <Tag mono>{t("kitGallery.host01")}</Tag>
        <Tag onRemove={() => undefined} removeLabel={t("kitGallery.removeTagTeamOps")}>
          {t("kitGallery.teamOps")}
        </Tag>
      </Case>
      <Case name="Progress: value, empty, full, unknown">
        <div className="kit-gallery__fill">
          <Progress label={t("kitGallery.half")} value={50} />
          <Progress label={t("kitGallery.empty")} value={0} />
          <Progress label={t("kitGallery.full")} value={100} />
          <Progress label={t("kitGallery.unknown")} />
        </div>
      </Case>
      <Case name="Skeleton: lines and panel">
        <div className="kit-gallery__fill">
          <Skeleton lines={3} />
          <Skeleton variant="panel" />
        </div>
      </Case>
      <Case name="Toast: show one">
        <Button
          variant="secondary"
          onClick={() =>
            showToast({ message: t("kitGallery.dashboardSaved"), undo: () => undefined })
          }
        >
          {t("kitGallery.showAToast")}
        </Button>
        <Button
          variant="secondary"
          onClick={() => showErrorToast("The dashboard could not be saved.")}
        >
          {t("kitGallery.showAnError")}
        </Button>
      </Case>
      <Case name="EmptyState">
        <EmptyState
          icon="dashboards"
          title={t("kitGallery.noDashboardsYet")}
          action={{
            label: t("kitGallery.newDashboard"),
            icon: "plus",
            look: "primary",
            onClick: () => undefined,
          }}
        >
          {t("kitGallery.dashboardsCollectPanelsThat")}
        </EmptyState>
      </Case>
    </Group>
  );
}

const ROWS = [
  { name: "Checkout", kind: "Dashboard", count: 14 },
  { name: "Latency", kind: "Panel", count: 9 },
  { name: "Orders", kind: "Dashboard", count: 31 },
];

function nextSort(sort: TableSort): TableSort {
  return sort === "ascending" ? "descending" : "ascending";
}

function Data() {
  const t = useGalleryText();
  const [sort, setSort] = useState<TableSort>("none");
  const rows = sort === "descending" ? [...ROWS].reverse() : ROWS;
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("all");
  return (
    <Group id="kit-data" title={t("kitGallery.dataAndLists")}>
      <Case name="Table: sortable, stacks on a phone">
        <div className="kit-gallery__fill">
          <Table stack>
            <TableHead>
              <TableRow>
                <TableHeader sort={sort} onSort={() => setSort(nextSort(sort))}>
                  {t("kitGallery.name")}
                </TableHeader>
                <TableHeader>{t("kitGallery.kind")}</TableHeader>
                <TableHeader>{t("kitGallery.panels")}</TableHeader>
                <TableHeader actions>
                  <span className="visually-hidden">{t("kitGallery.actions")}</span>
                </TableHeader>
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.name}>
                  <TableCell>{row.name}</TableCell>
                  <TableCell label={t("kitGallery.kind")} muted>
                    {row.kind}
                  </TableCell>
                  <TableCell label={t("kitGallery.panels")}>{row.count}</TableCell>
                  <TableCell actions>
                    <IconButton icon="more" label={`More for ${row.name}`} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </Case>
      <Case name="Table, compact">
        <div className="kit-gallery__fill">
          <Table compact>
            <TableHead>
              <TableRow>
                <TableHeader sort="ascending" onSort={() => undefined}>
                  {t("kitGallery.name")}
                </TableHeader>
                <TableHeader>{t("kitGallery.kind")}</TableHeader>
              </TableRow>
            </TableHead>
            <TableBody>
              <TableRow>
                <TableCell>{t("kitGallery.checkout")}</TableCell>
                <TableCell muted>{t("kitGallery.dashboard")}</TableCell>
              </TableRow>
              <TableRow>
                <TableCell>{t("kitGallery.latency")}</TableCell>
                <TableCell muted>{t("kitGallery.panel")}</TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </div>
      </Case>
      <Case name="List and Row: compact, comfortable, interactive, found">
        <div className="kit-gallery__fill">
          <List label={t("kitGallery.rows")}>
            <Row title={t("kitGallery.compactRow")} meta={t("kitGallery.dashboard")} />
            <Row
              title={t("kitGallery.interactiveRow")}
              meta={t("kitGallery.hoverMe")}
              interactive
            />
            <Row title={t("kitGallery.foundRow")} meta={t("kitGallery.matches")} found />
            <Row
              density="comfortable"
              leading={<Icon name="dashboards" />}
              title={t("kitGallery.comfortableRow")}
              detail={t("kitGallery.aSecondLineWith")}
              actions={<IconButton icon="more" label={t("kitGallery.more")} />}
            />
          </List>
        </div>
      </Case>
      <Case name="ListToolbar">
        <div className="kit-gallery__fill">
          <ListToolbar label={t("kitGallery.filters")}>
            <ListSearch label={t("kitGallery.searchByName")} value={query} onChange={setQuery} />
            <LabelledSelect label={t("kitGallery.kind")} value={kind} onChange={setKind}>
              <option value="all">{t("kitGallery.all")}</option>
              <option value="dash">{t("kitGallery.dashboards")}</option>
            </LabelledSelect>
            <ListToolbarEnd>
              <Button variant="primary" icon="plus">
                {t("kitGallery.new")}
              </Button>
            </ListToolbarEnd>
          </ListToolbar>
        </div>
      </Case>
      <Case name="Card and CardGrid">
        <CardGrid>
          <Card
            title={t("kitGallery.paddedCard")}
            padded
            headerEnd={
              <Button variant="ghost" size="small">
                {t("kitGallery.edit")}
              </Button>
            }
          >
            <Hint>{t("kitGallery.contentOfTheCard")}</Hint>
          </Card>
          <Card title={t("kitGallery.withABody")}>
            <CardBody>
              <Hint>{t("kitGallery.contentInTheCard")}</Hint>
            </CardBody>
          </Card>
        </CardGrid>
      </Case>
      <Case name="FigureTiles">
        <FigureTiles label={t("kitGallery.totals")}>
          <FigureTile
            label={t("kitGallery.dashboards")}
            value={42}
            note={t("kitGallery.3NewThisWeek")}
          />
          <FigureTile label={t("kitGallery.lastRun")} value="18 Jun 2025" small />
          <FigureTile label={t("kitGallery.dataSources")} value={7} />
        </FigureTiles>
      </Case>
    </Group>
  );
}

function Misc() {
  const t = useGalleryText();
  return (
    <Group id="kit-misc" title={t("kitGallery.details")}>
      <Case name="Avatar: sizes, alone">
        <Avatar name="Maurice Kleindienst" size="small" />
        <Avatar name="Maurice Kleindienst" />
        <Avatar name="Maurice Kleindienst" size="large" alone />
        <Avatar name="Ops" />
      </Case>
      <Case name="Kbd">
        <Kbd>Ctrl</Kbd>
        <Kbd>K</Kbd>
        <Kbd>Esc</Kbd>
      </Case>
      <Case name="Disclosure: closed and open">
        <div className="kit-gallery__fill">
          <Disclosure summary={t("kitGallery.closed")}>
            <Hint>{t("kitGallery.hiddenUntilOpened")}</Hint>
          </Disclosure>
          <Disclosure summary={t("kitGallery.openState")} defaultOpen>
            <Hint>{t("kitGallery.shownFromTheStart")}</Hint>
          </Disclosure>
        </div>
      </Case>
      <Case name="QueryPreview">
        <div className="kit-gallery__fill">
          <QueryPreview
            label={t("kitGallery.query")}
            query={{ sql: "SELECT region, count(*) FROM orders GROUP BY region" }}
          />
        </div>
      </Case>
      <Case name="CutText and Icon">
        <div className="kit-gallery__narrow">
          <CutText text={t("kitGallery.aLongNameThat")} />
        </div>
        <Icon name="dashboards" />
        <Icon name="explore" />
        <Icon name="alert" />
        <Icon name="settings" />
      </Case>
    </Group>
  );
}

export function Gallery() {
  const t = useGalleryText();
  return (
    <main className="kit-gallery">
      <h1 className="kit-gallery__heading">{t("kitGallery.kitGallery")}</h1>
      <Buttons />
      <Fields />
      <Choices />
      <Menus />
      <Navigation />
      <Overlays />
      <Feedback />
      <Data />
      <Misc />
    </main>
  );
}
