import { useState } from "react";
import { Field } from "../components/Field";
import { FocusPointField } from "../components/FocusPointField";
import { LegendKey } from "../components/LegendKey";
import { NumberInput, NumberStepper } from "../components/NumberStepper";
import { RangeSlider } from "../components/RangeSlider";
import { Slider } from "../components/Slider";
import { withBase } from "../lib/basePath";
import { Case, Group } from "./GalleryParts";
import { useGalleryText } from "./messages";
import "./kitGallery.css";

/*
 * The seventh part of the gallery: entries of a legend, the slider and the number between two
 * buttons. A group of its own, so the pictures of the other groups stay as they are.
 */

const none = () => undefined;

export function Legends() {
  const g = useGalleryText();
  const [shown, setShown] = useState(true);
  const [width, setWidth] = useState(3);
  const [low, setLow] = useState(20);
  const [high, setHigh] = useState(70);
  const [height, setHeight] = useState(8);
  const [point, setPoint] = useState({ x: 70, y: 35 });
  return (
    <Group id="kit-legends" title={g("kitGallery.legendsAndSliders")}>
      <Case name="LegendKey: shown, hidden, one that selects, one that only explains">
        <LegendKey
          swatch={<span className="kit-gallery__mark kit-gallery__mark--1" />}
          count={12}
          shown={shown}
          title={g("kitGallery.hideOrShow")}
          onClick={() => setShown(!shown)}
        >
          {g("kitGallery.north")}
        </LegendKey>
        <LegendKey
          swatch={<span className="kit-gallery__mark kit-gallery__mark--2" />}
          count={7}
          shown={false}
          title={g("kitGallery.hideOrShow")}
          onClick={none}
        >
          {g("kitGallery.checkout")}
        </LegendKey>
        <LegendKey
          swatch={<span className="kit-gallery__mark kit-gallery__mark--3" />}
          count={3}
          onClick={none}
        >
          {g("kitGallery.production")}
        </LegendKey>
        <LegendKey swatch={<span className="kit-gallery__mark" />}>
          {g("kitGallery.name")}
        </LegendKey>
      </Case>
      <Case name="Slider: a number, a value in words, off">
        <Field label={g("kitGallery.amount")}>
          <Slider min={1} max={8} value={width} onChange={setWidth} />
        </Field>
        <Field label={g("kitGallery.pointInTime")}>
          <Slider min={0} max={3} value={2} valueText="2026-06-01" onChange={none} />
        </Field>
        <Field label={g("kitGallery.amount")}>
          <Slider min={1} max={8} value={5} disabled onChange={none} />
        </Field>
      </Case>
      <Case name="FocusPointField: the point of a picture that stays visible, off">
        {[false, true].map((off) => (
          <FocusPointField
            key={String(off)}
            src={withBase("/favicon.svg")}
            value={point}
            disabled={off}
            areaLabel={g("kitGallery.focusPoint")}
            numbersLabel={g("kitGallery.focusPoint")}
            xLabel="X"
            yLabel="Y"
            onChange={setPoint}
          />
        ))}
      </Case>
      <Case name="NumberStepper: within its limits, at the lower one, off">
        <Field label={g("kitGallery.amount")}>
          <NumberStepper
            value={height}
            min={2}
            max={12}
            lessLabel={g("kitGallery.less")}
            moreLabel={g("kitGallery.oneMore")}
            onChange={setHeight}
          />
        </Field>
        <NumberStepper
          aria-label={g("kitGallery.amount")}
          value={2}
          min={2}
          lessLabel={g("kitGallery.less")}
          moreLabel={g("kitGallery.oneMore")}
          onChange={none}
        />
        <NumberStepper
          aria-label={g("kitGallery.amount")}
          value={4}
          min={2}
          disabled
          lessLabel={g("kitGallery.less")}
          moreLabel={g("kitGallery.oneMore")}
          onChange={none}
        />
      </Case>
      <Case name="RangeSlider: two handles, off">
        <div className="kit-gallery__fill">
          <RangeSlider
            min={0}
            max={100}
            low={{ value: low, label: g("kitGallery.north") }}
            high={{ value: high, label: g("kitGallery.checkout") }}
            onLow={setLow}
            onHigh={setHigh}
          />
          <RangeSlider
            min={0}
            max={100}
            low={{ value: 30, label: g("kitGallery.alpha") }}
            high={{ value: 60, label: g("kitGallery.beta") }}
            onLow={none}
            onHigh={none}
            disabled
          />
        </div>
      </Case>
      <Case name="NumberInput: the field alone">
        <Field label={g("kitGallery.amount")}>
          <NumberInput value={height} min={2} max={12} onChange={setHeight} />
        </Field>
      </Case>
    </Group>
  );
}
