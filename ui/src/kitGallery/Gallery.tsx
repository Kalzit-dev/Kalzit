import { useRef, useState } from "react";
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
import {
  FilterSheet,
  LabelledSelect,
  ListSearch,
  ListToolbar,
  ListToolbarEnd,
} from "../components/ListToolbar";
import { Menu, MenuEntries, type MenuEntry } from "../components/Menu";
import { MenuSheet } from "../components/MenuSheet";
import { Notice } from "../components/Notice";
import { Pagination } from "../components/Pagination";
import { Popover } from "../components/Popover";
import { Progress } from "../components/Progress";
import { QueryPreview } from "../components/QueryPreview";
import { ActionBar, SaveBar } from "../components/SaveBar";
import { SegmentedControl } from "../components/SegmentedControl";
import { Select } from "../components/Select";
import { Skeleton } from "../components/Skeleton";
import { StateStrip } from "../components/StateStrip";
import { Switch } from "../components/Switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableScroll,
  type TableSort,
} from "../components/Table";
import { TabPanel, Tabs } from "../components/Tabs";
import { Tag } from "../components/Tag";
import { TextField } from "../components/TextField";
import { ToolbarMenu } from "../components/ToolbarMenu";
import { showErrorToast, showToast } from "../lib/toasts";
import { Calendars } from "./GalleryCalendar";
import { ChoiceCards } from "./GalleryChoices";
import { Comboboxes } from "./GalleryCombobox";
import { Writings } from "./GalleryComposer";
import { EditorFrames, Toggles, Toolbars } from "./GalleryExplore";
import { FocusPoints } from "./GalleryFocusPoint";
import { Forms } from "./GalleryForms";
import { IconButtons } from "./GalleryIconButtons";
import { Colors, Files } from "./GalleryInputs";
import { Legends } from "./GalleryLegends";
import { WideLists } from "./GalleryLists";
import { NoticeStrips } from "./GalleryNoticeStrip";
import { Case, CutLines, Entries, Group, Layout, Parts, wholePixels } from "./GalleryParts";
import { Pickers } from "./GalleryPickers";
import { Pictures } from "./GalleryPictures";
import { Popovers } from "./GalleryPopovers";
import { Texts } from "./GalleryProse";
import { Reading } from "./GalleryReading";
import { Results } from "./GalleryResults";
import { Rows } from "./GalleryRows";
import { Settings } from "./GallerySettings";
import { Steps } from "./GallerySteps";
import { TagInputs } from "./GalleryTagInputs";
import { TextInputs } from "./GalleryTextInputs";
import { Triggers } from "./GalleryTriggers";
import { Values } from "./GalleryValues";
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

function Buttons() {
  const g = useGalleryText();
  return (
    <Group id="kit-buttons" title={g("kitGallery.buttonsAndLinks")}>
      <Case name="Button, medium">
        <Button variant="primary">{g("kitGallery.primary")}</Button>
        <Button variant="secondary">{g("kitGallery.secondary")}</Button>
        <Button variant="ghost">{g("kitGallery.ghost")}</Button>
        <Button variant="danger">{g("kitGallery.danger")}</Button>
        <Button variant="ghost-danger">{g("kitGallery.ghostDanger")}</Button>
      </Case>
      <Case name="Button, link: inside running text">
        <p className="kit-gallery__text">
          {g("kitGallery.yourChangesAreSaved")}{" "}
          <Button variant="link">{g("kitGallery.link")}</Button>
        </p>
      </Case>
      <Case name="Button, small">
        <Button variant="primary" size="small">
          {g("kitGallery.primary")}
        </Button>
        <Button variant="secondary" size="small">
          {g("kitGallery.secondary")}
        </Button>
        <Button variant="ghost" size="small">
          {g("kitGallery.ghost")}
        </Button>
        <Button variant="danger" size="small">
          {g("kitGallery.danger")}
        </Button>
      </Case>
      <Case name="Button, disabled">
        <Button variant="primary" disabled>
          {g("kitGallery.primary")}
        </Button>
        <Button variant="secondary" disabled>
          {g("kitGallery.secondary")}
        </Button>
        <Button variant="ghost" disabled>
          {g("kitGallery.ghost")}
        </Button>
        <Button variant="danger" disabled>
          {g("kitGallery.danger")}
        </Button>
      </Case>
      <Case name="Button, with icons and loading">
        <Button variant="primary" icon="plus">
          {g("kitGallery.new")}
        </Button>
        <Button variant="secondary" iconEnd="arrowRight">
          {g("kitGallery.next")}
        </Button>
        <Button variant="secondary" loading>
          {g("kitGallery.saving")}
        </Button>
      </Case>
      <Case name="Button, joined with what follows">
        <Button joinedEnd>{g("kitGallery.secondary")}</Button>
      </Case>
      <Case name="LinkButton">
        <LinkButton variant="primary" href="#kit-buttons">
          {g("kitGallery.primaryLink")}
        </LinkButton>
        <LinkButton variant="secondary" href="#kit-buttons">
          {g("kitGallery.secondaryLink")}
        </LinkButton>
      </Case>
      <Case name="IconButton">
        <IconButton icon="edit" label={g("kitGallery.edit")} />
        <IconButton icon="trash" label={g("kitGallery.delete")} />
        <IconButton icon="more" label={g("kitGallery.more")} disabled />
        <IconButton icon="plus" label={g("kitGallery.new")} text={g("kitGallery.new")} />
      </Case>
    </Group>
  );
}

