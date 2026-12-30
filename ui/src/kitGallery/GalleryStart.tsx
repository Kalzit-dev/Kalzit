import type { ReactNode } from "react";
import { FitList, type LinkLook } from "../components/FitList";
import { Icon } from "../components/Icon";
import { Row } from "../components/List";
import { StartBlock } from "../components/StartBlock";
import { StatusDot } from "../components/StatusDot";
import { useGalleryText } from "./messages";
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

const toDashboards: LinkLook = (look) => <a href="#kit-start" {...look} />;

function Favorites({ named = false }: { named?: boolean }) {
  const g = useGalleryText();
  const favorites = [
    { name: g("kitGallery.dailyBusiness"), place: g("kitGallery.sales") },
    { name: g("kitGallery.supplyChain"), place: g("kitGallery.logistics") },
    { name: g("kitGallery.rawOrders"), place: g("kitGallery.analysis") },
    { name: g("kitGallery.stock"), place: g("kitGallery.logistics") },
    { name: g("kitGallery.checkoutTraces"), place: g("kitGallery.technology") },
  ];
  return (
    <FitList link={toDashboards} linkLabel={named ? g("kitGallery.allDashboards") : undefined}>
      {favorites.map((item) => (
        <Row
          key={item.name}
          leading={<Icon name="star" />}
          title={item.name}
          detail={item.place}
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
        <span>
          <StatusDot tone="danger" /> {g("kitGallery.firing")}
        </span>
        <span>
          <StatusDot tone="warning" /> {g("kitGallery.pending")}
        </span>
        <span>
          <StatusDot tone="success" /> {g("kitGallery.fine")}
        </span>
        <span>
          <StatusDot tone="muted" /> {g("kitGallery.noData")}
        </span>
        <span>
          <StatusDot tone="none" /> {g("kitGallery.paused")}
        </span>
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
      <Case name="FitList: names that are cut, in one line per row, and links without a connection">
        <div className="kit-gallery__block kit-gallery__block--compact">
          <StartBlock titleAs="h3" title={g("kitGallery.longNames")}>
            <FitList>
              <Row
                leading={<Icon name="star" />}
                title={g("kitGallery.longName")}
                detail={g("kitGallery.sales")}
              />
              <Row
                leading={<Icon name="star" />}
                title={<a href="#kit-start">{g("kitGallery.longName")}</a>}
                detail={g("kitGallery.longPlace")}
              />
              <Row title={g("kitGallery.stock")} />
            </FitList>
          </StartBlock>
        </div>
        <div className="kit-gallery__block">
          <StartBlock titleAs="h3" title={favorites} state={{ kind: "offline", time: "10:42" }}>
            <FitList>
              <Row title={<a href="#kit-start">{g("kitGallery.dailyBusiness")}</a>} />
              <Row title={<a href="#kit-start">{g("kitGallery.supplyChain")}</a>} />
            </FitList>
          </StartBlock>
        </div>
      </Case>
    </section>
  );
}
