import { useRef, useState } from "react";
import { Button } from "../components/Button";
import { Drawer } from "../components/Drawer";
import { FloatingAction } from "../components/FloatingAction";
import { Icon } from "../components/Icon";
import { MultiSelect } from "../components/MultiSelect";
import { Page, PageActions } from "../components/Page";
import { Tag } from "../components/Tag";
import { Case, Group } from "./GalleryParts";
import { useGalleryText } from "./messages";
import "./kitGallery.css";

/*
 * A page to read and what stands around it (board Ask091, K1, K12 to K14). A group of its own, so
 * the pictures of the other groups stay as they are.
 */

const none = () => undefined;

export function Reading() {
  const g = useGalleryText();
  const ask = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [docked, setDocked] = useState(false);
  const [sources, setSources] = useState<string[]>(["site"]);
  const options = [
    {
      value: "site",
      label: g("kitGallery.firstSource"),
      detail: "PostgreSQL",
      leading: <Icon name="table" />,
    },
    {
      value: "shop",
      label: g("kitGallery.shopOrders"),
      detail: "MongoDB",
      leading: <Icon name="documents" />,
    },
    {
      value: "people",
      label: g("kitGallery.people"),
      detail: "PostgreSQL",
      leading: <Icon name="table" />,
      disabledReason: g("kitGallery.notOpenToAi"),
    },
  ];
  const drawer = (
    <Drawer
      title={g("kitGallery.pastChats")}
      open={open}
      docked={docked}
      onDock={() => {
        setDocked(!docked);
        setOpen(docked);
      }}
      dockLabel={docked ? g("kitGallery.unpin") : g("kitGallery.pin")}
      headerEnd={
        <Button variant="ghost" size="small">
          {g("kitGallery.newChat")}
        </Button>
      }
      footer={<Button variant="ghost">{g("kitGallery.allChats")}</Button>}
      onClose={(from) => {
        setOpen(false);
        if (from === "column") {
          setDocked(false);
        }
      }}
    >
      <p>{g("kitGallery.warmestRacks")}</p>
    </Drawer>
  );
  return (
    <Group id="kit-reading" title={g("kitGallery.aPageToRead")}>
      <Case name="Page reading: with a footer, a floating action and, pinned, a drawer beside it">
        <div className="kit-gallery__window">
          <Page
            title={g("kitGallery.warmestRacks")}
            width="reading"
            aside={drawer}
            footer={
              <>
                <FloatingAction
                  icon="arrowDown"
                  label={g("kitGallery.toTheEnd")}
                  visible
                  focusAfter={ask}
                  onClick={none}
                />
                <Button ref={ask} variant="secondary">
                  {g("kitGallery.askSomething")}
                </Button>
              </>
            }
          >
            <PageActions>
              <Button variant="ghost" onClick={() => setOpen(true)}>
                {g("kitGallery.showPastChats")}
              </Button>
            </PageActions>
            <p>{g("kitGallery.longText")}</p>
            <p>{g("kitGallery.longText")}</p>
          </Page>
        </div>
      </Case>
      <Case name="Drawer docked: a column with a pin, a control in its head and a footer">
        <div className="kit-gallery__fill">
          <Drawer
            title={g("kitGallery.pinnedChats")}
            docked
            onDock={none}
            dockLabel={g("kitGallery.unpinChats")}
            headerBelow={<Tag>{g("kitGallery.envProd")}</Tag>}
            footer={<Button variant="ghost">{g("kitGallery.everyChat")}</Button>}
            onClose={none}
          >
            <p>{g("kitGallery.warmestRacks")}</p>
          </Drawer>
        </div>
      </Case>
      <Case name="FloatingAction: a changed word, in a line of its own">
        <div className="kit-gallery__float">
          <FloatingAction
            icon="arrowDown"
            label={g("kitGallery.newAnswer")}
            visible
            focusAfter={ask}
            onClick={none}
          />
          <FloatingAction
            placement="line"
            icon="arrowDown"
            label={g("kitGallery.toTheEnd")}
            visible
            focusAfter={ask}
            onClick={none}
          />
          <FloatingAction
            icon="arrowDown"
            label=""
            visible={false}
            focusAfter={ask}
            onClick={none}
          />
        </div>
      </Case>
      <Case name="MultiSelect: marks, details, a blocked entry and a largest number; one entry as text">
        <MultiSelect
          appearance="inline"
          label={g("kitGallery.sources")}
          value={sources}
          onChange={setSources}
          options={options}
          max={1}
          maxHint={g("kitGallery.oneSourceAtMost")}
        />
        <MultiSelect
          appearance="inline"
          label={g("kitGallery.moreSources")}
          value={["site", "shop"]}
          onChange={none}
          options={options}
          summary={g("kitGallery.twoSources")}
        />
        <MultiSelect
          appearance="inline"
          label={g("kitGallery.theOnlySource")}
          value={["site"]}
          onChange={none}
          options={options.slice(0, 1)}
          soleAsText
        />
      </Case>
    </Group>
  );
}