function Fields() {
  const g = useGalleryText();
  const [name, setName] = useState("Sales");
  const [broken, setBroken] = useState("not a number");
  return (
    <Group id="kit-fields" title={g("kitGallery.fields")}>
      <Case name="Field with Input">
        <Field label={g("kitGallery.name")} hint={g("kitGallery.shownInLists")}>
          <Input defaultValue="Sales" />
        </Field>
        <Field label={g("kitGallery.query")} hint={g("kitGallery.monospace")}>
          <Input mono defaultValue="SELECT 1" />
        </Field>
      </Case>
      <Case name="Field, required, error, read only value">
        <Field label={g("kitGallery.port")} required error={g("kitGallery.enterANumberBetween")}>
          <Input defaultValue="99999" />
        </Field>
        <Field label={g("kitGallery.created")} readOnlyValue>
          18 Jun 2025
        </Field>
      </Case>
      <Case name="Input, disabled, read only, Textarea, NativeSelect">
        <Field label={g("kitGallery.disabled")}>
          <Input value="Cannot change" disabled />
        </Field>
        <Field label={g("kitGallery.readOnly")}>
          <Input mono value="https://kalzit.example/d/sales" readOnly />
        </Field>
        <Field label={g("kitGallery.notes")}>
          <Textarea rows={3} defaultValue="Several lines of notes." />
        </Field>
        <Field label={g("kitGallery.kind")}>
          <NativeSelect defaultValue="b">
            <option value="a">{g("kitGallery.alpha")}</option>
            <option value="b">{g("kitGallery.beta")}</option>
          </NativeSelect>
        </Field>
      </Case>
      <Case name="TextField">
        <TextField
          label={g("kitGallery.title")}
          value={name}
          onValueChange={setName}
          hint={g("kitGallery.upTo80Characters")}
        />
        <TextField
          label={g("kitGallery.amount")}
          value={broken}
          onValueChange={setBroken}
          error={g("kitGallery.notANumber")}
        />
      </Case>
      <Case name="Hint and FormAlert">
        <Hint>{g("kitGallery.aQuietLineThat")}</Hint>
        <FormAlert>{g("kitGallery.theFormCouldNot")}</FormAlert>
      </Case>
    </Group>
  );
}

