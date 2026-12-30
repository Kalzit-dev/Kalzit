import { useState } from "react";
import { Breadcrumbs } from "../components/Breadcrumbs";
import { Button } from "../components/Button";
import { Hint } from "../components/Hint";
import { IconButton } from "../components/IconButton";
import type { MenuEntry } from "../components/Menu";
import { Page, PageActions } from "../components/Page";
import { Select } from "../components/Select";
import { SplitButton } from "../components/SplitButton";
import { TabPanel, Tabs } from "../components/Tabs";
import { Tag } from "../components/Tag";
import { Toolbar, ToolbarDivider, ToolbarGroup, ToolbarItem } from "../components/Toolbar";
import { Case, Group } from "./GalleryParts";
import { type GalleryText, useGalleryText } from "./messages";
import "./kitGallery.css";

/*
 * The parts of the Explore page (board Explore091, frame 21). Groups of their own, so the pictures
 * of the other groups stay as they are.
 */

/** K1, K5 and K6: buttons that are on or off, a mark in the trail, a page without a visible name. */
export function Toggles() {
  const g = useGalleryText();
  const [live, setLive] = useState(true);
  const [history, setHistory] = useState(true);
  const [steps, setSteps] = useState(true);
  return (
    <Group id="kit-toggles" title={g("kitGallery.togglesAndNames")}>
      <Case name="Button, pressed: off, on, with a count, framed, small">
        <Button variant="ghost" pressed={!live} onClick={() => setLive(!live)}>
          {g("kitGallery.live")}
        </Button>
        <Button variant="ghost" pressed={live} onClick={() => setLive(!live)}>
          {g("kitGallery.liveOn")}
        </Button>
        <Button
          variant="ghost"
          icon="rows"
          pressed={steps}
          detail="2"
          onClick={() => setSteps(!steps)}
        >
          {g("kitGallery.steps")}
        </Button>
        <Button variant="ghost" detail="2">
          {g("kitGallery.rules")}
        </Button>
        <Button pressed={live} onClick={() => setLive(!live)}>
          {g("kitGallery.secondary")}
        </Button>
        <Button
          variant="ghost"
          size="small"
          pressed={steps}
          detail="12"
          onClick={() => setSteps(!steps)}
        >
          {g("kitGallery.filters")}
        </Button>
      </Case>
      <Case name="Button, pressed and disabled; IconButton, pressed: the same look">
        <Button variant="ghost" pressed disabled>
          {g("kitGallery.live")}
        </Button>
        <Button pressed disabled>
          {g("kitGallery.secondary")}
        </Button>
        <IconButton
          icon="history"
          label={g("kitGallery.history")}
          pressed={history}
          onClick={() => setHistory(!history)}
        />
        <IconButton
          icon="help"
          label={g("kitGallery.helpForThisPage")}
          pressed={!history}
          onClick={() => setHistory(!history)}
        />
      </Case>
      <Case name="Breadcrumbs: a mark after the last level; too long, the middle is cut first">
        <div className="kit-gallery__fill">
          <Breadcrumbs
            label={g("kitGallery.checkout")}
            crumbs={[
              { label: g("kitGallery.explore"), link: { to: "/" } },
              { label: g("kitGallery.operations"), link: { to: "/" } },
              { label: g("kitGallery.checkout"), mark: <Tag>{g("kitGallery.changed")}</Tag> },
            ]}
          />
        </div>
        <div className="kit-gallery__trail">
          <Breadcrumbs
            label={g("kitGallery.aLongNameThat")}
            crumbs={[
              { label: g("kitGallery.explore"), link: { to: "/" } },
              { label: g("kitGallery.aLongNameThat"), link: { to: "/" } },
              { label: g("kitGallery.operations"), link: { to: "/" } },
              { label: g("kitGallery.checkout"), mark: <Tag>{g("kitGallery.changed")}</Tag> },
            ]}
          />
        </div>
      </Case>
      <Case name="Page: its name for screen readers only, without and with actions">
        <div className="kit-gallery__fill kit-gallery__page">
          <Page title={g("kitGallery.explore")} titleHidden>
            <Hint>{g("kitGallery.theContentOfThe")}</Hint>
          </Page>
        </div>
        <div className="kit-gallery__fill kit-gallery__page">
          <Page title={g("kitGallery.checkout")} titleHidden>
            <PageActions>
              <Button icon="plus">{g("kitGallery.create")}</Button>
            </PageActions>
            <Hint>{g("kitGallery.theContentOfThe")}</Hint>
          </Page>
        </div>
      </Case>
    </Group>
  );
}

