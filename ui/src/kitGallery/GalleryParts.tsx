import { type ReactNode, type RefCallback, useId, useLayoutEffect, useRef, useState } from "react";
import { Badge } from "../components/Badge";
import { Button } from "../components/Button";
import { Checkbox } from "../components/Checkbox";
import { DialogText, FormDialog } from "../components/Dialog";
import { Field, FieldError, FieldGroup, FieldHint, FieldLabel, Input } from "../components/Field";
import { FloatingTooltip } from "../components/FloatingTooltip";
import { Hint } from "../components/Hint";
import { Icon } from "../components/Icon";
import { WithTooltip } from "../components/IconButton";
import {
  Menu,
  MenuAccount,
  MenuGroup,
  MenuHeading,
  MenuItem,
  MenuItemContent,
  MenuSeparator,
  menuItemClass,
} from "../components/Menu";
import { Page, PageActions } from "../components/Page";
import { Popover } from "../components/Popover";
import { RowButton } from "../components/RowButton";
import { SegmentedControl } from "../components/SegmentedControl";
import { Splitter } from "../components/Splitter";
import { TabLinks, TabPanel, Tabs } from "../components/Tabs";
import { Tag } from "../components/Tag";
import { Toggletip } from "../components/Toggletip";
import { useGalleryText } from "./messages";
import "./kitGallery.css";

/*
 * The second half of the gallery: the variants the first groups leave out (selectable tags,
 * counted and small tabs, link tabs, small and icon segments, the danger and warning badges, the
 * wide popover, the form dialog, the toggletip, groups of fields) and the parts of the page
 * frame (page heading with actions, splitter, a tooltip that stays open, the menu's pieces).
 * Groups of their own, so the pictures of the first groups stay as they are.
 */

/** The layout's own unit: a box is a whole number of these high. */
const PER_PIXEL = 64;

/**
 * Keeps what follows a part of the gallery on whole pixels: the part's height is filled up to the
 * next one by its margin. A text or a table is often a fraction of a pixel high; without this, a
 * new case moved every group below it by a fraction, and the smoothing of their lines and corners
 * changed in all their pictures. The margin leaves the part's own size alone, so measuring it
 * again changes nothing.
 */
export const wholePixels: RefCallback<HTMLElement> = (part) => {
  if (part === null || typeof ResizeObserver === "undefined") {
    return undefined;
  }
  const fill = () => {
    const over = Math.round(part.getBoundingClientRect().height * PER_PIXEL) % PER_PIXEL;
    part.style.marginBlockEnd = `${((PER_PIXEL - over) % PER_PIXEL) / PER_PIXEL}px`;
  };
  const observer = new ResizeObserver(fill);
  observer.observe(part);
  fill();
  return () => observer.disconnect();
};

export function Group({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section
      ref={wholePixels}
      id={id}
      className="kit-gallery__group"
      aria-labelledby={`${id}-title`}
    >
      <h2 id={`${id}-title`} className="kit-gallery__title">
        {title}
      </h2>
      {children}
    </section>
  );
}

export function Case({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="kit-gallery__case">
      <p className="kit-gallery__caption">{name}</p>
      <div className="kit-gallery__row">{children}</div>
    </div>
  );
}

const BAR_STEPS = ["1", "3", "2", "4"] as const;