function Choices() {
  const g = useGalleryText();
  const [checked, setChecked] = useState(true);
  const [on, setOn] = useState(true);
  const [mode, setMode] = useState("list");
  const [pick, setPick] = useState("b");
  return (
    <Group id="kit-choices" title={g("kitGallery.choices")}>
      <Case name="Checkbox: off, on, mixed, disabled, with description">
        <Checkbox label={g("kitGallery.off")} checked={false} readOnly />
        <Checkbox
          label={g("kitGallery.on")}
          checked={checked}
          onChange={() => setChecked(!checked)}
        />
        <Checkbox label={g("kitGallery.mixed")} checked={false} indeterminate readOnly />
        <Checkbox label={g("kitGallery.disabled")} checked disabled readOnly />
        <Checkbox
          label={g("kitGallery.withText")}
          description={g("kitGallery.aSecondQuieterLine")}
          checked={false}
          readOnly
        />
      </Case>
      <Case name="Switch: off, on, disabled on, disabled off">
        <Switch aria-label={g("kitGallery.off")} checked={false} readOnly />
        <Switch aria-label={g("kitGallery.on")} checked={on} onChange={() => setOn(!on)} />
        <Switch aria-label={g("kitGallery.disabledOn")} checked disabled readOnly />
        <Switch aria-label={g("kitGallery.disabledOff")} checked={false} disabled readOnly />
      </Case>
      <Case name="SegmentedControl: selected, disabled option">
        <div className="kit-gallery__cell">
          <SegmentedControl
            label={g("kitGallery.view")}
            value={mode}
            onChange={setMode}
            options={[
              { value: "list", label: g("kitGallery.list") },
              { value: "tiles", label: g("kitGallery.tiles") },
              { value: "map", label: g("kitGallery.map"), disabled: true },
            ]}
          />
        </div>
        <div className="kit-gallery__cell">
          <SegmentedControl
            label={g("kitGallery.locked")}
            value="list"
            disabled
            onChange={() => undefined}
            options={[
              { value: "list", label: g("kitGallery.list") },
              { value: "tiles", label: g("kitGallery.tiles") },
            ]}
          />
        </div>
      </Case>
      <Case name="Select: closed, disabled">
        <Select value={pick} onChange={setPick} aria-label={g("kitGallery.kind")}>
          <option value="a">{g("kitGallery.alpha")}</option>
          <option value="b">{g("kitGallery.beta")}</option>
          <option value="c">{g("kitGallery.gamma")}</option>
        </Select>
        <Select
          value="a"
          onChange={() => undefined}
          disabled
          aria-label={g("kitGallery.disabledKind")}
        >
          <option value="a">{g("kitGallery.alpha")}</option>
        </Select>
      </Case>
    </Group>
  );
}

const menuEntries = (g: GalleryText): readonly MenuEntry[] => [
  { key: "open", label: g("kitGallery.open"), icon: "star", onSelect: () => undefined },
  { key: "copy", label: g("kitGallery.copyLink"), icon: "copy", onSelect: () => undefined },
  {
    key: "gone",
    label: g("kitGallery.notAllowed"),
    disabled: true,
    reason: g("kitGallery.needsTheEditorRole"),
    onSelect: () => undefined,
  },
  { kind: "separator", key: "s1" },
  {
    kind: "radio",
    key: "r1",
    label: g("kitGallery.compact"),
    checked: true,
    onSelect: () => undefined,
  },
  {
    kind: "radio",
    key: "r2",
    label: g("kitGallery.comfortable"),
    checked: false,
    onSelect: () => undefined,
  },
  { kind: "separator", key: "s2" },
  {
    key: "delete",
    label: g("kitGallery.delete"),
    icon: "trash",
    danger: true,
    onSelect: () => undefined,
  },
];

function Menus() {
  const g = useGalleryText();
  const entries = menuEntries(g);
  const menu = useContextMenu({ title: g("kitGallery.row"), entries });
  return (
    <Group id="kit-menus" title={g("kitGallery.menus")}>
      <Case name="Menu, inline">
        <div className="kit-gallery__menu-room">
          <Menu className="menu--inline" label={g("kitGallery.entries")}>
            <MenuEntries entries={entries} onChosen={() => undefined} />
          </Menu>
        </div>
      </Case>
      <Case name="ToolbarMenu: icon and button">
        <ToolbarMenu label={g("kitGallery.actions")} icon="more" entries={entries} />
        <ToolbarMenu
          label={`${g("kitGallery.actions")}: ${g("kitGallery.envProd")}`}
          icon="filter"
          active
          entries={entries}
        />
        <ToolbarMenu
          label={g("kitGallery.create")}
          icon="plus"
          text={g("kitGallery.create")}
          appearance="button"
          entries={entries}
        />
      </Case>
      <Case name="MenuSheet (on a phone, for a long menu)">
        <MenuSheet label={g("kitGallery.more")} icon="more" entries={entries} />
        <MenuSheet framed={false} label={g("kitGallery.more")} icon="more" entries={entries} />
      </Case>
      <Case name="ContextMenu: right click the row">
        <List label={g("kitGallery.rowsWithAContext")}>
          <Row
            id="kit-context-row"
            interactive
            title={g("kitGallery.rightClickHere")}
            meta={g("kitGallery.orLongPress")}
            {...withTrigger({}, menu.trigger)}
          />
        </List>
        <ContextMenu {...menu.props} />
      </Case>
    </Group>
  );
}

