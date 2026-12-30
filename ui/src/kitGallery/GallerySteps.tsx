import { useState } from "react";
import { Disclosure } from "../components/Disclosure";
import { FactList } from "../components/FactList";
import { Step, StepList } from "../components/StepList";
import { Case, Group } from "./GalleryParts";
import { useGalleryText } from "./messages";
import "./kitGallery.css";

/*
 * How something was done (board Ask091, K4, K5 and K7): the line that unfolds, the steps and the
 * facts. A group of its own, so the pictures of the other groups stay as they are.
 */

export function Steps() {
  const g = useGalleryText();
  const [open, setOpen] = useState(true);
  const facts = [
    { term: g("kitGallery.source"), value: g("kitGallery.siteMetrics") },
    { term: g("kitGallery.goesTo"), value: <a href="#kit-steps">{g("kitGallery.goesToHost")}</a> },
    { term: g("kitGallery.address"), value: g("kitGallery.longAddress") },
  ];
  return (
    <Group id="kit-steps" title={g("kitGallery.stepsAndFacts")}>
      <Case name="Disclosure, line: closed, running, with a warning">
        <div className="kit-gallery__fill">
          <Disclosure
            variant="line"
            summary={g("kitGallery.howItWasAnswered")}
            meta={g("kitGallery.stepsAndTime")}
          >
            <p className="kit-gallery__text">{g("kitGallery.theDetails")}</p>
          </Disclosure>
          <Disclosure
            variant="line"
            status="running"
            summary={g("kitGallery.queryRuns")}
            meta={g("kitGallery.siteMetrics")}
          >
            <p className="kit-gallery__text">{g("kitGallery.theDetails")}</p>
          </Disclosure>
          <Disclosure
            variant="line"
            status="done"
            summary={g("kitGallery.howItWasAnswered")}
            meta={g("kitGallery.stepsAndTime")}
            warning={g("kitGallery.resultWasCut")}
          >
            <p className="kit-gallery__text">{g("kitGallery.theDetails")}</p>
          </Disclosure>
        </div>
      </Case>
      <Case name="Disclosure, line: open, with steps and facts">
        <div className="kit-gallery__fill">
          <Disclosure
            variant="line"
            summary={g("kitGallery.howThatWasDone")}
            meta={g("kitGallery.stepsAndTime")}
            open={open}
            onToggle={setOpen}
          >
            <StepList label={g("kitGallery.stepsAndFacts")}>
              <Step
                status="done"
                title={g("kitGallery.schemaRead")}
                meta={g("kitGallery.threeTables")}
              />
              <Step
                status="done"
                title={g("kitGallery.queryRan")}
                meta={g("kitGallery.fiveRows")}
              />
            </StepList>
            <FactList items={facts} />
          </Disclosure>
        </div>
      </Case>
      <Case name="StepList: done, running, failed, waiting, stopped; details; a long fact">
        <StepList label={g("kitGallery.everyState")}>
          <Step status="done" title={g("kitGallery.schemaRead")} meta={g("kitGallery.threeTables")}>
            <p className="kit-gallery__text">{g("kitGallery.theDetails")}</p>
          </Step>
          <Step status="running" title={g("kitGallery.queryRuns")} />
          <Step status="failed" title={g("kitGallery.queryFailed")}>
            <p className="kit-gallery__text">{g("kitGallery.noSuchTable")}</p>
          </Step>
          <Step status="waiting" title={g("kitGallery.answerWaits")} />
          <Step status="stopped" title={g("kitGallery.answerStopped")} />
          <Step status="done" title={g("kitGallery.queryRan")} meta={g("kitGallery.longFact")} />
        </StepList>
      </Case>
      <Case name="FactList: aligned small, stacked medium">
        <div className="kit-gallery__fill">
          <FactList items={facts} />
          <FactList items={facts} columns="stacked" size="medium" />
        </div>
      </Case>
      <Case name="Disclosure, line, and FactList in a narrow column">
        <div className="kit-gallery__narrow">
          <Disclosure
            variant="line"
            summary={g("kitGallery.howItWasAnswered")}
            meta={g("kitGallery.stepsAndTime")}
          >
            <p className="kit-gallery__text">{g("kitGallery.theDetails")}</p>
          </Disclosure>
          <FactList items={facts} columns="stacked" />
        </div>
      </Case>
    </Group>
  );
}
