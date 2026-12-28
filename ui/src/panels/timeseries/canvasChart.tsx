import { type ComponentType, type ReactNode, useEffect, useRef, useState } from "react";
import { useElementSize } from "../useElementSize";
import { ChartShell, type TimeSeriesChartProps } from "./ChartShell";
import { TIME_LABEL_OVERHANG, VALUE_AXIS_SIZE } from "./layout";
import { SvgTimeSeriesChart } from "./SvgTimeSeriesChart";
import type { Series } from "./series";

type Chart = ComponentType<TimeSeriesChartProps>;

/** The chart drawn on a canvas, and `preload` to load its code ahead of the first result. */
export type CanvasChart = ((props: TimeSeriesChartProps) => ReactNode) & {
  preload: () => void;
};

/**
 * Values over all series up to which the SVG chart stands in while the canvas chart's code loads.
 * Drawing more takes the SVG chart longer than the canvas chart itself needs, for a picture that
 * is replaced at once.
 */
export const STAND_IN_VALUES = 50_000;

/** A large result waits this long for the canvas chart's code before the SVG chart draws it. */
export const STAND_IN_AFTER_MS = 3_000;

function isLarge(series: readonly Series[]): boolean {
  return series.reduce((sum, { values }) => sum + values.length, 0) > STAND_IN_VALUES;
}

/** The chart without its drawing: title, legend and note stand where they will stand. */
function WaitingChart(props: TimeSeriesChartProps) {
  const { timeRange } = props;
  const boxRef = useRef<HTMLDivElement>(null);
  const { width } = useElementSize(boxRef);
  const plot = {
    left: VALUE_AXIS_SIZE,
    width: Math.max(width - VALUE_AXIS_SIZE - TIME_LABEL_OVERHANG, 10),
  };
  return (
    <ChartShell
      series={props.series}
      styles={props.styles}
      title={props.title}
      legend={props.legend}
      tooltip={props.tooltip}
      format={props.format}
      note={props.note}
      busy
      boxRef={boxRef}
      plot={plot}
      timeAt={(x) =>
        timeRange.from + ((x - plot.left) / plot.width) * (timeRange.to - timeRange.from)
      }
    >
      {() => null}
    </ChartShell>
  );
}

/**
 * The time series on a canvas, whose code (uPlot) loads with the first panel that needs it. Until
 * it is there the SVG chart draws small results; a large one waits with an empty plot area. A
 * load that fails (offline, a tab from before an update) or takes too long leaves nobody without
 * a chart: the SVG chart draws whatever the size, and the next result tries the load again.
 */
export function canvasChart(load: () => Promise<Chart>): CanvasChart {
  let loading: Promise<Chart> | null = null;
  // The component once its code arrived: drawn at once, without a stand-in.
  let loaded: Chart | null = null;
  const once = () => {
    loading ??= load().then(
      (chart) => {
        loaded = chart;
        return chart;
      },
      (error: unknown) => {
        loading = null;
        throw error;
      },
    );
    return loading;
  };
  // biome-ignore lint/correctness/noComponentHookFactories: the factory exists to create one component per code to load
  function CanvasOrStandIn(props: TimeSeriesChartProps) {
    const { series } = props;
    const [Canvas, setCanvas] = useState<Chart | null>(() => loaded);
    const [late, setLate] = useState(false);
    const waiting = Canvas === null;
    // On its own, so results that come faster than this do not start the wait again.
    useEffect(() => {
      if (!waiting) {
        return;
      }
      const timer = setTimeout(() => setLate(true), STAND_IN_AFTER_MS);
      return () => clearTimeout(timer);
    }, [waiting]);
    // biome-ignore lint/correctness/useExhaustiveDependencies: a new result asks again after a failed load
    useEffect(() => {
      if (!waiting) {
        return;
      }
      let mounted = true;
      once().then(
        (chart) => {
          if (mounted) setCanvas(() => chart);
        },
        () => {
          if (mounted) setLate(true);
        },
      );
      return () => {
        mounted = false;
      };
    }, [waiting, series]);
    if (Canvas !== null) {
      return <Canvas {...props} />;
    }
    return isLarge(series) && !late ? (
      <WaitingChart {...props} />
    ) : (
      <SvgTimeSeriesChart {...props} />
    );
  }
  return Object.assign(CanvasOrStandIn, {
    // A failed load is answered where the chart is drawn.
    preload: () => void once().catch(() => {}),
  });
}
