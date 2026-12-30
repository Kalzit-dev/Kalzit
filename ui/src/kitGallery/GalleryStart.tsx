import type { ReactNode } from "react";
import { FitList, type LinkLook } from "../components/FitList";
import { Icon } from "../components/Icon";
import { Row } from "../components/List";
import { StartBlock } from "../components/StartBlock";
import { StatusDot } from "../components/StatusDot";
import { type GalleryKey, useGalleryText } from "./messages";
import "./kitGallery.css";

/*
 * The parts of the Start page (board Start089, frame 9): a block in each of its states, a list in
 * three sizes that shows as many rows as fit, and the dots of a state. The boxes have the heights
 * of the board's grid cells, because a block takes its height from its place.
 */

function Case({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="kit-gallery__case">
      <p className="kit-gallery__caption">{name}</p>
      <div className="kit-gallery__row">{children}</div>
    </div>
  );
}

const FAVORITES: readonly { name: GalleryKey; place: GalleryKey }[] = [
  { name: "kitGallery.dailyBusiness", place: "kitGallery.sales" },
  { name: "kitGallery.supplyChain", place: "kitGallery.logistics" },
  { name: "kitGallery.rawOrders", place: "kitGallery.analysis" },
  { name: "kitGallery.stock", place: "kitGallery.logistics" },
  { name: "kitGallery.checkoutTraces", place: "kitGallery.technology" },
];

const toDashboards: LinkLook = (look) => <a href="#kit-start" {...look} />;

function Favorites({ named = false }: { named?: boolean }) {
  const g = useGalleryText();
  return (
    <FitList link={toDashboards} linkLabel={named ? g("kitGallery.allDashboards") : undefined}>
      {FAVORITES.map((item) => (
        <Row
          key={item.name}
          leading={<Icon name="star" />}
          title={g(item.name)}
          actions={<span className="kit-gallery__caption">{g(item.place)}</span>}
        />
      ))}
    </FitList>
  );
}

export function Start() {
  const g = useGalleryText();
  const favorites = g("kitGallery.favorites");
  const entries = [
    {
      kind: "action" as const,
      key: "edit",
      label: g("kitGallery.edit"),
      onSelect: () => undefined,
    },
  ];
  return (
    <section id="kit-start" className="kit-gallery__group" aria-labelledby="kit-start-title">
      <h2 id="kit-start-title" className="kit-gallery__title">
        {g("kitGallery.start")}
      </h2>
      <Case name="StatusDot: danger, warning, success, muted, none">
        <StatusDot tone="danger" /> {g("kitGallery.firing")}
        <StatusDot tone="warning" /> {g("kitGallery.pending")}
        <StatusDot tone="success" /> {g("kitGallery.fine")}
        <StatusDot tone="muted" /> {g("kitGallery.noData")}
        <StatusDot tone="none" /> {g("kitGallery.paused")}
      </Case>
      <Case name="StartBlock: loading, empty, error, missing">
        <div className="kit-gallery__block">
          <StartBlock titleAs="h3" title={favorites} state={{ kind: "loading" }} />
        </div>
        <div className="kit-gallery__block">
          <StartBlock
            titleAs="h3"
            title={favorites}
            state={{
              kind: "empty",
              text: g("kitGallery.noFavorites"),
              link: { label: g("kitGallery.allDashboards"), draw: toDashboards },
            }}
          />
        </div>
        <div className="kit-gallery__block">
          <StartBlock
            titleAs="h3"
            title={g("kitGallery.ordersPerHour")}
            state={{
              kind: "error",
              text: g("kitGallery.sourceTimedOut"),
              onRetry: () => undefined,
            }}
          />
        </div>
        <div className="kit-gallery__block">
          <StartBlock
            titleAs="h3"
            title={g("kitGallery.panel")}
            state={{ kind: "missing", onRemove: () => undefined }}
          />
        </div>
      </Case>
      <Case name="StartBlock: offline, with a count and a menu">
        <div className="kit-gallery__block">
          <StartBlock
            titleAs="h3"
            padded
            title={g("kitGallery.openItems")}
            state={{ kind: "offline", time: "10:42" }}
          >
            128
          </StartBlock>
        </div>
        <div className="kit-gallery__block">
          <StartBlock
            titleAs="h3"
            title={g("kitGallery.needsAttention")}
            count={2}
            entries={entries}
          >
            <FitList>
              <Row
                leading={<StatusDot tone="danger" />}
                title={g("kitGallery.ordersPerHour")}
                meta={g("kitGallery.firing")}
              />
              <Row
                leading={<StatusDot tone="warning" />}
                title={g("kitGallery.stock")}
                meta={g("kitGallery.pending")}
              />
            </FitList>
          </StartBlock>
        </div>
      </Case>
      <Case name="FitList in a StartBlock: compact, normal, three columns">
        <div className="kit-gallery__block kit-gallery__block--compact">
          <StartBlock titleAs="h3" title={favorites}>
            <Favorites />
          </StartBlock>
        </div>
        <div className="kit-gallery__block kit-gallery__block--normal">
          <StartBlock titleAs="h3" title={favorites}>
            <Favorites named />
          </StartBlock>
        </div>
        <div className="kit-gallery__fill kit-gallery__block--compact">
          <StartBlock titleAs="h3" title={favorites}>
            <Favorites />
          </StartBlock>
        </div>
      </Case>
    </section>
  );
}