export function Parts() {
  const g = useGalleryText();
  const [tags, setTags] = useState<readonly string[]>(["production"]);
  const [tab, setTab] = useState<"query" | "display" | "alerts">("query");
  const [range, setRange] = useState<"day" | "week">("day");
  const [view, setView] = useState<"list" | "grid">("list");
  const [wide, setWide] = useState(false);
  const [form, setForm] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const toggle = (key: string) => (selected: boolean) =>
    setTags(selected ? [...tags, key] : tags.filter((other) => other !== key));
  return (
    <Group id="kit-parts" title={g("kitGallery.variantsAndParts")}>
      <Case name="Button: bar">
        <div className="kit-gallery__bars">
          {BAR_STEPS.map((step) => (
            <Button
              key={step}
              variant="bar"
              aria-pressed={step === "3"}
              aria-label={g("kitGallery.barOfTheChart")}
            >
              <span className={`kit-gallery__bar-fill kit-gallery__bar-fill--${step}`} />
            </Button>
          ))}
        </div>
      </Case>
      <Case name="Tag: selectable, selected, disabled">
        <Tag selected={tags.includes("production")} onToggle={toggle("production")}>
          {g("kitGallery.production")}
        </Tag>
        <Tag selected={tags.includes("staging")} onToggle={toggle("staging")}>
          {g("kitGallery.staging")}
        </Tag>
        <Tag selected={false} disabled onToggle={() => undefined}>
          {g("kitGallery.archived")}
        </Tag>
      </Case>
      <Case name="Tabs: counts, disabled, small">
        <div className="kit-gallery__fill">
          <Tabs
            label={g("kitGallery.panel")}
            idBase="kit-tabs-counted"
            tabs={[
              { key: "query", label: g("kitGallery.query"), count: 3 },
              { key: "display", label: g("kitGallery.display"), count: 12 },
              { key: "alerts", label: g("kitGallery.alerts"), disabled: true },
            ]}
            value={tab}
            onChange={setTab}
          />
          <TabPanel idBase="kit-tabs-counted" value={tab}>
            <Hint>{g("kitGallery.thePanelOfThe")}</Hint>
          </TabPanel>
          <Tabs
            label={g("kitGallery.panelSmall")}
            idBase="kit-tabs-small"
            size="small"
            tabs={[
              { key: "query", label: g("kitGallery.query") },
              { key: "display", label: g("kitGallery.display") },
              { key: "alerts", label: g("kitGallery.alerts") },
            ]}
            value={tab}
            onChange={setTab}
          />
          <TabPanel idBase="kit-tabs-small" value={tab}>
            <Hint>{g("kitGallery.thePanelOfThe")}</Hint>
          </TabPanel>
        </div>
      </Case>
      <Case name="TabLinks: page tabs with counts and a divider">
        <TabLinks
          label={g("kitGallery.pageTabs")}
          items={[
            { key: "overview", label: g("kitGallery.overview"), to: "/", count: 4 },
            { key: "history", label: g("kitGallery.history"), to: "/alerting/history", count: 18 },
            {
              key: "policies",
              label: g("kitGallery.policies"),
              to: "/alerting/policies",
              divider: true,
            },
          ]}
        />
      </Case>
      <Case name="SegmentedControl: small, and icons with names">
        <div className="kit-gallery__cell">
          <SegmentedControl
            label={g("kitGallery.range")}
            size="small"
            value={range}
            onChange={setRange}
            options={[
              { value: "day", label: g("kitGallery.day") },
              { value: "week", label: g("kitGallery.week") },
            ]}
          />
        </div>
        <div className="kit-gallery__cell">
          <SegmentedControl
            label={g("kitGallery.view")}
            value={view}
            onChange={setView}
            options={[
              { value: "list", label: <Icon name="rows" />, name: g("kitGallery.asAList") },
              { value: "grid", label: <Icon name="dashboards" />, name: g("kitGallery.asAGrid") },
            ]}
          />
        </div>
      </Case>
      <Case name="Badge: danger and warning">
        <Badge tone="danger">{g("kitGallery.failed")}</Badge>
        <Badge tone="warning">{g("kitGallery.checkIt")}</Badge>
      </Case>
      <Case name="Toggletip: click the info button">
        <span>{g("kitGallery.checkTheAddress")}</span>
        <Toggletip label={g("kitGallery.aboutThisSetting")}>
          {g("kitGallery.kalzitChecksTheAddress")}
        </Toggletip>
      </Case>
      <Case name="Popover: wide, at the start, without a visible title, a sheet on a phone; FormDialog">
        <Button
          ref={anchor}
          variant="secondary"
          aria-expanded={wide}
          aria-controls="kit-popover-wide"
          onClick={() => setWide(!wide)}
        >
          {g("kitGallery.openWidePopover")}
        </Button>
        <Popover
          id="kit-popover-wide"
          open={wide}
          onClose={() => setWide(false)}
          anchorRef={anchor}
          title={g("kitGallery.widePopover")}
          align="start"
          size="wide"
          hideTitle
          sheet
        >
          <Hint>{g("kitGallery.aWideBoxFor")}</Hint>
        </Popover>
        <Button variant="secondary" onClick={() => setForm(true)}>
          {g("kitGallery.openFormDialog")}
        </Button>
        <FormDialog
          title={g("kitGallery.newFolder")}
          open={form}
          submitLabel={g("kitGallery.create")}
          onSubmit={() => setForm(false)}
          onClose={() => setForm(false)}
        >
          <DialogText>{g("kitGallery.theFolderAppears")}</DialogText>
          <Field label={g("kitGallery.name")}>
            <Input defaultValue="Sales" />
          </Field>
        </FormDialog>
      </Case>
      <Case name="FieldGroup with hint and error; FieldHint and FieldError on their own">
        <FieldGroup
          label={g("kitGallery.notifyBy")}
          hint={g("kitGallery.chooseAtLeastOne")}
          error={g("kitGallery.nothingIsChosen")}
        >
          <Checkbox label={g("kitGallery.mail")} checked={false} onChange={() => undefined} />
          <Checkbox label={g("kitGallery.chat")} checked={false} onChange={() => undefined} />
        </FieldGroup>
        <div>
          <FieldHint>{g("kitGallery.aHintUnderA")}</FieldHint>
          <FieldError announce={false}>{g("kitGallery.theAddressIsNot")}</FieldError>
        </div>
      </Case>
      <Case name="FieldLabel names a fieldset with a layout of its own">
        <fieldset className="kit-gallery__checks">
          <FieldLabel>{g("kitGallery.notifyBy")}</FieldLabel>
          <Checkbox label={g("kitGallery.mail")} checked={false} onChange={() => undefined} />
          <Checkbox label={g("kitGallery.chat")} checked={false} onChange={() => undefined} />
        </fieldset>
      </Case>
    </Group>
  );
}