const tabsOf = (g: GalleryText) =>
  [
    { key: "query", label: g("kitGallery.query") },
    { key: "display", label: g("kitGallery.display") },
    { key: "alerts", label: g("kitGallery.alerts") },
  ] as const;

type TabKey = ReturnType<typeof tabsOf>[number]["key"];

const groupedTabsOf = (g: GalleryText) =>
  [
    { key: "rules", label: g("kitGallery.rules") },
    { key: "silences", label: g("kitGallery.silences") },
    { key: "history", label: g("kitGallery.history") },
    { key: "contactPoints", label: g("kitGallery.contactPoints"), divider: true },
    { key: "policies", label: g("kitGallery.policies") },
  ] as const;

type GroupedTabKey = ReturnType<typeof groupedTabsOf>[number]["key"];

function Navigation() {
  const g = useGalleryText();
  const [tab, setTab] = useState<TabKey>("query");
  const [grouped, setGrouped] = useState<GroupedTabKey>("rules");
  const [framed, setFramed] = useState<"north" | "alpha">("north");
  const [page, setPage] = useState(2);
  return (
    <Group id="kit-navigation" title={g("kitGallery.navigation")}>
      <Case name="Tabs">
        <div className="kit-gallery__fill">
          <Tabs
            label={g("kitGallery.panel")}
            idBase="kit-tabs"
            tabs={tabsOf(g)}
            value={tab}
            onChange={setTab}
          />
          <TabPanel idBase="kit-tabs" value={tab}>
            <Hint>{g("kitGallery.thePanelOfThe")}</Hint>
          </TabPanel>
        </div>
      </Case>
      <Case name="Tabs: as one select, in a toolbar without room for them">
        <Tabs
          label={g("kitGallery.panel")}
          idBase="kit-tabs-select"
          tabs={tabsOf(g)}
          value={tab}
          onChange={setTab}
          asSelect
        />
      </Case>
      <Case name="Tabs: two groups with a divider">
        <div className="kit-gallery__fill">
          <Tabs
            label={g("kitGallery.alerting")}
            idBase="kit-grouped-tabs"
            tabs={groupedTabsOf(g)}
            value={grouped}
            onChange={setGrouped}
          />
          <TabPanel idBase="kit-grouped-tabs" value={grouped}>
            <Hint>{g("kitGallery.thePanelOfThe")}</Hint>
          </TabPanel>
        </div>
      </Case>
      <Case name="Tabs: in a frame, with icons and short labels for a phone">
        <div className="kit-gallery__fill">
          <Tabs
            label={g("kitGallery.panel")}
            idBase="kit-framed-tabs"
            appearance="frame"
            tabs={[
              { key: "north", label: g("kitGallery.north"), icon: "file" },
              { key: "alpha", label: g("kitGallery.production"), icon: "code", short: "P" },
            ]}
            value={framed}
            onChange={setFramed}
          />
          <TabPanel idBase="kit-framed-tabs" value={framed}>
            <Hint>{g("kitGallery.thePanelOfThe")}</Hint>
          </TabPanel>
        </div>
      </Case>
      <Case name="Breadcrumbs">
        <Breadcrumbs
          crumbs={[
            { label: g("kitGallery.dashboards"), link: { to: "/" } },
            { label: g("kitGallery.operations"), link: { to: "/" } },
            { label: g("kitGallery.checkout") },
          ]}
        />
      </Case>
      <Case name="Pagination: first page">
        <Pagination
          label={g("kitGallery.pages1")}
          page={1}
          pageCount={9}
          onPrevious={() => undefined}
          onNext={() => undefined}
        />
      </Case>
      <Case name="Pagination: middle, live">
        <Pagination
          label={g("kitGallery.pages2")}
          page={page}
          pageCount={9}
          onPrevious={() => setPage(page - 1)}
          onNext={() => setPage(page + 1)}
        />
      </Case>
      <Case name="Pagination: last page, and without a count">
        <Pagination
          label={g("kitGallery.pages3")}
          page={9}
          pageCount={9}
          onPrevious={() => undefined}
          onNext={() => undefined}
        />
        <Pagination
          label={g("kitGallery.pages4")}
          page={3}
          hasNext={false}
          onPrevious={() => undefined}
          onNext={() => undefined}
        />
        <Pagination
          label={g("kitGallery.pages5")}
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
  const g = useGalleryText();
  const [popover, setPopover] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [dialog, setDialog] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  return (
    <Group id="kit-overlays" title={g("kitGallery.overlays")}>
      <Case name="Popover, Drawer, Dialog, ConfirmDialog: open them">
        <Button
          ref={anchor}
          variant="secondary"
          aria-expanded={popover}
          aria-controls="kit-popover"
          onClick={() => setPopover(!popover)}
        >
          {g("kitGallery.openPopover")}
        </Button>
        <Popover
          id="kit-popover"
          open={popover}
          onClose={() => setPopover(false)}
          anchorRef={anchor}
          title={g("kitGallery.popover")}
        >
          <Hint>{g("kitGallery.aSmallBoxOf")}</Hint>
        </Popover>
        <Button variant="secondary" onClick={() => setDrawer(true)}>
          {g("kitGallery.openDrawer")}
        </Button>
        <Button variant="secondary" onClick={() => setDialog(true)}>
          {g("kitGallery.openDialog")}
        </Button>
        <Button variant="danger" onClick={() => setConfirm(true)}>
          {g("kitGallery.openConfirmation")}
        </Button>
      </Case>
      <Case name="Tooltip: hover the icon button">
        <IconButton icon="help" label={g("kitGallery.helpForThisPage")} />
      </Case>
      <Drawer title={g("kitGallery.drawer")} open={drawer} onClose={() => setDrawer(false)}>
        <Hint>{g("kitGallery.theDrawerHoldsA")}</Hint>
        <Field label={g("kitGallery.name")}>
          <Input value="Sales" readOnly />
        </Field>
      </Drawer>
      <Dialog
        title={g("kitGallery.dialog")}
        open={dialog}
        onClose={() => setDialog(false)}
        footer={
          <Button variant="primary" onClick={() => setDialog(false)}>
            {g("kitGallery.save")}
          </Button>
        }
      >
        <Field label={g("kitGallery.name")}>
          <Input value="Sales" readOnly />
        </Field>
      </Dialog>
      <ConfirmDialog
        title={g("kitGallery.deleteTheDashboard")}
        open={confirm}
        confirmLabel={g("kitGallery.delete")}
        onConfirm={() => setConfirm(false)}
        onCancel={() => setConfirm(false)}
      >
        {g("kitGallery.thisCannotBeUndone")}
      </ConfirmDialog>
    </Group>
  );
}

function Feedback() {
  const g = useGalleryText();
  return (
    <Group id="kit-feedback" title={g("kitGallery.feedbackAndStatus")}>
      <Case name="Notice: info, warning, danger, with actions">
        <div className="kit-gallery__fill">
          <Notice tone="info">{g("kitGallery.yourChangesAreSaved")}</Notice>
          <Notice tone="warning">{g("kitGallery.theSourceAnswersSlowly")}</Notice>
          <Notice
            tone="danger"
            actions={
              <Button variant="secondary" size="small">
                {g("kitGallery.retry")}
              </Button>
            }
          >
            {g("kitGallery.theQueryFailed")}
          </Notice>
        </div>
      </Case>
      <Case name="Badge and Tag">
        <Badge>{g("kitGallery.neutral")}</Badge>
        <Badge tone="quiet">{g("kitGallery.quiet")}</Badge>
        <Badge tone="outlined" icon="plus">
          {g("kitGallery.outlined")}
        </Badge>
        <BadgeList label={g("kitGallery.roles")}>
          <BadgeItem>{g("kitGallery.admin")}</BadgeItem>
          <BadgeItem tone="quiet">{g("kitGallery.editor")}</BadgeItem>
        </BadgeList>
        <Tag>{g("kitGallery.envProd")}</Tag>
        <Tag mono>{g("kitGallery.host01")}</Tag>
        <Tag icon="clock" onPress={() => undefined}>
          13:04 – 14:04
        </Tag>
        <Tag onRemove={() => undefined} removeLabel={g("kitGallery.removeTagTeamOps")}>
          {g("kitGallery.teamOps")}
        </Tag>
      </Case>
      <Case name="Progress: value, empty, full, unknown">
        <div className="kit-gallery__fill">
          <Progress label={g("kitGallery.half")} value={50} />
          <Progress label={g("kitGallery.empty")} value={0} />
          <Progress label={g("kitGallery.full")} value={100} />
          <Progress label={g("kitGallery.unknown")} />
        </div>
      </Case>
      <Case name="SaveBar: changes, one change, a new item, an action for phones">
        <div className="kit-gallery__fill">
          <SaveBar
            placement="inline"
            label={g("kitGallery.barChanges")}
            changes={[g("kitGallery.range"), g("kitGallery.recipients")]}
            onSave={() => undefined}
            onDiscard={() => undefined}
          />
          <SaveBar
            placement="inline"
            label={g("kitGallery.barPhone")}
            changes={[g("kitGallery.threshold")]}
            onSave={() => undefined}
            onDiscard={() => undefined}
            extra={<Button>{g("kitGallery.evaluateNow")}</Button>}
            extraOnPhone
          />
          <SaveBar
            placement="inline"
            label={g("kitGallery.barNew")}
            changes={[]}
            always
            saveLabel={g("kitGallery.createReport")}
            onSave={() => undefined}
          />
        </div>
      </Case>
      <Case name="ActionBar: a page's main actions at the lower edge on a phone">
        <div className="kit-gallery__fill">
          <ActionBar placement="inline" label={g("kitGallery.barActions")}>
            <Button>{g("kitGallery.silence")}</Button>
            <Button variant="primary">{g("kitGallery.edit")}</Button>
          </ActionBar>
        </div>
      </Case>
      <Case name="StateStrip: states over a day">
        <div className="kit-gallery__fill">
          <StateStrip
            from={0}
            to={24}
            segments={[
              { from: 0, to: 9, tone: "success", text: g("kitGallery.stripOk") },
              { from: 9, to: 10, tone: "warning", text: g("kitGallery.stripPending") },
              { from: 10, to: 14, tone: "danger", text: g("kitGallery.stripFiring") },
              { from: 14, to: 16, tone: "muted", text: g("kitGallery.stripNoData") },
              { from: 16, to: 24, tone: "none", text: g("kitGallery.stripQuiet") },
            ]}
          />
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
            showToast({ message: g("kitGallery.dashboardSaved"), undo: () => undefined })
          }
        >
          {g("kitGallery.showAToast")}
        </Button>
        <Button
          variant="secondary"
          onClick={() => showErrorToast("The dashboard could not be saved.")}
        >
          {g("kitGallery.showAnError")}
        </Button>
      </Case>
      <Case name="EmptyState">
        <EmptyState
          icon="dashboards"
          title={g("kitGallery.noDashboardsYet")}
          action={{
            label: g("kitGallery.newDashboard"),
            icon: "plus",
            look: "primary",
            onClick: () => undefined,
          }}
        >
          {g("kitGallery.dashboardsCollectPanelsThat")}
        </EmptyState>
      </Case>
      <Case name="EmptyState compact: in a box among others">
        <EmptyState compact icon="search" title={g("kitGallery.noTraces")}>
          {g("kitGallery.dashboardsCollectPanelsThat")}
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
  const g = useGalleryText();
  const [sort, setSort] = useState<TableSort>("none");
  const rows = sort === "descending" ? [...ROWS].reverse() : ROWS;
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("all");
  return (
    <Group id="kit-data" title={g("kitGallery.dataAndLists")}>
      <Case name="Table: sortable, stacks on a phone, in its scroll box">
        <div className="kit-gallery__fill">
          <TableScroll title={g("kitGallery.dashboards")}>
            <Table stack>
              <TableHead>
                <TableRow>
                  <TableHeader sort={sort} onSort={() => setSort(nextSort(sort))}>
                    {g("kitGallery.name")}
                  </TableHeader>
                  <TableHeader>{g("kitGallery.kind")}</TableHeader>
                  <TableHeader>{g("kitGallery.panels")}</TableHeader>
                  <TableHeader actions>
                    <span className="visually-hidden">{g("kitGallery.actions")}</span>
                  </TableHeader>
                </TableRow>
              </TableHead>
              <TableBody>
                {rows.map((row) => (
                  <TableRow key={row.name}>
                    <TableCell>{row.name}</TableCell>
                    <TableCell label={g("kitGallery.kind")} muted>
                      {row.kind}
                    </TableCell>
                    <TableCell label={g("kitGallery.panels")}>{row.count}</TableCell>
                    <TableCell actions>
                      <IconButton icon="more" label={`More for ${row.name}`} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableScroll>
        </div>
      </Case>
      <Case name="Table, compact">
        <div className="kit-gallery__fill">
          <Table compact>
            <TableHead>
              <TableRow>
                <TableHeader sort="ascending" onSort={() => undefined}>
                  {g("kitGallery.name")}
                </TableHeader>
                <TableHeader>{g("kitGallery.kind")}</TableHeader>
              </TableRow>
            </TableHead>
            <TableBody>
              <TableRow>
                <TableCell>{g("kitGallery.checkout")}</TableCell>
                <TableCell muted>{g("kitGallery.dashboard")}</TableCell>
              </TableRow>
              <TableRow>
                <TableCell>{g("kitGallery.latency")}</TableCell>
                <TableCell muted>{g("kitGallery.panel")}</TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </div>
      </Case>
      <Case name="List and Row: compact, comfortable, interactive, found">
        <div className="kit-gallery__fill">
          <List label={g("kitGallery.rows")}>
            <Row title={g("kitGallery.compactRow")} meta={g("kitGallery.dashboard")} />
            <Row
              title={g("kitGallery.interactiveRow")}
              meta={g("kitGallery.hoverMe")}
              interactive
            />
            <Row title={g("kitGallery.foundRow")} meta={g("kitGallery.matches")} found />
            <Row
              density="comfortable"
              leading={<Icon name="dashboards" />}
              title={g("kitGallery.comfortableRow")}
              meta={g("kitGallery.aSecondLineWith")}
              actions={<IconButton icon="more" label={g("kitGallery.more")} />}
            />
          </List>
        </div>
      </Case>
      <Case name="ListToolbar">
        <div className="kit-gallery__fill">
          <ListToolbar label={g("kitGallery.filters")}>
            <ListSearch label={g("kitGallery.searchByName")} value={query} onChange={setQuery} />
            <LabelledSelect label={g("kitGallery.kind")} value={kind} onChange={setKind}>
              <option value="all">{g("kitGallery.all")}</option>
              <option value="dash">{g("kitGallery.dashboards")}</option>
            </LabelledSelect>
            <ListToolbarEnd>
              <Button variant="primary" icon="plus">
                {g("kitGallery.new")}
              </Button>
            </ListToolbarEnd>
          </ListToolbar>
        </div>
      </Case>
      <Case name="ListSearch small, beside a small SegmentedControl">
        <div className="kit-gallery__row">
          <ListSearch
            size="small"
            label={g("kitGallery.searchByName")}
            value={query}
            onChange={setQuery}
          />
          <div>
            <SegmentedControl
              size="small"
              label={g("kitGallery.kind")}
              value={kind}
              options={[
                { value: "all", label: g("kitGallery.all") },
                { value: "dash", label: g("kitGallery.dashboards") },
              ]}
              onChange={setKind}
            />
          </div>
        </div>
      </Case>
      <Case name="FilterSheet (on a phone, in place of the filters): with and without filters set">
        <FilterSheet count={0}>
          <ListSearch label={g("kitGallery.searchByName")} value={query} onChange={setQuery} />
        </FilterSheet>
        <FilterSheet count={2} onReset={() => setKind("all")}>
          <ListSearch label={g("kitGallery.searchByName")} value={query} onChange={setQuery} />
          <LabelledSelect label={g("kitGallery.kind")} value={kind} onChange={setKind}>
            <option value="all">{g("kitGallery.all")}</option>
            <option value="dash">{g("kitGallery.dashboards")}</option>
          </LabelledSelect>
        </FilterSheet>
      </Case>
      <Case name="Card and CardGrid">
        <div className="kit-gallery__fill">
          <CardGrid>
            <Card
              title={g("kitGallery.paddedCard")}
              padded
              headerEnd={
                <Button variant="ghost" size="small">
                  {g("kitGallery.edit")}
                </Button>
              }
            >
              <Hint>{g("kitGallery.contentOfTheCard")}</Hint>
            </Card>
            <Card
              title={g("kitGallery.withABody")}
              description={g("kitGallery.settingsApplyAtOnce")}
            >
              <CardBody>
                <Hint>{g("kitGallery.contentInTheCard")}</Hint>
              </CardBody>
            </Card>
          </CardGrid>
        </div>
      </Case>
      <Case name="FigureTiles">
        <div className="kit-gallery__fill">
          <FigureTiles label={g("kitGallery.totals")}>
            <FigureTile
              label={g("kitGallery.dashboards")}
              value={42}
              note={g("kitGallery.3NewThisWeek")}
            />
            <FigureTile label={g("kitGallery.lastRun")} value="18 Jun 2025" small />
            <FigureTile label={g("kitGallery.dataSources")} value={7} />
          </FigureTiles>
        </div>
      </Case>
      <Case name="FigureTiles: line, on a phone">
        <div className="kit-gallery__fill">
          <FigureTiles line label={g("kitGallery.totals")}>
            <FigureTile
              label={g("kitGallery.dashboards")}
              value={42}
              pressed
              onPress={() => undefined}
            />
            <FigureTile
              label={g("kitGallery.dataSources")}
              value={7}
              pressed={false}
              onPress={() => undefined}
            />
          </FigureTiles>
        </div>
      </Case>
    </Group>
  );
}

function Misc() {
  const g = useGalleryText();
  return (
    <Group id="kit-misc" title={g("kitGallery.details")}>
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
          <Disclosure summary={g("kitGallery.closed")}>
            <Hint>{g("kitGallery.hiddenUntilOpened")}</Hint>
          </Disclosure>
          <Disclosure summary={g("kitGallery.openState")} defaultOpen>
            <Hint>{g("kitGallery.shownFromTheStart")}</Hint>
          </Disclosure>
        </div>
      </Case>
      <Case name="QueryPreview">
        <div className="kit-gallery__fill">
          <QueryPreview
            label={g("kitGallery.query")}
            query={{ sql: "SELECT region, count(*) FROM orders GROUP BY region" }}
          />
        </div>
      </Case>
      <Case name="CutText and Icon">
        <div className="kit-gallery__narrow">
          <CutText className="kit-gallery__cut truncate" text={g("kitGallery.aLongNameThat")} />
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
  const g = useGalleryText();
  return (
    <main className="kit-gallery">
      <h1 ref={wholePixels} className="kit-gallery__heading">
        {g("kitGallery.kitGallery")}
      </h1>
      <Buttons />
      <IconButtons />
      <Fields />
      <Writings />
      <Choices />
      <Menus />
      <Navigation />
      <Overlays />
      <Feedback />
      <Steps />
      <Data />
      <Texts />
      <Misc />
      <Results />
      <Parts />
      <Reading />
      <Layout />
      <Entries />
      <Colors />
      <Files />
      <Pickers />
      <Forms />
      <CutLines />
      <Settings />
      <Values />
      <Legends />
      <Pictures />
      <ChoiceCards />
      <Rows />
      <TextInputs />
      <Comboboxes />
      <TagInputs />
      <Triggers />
      <Toggles />
      <Toolbars />
      <EditorFrames />
      <Calendars />
      <WideLists />
      <FocusPoints />
      <NoticeStrips />
      <Popovers />
    </main>
  );
}