const none = () => undefined;

const saveEntries = (g: GalleryText): readonly MenuEntry[] => [
  { key: "saveAs", label: g("kitGallery.saveAs"), icon: "copy", onSelect: none },
  { key: "rename", label: g("kitGallery.rename"), icon: "edit", onSelect: none },
  { kind: "separator", key: "rule" },
  {
    key: "discard",
    label: g("kitGallery.discard"),
    icon: "refresh",
    disabled: true,
    onSelect: none,
  },
];

/** The work bar of Explore: what folds, in three steps. */
function WorkBar({ label }: { label: string }) {
  const g = useGalleryText();
  const [source, setSource] = useState("a");
  const [history, setHistory] = useState(true);
  return (
    <Toolbar label={label} moreLabel={g("kitGallery.more")}>
      <ToolbarGroup>
        <ToolbarItem shrink>
          <Select value={source} onChange={setSource} aria-label={g("kitGallery.dataSources")}>
            <option value="a">{g("kitGallery.operations")}</option>
            <option value="b">{g("kitGallery.production")}</option>
          </Select>
        </ToolbarItem>
        <ToolbarItem fold={1}>
          <Hint>{g("kitGallery.savedAgo")}</Hint>
        </ToolbarItem>
      </ToolbarGroup>
      <ToolbarGroup align="end">
        <ToolbarItem
          fold={2}
          menuEntry={{ key: "open", label: g("kitGallery.open"), icon: "folder", onSelect: none }}
        >
          <IconButton icon="folder" label={g("kitGallery.open")} />
        </ToolbarItem>
        <ToolbarItem
          fold={2}
          menuEntry={{
            kind: "checkbox",
            key: "history",
            label: g("kitGallery.history"),
            icon: "history",
            checked: history,
            onSelect: () => setHistory(!history),
          }}
        >
          <IconButton
            icon="history"
            label={g("kitGallery.history")}
            pressed={history}
            onClick={() => setHistory(!history)}
          />
        </ToolbarItem>
        <ToolbarItem
          fold={2}
          menuEntry={{ key: "link", label: g("kitGallery.copyLink"), icon: "link", onSelect: none }}
        >
          <IconButton icon="link" label={g("kitGallery.copyLink")} />
        </ToolbarItem>
        <ToolbarDivider />
        <Button variant="ghost" pressed={false}>
          {g("kitGallery.live")}
        </Button>
        <ToolbarItem shortFrom={3}>
          {(short) => (
            <SplitButton
              icon="save"
              {...(short ? { "aria-label": g("kitGallery.save") } : {})}
              menuLabel={g("kitGallery.moreWaysToSave")}
              entries={saveEntries(g)}
              header={g("kitGallery.savedAgo")}
            >
              {short ? undefined : g("kitGallery.save")}
            </SplitButton>
          )}
        </ToolbarItem>
        <ToolbarItem shortFrom={3}>
          {(short) => (
            <Button variant="primary" aria-label={g("kitGallery.runQuery")}>
              {short ? g("kitGallery.run") : g("kitGallery.runQuery")}
            </Button>
          )}
        </ToolbarItem>
      </ToolbarGroup>
    </Toolbar>
  );
}