const SPLIT_MIN = 128;
const SPLIT_MAX = 384;

export function Layout() {
  const g = useGalleryText();
  const pane = useId();
  const [size, setSize] = useState(192);
  const split = useRef<HTMLDivElement>(null);
  // The pane's width as a custom property of the pair, set without a render while dragging.
  const setWidth = (px: number) => split.current?.style.setProperty("--kit-split", `${px}px`);
  useLayoutEffect(() => {
    split.current?.style.setProperty("--kit-split", `${size}px`);
  }, [size]);
  const tipBox = useRef<HTMLButtonElement>(null);
  // Open only while the point is hovered or focused, like a chart's tooltip: a tooltip that
  // stays open would sit over the gallery's other overlay cases.
  const [tipOpen, setTipOpen] = useState(false);
  return (
    <Group id="kit-layout" title={g("kitGallery.pageAndLayout")}>
      <Case name="Page with its heading, lead and actions">
        <div className="kit-gallery__fill kit-gallery__page">
          <Page title={g("kitGallery.dashboards")} lead={g("kitGallery.allDashboardsOf")}>
            <PageActions>
              <Button variant="primary" icon="plus">
                {g("kitGallery.create")}
              </Button>
            </PageActions>
            <Hint>{g("kitGallery.theContentOfThe")}</Hint>
          </Page>
        </div>
      </Case>
      <Case name="Splitter: drag it or use the arrow keys">
        <div ref={split} className="kit-gallery__fill kit-gallery__split">
          <div id={pane} className="kit-gallery__pane kit-gallery__pane--sized">
            {g("kitGallery.list")}
          </div>
          <Splitter
            orientation="vertical"
            label={g("kitGallery.resizeTheList")}
            controls={pane}
            value={size}
            min={SPLIT_MIN}
            max={SPLIT_MAX}
            onPreview={setWidth}
            onChange={setSize}
          />
          <div className="kit-gallery__pane kit-gallery__pane--rest">{g("kitGallery.details")}</div>
        </div>
      </Case>
      <Case name="Splitter: with a hairline, between panes without a frame">
        <div className="kit-gallery__fill kit-gallery__split">
          <div id={`${pane}-line`}>{g("kitGallery.list")}</div>
          <Splitter
            line
            orientation="vertical"
            label={g("kitGallery.resizeTheList")}
            controls={`${pane}-line`}
            value={size}
            min={SPLIT_MIN}
            max={SPLIT_MAX}
            onPreview={() => undefined}
            onChange={setSize}
          />
          <div>{g("kitGallery.details")}</div>
        </div>
      </Case>
      <Case name="FloatingTooltip: hover or focus the point; WithTooltip: hover the button">
        <Button
          ref={tipBox}
          variant="ghost"
          onPointerEnter={() => setTipOpen(true)}
          onPointerLeave={() => setTipOpen(false)}
          onFocus={() => setTipOpen(true)}
          onBlur={() => setTipOpen(false)}
        >
          {g("kitGallery.aPointOfThe")}
        </Button>
        {tipOpen ? (
          <FloatingTooltip
            className="tip"
            anchor={() => {
              const box = tipBox.current?.getBoundingClientRect();
              return box === undefined
                ? null
                : {
                    control: { left: box.left, top: box.top, right: box.right, bottom: box.bottom },
                    side: "below",
                    align: "start",
                  };
            }}
          >
            <span>{g("kitGallery.tooltipText")}</span>
          </FloatingTooltip>
        ) : null}
        <WithTooltip label={g("kitGallery.copyLink")}>
          <Button variant="secondary" icon="copy" aria-label={g("kitGallery.copyLink")} />
        </WithTooltip>
      </Case>
      <Case name="Menu pieces: heading, account, group, items, separator, a link item">
        <div className="kit-gallery__menu-room">
          <Menu className="menu--inline" label={g("kitGallery.accountMenu")}>
            <MenuHeading>{g("kitGallery.signedInAs")}</MenuHeading>
            <MenuAccount name="Alex Example" detail="alex@example.org" />
            <MenuSeparator />
            <MenuGroup labelId="kit-menu-group" label={g("kitGallery.look")}>
              <MenuItem
                kind="radio"
                checked
                label={g("kitGallery.light")}
                onSelect={() => undefined}
              />
              <MenuItem
                kind="radio"
                checked={false}
                label={g("kitGallery.dark")}
                onSelect={() => undefined}
              />
            </MenuGroup>
            <MenuSeparator />
            <a role="menuitem" tabIndex={-1} className={menuItemClass({})} href="#kit-layout">
              <MenuItemContent icon="user" label={g("kitGallery.profile")} />
            </a>
            <MenuItem icon="signOut" label={g("kitGallery.signOut")} onSelect={() => undefined} />
          </Menu>
        </div>
      </Case>
    </Group>
  );
}

