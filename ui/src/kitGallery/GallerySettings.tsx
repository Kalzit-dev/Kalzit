import { useState } from "react";
import { BackLink } from "../components/BackLink";
import { Badge } from "../components/Badge";
import { Button } from "../components/Button";
import { Checkbox } from "../components/Checkbox";
import { Field, Input, Textarea } from "../components/Field";
import { FigureTile, FigureTiles } from "../components/FigureTile";
import { FileValuesCard } from "../components/FileValuesCard";
import { FilterPopover } from "../components/FilterPopover";
import { FieldRow, FormCard, FormLine } from "../components/FormCard";
import { Hint } from "../components/Hint";
import { IconButton } from "../components/IconButton";
import { List, Row } from "../components/List";
import { LabelledSelect, ListSearch, ListToolbar } from "../components/ListToolbar";
import { Notice } from "../components/Notice";
import { PagedSelect } from "../components/PagedSelect";
import { PageHeader } from "../components/PageHeader";
import { Radio, RadioGroup } from "../components/Radio";
import { SegmentedControl } from "../components/SegmentedControl";
import { Select } from "../components/Select";
import { SettingCard, SettingRow, SettingRows } from "../components/SettingRow";
import { Switch } from "../components/Switch";
import { TabPanel, Tabs } from "../components/Tabs";
import { Case, Group } from "./GalleryParts";
import { useGalleryText } from "./messages";
import "./kitGallery.css";

/*
 * The sixth part of the gallery: what the pages of the administration and the account are built
 * from. A group of its own, so the pictures of the other groups stay as they are.
 */

const none = () => undefined;