/** K2 and K3: a row that folds, and a button with its menu. */
export function Toolbars() {
  const g = useGalleryText();
  const [tab, setTab] = useState<"result" | "inspect">("result");
  return (
    <Group id="kit-toolbar" title={g("kitGallery.toolbarAndSplit")}>
      <Case name="Toolbar: everything shows">
        <div className="kit-gallery__fill">
          <WorkBar label={g("kitGallery.query")} />
        </div>
      </Case>
      <Case name="Toolbar, step 1: a note is gone">
        <div className="kit-gallery__bar kit-gallery__bar--1">
          <WorkBar label={g("kitGallery.queryStep1")} />
        </div>
      </Case>
      <Case name="Toolbar, step 2: the icons are in More">
        <div className="kit-gallery__bar kit-gallery__bar--2">
          <WorkBar label={g("kitGallery.queryStep2")} />
        </div>
      </Case>
      <Case name="Toolbar, step 3: short words, the select is cut">
        <div className="kit-gallery__bar kit-gallery__bar--3">
          <WorkBar label={g("kitGallery.queryStep3")} />
        </div>
      </Case>
      <Case name="Toolbar: tabs beside a named group">
        <div className="kit-gallery__fill">
          <Toolbar moreLabel={g("kitGallery.more")}>
            <ToolbarGroup>
              <Tabs
                label={g("kitGallery.view")}
                idBase="kit-tabs-row"
                size="small"
                tabs={[
                  { key: "result", label: g("kitGallery.table") },
                  { key: "inspect", label: g("kitGallery.details") },
                ]}
                value={tab}
                onChange={setTab}
              />
            </ToolbarGroup>
            <ToolbarGroup align="end" label={g("kitGallery.nextSteps")}>
              <ToolbarItem shortFrom={2}>
                {(short) => (
                  <Button variant="ghost" icon="plus" aria-label={g("kitGallery.addStep")}>
                    {short ? g("kitGallery.step") : g("kitGallery.addStep")}
                  </Button>
                )}
              </ToolbarItem>
              <ToolbarItem
                fold={1}
                menuEntry={{
                  key: "export",
                  label: g("kitGallery.exportAs"),
                  icon: "download",
                  onSelect: none,
                }}
              >
                <IconButton icon="download" label={g("kitGallery.exportAs")} />
              </ToolbarItem>
              <Button>{g("kitGallery.newDashboard")}</Button>
            </ToolbarGroup>
          </Toolbar>
          <TabPanel idBase="kit-tabs-row" value={tab}>
            <Hint>{g("kitGallery.thePanelOfThe")}</Hint>
          </TabPanel>
        </div>
      </Case>
      <Case name="SplitButton: secondary, small, ghost with only an icon, disabled, without a menu">
        <SplitButton
          icon="save"
          menuLabel={g("kitGallery.moreWaysToSave")}
          entries={saveEntries(g)}
          header={g("kitGallery.savedAgo")}
        >
          {g("kitGallery.save")}
        </SplitButton>
        <SplitButton
          size="small"
          menuLabel={g("kitGallery.moreWaysToSave")}
          entries={saveEntries(g)}
        >
          {g("kitGallery.save")}
        </SplitButton>
        <SplitButton
          variant="ghost"
          icon="refresh"
          aria-label={g("kitGallery.refresh")}
          menuLabel={g("kitGallery.moreWaysToSave")}
          entries={saveEntries(g)}
        />
        <SplitButton
          disabled
          icon="save"
          menuLabel={g("kitGallery.moreWaysToSave")}
          entries={saveEntries(g)}
        >
          {g("kitGallery.saveDisabled")}
        </SplitButton>
        <SplitButton icon="save" menuLabel={g("kitGallery.moreWaysToSave")} entries={[]}>
          {g("kitGallery.saveAlone")}
        </SplitButton>
      </Case>
    </Group>
  );
}