/** Entries of a list in a popover, and menu items with content of their own. */
export function Entries() {
  const g = useGalleryText();
  return (
    <Group id="kit-entries" title={g("kitGallery.listEntries")}>
      <Case name="RowButton: entry with a fact, chosen, long name, disabled">
        <div className="kit-gallery__menu-room">
          <RowButton layout="entry" detail="3">
            {g("kitGallery.production")}
          </RowButton>
          <RowButton layout="entry" detail="12" pressed>
            {g("kitGallery.staging")}
          </RowButton>
          <RowButton layout="entry" detail="1.204">
            {g("kitGallery.aLongNameThat")}
          </RowButton>
          <RowButton layout="entry" detail="0" disabled>
            {g("kitGallery.archived")}
          </RowButton>
        </div>
      </Case>
      <Case name="MenuItem: content of its own, chosen, current">
        <div className="kit-gallery__menu-room">
          <Menu className="menu--inline" label={g("kitGallery.look")}>
            <MenuItem kind="radio" checked tabStop onSelect={() => undefined}>
              <span>{g("kitGallery.light")}</span>
            </MenuItem>
            <MenuItem kind="radio" checked={false} onSelect={() => undefined}>
              <span>{g("kitGallery.dark")}</span>
            </MenuItem>
            <MenuItem current="step" onSelect={() => undefined}>
              <span>{g("kitGallery.profile")}</span>
            </MenuItem>
          </Menu>
        </div>
      </Case>
    </Group>
  );
}

/** A name without a break in it, as a column or a typed pattern may be. */
const LONG_WORD = "customer_lifetime_value_in_euros_including_tax";

/**
 * A hint and an error in a place too narrow for them: cut to one line with the whole text as a
 * tooltip, or one long word that breaks.
 */
export function CutLines() {
  const g = useGalleryText();
  const hint = g("kitGallery.aLongNameThat");
  const error = g("kitGallery.aLongError");
  return (
    <Group id="kit-cut" title={g("kitGallery.cutLines")}>
      <Case name="FieldHint and FieldError cut with an ellipsis (truncate, title)">
        <div className="kit-gallery__narrow">
          <FieldHint title={hint} truncate>
            {hint}
          </FieldHint>
          <FieldError title={error} truncate announce={false}>
            {error}
          </FieldError>
        </div>
      </Case>
      <Case name="FieldHint and FieldError with one long word: it breaks">
        <div className="kit-gallery__narrow">
          <FieldHint>{LONG_WORD}</FieldHint>
          <FieldError announce={false}>{LONG_WORD}</FieldError>
        </div>
      </Case>
    </Group>
  );
}