export function Settings() {
  const g = useGalleryText();
  const [on, setOn] = useState(true);
  const [search, setSearch] = useState("");
  const [role, setRole] = useState("all");
  const [days, setDays] = useState<"all" | "7">("7");
  const [people, setPeople] = useState<"members" | "invitations">("members");
  const [size, setSize] = useState<"small" | "large">("small");
  return (
    <Group id="kit-settings" title={g("kitGallery.settings")}>
      <Case name="PageHeader: lead with a handbook link, menu, main action">
        <div className="kit-gallery__fill kit-gallery__page">
          <PageHeader
            title={g("kitGallery.members")}
            lead={g("kitGallery.membersLead")}
            help={<a href="#kit-settings">{g("kitGallery.inTheHandbook")}</a>}
            menu={[
              { key: "export", label: g("kitGallery.export"), icon: "download", onSelect: none },
              { key: "copy", label: g("kitGallery.copyLink"), icon: "copy", onSelect: none },
            ]}
            action={<Button variant="primary">{g("kitGallery.invite")}</Button>}
          />
        </div>
      </Case>
      <Case name="PageHeader: BackLink over the title, no action">
        <div className="kit-gallery__fill kit-gallery__page">
          <PageHeader
            back={<BackLink link={{ to: "/" }}>{g("kitGallery.members")}</BackLink>}
            title={g("kitGallery.ada")}
            lead={g("kitGallery.membersLead")}
          />
        </div>
      </Case>
      <Case name="SettingCard, SettingRow: switch, select, number, segmented control, off on the server, stacked">
        <div className="kit-gallery__fill">
          <SettingCard
            title={g("kitGallery.general")}
            lead={g("kitGallery.settingsApplyAtOnce")}
            headerEnd={<Button size="small">{g("kitGallery.edit")}</Button>}
            footnote={g("kitGallery.settingsFootnote")}
          >
            <SettingRow
              label={g("kitGallery.publicLinks")}
              help={g("kitGallery.publicLinksHelp")}
              state={{
                kind: "changed",
                defaultText: g("kitGallery.off"),
                onReset: () => setOn(false),
              }}
            >
              <Switch checked={on} onChange={() => setOn(!on)} />
            </SettingRow>
            <SettingRow
              label={g("kitGallery.language")}
              help={g("kitGallery.languageHelp")}
              state={{ kind: "inherited", value: g("kitGallery.alpha") }}
              width="field"
            >
              <Select value="alpha" onChange={none}>
                <option value="alpha">{g("kitGallery.alpha")}</option>
                <option value="beta">{g("kitGallery.beta")}</option>
              </Select>
            </SettingRow>
            <SettingRow
              label={g("kitGallery.retention")}
              state={{ kind: "limited", max: "90" }}
              width="number"
              found
            >
              <Input inputMode="numeric" defaultValue="30" />
            </SettingRow>
            <SettingRow label={g("kitGallery.fontSize")} help={g("kitGallery.languageHelp")}>
              <SegmentedControl
                value={size}
                onChange={setSize}
                options={[
                  { value: "small", label: g("kitGallery.small") },
                  { value: "large", label: g("kitGallery.large") },
                ]}
              />
            </SettingRow>
            <SettingRow
              label={g("kitGallery.snapshots")}
              state={{
                kind: "serverOff",
                link: <a href="#kit-settings">{g("kitGallery.openTheServers")}</a>,
              }}
            >
              <Switch checked={false} disabled onChange={none} />
            </SettingRow>
            <SettingRow
              label={g("kitGallery.notes")}
              help={g("kitGallery.languageHelp")}
              layout="stacked"
            >
              <Textarea rows={2} defaultValue={g("kitGallery.production")} />
            </SettingRow>
          </SettingCard>
        </div>
      </Case>
      <Case name="SettingRows: saving, saved, restart, overridden, refused">
        <div className="kit-gallery__fill">
          <SettingRows>
            <SettingRow label={g("kitGallery.name")} state={{ kind: "saving" }} width="field">
              <Input defaultValue={g("kitGallery.production")} />
            </SettingRow>
            <SettingRow label={g("kitGallery.name")} state={{ kind: "saved" }} width="field">
              <Input defaultValue={g("kitGallery.production")} />
            </SettingRow>
            <SettingRow
              label={g("kitGallery.port")}
              state={{ kind: "restart", active: "3000" }}
              width="number"
            >
              <Input inputMode="numeric" defaultValue="8080" />
            </SettingRow>
            <SettingRow
              label={g("kitGallery.port")}
              state={{ kind: "overridden", source: "KALZIT_SERVER_PORT" }}
              width="number"
            >
              <Input inputMode="numeric" defaultValue="3000" disabled />
            </SettingRow>
            <SettingRow
              label={g("kitGallery.port")}
              error={g("kitGallery.enterANumberBetween")}
              announceError={false}
              inEffect="3000"
              onDiscard={none}
              width="number"
            >
              <Input inputMode="numeric" defaultValue="99999" />
            </SettingRow>
          </SettingRows>
        </div>
      </Case>
      <Case name="FormCard, FieldRow: pairs, a choice, a wrong field, what the test said, one Save">
        <div className="kit-gallery__fill">
          <FormCard
            title={g("kitGallery.mailServer")}
            headerEnd={<Badge tone="outlined">kalzit.toml</Badge>}
            onSubmit={none}
            result={<Notice tone="success">{g("kitGallery.testPassed")}</Notice>}
            actions={
              <>
                <Button>{g("kitGallery.discard")}</Button>
                <Button variant="primary" type="submit">
                  {g("kitGallery.save")}
                </Button>
              </>
            }
          >
            <FieldRow layout="lead">
              <Field label={g("kitGallery.host")} error={g("kitGallery.hostUnknown")}>
                <Input mono defaultValue="smtp.example.con" />
              </Field>
              <Field label={g("kitGallery.port")}>
                <Input mono inputMode="numeric" defaultValue="587" />
              </Field>
            </FieldRow>
            <RadioGroup label={g("kitGallery.size")} layout="row" value={size} onChange={setSize}>
              <Radio value="small" label={g("kitGallery.small")} />
              <Radio value="large" label={g("kitGallery.large")} />
            </RadioGroup>
            <Checkbox
              label={g("kitGallery.publicLinks")}
              checked={on}
              onChange={() => setOn(!on)}
            />
            <Field label={g("kitGallery.testMailTo")}>
              <FieldRow layout="lead">
                <Input type="email" defaultValue="ada@example.com" />
                <Button>{g("kitGallery.sendTest")}</Button>
              </FieldRow>
            </Field>
          </FormCard>
        </div>
      </Case>
      <Case name="FormCard with setting rows, FormLine: a choice, a wrong field, a check box">
        <div className="kit-gallery__fill">
          <FormCard
            layout="rows"
            title={g("kitGallery.mailServer")}
            onSubmit={none}
            actions={
              <Button variant="primary" type="submit">
                {g("kitGallery.save")}
              </Button>
            }
          >
            <SettingRow label={g("kitGallery.size")} help={g("kitGallery.languageHelp")}>
              <SegmentedControl
                value={size}
                onChange={setSize}
                options={[
                  { value: "small", label: g("kitGallery.small") },
                  { value: "large", label: g("kitGallery.large") },
                ]}
              />
            </SettingRow>
            <SettingRow
              label={g("kitGallery.host")}
              error={g("kitGallery.hostUnknown")}
              announceError={false}
              width="field"
            >
              <Input mono defaultValue="smtp.example.con" />
            </SettingRow>
            <FormLine>
              <Checkbox
                label={g("kitGallery.publicLinks")}
                checked={on}
                onChange={() => setOn(!on)}
              />
            </FormLine>
          </FormCard>
        </div>
      </Case>
      <Case name="FileValuesCard: a path, a word, not set, found">
        <div className="kit-gallery__fill">
          <FileValuesCard
            values={[
              {
                id: "kit-file-address",
                label: g("kitGallery.port"),
                help: g("kitGallery.fileValuesHelp"),
                value: "0.0.0.0:3000",
                mono: true,
                source: "server.http_addr",
                isDefault: true,
              },
              {
                id: "kit-file-links",
                label: g("kitGallery.publicLinks"),
                value: g("kitGallery.off"),
                source: "KALZIT_SHARING_PUBLIC",
                found: true,
              },
              {
                id: "kit-file-title",
                label: g("kitGallery.title"),
                value: null,
                source: "server.public_url",
              },
            ]}
          />
        </div>
      </Case>
      <Case name="ListToolbar: tabs with counts, search, filters, number of entries, action">
        <div className="kit-gallery__fill">
          <ListToolbar
            label={g("kitGallery.members")}
            tabs={
              <Tabs
                label={g("kitGallery.members")}
                idBase="kit-people"
                tabs={[
                  { key: "members", label: g("kitGallery.members"), count: 12 },
                  { key: "invitations", label: g("kitGallery.invitations"), count: 2 },
                ]}
                value={people}
                onChange={setPeople}
              />
            }
            filters={{
              count: role === "all" ? 0 : 1,
              chosen: g("kitGallery.editor"),
              onReset: () => setRole("all"),
              controls: (
                <LabelledSelect label={g("kitGallery.role")} value={role} onChange={setRole}>
                  <option value="all">{g("kitGallery.all")}</option>
                  <option value="editor">{g("kitGallery.editor")}</option>
                </LabelledSelect>
              ),
            }}
            result={g("kitGallery.twelveEntries")}
            actions={<Button>{g("kitGallery.export")}</Button>}
          >
            <ListSearch
              label={g("kitGallery.findAPerson")}
              value={search}
              onChange={setSearch}
              autoComplete="off"
            />
          </ListToolbar>
          <TabPanel idBase="kit-people" value={people}>
            <Hint>{g("kitGallery.thePanelOfThe")}</Hint>
          </TabPanel>
        </div>
      </Case>
      <Case name="ListToolbar: PagedSelect with its label in the frame, a long LabelledSelect, FilterPopover with and without a value">
        <div className="kit-gallery__fill">
          <ListToolbar
            label={g("kitGallery.filters")}
            filters={{
              count: 1,
              chosen: g("kitGallery.lastSevenDays"),
              controls: (
                <>
                  <PagedSelect
                    label={g("kitGallery.person")}
                    value=""
                    onChange={none}
                    options={[{ id: "ada", label: g("kitGallery.ada") }]}
                    anyLabel={g("kitGallery.anyone")}
                    onRetry={none}
                    hasMore
                    onMore={none}
                    loadingMore={false}
                  />
                  <LabelledSelect label={g("kitGallery.role")} long value={role} onChange={setRole}>
                    <option value="all">{g("kitGallery.all")}</option>
                    <option value="editor">{g("kitGallery.membersLead")}</option>
                  </LabelledSelect>
                  <FilterPopover
                    label={g("kitGallery.timeRange")}
                    value={g(days === "all" ? "kitGallery.all" : "kitGallery.lastSevenDays")}
                  >
                    <RadioGroup
                      label={g("kitGallery.timeRange")}
                      hideLabel
                      value={days}
                      onChange={setDays}
                    >
                      <Radio value="all" label={g("kitGallery.all")} />
                      <Radio value="7" label={g("kitGallery.lastSevenDays")} />
                    </RadioGroup>
                  </FilterPopover>
                  <FilterPopover label={g("kitGallery.filters")}>
                    <LabelledSelect label={g("kitGallery.role")} value={role} onChange={setRole}>
                      <option value="all">{g("kitGallery.all")}</option>
                      <option value="editor">{g("kitGallery.editor")}</option>
                    </LabelledSelect>
                  </FilterPopover>
                </>
              ),
            }}
          />
        </div>
      </Case>
      <Case name="Row that opens what else it holds: closed; its neighbour without">
        <div className="kit-gallery__fill">
          <List label={g("kitGallery.members")}>
            <Row
              title={g("kitGallery.ada")}
              meta={g("kitGallery.aSecondLineWith")}
              detail={g("kitGallery.lastSevenDays")}
              more={g("kitGallery.membersLead")}
            />
            <Row title={g("kitGallery.general")} meta={g("kitGallery.aSecondLineWith")} />
          </List>
        </div>
      </Case>
      <Case name="Row as an entry: on a phone two lines, the whole row opens it">
        <div className="kit-gallery__fill">
          <List label={g("kitGallery.members")}>
            <Row
              entry
              title={<a href="#kit-settings">{g("kitGallery.ada")}</a>}
              meta={g("kitGallery.aSecondLineWith")}
              actions={<IconButton icon="more" label={g("kitGallery.more")} />}
            />
            <Row
              entry
              title={<a href="#kit-settings">{g("kitGallery.general")}</a>}
              meta={g("kitGallery.membersLead")}
            />
          </List>
        </div>
      </Case>
      <Case name="FigureTiles: four stand as four, two and two, or one under the other">
        <div className="kit-gallery__fill">
          <FigureTiles label={g("kitGallery.totals")} narrow>
            <FigureTile label={g("kitGallery.dashboards")} value={42} />
            <FigureTile label={g("kitGallery.dataSources")} value={7} />
            <FigureTile label={g("kitGallery.members")} value={12} />
            <FigureTile label={g("kitGallery.invitations")} value={2} />
          </FigureTiles>
        </div>
      </Case>
    </Group>
  );
}
