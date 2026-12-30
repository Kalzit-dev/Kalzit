import { useState } from "react";
import { Breadcrumbs } from "../components/Breadcrumbs";
import { Button } from "../components/Button";
import { Hint } from "../components/Hint";
import { IconButton } from "../components/IconButton";
import { Page, PageActions } from "../components/Page";
import { Tag } from "../components/Tag";
import { Case, Group } from "./GalleryParts";
import { useGalleryText } from "./messages";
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
